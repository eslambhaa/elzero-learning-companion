import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Transaction } from '@electric-sql/pglite';
import { createPreferenceStore } from './index.js';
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
  const { rows } = await database.client.query<Record<string, unknown>>(
    'select * from public.user_preferences where user_id = $1',
    [userId],
  );
  return rows;
}
async function newUser() {
  const id = randomUUID();
  await database.client.query('insert into auth.users (id) values ($1)', [id]);
  return id;
}
const rlsViolation = /row-level security/;
const permissionDenied = /permission denied/;
const checkViolation = /check constraint/;

for (const name of ['A', 'B'] as const) {
  test(`${name} can insert and select their own preferences`, async () => {
    const own = users[name];
    await asUser(own, (tx) =>
      tx.query(
        'insert into public.user_preferences (user_id, locale) values ($1, $2)',
        [own, 'en'],
      ),
    );
    const { rows } = await asUser(own, (tx) =>
      tx.query<{ user_id: string }>(
        'select user_id from public.user_preferences where user_id = $1',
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
  test(`${name} cannot select ${other}'s preferences and sees only their own`, async () => {
    const [own, theirs] = [users[name], users[other]];
    const { rows: targeted } = await asUser(own, (tx) =>
      tx.query('select * from public.user_preferences where user_id = $1', [
        theirs,
      ]),
    );
    assert.equal(targeted.length, 0);
    const { rows: all } = await asUser(own, (tx) =>
      tx.query<{ user_id: string }>(
        'select user_id from public.user_preferences',
      ),
    );
    assert.deepEqual(all, [{ user_id: own }]);
  });
  test(`${name} cannot update ${other}'s preferences`, async () => {
    const [own, theirs] = [users[name], users[other]];
    const [before] = await ownerRows(theirs);
    const result = await asUser(own, (tx) =>
      tx.query(
        `update public.user_preferences
         set daily_minutes_goal = 99, updated_at = now() + interval '1 day'
         where user_id = $1`,
        [theirs],
      ),
    );
    assert.equal(result.affectedRows, 0);
    const [afterUpdate] = await ownerRows(theirs);
    assert.deepEqual(afterUpdate, before);
  });
  test(`${name} cannot insert preferences with ${other}'s user_id`, async () => {
    const [own, theirs] = [users[name], users[other]];
    await assert.rejects(
      asUser(own, (tx) =>
        tx.query('insert into public.user_preferences (user_id) values ($1)', [
          theirs,
        ]),
      ),
      rlsViolation,
    );
  });
  test(`${name} cannot change their user_id to ${other}'s id`, async () => {
    const [own, theirs] = [users[name], users[other]];
    await assert.rejects(
      asUser(own, (tx) =>
        tx.query(
          'update public.user_preferences set user_id = $1 where user_id = $2',
          [theirs, own],
        ),
      ),
      rlsViolation,
    );
    assert.equal((await ownerRows(own)).length, 1);
  });
  test(`${name} cannot delete their own preferences`, async () => {
    const own = users[name];
    await assert.rejects(
      asUser(own, (tx) =>
        tx.query('delete from public.user_preferences where user_id = $1', [
          own,
        ]),
      ),
      permissionDenied,
    );
    assert.equal((await ownerRows(own)).length, 1);
  });
}

test('anon cannot select or insert preferences', async () => {
  await assert.rejects(
    as('anon', null, (tx) => tx.query('select * from public.user_preferences')),
    permissionDenied,
  );
  await assert.rejects(
    as('anon', users.A, (tx) =>
      tx.query('insert into public.user_preferences (user_id) values ($1)', [
        users.A,
      ]),
    ),
    permissionDenied,
  );
});

test('authenticated without claims selects no rows', async () => {
  const { rows } = await as('authenticated', null, (tx) =>
    tx.query('select * from public.user_preferences'),
  );
  assert.equal(rows.length, 0);
});

test('elzero_api fails closed without SET ROLE authenticated', async () => {
  await assert.rejects(
    as('elzero_api', users.A, (tx) =>
      tx.query('select * from public.user_preferences'),
    ),
    permissionDenied,
  );
});

test('elzero_api can switch to authenticated and read only its user', async () => {
  const { rows } = await as('elzero_api', users.A, async (tx) => {
    await tx.query('set local role authenticated');
    return tx.query<{ user_id: string }>(
      'select user_id from public.user_preferences',
    );
  });
  assert.deepEqual(rows, [{ user_id: users.A }]);
});

test('check constraints reject bad locale, theme, time zone and goals', async () => {
  const own = await newUser();
  for (const [column, value] of [
    ['locale', 'fr'],
    ['theme', 'blue'],
    ['time_zone', ''],
    ['time_zone', 'x'.repeat(65)],
    ['daily_minutes_goal', 0],
    ['daily_minutes_goal', -5],
    ['daily_tasks_goal', 0],
    ['daily_tasks_goal', -1],
  ] as const) {
    await assert.rejects(
      asUser(own, (tx) =>
        tx.query(
          `insert into public.user_preferences (user_id, ${column}) values ($1, $2)`,
          [own, value],
        ),
      ),
      checkViolation,
      `${column}=${value}`,
    );
  }
  assert.equal((await ownerRows(own)).length, 0);
});

test('get returns null without inserting a row', async () => {
  const store = createPreferenceStore(database.db);
  const fresh = await newUser();
  assert.equal(await store.get(fresh), null);
  assert.equal((await ownerRows(fresh)).length, 0);
});

test('update upserts only the given columns and keeps the first completion time', async () => {
  const store = createPreferenceStore(database.db);
  const fresh = await newUser();
  const created = await store.update(fresh, { locale: 'ar' });
  assert.equal(created.userId, fresh);
  assert.equal(created.locale, 'ar');
  assert.equal(created.theme, null);
  assert.equal(created.onboardingCompletedAt, null);

  const goals = await store.update(fresh, {
    dailyMinutesGoal: 30,
    dailyTasksGoal: 2,
  });
  assert.equal(goals.locale, 'ar');
  assert.equal(goals.dailyMinutesGoal, 30);
  assert.equal(goals.dailyTasksGoal, 2);
  assert.ok(goals.updatedAt.getTime() >= created.updatedAt.getTime());
  assert.equal(goals.createdAt.getTime(), created.createdAt.getTime());

  const completed = await store.update(fresh, {
    theme: 'dark',
    timeZone: 'Africa/Cairo',
    completeOnboarding: true,
  });
  assert.ok(completed.onboardingCompletedAt instanceof Date);
  const again = await store.update(fresh, {
    theme: 'dark',
    timeZone: 'Africa/Cairo',
    completeOnboarding: true,
  });
  const edited = await store.update(fresh, { dailyTasksGoal: 3 });
  for (const row of [again, edited]) {
    assert.equal(
      row.onboardingCompletedAt?.getTime(),
      completed.onboardingCompletedAt.getTime(),
    );
  }
  assert.deepEqual(
    { ...again, updatedAt: null },
    { ...completed, updatedAt: null },
  );
  assert.equal(edited.dailyTasksGoal, 3);
  assert.equal(edited.dailyMinutesGoal, 30);
  assert.deepEqual(await store.get(fresh), edited);
  assert.equal((await ownerRows(fresh)).length, 1);
});

test('concurrent first updates for one user leave exactly one row', async () => {
  const store = createPreferenceStore(database.db);
  const fresh = await newUser();
  const rows = await Promise.all([
    store.update(fresh, { locale: 'en', completeOnboarding: true }),
    store.update(fresh, { locale: 'en', completeOnboarding: true }),
  ]);
  assert.equal(rows[0].createdAt.getTime(), rows[1].createdAt.getTime());
  assert.equal(
    rows[0].onboardingCompletedAt?.getTime(),
    rows[1].onboardingCompletedAt?.getTime(),
  );
  assert.equal((await ownerRows(fresh)).length, 1);
});

test('the store cannot see or change another user', async () => {
  const store = createPreferenceStore(database.db);
  const [beforeB] = await ownerRows(users.B);
  await store.update(users.A, { dailyMinutesGoal: 45 });
  const fromA = await store.get(users.A);
  assert.equal(fromA?.userId, users.A);
  const [afterB] = await ownerRows(users.B);
  assert.deepEqual(afterB, beforeB);
});
