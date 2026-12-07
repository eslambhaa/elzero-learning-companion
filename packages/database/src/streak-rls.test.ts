import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createStreakStore } from './streak.js';
import { createTestDatabase } from './testing.js';

// Real roles via set session authorization.
let database: Awaited<ReturnType<typeof createTestDatabase>>;
const q = <T = Record<string, unknown>>(text: string, params: unknown[] = []) =>
  database.client.query<T>(text, params);
async function asRole<T>(role: string, fn: () => Promise<T>) {
  await database.client.exec(`set session authorization ${role}`);
  try {
    return await fn();
  } finally {
    await database.client.exec('set session authorization postgres');
  }
}
function asUser<T>(sub: string, fn: () => Promise<T>) {
  return asRole('authenticated', async () => {
    await q(`select set_config('request.jwt.claims', $1, false)`, [
      JSON.stringify({ sub, role: 'authenticated' }),
    ]);
    try {
      return await fn();
    } finally {
      await q(`select set_config('request.jwt.claims', '', false)`);
    }
  });
}
const count = async (user: string) =>
  (
    await q<{ n: number }>(
      'select count(*)::int as n from public.streak_days where user_id = $1',
      [user],
    )
  ).rows[0].n;
const insertSql = `insert into public.streak_days
  (user_id, attributed_date, source_kind, source_ref, event_at, event_timezone, rule_version, grace)
  values ($1, $2, 'task', $3, '2026-06-10T15:00:00Z', 'UTC', 1, false)`;
async function newUser() {
  const id = randomUUID();
  await q('insert into auth.users (id) values ($1)', [id]);
  return id;
}
const record = (u: string, ref: string, iso: string) =>
  createStreakStore(database.db).recordActivity({
    userId: u,
    kind: 'task',
    ref,
    occurredAt: new Date(iso),
    timeZone: 'UTC',
  });

before(async () => {
  database = await createTestDatabase();
});
after(() => database.close());

test('UUID rule: id is a uuid primary key with a default; (user_id, attributed_date) is unique', async () => {
  const { rows } = await q<{ data_type: string; column_default: string }>(
    `select data_type, column_default from information_schema.columns
     where table_schema = 'public' and table_name = 'streak_days' and column_name = 'id'`,
  );
  assert.equal(rows[0].data_type, 'uuid');
  assert.match(rows[0].column_default, /gen_random_uuid/);
  const pk = await q<{ column_name: string }>(
    `select a.attname as column_name from pg_index i
     join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
     where i.indrelid = 'public.streak_days'::regclass and i.indisprimary`,
  );
  assert.deepEqual(
    pk.rows.map((r) => r.column_name),
    ['id'],
  );
  const u = await newUser();
  await q(insertSql, [u, '2026-06-10', 'a']);
  await assert.rejects(
    q(insertSql, [u, '2026-06-10', 'b']),
    /unique|duplicate/i,
  );
  await assert.rejects(
    q(insertSql, [u, '2026-06-11', 'a']),
    /unique|duplicate/i,
  );
});

test('elzero_api records through the private function but cannot write streak_days', async () => {
  const u = await newUser();
  const r = await asRole(
    'elzero_api',
    async () =>
      (
        await q<{ r: string }>(
          `select streak_private.record_activity($1, 'task', 'p1', '2026-06-10T15:00:00Z', 'UTC', 1, 12) as r`,
          [u],
        )
      ).rows[0].r,
  );
  assert.equal(r, 'attributed');
  assert.equal(await count(u), 1);
  for (const sql of [
    insertSql.replace('$2', "'2026-07-01'").replace('$3', "'z'"),
    'update public.streak_days set rule_version = 9',
    'delete from public.streak_days',
  ]) {
    await assert.rejects(
      asRole('elzero_api', () => q(sql, sql.startsWith('insert') ? [u] : [])),
      /permission denied/,
    );
  }
  assert.equal(await count(u), 1);
});

test('elzero_api can execute the streak summary function', async () => {
  const u = await newUser();
  await record(u, 'a', '2026-06-10T15:00:00Z');
  const { rows } = await asRole('elzero_api', () =>
    q('select * from streak_private.summary($1, $2::date)', [u, '2026-06-10']),
  );
  assert.equal(rows.length, 1);
});

for (const role of ['authenticated', 'anon', 'service_role']) {
  test(`${role} cannot execute the private functions or write`, async () => {
    const u = await newUser();
    await assert.rejects(
      asRole(role, () =>
        q(
          `select streak_private.record_activity($1, 'task', 'x', now(), 'UTC', 1, 12)`,
          [u],
        ),
      ),
      /permission denied/,
    );
    await assert.rejects(
      asRole(role, () =>
        q('select * from streak_private.summary($1, current_date)', [u]),
      ),
      /permission denied/,
    );
    await assert.rejects(
      asRole(role, () => q(insertSql, [u, '2026-06-10', 'x'])),
      /permission denied|row-level security/,
    );
    assert.equal(await count(u), 0);
  });
}

test('authenticated sees own rows only and cannot update or delete them', async () => {
  const a = await newUser();
  const b = await newUser();
  await record(a, 'a1', '2026-06-10T15:00:00Z');
  await record(b, 'b1', '2026-06-10T15:00:00Z');
  await record(b, 'b2', '2026-06-11T15:00:00Z');
  const seen = await asUser(
    a,
    async () =>
      (await q<{ user_id: string }>('select user_id from public.streak_days'))
        .rows,
  );
  assert.deepEqual(
    seen.map((r) => r.user_id),
    [a],
  );
  for (const sql of [
    'update public.streak_days set rule_version = 9',
    'delete from public.streak_days',
  ]) {
    await assert.rejects(
      asUser(a, () => q(sql)),
      /permission denied/,
    );
  }
  assert.equal(await count(b), 2);
});

test('authenticated without claims and anon select nothing / are denied', async () => {
  const u = await newUser();
  await record(u, 'a', '2026-06-10T15:00:00Z');
  const none = await asRole('authenticated', () =>
    q('select * from public.streak_days'),
  );
  assert.equal(none.rows.length, 0);
  await assert.rejects(
    asRole('anon', () => q('select * from public.streak_days')),
    /permission denied/,
  );
});

test('guard: even the owner cannot update or delete a row directly', async () => {
  const u = await newUser();
  await record(u, 'a', '2026-06-10T15:00:00Z');
  await assert.rejects(
    q('update public.streak_days set rule_version = 9 where user_id = $1', [u]),
    /insert-only/,
  );
  await assert.rejects(
    q('delete from public.streak_days where user_id = $1', [u]),
    /insert-only/,
  );
  assert.equal(await count(u), 1);
});

test('deleting the auth user cascades its rows', async () => {
  const u = await newUser();
  await record(u, 'a', '2026-06-10T15:00:00Z');
  await q('delete from auth.users where id = $1', [u]);
  assert.equal(await count(u), 0);
});

test('check constraints: kind and rule_version', async () => {
  const u = await newUser();
  await assert.rejects(
    q(insertSql.replace("'task'", "'timer'"), [u, '2026-06-10', 'a']),
    /check constraint/,
  );
  await assert.rejects(
    q(insertSql.replace(', 1, false', ', 0, false'), [u, '2026-06-10', 'a']),
    /check constraint/,
  );
});
