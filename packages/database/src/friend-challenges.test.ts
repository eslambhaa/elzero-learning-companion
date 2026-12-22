import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import {
  challengeEventKinds,
  challengePeriod,
  challengeSeeds,
  challengeVersionFor,
  type ChallengeKind,
} from '@elzero/shared';
import { createChallengeStore } from './challenges.js';
import { CommunityError, createCommunityStore } from './community.js';
import type { Database } from './index.js';
import { migrationsFolder } from './migrations.js';
import { createTestDatabase } from './testing.js';

// #123 Part A, AC A6-A17: friend challenges through community_private
// (migration 0037_friend_challenges), called as elzero_api like the API does,
// plus the store. Windows are computed with the #28 helpers from
// @elzero/shared for the real current time, because the functions check that
// the window holds now(). Ended windows are inserted directly as the fixture
// owner (the table checks do not involve now()).
type Db = Awaited<ReturnType<typeof createTestDatabase>>;
type Row = Record<string, unknown>;
let database: Db;

const WEEKLY = 'weekly_verified_passes';
const MONTHLY = 'monthly_verified_passes';
const DAY = 86_400_000;
const migrationText = () =>
  readFileSync(`${migrationsFolder}/0037_friend_challenges.sql`, 'utf8');
const statementsOnly = (sql: string) => sql.replace(/--.*$/gm, '');

const q = (text: string, params: unknown[] = []) =>
  database.client.query<Row>(text, params);
async function api(text: string, params: unknown[] = []) {
  await database.client.exec('set session authorization elzero_api');
  try {
    return await q(text, params);
  } finally {
    await database.client.exec('set session authorization postgres');
  }
}
const fails = (promise: Promise<unknown>, code: string) =>
  assert.rejects(promise, { message: `community_${code}` });

// --- members and friends (0023) ---------------------------------------------

let seq = 0;
async function member(alias: string) {
  const id = randomUUID();
  await q('insert into auth.users (id) values ($1)', [id]);
  await q(
    `insert into public.community_consent (user_id, consented_at)
      values ($1, now() - make_interval(secs => $2))`,
    [id, 100000 - seq++],
  );
  await q(
    'insert into public.public_aliases (user_id, alias) values ($1, $2)',
    [id, alias],
  );
  return id;
}
const withdraw = (u: string) =>
  api('select community_private.withdraw($1)', [u]);
const rejoin = (u: string) =>
  q('insert into public.community_consent (user_id) values ($1)', [u]);
const requestFriend = async (actor: string, alias: string) =>
  (
    await api('select community_private.request_friend($1, $2) id', [
      actor,
      alias,
    ])
  ).rows[0].id as string;
const respondFriend = (actor: string, id: string, accept: boolean) =>
  api('select community_private.respond_friend($1, $2::uuid, $3)', [
    actor,
    id,
    accept,
  ]);
const makeFriends = async (a: string, b: string, bAlias: string) =>
  respondFriend(b, await requestFriend(a, bAlias), true);
const unfriend = (actor: string, alias: string) =>
  api('select community_private.remove_friend($1, $2)', [actor, alias]);
const block = (actor: string, alias: string) =>
  api('select community_private.block_member($1, $2)', [actor, alias]);
const unblock = (actor: string, alias: string) =>
  api('select community_private.unblock_member($1, $2)', [actor, alias]);
// Two friends, aliases `${prefix}_a` and `${prefix}_b`.
async function pair(prefix: string) {
  const a = await member(`${prefix}_a`);
  const b = await member(`${prefix}_b`);
  await makeFriends(a, b, `${prefix}_b`);
  return { a, b, aAlias: `${prefix}_a`, bAlias: `${prefix}_b` };
}

// --- challenges (0037) ------------------------------------------------------

const kindOf = (key: string) =>
  challengeSeeds.find((seed) => seed.key === key)!.kind;
// The #28 period of key for zone at now: what the API passes to SQL.
function plan(key: string, timeZone = 'UTC', now = new Date()) {
  const kind = kindOf(key);
  const period = challengePeriod(kind, timeZone, now);
  const seed = challengeVersionFor(key, period.start)!;
  return {
    key,
    kind,
    version: seed.version,
    target: seed.target,
    periodStart: period.start,
    periodEnd: period.end,
    startsAt: new Date(period.startMs).toISOString(),
    endsAt: new Date(period.endMs).toISOString(),
    startMs: period.startMs,
    endMs: period.endMs,
  };
}
type Plan = ReturnType<typeof plan>;
const createSql = `select community_private.create_challenge($1, $2, $3, $4,
  $5::integer, $6::integer, $7::date, $8::timestamptz, $9::timestamptz) id`;
const createWith = async (params: unknown[]) =>
  (await api(createSql, params)).rows[0].id as string;
const argsOf = (actor: string, alias: string, p: Plan): unknown[] => [
  actor,
  alias,
  p.key,
  p.kind,
  p.version,
  p.target,
  p.periodStart,
  p.startsAt,
  p.endsAt,
];
const create = (actor: string, alias: string, key = WEEKLY) =>
  createWith(argsOf(actor, alias, plan(key)));
const respond = (actor: string, id: string, accept: boolean) =>
  api('select community_private.respond_challenge($1, $2::uuid, $3)', [
    actor,
    id,
    accept,
  ]);
const cancel = (actor: string, id: string) =>
  api('select community_private.cancel_challenge($1, $2::uuid)', [actor, id]);
// The listing as JSON (dates as YYYY-MM-DD, instants as ISO text).
const list = async (actor: string) =>
  (
    await api(
      'select to_jsonb(c) as row from community_private.challenges($1) c',
      [actor],
    )
  ).rows.map((r) => r.row as Row);
const listed = async (actor: string, id: string) =>
  (await list(actor)).find((r) => r.challenge_id === id) ?? null;
const stateOf = async (id: string) =>
  (
    await q(
      'select state, responded_at from public.friend_challenges where id = $1',
      [id],
    )
  ).rows[0] as { state: string; responded_at: Date | null } | undefined;
