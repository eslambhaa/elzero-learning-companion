import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTestDatabase } from './testing.js';
import { migrationsFolder } from './migrations.js';

// #34 (34a) AC1-3, AC13: migration 0023_community_friends, its tables,
// RLS, grants and function privileges, under the real roles.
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

const tables = ['friend_requests', 'friendships', 'member_blocks', 'reports'];
const roles = ['anon', 'authenticated', 'service_role', 'elzero_api'];

before(async () => {
  database = await createTestDatabase();
});
after(() => database.close());

test('AC1: journal has idx 23 / 0023_community_friends after 0022', () => {
  const journal = JSON.parse(
    readFileSync(`${migrationsFolder}/meta/_journal.json`, 'utf8'),
  ) as { entries: { idx: number; tag: string }[] };
  const tags = journal.entries.map((e) => e.tag);
  const entry = journal.entries.find((e) => e.idx === 23);
  assert.equal(entry?.tag, '0023_community_friends');
  assert.ok(
    tags.indexOf('0023_community_friends') >
      tags.indexOf('0022_community_leaderboard'),
  );
  const sql = readFileSync(
    `${migrationsFolder}/0023_community_friends.sql`,
    'utf8',
  );
  assert.match(sql, /--> statement-breakpoint/);
});

test('AC1: the 4 tables exist with RLS enabled and forced', async () => {
  for (const t of tables) {
    const { rows } = await q(
      `select relrowsecurity r, relforcerowsecurity f from pg_class
        where oid = to_regclass('public.' || $1)`,
      [t],
    );
    assert.equal(rows.length, 1, `${t} exists`);
    assert.equal(rows[0].r, true, `${t} RLS enabled`);
    assert.equal(rows[0].f, true, `${t} RLS forced`);
  }
});

test('AC1: pending-pair, one-open-report and check constraints hold', async () => {
  const { userA, userB } = database;
  await q(
    'insert into public.friend_requests (requester_id, addressee_id) values ($1, $2)',
    [userA, userB],
  );
  // At most one pending request per pair, either direction.
  await assert.rejects(
    q(
      'insert into public.friend_requests (requester_id, addressee_id) values ($1, $2)',
      [userB, userA],
    ),
  );
  await assert.rejects(
    q(
      'insert into public.friend_requests (requester_id, addressee_id) values ($1, $1)',
      [userA],
    ),
  );
  // pending <=> responded_at is null
  await assert.rejects(
    q(
      `update public.friend_requests set state = 'accepted' where requester_id = $1`,
      [userA],
    ),
  );
  await q('delete from public.friend_requests');
  const [low, high] = [userA, userB].sort();
  await assert.rejects(
    q('insert into public.friendships (user_low, user_high) values ($1, $2)', [
      high,
      low,
    ]),
  );
  await assert.rejects(
    q(
      'insert into public.member_blocks (blocker_id, blocked_id) values ($1, $1)',
      [userA],
    ),
  );
  const report = (reason: string, details: string | null) =>
    q(
      `insert into public.reports (reporter_id, reported_user_id, reported_alias, reason, details)
        values ($1, $2, 'bee_user', $3, $4)`,
      [userA, userB, reason, details],
    );
  await assert.rejects(report('bogus', null));
  await assert.rejects(report('spam', 'x'.repeat(501)));
  await assert.rejects(report('spam', ''));
  await report('spam', null);
  await assert.rejects(report('harassment', null)); // one open report per pair
  const { rows } = await q(
    'select target_kind, target_ref, state, resolved_at from public.reports',
  );
  assert.deepEqual(rows, [
    {
      target_kind: 'member',
      target_ref: null,
      state: 'open',
      resolved_at: null,
    },
  ]);
  await q('delete from public.reports');
});

test('AC2: no client role has SELECT/INSERT/UPDATE/DELETE on the 4 tables', async () => {
  for (const t of tables)
    for (const role of roles)
      for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE'])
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
});

