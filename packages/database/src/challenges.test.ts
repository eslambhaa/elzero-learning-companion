import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createChallengeStore } from './challenges.js';
import { createXpStore } from './xp.js';
import { createTestDatabase } from './testing.js';

// B028 AC3-AC5. Expected store contract, for the implementer:
//   createChallengeStore(db, seeds = challengeSeeds)
//   .evaluateAndAward(userId, timeZone, now) -> [{ key, periodStart, progress, target, completed, award: 'awarded'|'duplicate'|'none' }]
//   .statusFor(userId, timeZone, now) -> [{ key, kind, version, periodStart, periodEnd, progress, target, completed, xp }] (read only, no award)
// Ledger rows are inserted as postgres with chosen created_at; the store runs as elzero_api.
let database: Awaited<ReturnType<typeof createTestDatabase>>;
const q = <R extends Record<string, unknown> = Record<string, string>>(
  text: string,
  params: unknown[] = [],
) => database.client.query<R>(text, params);

const seeds = [
  {
    key: 'wk',
    kind: 'weekly',
    version: 3,
    xp: 40,
    target: 2,
    effectiveFrom: '2026-01-01',
  },
  {
    key: 'mo',
    kind: 'monthly',
    version: 1,
    xp: 90,
    target: 3,
    effectiveFrom: '2026-01-01',
  },
] as const;
// Wednesday 2026-12-09 noon UTC: week = Sat 12-05..Sat 12-12, month = December.
const now = new Date('2026-12-09T12:00:00Z');

before(async () => {
  database = await createTestDatabase();
});
after(() => database.close());

async function user() {
  const id = randomUUID();
  await q('insert into auth.users (id) values ($1)', [id]);
  return id;
}
let seq = 0;
async function row(u: string, kind: string, createdAt: string, xp = 20) {
  await q(
    `insert into public.xp_ledger (user_id, entry_kind, event_kind, source_id, award_version, xp, created_at)
     values ($1, 'award', $2, $3, 1, $4, $5)`,
    [u, kind, `src-${++seq}`, xp, createdAt],
  );
}
async function asApi<T>(fn: () => Promise<T>) {
  await database.client.exec('set session authorization elzero_api');
  try {
    return await fn();
  } finally {
    await database.client.exec('set session authorization postgres');
  }
}
const run = (u: string, tz = 'UTC', at = now) =>
  asApi(() =>
    createChallengeStore(database.db, seeds).evaluateAndAward(u, tz, at),
  );
const status = (u: string, tz = 'UTC', at = now) =>
  asApi(() => createChallengeStore(database.db, seeds).statusFor(u, tz, at));
const awards = async (u: string) =>
  (
    await q<{ source_id: string; award_version: number; xp: number }>(
      `select source_id, award_version, xp from public.xp_ledger
       where user_id = $1 and event_kind = 'challenge_verified' order by source_id`,
      [u],
    )
  ).rows;
const find = <T extends { key: string }>(list: T[], key: string) => {
  const hit = list.find((c) => c.key === key);
  assert.ok(hit, key);
  return hit;
};

test('AC3: verified kinds inside the period count toward progress', async () => {
  const u = await user();
  await row(u, 'assignment_pass', '2026-12-05T00:00:00Z');
  await row(u, 'project_accepted', '2026-12-08T09:00:00Z', 60);
  const wk = find(await status(u), 'wk');
  assert.equal(wk.progress, 2);
  assert.equal(wk.target, 2);
  assert.equal(wk.completed, true);
  assert.equal(wk.periodStart, '2026-12-05');
  assert.equal(find(await status(u), 'mo').progress, 2);
});

test('AC3: rows outside the period, other kinds and unverified work give 0', async () => {
  const u = await user();
  await row(u, 'assignment_pass', '2026-12-04T23:59:59Z'); // Friday: previous week
  await row(u, 'assignment_pass', '2026-12-12T00:00:00Z'); // next Saturday
  await row(u, 'challenge_verified', '2026-12-07T00:00:00Z', 50); // not a source event
  const wk = find(await status(u), 'wk');
  assert.equal(wk.progress, 0);
  assert.equal(wk.completed, false);
  // Both assignment passes are still in December.
  assert.equal(find(await status(u), 'mo').progress, 2);
  // Only the hand-inserted challenge row exists; the run adds nothing.
  const existing = await awards(u);
  assert.equal(existing.length, 1);
  await run(u);
  assert.deepEqual(await awards(u), existing);
});

test('AC3: the learner timezone moves the week boundary', async () => {
  const u = await user();
  // Friday 22:30Z: still last week in UTC, already Saturday in Cairo (UTC+2).
  await row(u, 'assignment_pass', '2026-12-04T22:30:00Z');
  const cairoNow = new Date('2026-12-09T12:00:00Z');
  assert.equal(find(await status(u, 'UTC', cairoNow), 'wk').progress, 0);
  assert.equal(
    find(await status(u, 'Africa/Cairo', cairoNow), 'wk').progress,
    1,
  );
});

