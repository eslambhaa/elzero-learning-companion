import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Transaction } from '@electric-sql/pglite';
import { createTestDatabase } from './testing.js';

let database: Awaited<ReturnType<typeof createTestDatabase>>;
before(async () => {
  database = await createTestDatabase();
});
after(async () => {
  await database.close();
});

function asUser<T>(sub: string, fn: (tx: Transaction) => Promise<T>) {
  return database.client.transaction(async (tx) => {
    await tx.query('set local role authenticated');
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({ sub, role: 'authenticated' }),
    ]);
    return fn(tx);
  });
}
async function ownerRows(userId: string) {
  const { rows } = await database.client.query<Record<string, unknown>>(
    'select * from public.study_sessions where user_id = $1 order by started_at',
    [userId],
  );
  return rows;
}
const insertSql = `insert into public.study_sessions
  (user_id, idempotency_key, state, started_at, ended_at, accumulated_seconds)
  values ($1, $2, 'ended', '2026-01-01T10:00:00Z', '2026-01-01T10:30:00Z', 1800)`;
const rlsViolation = /row-level security/;
const permissionDenied = /permission denied/;
const checkViolation = /check constraint/;

for (const [name, other] of [
  ['A', 'B'],
  ['B', 'A'],
] as const) {
  const users = () => ({ A: database.userA, B: database.userB });
  test(`AC8: ${name} inserts and reads own sessions but not ${other}'s`, async () => {
    const [own, theirs] = [users()[name], users()[other]];
    await asUser(own, (tx) => tx.query(insertSql, [own, randomUUID()]));
    await database.client.query(insertSql, [theirs, randomUUID()]);
    const { rows } = await asUser(own, (tx) =>
      tx.query<{ user_id: string }>(
        'select user_id from public.study_sessions',
      ),
    );
    assert.ok(rows.length >= 1);
    assert.ok(rows.every((row) => row.user_id === own));
  });
  test(`AC8: ${name} cannot update ${other}'s sessions`, async () => {
    const [own, theirs] = [users()[name], users()[other]];
    const before = await ownerRows(theirs);
    const result = await asUser(own, (tx) =>
      tx.query(
        'update public.study_sessions set accumulated_seconds = 1 where user_id = $1',
        [theirs],
      ),
    );
    assert.equal(result.affectedRows, 0);
    assert.deepEqual(await ownerRows(theirs), before);
  });
  test(`AC8: ${name} cannot insert a session for ${other}`, async () => {
    const [own, theirs] = [users()[name], users()[other]];
    await assert.rejects(
      asUser(own, (tx) => tx.query(insertSql, [theirs, randomUUID()])),
      rlsViolation,
    );
    assert.ok(own);
  });
  test(`AC8: ${name} cannot delete own sessions`, async () => {
    const own = users()[name];
    const count = (await ownerRows(own)).length;
    await assert.rejects(
      asUser(own, (tx) =>
        tx.query('delete from public.study_sessions where user_id = $1', [own]),
      ),
      permissionDenied,
    );
    assert.equal((await ownerRows(own)).length, count);
  });
}

test('AC8: ended_at before started_at violates a check constraint', async () => {
  const own = database.userA;
  await assert.rejects(
    asUser(own, (tx) =>
      tx.query(
        `insert into public.study_sessions
         (user_id, idempotency_key, state, started_at, ended_at, accumulated_seconds)
         values ($1, $2, 'ended', '2026-01-01T10:30:00Z', '2026-01-01T10:00:00Z', 0)`,
        [own, randomUUID()],
      ),
    ),
    checkViolation,
  );
});

test('AC8: anon cannot read study sessions', async () => {
  await assert.rejects(
    database.client.transaction(async (tx) => {
      await tx.query('set local role anon');
      return tx.query('select * from public.study_sessions');
    }),
    permissionDenied,
  );
});
