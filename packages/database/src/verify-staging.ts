import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { migrationsFolder } from './migrations.js';

// Read-only checks of a hosted database against the repository's migrations.
// Every query below only SELECTs from catalogs (and the migrator's own
// bookkeeping table), so it can run inside a read-only transaction.

export type Row = Record<string, unknown>;
export type Query = (text: string, params?: unknown[]) => Promise<Row[]>;
export type Status = 'PASS' | 'FAIL' | 'NOTE';
export interface CheckResult {
  name: string;
  status: Status;
  details: string[];
}

// Roles a client or the API can act as. Grants to other roles (the owner,
// Supabase's internal roles) are not compared.
const clientRoles = ['PUBLIC', 'anon', 'authenticated', 'service_role'];
const apiRole = 'elzero_api';
const comparedGrantees = [...clientRoles, apiRole];
const dataApiRoles = ['anon', 'authenticated', 'service_role'];
// Schemas that are not the application's: system catalogs, the Supabase
// stand-ins and the migrator's bookkeeping.
const nonAppSchemas = ['information_schema', 'auth', 'drizzle'];

// The Supabase roles and auth schema the migrations depend on. With
// `platformDefaults`, new objects in public also get Supabase's automatic
// grants to anon, authenticated and service_role, which hosted projects may
// or may not still have (https://supabase.com/docs/guides/api/securing-your-api).
function supabaseStandIn(platformDefaults: boolean) {
  const defaults = platformDefaults
    ? `
      alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
      alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
      alter default privileges in schema public grant all on functions to anon, authenticated, service_role;`
    : '';
  return `
    create role anon nologin noinherit;
    create role authenticated nologin noinherit;
    create role service_role nologin noinherit bypassrls;
    grant usage on schema public to anon, authenticated, service_role;
    ${defaults}
    create schema auth;
    grant usage on schema auth to anon, authenticated;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
    $$;
    grant execute on function auth.uid() to anon, authenticated;
  `;
}

// An in-memory database built from the migrations, as the tests build theirs.
export async function createReferenceDatabase(
  options: { platformDefaults?: boolean } = {},
) {
  const client = new PGlite();
  try {
    await client.exec(supabaseStandIn(options.platformDefaults ?? true));
    await migrate(drizzle(client), { migrationsFolder });
  } catch (error) {
    await client.close();
    throw error;
  }
  const query: Query = async (text, params) =>
    (await client.query<Row>(text, params)).rows;
  return { client, query, close: () => client.close() };
}

const appSchemasSql = `
  select nspname as name from pg_namespace
  where nspname not like 'pg\\_%' and nspname <> all(string_to_array($1, ','))
  order by 1`;

const migrationsSql = `
  select to_regclass('drizzle.__drizzle_migrations') is not null
     and has_table_privilege('drizzle.__drizzle_migrations', 'SELECT') as readable`;

const tablesSql = `
  select n.nspname || '.' || c.relname as name,
         c.relrowsecurity as rls, c.relforcerowsecurity as forced
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = any(string_to_array($1, ',')) and c.relkind in ('r', 'p')
  order by 1`;

