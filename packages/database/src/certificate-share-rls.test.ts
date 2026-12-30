import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { migrate } from 'drizzle-orm/pglite/migrator';
import * as schema from './schema.js';
import { createTestDatabase } from './testing.js';
import { migrationsFolder } from './migrations.js';

// #128 (36c) AC1-AC4: migration 0033_certificate_public_links adds
// public.certificate_public_links (one row = the share link is on), its
// immutability trigger, RLS, a column grant to authenticated, and
// certificates_private.set_share / view_shared, executed only by elzero_api.
// Spec: .abdy/jobs/128/spec.md §3. The database is migrated to 0032, the
// catalog is recorded, hostile default privileges are set (as in
// code-drafts-rls.test.ts) and 0033 is applied alone, so every grant the
// new objects end up with comes from the migration. The function behaviour
// (AC5-AC10) is in certificate-share.test.ts.
type Db = Awaited<ReturnType<typeof createTestDatabase>>;
type Row = Record<string, unknown>;
let database: Db;
const q = (text: string, params: unknown[] = []) =>
  database.client.query<Row>(text, params);

const tag = '0033_certificate_public_links';
const when = 1766534400000;
const table = 'public.certificate_public_links';
const setShare = 'certificates_private.set_share(uuid, boolean, text)';
const viewShared = 'certificates_private.view_shared(text)';
const guard = 'public.certificate_public_links_guard()';
const roles = ['anon', 'authenticated', 'service_role', 'elzero_api'] as const;

// Sample codes. Share codes: 24 canonical characters; verification codes: 32.
const shareA = '0123456789abcdefghjkmnpq';
const shareB = 'rstvwxyz0123456789abcdef';
const shareC = 'zyxwvtsrqpnmkjhgfedcba98';
const verifyA = '0123456789abcdefghjkmnpqrstvwxyz';
const verifyB = 'zyxwvtsrqpnmkjhgfedcba9876543210';

type Entry = { idx: number; tag: string; when: number };
const journal = () =>
  (
    JSON.parse(
      readFileSync(`${migrationsFolder}/meta/_journal.json`, 'utf8'),
    ) as { entries: Entry[] }
  ).entries;
const migrationPath = `${migrationsFolder}/${tag}.sql`;
const migrationFile = () =>
  existsSync(migrationPath) ? readFileSync(migrationPath, 'utf8') : '';
const statementsOnly = (sql: string) => sql.replace(/--.*$/gm, '');

// A copy of the migrations with the journal cut to tags numbered <= last.
async function upTo(last: number) {
  const dir = await mkdtemp(join(tmpdir(), `elzero-share-links-${last}-`));
  await cp(migrationsFolder, dir, { recursive: true });
  const path = join(dir, 'meta', '_journal.json');
  const parsed = JSON.parse(await readFile(path, 'utf8'));
  parsed.entries = parsed.entries.filter(
    (entry: Entry) => Number(entry.tag.slice(0, 4)) <= last,
  );
  await writeFile(path, JSON.stringify(parsed));
  return dir;
}

