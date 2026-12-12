import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createTestDatabase } from './testing.js';
import { migrationsFolder } from './migrations.js';

// #36 (36a) AC1-3, AC9, AC12, AC16: migration 0024_certificates, its table,
// RLS, grants, function privileges, immutability trigger and checks, under
// the real roles. Issuance itself is in certificates.test.ts.
let database: Awaited<ReturnType<typeof createTestDatabase>>;
let version = '';
const q = (text: string, params: unknown[] = []) =>
  database.client.query<Record<string, unknown>>(text, params);
async function asRole<T>(role: string, fn: () => Promise<T>, sub?: string) {
  await database.client.exec(`set session authorization ${role}`);
  if (sub)
    await database.client.query(
      `select set_config('request.jwt.claims', $1, false)`,
      [JSON.stringify({ sub })],
    );
  try {
    return await fn();
  } finally {
    await database.client.exec('set session authorization postgres');
  }
}

const roles = ['anon', 'authenticated', 'service_role', 'elzero_api'];
// Sample codes (canonical: 32 chars of 0-9 a-h j k m n p-t v-z).
const codeA = '0123456789abcdefghjkmnpqrstvwxyz';
const codeB = 'zyxwvtsrqpnmkjhgfedcba9876543210';
const codeC = 'abcdefghjkmnpqrstvwxyz0123456789';
const insert = (user: string, code: string, name = 'Eslam Bahaa') =>
  q(
    `insert into public.certificates (user_id, content_version_id, verification_code, printed_name)
      values ($1, $2, $3, $4)`,
    [user, version, code, name],
  );

before(async () => {
  database = await createTestDatabase();
  const track = (
    await q("insert into public.tracks (key) values ('front-end') returning id")
  ).rows[0].id;
  version = (
    await q(
      "insert into public.content_versions (track_id, label) values ($1, 'v1') returning id",
      [track],
    )
  ).rows[0].id as string;
});
after(() => database.close());

// --- AC1: migration, table, RLS, indexes ------------------------------------

test('AC1: journal has idx 24 / 0024_certificates after 0023', () => {
  const journal = JSON.parse(
    readFileSync(`${migrationsFolder}/meta/_journal.json`, 'utf8'),
  ) as { entries: { idx: number; tag: string; when: number }[] };
  const entry = journal.entries.find((e) => e.idx === 24);
  const prior = journal.entries.find((e) => e.idx === 23);
  assert.equal(entry?.tag, '0024_certificates');
  assert.equal(prior?.tag, '0023_community_friends');
  assert.ok(
    (entry?.when ?? 0) > (prior?.when ?? Infinity),
    'when after idx 23',
  );
  const sql = readFileSync(`${migrationsFolder}/0024_certificates.sql`, 'utf8');
  assert.match(sql, /--> statement-breakpoint/);
  assert.match(sql, /security definer/i);
  assert.match(sql, /set search_path = ''/);
});

test('AC1: public.certificates exists with RLS enabled and forced', async () => {
  const { rows } = await q(
    `select relrowsecurity r, relforcerowsecurity f from pg_class
      where oid = to_regclass('public.certificates')`,
  );
  assert.equal(rows.length, 1, 'table exists');
  assert.equal(rows[0].r, true, 'RLS enabled');
  assert.equal(rows[0].f, true, 'RLS forced');
  assert.equal(
    (
      await q(
        "select 1 from pg_namespace where nspname = 'certificates_private'",
      )
    ).rows.length,
    1,
    'schema certificates_private',
  );
});

