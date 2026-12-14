import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createStreakStore } from './streak.js';
import * as streakModule from './streak.js';
import { createTestDatabase } from './testing.js';

// Contract: createStreakStore(db, { ruleVersion, graceHours }) ->
//  recordActivity({ userId, kind, ref, occurredAt: Date, timeZone }) ->
//    'attributed' | 'grace' | 'duplicate' | 'ignored' (ineligible kind, no DB call)
//  streakFor(userId, tz, now: Date) -> { current, longest, lastAttributedDate, ruleVersion }
let database: Awaited<ReturnType<typeof createTestDatabase>>;
const store = () => createStreakStore(database.db);
const q = <T = Record<string, unknown>>(text: string, params: unknown[] = []) =>
  database.client.query<T>(text, params);
async function newUser() {
  const id = randomUUID();
  await q('insert into auth.users (id) values ($1)', [id]);
  return id;
}
const rec = (
  userId: string,
  iso: string,
  ref: string = randomUUID(),
  timeZone = 'UTC',
  kind = 'task',
) =>
  store().recordActivity({
    userId,
    kind,
    ref,
    occurredAt: new Date(iso),
    timeZone,
  });
const rows = async (userId: string) =>
  (
    await q<{
      attributed_date: string;
      grace: boolean;
      rule_version: number;
      event_timezone: string;
      source_kind: string;
    }>(
      `select to_char(attributed_date, 'YYYY-MM-DD') as attributed_date, grace,
        rule_version, event_timezone, source_kind
       from public.streak_days where user_id = $1 order by attributed_date`,
      [userId],
    )
  ).rows;

before(async () => {
  database = await createTestDatabase();
});
after(() => database.close());

test('AC1: an eligible event stores one row with date, version and timezone', async () => {
  const u = await newUser();
  assert.equal(
    await rec(u, '2026-06-10T15:00:00Z', 'e1', 'Africa/Cairo'),
    'attributed',
  );
  const r = await rows(u);
  assert.equal(r.length, 1);
  assert.equal(r[0].attributed_date, '2026-06-10');
  assert.equal(r[0].event_timezone, 'Africa/Cairo');
  assert.equal(r[0].rule_version, 1);
  assert.equal(r[0].source_kind, 'task');
});

test('AC1: each eligible kind is accepted', async () => {
  const u = await newUser();
  for (const [i, kind] of ['task', 'assessment', 'lesson'].entries()) {
    await rec(u, `2026-06-0${i + 1}T15:00:00Z`, `k${i}`, 'UTC', kind);
  }
  assert.deepEqual(
    (await rows(u)).map((r) => r.source_kind),
    ['task', 'assessment', 'lesson'],
  );
});

test('AC1: unset timezone input is stored as UTC', async () => {
  const u = await newUser();
  await rec(u, '2026-06-10T15:00:00Z', 'e1', 'Mars/Base');
  assert.equal((await rows(u))[0].event_timezone, 'UTC');
});

test('AC2: timer, video, self-declared and unverified kinds create no row', async () => {
  const u = await newUser();
  for (const kind of ['timer', 'video', 'self_declared', 'unverified', '']) {
    assert.equal(
      await rec(u, '2026-06-10T15:00:00Z', 'x', 'UTC', kind),
      'ignored',
    );
  }
  assert.equal((await rows(u)).length, 0);
});

test('AC2: the private function rejects an ineligible kind', async () => {
  const u = await newUser();
  await assert.rejects(
    q(
      `select streak_private.record_activity($1, 'timer', 'x', now(), 'UTC', 1, 12)`,
      [u],
    ),
  );
  assert.equal((await rows(u)).length, 0);
});

test('AC3/AC4: grace, then later same-morning events never move or double it', async () => {
  const u = await newUser();
  assert.equal(await rec(u, '2026-06-10T08:00:00Z', 'a'), 'grace');
  await rec(u, '2026-06-10T09:00:00Z', 'b');
  await rec(u, '2026-06-10T11:59:59Z', 'c');
  assert.deepEqual(
    (await rows(u)).map((x) => [x.attributed_date, x.grace]),
    [['2026-06-09', true]],
  );
  // The afternoon of the same day counts for its own day.
  assert.equal(await rec(u, '2026-06-10T12:00:00Z', 'd'), 'attributed');
  assert.deepEqual(
    (await rows(u)).map((x) => [x.attributed_date, x.grace]),
    [
      ['2026-06-09', true],
      ['2026-06-10', false],
    ],
  );
});

test('AC3: a morning event counts for its own day when the previous day had its own activity', async () => {
  const u = await newUser();
  assert.equal(await rec(u, '2026-06-09T15:00:00Z', 'a'), 'attributed');
  assert.equal(await rec(u, '2026-06-10T08:00:00Z', 'b'), 'attributed');
  assert.deepEqual(
    (await rows(u)).map((x) => [x.attributed_date, x.grace]),
    [
      ['2026-06-09', false],
      ['2026-06-10', false],
    ],
  );
});

