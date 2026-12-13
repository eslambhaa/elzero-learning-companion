import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { createTestDatabase } from './testing.js';
import { migrationsFolder } from './migrations.js';

// #37 (37c) AC1, AC2, AC3: migration 0027_admin_actions, the widened
// admin_private.audit_events, the function privileges and the catalog 0027
// must leave alone. The database is migrated to idx 26 first; role events
// are written (they must still pass the new checks) and a catalog snapshot
// of the 0017, 0021, 0024, 0025 and 0026 objects is taken; then hostile
// default privileges are set (as in admin-roles-rls.test.ts) and 0027 is
// applied alone, so the migration has to revoke explicitly. The functions'
// behaviour is in admin-actions.test.ts.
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
const file = '0027_admin_actions.sql';
const clientRoles = ['anon', 'authenticated', 'service_role', 'elzero_api'];
const granted = [
  `${S}.xp_ledger_of(uuid, uuid, integer)`,
  `${S}.reverse_xp(uuid, uuid, uuid, text)`,
  `${S}.certificate_of(uuid, uuid, text)`,
  `${S}.revoke_certificate(uuid, uuid, text)`,
  `${S}.rubric_versions(uuid)`,
  `${S}.audit_feed(uuid, timestamptz, integer, bigint, integer)`,
];
const ownerOnly = [
  `${S}.operator_revoke_certificate(text, text)`,
  'manual_review_private.approve_rubric(integer, text)',
];
// Tables of 0017, 0021, 0024 and 0025 that 0027 must not change.
const legacyTables = [
  'public.xp_ledger',
  'public.certificates',
  'public.review_rubric_versions',
  'public.review_rubric_criteria',
  'public.manual_review_config',
  'public.manual_reviews',
  'public.manual_review_audit',
  'manual_review_private.reviewers',
  'manual_review_private.reviewer_audit',
  `${S}.role_grants`,
];
const appendOnly = /admin_audit_append_only/;