// Every ACL entry on the app schemas and the objects in them. A null ACL
// means the built-in default, which acldefault spells out.
const grantsSql = `
  with app as (
    select oid, nspname from pg_namespace
    where nspname = any(string_to_array($1, ','))
  ), objects as (
    select 'schema' as kind, a.nspname::text as object, n.nspowner as owner,
           coalesce(n.nspacl, acldefault('n', n.nspowner)) as acl
    from pg_namespace n join app a on a.oid = n.oid
    union all
    select case c.relkind when 'S' then 'sequence' when 'v' then 'view'
                when 'm' then 'materialized view' else 'table' end,
           a.nspname || '.' || c.relname, c.relowner,
           coalesce(c.relacl, acldefault(
             (case when c.relkind = 'S' then 's' else 'r' end)::"char", c.relowner))
    from pg_class c join app a on a.oid = c.relnamespace
    where c.relkind in ('r', 'p', 'v', 'm', 'S', 'f')
    union all
    select 'column', a.nspname || '.' || c.relname || '.' || t.attname,
           c.relowner, t.attacl
    from pg_class c join app a on a.oid = c.relnamespace
    join pg_attribute t on t.attrelid = c.oid
    where c.relkind in ('r', 'p', 'v', 'm', 'f') and t.attnum > 0
      and not t.attisdropped and t.attacl is not null
    union all
    select 'function',
           a.nspname || '.' || p.proname || '('
             || pg_get_function_identity_arguments(p.oid) || ')',
           p.proowner, coalesce(p.proacl, acldefault('f', p.proowner))
    from pg_proc p join app a on a.oid = p.pronamespace
  )
  select o.kind, o.object,
         case when x.grantee = 0 then 'PUBLIC'
              else pg_get_userbyid(x.grantee) end as grantee,
         x.privilege_type as privilege
  from objects o cross join lateral aclexplode(o.acl) x
  where x.grantee <> o.owner`;

// The owner of every app schema and of the tables, views, sequences and
// functions in them. An owner can drop RLS, change policies or drop the object.
const ownersSql = `
  with app as (
    select oid, nspname from pg_namespace
    where nspname = any(string_to_array($1, ','))
  )
  select 'schema' as kind, a.nspname::text as object,
         pg_get_userbyid(n.nspowner) as owner
  from pg_namespace n join app a on a.oid = n.oid
  union all
  select case c.relkind when 'S' then 'sequence' when 'v' then 'view'
              when 'm' then 'materialized view' else 'table' end,
         a.nspname || '.' || c.relname, pg_get_userbyid(c.relowner)
  from pg_class c join app a on a.oid = c.relnamespace
  where c.relkind in ('r', 'p', 'v', 'm', 'S', 'f')
  union all
  select 'function',
         a.nspname || '.' || p.proname || '('
           || pg_get_function_identity_arguments(p.oid) || ')',
         pg_get_userbyid(p.proowner)
  from pg_proc p join app a on a.oid = p.pronamespace
  order by 1, 2`;

const roleSql = `
  select rolsuper as super, rolinherit as inherit, rolcreaterole as createrole,
         rolcreatedb as createdb, rolreplication as replication,
         rolbypassrls as bypassrls, rolcanlogin as login
  from pg_roles where rolname = $1`;

const membershipSql = `
  select r.rolname as role from pg_auth_members m
  join pg_roles r on r.oid = m.roleid join pg_roles u on u.oid = m.member
  where u.rolname = $1 order by 1`;

// Membership (direct or inherited) in roles that can read or write every
// table, or in the owner of the app tables, would make RLS and grants moot.
const broadRolesSql = `
  with roles as (
    select rolname, rolsuper from pg_roles
    where rolname = any(string_to_array($1, ','))
  ), broad as (
    select rolname from pg_roles
    where rolname in ('pg_read_all_data', 'pg_write_all_data')
    union
    select pg_get_userbyid(c.relowner) from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = any(string_to_array($2, ',')) and c.relkind in ('r', 'p')
  )
  select r.rolname as role, 'superuser' as via from roles r where r.rolsuper
  union all
  select r.rolname, b.rolname from roles r cross join broad b
  where r.rolname <> b.rolname and pg_has_role(r.rolname, b.rolname, 'MEMBER')
  order by 1, 2`;

const schemaUsageSql = `
  select r.rolname as role, n.nspname as schema
  from pg_roles r cross join pg_namespace n
  where r.rolname = any(string_to_array($1, ','))
    and n.nspname = any(string_to_array($2, ','))
    and has_schema_privilege(r.rolname, n.nspname, 'USAGE')
  order by 1, 2`;

