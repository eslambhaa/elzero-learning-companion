import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { migrate } from 'drizzle-orm/pglite/migrator';
import * as shared from '@elzero/shared';
import { createTestDatabase } from './testing.js';
import { migrationsFolder } from './migrations.js';

// #39 (39a) AC1-AC5, AC9, AC12, AC13 (SQL part): migration 0029_analytics,
// the empty analytics_private schema, its security-definer functions,
// their grants, the admin check, the argument checks and the source
// allow-list of their bodies. The database is migrated to every entry
// before 0029, the catalog is recorded, hostile default privileges are set
// (as in admin-actions-rls.test.ts) and 0029 is applied alone, so the
// migration has to revoke explicitly. Metric behaviour is in
// analytics.test.ts.
let database: Awaited<ReturnType<typeof createTestDatabase>>;
const q = (text: string, params: unknown[] = []) =>
  database.client.query<Record<string, unknown>>(text, params);
async function asRole<T>(role: string, fn: () => Promise<T>) {
  await database.client.exec(`set session authorization ${role}`);
  try {
    return await fn();
  } finally {
    await database.client.exec('set session authorization postgres');
  }
}

const S = 'analytics_private';
const tag = '0029_analytics';
const clientRoles = ['anon', 'authenticated', 'service_role', 'elzero_api'];
const signature = '(uuid, timestamp with time zone, integer, integer)';
const publicFunctions = ['activation', 'retention', 'stage_funnel'];
const api = shared as unknown as Record<string, unknown>;

type Entry = { idx: number; tag: string; when: number };
const journal = () =>
  (
    JSON.parse(
      readFileSync(`${migrationsFolder}/meta/_journal.json`, 'utf8'),
    ) as { entries: Entry[] }
  ).entries;

// A copy of the migrations with the journal cut to tags numbered <= max.
async function upTo(max: number) {
  const dir = await mkdtemp(join(tmpdir(), `elzero-analytics-${max}-`));
  await cp(migrationsFolder, dir, { recursive: true });
  const path = join(dir, 'meta', '_journal.json');
  const parsed = JSON.parse(await readFile(path, 'utf8'));
  parsed.entries = parsed.entries.filter(
    (entry: Entry) => Number(entry.tag.slice(0, 4)) <= max,
  );
  await writeFile(path, JSON.stringify(parsed));
  return dir;
}