// Definitions and privileges of every existing function 0027 must leave
// alone, and every table property it must not change, as text. Only
// approve_rubric (0017) and audit_feed (0026) are replaced; audit_events
// only gains columns, checks and the one partial index
// audit_events_rubric_approve (its grants, RLS, triggers, policies and
// existing indexes stay).
const newIndex = 'admin_private.audit_events_rubric_approve';
async function catalog() {
  const functions = (
    await q(
      `select p.oid::regprocedure::text || ' ' || coalesce(p.proacl::text, '-')
          || E'\\n' || pg_get_functiondef(p.oid) entry
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where (n.nspname in ('xp_private', 'certificates_private',
                 'manual_review_private', 'admin_private')
               or p.oid in ('public.xp_ledger_guard()'::regprocedure,
                 'public.certificates_guard()'::regprocedure))
          and p.proname not in ('approve_rubric', 'audit_feed')
        order by 1`,
    )
  ).rows.map((r) => String(r.entry));
  const tables = (
    await q(
      `select c.oid::regclass::text || ' ' || coalesce(c.relacl::text, '-')
          || ' ' || c.relrowsecurity || c.relforcerowsecurity entry
         from pg_class c where c.oid = any($1::regclass[])
       union all
       select a.attrelid::regclass::text || '.' || a.attname || ' '
          || format_type(a.atttypid, a.atttypmod) || ' ' || a.attnotnull
          || ' ' || coalesce(a.attacl::text, '-')
         from pg_attribute a
        where a.attrelid = any($1::regclass[]) and a.attnum > 0
          and not a.attisdropped
       union all
       select conrelid::regclass::text || ' ' || conname || ' '
          || pg_get_constraintdef(oid)
         from pg_constraint where conrelid = any($1::regclass[])
       union all
       select tgrelid::regclass::text || ' ' || pg_get_triggerdef(oid)
         from pg_trigger
        where (tgrelid = any($1::regclass[])
               or tgrelid = 'admin_private.audit_events'::regclass)
          and not tgisinternal
       union all
       select schemaname || '.' || tablename || ' ' || policyname || ' '
          || coalesce(roles::text, '') || ' ' || coalesce(qual, '') || ' '
          || coalesce(with_check, '')
         from pg_policies
        where (schemaname || '.' || tablename) = any($2::text[])
       union all
       select indexrelid::regclass::text || ' ' || pg_get_indexdef(indexrelid)
         from pg_index
        where indrelid = any($1::regclass[])
           or indrelid = 'admin_private.audit_events'::regclass
       union all
       select 'audit_events ' || coalesce(c.relacl::text, '-') || ' '
          || c.relrowsecurity || c.relforcerowsecurity
         from pg_class c where c.oid = 'admin_private.audit_events'::regclass
       order by 1`,
      [legacyTables, [...legacyTables, `${S}.audit_events`]],
    )
  ).rows.map((r) => String(r.entry));
  return { functions, tables };
}
// Every table, sequence and schema privilege a client role holds anywhere
// outside the catalogs.
const clientPrivileges = async () =>
  (
    await q(
      `select n.nspname || '.' || c.relname || ' ' || r.rolname || ' ' || pr.p entry
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        cross join pg_roles r
        cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'),
          ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) pr(p)
        where c.relkind in ('r', 'v', 'm', 'p')
          and n.nspname not in ('pg_catalog', 'information_schema')
          and n.nspname not like 'pg\\_%'
          and r.rolname = any($1::text[])
          and has_table_privilege(r.oid, c.oid, pr.p)
       union all
       select 'sequence ' || n.nspname || '.' || c.relname || ' ' || r.rolname
          || ' ' || pr.p
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        cross join pg_roles r
        cross join (values ('USAGE'), ('SELECT'), ('UPDATE')) pr(p)
        where c.relkind = 'S'
          and n.nspname not in ('pg_catalog', 'information_schema')
          and r.rolname = any($1::text[])
          and has_sequence_privilege(r.oid, c.oid, pr.p)
       union all
       select 'schema ' || n.nspname || ' ' || r.rolname || ' ' || pr.p
         from pg_namespace n
        cross join pg_roles r
        cross join (values ('USAGE'), ('CREATE')) pr(p)
        where n.nspname not in ('pg_catalog', 'information_schema')
          and n.nspname not like 'pg\\_%'
          and r.rolname = any($1::text[])
          and has_schema_privilege(r.oid, n.oid, pr.p)
       order by 1`,
      [clientRoles],
    )
  ).rows.map((r) => String(r.entry));

let before0027: Awaited<ReturnType<typeof catalog>>;
let privilegesBefore: string[] = [];
let roleEventsBefore: Record<string, unknown>[] = [];

const roleEvents = async () =>
  (
    await q(
      `select id, action, actor_id, operator_name, target_user_id, role, reason
         from ${S}.audit_events order by id`,
    )
  ).rows;

// A copy of the migrations with the journal cut to idx <= max.
async function upTo(max: number) {
  const dir = await mkdtemp(join(tmpdir(), `elzero-admin-actions-${max}-`));
  await cp(migrationsFolder, dir, { recursive: true });
  const path = join(dir, 'meta', '_journal.json');
  const journal = JSON.parse(await readFile(path, 'utf8'));
  journal.entries = journal.entries.filter(
    (entry: { idx: number }) => entry.idx <= max,
  );
  await writeFile(path, JSON.stringify(journal));
  return dir;
}

