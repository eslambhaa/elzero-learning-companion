import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import * as shared from '@elzero/shared';
import * as databasePackage from './index.js';
import { createTestDatabase } from './testing.js';

// #38 (38a) AC4-AC13, AC15, AC16: the notification store in
// packages/database/src/notifications.ts, exported from the package index,
// run as elzero_api like the API does.
// Contract (beyond the spec):
// - createNotificationStore(db, { now?, signals? }) returns
//     preferences(userId)              -> { reminders, milestones, weeklySummary }
//     updatePreferences(userId, patch) -> the new state (same shape)
//     evaluate(userId)                 -> generates what is due now; never
//                                         throttled (the 60 s throttle is the
//                                         API's)
//     list(userId)                     -> [{ id, kind, createdAt, read, params }],
//                                         newest first, at most 20
//     markRead(userId, id)             -> true for the caller's own shown
//                                         notice (also when already read),
//                                         false otherwise, never throws
//     markAllRead(userId)
// - now() is the store's clock: local days, the reminder hour, the summary
//   day and created_at all come from it.
// - signals(userId, now) supplies what generation reads, as Signals below.
//   Without it the store reads the learner's saved preferences (time zone,
//   goals), today's study minutes and tasks, Full Track completion, badges,
//   the #31 weekly summary and the streak itself.
// - Dedup keys: reminder = local date, full track = `${version}:${threshold}`,
//   badge = badge id, weekly = local date of the summary day (Saturday).
type Signals = {
  timeZone: string | null;
  goal: {
    minutesGoal: number | null;
    tasksGoal: number | null;
    minutes: number;
    tasks: number;
  };
  fullTrack: { version: string; percent: number | null } | null;
  badges: string[];
  week: {
    completedItems: number;
    timerMinutes: number;
    evidence: { selfReport: number; githubUrl: number };
  };
  streak: { current: number; longest: number };
};
type State = {
  reminders: boolean;
  milestones: boolean;
  weeklySummary: boolean;
};
type Item = {
  id: string;
  kind: string;
  createdAt: Date | string;
  read: boolean;
  params: Record<string, unknown>;
};
type Store = {
  preferences(userId: string): Promise<State>;
  updatePreferences(userId: string, patch: Partial<State>): Promise<State>;
  evaluate(userId: string): Promise<unknown>;
  list(userId: string): Promise<Item[]>;
  markRead(userId: string, id: string): Promise<boolean>;
  markAllRead(userId: string): Promise<unknown>;
};
type Options = {
  now?: () => Date;
  signals?: (userId: string, now: Date) => Promise<Signals>;
};

let database: Awaited<ReturnType<typeof createTestDatabase>>;
const q = (text: string, params: unknown[] = []) =>
  database.client.query<Record<string, unknown>>(text, params);
async function asApi<T>(fn: () => Promise<T>) {
  await database.client.exec('set session authorization elzero_api');
  try {
    return await fn();
  } finally {
    await database.client.exec('set session authorization postgres');
  }
}
const createStore = (options: Options) => {
  const create = (databasePackage as Record<string, unknown>)
    .createNotificationStore;
  assert.equal(typeof create, 'function', 'createNotificationStore export');
  return (create as (db: unknown, o: Options) => Store)(database.db, options);
};
const config = () => {
  const value = (shared as unknown as Record<string, unknown>)
    .notificationsConfig as { version: number } | undefined;
  assert.ok(value, 'notificationsConfig export');
  return value;
};

before(async () => {
  database = await createTestDatabase();
});
after(() => database.close());

const user = async () => {
  const id = randomUUID();
  await q('insert into auth.users (id) values ($1)', [id]);
  return id;
};
const quiet = (): Signals => ({
  timeZone: 'UTC',
  goal: { minutesGoal: null, tasksGoal: null, minutes: 0, tasks: 0 },
  fullTrack: null,
  badges: [],
  week: {
    completedItems: 0,
    timerMinutes: 0,
    evidence: { selfReport: 0, githubUrl: 0 },
  },
  streak: { current: 0, longest: 0 },
});
const busyWeek = {
  completedItems: 4,
  timerMinutes: 95,
  evidence: { selfReport: 3, githubUrl: 1 },
};
const weeklyParams = {
  completedItems: 4,
  timerMinutes: 95,
  selfReport: 3,
  githubUrl: 1,
  streakCurrent: 2,
  streakLongest: 6,
};
const unmetGoal = { minutesGoal: 30, tasksGoal: null, minutes: 10, tasks: 0 };
const iso = (value: Date | string) => new Date(value).toISOString();

// One learner with its own clock and signals; every store call runs as
// elzero_api.
async function learner(start: string, initial: Partial<Signals> = {}) {
  const id = await user();
  let clock = new Date(start);
  let signals: Signals = { ...quiet(), ...initial };
  const store = createStore({
    now: () => clock,
    signals: async (userId) => {
      assert.equal(userId, id, 'signals asked for the caller');
      return structuredClone(signals);
    },
  });
  return {
    id,
    store,
    at(when: string) {
      clock = new Date(when);
      return this;
    },
    set(patch: Partial<Signals>) {
      signals = { ...signals, ...patch };
      return this;
    },
    on: (patch: Partial<State>) =>
      asApi(() => store.updatePreferences(id, patch)),
    state: () => asApi(() => store.preferences(id)),
    evaluate: () => asApi(() => store.evaluate(id)),
    list: () => asApi(() => store.list(id)),
    read: (noticeId: string) => asApi(() => store.markRead(id, noticeId)),
    readAll: () => asApi(() => store.markAllRead(id)),
    // Every stored row, read as the table owner.
    rows: async () =>
      (
        await q(
          `select id, kind, dedup_key, status, payload, created_at, read_at
             from public.notifications where user_id = $1
            order by created_at, kind, dedup_key`,
          [id],
        )
      ).rows as {
        id: string;
        kind: string;
        dedup_key: string;
        status: string;
        payload: Record<string, unknown>;
        created_at: Date;
        read_at: Date | null;
      }[],
  };
}
type Learner = Awaited<ReturnType<typeof learner>>;
const shown = (rows: Awaited<ReturnType<Learner['rows']>>) =>
  rows.filter((r) => r.status !== 'suppressed');
