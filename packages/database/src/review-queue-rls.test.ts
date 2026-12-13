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

// #37 (37b) AC1, AC2: migration 0026_review_queue, its two indexes, its
// function privileges and the catalog it must leave alone. The database is
// migrated to idx 25 first and a catalog snapshot of the 0016/0017 objects
// is taken; then hostile default privileges are set (as in
// admin-roles-rls.test.ts) and 0026 is applied, so the migration has to
// revoke explicitly. The functions' behaviour is in review-queue.test.ts.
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

const P = 'manual_review_private';
const clientRoles = ['anon', 'authenticated', 'service_role', 'elzero_api'];
const granted = [
  `${P}.review_queue(uuid, integer)`,
  `${P}.start_check_review(uuid, uuid)`,
  `${P}.reviewer_review(uuid, uuid)`,
  'admin_private.audit_feed(uuid, timestamptz, integer, bigint, integer)',
];
const helpers = [`${P}.check_reviewer(uuid)`, `${P}.assignment_of(uuid)`];
// The 0011, 0016 and 0017 tables 0026 reads; none of them may change.
const legacyTables = [
  'public.assignment_submissions',
  'public.assignment_check_jobs',
  'public.review_rubric_versions',
  'public.review_rubric_criteria',
  'public.manual_review_config',
  'public.manual_reviews',
  'public.manual_review_audit',
  `${P}.reviewers`,
  `${P}.reviewer_audit`,
];
const newIndexes = [
  'assignment_check_jobs_needs_review',
  'manual_review_audit_feed',
];