before(async () => {
  const previous = await upTo(26);
  try {
    database = await createTestDatabase(previous);
  } finally {
    await rm(previous, { force: true, recursive: true });
  }
  // Role events written before 0027: an operator grant and an admin's
  // grant with a reason. The new checks must accept them.
  const admin = randomUUID();
  const target = randomUUID();
  await q('insert into auth.users (id) values ($1), ($2)', [admin, target]);
  await q(`select ${S}.operator_set_role($1, 'admin', true, 'Initial admin')`, [
    admin,
  ]);
  await asRole('elzero_api', () =>
    q(
      `select * from ${S}.set_role($1, $2, 'moderator', true, 'Moderates reports')`,
      [admin, target],
    ),
  );
  roleEventsBefore = await roleEvents();
  before0027 = await catalog();
  privilegesBefore = await clientPrivileges();
  await database.client.exec(`
    alter default privileges grant all on schemas to anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on tables to public, anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on sequences to public, anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on functions to anon, authenticated, elzero_api, service_role;
  `);
  // Apply 0027 alone: later migrations have their own tests.
  const upTo27 = await upTo(27);
  try {
    await migrate(database.db, { migrationsFolder: upTo27 });
  } finally {
    await rm(upTo27, { force: true, recursive: true });
  }
});
after(() => database.close());

const applied = async () =>
  (
    await q(
      `select to_regprocedure('${S}.reverse_xp(uuid, uuid, uuid, text)') p`,
    )
  ).rows[0].p;
const migrationSql = () => {
  const path = `${migrationsFolder}/${file}`;
  assert.ok(existsSync(path), `${file} exists`);
  return readFileSync(path, 'utf8');
};

// --- AC1: migration, journal, conventions ----------------------------------------

test('AC1: journal has idx 27 / 0027_admin_actions right after 0026_review_queue', () => {
  const journal = JSON.parse(
    readFileSync(`${migrationsFolder}/meta/_journal.json`, 'utf8'),
  ) as { entries: { idx: number; tag: string; when: number }[] };
  const entry = journal.entries.find((e) => e.idx === 27);
  const prior = journal.entries.find((e) => e.idx === 26);
  assert.equal(entry?.tag, '0027_admin_actions');
  assert.equal(prior?.tag, '0026_review_queue', '37c is stacked on 37b');
  assert.equal(
    journal.entries.filter((e) => e.idx === 27).length,
    1,
    'one entry with idx 27',
  );
  assert.ok(
    (entry?.when ?? 0) >
      Math.max(...journal.entries.filter((e) => e.idx < 27).map((e) => e.when)),
    'when after every earlier entry',
  );
});

test('AC1: 0027 follows the 0022-0026 conventions and names what it changes', () => {
  const sql = migrationSql();
  assert.match(sql, /^--/, 'header comment');
  assert.match(sql, /owner/i, 'header states owner approval');
  assert.match(sql, /--> statement-breakpoint/);
  assert.match(sql, /security definer/i);
  assert.match(sql, /set search_path = ''/);
  // The same advisory lock key as xp_private.reverse (0021).
  assert.match(sql, /'xp_private\.reverse:'/);
  for (const message of [
    'admin_invalid',
    'admin_forbidden',
    'admin_self_change',
    'admin_target_not_found',
    'admin_not_found',
    'admin_not_reversible',
    'review_invalid',
    'review_not_found',
  ])
    assert.ok(sql.includes(message), message);
  assert.ok(sql.includes("'admin reversal'"), 'fixed learner-visible reason');
  assert.match(
    sql,
    /drop function manual_review_private\.approve_rubric\(\s*integer\s*\)/i,
  );
  assert.match(
    sql,
    /drop function admin_private\.audit_feed\(\s*uuid,\s*timestamptz,\s*integer,\s*bigint,\s*integer\s*\)/i,
  );
  assert.match(sql, /alter table admin_private\.audit_events/i);
  // No other 0017, 0021 or 0024 function is redefined.
  for (const fn of [
    'xp_private\\.(award|reverse|balance)',
    'certificates_private\\.(issue|verify)',
    'manual_review_private\\.(claim_review|save_scores|finalize_review|open_review|set_reviewer)',
    'public\\.(xp_ledger_guard|certificates_guard)',
  ])
    assert.doesNotMatch(
      sql,
      new RegExp(`create (or replace )?function ${fn}\\b`, 'i'),
      fn,
    );
  // No 0017, 0021 or 0024 table is altered.
  assert.doesNotMatch(
    sql,
    /alter table (public\.)?(xp_ledger|certificates|review_rubric_versions|review_rubric_criteria|manual_reviews)\b/i,
  );
});

