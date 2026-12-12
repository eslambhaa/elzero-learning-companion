import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { CommunityError, createCommunityStore } from './community.js';
import { createTestDatabase } from './testing.js';

// #34 (34a) AC4-AC15: friends, blocks and reports through community_private
// (migration 0023), called as elzero_api like the API does, plus the store.
type Db = Awaited<ReturnType<typeof createTestDatabase>>;
let database: Db;
const lessons: { id: string; stage: string }[] = [];
let version = '';

const query = (d: Db, text: string, params: unknown[] = []) =>
  d.client.query<Record<string, unknown>>(text, params);
const q = (text: string, params: unknown[] = []) =>
  query(database, text, params);
async function api(text: string, params: unknown[] = [], d = database) {
  await d.client.exec('set session authorization elzero_api');
  try {
    return await query(d, text, params);
  } finally {
    await d.client.exec('set session authorization postgres');
  }
}
const fails = (promise: Promise<unknown>, code: string) =>
  assert.rejects(promise, { message: `community_${code}` });

// A learner with an active consent and an alias, inserted directly.
let seq = 0;
async function member(alias: string, d = database, consentedAt?: string) {
  const id = randomUUID();
  await query(d, 'insert into auth.users (id) values ($1)', [id]);
  await query(
    d,
    `insert into public.community_consent (user_id, consented_at)
      values ($1, coalesce($2::timestamptz, now() - make_interval(secs => $3)))`,
    [id, consentedAt ?? null, 100000 - seq++],
  );
  await query(
    d,
    'insert into public.public_aliases (user_id, alias) values ($1, $2)',
    [id, alias],
  );
  return id;
}
const withdraw = (u: string) =>
  api('select community_private.withdraw($1)', [u]);
const rejoin = (u: string) =>
  q('insert into public.community_consent (user_id) values ($1)', [u]);

const find = async (actor: string, alias: string) =>
  (
    await api('select * from community_private.find_member($1, $2)', [
      actor,
      alias,
    ])
  ).rows;
const request = async (actor: string, alias: string) =>
  (
    await api('select community_private.request_friend($1, $2) id', [
      actor,
      alias,
    ])
  ).rows[0].id as string;
const respond = (actor: string, id: string, accept: boolean) =>
  api('select community_private.respond_friend($1, $2::uuid, $3)', [
    actor,
    id,
    accept,
  ]);
const cancel = (actor: string, id: string) =>
  api('select community_private.cancel_friend_request($1, $2::uuid)', [
    actor,
    id,
  ]);
const unfriend = (actor: string, alias: string) =>
  api('select community_private.remove_friend($1, $2)', [actor, alias]);
const block = (actor: string, alias: string) =>
  api('select community_private.block_member($1, $2)', [actor, alias]);
const unblock = (actor: string, alias: string) =>
  api('select community_private.unblock_member($1, $2)', [actor, alias]);
const report = (
  actor: string,
  alias: string,
  reason = 'spam',
  details: string | null = null,
) =>
  api('select community_private.report_member($1, $2, $3, $4)', [
    actor,
    alias,
    reason,
    details,
  ]);
const relations = async (actor: string) =>
  (await api('select * from community_private.relations($1)', [actor])).rows;
const board = async (actor: string, d = database, size = 100, offset = 0) =>
  (
    await api(
      'select * from community_private.leaderboard_for($1, $2, $3)',
      [actor, size, offset],
      d,
    )
  ).rows;
// Every page of the shared database board, which holds over 100 members.
const onBoard = async (actor: string, alias: string) => {
  for (let offset = 0; ; offset += 100) {
    const rows = await board(actor, database, 100, offset);
    if (rows.some((r) => r.alias === alias)) return true;
    if (rows.length < 100) return false;
  }
};
const pending = async (a: string, b: string) =>
  (
    await q(
      `select id, requester_id, state from public.friend_requests
        where state = 'pending' and ((requester_id = $1 and addressee_id = $2)
          or (requester_id = $2 and addressee_id = $1))`,
      [a, b],
    )
  ).rows;
const friendship = async (a: string, b: string) =>
  (
    await q(
      'select 1 from public.friendships where user_low = least($1::uuid, $2::uuid) and user_high = greatest($1::uuid, $2::uuid)',
      [a, b],
    )
  ).rows.length;
const kinds = (rows: Record<string, unknown>[], alias: string) =>
  rows
    .filter((r) => r.alias === alias)
    .map((r) => r.kind)
    .sort();
const makeFriends = async (a: string, b: string, bAlias: string) =>
  respond(b, await request(a, bAlias), true);