const keysOf = async (l: Learner, kind: string, status?: string) =>
  (await l.rows())
    .filter((r) => r.kind === kind && (!status || r.status === status))
    .map((r) => r.dedup_key)
    .sort();
const consentRows = async (userId: string) =>
  (
    await q(
      `select kind, granted, policy_version from public.notification_consent_events
        where user_id = $1 order by created_at, kind`,
      [userId],
    )
  ).rows;

// --- AC4: off by default ------------------------------------------------------------

test('AC4: a new learner has every switch off and nothing is generated or stored', async () => {
  const l = await learner('2026-06-13T19:00:00Z', {
    goal: unmetGoal,
    fullTrack: { version: 'v1', percent: 100 },
    badges: ['first_assignment', 'stage_complete:html'],
    week: busyWeek,
    streak: { current: 2, longest: 6 },
  });
  assert.deepEqual(await l.state(), {
    reminders: false,
    milestones: false,
    weeklySummary: false,
  });
  await l.evaluate();
  assert.deepEqual(await l.list(), []);
  assert.deepEqual(
    await l.rows(),
    [],
    'no notification rows, not even baseline',
  );
  const counts = await q(
    `select (select count(*)::int from public.notification_preferences where user_id = $1) p,
            (select count(*)::int from public.notification_consent_events where user_id = $1) c`,
    [l.id],
  );
  assert.deepEqual(counts.rows[0], { p: 0, c: 0 }, 'reads write nothing');
});

// --- AC5: preferences and consent log -------------------------------------------

test('AC5: each changed switch writes the row and one consent event; unchanged switches write none', async () => {
  const l = await learner('2026-06-10T09:00:00Z');
  const version = config().version;
  assert.deepEqual(await l.on({ reminders: true, milestones: true }), {
    reminders: true,
    milestones: true,
    weeklySummary: false,
  });
  assert.deepEqual(await l.state(), {
    reminders: true,
    milestones: true,
    weeklySummary: false,
  });
  assert.deepEqual(await consentRows(l.id), [
    { kind: 'milestones', granted: true, policy_version: version },
    { kind: 'reminders', granted: true, policy_version: version },
  ]);
  // The same PATCH again, and a PATCH that restates current values.
  await l.at('2026-06-10T09:01:00Z').on({ reminders: true, milestones: true });
  await l
    .at('2026-06-10T09:02:00Z')
    .on({ reminders: true, weeklySummary: false });
  assert.equal((await consentRows(l.id)).length, 2, 'no event for no change');
  assert.deepEqual(
    await l.at('2026-06-10T09:03:00Z').on({ reminders: false }),
    {
      reminders: false,
      milestones: true,
      weeklySummary: false,
    },
  );
  await l
    .at('2026-06-10T09:04:00Z')
    .on({ milestones: true, weeklySummary: true });
  const events = await consentRows(l.id);
  assert.equal(events.length, 4);
  assert.deepEqual(
    events.slice(2).map((e) => [e.kind, e.granted]),
    [
      ['reminders', false],
      ['weekly_summary', true],
    ],
  );
  const row = await q(
    `select reminders, milestones, weekly_summary from public.notification_preferences
      where user_id = $1`,
    [l.id],
  );
  assert.deepEqual(row.rows, [
    { reminders: false, milestones: true, weekly_summary: true },
  ]);
});

test('AC5: switches and consent events of one learner never touch another', async () => {
  const a = await learner('2026-06-10T09:00:00Z');
  const b = await learner('2026-06-10T09:00:00Z');
  await a.on({ reminders: true, milestones: true, weeklySummary: true });
  assert.deepEqual(await b.state(), {
    reminders: false,
    milestones: false,
    weeklySummary: false,
  });
  assert.equal((await consentRows(b.id)).length, 0);
});

// --- AC6: daily goal reminder ----------------------------------------------------

test('AC6: a reminder appears once at or after 18:00 local while the goal is unmet', async () => {
  const l = await learner('2026-06-10T12:00:00Z', { goal: unmetGoal });
  await l.on({ reminders: true });
  await l.at('2026-06-10T17:59:59Z').evaluate();
  assert.deepEqual(await l.list(), [], 'none before 18:00');
  await l.at('2026-06-10T18:00:00Z').evaluate();
  const items = await l.list();
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, 'reminder.daily_goal');
  assert.equal(items[0].read, false);
  assert.deepEqual(items[0].params, {});
  assert.equal(iso(items[0].createdAt), '2026-06-10T18:00:00.000Z');
  assert.deepEqual(await keysOf(l, 'reminder.daily_goal'), ['2026-06-10']);
  await l.at('2026-06-10T21:00:00Z').evaluate();
  assert.equal(await l.read(items[0].id), true);
  await l.at('2026-06-10T23:59:00Z').evaluate();
  assert.deepEqual(await keysOf(l, 'reminder.daily_goal'), ['2026-06-10']);
  await l.at('2026-06-11T18:30:00Z').evaluate();
  assert.deepEqual(await keysOf(l, 'reminder.daily_goal'), [
    '2026-06-10',
    '2026-06-11',
  ]);
});

test('AC6: no reminder without a goal, with the goal met, or with reminders off', async () => {
  const cases: [string, Partial<Signals>, boolean][] = [
    ['no goal', {}, true],
    [
      'minutes goal met',
      { goal: { minutesGoal: 30, tasksGoal: null, minutes: 30, tasks: 0 } },
      true,
    ],
    [
      'tasks goal met',
      { goal: { minutesGoal: null, tasksGoal: 2, minutes: 0, tasks: 3 } },
      true,
    ],
    [
      'both goals met',
      { goal: { minutesGoal: 30, tasksGoal: 2, minutes: 45, tasks: 2 } },
      true,
    ],
    ['reminders off', { goal: unmetGoal }, false],
  ];
  for (const [why, signals, enable] of cases) {
    const l = await learner('2026-06-10T12:00:00Z', signals);
    if (enable) await l.on({ reminders: true });
    else await l.on({ milestones: true });
    await l.at('2026-06-10T20:00:00Z').evaluate();
    assert.deepEqual(await keysOf(l, 'reminder.daily_goal'), [], why);
  }
});