test('AC1: 0027 applies after 0026 and creates the new functions', async () => {
  assert.ok(await applied(), 'reverse_xp exists');
  for (const fn of [...granted, ...ownerOnly])
    assert.ok(
      (await q('select to_regprocedure($1) p', [fn])).rows[0].p,
      `${fn} exists`,
    );
  assert.equal(
    (
      await q(
        "select to_regprocedure('manual_review_private.approve_rubric(integer)') p",
      )
    ).rows[0].p,
    null,
    'the one-argument approve_rubric is replaced, not overloaded',
  );
  for (const name of ['approve_rubric', 'audit_feed'])
    assert.equal(
      (
        await q(`select count(*)::int n from pg_proc where proname = $1`, [
          name,
        ])
      ).rows[0].n,
      1,
      `one ${name}`,
    );
});

test('AC1: audit_events has the four new nullable columns; target and role are nullable', async () => {
  assert.ok(await applied(), '0027 was applied');
  const { rows } = await q(
    `select column_name c, data_type t, is_nullable n
       from information_schema.columns
      where table_schema = $1 and table_name = 'audit_events'`,
    [S],
  );
  const col = (name: string) => rows.find((r) => r.c === name);
  for (const [name, type] of [
    ['xp_ledger_id', 'uuid'],
    ['xp_delta', 'integer'],
    ['certificate_id', 'uuid'],
    ['rubric_version', 'integer'],
    ['target_user_id', 'uuid'],
    ['role', 'text'],
  ]) {
    assert.equal(col(name)?.t, type, `${name} type`);
    assert.equal(col(name)?.n, 'YES', `${name} nullable`);
  }
  const fks = await q(
    `select 1 from pg_constraint
      where conrelid = to_regclass('admin_private.audit_events') and contype = 'f'`,
  );
  assert.equal(fks.rows.length, 0, 'still no foreign keys on audit_events');
});

test('AC1: audit_events has the widened action and role checks and the shape check', async () => {
  assert.ok(await applied(), '0027 was applied');
  const { rows } = await q(
    `select conname n, pg_get_constraintdef(oid) d from pg_constraint
      where conrelid = 'admin_private.audit_events'::regclass and contype = 'c'`,
  );
  const def = (name: string) => String(rows.find((r) => r.n === name)?.d ?? '');
  const action = def('audit_events_action_check');
  for (const value of [
    'role.grant',
    'role.revoke',
    'xp.reverse',
    'certificate.revoke',
    'rubric.approve',
  ])
    assert.ok(action.includes(`'${value}'`), `action check has ${value}`);
  const role = def('audit_events_role_check');
  assert.match(role, /role IS NULL/i);
  for (const value of ['admin', 'editor', 'publisher', 'reviewer', 'moderator'])
    assert.ok(role.includes(`'${value}'`), `role check has ${value}`);
  assert.ok(def('audit_events_shape').length > 0, 'audit_events_shape');
  // The two 0025 checks on actor and reason stay.
  const all = rows.map((r) => String(r.d)).join('\n');
  assert.match(all, /\(actor_id IS NULL\) <> \(operator_name IS NULL\)/);
  assert.match(all, /\(actor_id IS NULL\) OR \(reason IS NOT NULL\)/);
});

test('AC1: the role events written before 0027 are still there, unchanged', async () => {
  assert.ok(await applied(), '0027 was applied');
  assert.equal(roleEventsBefore.length, 2, 'two role events were written');
  assert.deepEqual(await roleEvents(), roleEventsBefore);
});

