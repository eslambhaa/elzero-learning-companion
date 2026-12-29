import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { createTestDatabase } from './testing.js';
import { migrationsFolder } from './migrations.js';

// #37 (37a) AC1, AC2, AC7: migration 0025_admin_roles, schema admin_private,
// its two tables (RLS, checks, append-only trigger) and every privilege,
// under the real roles. The database is migrated to idx 24 first, then
// hostile default privileges are set (as in content-admin.test.ts), then
// 0025 is applied, so the migration has to revoke explicitly. The functions'
// behaviour is in admin-roles.test.ts.
let database: Awaited<ReturnType<typeof createTestDatabase>>;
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

const S = 'admin_private';
const tables = ['role_grants', 'audit_events'];
const clientRoles = ['anon', 'authenticated', 'service_role', 'elzero_api'];
const tablePrivileges = [
  'SELECT',
  'INSERT',
  'UPDATE',
  'DELETE',
  'TRUNCATE',
  'REFERENCES',
  'TRIGGER',
];
const granted = [
  'my_roles(uuid)',
  'role_holders(uuid)',
  'set_role(uuid, uuid, text, boolean, text)',
  'audit_feed(uuid, timestamptz, integer, bigint, integer)',
];
const ownerOnly = [
  'operator_set_role(uuid, text, boolean, text)',
  'roles_of(uuid)',
  'hold_admin(uuid)',
  'check_admin(uuid)',
  'valid_reason(text)',
  'reject_mutation()',
];
const appendOnly = /admin_audit_append_only/;

// Execute privileges of every function in the legacy role schemas, per role.
let legacyBefore: string[] = [];
const legacyPrivileges = async () =>
  (
    await q(
      `select n.nspname || '.' || p.proname || '(' ||
          pg_get_function_identity_arguments(p.oid) || ') ' || r.rolname as entry
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        cross join pg_roles r
       where n.nspname in ('content_admin', 'manual_review_private')
         and r.rolname in ('anon', 'authenticated', 'service_role', 'elzero_api')
         and has_function_privilege(r.oid, p.oid, 'EXECUTE')
       union all
      select n.nspname || '.' || c.relname || ' ' || r.rolname || ' ' || pr.p
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        cross join pg_roles r
        cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) pr(p)
       where n.nspname in ('content_admin', 'manual_review_private')
         and c.relkind = 'r'
         and r.rolname in ('anon', 'authenticated', 'service_role', 'elzero_api')
         and has_table_privilege(r.oid, c.oid, pr.p)
       order by 1`,
    )
  ).rows.map((r) => String(r.entry));

before(async () => {
  const previous = await mkdtemp(join(tmpdir(), 'elzero-admin-roles-'));
  try {
    await cp(migrationsFolder, previous, { recursive: true });
    const path = join(previous, 'meta', '_journal.json');
    const journal = JSON.parse(await readFile(path, 'utf8'));
    journal.entries = journal.entries.filter(
      (entry: { idx: number }) => entry.idx < 25,
    );
    await writeFile(path, JSON.stringify(journal));
    database = await createTestDatabase(previous);
  } finally {
    await rm(previous, { force: true, recursive: true });
  }
  legacyBefore = await legacyPrivileges();
  await database.client.exec(`
    alter default privileges grant all on schemas to anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on tables to public, anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on functions to anon, authenticated, elzero_api, service_role;
  `);
  // Apply 0025 alone: later migrations (0026, 37b) have their own tests.
  const upTo25 = await mkdtemp(join(tmpdir(), 'elzero-admin-roles-25-'));
  try {
    await cp(migrationsFolder, upTo25, { recursive: true });
    const path = join(upTo25, 'meta', '_journal.json');
    const journal = JSON.parse(await readFile(path, 'utf8'));
    journal.entries = journal.entries.filter(
      (entry: { idx: number }) => entry.idx <= 25,
    );
    await writeFile(path, JSON.stringify(journal));
    await migrate(database.db, { migrationsFolder: upTo25 });
  } finally {
    await rm(upTo25, { force: true, recursive: true });
  }
});
after(() => database.close());

const user = async () => {
  const id = randomUUID();
  await q('insert into auth.users (id) values ($1)', [id]);
  return id;
};

// --- AC1: migration, tables, RLS ---------------------------------------------