// Definitions and privileges of everything 0016/0017 own, as text.
async function catalog() {
  const functions = (
    await q(
      `select p.oid::regprocedure::text || ' ' || coalesce(p.proacl::text, '-')
          || E'\\n' || pg_get_functiondef(p.oid) entry
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('manual_review_private', 'grading_private')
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
          || a.attacl::text
         from pg_attribute a
        where a.attrelid = any($1::regclass[]) and a.attacl is not null
       union all
       select conrelid::regclass::text || ' ' || conname || ' '
          || pg_get_constraintdef(oid)
         from pg_constraint where conrelid = any($1::regclass[])
       union all
       select tgrelid::regclass::text || ' ' || pg_get_triggerdef(oid)
         from pg_trigger where tgrelid = any($1::regclass[]) and not tgisinternal
       union all
       select schemaname || '.' || tablename || ' ' || policyname || ' '
          || coalesce(roles::text, '') || ' ' || coalesce(qual, '') || ' '
          || coalesce(with_check, '')
         from pg_policies
        where (schemaname || '.' || tablename) = any($2::text[])
       union all
       select indexrelid::regclass::text || ' ' || pg_get_indexdef(indexrelid)
         from pg_index where indrelid = any($1::regclass[])
           and indexrelid::regclass::text <> all($3::text[])
       order by 1`,
      [legacyTables, legacyTables, newIndexes],
    )
  ).rows.map((r) => String(r.entry));
  return { functions, tables };
}
// Every table privilege a client role holds anywhere outside the catalogs.
const clientTablePrivileges = async () =>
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
        order by 1`,
      [clientRoles],
    )
  ).rows.map((r) => String(r.entry));

let before0026: Awaited<ReturnType<typeof catalog>>;
let tablePrivilegesBefore: string[] = [];

// A copy of the migrations folder whose journal stops at `last`.
async function journalUpTo(last: number) {
  const folder = await mkdtemp(join(tmpdir(), 'elzero-review-queue-'));
  await cp(migrationsFolder, folder, { recursive: true });
  const path = join(folder, 'meta', '_journal.json');
  const journal = JSON.parse(await readFile(path, 'utf8'));
  journal.entries = journal.entries.filter(
    (entry: { idx: number }) => entry.idx <= last,
  );
  await writeFile(path, JSON.stringify(journal));
  return folder;
}

before(async () => {
  const previous = await journalUpTo(25);
  // Up to 0026 only: 0027_admin_actions (37c) replaces audit_feed and
  // approve_rubric again and has its own catalog test.
  const upTo26 = await journalUpTo(26);
  try {
    database = await createTestDatabase(previous);
    before0026 = await catalog();
    tablePrivilegesBefore = await clientTablePrivileges();
    await database.client.exec(`
      alter default privileges grant all on schemas to anon, authenticated, elzero_api, service_role;
      alter default privileges grant all on tables to public, anon, authenticated, elzero_api, service_role;
      alter default privileges grant all on functions to anon, authenticated, elzero_api, service_role;
    `);
    await migrate(database.db, { migrationsFolder: upTo26 });
  } finally {
    await rm(previous, { force: true, recursive: true });
    await rm(upTo26, { force: true, recursive: true });
  }
});
after(() => database.close());

const applied = async () =>
  (await q(`select to_regprocedure('${P}.review_queue(uuid, integer)') p`))
    .rows[0].p;

// --- AC1: migration, journal, indexes --------------------------------------------

test('AC1: journal has idx 26 / 0026_review_queue right after 0025_admin_roles', () => {
  const journal = JSON.parse(
    readFileSync(`${migrationsFolder}/meta/_journal.json`, 'utf8'),
  ) as { entries: { idx: number; tag: string; when: number }[] };
  const entry = journal.entries.find((e) => e.idx === 26);
  const prior = journal.entries.find((e) => e.idx === 25);
  assert.equal(entry?.tag, '0026_review_queue');
  assert.equal(prior?.tag, '0025_admin_roles', '37b is stacked on 37a');
  assert.equal(
    journal.entries.filter((e) => e.idx === 26).length,
    1,
    'one entry with idx 26',
  );
  assert.ok(
    (entry?.when ?? 0) >
      Math.max(...journal.entries.filter((e) => e.idx < 26).map((e) => e.when)),
    'when after every earlier entry',
  );
});

test('AC1: 0026 follows the 0022-0025 conventions and replaces audit_feed', () => {
  const sql = readFileSync(`${migrationsFolder}/0026_review_queue.sql`, 'utf8');
  assert.match(sql, /^--/, 'header comment');
  assert.match(sql, /owner/i, 'header states owner approval');
  assert.match(sql, /--> statement-breakpoint/);
  assert.match(sql, /security definer/i);
  assert.match(sql, /set search_path = ''/);
  for (const message of [
    'review_forbidden',
    'review_conflict',
    'review_not_found',
    'review_invalid',
  ])
    assert.ok(sql.includes(message), message);
  assert.match(
    sql,
    /drop function admin_private\.audit_feed\(\s*uuid,\s*timestamptz,\s*integer,\s*bigint,\s*integer\s*\)/i,
  );
  // 0026 calls the 0017 functions; it never redefines them.
  for (const fn of [
    'open_review',
    'claim_review',
    'save_scores',
    'finalize_review',
    'appeal_review',
    'learner_review',
    'hold_reviewer',
    'lock_for_reviewer',
  ])
    assert.doesNotMatch(
      sql,
      new RegExp(`create (or replace )?function ${P}\\.${fn}\\b`, 'i'),
      fn,
    );
  assert.doesNotMatch(sql, /alter table/i, 'no table change');
});

test('AC1: 0026 applies after 0025 and creates the three reviewer functions', async () => {
  assert.ok(await applied(), 'review_queue exists');
  for (const fn of [...granted, ...helpers])
    assert.ok(
      (await q('select to_regprocedure($1) p', [fn])).rows[0].p,
      `${fn} exists`,
    );
});

test('AC1: the needs_review partial index and the review audit feed index exist', async () => {
  const def = async (name: string) =>
    String(
      (
        await q(
          `select indexdef from pg_indexes where schemaname = 'public' and indexname = $1`,
          [name],
        )
      ).rows[0]?.indexdef ?? '',
    );
  const jobs = await def('assignment_check_jobs_needs_review');
  assert.match(jobs, /ON public\.assignment_check_jobs/);
  assert.match(jobs, /\(updated_at, id\)/);
  assert.match(jobs, /WHERE \(state = 'needs_review'::text\)/);
  const audit = await def('manual_review_audit_feed');
  assert.match(audit, /ON public\.manual_review_audit/);
  assert.match(audit, /\(at DESC, id DESC\)/);
});

test('AC1: audit_feed keeps its arguments and returns review_id as the last column', async () => {
  const { rows } = await q(
    `select pg_get_function_result(
       to_regprocedure('admin_private.audit_feed(uuid, timestamptz, integer, bigint, integer)')) r`,
  );
  const result = String(rows[0].r ?? '');
  assert.match(
    result,
    /^TABLE\(src integer, id bigint, occurred_at timestamp with time zone, action text, actor_id uuid, by_operator boolean, target_user_id uuid, role text, content_version_id uuid, reason text, review_id uuid\)$/,
  );
  assert.equal(
    (
      await q(
        `select count(*)::int n from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'admin_private' and p.proname = 'audit_feed'`,
      )
    ).rows[0].n,
    1,
    'one audit_feed',
  );
});

test('AC1: no 0016/0017 function definition, table check, trigger, policy, index or grant differs', async () => {
  assert.ok(await applied(), '0026 was applied');
  assert.ok(before0026.functions.length > 10, 'snapshot was read');
  const now = await catalog();
  const sig = (entry: string) => entry.split(' ')[0];
  const known = new Set(before0026.functions.map(sig));
  // New functions are allowed; existing ones must be byte-identical.
  assert.deepEqual(
    now.functions.filter((entry) => known.has(sig(entry))),
    before0026.functions,
  );
  assert.deepEqual(now.tables, before0026.tables);
});

// --- AC2: privileges ------------------------------------------------------------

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

test('AC2: only elzero_api executes review_queue, start_check_review, reviewer_review and the new audit_feed', async () => {
  assert.ok(await applied(), '0026 was applied');
  for (const fn of granted) {
    assert.equal(await publicCan(fn), false, `PUBLIC ${fn}`);
    for (const role of clientRoles)
      assert.equal(await can(role, fn), role === 'elzero_api', `${role} ${fn}`);
  }
});

test('AC2: no client role executes check_reviewer, assignment_of or any other new function', async () => {
  assert.ok(await applied(), '0026 was applied');
  for (const fn of helpers) {
    assert.equal(await publicCan(fn), false, `PUBLIC ${fn}`);
    for (const role of clientRoles)
      assert.equal(await can(role, fn), false, `${role} ${fn}`);
  }
  const known = new Set(before0026.functions.map((e) => e.split(' ')[0]));
  const { rows } = await q(
    `select p.oid::regprocedure::text sig
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = $1`,
    [P],
  );
  const grantedSigs = (
    await q(
      `select array_agg(to_regprocedure(f)::text) a from unnest($1::text[]) f`,
      [granted],
    )
  ).rows[0].a as string[];
  for (const { sig } of rows as { sig: string }[]) {
    if (known.has(sig) || grantedSigs.includes(sig)) continue;
    for (const role of clientRoles)
      assert.equal(await can(role, sig), false, `${role} ${sig}`);
  }
});

test('AC2: no client role gains a table privilege', async () => {
  assert.ok(await applied(), '0026 was applied');
  assert.ok(tablePrivilegesBefore.length > 0, 'privileges were read');
  // Tables created by later migrations have their own exact-grant tests
  // (0028: notifications-rls.test.ts); this check covers the tables that
  // existed before 0026.
  const later =
    /^public\.(notification_preferences|notification_consent_events|notifications) /;
  assert.deepEqual(
    (await clientTablePrivileges()).filter((entry) => !later.test(entry)),
    tablePrivilegesBefore,
  );
});

test('AC2: anon, authenticated and service_role calling the new functions are refused', async () => {
  assert.ok(await applied(), '0026 was applied');
  const u = randomUUID();
  await q('insert into auth.users (id) values ($1)', [u]);
  for (const role of ['anon', 'authenticated', 'service_role'])
    for (const call of [
      `select ${P}.review_queue($1, 10)`,
      `select ${P}.start_check_review($1, $1)`,
      `select ${P}.reviewer_review($1, $1)`,
      `select ${P}.check_reviewer($1)`,
      `select ${P}.assignment_of($1)`,
      `select * from admin_private.audit_feed($1, null, null, null, 10)`,
    ])
      await asRole(
        role,
        () =>
          assert.rejects(q(call, [u]), /permission denied/, `${role}: ${call}`),
        u,
      );
  // elzero_api reaches the granted functions but not the helpers.
  for (const call of [
    `select ${P}.check_reviewer($1)`,
    `select ${P}.assignment_of($1)`,
  ])
    await asRole('elzero_api', () =>
      assert.rejects(q(call, [u]), /permission denied/, call),
    );
});