test('AC1: no 0017, 0021, 0024, 0025 or 0026 function, table, check, trigger, policy, index or grant differs', async () => {
  assert.ok(await applied(), '0027 was applied');
  assert.ok(before0027.functions.length > 20, 'snapshot was read');
  const now = await catalog();
  const sig = (entry: string) => entry.split(' ')[0];
  const known = new Set(before0027.functions.map(sig));
  // New functions are allowed; existing ones must be byte-identical.
  assert.deepEqual(
    now.functions.filter((entry) => known.has(sig(entry))),
    before0027.functions,
  );
  assert.deepEqual(
    now.tables.filter((entry) => !entry.startsWith(`${newIndex} `)),
    before0027.tables,
  );
});

test('AC1: rubric approvals have their own partial index on audit_events', async () => {
  assert.ok(await applied(), '0027 was applied');
  const { rows } = await q(
    `select pg_get_indexdef(indexrelid) d from pg_index
      where indexrelid = to_regclass($1)
        and indrelid = 'admin_private.audit_events'::regclass`,
    [newIndex],
  );
  assert.equal(rows.length, 1, newIndex);
  const def = String(rows[0].d);
  assert.match(def, /\(rubric_version, occurred_at DESC, id DESC\)/);
  assert.match(def, /WHERE \(action = 'rubric\.approve'::text\)/);
});

// --- AC2: privileges ---------------------------------------------------------------