test('AC1: journal has idx 25 / 0025_admin_roles as the last entry, after 0024_certificates', () => {
  const journal = JSON.parse(
    readFileSync(`${migrationsFolder}/meta/_journal.json`, 'utf8'),
  ) as { entries: { idx: number; tag: string; when: number }[] };
  const entry = journal.entries.find((e) => e.idx === 25);
  const prior = journal.entries.find((e) => e.idx === 24);
  assert.equal(entry?.tag, '0025_admin_roles');
  // 0025 assumes PR #135 (0024_certificates) is merged first.
  assert.equal(prior?.tag, '0024_certificates');
  // 0026_review_queue (37b), 0027_admin_actions (37c), 0028_notifications
  // (38a), 0029_analytics (39a), 0030_audit_uuid_ids (#115),
  // 0031_idempotency_key_retention (#101), 0032_code_drafts (#126) and
  // 0033_certificate_public_links (#128), 0034_lesson_read_ids (#81b) and
  // 0037_friend_challenges (#123) may follow; nothing else comes before them.
  const later: Record<number, string> = {
    26: '0026_review_queue',
    27: '0027_admin_actions',
    28: '0028_notifications',
    29: '0029_analytics',
    30: '0030_audit_uuid_ids',
    31: '0031_idempotency_key_retention',
    32: '0032_code_drafts',
    33: '0033_certificate_public_links',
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
  assert.ok(
    journal.entries
      .filter((e) => e.idx > 25)
      .every((e) => later[e.idx] === e.tag),
    'only 0026_review_queue, 0027_admin_actions, 0028_notifications, 0029_analytics, 0030_audit_uuid_ids, 0031_idempotency_key_retention, 0032_code_drafts, 0033_certificate_public_links, 0034_lesson_read_ids, 0035_content_removal, 0036_assignment_review, 0037_friend_challenges, 0038_planner_schedule, 0039_project_showcase, 0040_placement_practical, 0041_code_drafts_script, 0042_assignment_results, 0043_public_sequence_grants, 0044_code_submissions, 0045_placement_draw, 0046_placement_english and 0047_placement_projects after 0025',
  );
  assert.equal(
    journal.entries.filter((e) => e.idx === 25).length,
    1,
    'one entry with idx 25',
  );
  assert.ok(
    (entry?.when ?? 0) >
      Math.max(...journal.entries.filter((e) => e.idx < 25).map((e) => e.when)),
    'when after every earlier entry',
  );
});

test('AC1: 0025 follows the 0022-0024 conventions', () => {
  const sql = readFileSync(`${migrationsFolder}/0025_admin_roles.sql`, 'utf8');
  assert.match(sql, /^--/, 'header comment');
  assert.match(sql, /owner/i, 'header states owner approval');
  assert.match(sql, /--> statement-breakpoint/);
  assert.match(sql, /security definer/i);
  assert.match(sql, /set search_path = ''/);
  assert.match(sql, /pg_catalog\.pg_advisory_xact_lock/);
  assert.match(sql, /'admin_private\.set_role:'/);
  for (const message of [
    'admin_invalid',
    'admin_forbidden',
    'admin_role_not_grantable',
    'admin_self_change',
    'admin_target_not_found',
    'admin_audit_append_only',
  ])
    assert.ok(sql.includes(message), message);
});

test('AC1: schema admin_private and both tables exist with RLS enabled and forced', async () => {
  assert.equal(
    (await q('select 1 from pg_namespace where nspname = $1', [S])).rows.length,
    1,
    'schema admin_private',
  );
  for (const t of tables) {
    const { rows } = await q(
      `select relrowsecurity r, relforcerowsecurity f from pg_class
        where oid = to_regclass($1)`,
      [`${S}.${t}`],
    );
    assert.equal(rows.length, 1, `${t} exists`);
    assert.equal(rows[0].r, true, `${t} RLS enabled`);
    assert.equal(rows[0].f, true, `${t} RLS forced`);
  }
});

test('AC1: each table has only the owner policy, for no client role', async () => {
  for (const t of tables) {
    const { rows } = await q(
      `select roles::text[] roles from pg_policies
        where schemaname = $1 and tablename = $2`,
      [S, t],
    );
    assert.ok(rows.length >= 1, `${t} has a policy`);
    for (const row of rows)
      for (const role of row.roles as string[])
        assert.ok(
          !['public', ...clientRoles].includes(role),
          `${t} policy for ${role}`,
        );
  }
});

test('AC1: the audit feed index is on (occurred_at desc, id desc)', async () => {
  const { rows } = await q(
    `select indexdef from pg_indexes
      where schemaname = $1 and tablename = 'audit_events' and indexname = 'audit_events_feed'`,
    [S],
  );
  assert.equal(rows.length, 1, 'audit_events_feed');
  assert.match(String(rows[0].indexdef), /occurred_at DESC, id DESC/);
});

test('AC1: role_grants holds only admin and moderator, once per user, for existing users', async () => {
  const u = await user();
  const grant = (id: string, role: string) =>
    q(`insert into ${S}.role_grants (user_id, role) values ($1, $2)`, [
      id,
      role,
    ]);
  await grant(u, 'admin');
  await grant(u, 'moderator');
  for (const role of ['editor', 'publisher', 'reviewer', 'owner', 'Admin'])
    await assert.rejects(grant(u, role), role);
  await assert.rejects(grant(u, 'admin'), 'primary key (user_id, role)');
  await assert.rejects(grant(randomUUID(), 'moderator'), 'FK to auth.users');
  const { rows } = await q(
    `select granted_at is not null and granted_at > now() - interval '1 minute' recent
       from ${S}.role_grants where user_id = $1`,
    [u],
  );
  assert.deepEqual(rows, [{ recent: true }, { recent: true }]);
});

const event = (values: {
  action?: string;
  actor?: string | null;
  operator?: string | null;
  target?: string;
  role?: string;
  reason?: string | null;
}) =>
  q(
    `insert into ${S}.audit_events (action, actor_id, operator_name, target_user_id, role, reason)
      values ($1, $2, $3, $4, $5, $6) returning id, occurred_at`,
    [
      values.action ?? 'role.grant',
      values.actor === undefined ? randomUUID() : values.actor,
      values.operator === undefined ? null : values.operator,
      values.target ?? randomUUID(),
      values.role ?? 'editor',
      values.reason === undefined ? 'Needs editor access' : values.reason,
    ],
  );

test('AC1: audit_events keeps bare uuids (no FK), an identity id and a default time', async () => {
  // Neither actor nor target needs an account: the event outlives it.
  const { rows } = await event({ actor: randomUUID(), target: randomUUID() });
  assert.equal(rows.length, 1);
  assert.ok(Number(rows[0].id) > 0);
  assert.ok(
    Date.now() - new Date(rows[0].occurred_at as string).getTime() < 60_000,
  );
  await assert.rejects(
    q(
      `insert into ${S}.audit_events (id, action, actor_id, target_user_id, role, reason)
        values (999999, 'role.grant', $1, $2, 'editor', 'Valid reason')`,
      [randomUUID(), randomUUID()],
    ),
    'id is generated always',
  );
  const fks = await q(
    `select 1 from pg_constraint
      where conrelid = to_regclass('admin_private.audit_events') and contype = 'f'`,
  );
  assert.equal(fks.rows.length, 0, 'no foreign keys on audit_events');
});

test('AC1: audit_events checks action, role, actor xor operator, and a reason for app actors', async () => {
  for (const action of ['role.grant', 'role.revoke']) await event({ action });
  for (const action of ['grant', 'role.delete', 'content.publish', ''])
    await assert.rejects(event({ action }), action);
  for (const role of ['admin', 'editor', 'publisher', 'reviewer', 'moderator'])
    await event({ role });
  await assert.rejects(event({ role: 'owner' }), 'owner');
  await assert.rejects(event({ actor: null, operator: null }), 'no actor');
  await assert.rejects(
    event({ actor: randomUUID(), operator: 'eslam_owner' }),
    'both actor and operator',
  );
  await assert.rejects(event({ reason: null }), 'app actor without reason');
  // The owner SQL path may omit the reason.
  await event({ actor: null, operator: 'eslam_owner', reason: null });
  await assert.rejects(
    q(
      `insert into ${S}.audit_events (action, actor_id, role, reason)
      values ('role.grant', $1, 'editor', 'Valid reason')`,
      [randomUUID()],
    ),
    'target_user_id is required',
  );
});

test('AC1: audit_events reason is trimmed, 3-500 characters, not blank, without control or format characters', async () => {
  for (const reason of [
    'abc',
    'x'.repeat(500),
    'ترقية إلى محرر للمحتوى',
    'Promote: editor (ticket 37)',
    'two  inner  spaces',
  ])
    await event({ reason });
  for (const [name, reason] of [
    ['empty', ''],
    ['2 characters', 'ab'],
    ['501 characters', 'x'.repeat(501)],
    ['blank', '     '],
    ['leading space', ' abc'],
    ['trailing space', 'abc '],
    ['line feed', 'abc\ndef'],
    ['carriage return', 'abc\rdef'],
    ['tab', 'abc\tdef'],
    ['bell', 'abc\u0007def'],
    ['delete', 'abc\u007fdef'],
    ['C1 control', 'abc\u0085def'],
    ['zero-width space', 'abc\u200bdef'],
    ['right-to-left override', 'abc\u202edef'],
    ['Arabic letter mark', 'abc\u061cdef'],
    ['byte order mark', 'abc\ufeffdef'],
    ['soft hyphen', 'abc\u00addef'],
    ['tag character', 'abc\u{e0041}def'],
    ['no-break spaces only', '\u00a0\u00a0\u00a0'],
    ['leading no-break space', '\u00a0abc'],
    ['trailing ideographic space', 'abc\u3000'],
    ['not NFC', 'Cafe\u0301 team'],
    ['line separator', 'abc\u2028def'],
    ['paragraph separator', 'abc\u2029def'],
  ])
    await assert.rejects(event({ reason }), name);
  // Inner Unicode spaces and NFC text are fine.
  await event({ reason: 'abc\u00a0def' });
  await event({ reason: 'Caf\u00e9 team' });
  // The same rule holds on the owner path when a reason is given.
  await assert.rejects(
    event({ actor: null, operator: 'eslam_owner', reason: 'ab' }),
    'owner path short reason',
  );
});

// --- AC7: append-only, even for the owner --------------------------------------

test('AC7: audit_events rejects update, delete and truncate, even as the owner', async () => {
  const { rows } = await event({});
  const id = rows[0].id;
  await assert.rejects(
    q(`update ${S}.audit_events set reason = 'Changed reason' where id = $1`, [
      id,
    ]),
    appendOnly,
  );
  await assert.rejects(
    q(`delete from ${S}.audit_events where id = $1`, [id]),
    appendOnly,
  );
  await assert.rejects(q(`truncate ${S}.audit_events`), appendOnly);
  // A statement that matches no row is refused too (statement trigger).
  await assert.rejects(
    q(`delete from ${S}.audit_events where id = -1`),
    appendOnly,
  );
  assert.equal(
    (await q(`select 1 from ${S}.audit_events where id = $1`, [id])).rows
      .length,
    1,
  );
});

test('AC7: audit_events_append_only is a before statement trigger for update, delete and truncate', async () => {
  const { rows } = await q(
    `select t.tgtype, p.proname from pg_trigger t join pg_proc p on p.oid = t.tgfoid
      where t.tgrelid = to_regclass('admin_private.audit_events')
        and t.tgname = 'audit_events_append_only'`,
  );
  assert.equal(rows.length, 1, 'trigger exists');
  const type = Number(rows[0].tgtype);
  assert.equal(type & 1, 0, 'statement level');
  assert.equal(type & 2, 2, 'before');
  assert.equal(type & 8, 8, 'delete');
  assert.equal(type & 16, 16, 'update');
  assert.equal(type & 32, 32, 'truncate');
  assert.equal(rows[0].proname, 'reject_mutation');
});

// --- AC1/AC2: privileges --------------------------------------------------------

test('AC1: no client role or elzero_api has any privilege on either table', async () => {
  for (const t of tables)
    for (const role of clientRoles)
      for (const priv of tablePrivileges)
        assert.equal(
          (
            await q('select has_table_privilege($1, $2, $3) h', [
              role,
              `${S}.${t}`,
              priv,
            ])
          ).rows[0].h,
          false,
          `${role} ${priv} ${t}`,
        );
});

test('AC1: no client role can read or write either table directly', async () => {
  const u = await user();
  await q(
    `insert into ${S}.role_grants (user_id, role) values ($1, 'moderator')`,
    [u],
  );
  for (const role of clientRoles)
    for (const t of tables) {
      await asRole(
        role,
        () =>
          assert.rejects(q(`select * from ${S}.${t}`), `${role} select ${t}`),
        u,
      );
    }
  for (const role of clientRoles) {
    await asRole(
      role,
      () =>
        assert.rejects(
          q(
            `insert into ${S}.role_grants (user_id, role) values ($1, 'admin')`,
            [u],
          ),
          `${role} insert role_grants`,
        ),
      u,
    );
    await asRole(
      role,
      () =>
        assert.rejects(
          q(
            `insert into ${S}.audit_events (action, actor_id, target_user_id, role, reason)
              values ('role.grant', $1, $1, 'admin', 'Self promotion')`,
            [u],
          ),
          `${role} insert audit_events`,
        ),
      u,
    );
  }
  assert.equal(
    (
      await q(
        `select 1 from ${S}.role_grants where user_id = $1 and role = 'admin'`,
        [u],
      )
    ).rows.length,
    0,
  );
});

test('AC2: only elzero_api uses the schema; nobody but the owner creates in it', async () => {
  for (const role of clientRoles) {
    const { rows } = await q(
      `select has_schema_privilege($1, $2, 'USAGE') u, has_schema_privilege($1, $2, 'CREATE') c`,
      [role, S],
    );
    assert.equal(rows[0].u, role === 'elzero_api', `${role} USAGE`);
    assert.equal(rows[0].c, false, `${role} CREATE`);
  }
});

const can = async (role: string, fn: string) =>
  (
    await q('select has_function_privilege($1, $2, $3) h', [
      role,
      `${S}.${fn}`,
      'EXECUTE',
    ])
  ).rows[0].h;
const publicCan = async (fn: string) =>
  (
    await q(
      `select exists (
         select 1 from aclexplode(coalesce(
           (select proacl from pg_proc where oid = $1::regprocedure),
           acldefault('f', (select proowner from pg_proc where oid = $1::regprocedure))))
          where grantee = 0 and privilege_type = 'EXECUTE') h`,
      [`${S}.${fn}`],
    )
  ).rows[0].h;

test('AC2: only elzero_api executes my_roles, role_holders, set_role and audit_feed', async () => {
  for (const fn of granted) {
    assert.equal(await publicCan(fn), false, `PUBLIC ${fn}`);
    for (const role of clientRoles)
      assert.equal(await can(role, fn), role === 'elzero_api', `${role} ${fn}`);
  }
});

test('AC2: operator_set_role, the helpers and the trigger function are executable by no client role', async () => {
  for (const fn of ownerOnly) {
    assert.equal(await publicCan(fn), false, `PUBLIC ${fn}`);
    for (const role of clientRoles)
      assert.equal(await can(role, fn), false, `${role} ${fn}`);
  }
});

test('AC2: admin_private holds no function beyond the granted and owner-only ones', async () => {
  const { rows } = await q(
    `select p.oid::regprocedure::text sig
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = $1`,
    [S],
  );
  const norm = (sig: string) =>
    sig
      .replace(/^admin_private\./, '')
      .replace(/timestamptz/g, 'timestamp with time zone')
      .replace(/\s+/g, '');
  const known = [...granted, ...ownerOnly].map(norm);
  const present = rows.map((r) => String(r.sig));
  for (const fn of known)
    assert.ok(present.map(norm).includes(fn), `${fn} exists`);
  for (const sig of present) {
    if (known.includes(norm(sig))) continue;
    // Any extra internal function must not be executable by a client role.
    for (const role of clientRoles)
      assert.equal(
        (
          await q('select has_function_privilege($1, $2, $3) h', [
            role,
            sig,
            'EXECUTE',
          ])
        ).rows[0].h,
        false,
        `${role} ${sig}`,
      );
  }
});

test('AC2: a client role calling the functions directly is refused', async () => {
  const u = await user();
  for (const role of ['anon', 'authenticated', 'service_role'])
    await asRole(
      role,
      () =>
        assert.rejects(
          q(`select ${S}.my_roles($1)`, [u]),
          /permission denied/,
          `${role} my_roles`,
        ),
      u,
    );
  for (const role of clientRoles)
    await asRole(
      role,
      () =>
        assert.rejects(
          q(
            `select ${S}.operator_set_role($1, 'admin', true, 'Self promotion')`,
            [u],
          ),
          /permission denied|admin_invalid/,
          `${role} operator_set_role`,
        ),
      u,
    );
  assert.equal(
    (
      await q(
        `select 1 from ${S}.role_grants where user_id = $1 and role = 'admin'`,
        [u],
      )
    ).rows.length,
    0,
  );
});

test('AC2: the 0007 and 0017 grants are unchanged by 0025', async () => {
  assert.ok(legacyBefore.length > 0, 'legacy privileges were read');
  assert.ok(
    (
      await q(
        "select to_regprocedure('admin_private.set_role(uuid, uuid, text, boolean, text)') p",
      )
    ).rows[0].p,
    '0025 was applied',
  );
  assert.deepEqual(await legacyPrivileges(), legacyBefore);
});