const pendingBetween = async (a: string, b: string) =>
  Number(
    (
      await q(
        `select count(*)::int n from public.friend_challenges
          where state = 'pending' and ((challenger_id = $1 and challenged_id = $2)
            or (challenger_id = $2 and challenged_id = $1))`,
        [a, b],
      )
    ).rows[0].n,
  );

// A row inserted as the fixture owner: a 7-day (weekly) or calendar-month
// (monthly) window starting at start.
async function fixture(
  challenger: string,
  challenged: string,
  {
    key = WEEKLY,
    start,
    state = 'accepted',
  }: { key?: string; start: Date; state?: string },
) {
  const kind: ChallengeKind = kindOf(key);
  const end = new Date(start);
  if (kind === 'weekly') end.setTime(start.getTime() + 7 * DAY);
  else end.setUTCMonth(end.getUTCMonth() + 1);
  const seed = challengeSeeds.find((s) => s.key === key)!;
  const { rows } = await q(
    `insert into public.friend_challenges (challenger_id, challenged_id,
       challenge_key, kind, challenge_version, target, period_start, starts_at,
       ends_at, state, responded_at)
     values ($1, $2, $3, $4, $5, $6, $7::date, $8, $9, $10,
       case when $10 = 'pending' then null else now() end)
     returning id`,
    [
      challenger,
      challenged,
      key,
      kind,
      seed.version,
      seed.target,
      start.toISOString().slice(0, 10),
      start.toISOString(),
      end.toISOString(),
      state,
    ],
  );
  return String(rows[0].id);
}
// Midnight UTC, days ago (a window ending at that point is over).
const daysAgo = (days: number) => {
  const d = new Date(Date.now() - days * DAY);
  d.setUTCHours(0, 0, 0, 0);
  return d;
};

// --- xp ledger (0021) -------------------------------------------------------

let source = 0;
async function award(
  user: string,
  kind: string,
  at: Date | string,
  sourceId = `src-${++source}`,
  version = 1,
) {
  const { rows } = await q(
    `insert into public.xp_ledger (user_id, entry_kind, event_kind, source_id,
       award_version, xp, created_at)
     values ($1, 'award', $2, $3, $4, 20, $5) returning id`,
    [user, kind, sourceId, version, at instanceof Date ? at.toISOString() : at],
  );
  return String(rows[0].id);
}
async function reverse(id: string) {
  await q(
    `insert into public.xp_ledger (user_id, entry_kind, event_kind, source_id,
       award_version, xp, reverses_id, reason, reviewer_id)
     select user_id, 'reversal', event_kind, source_id, award_version, -xp,
       id, 'test reversal', $2 from public.xp_ledger where id = $1`,
    [id, randomUUID()],
  );
}
// An instant inside [startMs, now].
const inside = (p: Plan) => new Date(Math.floor((p.startMs + Date.now()) / 2));

before(async () => {
  database = await createTestDatabase();
});
after(() => database.close());

// --- A6: actor and input ----------------------------------------------------

test('A6: a non-member, withdrawn or alias-only actor gets community_not_joined from every new function', async () => {
  await member('a6_target');
  const outsider = randomUUID();
  await q('insert into auth.users (id) values ($1)', [outsider]);
  const gone = await member('a6_gone');
  await withdraw(gone);
  const aliasOnly = randomUUID();
  await q('insert into auth.users (id) values ($1)', [aliasOnly]);
  await q(
    'insert into public.public_aliases (user_id, alias) values ($1, $2)',
    [aliasOnly, 'a6_alias_only'],
  );
  for (const actor of [outsider, gone, aliasOnly]) {
    await fails(create(actor, 'a6_target'), 'not_joined');
    await fails(respond(actor, randomUUID(), true), 'not_joined');
    await fails(respond(actor, randomUUID(), false), 'not_joined');
    await fails(cancel(actor, randomUUID()), 'not_joined');
    await fails(list(actor), 'not_joined');
  }
});

test('A6: null or badly formed input is community_invalid, including a window that does not hold now()', async () => {
  const { a, bAlias } = await pair('a6v');
  const p = plan(WEEKLY);
  const good = argsOf(a, bAlias, p);
  for (let i = 0; i < good.length; i++) {
    const args = [...good];
    args[i] = null;
    await fails(createWith(args), 'invalid');
  }
  const change = (i: number, value: unknown) => {
    const args = [...good];
    args[i] = value;
    return createWith(args);
  };
  for (const alias of ['ab', '1abc', 'has space', 'x'.repeat(21), 'é_alias'])
    await fails(change(1, alias), 'invalid');
  for (const key of ['Weekly', 'bad-key', '', 'k'.repeat(81)])
    await fails(change(2, key), 'invalid');
  await fails(change(3, 'daily'), 'invalid');
  await fails(change(4, 0), 'invalid');
  await fails(change(4, -1), 'invalid');
  await fails(change(5, 0), 'invalid');
  await fails(change(5, 101), 'invalid');
  // Last week's and next week's windows do not hold now().
  const shift = (ms: number) => {
    const args = [...good];
    args[7] = new Date(p.startMs + ms).toISOString();
    args[8] = new Date(p.endMs + ms).toISOString();
    return createWith(args);
  };
  await fails(shift(-7 * DAY), 'invalid');
  await fails(shift(7 * DAY), 'invalid');
  // A weekly kind with the month's window, and a monthly kind with the week's.
  const month = plan(MONTHLY);
  await fails(
    createWith([
      ...good.slice(0, 6),
      month.periodStart,
      month.startsAt,
      month.endsAt,
    ]),
    'invalid',
  );
  await fails(change(3, 'monthly'), 'invalid');
  // A window that holds now() but runs backwards.
  await fails(
    createWith([...good.slice(0, 7), p.endsAt, p.startsAt]),
    'invalid',
  );
  await fails(
    api('select community_private.respond_challenge($1, null, true)', [a]),
    'invalid',
  );
  await fails(
    api('select community_private.respond_challenge($1, $2::uuid, null)', [
      a,
      randomUUID(),
    ]),
    'invalid',
  );
  await fails(
    api('select community_private.respond_challenge(null, $1::uuid, true)', [
      randomUUID(),
    ]),
    'invalid',
  );
  await fails(
    api('select community_private.cancel_challenge($1, null)', [a]),
    'invalid',
  );
  await fails(
    api('select community_private.cancel_challenge(null, $1::uuid)', [
      randomUUID(),
    ]),
    'invalid',
  );
  await fails(
    api('select * from community_private.challenges(null)'),
    'invalid',
  );
  assert.equal(
    Number(
      (
        await q(
          'select count(*)::int n from public.friend_challenges where challenger_id = $1',
          [a],
        )
      ).rows[0].n,
    ),
    0,
    'nothing was stored',
  );
});