// PostgREST can read its exposed schemas from the authenticator role's
// settings. Hosted Supabase may keep them in its platform config instead,
// so a missing setting is only a note.
const dataApiSettingSql = `
  select has_table_privilege('pg_catalog.pg_db_role_setting', 'SELECT') as readable`;
const dataApiSchemasSql = `
  select split_part(s.setting, '=', 2) as schemas
  from pg_db_role_setting d join pg_roles r on r.oid = d.setrole
  cross join lateral unnest(d.setconfig) as s(setting)
  where r.rolname = 'authenticator' and s.setting like 'pgrst.db\\_schemas=%'`;

export interface Grant {
  kind: string;
  object: string;
  grantee: string;
  privilege: string;
  key: string;
}

export interface Owner {
  kind: string;
  object: string;
  owner: string;
}

export interface Snapshot {
  migrations: string[] | null;
  tables: { name: string; rls: boolean; forced: boolean }[];
  grants: Grant[];
  owners: Owner[];
  api: { attributes: Row | null; memberOf: string[] };
  broadMemberships: string[];
  dataApiUsage: string[];
  exposedSchemas: string[] | null;
}

function toGrant(row: Row): Grant {
  const [kind, object, grantee, privilege] = [
    row.kind,
    row.object,
    row.grantee,
    row.privilege,
  ].map(String);
  return {
    kind,
    object,
    grantee,
    privilege,
    key: `${kind} ${object}: ${privilege} to ${grantee}`,
  };
}

export async function listAppSchemas(query: Query) {
  const rows = await query(appSchemasSql, [nonAppSchemas.join(',')]);
  return rows.map((row) => String(row.name));
}

export async function takeSnapshot(
  query: Query,
  appSchemas: string[],
): Promise<Snapshot> {
  const schemas = appSchemas.join(',');
  const privateSchemas = appSchemas.filter((name) => name !== 'public');

  const [{ readable: migrationsReadable }] = await query(migrationsSql);
  const migrations = migrationsReadable
    ? (
        await query('select hash from drizzle.__drizzle_migrations order by id')
      ).map((row) => String(row.hash))
    : null;

  const tables = (await query(tablesSql, [schemas])).map((row) => ({
    name: String(row.name),
    rls: row.rls === true,
    forced: row.forced === true,
  }));

  const grants = (await query(grantsSql, [schemas]))
    .map(toGrant)
    // MAINTAIN exists only from PostgreSQL 17 and grants no data access.
    .filter(
      (grant) =>
        comparedGrantees.includes(grant.grantee) &&
        grant.privilege !== 'MAINTAIN',
    )
    .sort((a, b) => a.key.localeCompare(b.key));

  const owners = (await query(ownersSql, [schemas])).map((row) => ({
    kind: String(row.kind),
    object: String(row.object),
    owner: String(row.owner),
  }));

  const [attributes] = await query(roleSql, [apiRole]);
  const memberOf = (await query(membershipSql, [apiRole])).map((row) =>
    String(row.role),
  );

  const broadMemberships = (
    await query(broadRolesSql, [[...dataApiRoles, apiRole].join(','), schemas])
  ).map((row) => `${String(row.role)} via ${String(row.via)}`);

  const dataApiUsage = (
    await query(schemaUsageSql, [
      dataApiRoles.join(','),
      privateSchemas.join(','),
    ])
  ).map((row) => `${String(row.role)} on ${String(row.schema)}`);

  let exposedSchemas: string[] | null = null;
  const [{ readable: settingsReadable }] = await query(dataApiSettingSql);
  if (settingsReadable) {
    const [setting] = await query(dataApiSchemasSql);
    if (setting) {
      exposedSchemas = String(setting.schemas)
        .split(',')
        .map((name) => name.trim().replace(/^"|"$/g, ''))
        .filter(Boolean);
    }
  }

  return {
    migrations,
    tables,
    grants,
    owners,
    api: { attributes: attributes ?? null, memberOf },
    broadMemberships,
    dataApiUsage,
    exposedSchemas,
  };
}