test('AC3: an event at 12:00 local with an empty previous day counts for its own day', async () => {
  const u = await newUser();
  assert.equal(await rec(u, '2026-06-10T12:00:00Z', 'a'), 'attributed');
  assert.deepEqual(
    (await rows(u)).map((x) => x.attributed_date),
    ['2026-06-10'],
  );
});

test('AC3/AC7: grace uses the learner local time (Cairo 02:00 = 23:00Z previous day)', async () => {
  const u = await newUser();
  assert.equal(
    await rec(u, '2026-06-09T23:00:00Z', 'a', 'Africa/Cairo'),
    'grace',
  );
  assert.deepEqual(
    (await rows(u)).map((x) => x.attributed_date),
    ['2026-06-09'],
  );
});

test('AC4: the same source recorded twice or retried is attributed once', async () => {
  const u = await newUser();
  assert.equal(await rec(u, '2026-06-10T08:00:00Z', 'same'), 'grace');
  assert.equal(await rec(u, '2026-06-10T08:00:00Z', 'same'), 'duplicate');
  assert.equal(
    await rec(u, '2026-06-20T20:00:00Z', 'same', 'Asia/Tokyo'),
    'duplicate',
  );
  const r = await rows(u);
  assert.equal(r.length, 1);
  assert.equal(r[0].attributed_date, '2026-06-09');
});

test('AC4: the same ref under another kind is a different event', async () => {
  const u = await newUser();
  await rec(u, '2026-06-10T15:00:00Z', 'r', 'UTC', 'task');
  assert.equal(
    await rec(u, '2026-06-11T15:00:00Z', 'r', 'UTC', 'lesson'),
    'attributed',
  );
  assert.equal((await rows(u)).length, 2);
});

test('AC7: changing timezone between events keeps the first row untouched', async () => {
  const u = await newUser();
  await rec(u, '2026-06-10T15:00:00Z', 'a', 'Pacific/Kiritimati'); // local 06-11 05:00
  await rec(u, '2026-06-12T15:00:00Z', 'b', 'Etc/GMT+12'); // local 06-12 03:00
  const r = await rows(u);
  assert.equal(r[0].event_timezone, 'Pacific/Kiritimati');
  assert.equal(r[0].attributed_date, '2026-06-10'); // grace: 05:00 local, prev empty
  assert.equal(r[1].event_timezone, 'Etc/GMT+12');
});

test('AC5/AC9: streakFor derives current, longest, last date and rule version', async () => {
  const u = await newUser();
  for (const d of ['01', '02', '03', '08', '09']) {
    await rec(u, `2026-06-${d}T15:00:00Z`, `d${d}`);
  }
  const now = new Date('2026-06-09T20:00:00Z');
  assert.deepEqual(await store().streakFor(u, 'UTC', now), {
    current: 2,
    longest: 3,
    lastAttributedDate: '2026-06-09',
    ruleVersion: 1,
  });
  assert.equal(
    (await store().streakFor(u, 'UTC', new Date('2026-06-10T09:00:00Z')))
      .current,
    2,
  );
});

test('AC5: a missed uncovered day gives current 0 and keeps longest', async () => {
  const u = await newUser();
  for (const d of ['01', '02', '03']) await rec(u, `2026-06-${d}T15:00:00Z`, d);
  const s = await store().streakFor(u, 'UTC', new Date('2026-06-05T09:00:00Z'));
  assert.equal(s.current, 0);
  assert.equal(s.longest, 3);
  assert.equal(s.lastAttributedDate, '2026-06-03');
});

test('AC5: streakFor uses the learner timezone for today', async () => {
  const u = await newUser();
  await rec(u, '2026-06-09T15:00:00Z', 'a');
  // 2026-06-10T21:30Z is already 06-11 in Cairo (+3 DST): 06-09 is two days back.
  const now = new Date('2026-06-10T21:30:00Z');
  assert.equal((await store().streakFor(u, 'UTC', now)).current, 1);
  assert.equal((await store().streakFor(u, 'Africa/Cairo', now)).current, 0);
});

test('AC5: a user with no rows gets zeros and null last date', async () => {
  const u = await newUser();
  assert.deepEqual(
    await store().streakFor(u, 'UTC', new Date('2026-06-10T00:00:00Z')),
    {
      current: 0,
      longest: 0,
      lastAttributedDate: null,
      ruleVersion: 1,
    },
  );
});

test('AC6: a break deletes or reduces nothing', async () => {
  const u = await newUser();
  for (const d of ['01', '02']) await rec(u, `2026-06-${d}T15:00:00Z`, d);
  const count = async (t: string) =>
    (await q<{ n: number }>(`select count(*)::int as n from public.${t}`))
      .rows[0].n;
  const before = [await count('streak_days'), await count('study_sessions')];
  assert.equal(
    (await store().streakFor(u, 'UTC', new Date('2026-07-01T00:00:00Z')))
      .current,
    0,
  );
  assert.deepEqual(
    [await count('streak_days'), await count('study_sessions')],
    before,
  );
  assert.equal((await rows(u)).length, 2);
});