// Every relation, column ACL, policy, schema ACL, function, index and
// trigger, as text (the code-drafts-rls.test.ts method).
async function catalog() {
  const rows = await q(
    `select 'rel ' || c.oid::regclass::text || ' ' || c.relkind::text || ' '
        || coalesce(c.relacl::text, '-') || ' ' || c.relrowsecurity
        || c.relforcerowsecurity entry
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind <> 'i'
        and n.nspname not in ('pg_catalog', 'information_schema')
        and n.nspname not like 'pg\\_%'
     union all
     select 'col ' || a.attrelid::regclass::text || '.' || a.attname || ' '
        || coalesce(a.attacl::text, '-')
       from pg_attribute a
       join pg_class c on c.oid = a.attrelid
       join pg_namespace n on n.oid = c.relnamespace
      where a.attnum > 0 and not a.attisdropped and c.relkind <> 'i'
        and n.nspname not in ('pg_catalog', 'information_schema')
        and n.nspname not like 'pg\\_%'
     union all
     select 'policy ' || polrelid::regclass::text || ' ' || polname || ' '
        || polcmd::text || ' ' || polpermissive || ' ' || polroles::text || ' '
        || coalesce(pg_get_expr(polqual, polrelid), '') || ' '
        || coalesce(pg_get_expr(polwithcheck, polrelid), '')
       from pg_policy
     union all
     select 'schema ' || nspname || ' ' || coalesce(nspacl::text, '-')
       from pg_namespace
      where nspname not in ('pg_catalog', 'information_schema')
        and nspname not like 'pg\\_%'
     union all
     select 'fn ' || p.oid::regprocedure::text || ' '
        || coalesce(p.proacl::text, '-') || ' ' || md5(pg_get_functiondef(p.oid))
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname not in ('pg_catalog', 'information_schema')
        and n.nspname not like 'pg\\_%' and p.prokind in ('f', 'p')
     union all
     select 'index ' || i.indexrelid::regclass::text || ' '
        || pg_get_indexdef(i.indexrelid)
       from pg_index i join pg_class c on c.oid = i.indrelid
       join pg_namespace n on n.oid = c.relnamespace
      where n.nspname not in ('pg_catalog', 'information_schema')
        and n.nspname not like 'pg\\_%'
     union all
     select 'trigger ' || t.tgrelid::regclass::text || ' ' || t.tgname || ' '
        || t.tgtype || ' ' || t.tgfoid::regprocedure::text
       from pg_trigger t where not t.tgisinternal
     order by 1`,
  );
  return rows.rows.map((r) => String(r.entry));
}

let before32: string[];
let version = '';

before(async () => {
  const previous = await upTo(32);
  try {
    database = await createTestDatabase(previous);
  } finally {
    await rm(previous, { force: true, recursive: true });
  }
  before32 = await catalog();
  await database.client.exec(`
    alter default privileges grant all on schemas to anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on tables to public, anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on sequences to public, anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on functions to public, anon, authenticated, elzero_api, service_role;
  `);
  // Apply 0033 alone on the 0032 database.
  const upTo33 = await upTo(33);
  try {
    await migrate(database.db, { migrationsFolder: upTo33 });
  } finally {
    await rm(upTo33, { force: true, recursive: true });
  }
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
    await database.client.query(
      `select set_config('request.jwt.claims', '', false)`,
    );
  }
}
async function newUser() {
  const id = randomUUID();
  await q('insert into auth.users (id) values ($1)', [id]);
  return id;
}
// Fixture rows are written as the table owner (a superuser).
async function certificate(user: string, code: string) {
  return (
    await q(
      `insert into public.certificates (user_id, content_version_id, verification_code, printed_name)
        values ($1, $2, $3, 'Eslam Bahaa') returning id`,
      [user, version, code],
    )
  ).rows[0].id as string;
}
const link = (certificateId: string, user: string, code: string) =>
  q(
    `insert into public.certificate_public_links (certificate_id, user_id, share_code)
      values ($1, $2, $3)`,
    [certificateId, user, code],
  );
const reset = async () => {
  await q('delete from public.certificate_public_links');
  await q('delete from public.certificates');
};
const messageOf = (error: unknown) =>
  `${(error as Error).message} ${((error as Error).cause as Error | undefined)?.message ?? ''}`;

// --- AC1: journal, file, table ----------------------------------------------