// What the migrations produce on a fresh database without Supabase's
// automatic grants (the state the runbook asks for before Step 2).
export interface Expected {
  appSchemas: string[];
  reference: Snapshot;
}

export async function buildExpected(): Promise<Expected> {
  const reference = await createReferenceDatabase({ platformDefaults: false });
  try {
    const appSchemas = await listAppSchemas(reference.query);
    return {
      appSchemas,
      reference: await takeSnapshot(reference.query, appSchemas),
    };
  } finally {
    await reference.close();
  }
}

const result = (
  name: string,
  failures: string[],
  passDetails: string[] = [],
) =>
  failures.length
    ? { name, status: 'FAIL' as const, details: failures }
    : { name, status: 'PASS' as const, details: passDetails };

function checkMigrations(actual: Snapshot, expected: Snapshot): CheckResult {
  const name = 'Migrations: staging has exactly the repository migrations';
  const want = expected.migrations ?? [];
  if (!actual.migrations) {
    return result(name, [
      'drizzle.__drizzle_migrations is missing or not readable: apply the migrations (Step 2) and use the owner connection.',
    ]);
  }
  const failures: string[] = [];
  const shared = Math.min(want.length, actual.migrations.length);
  for (let index = 0; index < shared; index += 1) {
    if (want[index] !== actual.migrations[index]) {
      failures.push(
        `migration ${index} differs from the repository's file (hash mismatch)`,
      );
    }
  }
  if (actual.migrations.length < want.length) {
    failures.push(
      `${want.length - actual.migrations.length} of ${want.length} migrations are not applied yet`,
    );
  }
  if (actual.migrations.length > want.length) {
    failures.push(
      `${actual.migrations.length - want.length} applied migrations are not in this checkout (update main or check for an unmerged migration)`,
    );
  }
  return result(name, failures, [`${want.length} migrations applied`]);
}

function checkForcedRls(actual: Snapshot, expected: Snapshot): CheckResult {
  const name = 'Forced RLS wherever the migrations force it';
  const failures: string[] = [];
  const reference = new Map(
    expected.tables.map((table) => [table.name, table]),
  );
  const present = new Set(actual.tables.map((table) => table.name));
  for (const table of expected.tables) {
    if (!present.has(table.name)) failures.push(`${table.name} is missing`);
  }
  // Only a table the migrations themselves leave without forced RLS (the
  // content_admin tables, reached through functions) may lack it, and only
  // while no client role holds any privilege on it. Every other table,
  // including one the migrations do not create, needs RLS enabled and forced.
  const clientGrantTargets = new Set(
    actual.grants
      .filter((grant) => clientRoles.includes(grant.grantee))
      .map((grant) => grant.object),
  );
  const exempt: string[] = [];
  for (const table of actual.tables) {
    if (table.rls && table.forced) continue;
    const want = reference.get(table.name);
    const referenceExempt = want !== undefined && !(want.rls && want.forced);
    const clientReach = [...clientGrantTargets].some(
      (object) => object === table.name || object.startsWith(`${table.name}.`),
    );
    if (referenceExempt && !clientReach) {
      exempt.push(table.name);
      continue;
    }
    const state = `RLS ${table.rls ? 'enabled' : 'disabled'}, ${table.forced ? 'forced' : 'not forced'}`;
    failures.push(
      want === undefined
        ? `${table.name}: ${state} (not created by the migrations)`
        : referenceExempt
          ? `${table.name}: ${state}, and a client role has a grant on it`
          : `${table.name}: ${state}`,
    );
  }
  return result(name, failures, [
    `${actual.tables.length - exempt.length} tables have RLS enabled and forced`,
    ...(exempt.length
      ? [
          `without forced RLS, as the migrations create them, with no client grants: ${exempt.join(', ')}`,
        ]
      : []),
  ]);
}