// --- A7: create -------------------------------------------------------------

test('A7: create works only between friends; non-friend, hidden and own aliases are refused', async () => {
  const { a, b, bAlias } = await pair('a7');
  const id = await create(a, bAlias.toUpperCase());
  assert.match(id, /^[0-9a-f-]{36}$/);
  const row = (
    await q('select * from public.friend_challenges where id = $1', [id])
  ).rows[0];
  const p = plan(WEEKLY);
  assert.equal(row.challenger_id, a);
  assert.equal(row.challenged_id, b);
  assert.equal(row.challenge_key, WEEKLY);
  assert.equal(row.kind, 'weekly');
  assert.equal(row.challenge_version, p.version);
  assert.equal(row.target, p.target);
  assert.equal(row.state, 'pending');
  assert.equal(row.responded_at, null);
  assert.equal(new Date(row.starts_at as string).getTime(), p.startMs);
  assert.equal(new Date(row.ends_at as string).getTime(), p.endMs);
  // A repeat (any case) returns the same id.
  assert.equal(await create(a, bAlias), id);
  assert.equal(await pendingBetween(a, b), 1);

  await member('a7_stranger');
  await fails(create(a, 'a7_stranger'), 'not_friends');
  await fails(create(a, 'a7_nobody'), 'member_not_found');
  const gone = await member('a7_gone');
  await makeFriends(a, gone, 'a7_gone');
  await withdraw(gone);
  await fails(create(a, 'a7_gone'), 'member_not_found');
  await fails(create(a, 'a7_a'), 'self');
  await fails(create(a, 'A7_A'), 'self');
  // Blocked either way is answered like an unknown alias.
  const x = await member('a7_x');
  const y = await member('a7_y');
  await makeFriends(a, x, 'a7_x');
  await makeFriends(a, y, 'a7_y');
  await block(a, 'a7_x');
  await fails(create(a, 'a7_x'), 'member_not_found');
  await fails(create(x, 'a7_a'), 'member_not_found');
  await block(y, 'a7_a');
  await fails(create(a, 'a7_y'), 'member_not_found');
  await fails(create(y, 'a7_a'), 'member_not_found');
});

test('A7: an opposite invite while one is pending is incoming_challenge_exists; after acceptance either side gets challenge_exists; weekly and monthly run together', async () => {
  const { a, b, aAlias, bAlias } = await pair('a7o');
  const id = await create(a, bAlias);
  await fails(create(b, aAlias), 'incoming_challenge_exists');
  await respond(b, id, true);
  await fails(create(a, bAlias), 'challenge_exists');
  await fails(create(b, aAlias), 'challenge_exists');
  const monthly = await create(b, aAlias, MONTHLY);
  assert.notEqual(monthly, id);
  await respond(a, monthly, true);
  const states = (await list(a)).map((r) => [r.challenge_key, r.state]).sort();
  assert.deepEqual(states, [
    [MONTHLY, 'active'],
    [WEEKLY, 'active'],
  ]);
});

// --- A8: concurrency --------------------------------------------------------

