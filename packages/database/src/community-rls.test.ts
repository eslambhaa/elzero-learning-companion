import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createTestDatabase } from './testing.js';

// B033 real-role tests for migration 0022 (community_consent, public_aliases, community_private).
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
const api = <T>(fn: () => Promise<T>) => asRole('elzero_api', fn);
const join = (u: string, a: string) =>
  api(
    async () => (await q('select community_private.join($1, $2)', [u, a])).rows,
  );

before(async () => {
  database = await createTestDatabase();
});
after(() => database.close());

test('tables exist with RLS and no write grants for any API role', async () => {
  for (const t of ['community_consent', 'public_aliases']) {
    const { rows } = await q(
      `select relrowsecurity r from pg_class where oid = ('public.' || $1)::regclass`,
      [t],
    );
    assert.equal(rows[0]?.r, true, t);
    for (const role of ['anon', 'authenticated', 'elzero_api', 'service_role'])
      for (const priv of ['INSERT', 'UPDATE', 'DELETE'])
        assert.equal(
          (
            await q('select has_table_privilege($1, $2, $3) h', [
              role,
              `public.${t}`,
              priv,
            ])
          ).rows[0].h,
          false,
          `${role} ${priv} ${t}`,
        );
  }
});

test('alias check constraint and case-insensitive uniqueness', async () => {
  const { userA, userB } = database;
  await assert.rejects(
    q(`insert into public.public_aliases (user_id, alias) values ($1, 'Bad')`, [
      userA,
    ]),
  );
  await assert.rejects(
    q(`insert into public.public_aliases (user_id, alias) values ($1, 'ab')`, [
      userA,
    ]),
  );
  await q(
    `insert into public.public_aliases (user_id, alias) values ($1, 'owl_one')`,
    [userA],
  );
  await assert.rejects(
    q(
      `insert into public.public_aliases (user_id, alias) values ($1, 'owl_one')`,
      [userB],
    ),
  );
  await q('delete from public.public_aliases');
});

test('only one active consent per user (partial unique)', async () => {
  const { userA } = database;
  await q('insert into public.community_consent (user_id) values ($1)', [
    userA,
  ]);
  await assert.rejects(
    q('insert into public.community_consent (user_id) values ($1)', [userA]),
  );
  await q('update public.community_consent set withdrawn_at = now()');
  await q('insert into public.community_consent (user_id) values ($1)', [
    userA,
  ]);
  await q('delete from public.community_consent');
});

test('user A cannot read or write user B consent or alias', async () => {
  const { userA, userB } = database;
  await q('insert into public.community_consent (user_id) values ($1)', [
    userB,
  ]);
  await q(
    `insert into public.public_aliases (user_id, alias) values ($1, 'bee_user')`,
    [userB],
  );
  await asRole(
    'authenticated',
    async () => {
      assert.equal(
        (await q('select 1 from public.community_consent')).rows.length,
        0,
      );
      assert.equal(
        (await q('select 1 from public.public_aliases')).rows.length,
        0,
      );
    },
    userA,
  );
  await asRole(
    'authenticated',
    async () => {
      await assert.rejects(
        q('update public.public_aliases set alias = $1', ['hijack']),
      );
      await assert.rejects(q('delete from public.community_consent'));
      await assert.rejects(
        q('insert into public.community_consent (user_id) values ($1)', [
          userB,
        ]),
      );
    },
    userA,
  );
  await asRole(
    'authenticated',
    async () =>
      assert.equal(
        (await q('select 1 from public.public_aliases')).rows.length,
        1,
      ),
    userB,
  );
  await q('delete from public.public_aliases');
  await q('delete from public.community_consent');
});

test('community_private functions are executable by elzero_api only', async () => {
  const { userA } = database;
  for (const role of ['anon', 'authenticated', 'service_role'])
    await asRole(role, async () => {
      await assert.rejects(q('select community_private.leaderboard(10, 0)'));
      await assert.rejects(
        q('select * from community_private.leaderboard_for($1, 10, 0)', [
          userA,
        ]),
      );
    });
  // 0023: the API reads the leaderboard through leaderboard_for (filtered
  // for the caller); the unfiltered leaderboard is executable by nobody.
  await api(async () => {
    await assert.rejects(q('select community_private.leaderboard(10, 0)'));
    // It runs (and refuses a caller who is not a member).
    await assert.rejects(
      q('select * from community_private.leaderboard_for($1, 10, 0)', [userA]),
      { message: 'community_not_joined' },
    );
  });
});

test('join below 50% Full Track is rejected and writes nothing', async () => {
  const { userA } = database;
  await assert.rejects(join(userA, 'low_progress'));
  assert.equal(
    (await q('select 1 from public.community_consent')).rows.length,
    0,
  );
  assert.equal((await q('select 1 from public.public_aliases')).rows.length, 0);
});

test('leaderboard orders by pct desc then earliest consent, no user_id, withdrawn absent', async () => {
  const { userA, userB } = database;
  await q(
    `insert into public.community_consent (user_id, consented_at) values ($1, now() - interval '2 day'), ($2, now() - interval '1 day')`,
    [userA, userB],
  );
  await q(
    `insert into public.public_aliases (user_id, alias) values ($1, 'first_one'), ($2, 'second_one')`,
    [userA, userB],
  );
  const rows = await api(
    async () =>
      (
        await q('select * from community_private.leaderboard_for($1, 10, 0)', [
          userB,
        ])
      ).rows,
  );
  assert.equal(rows.length, 2);
  assert.deepEqual(Object.keys(rows[0]).sort(), [
    'alias',
    'full_track_pct',
    'rank',
  ]);
  assert.deepEqual(
    rows.map((r) => r.alias),
    ['first_one', 'second_one'],
  ); // equal pct: earliest consent first
  await api(() => q('select community_private.withdraw($1)', [userA]));
  const after = await api(
    async () =>
      (
        await q('select * from community_private.leaderboard_for($1, 10, 0)', [
          userB,
        ])
      ).rows,
  );
  assert.deepEqual(
    after.map((r) => r.alias),
    ['second_one'],
  );
  const kept = await q(
    'select withdrawn_at from public.community_consent where user_id = $1',
    [userA],
  );
  assert.ok(kept.rows[0].withdrawn_at);
  assert.equal(
    (await q('select 1 from public.public_aliases where user_id = $1', [userA]))
      .rows.length,
    1,
  ); // alias stays reserved
});