test('AC1: unique indexes on user_id and on verification_code', async () => {
  const { rows } = await q(
    `select indexdef from pg_indexes
      where schemaname = 'public' and tablename = 'certificates'`,
  );
  const defs = rows.map((r) => String(r.indexdef));
  assert.ok(
    defs.some((d) => /UNIQUE/.test(d) && /\(user_id\)/.test(d)),
    'unique (user_id)',
  );
  assert.ok(
    defs.some((d) => /UNIQUE/.test(d) && /\(verification_code\)/.test(d)),
    'unique (verification_code)',
  );
  const { userA, userB } = database;
  await insert(userA, codeA);
  await assert.rejects(insert(userA, codeB), 'one certificate per learner');
  await assert.rejects(insert(userB, codeA), 'codes are unique');
  await q('delete from public.certificates');
});

test('AC1: defaults: active, issued now, not revoked', async () => {
  const { userA } = database;
  await insert(userA, codeA);
  const { rows } = await q(
    `select status, revoked_at, issued_at > now() - interval '1 minute' recent,
      id is not null has_id from public.certificates`,
  );
  assert.deepEqual(rows, [
    { status: 'active', revoked_at: null, recent: true, has_id: true },
  ]);
  await q('delete from public.certificates');
});

// --- AC2: grants and own-row reads ------------------------------------------

test('AC2: anon, service_role and elzero_api have no table privilege; authenticated only SELECT', async () => {
  for (const role of roles)
    for (const priv of [
      'SELECT',
      'INSERT',
      'UPDATE',
      'DELETE',
      'TRUNCATE',
      'REFERENCES',
      'TRIGGER',
    ]) {
      const { rows } = await q('select has_table_privilege($1, $2, $3) h', [
        role,
        'public.certificates',
        priv,
      ]);
      const expected = role === 'authenticated' && priv === 'SELECT';
      assert.equal(rows[0].h, expected, `${role} ${priv}`);
    }
});

test('AC2: a learner reads only their own row; swapping the id shows nothing', async () => {
  const { userA, userB } = database;
  await insert(userA, codeA, 'Learner Alpha');
  await insert(userB, codeB, 'Learner Bravo');
  const own = (user: string) =>
    asRole(
      'authenticated',
      async () =>
        (await q('select user_id, printed_name from public.certificates')).rows,
      user,
    );
  assert.deepEqual(await own(userA), [
    { user_id: userA, printed_name: 'Learner Alpha' },
  ]);
  assert.deepEqual(await own(userB), [
    { user_id: userB, printed_name: 'Learner Bravo' },
  ]);
  await asRole(
    'authenticated',
    async () => {
      for (const [where, params] of [
        ['user_id = $1', [userA]],
        ['verification_code = $1', [codeA]],
      ] as const)
        assert.equal(
          (
            await q(`select 1 from public.certificates where ${where}`, [
              ...params,
            ])
          ).rows.length,
          0,
          where,
        );
    },
    userB,
  );
  // A stranger (no row) and no claims see nothing.
  assert.deepEqual(await own(randomUUID()), []);
  await asRole('authenticated', async () =>
    assert.equal((await q('select 1 from public.certificates')).rows.length, 0),
  );
  await q('delete from public.certificates');
});

test('AC2: learner insert, update and delete fail, even on their own row', async () => {
  const { userA } = database;
  await insert(userA, codeA);
  await asRole(
    'authenticated',
    async () => {
      await assert.rejects(
        q(
          `insert into public.certificates (user_id, content_version_id, verification_code, printed_name)
            values ($1, $2, $3, 'Self Issued')`,
          [userA, version, codeB],
        ),
      );
      await assert.rejects(
        q(`update public.certificates set printed_name = 'Changed Name'`),
      );
      await assert.rejects(
        q(
          `update public.certificates set status = 'revoked', revoked_at = now()`,
        ),
      );
      await assert.rejects(q('delete from public.certificates'));
    },
    userA,
  );
  for (const role of ['anon', 'service_role', 'elzero_api'])
    await asRole(role, async () => {
      await assert.rejects(q('select 1 from public.certificates'), role);
      await assert.rejects(q('delete from public.certificates'), role);
    });
  assert.deepEqual(
    (await q('select printed_name, status from public.certificates')).rows,
    [{ printed_name: 'Eslam Bahaa', status: 'active' }],
  );
  await q('delete from public.certificates');
});