// One published version with 3 lessons, so a percent can have a decimal.
before(async () => {
  database = await createTestDatabase();
  const id = async (text: string, params: unknown[]) =>
    (await q(text, params)).rows[0].id as string;
  const track = await id(
    "insert into public.tracks (key) values ('front-end') returning id",
    [],
  );
  version = await id(
    'insert into public.content_versions (track_id, label) values ($1, $2) returning id',
    [track, 'v1'],
  );
  const stage = await id(
    `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
      values ($1, 'html', 1, 'HTML') returning id`,
    [version],
  );
  for (let n = 1; n <= 3; n++)
    lessons.push({
      stage,
      id: await id(
        `insert into public.content_items
          (stage_version_id, content_version_id, item_key, kind, position, title_en)
          values ($1, $2, $3, 'lesson', $4, $3) returning id`,
        [stage, version, `l${n}`, n],
      ),
    });
  await q(
    "update public.content_versions set status = 'published' where id = $1",
    [version],
  );
});
after(() => database.close());

const complete = (user: string, count: number) =>
  Promise.all(
    lessons.slice(0, count).map((lesson) =>
      q(
        `insert into public.lesson_progress (user_id, content_version_id, content_item_id,
          stage_version_id, evidence_source, verification_status)
          values ($1, $2, $3, $4, 'self_report', 'unverified')`,
        [user, version, lesson.id, lesson.stage],
      ),
    ),
  );

// --- AC4: actor must be an active member -------------------------------

test('AC4: a non-member or withdrawn actor gets community_not_joined from every function but leaderboard_for', async () => {
  const target = await member('ac4_target');
  const outsider = randomUUID();
  await q('insert into auth.users (id) values ($1)', [outsider]);
  const gone = await member('ac4_gone');
  await withdraw(gone);
  const aliasOnly = randomUUID(); // alias row but no consent
  await q('insert into auth.users (id) values ($1)', [aliasOnly]);
  await q(
    'insert into public.public_aliases (user_id, alias) values ($1, $2)',
    [aliasOnly, 'ac4_alias_only'],
  );
  for (const actor of [outsider, gone, aliasOnly]) {
    await fails(find(actor, 'ac4_target'), 'not_joined');
    await fails(request(actor, 'ac4_target'), 'not_joined');
    await fails(respond(actor, randomUUID(), true), 'not_joined');
    await fails(cancel(actor, randomUUID()), 'not_joined');
    await fails(unfriend(actor, 'ac4_target'), 'not_joined');
    await fails(block(actor, 'ac4_target'), 'not_joined');
    await fails(unblock(actor, 'ac4_target'), 'not_joined');
    await fails(report(actor, 'ac4_target'), 'not_joined');
    await fails(relations(actor), 'not_joined');
    // The leaderboard stays open to non-members, as under B033.
    assert.ok((await board(actor)).some((r) => r.alias === 'ac4_target'));
  }
  assert.ok(target);
});

test('AC4: null or badly formed input is community_invalid', async () => {
  const a = await member('ac4_valid');
  await fails(find(a, 'ab'), 'invalid');
  await fails(find(a, '1abc'), 'invalid');
  await fails(find(a, 'has space'), 'invalid');
  await fails(
    api('select * from community_private.find_member($1, null)', [a]),
    'invalid',
  );
  await fails(
    api('select * from community_private.find_member(null, $1)', ['ac4_valid']),
    'invalid',
  );
  await fails(request(a, 'x'.repeat(21)), 'invalid');
  await fails(
    api('select community_private.respond_friend($1, null, true)', [a]),
    'invalid',
  );
  await fails(board(a, database, 0, 0), 'invalid');
  await fails(board(a, database, 101, 0), 'invalid');
  await fails(board(a, database, 10, -1), 'invalid');
});

// --- AC5: search ---------------------------------------------------------

test('AC5: exact alias, case-insensitive; alias + 1-decimal percent + relation only', async () => {
  const a = await member('ac5_seeker');
  const b = await member('ac5_owl_found');
  await complete(b, 2); // 2 of 3 = 66.666..
  const rows = await find(a, 'AC5_OWL_FOUND');
  assert.equal(rows.length, 1);
  assert.deepEqual(Object.keys(rows[0]).sort(), [
    'alias',
    'full_track_pct',
    'relation',
    'request_id',
  ]);
  assert.deepEqual(rows[0], {
    alias: 'ac5_owl_found',
    full_track_pct: 66.7,
    relation: 'none',
    request_id: null,
  });
  // A member without progress shows 0, not null.
  assert.equal((await find(b, 'ac5_seeker'))[0].full_track_pct, 0);
});