test('AC3: the month boundary uses the learner timezone', async () => {
  const u = await user();
  // 2026-11-30T23:00Z is Dec 1 01:00 in Cairo but November in UTC.
  await row(u, 'placement_pass', '2026-11-30T23:00:00Z', 30);
  assert.equal(find(await status(u, 'UTC'), 'mo').progress, 0);
  assert.equal(find(await status(u, 'Africa/Cairo'), 'mo').progress, 1);
});

test('AC3: a reversed award does not count', async () => {
  const u = await user();
  await row(u, 'assignment_pass', '2026-12-06T10:00:00Z');
  await row(u, 'assignment_pass', '2026-12-06T11:00:00Z');
  const first = (
    await q<{ id: string; source_id: string }>(
      `select id, source_id from public.xp_ledger where user_id = $1 order by created_at limit 1`,
      [u],
    )
  ).rows[0];
  const reviewer = await user();
  await q(
    `insert into public.xp_ledger (user_id, entry_kind, event_kind, source_id, award_version, xp, reverses_id, reason, reviewer_id, created_at)
     values ($1, 'reversal', 'assignment_pass', $2, 1, -20, $3, 'mistake', $4, '2026-12-07T00:00:00Z')`,
    [u, first.source_id, first.id, reviewer],
  );
  assert.equal(find(await status(u), 'wk').progress, 1);
});

test('AC4: a met condition awards challenge xp once with key:periodStart and version', async () => {
  const u = await user();
  await row(u, 'assignment_pass', '2026-12-06T10:00:00Z');
  await row(u, 'assignment_pass', '2026-12-07T10:00:00Z');
  const first = await run(u);
  assert.equal(find(first, 'wk').award, 'awarded');
  assert.equal(find(first, 'mo').award, 'none'); // 2 of 3
  assert.deepEqual(await awards(u), [
    { source_id: 'wk:2026-12-05', award_version: 3, xp: 40 },
  ]);
  const rewards = await asApi(() => createXpStore(database.db).rewardsFor(u));
  assert.equal(rewards.balance, 40 + 40);
});

test('AC4: below target awards nothing', async () => {
  const u = await user();
  await row(u, 'assignment_pass', '2026-12-06T10:00:00Z');
  assert.equal(find(await run(u), 'wk').award, 'none');
  assert.deepEqual(await awards(u), []);
});

test('AC4: the monthly challenge awards under its own period start', async () => {
  const u = await user();
  for (const d of ['02', '03', '04'])
    await row(u, 'assignment_pass', `2026-12-${d}T10:00:00Z`);
  await run(u);
  const sources = (await awards(u)).map((a) => a.source_id);
  assert.deepEqual(sources, ['mo:2026-12-01']);
});

test('AC5: repeating the run (retry) is a duplicate and adds no XP', async () => {
  const u = await user();
  await row(u, 'assignment_pass', '2026-12-06T10:00:00Z');
  await row(u, 'assignment_pass', '2026-12-07T10:00:00Z');
  assert.equal(find(await run(u), 'wk').award, 'awarded');
  assert.equal(find(await run(u), 'wk').award, 'duplicate');
  assert.equal((await awards(u)).length, 1);
});

test('AC5: concurrent runs award exactly once', async () => {
  const u = await user();
  await row(u, 'assignment_pass', '2026-12-06T10:00:00Z');
  await row(u, 'assignment_pass', '2026-12-07T10:00:00Z');
  const results = await Promise.all([run(u), run(u), run(u)]);
  const outcomes = results.map((r) => find(r, 'wk').award).sort();
  assert.equal(outcomes.filter((o) => o === 'awarded').length, 1);
  assert.equal((await awards(u)).length, 1);
});

test('AC5: a new week awards again under a new source id', async () => {
  const u = await user();
  await row(u, 'assignment_pass', '2026-12-06T10:00:00Z');
  await row(u, 'assignment_pass', '2026-12-07T10:00:00Z');
  await row(u, 'assignment_pass', '2026-12-13T10:00:00Z');
  await row(u, 'assignment_pass', '2026-12-14T10:00:00Z');
  await run(u);
  await run(u, 'UTC', new Date('2026-12-16T12:00:00Z'));
  // The four December passes also meet the monthly target (3) once.
  assert.deepEqual(
    (await awards(u)).map((a) => a.source_id),
    ['mo:2026-12-01', 'wk:2026-12-05', 'wk:2026-12-12'],
  );
});

test('AC6: statusFor is read-only and one learner never sees another', async () => {
  const a = await user();
  const b = await user();
  await row(a, 'assignment_pass', '2026-12-06T10:00:00Z');
  await row(a, 'assignment_pass', '2026-12-07T10:00:00Z');
  assert.equal(find(await status(a), 'wk').completed, true);
  assert.deepEqual(await awards(a), []);
  const other = find(await status(b), 'wk');
  assert.equal(other.progress, 0);
  assert.equal(other.completed, false);
});
