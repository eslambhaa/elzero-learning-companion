import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import {
  buildExpected,
  createReferenceDatabase,
  runChecks,
  type CheckResult,
  type Expected,
} from './verify-staging.js';

let expected: Expected;
let staging: Awaited<ReturnType<typeof createReferenceDatabase>>;

before(async () => {
  expected = await buildExpected();
  // A stand-in for a correctly configured project: the migrations, applied
  // without Supabase's automatic grants, and elzero_api able to log in.
  staging = await createReferenceDatabase({ platformDefaults: false });
  await staging.client.exec('alter role elzero_api login');
});
after(async () => {
  await staging.close();
});

function check(client: PGlite) {
  return client.transaction(async (tx) => {
    await tx.query('set transaction read only');
    return runChecks(async (text, params) => {
      const { rows } = await tx.query<Record<string, unknown>>(text, params);
      return rows;
    }, expected);
  });
}

// Applies a change, runs the checks and always undoes the change.
async function checkWith(change: string, undo: string) {
  await staging.client.exec(change);
  try {
    return await check(staging.client);
  } finally {
    await staging.client.exec(undo);
  }
}

const failed = (results: CheckResult[]) =>
  results.filter((r) => r.status === 'FAIL');
const named = (results: CheckResult[], prefix: string) => {
  const found = results.find((r) => r.name.startsWith(prefix));
  assert.ok(found, `no check named ${prefix}`);
  return found;
};

test('a database built from the migrations passes every check', async () => {
  const results = await check(staging.client);
  assert.deepEqual(failed(results), []);
  assert.deepEqual(
    results.filter((r) => r.status === 'NOTE').map((r) => r.name),
    ['Data API: private schemas are not exposed', 'JWT signing key'],
  );
  assert.match(
    named(results, 'elzero_api: EXECUTE').details[0],
    /^[1-9]\d* grants match/,
  );
});

test('an extra table grant to anon fails the client grant check', async () => {
  const results = await checkWith(
    'grant select on public.profiles to anon',
    'revoke select on public.profiles from anon',
  );
  const grants = named(results, 'Grants to PUBLIC');
  assert.equal(grants.status, 'FAIL');
  assert.deepEqual(grants.details, [
    'unexpected grant: table public.profiles: SELECT to anon',
  ]);
});

test('a missing or extra EXECUTE grant to elzero_api fails', async () => {
  const [grant] = expected.reference.grants.filter(
    (g) => g.grantee === 'elzero_api' && g.kind === 'function',
  );
  const fn = grant.object;
  const missing = await checkWith(
    `revoke execute on function ${fn} from elzero_api`,
    `grant execute on function ${fn} to elzero_api`,
  );
  assert.deepEqual(named(missing, 'elzero_api: EXECUTE').details, [
    `missing grant: function ${fn}: EXECUTE to elzero_api`,
  ]);

  const extra = await checkWith(
    'grant execute on function public.content_rows_guard() to elzero_api',
    'revoke execute on function public.content_rows_guard() from elzero_api',
  );
  assert.deepEqual(named(extra, 'elzero_api: EXECUTE').details, [
    'unexpected grant: function public.content_rows_guard(): EXECUTE to elzero_api',
  ]);
});

test('a table without forced RLS fails', async () => {
  const results = await checkWith(
    'alter table public.lesson_notes no force row level security',
    'alter table public.lesson_notes force row level security',
  );
  const rls = named(results, 'Forced RLS');
  assert.equal(rls.status, 'FAIL');
  assert.deepEqual(rls.details, [
    'public.lesson_notes: RLS enabled, not forced',
  ]);
});

test('a private-schema table without forced RLS fails', async () => {
  const table = 'assignment_private.idempotency_keys';
  assert.ok(
    expected.reference.tables.some(
      (t) => t.name === table && t.rls && t.forced,
    ),
    `${table} is forced in the reference`,
  );
  const results = await checkWith(
    `alter table ${table} disable row level security, no force row level security`,
    `alter table ${table} enable row level security, force row level security`,
  );
  const rls = named(results, 'Forced RLS');
  assert.equal(rls.status, 'FAIL');
  assert.deepEqual(rls.details, [`${table}: RLS disabled, not forced`]);
});

test('a new table without forced RLS fails, even in a private schema', async () => {
  const results = await checkWith(
    'create table grading_private.extra (id int)',
    'drop table grading_private.extra',
  );
  assert.deepEqual(named(results, 'Forced RLS').details, [
    'grading_private.extra: RLS disabled, not forced (not created by the migrations)',
  ]);
});

test('a client role that owns an app table fails', async () => {
  const results = await checkWith(
    'alter table public.tracks owner to anon',
    'alter table public.tracks owner to current_user',
  );
  const owners = named(results, 'Owners');
  assert.equal(owners.status, 'FAIL');
  assert.deepEqual(owners.details, [
    'table public.tracks is owned by anon, a client or API role',
  ]);
});

test('elzero_api owning a function fails', async () => {
  const results = await checkWith(
    'alter function public.content_rows_guard() owner to elzero_api',
    'alter function public.content_rows_guard() owner to current_user',
  );
  assert.deepEqual(named(results, 'Owners').details, [
    'function public.content_rows_guard() is owned by elzero_api, a client or API role',
  ]);
});