test('AC5: prefix, partial, unknown and withdrawn aliases return no row; own alias is community_self', async () => {
  const a = await member('ac5_actor');
  const b = await member('ac5_partial_owl');
  const w = await member('ac5_withdrawn');
  await withdraw(w);
  assert.deepEqual(await find(a, 'ac5_partial'), []);
  assert.deepEqual(await find(a, 'partial_owl'), []);
  assert.deepEqual(await find(a, 'ac5_nobody_here'), []);
  assert.deepEqual(await find(a, 'ac5_withdrawn'), []);
  await fails(find(a, 'AC5_Actor'), 'self');
  assert.ok(b);
});

// --- AC6: requests -------------------------------------------------------

test('AC6: A->B is one pending request, outgoing for A and incoming for B; repeat returns the same id', async () => {
  const a = await member('ac6_a');
  const b = await member('ac6_b');
  const id = await request(a, 'AC6_B');
  assert.match(id, /^[0-9a-f-]{36}$/);
  assert.equal(await request(a, 'ac6_b'), id);
  assert.equal((await pending(a, b)).length, 1);
  assert.deepEqual(await find(a, 'ac6_b'), [
    {
      alias: 'ac6_b',
      full_track_pct: 0,
      relation: 'outgoing',
      request_id: id,
    },
  ]);
  assert.equal((await find(b, 'ac6_a'))[0].relation, 'incoming');
  assert.equal((await find(b, 'ac6_a'))[0].request_id, id);
  const ra = await relations(a);
  const rb = await relations(b);
  assert.deepEqual(kinds(ra, 'ac6_b'), ['outgoing']);
  assert.deepEqual(kinds(rb, 'ac6_a'), ['incoming']);
  assert.equal(ra.find((r) => r.alias === 'ac6_b')?.request_id, id);
  assert.equal(rb.find((r) => r.alias === 'ac6_a')?.request_id, id);
  for (const r of [...ra, ...rb])
    assert.deepEqual(Object.keys(r).sort(), [
      'alias',
      'at',
      'full_track_pct',
      'kind',
      'request_id',
    ]);
  await fails(request(b, 'ac6_a'), 'incoming_request_exists');
  assert.equal((await pending(a, b)).length, 1);
});