test('AC6: a goal counts as met only when every set target is met', async () => {
  const l = await learner('2026-06-10T12:00:00Z', {
    goal: { minutesGoal: 30, tasksGoal: 2, minutes: 45, tasks: 1 },
  });
  await l.on({ reminders: true });
  await l.at('2026-06-10T19:00:00Z').evaluate();
  assert.deepEqual(await keysOf(l, 'reminder.daily_goal'), ['2026-06-10']);
});

test('AC6: without a saved time zone the reminder hour and date are UTC', async () => {
  const l = await learner('2026-06-10T12:00:00Z', {
    goal: unmetGoal,
    timeZone: null,
  });
  await l.on({ reminders: true });
  await l.at('2026-06-10T17:30:00Z').evaluate();
  assert.deepEqual(await keysOf(l, 'reminder.daily_goal'), []);
  await l.at('2026-06-10T18:10:00Z').evaluate();
  assert.deepEqual(await keysOf(l, 'reminder.daily_goal'), ['2026-06-10']);
});

test('AC6: a time-zone change uses the new local hour and never repeats a local date', async () => {
  const l = await learner('2026-06-10T09:00:00Z', {
    goal: unmetGoal,
    timeZone: 'Africa/Cairo',
  });
  await l.on({ reminders: true });
  // 17:00 in Cairo (UTC+3 in June).
  await l.at('2026-06-10T14:00:00Z').evaluate();
  assert.deepEqual(await keysOf(l, 'reminder.daily_goal'), []);
  // Same instant, 23:00 in Tokyo.
  await l.set({ timeZone: 'Asia/Tokyo' }).evaluate();
  assert.deepEqual(await keysOf(l, 'reminder.daily_goal'), ['2026-06-10']);
  // Back in Cairo at 18:30, still 10 June there.
  await l
    .set({ timeZone: 'Africa/Cairo' })
    .at('2026-06-10T15:30:00Z')
    .evaluate();
  // Los Angeles at 19:00, still 10 June there.
  await l
    .set({ timeZone: 'America/Los_Angeles' })
    .at('2026-06-11T02:00:00Z')
    .evaluate();
  assert.deepEqual(await keysOf(l, 'reminder.daily_goal'), ['2026-06-10']);
});

test('AC6: on the spring DST day the reminder waits for 18:00 summer time (Europe/London)', async () => {
  const l = await learner('2026-03-29T08:00:00Z', {
    goal: unmetGoal,
    timeZone: 'Europe/London',
  });
  await l.on({ reminders: true });
  // 17:30 BST; a midnight-offset shortcut would call this 16:30.
  await l.at('2026-03-29T16:30:00Z').evaluate();
  assert.deepEqual(await keysOf(l, 'reminder.daily_goal'), []);
  await l.at('2026-03-29T17:00:00Z').evaluate();
  assert.deepEqual(await keysOf(l, 'reminder.daily_goal'), ['2026-03-29']);
});

test('AC6: on the autumn DST day 17:30 standard time is still too early (America/New_York)', async () => {
  const l = await learner('2026-11-01T12:00:00Z', {
    goal: unmetGoal,
    timeZone: 'America/New_York',
  });
  await l.on({ reminders: true });
  // 17:30 EST; a midnight-offset shortcut (EDT) would call this 18:30.
  await l.at('2026-11-01T22:30:00Z').evaluate();
  assert.deepEqual(await keysOf(l, 'reminder.daily_goal'), []);
  await l.at('2026-11-01T23:00:00Z').evaluate();
  assert.deepEqual(await keysOf(l, 'reminder.daily_goal'), ['2026-11-01']);
});

// --- AC7: Full Track milestones --------------------------------------------------

test('AC7: opting in at 60% stores 10/25/50 as suppressed and shows nothing', async () => {
  const l = await learner('2026-06-10T09:00:00Z', {
    fullTrack: { version: 'v1', percent: 60 },
  });
  await l.on({ milestones: true });
  await l.evaluate();
  await l.at('2026-06-10T09:05:00Z').evaluate();
  assert.deepEqual(await l.list(), []);
  const rows = (await l.rows()).filter(
    (r) => r.kind === 'milestone.full_track',
  );
  assert.deepEqual(rows.map((r) => r.dedup_key).sort(), [
    'v1:10',
    'v1:25',
    'v1:50',
  ]);
  assert.ok(
    rows.every((r) => r.status === 'suppressed'),
    'baseline rows are suppressed',
  );
});

test('AC7: later reaching 100% creates exactly one visible milestone; replays add nothing', async () => {
  const l = await learner('2026-06-10T09:00:00Z', {
    fullTrack: { version: 'v1', percent: 60 },
  });
  await l.on({ milestones: true });
  await l.evaluate();
  await l
    .set({ fullTrack: { version: 'v1', percent: 99 } })
    .at('2026-06-11T09:00:00Z')
    .evaluate();
  assert.deepEqual(await l.list(), []);
  await l
    .set({ fullTrack: { version: 'v1', percent: 100 } })
    .at('2026-06-12T09:00:00Z')
    .evaluate();
  const items = await l.list();
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, 'milestone.full_track');
  assert.deepEqual(items[0].params, { threshold: 100 });
  for (const when of ['2026-06-12T10:00:00Z', '2026-06-13T10:00:00Z'])
    await l.at(when).evaluate();
  assert.deepEqual(await keysOf(l, 'milestone.full_track', 'visible'), [
    'v1:100',
  ]);
  assert.deepEqual(await keysOf(l, 'milestone.full_track', 'suppressed'), [
    'v1:10',
    'v1:25',
    'v1:50',
  ]);
});

