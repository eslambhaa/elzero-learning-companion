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