test('AC1: journal has 0033_certificate_public_links once, idx 33, when 1766534400000, right after 0032_code_drafts, followed only by 0034_lesson_read_ids and 0035_content_removal', () => {
  const entries = journal();
  const mine = entries.filter((e) => e.tag === tag);
  assert.equal(mine.length, 1, 'one 0033_certificate_public_links entry');
  const entry = mine[0];
  assert.ok(existsSync(migrationPath), 'SQL file');
  assert.equal(entry.idx, 33, 'idx 33');
  assert.equal(entry.when, when, 'when');
  // Only 0034_lesson_read_ids (#81b), 0035_content_removal
  // (admin-unpublish), 0036_assignment_review (#41) and 0037_friend_challenges (#123) may follow 0033.
  const following: Record<number, string> = {
    34: '0034_lesson_read_ids',
    35: '0035_content_removal', // admin-unpublish
    36: '0036_assignment_review',
    37: '0037_friend_challenges',
    38: '0038_planner_schedule',
    39: '0039_project_showcase',
    40: '0040_placement_practical',
    41: '0041_code_drafts_script',
    42: '0042_assignment_results',
    43: '0043_public_sequence_grants',
    44: '0044_code_submissions',
    45: '0045_placement_draw',
    46: '0046_placement_english',
    47: '0047_placement_projects',
  };
  const later = entries.filter((e) => e.idx > entry.idx);
  assert.ok(
    later.every((e) => following[e.idx] === e.tag),
    'only 0034_lesson_read_ids, 0035_content_removal, 0036_assignment_review, 0037_friend_challenges, 0038_planner_schedule, 0039_project_showcase, 0040_placement_practical, 0041_code_drafts_script, 0042_assignment_results, 0043_public_sequence_grants, 0044_code_submissions, 0045_placement_draw, 0046_placement_english and 0047_placement_projects come after 0033',
  );
  assert.equal(
    entries.find((e) => e.idx === 32)?.tag,
    '0032_code_drafts',
    'stacked on 0032',
  );
  const others = entries.filter((e) => e !== entry && !later.includes(e));
  assert.ok(
    others.every((e) => Number(e.tag.slice(0, 4)) < 33),
    'no other entry numbered 0033 or later',
  );
  assert.ok(
    entry.when > Math.max(...others.map((e) => e.when)),
    'when after every earlier entry',
  );
});