test('AC7: no published version or no percent creates no milestone', async () => {
  const l = await learner('2026-06-10T09:00:00Z');
  await l.on({ milestones: true });
  await l.evaluate();
  await l.set({ fullTrack: { version: 'v1', percent: null } }).evaluate();
  assert.deepEqual(await keysOf(l, 'milestone.full_track'), []);
});

test('AC7/AC11: suppressed baseline rows do not use up the daily cap', async () => {
  const l = await learner('2026-06-10T09:00:00Z', {
    fullTrack: { version: 'v1', percent: 60 },
    badges: ['first_assignment', 'first_project', 'placement_passed'],
    goal: unmetGoal,
  });
  await l.on({ milestones: true, reminders: true });
  await l.evaluate();
  assert.equal((await l.rows()).length, 6, 'six suppressed rows');
  await l.at('2026-06-10T19:00:00Z').evaluate();
  const items = await l.list();
  assert.deepEqual(
    items.map((i) => i.kind),
    ['reminder.daily_goal'],
  );
});

// --- AC8: badges -----------------------------------------------------------------

test('AC8: badges held at opt-in are suppressed; a newly derived badge creates one notice', async () => {
  const l = await learner('2026-06-10T09:00:00Z', {
    badges: ['first_assignment'],
  });
  await l.on({ milestones: true });
  await l.evaluate();
  assert.deepEqual(await l.list(), []);
  assert.deepEqual(await keysOf(l, 'milestone.badge', 'suppressed'), [
    'first_assignment',
  ]);
  await l
    .set({ badges: ['first_assignment', 'placement_passed'] })
    .at('2026-06-11T09:00:00Z')
    .evaluate();
  await l.at('2026-06-11T10:00:00Z').evaluate();
  const items = await l.list();
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, 'milestone.badge');
  assert.deepEqual(items[0].params, { badge: 'placement_passed' });
  await l
    .set({
      badges: ['first_assignment', 'placement_passed', 'stage_complete:html'],
    })
    .at('2026-06-12T09:00:00Z')
    .evaluate();
  assert.deepEqual(
    (await l.list()).map((i) => i.params),
    [{ badge: 'stage_complete:html' }, { badge: 'placement_passed' }],
  );
  assert.deepEqual(await keysOf(l, 'milestone.badge', 'visible'), [
    'placement_passed',
    'stage_complete:html',
  ]);
});

// --- AC9: weekly summary ---------------------------------------------------------

test('AC9: the first read on Saturday of an active week creates one summary of counts only', async () => {
  const l = await learner('2026-06-13T06:00:00Z', {
    timeZone: 'Asia/Riyadh',
    // Extra fields a source might carry never reach the payload.
    week: {
      ...busyWeek,
      from: new Date('2026-06-06T07:00:00Z'),
      lastActiveAt: new Date('2026-06-12T20:00:00Z'),
      note: 'private note text',
    } as unknown as Signals['week'],
    streak: { current: 2, longest: 6 },
  });
  await l.on({ weeklySummary: true });
  await l.at('2026-06-13T07:00:00Z').evaluate();
  const items = await l.list();
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, 'weekly_summary');
  assert.deepEqual(items[0].params, weeklyParams);
  const [row] = await l.rows();
  assert.equal(row.dedup_key, '2026-06-13');
  assert.deepEqual(row.payload, weeklyParams, 'stored payload is the counts');
  // Later reads in the same week create nothing.
  for (const when of [
    '2026-06-13T20:00:00Z',
    '2026-06-14T09:00:00Z',
    '2026-06-17T09:00:00Z',
    '2026-06-19T19:00:00Z',
  ])
    await l.at(when).evaluate();
  assert.deepEqual(await keysOf(l, 'weekly_summary'), ['2026-06-13']);
});

test('AC9: Saturday is the local Saturday of the learner', async () => {
  const l = await learner('2026-06-12T17:00:00Z', {
    timeZone: 'Asia/Riyadh',
    week: busyWeek,
  });
  await l.on({ weeklySummary: true });
  // Friday 21:30 UTC is Saturday 00:30 in Riyadh. (Switching on on Friday
  // stores the passed Saturday 2026-06-06 as a suppressed baseline.)
  await l.at('2026-06-12T21:30:00Z').evaluate();
  assert.deepEqual(await keysOf(l, 'weekly_summary', 'visible'), [
    '2026-06-13',
  ]);
});

test('AC9: a week with no completions and no timer minutes creates no summary', async () => {
  const l = await learner('2026-06-13T06:00:00Z', {
    week: busyWeek,
    streak: { current: 3, longest: 3 },
  });
  await l.on({ weeklySummary: true });
  await l.at('2026-06-13T08:00:00Z').evaluate();
  // The next Saturday: nothing done in the 7-day window, streak alone.
  await l
    .set({ week: quiet().week, streak: { current: 0, longest: 3 } })
    .at('2026-06-20T08:00:00Z')
    .evaluate();
  await l.at('2026-06-20T20:00:00Z').evaluate();
  assert.deepEqual(await keysOf(l, 'weekly_summary'), ['2026-06-13']);
});

test('AC9: timer minutes alone make an active week', async () => {
  const l = await learner('2026-06-13T06:00:00Z', {
    week: {
      completedItems: 0,
      timerMinutes: 25,
      evidence: { selfReport: 0, githubUrl: 0 },
    },
  });
  await l.on({ weeklySummary: true });
  await l.at('2026-06-13T08:00:00Z').evaluate();
  const [item] = await l.list();
  assert.equal(item?.kind, 'weekly_summary');
  assert.equal(item.params.timerMinutes, 25);
  assert.equal(item.params.completedItems, 0);
});

// --- AC10: opt-out ---------------------------------------------------------------