// Every app schema, table, view, sequence and function must have the owner
// the migrations give it. A client role or elzero_api must own nothing.
function checkOwners(actual: Snapshot, expected: Snapshot): CheckResult {
  const name = 'Owners of app schemas, tables, sequences and functions';
  const reference = new Map(
    expected.owners.map((entry) => [`${entry.kind} ${entry.object}`, entry]),
  );
  const forbidden = new Set([...dataApiRoles, apiRole]);
  const failures: string[] = [];
  for (const entry of actual.owners) {
    const key = `${entry.kind} ${entry.object}`;
    const want = reference.get(key);
    if (forbidden.has(entry.owner)) {
      failures.push(`${key} is owned by ${entry.owner}, a client or API role`);
    } else if (
      want &&
      want.owner !== entry.owner &&
      // The public schema itself belongs to Supabase, not to the migrations.
      key !== 'schema public'
    ) {
      failures.push(
        `${key} is owned by ${entry.owner}, expected ${want.owner}`,
      );
    }
  }
  return result(name, failures, [
    `${actual.owners.length} objects checked: owners match the migrations and no client or API role owns any`,
  ]);
}

type GrantFilter = (grant: Grant) => boolean;
const keys = (grants: Grant[], filter: GrantFilter) =>
  grants.filter(filter).map((grant) => grant.key);

// The public schema's own ACL belongs to Supabase, not to the migrations.
const comparable: GrantFilter = (grant) =>
  !(grant.kind === 'schema' && grant.object === 'public');

function compareGrants(
  name: string,
  actual: Grant[],
  expected: Expected,
  filter: GrantFilter,
  requireFilter: GrantFilter = filter,
): CheckResult {
  const both: GrantFilter = (grant) => comparable(grant) && filter(grant);
  const allowed = new Set(keys(expected.reference.grants, both));
  const have = new Set(keys(actual, both));
  const failures: string[] = [];
  for (const grant of have) {
    if (!allowed.has(grant)) failures.push(`unexpected grant: ${grant}`);
  }
  const required: GrantFilter = (grant) =>
    comparable(grant) && requireFilter(grant);
  for (const grant of keys(expected.reference.grants, required)) {
    if (!have.has(grant)) failures.push(`missing grant: ${grant}`);
  }
  return result(name, failures, [`${have.size} grants match the migrations`]);
}

const toRole =
  (role: string): GrantFilter =>
  (grant) =>
    grant.grantee === role;

function checkClientGrants(actual: Snapshot, expected: Expected) {
  const isClient: GrantFilter = (grant) => clientRoles.includes(grant.grantee);
  // A grant to PUBLIC that a project has revoked by default is stricter than
  // the migrations, so PUBLIC grants are allowed but never required.
  return compareGrants(
    'Grants to PUBLIC, anon, authenticated and service_role match the migrations',
    actual.grants,
    expected,
    isClient,
    (grant) => isClient(grant) && grant.grantee !== 'PUBLIC',
  );
}

function checkServiceRole(actual: Snapshot): CheckResult {
  const failures = actual.grants
    .filter(toRole('service_role'))
    .filter(comparable)
    .map((grant) => `service_role has ${grant.key}`);
  return result(
    'service_role has no grants on app schemas, tables, columns, sequences or functions',
    failures,
  );
}

function checkPrivateSchemas(actual: Snapshot): CheckResult {
  return result(
    'Private schemas: anon, authenticated and service_role have no USAGE',
    actual.dataApiUsage.map((entry) => `USAGE granted: ${entry}`),
  );
}