test('AC1: 0033 follows the migration conventions and writes down its down path', () => {
  const sql = migrationFile();
  assert.ok(sql.length > 0, 'migration file');
  assert.match(sql, /^--/, 'header comment');
  assert.match(sql, /#128/, 'names the issue');
  assert.match(sql, /^--.*\bowner\b.*\bapprov/im, 'mentions owner approval');
  assert.match(
    sql,
    /^--.*no existing table, grant, policy or function changes/im,
    'says nothing existing changes',
  );
  assert.match(sql, /--> statement-breakpoint/);
  assert.ok(
    sql.includes(
      `delete from drizzle.__drizzle_migrations where created_at = ${when};`,
    ),
    'header names the down path with the journal time',
  );
  assert.match(
    sql,
    /^--.*revoke execute on function certificates_private\.set_share/im,
  );
  const statements = statementsOnly(sql);
  for (const name of [
    table,
    'certificates_private.set_share',
    'certificates_private.view_shared',
    'public.certificate_public_links_guard',
  ])
    assert.ok(statements.includes(name), name);
  assert.match(statements, /\bsecurity\s+definer\b/i);
  assert.match(statements, /set\s+search_path\s*=\s*''/i);
  assert.doesNotMatch(statements, /\bdrop\b/i, 'no drop');
  assert.doesNotMatch(
    statements,
    /on\s+all\s+functions\s+in\s+schema/i,
    'grants name the two functions (issue and verify keep theirs)',
  );
  assert.doesNotMatch(
    statements,
    /alter\s+table\s+public\.certificates\b/i,
    'public.certificates is not changed',
  );
  assert.doesNotMatch(statements, /create\s+schema/i, 'no new schema');
  assert.doesNotMatch(
    statements,
    /(create|replace)\s+function\s+certificates_private\.(issue|verify)\b/i,
    'issue and verify are not replaced',
  );
  assert.doesNotMatch(statements, /\btoken\b|\bsecret\b/i, 'naming');
});

test('AC1: certificate_public_links has RLS enabled and forced, PK certificate_id, unique user_id and share_code, and the four columns', async () => {
  const { rows } = await q(
    `select c.relrowsecurity rls, c.relforcerowsecurity forced
       from pg_class c where c.oid = to_regclass($1)`,
    [table],
  );
  assert.equal(rows.length, 1, 'table exists');
  assert.equal(rows[0].rls, true, 'RLS enabled');
  assert.equal(rows[0].forced, true, 'RLS forced');
  const pk = await q(
    `select array_agg(a.attname::text order by k.ord) cols
       from pg_constraint con
       cross join unnest(con.conkey) with ordinality k(attnum, ord)
       join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.attnum
      where con.conrelid = to_regclass($1) and con.contype = 'p'`,
    [table],
  );
  assert.deepEqual(pk.rows[0]?.cols, ['certificate_id']);
  const indexes = await q(
    `select indexname::text name, indexdef::text def from pg_indexes
      where schemaname = 'public' and tablename = 'certificate_public_links'
      order by indexname`,
  );
  const defs = indexes.rows.map((r) => String(r.def));
  assert.equal(defs.length, 3, `PK and two unique indexes: ${defs}`);
  assert.ok(
    indexes.rows.some(
      (r) =>
        r.name === 'certificate_public_links_one_per_user' &&
        /UNIQUE/.test(String(r.def)) &&
        /\(user_id\)/.test(String(r.def)),
    ),
    'unique (user_id)',
  );
  assert.ok(
    indexes.rows.some(
      (r) =>
        r.name === 'certificate_public_links_share_code' &&
        /UNIQUE/.test(String(r.def)) &&
        /\(share_code\)/.test(String(r.def)),
    ),
    'unique (share_code)',
  );
  const columns = await q(
    `select column_name::text name, data_type::text type, is_nullable::text nullable
       from information_schema.columns
      where table_schema = 'public' and table_name = 'certificate_public_links'
      order by ordinal_position`,
  );
  assert.deepEqual(
    columns.rows.map((r) => [r.name, r.type, r.nullable]),
    [
      ['certificate_id', 'uuid', 'NO'],
      ['user_id', 'uuid', 'NO'],
      ['share_code', 'text', 'NO'],
      ['created_at', 'timestamp with time zone', 'NO'],
    ],
  );
});

test('AC1: both foreign keys cascade: certificate_id -> certificates(id), user_id -> auth.users(id)', async () => {
  const { rows } = await q(
    `select confrelid::regclass::text target, confdeltype::text del,
            (select array_agg(a.attname::text) from pg_attribute a
              where a.attrelid = con.conrelid and a.attnum = any (con.conkey)) cols
       from pg_constraint con
      where con.conrelid = to_regclass($1) and con.contype = 'f'
      order by 1`,
    [table],
  );
  assert.deepEqual(
    rows.map((r) => [r.target, r.cols, r.del]),
    [
      ['auth.users', ['user_id'], 'c'],
      ['certificates', ['certificate_id'], 'c'],
    ],
  );
});

test('AC1: the share_code check accepts only 24 canonical characters; one row per certificate, per learner and per code', async () => {
  const userA = await newUser();
  const userB = await newUser();
  const certA = await certificate(userA, verifyA);
  const certB = await certificate(userB, verifyB);
  for (const bad of [
    shareA.toUpperCase(),
    shareA.slice(1),
    `${shareA}0`,
    verifyA,
    `u${shareA.slice(1)}`,
    `i${shareA.slice(1)}`,
    `${shareA.slice(0, 23)}-`,
    '',
  ])
    await assert.rejects(link(certA, userA, bad), /check constraint/, bad);
  await link(certA, userA, shareA);
  await assert.rejects(link(certA, userA, shareB), 'one row per certificate');
  await assert.rejects(link(certB, userA, shareB), 'one row per learner');
  await assert.rejects(link(certB, userB, shareA), 'share codes are unique');
  await link(certB, userB, shareB);
  const { rows } = await q(
    `select created_at > now() - interval '1 minute' recent
       from public.certificate_public_links`,
  );
  assert.deepEqual(rows, [{ recent: true }, { recent: true }], 'default now()');
  await reset();
});

test('AC1: the Drizzle schema declares certificatePublicLinks', () => {
  const links = (schema as Record<string, unknown>).certificatePublicLinks as
    Record<string, unknown> | undefined;
  assert.ok(links, 'certificatePublicLinks is exported from schema.ts');
  for (const column of ['certificateId', 'userId', 'shareCode', 'createdAt'])
    assert.ok(column in links, column);
});

test('AC1: 0033 changes nothing outside the share link objects, under hostile default privileges', async () => {
  const now = await catalog();
  const added = now.filter((entry) => !before32.includes(entry));
  const removed = before32.filter((entry) => !now.includes(entry));
  assert.deepEqual(removed, [], 'no existing object changed');
  assert.ok(added.length > 0, 'something was added');
  for (const entry of added)
    assert.match(
      entry,
      /certificate_public_links|certificates_private\.(set_share|view_shared)\(/,
      `only share link objects: ${entry}`,
    );
});

// --- AC2: grants and own-row reads -------------------------------------------

test('AC2: anon, service_role and elzero_api have no privilege; authenticated only column SELECT on user_id, share_code, created_at', async () => {
  for (const role of roles) {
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
        table,
        priv,
      ]);
      assert.equal(rows[0].h, false, `${role} table ${priv}`);
    }
    for (const column of [
      'certificate_id',
      'user_id',
      'share_code',
      'created_at',
    ])
      for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) {
        const { rows } = await q(
          'select has_column_privilege($1, $2, $3, $4) h',
          [role, table, column, priv],
        );
        const expected =
          role === 'authenticated' &&
          priv === 'SELECT' &&
          column !== 'certificate_id';
        assert.equal(rows[0].h, expected, `${role} ${column} ${priv}`);
      }
  }
});