test('AC10: switching reminders off withdraws unread reminders and stops new ones; on again restores nothing', async () => {
  const l = await learner('2026-06-10T12:00:00Z', { goal: unmetGoal });
  await l.on({ reminders: true });
  await l.at('2026-06-10T18:30:00Z').evaluate();
  assert.equal((await l.list()).length, 1);
  await l.at('2026-06-10T18:40:00Z').on({ reminders: false });
  assert.deepEqual(await l.list(), [], 'gone at once');
  assert.deepEqual(
    (await l.rows()).map((r) => [r.dedup_key, r.status]),
    [['2026-06-10', 'withdrawn']],
  );
  await l.at('2026-06-11T19:00:00Z').evaluate();
  assert.deepEqual(await keysOf(l, 'reminder.daily_goal'), ['2026-06-10']);
  await l.at('2026-06-11T23:00:00Z').on({ reminders: true });
  assert.deepEqual(await l.list(), [], 'withdrawn notices stay withdrawn');
  assert.deepEqual(await keysOf(l, 'reminder.daily_goal', 'withdrawn'), [
    '2026-06-10',
  ]);
  await l.at('2026-06-12T18:30:00Z').evaluate();
  const items = await l.list();
  assert.deepEqual(
    items.map((i) => i.kind),
    ['reminder.daily_goal'],
  );
  assert.deepEqual(await keysOf(l, 'reminder.daily_goal', 'visible'), [
    '2026-06-12',
  ]);
});

test('AC10: a kind that is off is hidden from the list, read notices included', async () => {
  const l = await learner('2026-06-10T09:00:00Z', {
    goal: unmetGoal,
    badges: [],
  });
  await l.on({ milestones: true, reminders: true });
  await l.evaluate();
  await l
    .set({ badges: ['first_assignment', 'first_project'] })
    .at('2026-06-10T19:00:00Z')
    .evaluate();
  const before = await l.list();
  assert.equal(before.length, 3);
  const badge = before.find((i) => i.kind === 'milestone.badge');
  assert.ok(badge);
  assert.equal(await l.read(badge.id), true);
  await l.on({ milestones: false });
  assert.deepEqual(
    (await l.list()).map((i) => i.kind),
    ['reminder.daily_goal'],
  );
  const statuses = (await l.rows())
    .filter((r) => r.kind === 'milestone.badge')
    .map((r) => r.status)
    .sort();
  assert.deepEqual(statuses, ['read', 'withdrawn']);
});

test('AC10: milestones reached while off are not backfilled when switched on again', async () => {
  const l = await learner('2026-06-10T09:00:00Z', {
    fullTrack: { version: 'v1', percent: 5 },
  });
  await l.on({ milestones: true });
  await l.evaluate();
  await l.on({ milestones: false });
  await l
    .set({
      fullTrack: { version: 'v1', percent: 60 },
      badges: ['first_assignment'],
    })
    .at('2026-06-11T09:00:00Z')
    .evaluate();
  assert.equal(shown(await l.rows()).length, 0, 'nothing while off');
  await l.at('2026-06-12T09:00:00Z').on({ milestones: true });
  await l.evaluate();
  assert.deepEqual(await l.list(), []);
  assert.equal(
    shown(await l.rows()).length,
    0,
    'reached while off: suppressed',
  );
  await l
    .set({
      fullTrack: { version: 'v1', percent: 60 },
      badges: ['first_assignment', 'first_project'],
    })
    .at('2026-06-13T09:00:00Z')
    .evaluate();
  assert.deepEqual(
    (await l.list()).map((i) => i.params),
    [{ badge: 'first_project' }],
  );
});

test('AC10: a weekly summary missed while off is not backfilled when switched on again', async () => {
  const l = await learner('2026-06-11T09:00:00Z', { week: busyWeek });
  // Thursday on (the passed Saturday 2026-06-06 is stored suppressed),
  // Friday off, Saturday passes while off, Sunday on again.
  await l.on({ weeklySummary: true });
  await l.evaluate();
  await l.at('2026-06-12T09:00:00Z').on({ weeklySummary: false });
  await l.at('2026-06-13T12:00:00Z').evaluate();
  await l.at('2026-06-14T09:00:00Z').on({ weeklySummary: true });
  for (const when of ['2026-06-14T09:00:00Z', '2026-06-17T20:00:00Z'])
    await l.at(when).evaluate();
  assert.deepEqual(await l.list(), [], 'no summary for the missed week');
  assert.deepEqual(await keysOf(l, 'weekly_summary', 'suppressed'), [
    '2026-06-06',
    '2026-06-13',
  ]);
  // The next Saturday gives exactly one summary.
  for (const when of ['2026-06-20T08:00:00Z', '2026-06-20T21:00:00Z'])
    await l.at(when).evaluate();
  assert.deepEqual(await keysOf(l, 'weekly_summary', 'visible'), [
    '2026-06-20',
  ]);
  assert.equal((await l.list()).length, 1);
});

test('AC10: switching the weekly summary on on the summary day stores no baseline', async () => {
  const l = await learner('2026-06-13T06:00:00Z', { week: busyWeek });
  await l.on({ weeklySummary: true });
  assert.deepEqual(await l.rows(), []);
  await l.at('2026-06-13T08:00:00Z').evaluate();
  assert.deepEqual(await keysOf(l, 'weekly_summary', 'visible'), [
    '2026-06-13',
  ]);
});

// --- AC11: daily cap ---------------------------------------------------------------

test('AC11: at most 3 new notices a day; milestones first; a held milestone comes later, a skipped reminder never does', async () => {
  const l = await learner('2026-06-13T09:00:00Z', {
    fullTrack: { version: 'v1', percent: 0 },
  });
  await l.on({ reminders: true, milestones: true, weeklySummary: true });
  await l.evaluate();
  assert.equal((await l.rows()).length, 0);
  await l
    .set({
      badges: ['b1', 'b2', 'b3', 'b4'],
      week: busyWeek,
      goal: unmetGoal,
    })
    .at('2026-06-13T19:00:00Z')
    .evaluate();
  const day1 = shown(await l.rows());
  assert.equal(day1.length, 3);
  assert.ok(
    day1.every((r) => r.kind === 'milestone.badge'),
    'milestones first',
  );
  await l.at('2026-06-13T22:00:00Z').evaluate();
  assert.equal(shown(await l.rows()).length, 3, 'cap holds all day');
  await l.at('2026-06-14T19:00:00Z').evaluate();
  const day2 = shown(await l.rows()).slice(3);
  assert.deepEqual(day2.map((r) => r.kind).sort(), [
    'milestone.badge',
    'reminder.daily_goal',
    'weekly_summary',
  ]);
  assert.deepEqual(await keysOf(l, 'milestone.badge'), [
    'b1',
    'b2',
    'b3',
    'b4',
  ]);
  assert.deepEqual(await keysOf(l, 'weekly_summary'), ['2026-06-13']);
  assert.deepEqual(await keysOf(l, 'reminder.daily_goal'), ['2026-06-14']);
  await l.at('2026-06-15T19:00:00Z').evaluate();
  assert.deepEqual(await keysOf(l, 'reminder.daily_goal'), [
    '2026-06-14',
    '2026-06-15',
  ]);
});