test('AC8: old rows keep their rule version when the config version changes', async () => {
  const u = await newUser();
  await createStreakStore(database.db, {
    ruleVersion: 1,
    graceHours: 12,
  }).recordActivity({
    userId: u,
    kind: 'task',
    ref: 'v1',
    occurredAt: new Date('2026-06-10T15:00:00Z'),
    timeZone: 'UTC',
  });
  await createStreakStore(database.db, {
    ruleVersion: 2,
    graceHours: 12,
  }).recordActivity({
    userId: u,
    kind: 'task',
    ref: 'v2',
    occurredAt: new Date('2026-06-11T15:00:00Z'),
    timeZone: 'UTC',
  });
  assert.deepEqual(
    (await rows(u)).map((r) => r.rule_version),
    [1, 2],
  );
});

// #118 (118a), AC12: recordVerifiedActivity(db, { userId, kind, ref, occurredAt })
//   -> 'attributed' | 'grace' | 'duplicate' | 'ignored' | 'failed'.
// Reads the learner's saved time zone (none -> UTC) and never throws.
// Read through the module namespace so the suites above still run before the
// helper exists.
const recordVerified = (input: {
  userId: string;
  kind: string;
  ref: string;
  occurredAt: Date;
}) =>
  (
    streakModule as unknown as {
      recordVerifiedActivity: (
        db: typeof database.db,
        value: typeof input,
      ) => Promise<string>;
    }
  ).recordVerifiedActivity(database.db, input);
const recordFn =
  'streak_private.record_activity(uuid,text,text,timestamptz,text,integer,integer)';

test('AC12: recordVerifiedActivity uses UTC for a learner without preferences', async () => {
  const u = await newUser();
  assert.equal(
    await recordVerified({
      userId: u,
      kind: 'task',
      ref: 'v-utc',
      occurredAt: new Date('2026-06-10T15:00:00Z'),
    }),
    'attributed',
  );
  const r = await rows(u);
  assert.equal(r.length, 1);
  assert.equal(r[0].attributed_date, '2026-06-10');
  assert.equal(r[0].event_timezone, 'UTC');
  assert.equal(r[0].source_kind, 'task');
});

test('AC12: recordVerifiedActivity uses the learner saved time zone', async () => {
  const u = await newUser();
  await q(
    'insert into public.user_preferences (user_id, time_zone) values ($1, $2)',
    [u, 'Africa/Cairo'],
  );
  // 01:30 local on 06-11; 06-10 is empty, so grace gives 06-10.
  assert.equal(
    await recordVerified({
      userId: u,
      kind: 'task',
      ref: 'v-cairo',
      occurredAt: new Date('2026-06-10T22:30:00Z'),
    }),
    'grace',
  );
  const r = await rows(u);
  assert.equal(r.length, 1);
  assert.equal(r[0].attributed_date, '2026-06-10');
  assert.equal(r[0].grace, true);
  assert.equal(r[0].event_timezone, 'Africa/Cairo');
});

test('AC12: recordVerifiedActivity uses UTC for an unknown saved zone', async () => {
  const u = await newUser();
  await q(
    'insert into public.user_preferences (user_id, time_zone) values ($1, $2)',
    [u, 'Mars/Base'],
  );
  assert.equal(
    await recordVerified({
      userId: u,
      kind: 'task',
      ref: 'v-mars',
      occurredAt: new Date('2026-06-10T15:00:00Z'),
    }),
    'attributed',
  );
  assert.equal((await rows(u))[0].event_timezone, 'UTC');
});

test('AC12: recordVerifiedActivity ignores an ineligible kind', async () => {
  const u = await newUser();
  assert.equal(
    await recordVerified({
      userId: u,
      kind: 'timer',
      ref: 'v-timer',
      occurredAt: new Date('2026-06-10T15:00:00Z'),
    }),
    'ignored',
  );
  assert.equal((await rows(u)).length, 0);
});

test('AC12: recordVerifiedActivity returns failed instead of throwing', async () => {
  const u = await newUser();
  await q(`alter function ${recordFn} rename to record_activity_off`);
  let result: string | undefined;
  try {
    result = await recordVerified({
      userId: u,
      kind: 'task',
      ref: 'v-off',
      occurredAt: new Date('2026-06-10T15:00:00Z'),
    });
  } finally {
    await q(
      'alter function streak_private.record_activity_off(uuid,text,text,timestamptz,text,integer,integer) rename to record_activity',
    );
  }
  assert.equal(result, 'failed');
  assert.equal((await rows(u)).length, 0);
});

test('AC12: recordVerifiedActivity is exported from the package index', async () => {
  const index = (await import('./index.js')) as Record<string, unknown>;
  assert.equal(typeof index.recordVerifiedActivity, 'function');
});