test("AC2: a learner reads exactly their own row; another learner sees none of A's rows", async () => {
  const userA = await newUser();
  const userB = await newUser();
  await link(await certificate(userA, verifyA), userA, shareA);
  await link(await certificate(userB, verifyB), userB, shareB);
  const own = (user: string) =>
    asRole(
      'authenticated',
      async () =>
        (
          await q(
            'select user_id, share_code from public.certificate_public_links',
          )
        ).rows,
      user,
    );
  assert.deepEqual(await own(userA), [{ user_id: userA, share_code: shareA }]);
  assert.deepEqual(await own(userB), [{ user_id: userB, share_code: shareB }]);
  await asRole(
    'authenticated',
    async () => {
      for (const [where, value] of [
        ['user_id = $1', userA],
        ['share_code = $1', shareA],
      ])
        assert.equal(
          (
            await q(
              `select 1 from public.certificate_public_links where ${where}`,
              [value],
            )
          ).rows.length,
          0,
          where,
        );
      // certificate_id is not readable at all.
      await assert.rejects(
        q('select certificate_id from public.certificate_public_links'),
      );
      await assert.rejects(q('select * from public.certificate_public_links'));
    },
    userB,
  );
  // A stranger and no claims see nothing.
  assert.deepEqual(await own(randomUUID()), []);
  await asRole('authenticated', async () =>
    assert.equal(
      (await q('select share_code from public.certificate_public_links')).rows
        .length,
      0,
    ),
  );
  await reset();
});

test('AC2: learner insert, update and delete fail, even on their own row; other roles cannot read or write', async () => {
  const userA = await newUser();
  const certA = await certificate(userA, verifyA);
  await link(certA, userA, shareA);
  await asRole(
    'authenticated',
    async () => {
      await assert.rejects(
        q(
          `insert into public.certificate_public_links (certificate_id, user_id, share_code)
            values ($1, $2, $3)`,
          [certA, userA, shareB],
        ),
      );
      await assert.rejects(
        q(`update public.certificate_public_links set share_code = $1`, [
          shareB,
        ]),
      );
      await assert.rejects(q('delete from public.certificate_public_links'));
    },
    userA,
  );
  for (const role of ['anon', 'service_role', 'elzero_api'])
    await asRole(role, async () => {
      await assert.rejects(
        q('select share_code from public.certificate_public_links'),
        role,
      );
      await assert.rejects(
        q(
          `insert into public.certificate_public_links (certificate_id, user_id, share_code)
            values ($1, $2, $3)`,
          [certA, userA, shareC],
        ),
        role,
      );
      await assert.rejects(
        q('delete from public.certificate_public_links'),
        role,
      );
    });
  assert.deepEqual(
    (await q('select share_code from public.certificate_public_links')).rows,
    [{ share_code: shareA }],
  );
  await reset();
});

// --- AC3: function privileges --------------------------------------------------