test('AC11: the weekly summary goes before the reminder when the cap is reached', async () => {
  const l = await learner('2026-06-13T09:00:00Z');
  await l.on({ reminders: true, milestones: true, weeklySummary: true });
  await l.evaluate();
  await l
    .set({ badges: ['b1', 'b2'], week: busyWeek, goal: unmetGoal })
    .at('2026-06-13T19:00:00Z')
    .evaluate();
  assert.deepEqual(
    shown(await l.rows())
      .map((r) => r.kind)
      .sort(),
    ['milestone.badge', 'milestone.badge', 'weekly_summary'],
  );
  await l.at('2026-06-13T23:00:00Z').evaluate();
  assert.deepEqual(await keysOf(l, 'reminder.daily_goal'), []);
});

test('AC11: a held weekly summary can still appear later in its week', async () => {
  const l = await learner('2026-06-13T09:00:00Z');
  await l.on({ milestones: true, weeklySummary: true });
  await l.evaluate();
  await l
    .set({ badges: ['b1', 'b2', 'b3'], week: busyWeek })
    .at('2026-06-13T19:00:00Z')
    .evaluate();
  assert.deepEqual(await keysOf(l, 'weekly_summary'), []);
  await l.at('2026-06-19T10:00:00Z').evaluate();
  assert.deepEqual(await keysOf(l, 'weekly_summary', 'visible'), [
    '2026-06-13',
  ]);
});

test('AC11: a held weekly summary is dropped once its week has passed', async () => {
  const l = await learner('2026-06-13T09:00:00Z');
  await l.on({ milestones: true, weeklySummary: true });
  await l.evaluate();
  await l
    .set({ badges: ['b1', 'b2', 'b3'], week: busyWeek })
    .at('2026-06-13T19:00:00Z')
    .evaluate();
  await l.at('2026-06-20T10:00:00Z').evaluate();
  assert.deepEqual(await keysOf(l, 'weekly_summary'), ['2026-06-20']);
});

test('AC11: the cap counts the local day of the learner, not the UTC day', async () => {
  const l = await learner('2026-06-13T01:00:00Z', { timeZone: 'Asia/Tokyo' });
  await l.on({ milestones: true });
  await l.evaluate();
  // 23:30 Saturday in Tokyo.
  await l
    .set({ badges: ['b1', 'b2', 'b3'] })
    .at('2026-06-13T14:30:00Z')
    .evaluate();
  // 00:30 Sunday in Tokyo, the same UTC date.
  await l
    .set({ badges: ['b1', 'b2', 'b3', 'b4'] })
    .at('2026-06-13T15:30:00Z')
    .evaluate();
  assert.deepEqual(await keysOf(l, 'milestone.badge', 'visible'), [
    'b1',
    'b2',
    'b3',
    'b4',
  ]);
  await l
    .set({ badges: ['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7'] })
    .at('2026-06-13T16:30:00Z')
    .evaluate();
  assert.equal(
    (await keysOf(l, 'milestone.badge', 'visible')).length,
    6,
    'Sunday in Tokyo has room for two more',
  );
});

// --- AC12: retention and list ----------------------------------------------------

test('AC12: inserting past 50 visible notices deletes the oldest; suppressed rows are not counted', async () => {
  const l = await learner('2026-06-10T09:00:00Z');
  await l.on({ milestones: true });
  await l.evaluate();
  const base = Date.parse('2026-05-01T00:00:00Z');
  for (let i = 1; i <= 50; i++)
    await q(
      `insert into public.notifications (user_id, kind, dedup_key, payload, status, created_at)
       values ($1, 'milestone.badge', $2, '{}', 'visible', $3)`,
      [l.id, `old-${String(i).padStart(2, '0')}`, new Date(base + i * 60_000)],
    );
  for (let i = 1; i <= 5; i++)
    await q(
      `insert into public.notifications (user_id, kind, dedup_key, payload, status, created_at)
       values ($1, 'milestone.badge', $2, '{}', 'suppressed', $3)`,
      [l.id, `held-${i}`, new Date(base - i * 60_000)],
    );
  await l.set({ badges: ['first_assignment'] }).evaluate();
  const rows = await l.rows();
  const visible = rows.filter((r) => r.status !== 'suppressed');
  assert.equal(visible.length, 50);
  assert.ok(!visible.some((r) => r.dedup_key === 'old-01'), 'oldest deleted');
  assert.ok(visible.some((r) => r.dedup_key === 'old-02'));
  assert.ok(visible.some((r) => r.dedup_key === 'first_assignment'));
  assert.equal(
    rows.filter((r) => r.status === 'suppressed').length,
    5,
    'suppressed rows kept',
  );
});