// One PGlite connection runs these one after the other, so this checks the
// outcome of opposite requests, not the pair lock under real concurrency
// (that is part of the live check).
test('AC6: two opposite requests sent together leave exactly one pending row', async () => {
  const c = await member('ac6_c');
  const d = await member('ac6_d');
  const results = await Promise.allSettled([
    request(c, 'ac6_d'),
    request(d, 'ac6_c'),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  const failed = results.find((r) => r.status === 'rejected');
  assert.equal(
    (failed as PromiseRejectedResult).reason.message,
    'community_incoming_request_exists',
  );
  assert.equal((await pending(c, d)).length, 1);
});

test('AC6: the 51st pending outgoing request is community_request_limit; requests to withdrawn members do not count', async () => {
  const actor = await member('ac6_many');
  const targets: string[] = [];
  for (let n = 0; n < 52; n++) targets.push(await member(`ac6_t${n}`));
  for (let n = 0; n < 50; n++) await request(actor, `ac6_t${n}`);
  await fails(request(actor, 'ac6_t50'), 'request_limit');
  // An existing pending request is still returned, not refused.
  assert.ok(await request(actor, 'ac6_t0'));
  assert.equal(
    (
      await q(
        `select count(*)::int n from public.friend_requests where requester_id = $1 and state = 'pending'`,
        [actor],
      )
    ).rows[0].n,
    50,
  ); // A pending request to a member who withdrew is hidden from relations, so
  // it does not count toward the limit either.
  await withdraw(targets[1]);
  assert.ok(await request(actor, 'ac6_t50'));
  // When that member re-joins, the old request is visible again but still
  // not counted: 50 counted, so a new one is refused, and after one cancel
  // (49 counted) it goes through.
  await rejoin(targets[1]);
  await fails(request(actor, 'ac6_t51'), 'request_limit');
  await cancel(actor, await request(actor, 'ac6_t2'));
  assert.ok(await request(actor, 'ac6_t51'));
});

test('AC6: requests to self, unknown or withdrawn members are refused', async () => {
  const a = await member('ac6_self');
  const w = await member('ac6_gone');
  await withdraw(w);
  await fails(request(a, 'ac6_self'), 'self');
  await fails(request(a, 'ac6_unknown_x'), 'member_not_found');
  await fails(request(a, 'ac6_gone'), 'member_not_found');
});

// --- AC7: respond and cancel ---------------------------------------------

test('AC7: accept creates one friendship for both sides; repeated accept is a no-op', async () => {
  const a = await member('ac7_a');
  const b = await member('ac7_b');
  const id = await request(a, 'ac7_b');
  await respond(b, id, true);
  await respond(b, id, true);
  assert.equal(await friendship(a, b), 1);
  const { rows } = await q(
    'select state, responded_at from public.friend_requests where id = $1',
    [id],
  );
  assert.equal(rows[0].state, 'accepted');
  assert.ok(rows[0].responded_at);
  assert.deepEqual(kinds(await relations(a), 'ac7_b'), ['friend']);
  assert.deepEqual(kinds(await relations(b), 'ac7_a'), ['friend']);
  assert.equal((await find(a, 'ac7_b'))[0].relation, 'friend');
  assert.equal((await find(a, 'ac7_b'))[0].request_id, null);
  await fails(request(a, 'ac7_b'), 'already_friends');
  await fails(request(b, 'ac7_a'), 'already_friends');
  await fails(respond(b, id, false), 'request_not_found');
  await fails(cancel(a, id), 'request_not_found');
});

test('AC7: decline leaves no friendship and A may request again', async () => {
  const a = await member('ac7_c');
  const b = await member('ac7_d');
  const id = await request(a, 'ac7_d');
  await respond(b, id, false);
  await respond(b, id, false);
  assert.equal(await friendship(a, b), 0);
  assert.equal(
    (await q('select state from public.friend_requests where id = $1', [id]))
      .rows[0].state,
    'declined',
  );
  await fails(respond(b, id, true), 'request_not_found');
  assert.deepEqual(kinds(await relations(b), 'ac7_c'), []);
  const again = await request(a, 'ac7_d');
  assert.notEqual(again, id);
  assert.equal((await pending(a, b)).length, 1);
});

test('AC7: only the addressee responds, only the requester cancels; others get request_not_found', async () => {
  const a = await member('ac7_e');
  const b = await member('ac7_f');
  const c = await member('ac7_g');
  const id = await request(a, 'ac7_f');
  await fails(respond(a, id, true), 'request_not_found');
  await fails(respond(c, id, true), 'request_not_found');
  await fails(respond(b, randomUUID(), true), 'request_not_found');
  await fails(cancel(b, id), 'request_not_found');
  await fails(cancel(c, id), 'request_not_found');
  await fails(cancel(a, randomUUID()), 'request_not_found');
  assert.equal((await pending(a, b)).length, 1);
  await cancel(a, id);
  await cancel(a, id); // already cancelled: no-op
  assert.equal(
    (await q('select state from public.friend_requests where id = $1', [id]))
      .rows[0].state,
    'cancelled',
  );
  await fails(respond(b, id, true), 'request_not_found');
  assert.equal(await friendship(a, b), 0);
  assert.ok(await request(a, 'ac7_f')); // cancelled history does not block
});

test('AC7: a request whose requester is no longer visible cannot be accepted', async () => {
  const a = await member('ac7_h');
  const b = await member('ac7_i');
  const id = await request(a, 'ac7_i');
  await withdraw(a);
  await fails(respond(b, id, true), 'request_not_found');
  assert.equal(await friendship(a, b), 0);
});

// --- AC8: remove friend --------------------------------------------------

test('AC8: either side removes the friendship; repeat and unknown alias still succeed', async () => {
  const a = await member('ac8_a');
  const b = await member('ac8_b');
  await makeFriends(a, b, 'ac8_b');
  assert.equal(await friendship(a, b), 1);
  await unfriend(b, 'AC8_A');
  assert.equal(await friendship(a, b), 0);
  assert.deepEqual(kinds(await relations(a), 'ac8_b'), []);
  assert.deepEqual(kinds(await relations(b), 'ac8_a'), []);
  await unfriend(b, 'ac8_a');
  await unfriend(a, 'ac8_unknown_x');
  assert.equal((await find(a, 'ac8_b'))[0].relation, 'none');
});

// --- AC9: block ----------------------------------------------------------

test('AC9: block ends the friendship and hides each side from the other', async () => {
  const a = await member('ac9_a');
  const b = await member('ac9_b');
  await makeFriends(a, b, 'ac9_b');
  await block(a, 'ac9_b');
  assert.equal(await friendship(a, b), 0);
  assert.deepEqual(await find(a, 'ac9_b'), []);
  assert.deepEqual(await find(b, 'ac9_a'), []);
  await fails(request(a, 'ac9_b'), 'member_not_found');
  await fails(request(b, 'ac9_a'), 'member_not_found');
  await fails(block(b, 'ac9_a'), 'member_not_found');
  const ra = await relations(a);
  assert.deepEqual(kinds(ra, 'ac9_b'), ['blocked']);
  const blocked = ra.find((r) => r.kind === 'blocked');
  assert.equal(blocked?.full_track_pct, null);
  assert.equal(blocked?.request_id, null);
  assert.ok(blocked?.at);
  assert.deepEqual(kinds(await relations(b), 'ac9_a'), []);
  const { rows } = await q(
    'select 1 from public.member_blocks where blocker_id = $1 and blocked_id = $2',
    [a, b],
  );
  assert.equal(rows.length, 1);
});

test('AC9: block cancels pending requests in both directions', async () => {
  const c = await member('ac9_c');
  const d = await member('ac9_d');
  const e = await member('ac9_e');
  const toD = await request(c, 'ac9_d');
  const toE = await request(e, 'ac9_c');
  await block(d, 'ac9_c'); // addressee blocks requester
  await block(c, 'ac9_e'); // addressee blocks requester the other way round
  const { rows } = await q(
    'select id, state, responded_at from public.friend_requests where id = any($1::uuid[])',
    [[toD, toE]],
  );
  for (const row of rows) {
    assert.equal(row.state, 'cancelled');
    assert.ok(row.responded_at);
  }
  assert.equal(rows.length, 2);
  await fails(respond(d, toD, true), 'request_not_found');
  assert.deepEqual(kinds(await relations(c), 'ac9_d'), []);
  assert.deepEqual(kinds(await relations(e), 'ac9_c'), []);
});

test('AC9: block self, unknown or withdrawn is refused', async () => {
  const a = await member('ac9_self');
  const w = await member('ac9_gone');
  await withdraw(w);
  await fails(block(a, 'ac9_self'), 'self');
  await fails(block(a, 'ac9_nobody_x'), 'member_not_found');
  await fails(block(a, 'ac9_gone'), 'member_not_found');
});

test('AC9: leaderboard_for omits blocked members both ways with dense ranks; others are unaffected', async () => {
  const fresh = await createTestDatabase();
  try {
    const a = await member('lb_a', fresh, '2026-01-01T00:00:00Z');
    const b = await member('lb_b', fresh, '2026-01-02T00:00:00Z');
    const c = await member('lb_c', fresh, '2026-01-03T00:00:00Z');
    const view = async (actor: string) =>
      (await board(actor, fresh)).map((r) => [r.rank, r.alias]);
    assert.deepEqual(Object.keys((await board(c, fresh))[0]).sort(), [
      'alias',
      'full_track_pct',
      'rank',
    ]);
    await api(
      'select community_private.block_member($1, $2)',
      [a, 'lb_b'],
      fresh,
    );
    // Ranked after the filter, so the blocked side sees no gap.
    assert.deepEqual(await view(a), [
      [1, 'lb_a'],
      [2, 'lb_c'],
    ]);
    assert.deepEqual(await view(b), [
      [1, 'lb_b'],
      [2, 'lb_c'],
    ]);
    assert.deepEqual(await view(c), [
      [1, 'lb_a'],
      [2, 'lb_b'],
      [3, 'lb_c'],
    ]);
    // limit/offset apply after the filter
    assert.deepEqual(
      (await board(a, fresh, 1, 1)).map((r) => [r.rank, r.alias]),
      [[2, 'lb_c']],
    );
  } finally {
    await fresh.close();
  }
});

// --- AC11: unblock -------------------------------------------------------

test('AC11: unblock removes only the block; nothing returns; they can find and request again', async () => {
  const a = await member('ac11_a');
  const b = await member('ac11_b');
  await makeFriends(a, b, 'ac11_b');
  const c = await member('ac11_c');
  await request(c, 'ac11_a');
  await block(a, 'ac11_b');
  await block(a, 'ac11_c');
  await unblock(b, 'ac11_a'); // B has no block of A: A's block stays
  assert.deepEqual(await find(b, 'ac11_a'), []);
  await unblock(a, 'AC11_B');
  await unblock(a, 'ac11_c');
  assert.equal(await friendship(a, b), 0);
  assert.equal((await pending(a, c)).length, 0);
  assert.equal((await find(a, 'ac11_b'))[0].relation, 'none');
  assert.equal((await find(b, 'ac11_a'))[0].relation, 'none');
  assert.deepEqual(kinds(await relations(a), 'ac11_b'), []);
  assert.ok(await request(b, 'ac11_a'));
  await unblock(a, 'ac11_unknown_x');
  await unblock(a, 'ac11_b');
});

// --- AC12/13: reports ----------------------------------------------------

const reportsAbout = async (u: string) =>
  (
    await q(
      `select reporter_id, reported_user_id, reported_alias, reason, details, state,
        target_kind, target_ref, resolved_at, resolved_by
        from public.reports where reported_user_id = $1 order by created_at`,
      [u],
    )
  ).rows;

test('AC12: a report stores reporter, member, alias snapshot, reason, details and state open', async () => {
  const a = await member('ac12_a');
  const b = await member('ac12_b');
  await report(a, 'AC12_B', 'harassment', 'Rude messages');
  await report(a, 'ac12_b', 'spam', 'again'); // repeat open report: no-op
  await api('select community_private.set_alias($1, $2)', [b, 'ac12_b_new']);
  assert.deepEqual(await reportsAbout(b), [
    {
      reporter_id: a,
      reported_user_id: b,
      reported_alias: 'ac12_b',
      reason: 'harassment',
      details: 'Rude messages',
      state: 'open',
      target_kind: 'member',
      target_ref: null,
      resolved_at: null,
      resolved_by: null,
    },
  ]);
});

test('AC12: a member blocked by the reporter can be reported; self, unknown, withdrawn and blockers cannot', async () => {
  const a = await member('ac12_c');
  const b = await member('ac12_d');
  const c = await member('ac12_e');
  const w = await member('ac12_gone');
  await block(a, 'ac12_d');
  await report(a, 'ac12_d', 'other', null);
  assert.equal((await reportsAbout(b)).length, 1);
  await block(c, 'ac12_c'); // C blocked the actor
  await fails(report(a, 'ac12_e'), 'member_not_found');
  await fails(report(a, 'ac12_c'), 'self');
  await fails(report(a, 'ac12_nobody_x'), 'member_not_found');
  await withdraw(w);
  await fails(report(a, 'ac12_gone'), 'member_not_found');
  assert.equal((await reportsAbout(c)).length, 0);
  assert.equal((await reportsAbout(w)).length, 0);
});

test('AC12: a bad reason or bad details are refused and store nothing', async () => {
  const a = await member('ac12_f');
  const b = await member('ac12_g');
  await assert.rejects(report(a, 'ac12_g', 'bogus'));
  for (const details of [
    'x'.repeat(501),
    '',
    ' \n\t ',
    'bell\u0007here',
    'tab\there',
    'c1\u0085here',
    'bidi\u202ehere',
    'isolate\u2067here',
    'zero\u200bwidth',
    'bom\ufeffhere',
  ])
    await fails(report(a, 'ac12_g', 'spam', details), 'invalid');
  assert.equal((await reportsAbout(b)).length, 0);
  // The table refuses them too, not only the function.
  for (const details of ['  ', 'bell\u0007here', 'bidi\u202ehere'])
    await assert.rejects(
      q(
        `insert into public.reports (reporter_id, reported_user_id, reported_alias, reason, details)
          values ($1, $2, 'ac12_g', 'spam', $3)`,
        [a, b, details],
      ),
      { code: '23514' },
    );
  await report(a, 'ac12_g', 'spam', 'سطر أول\nline two');
  assert.equal((await reportsAbout(b)).length, 1);
  await q('delete from public.reports where reported_user_id = $1', [b]);
  await report(a, 'ac12_g', 'spam', 'x'.repeat(500));
  assert.equal((await reportsAbout(b)).length, 1);
});

test('AC12: the details check refuses every character the API refuses, astral ones included', async () => {
  const a = await member('ac12_h');
  const b = await member('ac12_i');
  // The API's rule: no Cc or Cf code point except line feed. U+0000 cannot
  // be stored in text at all.
  const refused: number[] = [];
  for (let c = 1; c <= 0x10ffff; c++) {
    if (c === 0x0a || (c >= 0xd800 && c <= 0xdfff)) continue;
    if (/[\p{Cc}\p{Cf}]/u.test(String.fromCodePoint(c))) refused.push(c);
  }
  assert.ok(refused.includes(0x08e2) && refused.includes(0xe007f));
  const insert = (details: string) =>
    q(
      `insert into public.reports (reporter_id, reported_user_id, reported_alias, reason, details)
        values ($1, $2, 'ac12_i', 'spam', $3)`,
      [a, b, details],
    );
  for (const c of refused)
    await assert.rejects(
      insert(`a${String.fromCodePoint(c)}b`),
      { code: '23514' },
      `U+${c.toString(16)}`,
    );
  // report_member too, for the ones the API's \p{Cf} added over round 2.
  for (const c of [
    0x0890, 0x0891, 0x08e2, 0x110bd, 0x110cd, 0x13430, 0x1343f, 0x1bca0,
    0x1d17a, 0xe0001, 0xe0020, 0xe007f,
  ])
    await fails(
      report(a, 'ac12_i', 'other', `a${String.fromCodePoint(c)}b`),
      'invalid',
    );
  assert.equal((await reportsAbout(b)).length, 0);
  // Neighbours that are not format characters still pass: a combining mark,
  // a Kaithi sign, a musical symbol, a variation selector and an emoji.
  // (One open report per pair, so each is removed before the next.)
  for (const c of [0x08e3, 0x110be, 0x1d17b, 0xe0100, 0x1f44d]) {
    await insert(`a${String.fromCodePoint(c)}b`);
    assert.equal((await reportsAbout(b)).length, 1, `U+${c.toString(16)}`);
    await q('delete from public.reports where reported_user_id = $1', [b]);
  }
});

test('AC13: reports cause no automatic action', async () => {
  const target = await member('ac13_target');
  const friend = await member('ac13_friend');
  const asked = await member('ac13_asked');
  await makeFriends(target, friend, 'ac13_friend');
  const id = await request(target, 'ac13_asked');
  const snapshot = async () => ({
    consent: (
      await q(
        'select id, withdrawn_at from public.community_consent where user_id = $1 order by id',
        [target],
      )
    ).rows,
    friends: await friendship(target, friend),
    request: (
      await q('select state from public.friend_requests where id = $1', [id])
    ).rows,
    blocks: (
      await q(
        'select 1 from public.member_blocks where blocker_id = $1 or blocked_id = $1',
        [target],
      )
    ).rows.length,
    board: (await board(asked)).find((r) => r.alias === 'ac13_target'),
  });
  const before = await snapshot();
  assert.ok(before.board);
  for (let n = 0; n < 4; n++) {
    const reporter = await member(`ac13_r${n}`);
    await report(reporter, 'ac13_target', 'harassment', `report ${n}`);
  }
  assert.equal((await reportsAbout(target)).length, 4);
  assert.deepEqual(await snapshot(), before);
  assert.equal((await find(asked, 'ac13_target')).length, 1);
});

// --- AC14: withdrawal ----------------------------------------------------

test('AC14: a withdrawn member disappears from search, relations and leaderboard; rows return on re-join; blocks persist', async () => {
  const a = await member('ac14_a');
  const b = await member('ac14_b');
  const c = await member('ac14_c');
  const d = await member('ac14_d');
  await makeFriends(a, b, 'ac14_b');
  const id = await request(c, 'ac14_b');
  await block(b, 'ac14_d');
  await withdraw(b);
  assert.deepEqual(await find(a, 'ac14_b'), []);
  assert.deepEqual(kinds(await relations(a), 'ac14_b'), []);
  assert.deepEqual(kinds(await relations(c), 'ac14_b'), []);
  assert.equal(await onBoard(a, 'ac14_b'), false);
  assert.equal(await friendship(a, b), 1);
  assert.equal((await pending(b, c)).length, 1);
  await rejoin(b);
  assert.deepEqual(kinds(await relations(a), 'ac14_b'), ['friend']);
  assert.deepEqual(kinds(await relations(c), 'ac14_b'), ['outgoing']);
  assert.equal(
    (await relations(c)).find((r) => r.alias === 'ac14_b')?.request_id,
    id,
  );
  assert.equal(await onBoard(a, 'ac14_b'), true);
  assert.deepEqual(await find(d, 'ac14_b'), []);
  assert.deepEqual(kinds(await relations(b), 'ac14_d'), ['blocked']);
});

// --- AC15: deletion cascade ----------------------------------------------

test('AC15: deleting a learner cascades their rows; reports they filed keep with reporter_id null', async () => {
  const x = await member('ac15_x');
  const y = await member('ac15_y');
  const z = await member('ac15_z');
  const v = await member('ac15_v');
  await makeFriends(x, y, 'ac15_y');
  await request(x, 'ac15_z');
  await block(x, 'ac15_v');
  await report(y, 'ac15_x', 'spam', null);
  await report(x, 'ac15_z', 'impersonation', null);
  await q('delete from auth.users where id = $1', [x]);
  const count = async (text: string) => (await q(text, [x])).rows.length;
  assert.equal(
    await count(
      'select 1 from public.friend_requests where requester_id = $1 or addressee_id = $1',
    ),
    0,
  );
  assert.equal(
    await count(
      'select 1 from public.friendships where user_low = $1 or user_high = $1',
    ),
    0,
  );
  assert.equal(
    await count(
      'select 1 from public.member_blocks where blocker_id = $1 or blocked_id = $1',
    ),
    0,
  );
  assert.equal(
    await count('select 1 from public.reports where reported_user_id = $1'),
    0,
  );
  const filed = await reportsAbout(z);
  assert.equal(filed.length, 1);
  assert.equal(filed[0].reporter_id, null);
  assert.equal(filed[0].reported_alias, 'ac15_z');
  assert.ok(v);
});

// --- relations ordering ----------------------------------------------------

test('relations: friend/incoming/outgoing/blocked rows, ordered by kind then newest first', async () => {
  const me = await member('rel_me');
  const f1 = await member('rel_f1');
  const f2 = await member('rel_f2');
  await member('rel_in');
  await member('rel_out');
  await member('rel_blk');
  await makeFriends(me, f1, 'rel_f1');
  await makeFriends(me, f2, 'rel_f2');
  const inId = await request(
    (
      await q(
        "select user_id from public.public_aliases where alias = 'rel_in'",
      )
    ).rows[0].user_id as string,
    'rel_me',
  );
  const outId = await request(me, 'rel_out');
  await block(me, 'rel_blk');
  const rows = await relations(me);
  assert.deepEqual(
    rows.map((r) => [r.kind, r.alias]),
    [
      ['blocked', 'rel_blk'],
      ['friend', 'rel_f2'],
      ['friend', 'rel_f1'],
      ['incoming', 'rel_in'],
      ['outgoing', 'rel_out'],
    ],
  );
  assert.equal(rows.find((r) => r.kind === 'incoming')?.request_id, inId);
  assert.equal(rows.find((r) => r.kind === 'outgoing')?.request_id, outId);
  assert.equal(rows.find((r) => r.kind === 'friend')?.request_id, null);
  assert.equal(rows.find((r) => r.kind === 'friend')?.full_track_pct, 0);
});

// --- Store (packages/database/src/community.ts) --------------------------

test('store: failures map to CommunityError codes', async () => {
  const store = createCommunityStore(database.db);
  const a = await member('st_a');
  const b = await member('st_b');
  const outsider = randomUUID();
  await q('insert into auth.users (id) values ($1)', [outsider]);
  const code = async (p: Promise<unknown>) => {
    const error = await p.then(
      () => null,
      (e: unknown) => e,
    );
    assert.ok(error instanceof CommunityError, String(error));
    return error.code;
  };
  assert.equal(await code(store.findMember(a, 'st_a')), 'self');
  assert.equal(
    await code(store.requestFriend(a, 'st_nobody')),
    'member_not_found',
  );
  assert.equal(await code(store.requestFriend(outsider, 'st_b')), 'not_joined');
  const id = await store.requestFriend(a, 'st_b');
  assert.equal(typeof id, 'string');
  assert.equal(
    await code(store.requestFriend(b, 'st_a')),
    'incoming_request_exists',
  );
  assert.equal(
    await code(store.respondFriend(a, id, true)),
    'request_not_found',
  );
  assert.equal(
    await code(store.respondFriend(b, 'not-a-uuid', true)),
    'request_not_found',
  );
  assert.equal(
    await code(store.cancelFriendRequest(b, 'not-a-uuid')),
    'request_not_found',
  );
  await store.respondFriend(b, id, true);
  assert.equal(await code(store.requestFriend(a, 'st_b')), 'already_friends');
  await store.removeFriend(a, 'st_b');
  await store.block(a, 'st_b');
  assert.equal(await code(store.block(b, 'st_a')), 'member_not_found');
  await store.report(a, 'st_b', 'spam', null);
  await store.unblock(a, 'st_b');
  assert.equal(await code(store.report(a, 'st_a', 'spam', null)), 'self');
  await store.relations(a);
});

test('store: request_limit maps to its code', async () => {
  const store = createCommunityStore(database.db);
  const actor = await member('st_many');
  for (let n = 0; n < 51; n++) await member(`st_t${n}`);
  for (let n = 0; n < 50; n++) await store.requestFriend(actor, `st_t${n}`);
  await assert.rejects(store.requestFriend(actor, 'st_t50'), {
    code: 'request_limit',
  });
});

test('store: user ids are checked before SQL', async () => {
  const store = createCommunityStore(database.db);
  for (const name of [
    'findMember',
    'requestFriend',
    'respondFriend',
    'cancelFriendRequest',
    'removeFriend',
    'block',
    'unblock',
    'report',
    'relations',
  ])
    assert.equal(
      typeof (store as Record<string, unknown>)[name],
      'function',
      name,
    );
  for (const call of [
    () => store.findMember('nope', 'st_b'),
    () => store.requestFriend('nope', 'st_b'),
    () => store.relations('nope'),
    () => store.leaderboard('nope', 10, 0),
  ])
    await assert.rejects(
      async () => call(),
      (e: unknown) => e instanceof Error && !(e instanceof CommunityError),
    );
});

test('store: leaderboard(userId, limit, offset) is filtered for the caller', async () => {
  const fresh = await createTestDatabase();
  try {
    const store = createCommunityStore(fresh.db);
    const a = await member('sl_a', fresh, '2026-01-01T00:00:00Z');
    await member('sl_b', fresh, '2026-01-02T00:00:00Z');
    const c = await member('sl_c', fresh, '2026-01-03T00:00:00Z');
    await store.block(a, 'sl_b');
    assert.deepEqual(await store.leaderboard(a, 10, 0), [
      { rank: 1, alias: 'sl_a', full_track_pct: 0 },
      { rank: 2, alias: 'sl_c', full_track_pct: 0 },
    ]);
    assert.equal((await store.leaderboard(c, 10, 0)).length, 3);
  } finally {
    await fresh.close();
  }
});