// Every relation (indexes aside), policy, column privilege, schema
// privilege and function outside analytics_private, as text.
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
      where nspname not in ('pg_catalog', 'information_schema', '${S}')
        and nspname not like 'pg\\_%'
     union all
     select 'fn ' || p.oid::regprocedure::text || ' '
        || coalesce(p.proacl::text, '-') || ' ' || md5(pg_get_functiondef(p.oid))
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname not in ('pg_catalog', 'information_schema', '${S}')
        and n.nspname not like 'pg\\_%' and p.prokind in ('f', 'p')
     order by 1`,
  );
  return rows.rows.map((r) => String(r.entry));
}
let before0029: string[] = [];

before(async () => {
  const previous = await upTo(28);
  try {
    database = await createTestDatabase(previous);
  } finally {
    await rm(previous, { force: true, recursive: true });
  }
  before0029 = await catalog();
  await database.client.exec(`
    alter default privileges grant all on schemas to anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on tables to public, anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on sequences to public, anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on functions to anon, authenticated, elzero_api, service_role;
  `);
  // Apply 0029 alone: later migrations have their own tests.
  const upTo29 = await upTo(29);
  try {
    await migrate(database.db, { migrationsFolder: upTo29 });
  } finally {
    await rm(upTo29, { force: true, recursive: true });
  }
});
after(() => database.close());

const user = async () => {
  const id = randomUUID();
  await q('insert into auth.users (id) values ($1)', [id]);
  await q('insert into public.profiles (user_id) values ($1)', [id]);
  return id;
};
const withRole = async (role: string) => {
  const id = await user();
  if (role === 'admin' || role === 'moderator')
    await q(
      'insert into admin_private.role_grants (user_id, role) values ($1, $2)',
      [id, role],
    );
  if (role === 'editor' || role === 'publisher')
    await q(
      'insert into content_admin.grants (user_id, role) values ($1, $2)',
      [id, role],
    );
  if (role === 'reviewer')
    await q(
      'insert into manual_review_private.reviewers (user_id) values ($1)',
      [id],
    );
  return id;
};
// Calls one public function as the API role; the third argument is weeks
// (activation, retention) or inactive_days (stage_funnel).
const call = (
  fn: string,
  actor: string,
  asOf: string | null,
  third: number | null,
  minCell: number | null,
) =>
  asRole('elzero_api', () =>
    q(
      `select ${S}.${fn}($1::uuid, $2::timestamptz, $3::integer, $4::integer) r`,
      [actor, asOf, third, minCell],
    ),
  );
const validThird = (fn: string) => (fn === 'stage_funnel' ? 14 : 12);
const functions = async () =>
  (
    await q(
      `select p.oid, p.oid::regprocedure::text fn, p.proname name,
          p.prosecdef definer, p.provolatile volatility,
          coalesce(array_to_string(p.proconfig, ','), '') config,
          p.proowner = (select relowner from pg_class
            where oid = 'public.profiles'::regclass) owned,
          pg_get_functiondef(p.oid) body,
          has_function_privilege('elzero_api', p.oid, 'EXECUTE') elzero_api,
          has_function_privilege('authenticated', p.oid, 'EXECUTE') authenticated,
          has_function_privilege('anon', p.oid, 'EXECUTE') anon,
          has_function_privilege('service_role', p.oid, 'EXECUTE') service_role,
          has_function_privilege('public', p.oid, 'EXECUTE') public
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = $1`,
      [S],
    )
  ).rows;

// --- AC1: migration and journal --------------------------------------------------

test('AC1: journal has 0029_analytics once, right after 0028_notifications, followed only by 0030_audit_uuid_ids, 0031_idempotency_key_retention and 0032_code_drafts', () => {
  const entries = journal();
  const mine = entries.filter((e) => e.tag === tag);
  assert.equal(mine.length, 1, 'one 0029_analytics entry');
  const entry = mine[0];
  assert.ok(existsSync(`${migrationsFolder}/${tag}.sql`), 'SQL file');
  assert.equal(entry.idx, 29, 'idx 29');
  // Only 0030_audit_uuid_ids (#115), 0031_idempotency_key_retention (#101)
  // and 0032_code_drafts (#126) may follow 0029.
  const following: Record<number, string> = {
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
  const later = entries.filter((e) => e.idx > entry.idx);
  assert.ok(
    later.every((e) => following[e.idx] === e.tag),
    'only 0030_audit_uuid_ids, 0031_idempotency_key_retention, 0032_code_drafts, 0033_certificate_public_links, 0034_lesson_read_ids, 0035_content_removal, 0036_assignment_review, 0037_friend_challenges, 0038_planner_schedule, 0039_project_showcase, 0040_placement_practical, 0041_code_drafts_script, 0042_assignment_results, 0043_public_sequence_grants, 0044_code_submissions, 0045_placement_draw, 0046_placement_english and 0047_placement_projects come after 0029',
  );
  const prior = entries.find((e) => e.idx === 28);
  assert.equal(prior?.tag, '0028_notifications', 'stacked on 0028');
  const others = entries.filter((e) => e !== entry && !later.includes(e));
  assert.ok(
    others.every((e) => Number(e.tag.slice(0, 4)) < 29),
    'no other entry numbered 0029 or later',
  );
  assert.ok(
    entry.when > Math.max(...others.map((e) => e.when)),
    'when after every earlier entry',
  );
});

test('AC1: 0029 follows the migration conventions and writes down its down-path', () => {
  const sql = readFileSync(`${migrationsFolder}/${tag}.sql`, 'utf8');
  assert.match(sql, /^--/, 'header comment');
  assert.match(sql, /--> statement-breakpoint/);
  assert.match(sql, /create schema analytics_private/i);
  assert.match(sql, /security definer/i);
  assert.match(sql, /set search_path = ''/);
  assert.match(
    sql,
    /^--.*\bdown[- ]?(path|migration)\b/im,
    'a comment states the down-path',
  );
  assert.doesNotMatch(
    sql,
    /create\s+(unlogged\s+|temp(orary)?\s+)?(table|view|materialized\s+view)\b/i,
    'no table, view or materialised view',
  );
  assert.doesNotMatch(sql, /\b(alter|drop)\s+(table|policy)\b/i);
  assert.doesNotMatch(sql, /\bcreate\s+policy\b/i);
});

// --- AC2: nothing else changes ------------------------------------------------------

test('AC2: 0029 adds no relation and changes no existing table, column, policy, schema or function privilege', async () => {
  const applied = await q(`select to_regnamespace('${S}') s`);
  assert.ok(applied.rows[0].s, `${S} exists`);
  const now = await catalog();
  const added = now.filter((entry) => !before0029.includes(entry));
  const removed = before0029.filter((entry) => !now.includes(entry));
  assert.deepEqual(added, [], 'nothing added or changed');
  assert.deepEqual(removed, [], 'nothing removed or changed');
  const relations = await q(
    `select count(*)::int n from pg_class c
       join pg_namespace n on n.oid = c.relnamespace where n.nspname = $1`,
    [S],
  );
  assert.equal(relations.rows[0].n, 0, `${S} holds no relation`);
});

// --- AC3: definer functions and grants ------------------------------------------

test('AC3: the three public functions exist with the spec signature', async () => {
  for (const fn of publicFunctions) {
    const { rows } = await q(`select to_regprocedure($1) p`, [
      `${S}.${fn}${signature}`,
    ]);
    assert.ok(rows[0].p, `${S}.${fn}${signature}`);
  }
});

test('AC3/AC13: every analytics function is a stable security definer with an empty search_path, owned by the migration owner', async () => {
  const rows = await functions();
  assert.ok(rows.length >= 3, `at least three functions, found ${rows.length}`);
  for (const row of rows) {
    assert.equal(row.definer, true, `${row.fn} security definer`);
    assert.match(String(row.config), /search_path=""/, `${row.fn} search_path`);
    assert.equal(row.owned, true, `${row.fn} owned by the migration owner`);
    // A non-volatile function cannot write, so a read changes nothing.
    assert.ok(
      ['s', 'i'].includes(String(row.volatility)),
      `${row.fn} is stable, not volatile`,
    );
  }
});

test('AC3: only elzero_api executes activation, retention and stage_funnel; no client role executes a helper', async () => {
  const rows = await functions();
  for (const row of rows) {
    const exposed = publicFunctions.includes(String(row.name));
    assert.equal(row.elzero_api, exposed, `${row.fn} elzero_api`);
    for (const role of ['authenticated', 'anon', 'service_role', 'public'])
      assert.equal(row[role], false, `${row.fn} not executable by ${role}`);
  }
  for (const fn of publicFunctions)
    assert.ok(
      rows.some((row) => row.name === fn && row.elzero_api),
      `${fn} granted`,
    );
});

test('AC3: analytics_private is used only by elzero_api and nobody can create in it', async () => {
  const { rows } = await q(
    `select r.rolname role, has_schema_privilege(r.oid, n.oid, 'USAGE') usage,
        has_schema_privilege(r.oid, n.oid, 'CREATE') "create"
       from pg_namespace n cross join pg_roles r
      where n.nspname = $1 and r.rolname = any($2::text[])`,
    [S, clientRoles],
  );
  assert.equal(rows.length, clientRoles.length, 'schema exists');
  for (const row of rows) {
    assert.equal(row.usage, row.role === 'elzero_api', `${row.role} usage`);
    assert.equal(row.create, false, `${row.role} create`);
  }
});

test('AC3: anon, authenticated and service_role are refused on every analytics function', async () => {
  const admin = await withRole('admin');
  for (const role of ['anon', 'authenticated', 'service_role'])
    for (const fn of publicFunctions)
      await assert.rejects(
        asRole(role, () =>
          q(`select ${S}.${fn}($1, now(), $2, 5)`, [admin, validThird(fn)]),
        ),
        /permission denied/,
        `${role}: ${fn}`,
      );
});

// --- AC4: admin only -----------------------------------------------------------------

test('AC4: each public function refuses a learner, editor, publisher, reviewer and moderator with admin_forbidden', async () => {
  const asOf = new Date().toISOString();
  for (const role of [
    'learner',
    'editor',
    'publisher',
    'reviewer',
    'moderator',
  ]) {
    const actor = await withRole(role);
    for (const fn of publicFunctions) {
      await assert.rejects(
        call(fn, actor, asOf, validThird(fn), 5),
        /admin_forbidden/,
        `${role}: ${fn}`,
      );
      // The admin check comes before the argument checks.
      await assert.rejects(
        call(fn, actor, asOf, 0, 4),
        /admin_forbidden/,
        `${role}: ${fn} with bad arguments`,
      );
    }
  }
  const stranger = randomUUID();
  for (const fn of publicFunctions)
    await assert.rejects(
      call(fn, stranger, asOf, validThird(fn), 5),
      /admin_forbidden/,
      `unknown user: ${fn}`,
    );
});

test('AC4: an admin can call each public function', async () => {
  const admin = await withRole('admin');
  const asOf = new Date().toISOString();
  for (const fn of publicFunctions)
    await call(fn, admin, asOf, validThird(fn), 5);
});

// --- AC9 / AC12: argument checks --------------------------------------------------

test('AC9/AC12: out-of-range arguments raise analytics_invalid, for an admin too', async () => {
  const admin = await withRole('admin');
  const now = Date.now();
  const asOf = new Date(now).toISOString();
  const ahead = (minutes: number) =>
    new Date(now + minutes * 60_000).toISOString();
  const cases: [string, string | null, number | null, number | null, string][] =
    [];
  for (const fn of publicFunctions) {
    const third = validThird(fn);
    cases.push(
      [fn, asOf, third, 4, 'min_cell 4'],
      [fn, asOf, third, 0, 'min_cell 0'],
      [fn, asOf, third, null, 'null min_cell'],
      [fn, null, third, 5, 'null as_of'],
      [fn, ahead(6), third, 5, 'as_of 6 minutes ahead'],
      [fn, asOf, null, 5, 'null weeks or inactive_days'],
    );
  }
  for (const fn of ['activation', 'retention'])
    cases.push([fn, asOf, 0, 5, 'weeks 0'], [fn, asOf, 27, 5, 'weeks 27']);
  cases.push(
    ['stage_funnel', asOf, 6, 5, 'inactive_days 6'],
    ['stage_funnel', asOf, 91, 5, 'inactive_days 91'],
  );
  for (const [fn, at, third, minCell, why] of cases)
    await assert.rejects(
      call(fn, admin, at, third, minCell),
      /analytics_invalid/,
      `${fn}: ${why}`,
    );
  // The edges are accepted, and a larger minimum cell is allowed.
  for (const fn of ['activation', 'retention'])
    for (const weeks of [1, 26]) await call(fn, admin, asOf, weeks, 5);
  for (const days of [7, 90]) await call('stage_funnel', admin, asOf, days, 5);
  for (const fn of publicFunctions) {
    await call(fn, admin, ahead(4), validThird(fn), 5);
    await call(fn, admin, asOf, validThird(fn), 10);
  }
});

// --- AC13: read-only ------------------------------------------------------------------

test('AC13: the public functions run inside a read-only repeatable read transaction', async () => {
  const admin = await withRole('admin');
  await asRole('elzero_api', async () => {
    await database.client.exec(
      'begin transaction isolation level repeatable read read only',
    );
    try {
      for (const fn of publicFunctions)
        await q(`select ${S}.${fn}($1, now(), $2, 5)`, [admin, validThird(fn)]);
    } finally {
      await database.client.exec('rollback');
    }
  });
});

// --- AC5: source allow-list ------------------------------------------------------

// Removes SQL comments so wording in a comment is not read as a reference.
const stripComments = (body: string) =>
  body.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ');
// The 'schema.name' references to an application schema in a body, and the
// forbidden identifiers it contains.
function scan(
  body: string,
  schemas: string[],
  allowed: string[],
  forbidden: string[],
) {
  const text = stripComments(body).toLowerCase();
  const outside: string[] = [];
  for (const match of text.matchAll(
    /(?<![a-z0-9_."])"?([a-z_][a-z0-9_]*)"?\s*\.\s*"?([a-z_][a-z0-9_]*)"?/g,
  )) {
    const [schemaName, name] = [match[1], match[2]];
    if (!schemas.includes(schemaName) || schemaName === S) continue;
    const ref = `${schemaName}.${name}`;
    if (!allowed.includes(ref)) outside.push(ref);
  }
  const hits = forbidden.filter((entry) => {
    const parts = entry.toLowerCase().split('.');
    // auth.users is checked as written; any other entry by its last part.
    const id = parts[0] === 'auth' ? parts.join('.') : (parts.at(-1) as string);
    const escaped = id.replace(/\./g, '\\s*\\.\\s*');
    return new RegExp(`(^|[^a-z0-9_])${escaped}($|[^a-z0-9_])`).test(text);
  });
  return { outside, hits };
}
const catalogLists = () => {
  const catalogValue = api.analyticsEventSchema as
    { allowedSources?: string[] } | undefined;
  const forbidden = api.analyticsForbiddenSources as string[] | undefined;
  assert.ok(
    catalogValue?.allowedSources,
    'analyticsEventSchema.allowedSources',
  );
  assert.ok(Array.isArray(forbidden), 'analyticsForbiddenSources');
  return { allowed: catalogValue.allowedSources, forbidden };
};
const appSchemas = async () =>
  (
    await q(
      `select nspname from pg_namespace
        where nspname not in ('pg_catalog', 'information_schema')
          and nspname not like 'pg\\_%'`,
    )
  ).rows.map((r) => String(r.nspname));

test('AC5: the scan flags a forbidden name or a source outside the allow-list', async () => {
  const { allowed, forbidden } = catalogLists();
  const schemas = await appSchemas();
  const clean = scan(
    'select count(*) from public.profiles p -- reads lesson_notes? never',
    schemas,
    allowed,
    forbidden,
  );
  assert.deepEqual(clean, { outside: [], hits: [] });
  for (const [body, ref] of [
    ['select 1 from public.lesson_notes n', 'public.lesson_notes'],
    ['select a.answer from placement_attempts_private.attempt_answers a', ''],
    ['select s.github_url from public.assignment_submissions s', ''],
    ['select u.email from auth.users u', 'auth.users'],
    ['select r.reason from admin_private.audit_events r', ''],
    ['select p.time_zone from public.user_preferences p', ''],
  ]) {
    const result = scan(body, schemas, allowed, forbidden);
    assert.ok(result.hits.length > 0, `forbidden name found: ${body}`);
    if (ref) assert.ok(result.outside.includes(ref), `${ref} outside`);
  }
});

test('AC5: every analytics function body references only allow-listed sources and no forbidden name', async () => {
  const { allowed, forbidden } = catalogLists();
  const schemas = await appSchemas();
  const rows = await functions();
  assert.ok(rows.length >= 3, 'functions found');
  for (const row of rows) {
    const { outside, hits } = scan(
      String(row.body),
      schemas,
      allowed,
      forbidden,
    );
    assert.deepEqual(outside, [], `${row.fn} reads outside the allow-list`);
    assert.deepEqual(hits, [], `${row.fn} names a forbidden source`);
  }
});

test('AC5: the function bodies read the event sources, the staff tables and the admin check', async () => {
  const bodies = (await functions())
    .map((row) => stripComments(String(row.body)).toLowerCase())
    .join('\n');
  for (const ref of [
    'public.profiles',
    'public.user_preferences',
    'public.lesson_progress',
    'public.assignment_submissions',
    'public.placement_attempts',
    'public.study_sessions',
    'public.stage_progress',
    'admin_private.role_grants',
    'content_admin.grants',
    'manual_review_private.reviewers',
    'admin_private.check_admin',
  ])
    assert.ok(bodies.includes(ref), `${ref} referenced`);
});