const can = async (role: string, fn: string) =>
  (
    await q('select has_function_privilege($1, $2, $3) h', [
      role,
      fn,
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
      [fn],
    )
  ).rows[0].h;

test('AC2: only elzero_api executes the five admin action functions and the new audit_feed', async () => {
  assert.ok(await applied(), '0027 was applied');
  for (const fn of granted) {
    assert.equal(await publicCan(fn), false, `PUBLIC ${fn}`);
    for (const role of clientRoles)
      assert.equal(await can(role, fn), role === 'elzero_api', `${role} ${fn}`);
  }
});

test('AC2: no client role executes operator_revoke_certificate, approve_rubric or any other new function', async () => {
  assert.ok(await applied(), '0027 was applied');
  for (const fn of ownerOnly) {
    assert.equal(await publicCan(fn), false, `PUBLIC ${fn}`);
    for (const role of clientRoles)
      assert.equal(await can(role, fn), false, `${role} ${fn}`);
  }
  const known = new Set(before0027.functions.map((e) => e.split(' ')[0]));
  const grantedSigs = (
    await q(
      `select array_agg(to_regprocedure(f)::text) a from unnest($1::text[]) f`,
      [granted],
    )
  ).rows[0].a as string[];
  const { rows } = await q(
    `select p.oid::regprocedure::text sig
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('admin_private', 'manual_review_private',
        'xp_private', 'certificates_private')`,
  );
  for (const { sig } of rows as { sig: string }[]) {
    if (known.has(sig) || grantedSigs.includes(sig)) continue;
    for (const role of clientRoles)
      assert.equal(await can(role, sig), false, `${role} ${sig}`);
  }
});

test('AC2: no client role gains or loses a table, sequence or schema privilege', async () => {
  assert.ok(await applied(), '0027 was applied');
  assert.ok(privilegesBefore.length > 0, 'privileges were read');
  assert.deepEqual(await clientPrivileges(), privilegesBefore);
});

test('AC2: anon, authenticated and service_role calling the new functions are refused', async () => {
  assert.ok(await applied(), '0027 was applied');
  const u = randomUUID();
  await q('insert into auth.users (id) values ($1)', [u]);
  const code = '0123456789abcdefghjkmnpqrstvwxyz';
  for (const role of ['anon', 'authenticated', 'service_role'])
    for (const call of [
      `select ${S}.xp_ledger_of($1, $1, 10)`,
      `select * from ${S}.reverse_xp($1, $1, $1, 'Grading mistake')`,
      `select ${S}.certificate_of($1, $1, null)`,
      `select * from ${S}.revoke_certificate($1, $1, 'Plagiarism found')`,
      `select ${S}.rubric_versions($1)`,
      `select * from ${S}.audit_feed($1, null, null, null, 10)`,
    ])
      await asRole(
        role,
        () =>
          assert.rejects(q(call, [u]), /permission denied/, `${role}: ${call}`),
        u,
      );
  for (const role of clientRoles) {
    await asRole(
      role,
      () =>
        assert.rejects(
          q(`select ${S}.operator_revoke_certificate($1, 'Plagiarism found')`, [
            code,
          ]),
          /permission denied|admin_invalid/,
          `${role} operator_revoke_certificate`,
        ),
      u,
    );
    await asRole(
      role,
      () =>
        assert.rejects(
          q(`select manual_review_private.approve_rubric(1, 'Approve again')`),
          /permission denied|review_invalid/,
          `${role} approve_rubric`,
        ),
      u,
    );
  }
});

// --- AC3: audit_events shape per action, still append-only ---------------------------

type Values = {
  action: string;
  actor?: string | null;
  operator?: string | null;
  target?: string | null;
  role?: string | null;
  reason?: string | null;
  ledger?: string | null;
  delta?: number | null;
  certificate?: string | null;
  rubric?: number | null;
};
const event = (v: Values) =>
  q(
    `insert into ${S}.audit_events
       (action, actor_id, operator_name, target_user_id, role, reason,
        xp_ledger_id, xp_delta, certificate_id, rubric_version)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`,
    [
      v.action,
      v.actor === undefined ? null : v.actor,
      v.operator === undefined ? null : v.operator,
      v.target === undefined ? null : v.target,
      v.role === undefined ? null : v.role,
      v.reason === undefined ? null : v.reason,
      v.ledger === undefined ? null : v.ledger,
      v.delta === undefined ? null : v.delta,
      v.certificate === undefined ? null : v.certificate,
      v.rubric === undefined ? null : v.rubric,
    ],
  );
const xpReverse = (): Values => ({
  action: 'xp.reverse',
  actor: randomUUID(),
  target: randomUUID(),
  reason: 'Grading mistake',
  ledger: randomUUID(),
  delta: -20,
});
const certificateRevoke = (): Values => ({
  action: 'certificate.revoke',
  actor: randomUUID(),
  target: randomUUID(),
  reason: 'Plagiarism found',
  certificate: randomUUID(),
});
const rubricApprove = (): Values => ({
  action: 'rubric.approve',
  operator: 'eslam_owner',
  rubric: 2,
});
const roleGrant = (): Values => ({
  action: 'role.grant',
  actor: randomUUID(),
  target: randomUUID(),
  role: 'editor',
  reason: 'Needs editor access',
});

test('AC3: each new action is accepted in its own shape', async () => {
  assert.ok(await applied(), '0027 was applied');
  await event(xpReverse());
  await event(certificateRevoke());
  // The owner path of a revocation carries a reason too.
  await event({ ...certificateRevoke(), actor: null, operator: 'eslam_owner' });
  await event(rubricApprove());
  await event({ ...rubricApprove(), reason: 'Second rubric for 2027' });
  await event(roleGrant());
});

test('AC3: xp.reverse needs an actor, a target, the ledger id and a negative delta, and nothing else', async () => {
  assert.ok(await applied(), '0027 was applied');
  for (const [name, values] of [
    ['no ledger id', { ...xpReverse(), ledger: null }],
    ['zero delta', { ...xpReverse(), delta: 0 }],
    ['positive delta', { ...xpReverse(), delta: 20 }],
    ['no delta', { ...xpReverse(), delta: null }],
    ['no target', { ...xpReverse(), target: null }],
    ['operator', { ...xpReverse(), actor: null, operator: 'eslam_owner' }],
    ['with a role', { ...xpReverse(), role: 'editor' }],
    ['with a certificate', { ...xpReverse(), certificate: randomUUID() }],
    ['with a rubric version', { ...xpReverse(), rubric: 2 }],
    ['no reason', { ...xpReverse(), reason: null }],
  ] as [string, Values][])
    await assert.rejects(event(values), name);
});

test('AC3: certificate.revoke needs a target, the certificate and a reason, and nothing else', async () => {
  assert.ok(await applied(), '0027 was applied');
  for (const [name, values] of [
    [
      'no reason (owner path)',
      {
        ...certificateRevoke(),
        actor: null,
        operator: 'eslam_owner',
        reason: null,
      },
    ],
    ['no reason', { ...certificateRevoke(), reason: null }],
    ['no certificate', { ...certificateRevoke(), certificate: null }],
    ['no target', { ...certificateRevoke(), target: null }],
    ['with a role', { ...certificateRevoke(), role: 'admin' }],
    ['with a ledger id', { ...certificateRevoke(), ledger: randomUUID() }],
    ['with a delta', { ...certificateRevoke(), delta: -5 }],
    ['with a rubric version', { ...certificateRevoke(), rubric: 3 }],
  ] as [string, Values][])
    await assert.rejects(event(values), name);
});

test('AC3: rubric.approve needs a positive version and names no target, role, ledger or certificate', async () => {
  assert.ok(await applied(), '0027 was applied');
  for (const [name, values] of [
    ['with a target', { ...rubricApprove(), target: randomUUID() }],
    ['version 0', { ...rubricApprove(), rubric: 0 }],
    ['no version', { ...rubricApprove(), rubric: null }],
    ['with a role', { ...rubricApprove(), role: 'reviewer' }],
    ['with a ledger id', { ...rubricApprove(), ledger: randomUUID() }],
    ['with a delta', { ...rubricApprove(), delta: -1 }],
    ['with a certificate', { ...rubricApprove(), certificate: randomUUID() }],
    ['short reason', { ...rubricApprove(), reason: 'ab' }],
  ] as [string, Values][])
    await assert.rejects(event(values), name);
});

test('AC3: role events still need a target and a role and take none of the new columns', async () => {
  assert.ok(await applied(), '0027 was applied');
  for (const [name, values] of [
    ['no target', { ...roleGrant(), target: null }],
    ['no role', { ...roleGrant(), role: null }],
    ['owner role', { ...roleGrant(), role: 'owner' }],
    ['with a ledger id', { ...roleGrant(), ledger: randomUUID() }],
    ['with a delta', { ...roleGrant(), delta: -1 }],
    ['with a certificate', { ...roleGrant(), certificate: randomUUID() }],
    ['with a rubric version', { ...roleGrant(), rubric: 1 }],
    [
      'revoke without target',
      { ...roleGrant(), action: 'role.revoke', target: null },
    ],
  ] as [string, Values][])
    await assert.rejects(event(values), name);
  for (const action of ['xp.grant', 'certificate.issue', 'rubric.draft', ''])
    await assert.rejects(event({ ...xpReverse(), action }), action);
});

test('AC3: audit_events still rejects update, delete and truncate of the new rows, even as the owner', async () => {
  assert.ok(await applied(), '0027 was applied');
  const { rows } = await event(xpReverse());
  const id = rows[0].id;
  await assert.rejects(
    q(`update ${S}.audit_events set xp_delta = -1 where id = $1`, [id]),
    appendOnly,
  );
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
  assert.equal(
    (await q(`select 1 from ${S}.audit_events where id = $1`, [id])).rows
      .length,
    1,
  );
});

test('AC3: no client role reads or writes audit_events directly after 0027', async () => {
  assert.ok(await applied(), '0027 was applied');
  const u = randomUUID();
  for (const role of clientRoles) {
    await asRole(
      role,
      () =>
        assert.rejects(
          q(`select xp_ledger_id from ${S}.audit_events`),
          `${role} select`,
        ),
      u,
    );
    await asRole(
      role,
      () =>
        assert.rejects(
          q(
            `insert into ${S}.audit_events (action, actor_id, target_user_id, reason, xp_ledger_id, xp_delta)
              values ('xp.reverse', $1, $1, 'Self reversal', $1, -5)`,
            [u],
          ),
          `${role} insert`,
        ),
      u,
    );
  }
});
