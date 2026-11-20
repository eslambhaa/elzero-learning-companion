import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Transaction } from '@electric-sql/pglite';
import { createProfileStore } from './index.js';
import { createTestDatabase } from './testing.js';

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let users: Record<'A' | 'B', string>;

before(async () => {
  database = await createTestDatabase();
  users = { A: database.userA, B: database.userB };
});
after(async () => {
  await database.close();
});

// Runs fn in its own transaction as role, with claims for sub when given,
// so a failing statement never aborts the next case.
function as<T>(
  role: string,
  sub: string | null,
  fn: (tx: Transaction) => Promise<T>,
) {
  return database.client.transaction(async (tx) => {
    await tx.query(`set local role ${role}`);
    if (sub) {
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [
        JSON.stringify({ sub, role: 'authenticated' }),
      ]);
    }
    return fn(tx);
  });
}
function asUser<T>(sub: string, fn: (tx: Transaction) => Promise<T>) {
  return as('authenticated', sub, fn);
}
async function ownerRows(userId: string) {
  const { rows } = await database.client.query<{
    user_id: string;
    created_at: Date;
    updated_at: Date;
  }>('select * from public.profiles where user_id = $1', [userId]);
  return rows;
}
const rlsViolation = /row-level security/;
const permissionDenied = /permission denied/;

for (const name of ['A', 'B'] as const) {
  test(`${name} can insert and select their own profile`, async () => {
    const own = users[name];
    await asUser(own, (tx) =>
      tx.query('insert into public.profiles (user_id) values ($1)', [own]),
    );
    const { rows } = await asUser(own, (tx) =>
      tx.query<{ user_id: string }>(
        'select user_id from public.profiles where user_id = $1',
        [own],
      ),
    );
    assert.deepEqual(rows, [{ user_id: own }]);
  });
}

for (const [name, other] of [
  ['A', 'B'],
  ['B', 'A'],
] as const) {
  test(`${name} cannot select ${other}'s profile and sees only their own`, async () => {
    const [own, theirs] = [users[name], users[other]];
    const { rows: targeted } = await asUser(own, (tx) =>
      tx.query('select * from public.profiles where user_id = $1', [theirs]),
    );
    assert.equal(targeted.length, 0);
    const { rows: all } = await asUser(own, (tx) =>
      tx.query<{ user_id: string }>('select user_id from public.profiles'),
    );
    assert.deepEqual(all, [{ user_id: own }]);
  });
  test(`${name} cannot update ${other}'s profile`, async () => {
    const [own, theirs] = [users[name], users[other]];
    const [before] = await ownerRows(theirs);
    const result = await asUser(own, (tx) =>
      tx.query(
        `update public.profiles set updated_at = now() + interval '1 day'
         where user_id = $1`,
        [theirs],
      ),
    );
    assert.equal(result.affectedRows, 0);
    const [afterUpdate] = await ownerRows(theirs);
    assert.deepEqual(afterUpdate, before);
  });
  test(`${name} cannot insert a profile with ${other}'s user_id`, async () => {
    const [own, theirs] = [users[name], users[other]];
    await assert.rejects(
      asUser(own, (tx) =>
        tx.query('insert into public.profiles (user_id) values ($1)', [theirs]),
      ),
      rlsViolation,
    );
  });
  test(`${name} cannot change their user_id to ${other}'s id`, async () => {
    const [own, theirs] = [users[name], users[other]];
    await assert.rejects(
      asUser(own, (tx) =>
        tx.query('update public.profiles set user_id = $1 where user_id = $2', [
          theirs,
          own,
        ]),
      ),
      rlsViolation,
    );
    assert.equal((await ownerRows(own)).length, 1);
  });
  test(`${name} cannot delete their own profile`, async () => {
    const own = users[name];
    await assert.rejects(
      asUser(own, (tx) =>
        tx.query('delete from public.profiles where user_id = $1', [own]),
      ),
      permissionDenied,
    );
    assert.equal((await ownerRows(own)).length, 1);
  });
}

test('anon cannot select or insert profiles', async () => {
  await assert.rejects(
    as('anon', null, (tx) => tx.query('select * from public.profiles')),
    permissionDenied,
  );
  await assert.rejects(
    as('anon', users.A, (tx) =>
      tx.query('insert into public.profiles (user_id) values ($1)', [users.A]),
    ),
    permissionDenied,
  );
});

test('authenticated without claims selects no rows', async () => {
  const { rows } = await as('authenticated', null, (tx) =>
    tx.query('select * from public.profiles'),
  );
  assert.equal(rows.length, 0);
});

test('elzero_api fails closed without SET ROLE authenticated', async () => {
  await assert.rejects(
    as('elzero_api', users.A, (tx) =>
      tx.query('select * from public.profiles'),
    ),
    permissionDenied,
  );
  const { rows } = await database.client.query(
    `select rolcanlogin, rolinherit, rolbypassrls, rolsuper
     from pg_roles where rolname = 'elzero_api'`,
  );
  assert.deepEqual(rows, [
    {
      rolcanlogin: false,
      rolinherit: false,
      rolbypassrls: false,
      rolsuper: false,
    },
  ]);
});

test('elzero_api can switch to authenticated and read only its user', async () => {
  const { rows } = await as('elzero_api', users.A, async (tx) => {
    await tx.query('set local role authenticated');
    return tx.query<{ user_id: string }>('select user_id from public.profiles');
  });
  assert.deepEqual(rows, [{ user_id: users.A }]);
});

test('getOrCreate is idempotent for sequential and concurrent calls', async () => {
  const store = createProfileStore(database.db);
  const [existing] = await ownerRows(users.A);
  const first = await store.getOrCreate(users.A);
  const second = await store.getOrCreate(users.A);
  const concurrent = await Promise.all([
    store.getOrCreate(users.A),
    store.getOrCreate(users.A),
  ]);
  for (const profile of [first, second, ...concurrent]) {
    assert.equal(profile.userId, users.A);
    assert.ok(profile.createdAt instanceof Date);
    assert.equal(profile.createdAt.getTime(), first.createdAt.getTime());
  }
  assert.equal((await ownerRows(users.A)).length, 1);
  assert.equal(first.createdAt.getTime(), existing.created_at.getTime());

  const fresh = randomUUID();
  await database.client.query('insert into auth.users (id) values ($1)', [
    fresh,
  ]);
  const created = await Promise.all([
    store.getOrCreate(fresh),
    store.getOrCreate(fresh),
  ]);
  assert.equal(created[0].createdAt.getTime(), created[1].createdAt.getTime());
  assert.equal((await ownerRows(fresh)).length, 1);
});