// One PGlite connection runs these one after the other, so this checks the
// outcome of parallel calls, not the locks under real concurrency (that is
// part of the live check), as friends.test.ts AC6 does.
test('A8: two opposite creates sent together leave exactly one pending row', async () => {
  const { a, b, aAlias, bAlias } = await pair('a8');
  const results = await Promise.allSettled([
    create(a, bAlias),
    create(b, aAlias),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  const failed = results.find((r) => r.status === 'rejected');
  assert.equal(
    (failed as PromiseRejectedResult).reason.message,
    'community_incoming_challenge_exists',
  );
  assert.equal(await pendingBetween(a, b), 1);
});

test('A8: parallel creates by one learner to 12 friends leave at most 10 pending', async () => {
  const actor = await member('a8_many');
  for (let n = 0; n < 12; n++) {
    const f = await member(`a8_f${n}`);
    await makeFriends(actor, f, `a8_f${n}`);
  }
  const results = await Promise.allSettled(
    Array.from({ length: 12 }, (_, n) => create(actor, `a8_f${n}`)),
  );
  const ok = results.filter((r) => r.status === 'fulfilled').length;
  assert.equal(ok, 10);
  for (const r of results)
    if (r.status === 'rejected')
      assert.equal(r.reason.message, 'community_challenge_limit');
  assert.equal(
    Number(
      (
        await q(
          `select count(*)::int n from public.friend_challenges
            where challenger_id = $1 and state = 'pending'`,
          [actor],
        )
      ).rows[0].n,
    ),
    10,
  );
});

// --- A9: limits -------------------------------------------------------------

test('A9: the 11th visible pending invite is challenge_limit; invites to withdrawn or blocked friends do not count', async () => {
  const actor = await member('a9_many');
  const friends: string[] = [];
  for (let n = 0; n < 13; n++) {
    const f = await member(`a9_t${n}`);
    friends.push(f);
    await makeFriends(actor, f, `a9_t${n}`);
  }
  const ids: string[] = [];
  for (let n = 0; n < 10; n++) ids.push(await create(actor, `a9_t${n}`));
  await fails(create(actor, 'a9_t10'), 'challenge_limit');
  // A repeat of an existing invite is still returned at the limit.
  assert.equal(await create(actor, 'a9_t0'), ids[0]);
  // Another key to the same friend is a new invite and counts too.
  await fails(create(actor, 'a9_t0', MONTHLY), 'challenge_limit');
  // A friend who withdrew hides the invite, so it is not counted.
  await withdraw(friends[1]);
  const tenth = await create(actor, 'a9_t10');
  assert.ok(tenth);
  // Back on re-join: 11 visible, so a new one is refused until two go.
  await rejoin(friends[1]);
  await fails(create(actor, 'a9_t11'), 'challenge_limit');
  await cancel(actor, ids[2]);
  await fails(create(actor, 'a9_t11'), 'challenge_limit');
  // Blocking a friend ends (and uncounts) the invite to them.
  await block(actor, 'a9_t3');
  assert.ok(await create(actor, 'a9_t11'));
  await fails(create(actor, 'a9_t12'), 'challenge_limit');
});

test('A9: accepting with 20 active accepted challenges is challenge_limit', async () => {
  const actor = await member('a9_acc');
  const ids: string[] = [];
  for (let n = 0; n < 11; n++) {
    const f = await member(`a9_s${n}`);
    await makeFriends(f, actor, 'a9_acc');
    if (n < 10)
      for (const key of [WEEKLY, MONTHLY])
        ids.push(await create(f, 'a9_acc', key));
    else ids.push(await create(f, 'a9_acc'));
  }
  for (const id of ids.slice(0, 20)) await respond(actor, id, true);
  await fails(respond(actor, ids[20], true), 'challenge_limit');
  assert.equal((await stateOf(ids[20]))?.state, 'pending');
  // Leaving one frees a place.
  await cancel(actor, ids[0]);
  await respond(actor, ids[20], true);
  assert.equal((await stateOf(ids[20]))?.state, 'accepted');
});

test('A9: the 20-active cap holds for the inviter too: no new invite at 20, and no accept that would take the inviter past 20', async () => {
  const inviter = await member('a9_inv');
  const friends: string[] = [];
  for (let n = 0; n < 11; n++) {
    const f = await member(`a9_i${n}`);
    friends.push(f);
    await makeFriends(inviter, f, `a9_i${n}`);
  }
  // 10 weekly accepted, then 9 of 10 monthly accepted: 19 active, 1 pending.
  for (let n = 0; n < 10; n++)
    await respond(friends[n], await create(inviter, `a9_i${n}`), true);
  const monthly: string[] = [];
  for (let n = 0; n < 10; n++)
    monthly.push(await create(inviter, `a9_i${n}`, MONTHLY));
  for (let n = 0; n < 9; n++) await respond(friends[n], monthly[n], true);
  // At 19 the inviter may still invite; that accept makes 20.
  const twentieth = await create(inviter, 'a9_i10');
  await respond(friends[10], twentieth, true);
  // The invitee has 1 active, but the inviter has 20: refused, still pending.
  await fails(respond(friends[9], monthly[9], true), 'challenge_limit');
  assert.equal((await stateOf(monthly[9]))?.state, 'pending');
  // At 20 active the inviter cannot send a new invite.
  await fails(create(inviter, 'a9_i10', MONTHLY), 'challenge_limit');
  // A repeat of an open invite is still returned at the cap.
  assert.equal(await create(inviter, 'a9_i9', MONTHLY), monthly[9]);
  // Leaving one frees a place on both paths.
  await cancel(inviter, twentieth);
  await respond(friends[9], monthly[9], true);
  assert.equal((await stateOf(monthly[9]))?.state, 'accepted');
  await fails(create(inviter, 'a9_i10'), 'challenge_limit');
  await cancel(friends[0], monthly[0]);
  assert.ok(await create(inviter, 'a9_i10'));
});

// --- A10: respond -----------------------------------------------------------

test('A10: only the invitee responds; accept and decline, repeats are no-ops, and the inviter may invite again', async () => {
  const { a, b, bAlias } = await pair('a10');
  const c = await member('a10_c');
  await makeFriends(a, c, 'a10_c');
  const id = await create(a, bAlias);
  await fails(respond(a, id, true), 'challenge_not_found');
  await fails(respond(c, id, true), 'challenge_not_found');
  await fails(respond(b, randomUUID(), true), 'challenge_not_found');
  await respond(b, id, true);
  const accepted = await stateOf(id);
  assert.equal(accepted?.state, 'accepted');
  assert.ok(accepted?.responded_at, 'responded_at set');
  await respond(b, id, true);
  assert.equal((await stateOf(id))?.state, 'accepted', 'repeat accept');
  await fails(respond(b, id, false), 'challenge_not_found');

  const monthly = await create(a, bAlias, MONTHLY);
  await respond(b, monthly, false);
  assert.equal((await stateOf(monthly))?.state, 'declined');
  await respond(b, monthly, false);
  assert.equal((await stateOf(monthly))?.state, 'declined', 'repeat decline');
  await fails(respond(b, monthly, true), 'challenge_not_found');
  assert.equal(await listed(a, monthly), null);
  assert.equal(await listed(b, monthly), null);
  const again = await create(a, bAlias, MONTHLY);
  assert.notEqual(again, monthly);
  assert.equal((await listed(b, again))?.state, 'pending');
});

test('A10: an expired invite, a challenger no longer a friend or member, or a block gives challenge_not_found', async () => {
  const { a, b } = await pair('a10e');
  const expired = await fixture(a, b, { start: daysAgo(9), state: 'pending' });
  await fails(respond(b, expired, true), 'challenge_not_found');
  assert.equal((await stateOf(expired))?.state, 'pending');

  // A pending row between members who are not friends (fixture).
  const x = await member('a10e_x');
  const y = await member('a10e_y');
  const p = plan(WEEKLY);
  const loose = await fixture(x, y, {
    start: new Date(p.startMs),
    state: 'pending',
  });
  await fails(respond(y, loose, true), 'challenge_not_found');
  await fails(respond(y, loose, false), 'challenge_not_found');

  // The challenger withdrew: hidden until they re-join.
  const g = await pair('a10e_g');
  const gid = await create(g.a, g.bAlias);
  await withdraw(g.a);
  await fails(respond(g.b, gid, true), 'challenge_not_found');
  await rejoin(g.a);
  await respond(g.b, gid, true);
  assert.equal((await stateOf(gid))?.state, 'accepted');

  // A block (either way) ends the invite.
  const h = await pair('a10e_h');
  const hid = await create(h.a, h.bAlias);
  await block(h.b, h.aAlias);
  await fails(respond(h.b, hid, true), 'challenge_not_found');
  await unblock(h.b, h.aAlias);
  await fails(respond(h.b, hid, true), 'challenge_not_found');
});

// --- A11: cancel ------------------------------------------------------------

test('A11: the inviter cancels a pending invite; the invitee, a third party or an unknown id get challenge_not_found', async () => {
  const { a, b, bAlias } = await pair('a11');
  const c = await member('a11_c');
  const id = await create(a, bAlias);
  await fails(cancel(b, id), 'challenge_not_found');
  await fails(cancel(c, id), 'challenge_not_found');
  await fails(cancel(a, randomUUID()), 'challenge_not_found');
  await cancel(a, id);
  const row = await stateOf(id);
  assert.equal(row?.state, 'cancelled');
  assert.ok(row?.responded_at);
  await cancel(a, id);
  assert.equal((await stateOf(id))?.state, 'cancelled', 'repeat cancel');
  await fails(cancel(c, id), 'challenge_not_found');
  assert.equal(await listed(a, id), null);
  assert.equal(await listed(b, id), null);
  await fails(respond(b, id, true), 'challenge_not_found');
});

test('A11: either side leaves an accepted, running challenge and it is gone for both; a finished one cannot be cancelled', async () => {
  for (const leaver of ['inviter', 'invitee'] as const) {
    const { a, b, bAlias } = await pair(
      leaver === 'inviter' ? 'a11_lr' : 'a11_le',
    );
    const id = await create(a, bAlias);
    await respond(b, id, true);
    await cancel(leaver === 'inviter' ? a : b, id);
    assert.equal((await stateOf(id))?.state, 'cancelled');
    assert.equal(await listed(a, id), null);
    assert.equal(await listed(b, id), null);
    await cancel(leaver === 'inviter' ? b : a, id); // already cancelled
  }
  const { a, b } = await pair('a11_done');
  const finished = await fixture(a, b, { start: daysAgo(10) });
  assert.equal((await listed(a, finished))?.state, 'finished');
  await fails(cancel(a, finished), 'challenge_not_found');
  await fails(cancel(b, finished), 'challenge_not_found');
  assert.equal((await stateOf(finished))?.state, 'accepted');
});

// --- A12: progress ----------------------------------------------------------

test('A12: progress counts live verified awards in [starts_at, ends_at), distinct by kind and source; a reversal lowers it', async () => {
  const { a, b, bAlias } = await pair('a12');
  const id = await create(a, bAlias, MONTHLY);
  await respond(b, id, true);
  const p = plan(MONTHLY);
  await award(a, 'assignment_pass', new Date(p.startMs), 's1');
  await award(a, 'project_accepted', inside(p), 's1'); // other kind, same source
  await award(a, 'placement_pass', inside(p), 's2');
  await award(a, 'assignment_pass', inside(p), 's3', 1);
  const later = await award(a, 'assignment_pass', inside(p), 's3', 2); // same event
  // None of these count.
  await award(a, 'challenge_verified', inside(p), 'cv-1');
  await award(a, 'assignment_pass', new Date(p.startMs - 1), 's4');
  await award(a, 'assignment_pass', new Date(p.endMs), 's5');
  await reverse(await award(a, 'assignment_pass', inside(p), 's6'));
  await award(b, 'project_accepted', inside(p), 'b1');

  const mine = await listed(a, id);
  assert.equal(mine?.my_progress, 4);
  assert.equal(mine?.friend_progress, 1);
  const theirs = await listed(b, id);
  assert.equal(theirs?.my_progress, 1);
  assert.equal(theirs?.friend_progress, 4);
  // Reversing one award version of s3 leaves the other: still counted.
  await reverse(later);
  assert.equal((await listed(a, id))?.my_progress, 4);
  await reverse(
    String(
      (
        await q(
          `select id from public.xp_ledger where user_id = $1 and source_id = 's2'
            and entry_kind = 'award'`,
          [a],
        )
      ).rows[0].id,
    ),
  );
  assert.equal((await listed(a, id))?.my_progress, 3);
  assert.equal((await listed(b, id))?.friend_progress, 3);
});

test('A12: progress is capped at the target; uncapped it equals ChallengeStore.statusFor over the same period', async () => {
  const { a, b, bAlias } = await pair('a12c');
  const id = await create(a, bAlias);
  await respond(b, id, true);
  const week = plan(WEEKLY);
  const month = plan(MONTHLY);
  for (const n of [1, 2, 3])
    await award(a, 'assignment_pass', inside(week), `c${n}`);
  await award(a, 'placement_pass', new Date(month.startMs), 'm1');
  await reverse(await award(a, 'project_accepted', inside(week), 'r1'));
  assert.equal((await listed(a, id))?.my_progress, week.target);
  assert.equal((await listed(b, id))?.friend_progress, week.target);
  // The helper itself, uncapped (as the fixture owner: nobody may execute it).
  const progress = async (p: Plan, cap: number) =>
    Number(
      (
        await q(
          `select community_private.challenge_progress($1, $2::timestamptz,
             $3::timestamptz, $4) n`,
          [a, p.startsAt, p.endsAt, cap],
        )
      ).rows[0].n,
    );
  assert.equal(await progress(week, 2), 2);
  assert.equal(await progress(week, 1), 1);
  await database.client.exec('set session authorization elzero_api');
  let status: Awaited<
    ReturnType<ReturnType<typeof createChallengeStore>['statusFor']>
  >;
  try {
    status = await createChallengeStore(database.db).statusFor(
      a,
      'UTC',
      new Date(),
    );
  } finally {
    await database.client.exec('set session authorization postgres');
  }
  for (const p of [week, month]) {
    const own = status.find((s) => s.key === p.key);
    assert.ok(own, p.key);
    assert.equal(own.periodStart, p.periodStart);
    assert.equal(await progress(p, 1000), own.progress, p.key);
  }
  // The month's first pass falls in this week only when the month began
  // this week.
  assert.equal(
    await progress(week, 1000),
    3 + (month.startMs >= week.startMs ? 1 : 0),
  );
});

// --- A13: listing -----------------------------------------------------------

const columns = [
  'alias',
  'challenge_id',
  'challenge_key',
  'challenge_version',
  'ends_at',
  'friend_progress',
  'kind',
  'my_progress',
  'period_end',
  'role',
  'state',
  'target',
];

test('A13: a pending invite shows no friend progress to either side; after acceptance both see each other, capped', async () => {
  const { a, b, aAlias, bAlias } = await pair('a13');
  const p = plan(WEEKLY);
  for (const n of [1, 2, 3])
    await award(a, 'assignment_pass', inside(p), `p${n}`);
  const id = await create(a, bAlias);
  const sent = await listed(a, id);
  const received = await listed(b, id);
  assert.ok(sent && received);
  assert.deepEqual(Object.keys(sent).sort(), columns);
  assert.deepEqual(sent, {
    challenge_id: id,
    role: 'sent',
    alias: bAlias,
    challenge_key: WEEKLY,
    kind: 'weekly',
    challenge_version: p.version,
    target: p.target,
    period_end: p.periodEnd,
    ends_at: sent.ends_at,
    state: 'pending',
    my_progress: 2,
    friend_progress: null,
  });
  assert.equal(new Date(String(sent.ends_at)).getTime(), p.endMs);
  assert.deepEqual(received, {
    ...sent,
    role: 'received',
    alias: aAlias,
    my_progress: 0,
    friend_progress: null,
  });
  const text = JSON.stringify([...(await list(a)), ...(await list(b))]);
  assert.equal(text.includes(a), false, 'no user id');
  assert.equal(text.includes(b), false, 'no user id');

  await award(b, 'placement_pass', inside(p), 'q1');
  await respond(b, id, true);
  assert.equal((await listed(a, id))?.state, 'active');
  assert.equal((await listed(a, id))?.my_progress, 2);
  assert.equal((await listed(a, id))?.friend_progress, 1);
  assert.equal((await listed(b, id))?.my_progress, 1);
  assert.equal((await listed(b, id))?.friend_progress, 2);
});

test('A13: finished challenges are listed for 14 days after ends_at; declined, cancelled and expired invites are not; order is active, pending, finished', async () => {
  const { a, b, bAlias } = await pair('a13f');
  const active = await create(a, bAlias);
  await respond(b, active, true);
  const pending = await create(a, bAlias, MONTHLY);
  const recent = await fixture(a, b, {
    start: new Date(daysAgo(13).getTime() - 7 * DAY),
  });
  const old = await fixture(a, b, {
    start: new Date(daysAgo(15).getTime() - 7 * DAY),
  });
  const expired = await fixture(a, b, { start: daysAgo(10), state: 'pending' });
  const declined = await fixture(b, a, {
    start: daysAgo(10),
    state: 'declined',
  });
  const cancelled = await fixture(b, a, {
    start: daysAgo(20),
    state: 'cancelled',
  });
  for (const who of [a, b]) {
    const rows = await list(who);
    const ids = rows.map((r) => r.challenge_id);
    assert.deepEqual(ids, [active, pending, recent], who === a ? 'a' : 'b');
    assert.deepEqual(
      rows.map((r) => r.state),
      ['active', 'pending', 'finished'],
    );
    for (const hidden of [old, expired, declined, cancelled])
      assert.equal(ids.includes(hidden), false);
  }
  // A finished challenge still shows both sides' progress.
  assert.equal(typeof (await listed(b, recent))?.friend_progress, 'number');
});

test('A13: at most 50 rows', async () => {
  const actor = await member('a13_many');
  const week = plan(WEEKLY);
  const month = plan(MONTHLY);
  for (let n = 0; n < 14; n++) {
    const f = await member(`a13_m${n}`);
    await makeFriends(actor, f, `a13_m${n}`);
    await fixture(actor, f, { start: new Date(week.startMs) });
    await fixture(f, actor, { key: MONTHLY, start: new Date(month.startMs) });
    await fixture(actor, f, { start: new Date(week.startMs - 7 * DAY) });
    await fixture(f, actor, { start: new Date(week.startMs - 14 * DAY) });
  }
  const rows = await list(actor);
  assert.equal(rows.length, 50);
  assert.equal(new Set(rows.map((r) => r.challenge_id)).size, 50);
  // Active first: all 28 active rows come before any finished one.
  assert.deepEqual(
    rows.slice(0, 28).map((r) => r.state),
    Array(28).fill('active'),
  );
});

// --- A14: block, unfriend, withdraw, delete --------------------------------

test('A14: block_member cancels every pending and accepted challenge of the pair only', async () => {
  const { a, b, aAlias, bAlias } = await pair('a14b');
  const c = await member('a14b_c');
  await makeFriends(a, c, 'a14b_c');
  const pending = await create(a, bAlias);
  const accepted = await create(b, aAlias, MONTHLY);
  await respond(a, accepted, true);
  const other = await create(a, 'a14b_c');
  await block(b, aAlias);
  for (const id of [pending, accepted]) {
    const row = await stateOf(id);
    assert.equal(row?.state, 'cancelled', id);
    assert.ok(row?.responded_at);
  }
  assert.deepEqual(
    (await list(a)).map((r) => r.challenge_id),
    [other],
  );
  assert.deepEqual(await list(b), []);
  assert.equal((await stateOf(other))?.state, 'pending');
  // Unblocking and re-friending brings nothing back.
  await unblock(b, aAlias);
  await makeFriends(a, b, bAlias);
  assert.deepEqual(
    (await list(b)).map((r) => r.challenge_id),
    [],
  );
});

test('A14: remove_friend (either side) cancels every pending and accepted challenge of the pair', async () => {
  for (const side of ['a', 'b'] as const) {
    const { a, b, aAlias, bAlias } = await pair(`a14r${side}`);
    const pending = await create(a, bAlias);
    const accepted = await create(a, bAlias, MONTHLY);
    await respond(b, accepted, true);
    if (side === 'a') await unfriend(a, bAlias);
    else await unfriend(b, aAlias);
    for (const id of [pending, accepted])
      assert.equal((await stateOf(id))?.state, 'cancelled', `${side} ${id}`);
    assert.deepEqual(await list(a), []);
    assert.deepEqual(await list(b), []);
    await makeFriends(b, a, aAlias);
    assert.deepEqual(await list(a), [], 'nothing returns on re-friend');
    // And a new challenge can start.
    assert.ok(await create(a, bAlias));
  }
});

test("A14: a withdrawn member's challenges disappear for the friend and return on re-join; deleting a learner deletes their rows", async () => {
  const { a, b, bAlias } = await pair('a14w');
  const id = await create(a, bAlias);
  await respond(b, id, true);
  await withdraw(b);
  assert.equal(await listed(a, id), null);
  await rejoin(b);
  assert.equal((await listed(a, id))?.state, 'active');
  assert.equal((await stateOf(id))?.state, 'accepted');

  const d = await pair('a14d');
  const mine = await create(d.a, d.bAlias);
  const theirs = await create(d.a, d.bAlias, MONTHLY);
  await q('delete from auth.users where id = $1', [d.b]);
  assert.equal(await stateOf(mine), undefined);
  assert.equal(await stateOf(theirs), undefined);
  assert.equal(
    Number(
      (
        await q(
          `select count(*)::int n from public.friend_challenges
            where challenger_id = $1 or challenged_id = $1`,
          [d.a],
        )
      ).rows[0].n,
    ),
    0,
  );
});

// --- A15-A16: no XP; the evidence kinds --------------------------------------

test('A15: 0037 never writes XP (no xp_private, no write on xp_ledger)', () => {
  const sql = statementsOnly(migrationText());
  assert.doesNotMatch(sql, /xp_private/i);
  assert.doesNotMatch(sql, /\binsert\s+into\s+public\.xp_ledger\b/i);
  assert.doesNotMatch(sql, /\bupdate\s+public\.xp_ledger\b/i);
  assert.doesNotMatch(sql, /\bdelete\s+from\s+public\.xp_ledger\b/i);
  assert.doesNotMatch(sql, /challenge_verified/);
});

test('A15: create, accept, decline, cancel and list flows leave every XP row and balance unchanged', async () => {
  const { a, b, aAlias, bAlias } = await pair('a15');
  const p = plan(WEEKLY);
  await award(a, 'assignment_pass', inside(p), 'x1');
  await award(a, 'assignment_pass', inside(p), 'x2');
  await award(b, 'project_accepted', inside(p), 'x3');
  const snapshot = async () =>
    (
      await q(
        `select count(*)::int n, coalesce(sum(xp), 0)::int total,
           md5(coalesce(string_agg(id::text || ':' || xp, ',' order by id), '')) rows
         from public.xp_ledger`,
      )
    ).rows[0];
  const balances = async () =>
    (
      await q(
        `select user_id, sum(xp)::int xp from public.xp_ledger
          group by user_id order by user_id`,
      )
    ).rows;
  const before = await snapshot();
  const beforeBalances = await balances();
  const weekly = await create(a, bAlias);
  await respond(b, weekly, true); // completed: 2 of 2
  await list(a);
  await list(b);
  const monthly = await create(b, aAlias, MONTHLY);
  await respond(a, monthly, false);
  const again = await create(b, aAlias, MONTHLY);
  await cancel(b, again);
  await cancel(a, weekly);
  assert.deepEqual(await snapshot(), before);
  assert.deepEqual(await balances(), beforeBalances);
});

test('A16: the event kinds in challenge_progress equal challengeEventKinds', async () => {
  const sql = statementsOnly(migrationText());
  const start = sql.search(
    /function\s+community_private\.challenge_progress\s*\(/i,
  );
  assert.ok(start >= 0, 'challenge_progress is defined');
  const body = sql.slice(start, sql.indexOf('$$;', start));
  const lists = [...body.matchAll(/event_kind\s+in\s*\(([^)]*)\)/gi)];
  assert.equal(lists.length, 1, 'one event_kind list');
  const kinds = [...lists[0][1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
  assert.deepEqual([...kinds].sort(), [...challengeEventKinds].sort());
  // And in the function as stored.
  const { rows } = await q(
    `select p.prosrc src from pg_proc p where p.oid =
      to_regprocedure('community_private.challenge_progress(uuid, timestamptz, timestamptz, integer)')`,
  );
  for (const kind of challengeEventKinds)
    assert.ok(String(rows[0].src).includes(`'${kind}'`), kind);
  assert.equal(String(rows[0].src).includes("'challenge_verified'"), false);
});

// --- A17: store -------------------------------------------------------------

type ChallengeMethods = {
  challenges(userId: string): Promise<unknown[]>;
  createChallenge(
    userId: string,
    alias: string,
    key: string,
    timeZone: string | null,
    now: Date,
  ): Promise<string>;
  respondChallenge(userId: string, id: string, accept: boolean): Promise<void>;
  cancelChallenge(userId: string, id: string): Promise<void>;
};
const storeOf = (db: Database) =>
  createCommunityStore(db) as unknown as ChallengeMethods;
// A database stand-in that records every call and fails each with message.
function recording(message = 'boom') {
  const calls: string[] = [];
  const handler: ProxyHandler<object> = {
    get: (_target, name) => {
      if (name === 'then') return undefined;
      return new Proxy(() => undefined, {
        apply: () => {
          calls.push(String(name));
          throw new Error(message);
        },
        get: handler.get,
      });
    },
  };
  return { db: new Proxy({}, handler) as unknown as Database, calls };
}
const codeOf = async (run: () => Promise<unknown>) => {
  const error = await (async () => run())().then(
    () => null,
    (e: unknown) => e,
  );
  assert.ok(error instanceof CommunityError, String(error));
  return error.code as string;
};

test('A17: the store exposes the four challenge methods', () => {
  const store = createCommunityStore(database.db) as unknown as Record<
    string,
    unknown
  >;
  for (const name of [
    'challenges',
    'createChallenge',
    'respondChallenge',
    'cancelChallenge',
  ])
    assert.equal(typeof store[name], 'function', name);
});

test('A17: createChallenge takes the period from challengePeriod and the version and target from challengeVersionFor, in the given zone or UTC', async () => {
  const store = storeOf(database.db);
  const now = new Date();
  for (const [prefix, zone, effective] of [
    ['a17k', 'Pacific/Kiritimati', 'Pacific/Kiritimati'],
    ['a17h', 'Pacific/Honolulu', 'Pacific/Honolulu'],
    ['a17n', null, 'UTC'],
    ['a17i', 'Not/AZone', 'UTC'],
  ] as const) {
    const { bAlias, a } = await pair(prefix);
    for (const key of [WEEKLY, MONTHLY]) {
      const id = await store.createChallenge(a, bAlias, key, zone, now);
      assert.equal(typeof id, 'string');
      const expected = plan(key, effective, now);
      const row = (
        await q(
          `select challenge_key, kind, challenge_version, target,
             period_start::text period_start, starts_at, ends_at, state
           from public.friend_challenges where id = $1`,
          [id],
        )
      ).rows[0];
      assert.ok(row, `${prefix} ${key}`);
      assert.equal(row.challenge_key, key);
      assert.equal(row.kind, expected.kind);
      assert.equal(row.challenge_version, expected.version);
      assert.equal(row.target, expected.target);
      assert.equal(row.period_start, expected.periodStart, `${prefix} ${key}`);
      assert.equal(
        new Date(row.starts_at as string).getTime(),
        expected.startMs,
        `${prefix} ${key} starts_at`,
      );
      assert.equal(
        new Date(row.ends_at as string).getTime(),
        expected.endMs,
        `${prefix} ${key} ends_at`,
      );
      assert.equal(row.state, 'pending');
    }
  }
});

test('A17: an unknown key or no version in effect throws CommunityError(invalid) without SQL; ids are checked before SQL', async () => {
  const { db, calls } = recording();
  const store = storeOf(db);
  const a = randomUUID();
  assert.equal(
    await codeOf(() =>
      store.createChallenge(a, 'some_friend', 'nope', 'UTC', new Date()),
    ),
    'invalid',
  );
  assert.equal(
    await codeOf(() =>
      store.createChallenge(
        a,
        'some_friend',
        WEEKLY,
        'UTC',
        new Date('2025-06-01T00:00:00Z'),
      ),
    ),
    'invalid',
  );
  for (const id of ['not-a-uuid', '', `${randomUUID()}x`]) {
    assert.equal(
      await codeOf(() => store.respondChallenge(a, id, true)),
      'challenge_not_found',
    );
    assert.equal(
      await codeOf(() => store.cancelChallenge(a, id)),
      'challenge_not_found',
    );
  }
  for (const call of [
    () => store.challenges('nope'),
    () =>
      store.createChallenge('nope', 'some_friend', WEEKLY, 'UTC', new Date()),
    () => store.respondChallenge('nope', randomUUID(), true),
    () => store.cancelChallenge('nope', randomUUID()),
  ])
    await assert.rejects(
      async () => call(),
      (e: unknown) => e instanceof Error && !(e instanceof CommunityError),
    );
  assert.deepEqual(calls, [], 'no SQL');
});

test('A17: the five new failures map to their CommunityError codes; anything else is a generic error', async () => {
  const store = storeOf(database.db);
  const { a, b, aAlias, bAlias } = await pair('a17f');
  await member('a17f_x');
  const now = new Date();
  assert.equal(
    await codeOf(() => store.createChallenge(a, 'a17f_x', WEEKLY, 'UTC', now)),
    'not_friends',
  );
  const id = await store.createChallenge(a, bAlias, WEEKLY, 'UTC', now);
  assert.equal(await store.createChallenge(a, bAlias, WEEKLY, 'UTC', now), id);
  assert.equal(
    await codeOf(() => store.createChallenge(b, aAlias, WEEKLY, 'UTC', now)),
    'incoming_challenge_exists',
  );
  assert.equal(
    await codeOf(() => store.respondChallenge(a, id, true)),
    'challenge_not_found',
  );
  assert.equal(
    await codeOf(() => store.cancelChallenge(b, id)),
    'challenge_not_found',
  );
  await store.respondChallenge(b, id, true);
  assert.equal(
    await codeOf(() => store.createChallenge(b, aAlias, WEEKLY, 'UTC', now)),
    'challenge_exists',
  );
  const rows = await store.challenges(a);
  assert.equal(rows.length, 1);
  const text = JSON.stringify(rows);
  assert.ok(text.includes(id), 'the challenge id');
  assert.equal(text.includes(a) || text.includes(b), false, 'no user id');
  await store.cancelChallenge(b, id);
  assert.deepEqual(await store.challenges(a), []);

  // Every new failure message maps to its code.
  for (const code of [
    'not_friends',
    'challenge_exists',
    'incoming_challenge_exists',
    'challenge_limit',
    'challenge_not_found',
  ]) {
    const fake = storeOf(recording(`community_${code}`).db);
    const user = randomUUID();
    assert.equal(
      await codeOf(() =>
        fake.createChallenge(user, 'some_friend', WEEKLY, 'UTC', now),
      ),
      code,
    );
    assert.equal(
      await codeOf(() => fake.respondChallenge(user, randomUUID(), true)),
      code,
    );
    assert.equal(
      await codeOf(() => fake.cancelChallenge(user, randomUUID())),
      code,
    );
    assert.equal(await codeOf(() => fake.challenges(user)), code);
  }
  // Anything else is a generic error without the database's text.
  const user = randomUUID();
  const leaky = storeOf(recording(`database said ${user}`).db);
  for (const call of [
    () => leaky.createChallenge(user, 'some_friend', WEEKLY, 'UTC', now),
    () => leaky.respondChallenge(user, randomUUID(), false),
    () => leaky.cancelChallenge(user, randomUUID()),
    () => leaky.challenges(user),
  ])
    await assert.rejects(
      async () => call(),
      (e: unknown) =>
        e instanceof Error &&
        !(e instanceof CommunityError) &&
        !e.message.includes(user),
    );
});