test('AC12: retention suppresses an old milestone the learner still holds, so it is never announced again', async () => {
  const l = await learner('2026-06-10T09:00:00Z');
  await l.on({ milestones: true });
  const base = Date.parse('2026-05-01T00:00:00Z');
  const insert = (key: string, at: number, payload = '{}') =>
    q(
      `insert into public.notifications (user_id, kind, dedup_key, payload, status, created_at)
       values ($1, 'milestone.badge', $2, $3::jsonb, 'visible', $4)`,
      [l.id, key, payload, new Date(at)],
    );
  // The oldest is a badge the learner still holds, the next one is not.
  await insert('first_assignment', base, '{"badge": "first_assignment"}');
  await insert('gone', base + 60_000);
  for (let i = 1; i <= 49; i++)
    await insert(`old-${String(i).padStart(2, '0')}`, base + (i + 1) * 60_000);
  await l.set({ badges: ['first_assignment', 'first_project'] }).evaluate();
  const rows = await l.rows();
  assert.equal(shown(rows).length, 50, 'visible count stays 50');
  const held = rows.filter((r) => r.dedup_key === 'first_assignment');
  assert.deepEqual(
    held.map((r) => r.status),
    ['suppressed'],
    'the held badge keeps its key as a suppressed row',
  );
  assert.ok(!rows.some((r) => r.dedup_key === 'gone'), 'a badge not held');
  assert.ok(shown(rows).some((r) => r.dedup_key === 'first_project'));
  await l.at('2026-06-11T09:00:00Z').evaluate();
  const after = await l.rows();
  assert.deepEqual(
    after
      .filter((r) => r.dedup_key === 'first_assignment')
      .map((r) => r.status),
    ['suppressed'],
    'not announced again',
  );
  assert.equal(after.length, rows.length, 'nothing new');
  assert.ok(
    !(await l.list()).some((i) => i.params.badge === 'first_assignment'),
  );
});

test('notices made in one read list in a stable priority order', async () => {
  // Rows of one evaluation share created_at; without a tiebreak their order
  // would follow random ids, so several learners are checked.
  for (let n = 0; n < 6; n++) {
    const l = await learner('2026-06-13T09:00:00Z', {
      fullTrack: { version: 'v1', percent: 0 },
    });
    await l.on({ milestones: true, weeklySummary: true, reminders: true });
    await l
      .set({
        fullTrack: { version: 'v1', percent: 12 },
        badges: ['first_project'],
        week: busyWeek,
        goal: unmetGoal,
      })
      .at('2026-06-13T19:00:00Z')
      .evaluate();
    assert.deepEqual(
      (await l.list()).map((i) => i.kind),
      ['milestone.full_track', 'milestone.badge', 'weekly_summary'],
    );
  }
});

test('AC12: the list returns at most 20 notices, newest first', async () => {
  const l = await learner('2026-06-10T09:00:00Z');
  await l.on({ milestones: true });
  const base = Date.parse('2026-05-01T00:00:00Z');
  for (let i = 1; i <= 25; i++)
    await q(
      `insert into public.notifications (user_id, kind, dedup_key, payload, status, created_at)
       values ($1, 'milestone.badge', $2, $3::jsonb, 'visible', $4)`,
      [
        l.id,
        `badge_${i}`,
        JSON.stringify({ badge: `badge_${i}` }),
        new Date(base + i * 60_000),
      ],
    );
  const items = await l.list();
  assert.equal(items.length, 20);
  assert.deepEqual(
    items.map((i) => i.params.badge),
    Array.from({ length: 20 }, (_, n) => `badge_${25 - n}`),
  );
  const times = items.map((i) => Date.parse(iso(i.createdAt)));
  assert.deepEqual(
    times,
    [...times].sort((x, y) => y - x),
  );
  assert.ok(items.every((i) => i.read === false));
});

// --- AC13: read state ------------------------------------------------------------

test('AC13: markRead is idempotent for the owner and refuses foreign, unknown, hidden and malformed ids', async () => {
  const a = await learner('2026-06-10T09:00:00Z');
  const b = await learner('2026-06-10T09:00:00Z');
  await a.on({ milestones: true });
  await b.on({ milestones: true });
  const insert = async (userId: string, key: string, status = 'visible') =>
    (
      await q(
        `insert into public.notifications (user_id, kind, dedup_key, payload, status, created_at)
         values ($1, 'milestone.badge', $2, '{}', $3, now()) returning id`,
        [userId, key, status],
      )
    ).rows[0].id as string;
  const mine = await insert(a.id, 'first_assignment');
  const held = await insert(a.id, 'first_project', 'suppressed');
  const theirs = await insert(b.id, 'first_assignment');
  assert.equal(await a.read(mine), true);
  const [first] = (await a.rows()).filter((r) => r.id === mine);
  assert.equal(first.status, 'read');
  assert.ok(first.read_at, 'read_at set');
  assert.equal(await a.read(mine), true, 'again: still fine');
  const [second] = (await a.rows()).filter((r) => r.id === mine);
  assert.equal(iso(second.read_at as Date), iso(first.read_at as Date));
  assert.equal((await a.list())[0].read, true);
  for (const id of [theirs, held, randomUUID(), 'not-a-uuid', ''])
    assert.equal(await a.read(id), false, `refused ${id}`);
  assert.deepEqual(
    (await b.rows()).map((r) => r.status),
    ['visible'],
  );
  assert.equal(
    (await a.rows()).find((r) => r.id === held)?.status,
    'suppressed',
  );
});

test('AC13: markAllRead marks only the visible notices of the caller', async () => {
  const a = await learner('2026-06-10T09:00:00Z');
  const b = await learner('2026-06-10T09:00:00Z');
  await a.on({ milestones: true });
  await b.on({ milestones: true });
  for (const [userId, key, status] of [
    [a.id, 'k1', 'visible'],
    [a.id, 'k2', 'visible'],
    [a.id, 'k3', 'suppressed'],
    [a.id, 'k4', 'withdrawn'],
    [b.id, 'k1', 'visible'],
  ])
    await q(
      `insert into public.notifications (user_id, kind, dedup_key, payload, status, created_at)
       values ($1, 'milestone.badge', $2, '{}', $3, now())`,
      [userId, key, status],
    );
  await a.readAll();
  assert.deepEqual(
    (await a.rows()).map((r) => [r.dedup_key, r.status]).sort(),
    [
      ['k1', 'read'],
      ['k2', 'read'],
      ['k3', 'suppressed'],
      ['k4', 'withdrawn'],
    ],
  );
  assert.deepEqual(
    (await b.rows()).map((r) => r.status),
    ['visible'],
  );
  assert.ok((await a.list()).every((i) => i.read));
});

