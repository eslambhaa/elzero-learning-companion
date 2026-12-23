import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { sql, type SQL } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { migrationsFolder } from './migrations.js';

// #112 112c item 3: the catalog after every migration, on a stand-in that
// grants what Supabase grants by default: every new table, sequence and
// function in public to anon and authenticated. A migration that forgot to
// take those grants back fails here.
// - every table in public has row level security enabled and forced;
// - a table without RLS sits in a schema no client role may use;
// - anon holds no table, column or sequence privilege and may execute only
//   auth.uid();
// - authenticated holds exactly the table privileges listed below (own-row
//   reads and the three own-row writes, all under RLS), column reads only on
//   public tables with forced RLS, and executes only auth.uid().
const supabaseDefaults = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin noinherit bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  create schema auth;
  grant usage on schema auth to anon, authenticated;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$
    select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
  $$;
  grant execute on function auth.uid() to anon, authenticated;
`;
// Table-level privileges of authenticated, as "table: privileges".
const authenticatedTables = [
  'public.assignment_check_jobs: SELECT',
  'public.certificates: SELECT',
  'public.community_consent: SELECT',
  'public.learner_milestones: SELECT',
  'public.manual_review_config: SELECT',
  'public.notification_consent_events: SELECT',
  'public.notification_preferences: SELECT',
  'public.notifications: SELECT',
  'public.placement_results: SELECT',
  'public.placement_unlocks: SELECT',
  'public.profiles: INSERT,SELECT,UPDATE',
  'public.public_aliases: SELECT',
  'public.review_rubric_criteria: SELECT',
  'public.review_rubric_versions: SELECT',
  'public.streak_days: SELECT',
  'public.study_sessions: SELECT',
  'public.study_week_plans: DELETE,INSERT,SELECT,UPDATE',
  'public.user_preferences: INSERT,SELECT,UPDATE',
  'public.xp_ledger: SELECT',
];
const clientRoles = ['anon', 'authenticated'] as const;

let client: PGlite;
let rows: (statement: SQL) => Promise<Record<string, unknown>[]>;
before(async () => {
  client = new PGlite();
  await client.exec(supabaseDefaults);
  const db = drizzle(client);
  await migrate(db, { migrationsFolder });
  rows = async (statement) => {
    const result = (await db.execute(statement)) as unknown;
    return Array.isArray(result)
      ? (result as Record<string, unknown>[])
      : ((result as { rows: Record<string, unknown>[] }).rows ?? []);
  };
});
after(() => client.close());

const tables = sql`select n.nspname as schema, c.relname as name,
    n.nspname || '.' || c.relname as qualified, n.oid as schema_oid,
    c.relrowsecurity as rls, c.relforcerowsecurity as forced
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('r', 'p')
    and n.nspname not in ('pg_catalog', 'information_schema', 'auth', 'drizzle')
    and n.nspname not like 'pg_%'
  order by 3`;

test('112c item 3: every table in public has RLS enabled and forced', async () => {
  const all = await rows(tables);
  const inPublic = all.filter((row) => row.schema === 'public');
  assert.ok(inPublic.length >= 45, `${inPublic.length} public tables`);
  assert.deepEqual(
    inPublic
      .filter((row) => !row.rls || !row.forced)
      .map((row) => row.qualified),
    [],
  );
});

test('112c item 3: a table without RLS sits only in a schema no client role may use', async () => {
  const open = (await rows(tables)).filter((row) => !row.rls || !row.forced);
  for (const row of open) {
    assert.notEqual(row.schema, 'public', String(row.qualified));
    for (const role of clientRoles) {
      const [usage] = await rows(
        sql`select has_schema_privilege(${role}, ${String(row.schema)}, 'usage') as ok`,
      );
      assert.equal(usage?.ok, false, `${role} may use ${row.schema}`);
      const [any] = await rows(
        sql`select has_any_column_privilege(${role}, ${String(row.qualified)}, 'select, insert, update, references') as ok`,
      );
      assert.equal(any?.ok, false, `${role} reaches ${row.qualified}`);
    }
  }
});

test('112c item 3: anon holds no table, column or sequence privilege and executes only auth.uid()', async () => {
  assert.deepEqual(
    await rows(sql`select table_schema || '.' || table_name as name, privilege_type
      from information_schema.role_table_grants where grantee = 'anon'`),
    [],
  );
  assert.deepEqual(
    await rows(sql`select table_schema || '.' || table_name as name, column_name
      from information_schema.column_privileges where grantee = 'anon'`),
    [],
  );
  assert.deepEqual(
    await rows(sql`select c.oid::regclass::text as name from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where c.relkind = 'S' and n.nspname not like 'pg_%'
        -- The case keeps the call off non-sequences: Postgres may test the
        -- conditions of a where clause in any order.
        and case when c.relkind = 'S'
          then has_sequence_privilege('anon', c.oid, 'usage, select, update')
          else false end`),
    [],
  );
});

const executable = (role: string) =>
  sql`select p.oid::regprocedure::text as name from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and n.nspname not like 'pg_%'
      and has_schema_privilege(${role}, n.oid, 'usage')
      and has_function_privilege(${role}, p.oid, 'execute')
    order by 1`;

test('112c item 3: client roles execute no function but auth.uid()', async () => {
  for (const role of clientRoles)
    assert.deepEqual(
      (await rows(executable(role))).map((row) => row.name),
      ['auth.uid()'],
      role,
    );
});

test('112c item 3: authenticated holds exactly the listed table privileges, all on public tables with forced RLS', async () => {
  const grants =
    await rows(sql`select table_schema || '.' || table_name as name,
      string_agg(privilege_type, ',' order by privilege_type) as privileges
    from information_schema.role_table_grants
    where grantee = 'authenticated' group by 1 order by 1`);
  assert.deepEqual(
    grants.map((row) => `${row.name}: ${row.privileges}`),
    authenticatedTables,
  );
  const forced = new Set(
    (await rows(tables))
      .filter((row) => row.schema === 'public' && row.rls && row.forced)
      .map((row) => row.qualified),
  );
  const columns =
    await rows(sql`select distinct table_schema || '.' || table_name as name,
      privilege_type from information_schema.column_privileges
    where grantee = 'authenticated'`);
  assert.ok(columns.length > 0);
  for (const row of columns) {
    assert.ok(
      forced.has(row.name),
      `${row.name}: column grant without forced RLS`,
    );
    assert.ok(
      row.privilege_type === 'SELECT' ||
        authenticatedTables.some(
          (line) =>
            line.startsWith(`${row.name}: `) &&
            line.includes(String(row.privilege_type)),
        ),
      `${row.name}: column ${row.privilege_type}`,
    );
  }
  assert.deepEqual(
    await rows(sql`select c.oid::regclass::text as name from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where c.relkind = 'S' and n.nspname not like 'pg_%'
        -- The case keeps the call off non-sequences: Postgres may test the
        -- conditions of a where clause in any order.
        and case when c.relkind = 'S'
          then has_sequence_privilege('authenticated', c.oid, 'usage, select, update')
          else false end`),
    [],
  );
});

test('112c item 3: 0043_public_sequence_grants is one revoke, journal entry 43, with its docs section', () => {
  const journal = JSON.parse(
    readFileSync(`${migrationsFolder}/meta/_journal.json`, 'utf8'),
  ) as {
    entries: { idx: number; tag: string; when: number; breakpoints: boolean }[];
  };
  const entry = journal.entries.find(
    (e) => e.tag === '0043_public_sequence_grants',
  );
  assert.deepEqual(
    entry && {
      idx: entry.idx,
      when: entry.when,
      breakpoints: entry.breakpoints,
    },
    { idx: 43, when: 1767398400000, breakpoints: true },
  );
  const previous = journal.entries.find((e) => e.idx === 42);
  assert.equal(previous?.tag, '0042_assignment_results');
  assert.ok((previous?.when ?? Infinity) < 1767398400000);
  const statements = readFileSync(
    `${migrationsFolder}/0043_public_sequence_grants.sql`,
    'utf8',
  )
    .replace(/--.*$/gm, '')
    .trim();
  assert.equal(
    statements,
    'revoke all on all sequences in schema public from public, anon, authenticated;',
  );
  const docs = readFileSync(
    new URL('../../../docs/environments.md', import.meta.url),
    'utf8',
  );
  const section = docs.slice(
    docs.indexOf('### Public sequence grants migration'),
  );
  assert.ok(section.length > 100, 'docs section');
  assert.match(section, /not applied until the owner's final approval/);
  assert.match(
    section,
    /delete from drizzle\.__drizzle_migrations where created_at = 1767398400000;/,
  );
});