function checkApiRole(actual: Snapshot, expected: Expected): CheckResult[] {
  const results: CheckResult[] = [];
  const failures: string[] = [];
  const have = actual.api.attributes;
  const want = expected.reference.api.attributes;
  if (!have || !want) {
    failures.push(`role ${apiRole} does not exist: apply the migrations`);
  } else {
    for (const attribute of Object.keys(want)) {
      if (attribute === 'login') continue;
      if (have[attribute] !== want[attribute]) {
        failures.push(
          `${attribute} is ${String(have[attribute])}, expected ${String(want[attribute])}`,
        );
      }
    }
    if (have.login !== true) {
      failures.push('cannot log in yet: set its password (Step 3)');
    }
  }
  const memberOf = actual.api.memberOf.join(', ') || 'none';
  const wantMemberOf = expected.reference.api.memberOf.join(', ') || 'none';
  if (memberOf !== wantMemberOf) {
    failures.push(`member of ${memberOf}, expected ${wantMemberOf}`);
  }
  results.push(
    result(`${apiRole}: role attributes and memberships`, failures, [
      `noinherit, no bypassrls, member of ${memberOf}`,
    ]),
  );

  const isApi = toRole(apiRole);
  results.push(
    compareGrants(
      `${apiRole}: EXECUTE grants match the migrations`,
      actual.grants,
      expected,
      (grant) => isApi(grant) && grant.kind === 'function',
    ),
  );
  results.push(
    compareGrants(
      `${apiRole}: schema, table, column and sequence grants match the migrations`,
      actual.grants,
      expected,
      (grant) => isApi(grant) && grant.kind !== 'function',
    ),
  );
  return results;
}

function checkBroadRoles(actual: Snapshot): CheckResult {
  return result(
    'Client roles are not superusers or members of the owner or all-data roles',
    actual.broadMemberships,
  );
}

function checkDataApi(actual: Snapshot, appSchemas: string[]): CheckResult {
  const name = 'Data API: private schemas are not exposed';
  if (!actual.exposedSchemas) {
    return {
      name,
      status: 'NOTE',
      details: [
        'The exposed schemas are not stored in the database here. Check Integrations > Data API > Settings: only public and graphql_public (Step 1).',
      ],
    };
  }
  const privateSchemas = new Set(appSchemas.filter((n) => n !== 'public'));
  return result(
    name,
    actual.exposedSchemas
      .filter((schema) => privateSchemas.has(schema))
      .map((schema) => `${schema} is exposed`),
    [`exposed: ${actual.exposedSchemas.join(', ')}`],
  );
}

const jwtNote: CheckResult = {
  name: 'JWT signing key',
  status: 'NOTE',
  details: [
    'Not visible from SQL. In Project Settings > JWT Keys, the current key must be ES256 or RS256; the API rejects HS256 tokens (Step 4).',
  ],
};

export function compareSnapshots(
  actual: Snapshot,
  expected: Expected,
): CheckResult[] {
  return [
    checkMigrations(actual, expected.reference),
    checkForcedRls(actual, expected.reference),
    checkOwners(actual, expected.reference),
    checkClientGrants(actual, expected),
    checkServiceRole(actual),
    checkPrivateSchemas(actual),
    ...checkApiRole(actual, expected),
    checkBroadRoles(actual),
    checkDataApi(actual, expected.appSchemas),
    jwtNote,
  ];
}

// Runs every check through `query`, which must already be inside a read-only
// transaction; the first query refuses to go on otherwise.
export async function runChecks(
  query: Query,
  expected: Expected,
): Promise<CheckResult[]> {
  const [{ read_only: readOnly }] = await query(
    `select current_setting('transaction_read_only') as read_only`,
  );
  if (readOnly !== 'on') {
    throw new Error('Refusing to run outside a read-only transaction.');
  }
  return compareSnapshots(
    await takeSnapshot(query, expected.appSchemas),
    expected,
  );
}

export function formatResults(results: CheckResult[]) {
  const lines: string[] = [];
  for (const { status, name, details } of results) {
    lines.push(`${status.padEnd(4)}  ${name}`);
    for (const detail of details) lines.push(`      - ${detail}`);
  }
  const failed = results.filter((r) => r.status === 'FAIL').length;
  lines.push(
    failed
      ? `\n${failed} check(s) failed.`
      : '\nAll checks passed. Review the NOTE lines by hand.',
  );
  return lines.join('\n');
}