test('AC2/AC13: a learner select on each table fails, reports included', async () => {
  const { userA, userB } = database;
  await q(
    `insert into public.reports (reporter_id, reported_user_id, reported_alias, reason)
      values ($1, $2, 'bee_user', 'spam')`,
    [userA, userB],
  );
  for (const t of tables)
    assert.ok(
      (await q('select to_regclass($1) r', [`public.${t}`])).rows[0].r,
      `${t} exists`,
    );
  for (const t of tables)
    for (const sub of [userA, userB])
      await asRole(
        'authenticated',
        () => assert.rejects(q(`select * from public.${t}`), t),
        sub,
      );
  for (const role of ['anon', 'elzero_api', 'service_role'])
    for (const t of tables)
      await asRole(role, () =>
        assert.rejects(q(`select * from public.${t}`), `${role} ${t}`),
      );
  await q('delete from public.reports');
});

const granted = [
  'find_member(uuid, text)',
  'request_friend(uuid, text)',
  'respond_friend(uuid, uuid, boolean)',
  'cancel_friend_request(uuid, uuid)',
  'remove_friend(uuid, text)',
  'block_member(uuid, text)',
  'unblock_member(uuid, text)',
  'report_member(uuid, text, text, text)',
  'relations(uuid)',
  'leaderboard_for(uuid, integer, integer)',
  'join(uuid, text)',
  'withdraw(uuid)',
  'set_alias(uuid, text)',
];
const internal = [
  'is_member(uuid)',
  'blocked_between(uuid, uuid)',
  'lock_pair(uuid, uuid)',
  'visible_member(uuid, text)',
  'full_track_pct(uuid)',
  'leaderboard(integer, integer)',
];
const can = async (role: string, fn: string) =>
  (
    await q('select has_function_privilege($1, $2, $3) h', [
      role,
      `community_private.${fn}`,
      'EXECUTE',
    ])
  ).rows[0].h;

test('AC3: only elzero_api can execute the 13 granted functions', async () => {
  for (const fn of granted) {
    for (const role of ['anon', 'authenticated', 'service_role'])
      assert.equal(await can(role, fn), false, `${role} ${fn}`);
    assert.equal(await can('elzero_api', fn), true, `elzero_api ${fn}`);
  }
});

test('AC3: helpers and leaderboard(int,int) are executable by no client role', async () => {
  for (const fn of internal)
    for (const role of roles)
      assert.equal(await can(role, fn), false, `${role} ${fn}`);
});

test('AC3: the functions are security definer with an empty search_path', async () => {
  for (const fn of [...granted.slice(0, 10), ...internal.slice(0, 4)]) {
    const { rows } = await q(
      `select p.prosecdef d, p.proconfig c from pg_proc p
        where p.oid = to_regprocedure('community_private.' || $1)`,
      [fn],
    );
    assert.equal(rows.length, 1, `${fn} exists`);
    assert.equal(rows[0].d, true, `${fn} security definer`);
    assert.ok(
      (rows[0].c as string[] | null)?.some((s) =>
        /^search_path=(""|)$/.test(s),
      ),
      `${fn} search_path`,
    );
  }
});

test('AC13: no community_private function returns reporter_id or report rows', async () => {
  const { rows: exists } = await q(
    `select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'community_private' and p.proname = 'report_member'
        and p.prorettype = 'void'::regtype`,
  );
  assert.equal(exists.length, 1, 'report_member exists and returns void');
  // Output columns only (table/out/inout); inputs may be called reason/details.
  const { rows } = await q(
    `select p.proname, a.name from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      cross join lateral unnest(p.proargnames, p.proargmodes::text[]) as a(name, mode)
      where n.nspname = 'community_private' and a.mode in ('o', 't', 'b')
        and a.name in ('reporter_id', 'reported_user_id', 'reason', 'details', 'user_id')`,
  );
  assert.deepEqual(rows, []);
});