// --- AC15/AC16: payloads and other tables ------------------------------------------

test('AC15: stored payloads hold only allow-listed keys for every kind', async () => {
  const l = await learner('2026-06-13T06:00:00Z', {
    fullTrack: { version: 'v1', percent: 0 },
  });
  await l.on({ reminders: true, milestones: true, weeklySummary: true });
  await l.evaluate();
  await l
    .set({
      fullTrack: { version: 'v1', percent: 12 },
      badges: ['stage_complete:html'],
      week: busyWeek,
      streak: { current: 2, longest: 6 },
    })
    .at('2026-06-13T12:00:00Z')
    .evaluate();
  await l.set({ goal: unmetGoal }).at('2026-06-14T19:00:00Z').evaluate();
  const allowed: Record<string, string[]> = {
    'reminder.daily_goal': [],
    'milestone.full_track': ['threshold'],
    'milestone.badge': ['badge'],
    weekly_summary: Object.keys(weeklyParams).sort(),
  };
  const rows = shown(await l.rows());
  assert.deepEqual(rows.map((r) => r.kind).sort(), Object.keys(allowed).sort());
  for (const row of rows)
    assert.deepEqual(
      Object.keys(row.payload).sort(),
      allowed[row.kind],
      row.kind,
    );
  const text = JSON.stringify(rows.map((r) => r.payload));
  assert.ok(!text.includes(l.id), 'no learner id');
  assert.doesNotMatch(text, /https?:|@|note/i);
});

test('AC16 and default signals: generation reads saved preferences and writes no progress table', async () => {
  const id = await user();
  const createPreferenceStore = (databasePackage as Record<string, unknown>)
    .createPreferenceStore as (db: unknown) => {
    update(userId: string, changes: Record<string, unknown>): Promise<unknown>;
  };
  await createPreferenceStore(database.db).update(id, {
    timeZone: 'Asia/Riyadh',
    dailyMinutesGoal: 30,
  });
  const tables = [
    'xp_ledger',
    'streak_days',
    'lesson_progress',
    'stage_progress',
    'study_sessions',
    'assignment_submissions',
    'lesson_notes',
    'user_preferences',
    'profiles',
  ];
  const snapshot = async () =>
    (
      await q(
        `select ${tables
          .map((t) => `(select count(*)::int from public.${t}) "${t}"`)
          .join(', ')}`,
      )
    ).rows[0];
  const before = await snapshot();
  let clock = new Date('2026-06-13T14:00:00Z'); // 17:00 Saturday in Riyadh
  const store = createStore({ now: () => clock });
  await asApi(() =>
    store.updatePreferences(id, {
      reminders: true,
      milestones: true,
      weeklySummary: true,
    }),
  );
  await asApi(() => store.evaluate(id));
  assert.deepEqual(await asApi(() => store.list(id)), [], 'before 18:00');
  clock = new Date('2026-06-13T16:00:00Z'); // 19:00 in Riyadh
  await asApi(() => store.evaluate(id));
  const items = await asApi(() => store.list(id));
  // No study time today and no activity this week: only the reminder.
  assert.deepEqual(
    items.map((i) => i.kind),
    ['reminder.daily_goal'],
  );
  const keys = await q(
    `select dedup_key from public.notifications where user_id = $1 and status <> 'suppressed'`,
    [id],
  );
  assert.deepEqual(keys.rows, [{ dedup_key: '2026-06-13' }]);
  assert.deepEqual(await snapshot(), before, 'no other table changed');
});

test('AC9 and default signals: a summary first read later in its week counts the summary week', async () => {
  const id = await user();
  const session = (start: string, end: string) =>
    q(
      `insert into public.study_sessions
         (user_id, idempotency_key, state, started_at, ended_at, accumulated_seconds, segments)
       values ($1, $2, 'ended', $3, $4, $5, $6::jsonb)`,
      [
        id,
        randomUUID(),
        start,
        end,
        (Date.parse(end) - Date.parse(start)) / 1000,
        JSON.stringify([[start, end]]),
      ],
    );
  // Monday of the week ending Saturday 2026-06-13 (UTC, no saved zone), and
  // Tuesday of the week after it.
  await session('2026-06-08T10:00:00Z', '2026-06-08T10:30:00Z');
  await session('2026-06-16T10:00:00Z', '2026-06-16T10:15:00Z');
  let clock = new Date('2026-06-06T09:00:00Z');
  const store = createStore({ now: () => clock });
  await asApi(() => store.updatePreferences(id, { weeklySummary: true }));
  await asApi(() => store.evaluate(id));
  assert.deepEqual(await asApi(() => store.list(id)), [], 'quiet week');
  // First read after Saturday 2026-06-13 is on Thursday 2026-06-18.
  clock = new Date('2026-06-18T12:00:00Z');
  await asApi(() => store.evaluate(id));
  const items = await asApi(() => store.list(id));
  assert.deepEqual(
    items.map((i) => i.kind),
    ['weekly_summary'],
  );
  assert.equal(items[0].params.timerMinutes, 30, 'Sunday to Saturday only');
});

test('evaluation tells the signal reader which reminder and weekly notices are stored', async () => {
  const id = await user();
  const seen: string[][] = [];
  let clock = new Date('2026-06-13T09:00:00Z');
  const store = createStore({
    now: () => clock,
    signals: (async (
      _userId: string,
      _now: Date,
      _needs: unknown,
      known?: ReadonlySet<string>,
    ) => {
      seen.push([...(known ?? [])].sort());
      return { ...quiet(), goal: unmetGoal, week: busyWeek };
    }) as Options['signals'],
  });
  await asApi(() =>
    store.updatePreferences(id, { reminders: true, weeklySummary: true }),
  );
  clock = new Date('2026-06-13T19:00:00Z');
  await asApi(() => store.evaluate(id));
  await asApi(() => store.evaluate(id));
  assert.deepEqual(seen.at(-1), [
    'reminder.daily_goal 2026-06-13',
    'weekly_summary 2026-06-13',
  ]);
});