test('AC3: only elzero_api executes set_share and view_shared; both are security definer with search_path ""', async () => {
  for (const fn of [setShare, viewShared]) {
    const { rows } = await q(
      `select p.prosecdef definer, p.proconfig config, p.proacl::text acl
         from pg_proc p where p.oid = to_regprocedure($1)`,
      [fn],
    );
    assert.equal(rows.length, 1, `${fn} exists with that signature`);
    assert.equal(rows[0].definer, true, `${fn} security definer`);
    assert.deepEqual(rows[0].config, ['search_path=""'], `${fn} search_path`);
    assert.doesNotMatch(
      String(rows[0].acl),
      /(^|[{,])=X/,
      `${fn}: no PUBLIC execute`,
    );
    for (const role of roles) {
      const priv = await q('select has_function_privilege($1, $2, $3) h', [
        role,
        fn,
        'EXECUTE',
      ]);
      assert.equal(priv.rows[0].h, role === 'elzero_api', `${role} ${fn}`);
    }
  }
  const returns = await q(
    `select pg_get_function_result(to_regprocedure($1)) a,
            pg_get_function_result(to_regprocedure($2)) b`,
    [setShare, viewShared],
  );
  assert.equal(
    returns.rows[0].a,
    'TABLE(share_code text, shared_at timestamp with time zone)',
  );
  assert.equal(
    returns.rows[0].b,
    'TABLE(status text, printed_name text, issued_at timestamp with time zone, revoked_at timestamp with time zone)',
  );
});

test('AC3: the guard trigger function is executable by no client role and not by elzero_api', async () => {
  const exists = await q('select to_regprocedure($1) p', [guard]);
  assert.ok(exists.rows[0].p, `${guard} exists`);
  for (const role of roles) {
    const { rows } = await q('select has_function_privilege($1, $2, $3) h', [
      role,
      guard,
      'EXECUTE',
    ]);
    assert.equal(rows[0].h, false, role);
  }
  const acl = await q(
    `select coalesce(p.proacl::text, '') acl, p.proconfig config
       from pg_proc p where p.oid = to_regprocedure($1)`,
    [guard],
  );
  assert.doesNotMatch(String(acl.rows[0].acl), /(^|[{,])=X/, 'no PUBLIC');
  assert.deepEqual(acl.rows[0].config, ['search_path=""'], 'search_path');
  const trigger = await q(
    `select t.tgname::text name, t.tgfoid::regprocedure::text fn
       from pg_trigger t where t.tgrelid = to_regclass($1) and not t.tgisinternal`,
    [table],
  );
  assert.equal(trigger.rows.length, 1, 'one trigger');
  assert.equal(trigger.rows[0].fn, 'certificate_public_links_guard()');
});

test('AC3: elzero_api still executes issue and verify, and the schema grants are unchanged', async () => {
  for (const fn of [
    'certificates_private.issue(uuid, text, text)',
    'certificates_private.verify(text)',
  ])
    for (const role of roles) {
      const { rows } = await q('select has_function_privilege($1, $2, $3) h', [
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

test('AC3: calling set_share or view_shared as a client role fails', async () => {
  const user = await newUser();
  await certificate(user, verifyA);
  for (const role of ['anon', 'authenticated', 'service_role'])
    await asRole(
      role,
      async () => {
        await assert.rejects(
          q('select * from certificates_private.set_share($1, true, $2)', [
            user,
            shareA,
          ]),
          role,
        );
        await assert.rejects(
          q('select * from certificates_private.view_shared($1)', [shareA]),
          role,
        );
      },
      user,
    );
  assert.equal(
    (await q('select 1 from public.certificate_public_links')).rows.length,
    0,
  );
  await reset();
});

// --- AC4: rows are never updated ------------------------------------------------

test('AC4: any update of a link row raises certificates_immutable, also as the table owner', async () => {
  const userA = await newUser();
  const userB = await newUser();
  const certA = await certificate(userA, verifyA);
  await certificate(userB, verifyB);
  await link(certA, userA, shareA);
  for (const [column, value] of [
    ['share_code', shareB],
    ['user_id', userB],
    ['created_at', '2020-01-01T00:00:00Z'],
    ['share_code', shareA],
  ] as const) {
    const error = await q(
      `update public.certificate_public_links set ${column} = $1`,
      [value],
    ).catch((e: unknown) => e);
    assert.ok(error instanceof Error, `${column} update refused`);
    assert.match(messageOf(error), /certificates_immutable/, column);
    assert.equal(
      (error as Error & { code?: string }).code,
      '55000',
      `${column} errcode`,
    );
  }
  assert.deepEqual(
    (await q('select user_id, share_code from public.certificate_public_links'))
      .rows,
    [{ user_id: userA, share_code: shareA }],
  );
  // Delete is how a link is turned off: allowed for the owner.
  await q('delete from public.certificate_public_links');
  await reset();
});