test('a changed, missing or extra migration fails', async () => {
  const records = 'drizzle.__drizzle_migrations';
  const changed = await checkWith(
    `update ${records} set hash = 'changed' || hash where id = (select min(id) from ${records})`,
    `update ${records} set hash = substr(hash, 8) where hash like 'changed%'`,
  );
  assert.deepEqual(named(changed, 'Migrations').details, [
    "migration 0 differs from the repository's file (hash mismatch)",
  ]);

  const count = expected.reference.migrations?.length ?? 0;
  const missing = await checkWith(
    `create table drizzle.held as select * from ${records} where id = (select max(id) from ${records});
     delete from ${records} where id in (select id from drizzle.held)`,
    `insert into ${records} select * from drizzle.held; drop table drizzle.held`,
  );
  assert.deepEqual(named(missing, 'Migrations').details, [
    `1 of ${count} migrations are not applied yet`,
  ]);

  const extra = await checkWith(
    `insert into ${records} (hash, created_at) values ('unmerged', 0)`,
    `delete from ${records} where hash = 'unmerged'`,
  );
  assert.deepEqual(named(extra, 'Migrations').details, [
    '1 applied migrations are not in this checkout (update main or check for an unmerged migration)',
  ]);
});

test('a client role with broad data access fails', async () => {
  const member = await checkWith(
    'grant pg_read_all_data to authenticated',
    'revoke pg_read_all_data from authenticated',
  );
  // elzero_api is a member of authenticated, so it inherits the role too.
  assert.deepEqual(named(member, 'Client roles are not').details, [
    'authenticated via pg_read_all_data',
    'elzero_api via pg_read_all_data',
  ]);

  const superuser = await checkWith(
    'alter role anon superuser',
    'alter role anon nosuperuser',
  );
  // A superuser also counts as a member of every role, so more lines follow.
  const broad = named(superuser, 'Client roles are not');
  assert.equal(broad.status, 'FAIL');
  assert.ok(broad.details.includes('anon via superuser'), broad.details.join());
});

test('a private schema in the Data API exposed list fails', async () => {
  const create = 'create role authenticator noinherit';
  const drop = 'drop role authenticator';
  const exposed = await checkWith(
    `${create}; alter role authenticator set pgrst.db_schemas = 'public, grading_private'`,
    drop,
  );
  const dataApi = named(exposed, 'Data API');
  assert.equal(dataApi.status, 'FAIL');
  assert.deepEqual(dataApi.details, ['grading_private is exposed']);

  const fine = await checkWith(
    `${create}; alter role authenticator set pgrst.db_schemas = 'public, graphql_public'`,
    drop,
  );
  assert.equal(named(fine, 'Data API').status, 'PASS');
});

test('elzero_api attribute or membership drift fails', async () => {
  const results = await checkWith(
    'alter role elzero_api inherit bypassrls; grant anon to elzero_api',
    'alter role elzero_api noinherit nobypassrls; revoke anon from elzero_api',
  );
  assert.deepEqual(named(results, 'elzero_api: role').details, [
    'inherit is true, expected false',
    'bypassrls is true, expected false',
    'member of anon, authenticated, expected authenticated',
  ]);
});

test('an elzero_api grant on a table fails', async () => {
  const results = await checkWith(
    'grant select on public.tracks to elzero_api',
    'revoke select on public.tracks from elzero_api',
  );
  const other = named(results, 'elzero_api: schema, table');
  assert.equal(other.status, 'FAIL');
  assert.deepEqual(other.details, [
    'unexpected grant: table public.tracks: SELECT to elzero_api',
  ]);
});

test('USAGE on a private schema fails', async () => {
  const results = await checkWith(
    'grant usage on schema grading_private to authenticated',
    'revoke usage on schema grading_private from authenticated',
  );
  assert.deepEqual(named(results, 'Private schemas').details, [
    'USAGE granted: authenticated on grading_private',
  ]);
});

test('elzero_api without a password fails', async () => {
  const results = await checkWith(
    'alter role elzero_api nologin',
    'alter role elzero_api login',
  );
  assert.deepEqual(named(results, 'elzero_api: role').details, [
    'cannot log in yet: set its password (Step 3)',
  ]);
});

test("a project that kept Supabase's automatic grants fails", async () => {
  const project = await createReferenceDatabase({ platformDefaults: true });
  try {
    await project.client.exec('alter role elzero_api login');
    const results = await check(project.client);
    const service = named(results, 'service_role has no grants');
    assert.equal(service.status, 'FAIL');
    assert.ok(
      service.details.includes(
        'service_role has table public.profiles: SELECT to service_role',
      ),
    );
    assert.equal(named(results, 'elzero_api: EXECUTE').status, 'PASS');
  } finally {
    await project.close();
  }
});

test("the deploy guide's three revokes make such a project pass", async () => {
  const project = await createReferenceDatabase({ platformDefaults: true });
  try {
    await project.client.exec(`
      alter role elzero_api login;
      revoke all on all tables in schema public from service_role;
      revoke all on all sequences in schema public from anon, authenticated, service_role;
      revoke all on all functions in schema public from service_role;
    `);
    assert.deepEqual(failed(await check(project.client)), []);
  } finally {
    await project.close();
  }
});

test('the checks refuse to run outside a read-only transaction', async () => {
  await assert.rejects(
    runChecks(async (text, params) => {
      const { rows } = await staging.client.query<Record<string, unknown>>(
        text,
        params,
      );
      return rows;
    }, expected),
    /read-only transaction/,
  );
});