// --- AC3: function privileges -----------------------------------------------

const functions = [
  'certificates_private.issue(uuid, text, text)',
  'certificates_private.verify(text)',
];

test('AC3: issue and verify are executable by elzero_api only', async () => {
  for (const fn of functions)
    for (const role of [...roles, 'public']) {
      const { rows } =
        role === 'public'
          ? await q(
              `select exists (select 1 from information_schema.routine_privileges
                where grantee = 'PUBLIC' and routine_schema = 'certificates_private') h`,
            )
          : await q('select has_function_privilege($1, $2, $3) h', [
              role,
              fn,
              'EXECUTE',
            ]);
      assert.equal(rows[0].h, role === 'elzero_api', `${role} ${fn}`);
    }
  for (const role of roles) {
    const { rows } = await q(
      `select has_schema_privilege($1, 'certificates_private', 'USAGE') h`,
      [role],
    );
    assert.equal(rows[0].h, role === 'elzero_api', `${role} schema usage`);
  }
});

test('AC3: certificates_guard is executable by no client role', async () => {
  for (const role of roles) {
    const { rows } = await q(
      `select has_function_privilege($1, 'public.certificates_guard()', 'EXECUTE') h`,
      [role],
    );
    assert.equal(rows[0].h, false, role);
  }
});

test('AC3: calling the functions as a client role fails', async () => {
  const { userA } = database;
  for (const fn of functions)
    assert.ok(
      (await q('select to_regprocedure($1) p', [fn])).rows[0].p,
      `${fn} exists`,
    );
  for (const role of ['anon', 'authenticated', 'service_role'])
    await asRole(
      role,
      async () => {
        await assert.rejects(
          q('select * from certificates_private.issue($1, $2, $3)', [
            userA,
            codeA,
            'Eslam Bahaa',
          ]),
          role,
        );
        await assert.rejects(
          q('select * from certificates_private.verify($1)', [codeA]),
          role,
        );
      },
      userA,
    );
});

test('AC3/AC15: verify as elzero_api returns 0 rows for unknown, malformed and null codes', async () => {
  await asRole('elzero_api', async () => {
    for (const code of [
      codeC,
      codeA.toUpperCase(),
      codeA.slice(1),
      `${codeA}0`,
      `u${codeA.slice(1)}`,
      '',
      null,
    ])
      assert.equal(
        (await q('select * from certificates_private.verify($1)', [code])).rows
          .length,
        0,
        String(code),
      );
  });
});

test('AC15: verify as elzero_api shows active fields and withholds name and date when revoked', async () => {
  const { userA, userB } = database;
  await insert(userA, codeA, 'Learner Alpha');
  await insert(userB, codeB, 'Learner Bravo');
  await q(
    `update public.certificates set status = 'revoked', revoked_at = now()
      where verification_code = $1`,
    [codeB],
  );
  await asRole('elzero_api', async () => {
    const active = (
      await q('select * from certificates_private.verify($1)', [codeA])
    ).rows;
    assert.equal(active.length, 1);
    assert.deepEqual(Object.keys(active[0]).sort(), [
      'issued_at',
      'printed_name',
      'revoked_at',
      'status',
    ]);
    assert.equal(active[0].status, 'active');
    assert.equal(active[0].printed_name, 'Learner Alpha');
    assert.ok(active[0].issued_at);
    assert.equal(active[0].revoked_at, null);
    const revoked = (
      await q('select * from certificates_private.verify($1)', [codeB])
    ).rows;
    assert.equal(revoked.length, 1);
    assert.equal(revoked[0].status, 'revoked');
    assert.equal(revoked[0].printed_name, null);
    assert.equal(revoked[0].issued_at, null);
    assert.ok(revoked[0].revoked_at);
  });
  await q('delete from public.certificates');
});

// --- AC9: immutability ------------------------------------------------------

test('AC9: fixed columns cannot change, even for the table owner', async () => {
  const { userA, userB } = database;
  await insert(userA, codeA);
  const other = (
    await q(
      `insert into public.content_versions (track_id, label)
        select track_id, 'v2' from public.content_versions where id = $1 returning id`,
      [version],
    )
  ).rows[0].id;
  for (const [column, value] of [
    ['printed_name', 'Another Name'],
    ['verification_code', codeC],
    ['user_id', userB],
    ['content_version_id', other],
    ['issued_at', '2020-01-01T00:00:00Z'],
  ] as const)
    await assert.rejects(
      q(`update public.certificates set ${column} = $1`, [value]),
      /certificates_immutable/,
      column,
    );
  assert.deepEqual(
    (
      await q(
        'select user_id, verification_code, printed_name from public.certificates',
      )
    ).rows,
    [{ user_id: userA, verification_code: codeA, printed_name: 'Eslam Bahaa' }],
  );
});

test('AC9: active -> revoked with revoked_at is allowed; revoked -> active is refused', async () => {
  await assert.rejects(
    q(`update public.certificates set status = 'revoked'`),
    'revoked needs revoked_at',
  );
  await assert.rejects(
    q(`update public.certificates set revoked_at = now()`),
    'active cannot have revoked_at',
  );
  await q(
    `update public.certificates set status = 'revoked', revoked_at = now()
      where verification_code = $1`,
    [codeA],
  );
  await assert.rejects(
    q(`update public.certificates set status = 'active', revoked_at = null`),
  );
  await assert.rejects(q(`update public.certificates set status = 'expired'`));
  assert.equal(
    (await q('select status from public.certificates')).rows[0].status,
    'revoked',
  );
  await q('delete from public.certificates');
});

// --- AC12: table checks hold when written directly --------------------------

test('AC12: the code check accepts only 32 canonical characters', async () => {
  const { userA } = database;
  await insert(userA, codeA);
  await q('delete from public.certificates');
  for (const bad of [
    codeA.toUpperCase(),
    codeA.slice(1),
    `${codeA}0`,
    `u${codeA.slice(1)}`,
    `i${codeA.slice(1)}`,
    `${codeA.slice(0, 31)}-`,
  ])
    await assert.rejects(insert(userA, bad), bad);
});

test('AC12: the name check rejects bad lengths, untrimmed values, double spaces and control or format characters', async () => {
  const { userA } = database;
  for (const bad of [
    'A',
    'a'.repeat(81),
    ' Eslam',
    'Eslam ',
    'Eslam  Bahaa',
    'Eslam\nBahaa',
    'Eslam\tBahaa',
    'Eslam\u0007',
    '\u202eEslam',
    'Es\u200blam',
    'Es\u200dlam',
    'Es\u00adlam',
    'Eslam\u2066x',
    'Eslam\ufeff',
  ])
    await assert.rejects(insert(userA, codeA, bad), JSON.stringify(bad));
  assert.equal((await q('select 1 from public.certificates')).rows.length, 0);
  for (const ok of ['إسلام بهاء', "Sara O'Neil", 'b'.repeat(80)]) {
    await insert(userA, codeA, ok);
    await q('delete from public.certificates');
  }
});

// --- AC16: account deletion -------------------------------------------------

test('AC16: deleting the learner deletes their certificate and its code stops verifying', async () => {
  const gone = randomUUID();
  await q('insert into auth.users (id) values ($1)', [gone]);
  await insert(gone, codeC);
  const verify = () =>
    asRole(
      'elzero_api',
      async () =>
        (await q('select * from certificates_private.verify($1)', [codeC])).rows
          .length,
    );
  assert.equal(await verify(), 1);
  await q('delete from auth.users where id = $1', [gone]);
  assert.equal(
    (await q('select 1 from public.certificates where user_id = $1', [gone]))
      .rows.length,
    0,
  );
  assert.equal(await verify(), 0);
});
