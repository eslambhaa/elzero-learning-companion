import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// #84 part 84c, Part A (spec .abdy/jobs/84c/spec.md A7-A9, A32): the planner
// contracts in packages/shared/src/planner.ts, exported from index.ts. The
// module is loaded at run time so this file typechecks before it exists.
type Safe = { safeParse(value: unknown): { success: boolean } };
type Day = { planned: number | null; focus: number };
type Planner = {
  weekPlanConfig: unknown;
  reviewScheduleConfig: unknown;
  milestoneBadgeConfig: unknown;
  addDays(date: string, n: number): string;
  isoWeekday(date: string): number;
  weekDates(today: string, startsOn: number): string[];
  nextReview(step: number, today: string): { step: number; dueOn: string };
  milestonesReached(percent: number | null): number[];
  rebalanceWeek(
    days: Day[],
    todayIndex: number,
  ): (number | null)[] | { suggested: (number | null)[] };
  weekPlanPutSchema: Safe;
  weekResponseSchema: Safe;
  reviewScheduleResponseSchema: Safe;
  reviewActionSchema: Safe;
  reviewItemResponseSchema: Safe;
  milestonesResponseSchema: Safe;
};
const names = [
  'weekPlanConfig',
  'reviewScheduleConfig',
  'milestoneBadgeConfig',
  'addDays',
  'isoWeekday',
  'weekDates',
  'nextReview',
  'milestonesReached',
  'rebalanceWeek',
  'weekPlanPutSchema',
  'weekResponseSchema',
  'reviewScheduleResponseSchema',
  'reviewActionSchema',
  'reviewItemResponseSchema',
  'milestonesResponseSchema',
] as const;

const modulePath = './planner.js';
const indexPath = './index.js';
async function load(): Promise<Planner> {
  const mod = (await import(modulePath)) as Record<string, unknown>;
  for (const name of names)
    if (name !== 'addDays')
      assert.ok(name in mod, `planner.ts exports ${name}`);
  const index = (await import(indexPath)) as Record<string, unknown>;
  for (const name of names)
    assert.ok(name in index, `index.ts exports ${name}`);
  return index as unknown as Planner;
}
const suggestedOf = (out: ReturnType<Planner['rebalanceWeek']>) =>
  Array.isArray(out) ? out : out.suggested;
const ok = (schema: Safe, value: unknown, label: string) =>
  assert.equal(schema.safeParse(value).success, true, `accepts ${label}`);
const no = (schema: Safe, value: unknown, label: string) =>
  assert.equal(schema.safeParse(value).success, false, `refuses ${label}`);

// --- A7: config ----------------------------------------------------------------

test('#84c A7: the three configs hold the versioned values', async () => {
  const p = await load();
  assert.deepEqual(p.weekPlanConfig, {
    version: 1,
    startsOn: 0,
    maxDayMinutes: 480,
    minuteStep: 5,
  });
  assert.deepEqual(p.reviewScheduleConfig, {
    version: 1,
    intervalsDays: [1, 3, 7, 14, 30],
    rescheduleMaxDays: 90,
    maxStep: 10,
  });
  assert.deepEqual(p.milestoneBadgeConfig, {
    version: 1,
    thresholds: [10, 25, 50, 100],
    streakDays: 7,
  });
});

// --- A8: date helpers ------------------------------------------------------------

test('#84c A8 A32: addDays and isoWeekday work on UTC parts across month and year ends', async () => {
  const p = await load();
  assert.equal(p.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(p.addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(p.addDays('2024-02-28', 1), '2024-02-29');
  assert.equal(p.addDays('2026-12-22', 90), '2027-03-22');
  // 2026-12-20 is a Sunday, 2026-12-21 a Monday.
  assert.equal(p.isoWeekday('2026-12-20'), 7, 'Sunday is 7');
  assert.equal(p.isoWeekday('2026-12-21'), 1, 'Monday is 1');
  assert.equal(p.isoWeekday('2026-12-22'), 2);
  assert.equal(p.isoWeekday('2026-12-26'), 6, 'Saturday is 6');
  assert.equal(p.isoWeekday('2027-01-01'), 5);
});

test('#84c A8 A32: weekDates starts on the Sunday on or before today and gives 7 dates', async () => {
  const p = await load();
  const week = [
    '2026-12-20',
    '2026-12-21',
    '2026-12-22',
    '2026-12-23',
    '2026-12-24',
    '2026-12-25',
    '2026-12-26',
  ];
  assert.deepEqual(p.weekDates('2026-12-20', 0), week, 'today a Sunday');
  assert.deepEqual(p.weekDates('2026-12-23', 0), week, 'today a Wednesday');
  assert.deepEqual(p.weekDates('2026-12-26', 0), week, 'today a Saturday');
  assert.deepEqual(
    p.weekDates('2027-01-01', 0),
    [
      '2026-12-27',
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ],
    'across the year end',
  );
  assert.deepEqual(
    p.weekDates('2026-03-02', 0),
    [
      '2026-03-01',
      '2026-03-02',
      '2026-03-03',
      '2026-03-04',
      '2026-03-05',
      '2026-03-06',
      '2026-03-07',
    ],
    'a week that starts on the 1st',
  );
  assert.deepEqual(
    p.weekDates('2026-02-28', 0),
    [
      '2026-02-22',
      '2026-02-23',
      '2026-02-24',
      '2026-02-25',
      '2026-02-26',
      '2026-02-27',
      '2026-02-28',
    ],
    'ends on the last day of February',
  );
  // Another start keeps working (D2: stored minutes are ISO-indexed).
  assert.equal(p.weekDates('2026-12-23', 1)[0], '2026-12-21', 'Monday start');
});

test('#84c A8 A32: nextReview steps 1, 3, 7, 14, 30 days and then stays at step 5', async () => {
  const p = await load();
  const today = '2026-12-22';
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5, 6].map((step) => p.nextReview(step, today)),
    [
      { step: 1, dueOn: '2026-12-23' },
      { step: 2, dueOn: '2026-12-25' },
      { step: 3, dueOn: '2026-12-29' },
      { step: 4, dueOn: '2027-01-05' },
      { step: 5, dueOn: '2027-01-21' },
      { step: 5, dueOn: '2027-01-21' },
      { step: 5, dueOn: '2027-01-21' },
    ],
  );
});

test('#84c A8 A32: milestonesReached gives the thresholds at or below the percent', async () => {
  const p = await load();
  assert.deepEqual(p.milestonesReached(0), []);
  assert.deepEqual(p.milestonesReached(9.99), []);
  assert.deepEqual(p.milestonesReached(10), [10]);
  assert.deepEqual(p.milestonesReached(49), [10, 25]);
  assert.deepEqual(p.milestonesReached(100), [10, 25, 50, 100]);
  assert.deepEqual(p.milestonesReached(null), []);
});

// --- A8: rebalanceWeek (D3) --------------------------------------------------------

const days = (planned: (number | null)[], focus: number[] = []) =>
  planned.map((p, i) => ({ planned: p, focus: focus[i] ?? 0 }));

test('#84c A8 A32: rebalanceWeek with no past days keeps the plan', async () => {
  const p = await load();
  const planned = [60, 60, 0, 60, null, 60, 60];
  assert.deepEqual(suggestedOf(p.rebalanceWeek(days(planned), 0)), planned);
});

test('#84c A8 A32: rebalanceWeek carries missed minutes evenly, the remainder to the earliest days, skipping rest days', async () => {
  const p = await load();
  // Past: Sun 60/60 (0 missed), Mon 60/20 (40), Tue 60/0 (60): 100 missed.
  // Targets from Wednesday with a plan above 0: Wed, Thu, Sat (Fri is 0).
  assert.deepEqual(
    suggestedOf(
      p.rebalanceWeek(days([60, 60, 60, 60, 60, 0, 60], [60, 20, 0]), 3),
    ),
    [null, null, null, 94, 93, 0, 93],
  );
  // 5 missed over 3 targets: +2, +2, +1.
  assert.deepEqual(
    suggestedOf(p.rebalanceWeek(days([5, 10, 10, 10, 0, 0, 0], [0]), 1)),
    [null, 12, 12, 11, 0, 0, 0],
  );
});

test('#84c A8 A32: rebalanceWeek ignores focus above the plan and past days with no plan', async () => {
  const p = await load();
  assert.deepEqual(
    suggestedOf(
      p.rebalanceWeek(days([30, null, 20, 40, 40, 40, 40], [90, 50, 0]), 3),
    ),
    // Only Tuesday's 20 is missed: 20 over 4 targets.
    [null, null, null, 45, 45, 45, 45],
  );
});

test('#84c A8 A32: rebalanceWeek caps a day at 480 and drops the overflow', async () => {
  const p = await load();
  assert.deepEqual(
    suggestedOf(p.rebalanceWeek(days([480, 480, 480, 480, 480, 480, 470]), 6)),
    [null, null, null, null, null, null, 480],
  );
});

test('#84c A8 A32: rebalanceWeek with no target keeps the plan, and an all-null week stays null', async () => {
  const p = await load();
  const none = suggestedOf(
    p.rebalanceWeek(days([60, 60, 60, 60, 0, null, 0]), 4),
  );
  assert.deepEqual(none.slice(4), [0, null, 0], 'no target: keeps planned');
  const empty = suggestedOf(p.rebalanceWeek(days(Array(7).fill(null)), 3));
  assert.deepEqual(empty, Array(7).fill(null), 'all null');
});

// --- A9: schemas -------------------------------------------------------------------

test('#84c A9 A32: weekPlanPutSchema takes 7 multiples of 5 from 0 to 480, or null, and nothing more', async () => {
  const p = await load();
  const s = p.weekPlanPutSchema;
  ok(s, { minutes: [0, 5, 60, 120, 300, 475, 480] }, 'seven valid days');
  ok(s, { minutes: null }, 'null (use the daily goal)');
  no(s, { minutes: [0, 0, 0, 0, 0, 0] }, 'six days');
  no(s, { minutes: [0, 0, 0, 0, 0, 0, 0, 0] }, 'eight days');
  no(s, { minutes: [3, 0, 0, 0, 0, 0, 0] }, 'not a multiple of 5');
  no(s, { minutes: [485, 0, 0, 0, 0, 0, 0] }, 'over 480');
  no(s, { minutes: [-5, 0, 0, 0, 0, 0, 0] }, 'negative');
  no(s, { minutes: [2.5, 0, 0, 0, 0, 0, 0] }, 'not an integer');
  no(s, { minutes: [null, 0, 0, 0, 0, 0, 0] }, 'a null day');
  no(s, { minutes: null, userId: randomUUID() }, 'an extra key');
  no(s, {}, 'no minutes');
});

const day = (
  date: string,
  weekday: number,
  extra: Record<string, unknown> = {},
) => ({
  date,
  weekday,
  plannedMinutes: 60,
  suggestedMinutes: 60,
  focusMinutes: 0,
  completedItems: 0,
  streak: 'none',
  ...extra,
});
const week = () => ({
  configVersion: 1,
  today: '2026-12-22',
  weekStart: '2026-12-20',
  plan: 'week_plan',
  minutes: [60, 60, 60, 60, 60, 60, 60],
  dailyTasksGoal: 2,
  days: [
    day('2026-12-20', 7, { streak: 'counted', focusMinutes: 65 }),
    day('2026-12-21', 1, { streak: 'grace', completedItems: 2 }),
    day('2026-12-22', 2),
    day('2026-12-23', 3, { suggestedMinutes: 80 }),
    day('2026-12-24', 4),
    day('2026-12-25', 5, { plannedMinutes: null, suggestedMinutes: null }),
    day('2026-12-26', 6),
  ],
});

test('#84c A9 A32: weekResponseSchema is strict and holds 7 days', async () => {
  const p = await load();
  const s = p.weekResponseSchema;
  ok(s, week(), 'a full week');
  ok(s, { ...week(), plan: 'daily_goal', minutes: null }, 'daily_goal');
  ok(s, { ...week(), plan: 'none', dailyTasksGoal: null }, 'none');
  no(s, { ...week(), plan: 'other' }, 'an unknown plan');
  no(s, { ...week(), days: week().days.slice(1) }, 'six days');
  no(s, { ...week(), extra: true }, 'an extra key');
  no(s, { ...week(), today: '22/12/2026' }, 'a non-ISO date');
  no(s, { ...week(), dailyTasksGoal: 0 }, 'a 0 tasks goal');
  no(s, { ...week(), minutes: [60, 60] }, 'minutes not 7');
  const bad = week();
  bad.days[0] = day('2026-12-20', 7, { extra: 1 });
  no(s, bad, 'an extra key in a day');
  const badStreak = week();
  badStreak.days[0] = day('2026-12-20', 7, { streak: 'verified' });
  no(s, badStreak, 'an unknown streak value');
  const badWeekday = week();
  badWeekday.days[0] = day('2026-12-20', 0);
  no(s, badWeekday, 'weekday 0');
  const negative = week();
  negative.days[0] = day('2026-12-20', 7, { focusMinutes: -1 });
  no(s, negative, 'negative focus');
});

const item = (n: number) => ({
  lessonKey: `html.lesson-${String(n).padStart(2, '0')}`,
  title: `Lesson ${n}`,
  step: 0,
  dueOn: '2026-12-22',
  lastReviewedOn: null,
});

test('#84c A9 A32: reviewScheduleResponseSchema is strict, takes at most 20 items and checks each one', async () => {
  const p = await load();
  const s = p.reviewScheduleResponseSchema;
  const base = { configVersion: 1, today: '2026-12-22' };
  ok(s, { ...base, items: [] }, 'empty');
  ok(
    s,
    {
      ...base,
      items: [{ ...item(1), step: 3, lastReviewedOn: '2026-12-15' }],
    },
    'one item',
  );
  ok(
    s,
    { ...base, items: Array.from({ length: 20 }, (_, i) => item(i)) },
    '20',
  );
  no(
    s,
    { ...base, items: Array.from({ length: 21 }, (_, i) => item(i)) },
    '21',
  );
  no(s, { ...base, items: [{ ...item(1), step: 11 }] }, 'step 11');
  no(s, { ...base, items: [{ ...item(1), title: '' }] }, 'an empty title');
  no(
    s,
    { ...base, items: [{ ...item(1), lessonKey: 'Bad Key' }] },
    'a bad key',
  );
  no(s, { ...base, items: [{ ...item(1), dueOn: null }] }, 'a null dueOn');
  no(s, { ...base, items: [{ ...item(1), updatedAt: 'x' }] }, 'an extra key');
  no(s, { ...base, items: [], extra: 1 }, 'an extra top-level key');
});

test('#84c A9 A32: reviewActionSchema is discriminated on action', async () => {
  const p = await load();
  const s = p.reviewActionSchema;
  ok(s, { action: 'reviewed', step: 0 }, 'reviewed');
  ok(s, { action: 'reschedule', step: 2, dueOn: '2027-01-10' }, 'reschedule');
  no(s, { action: 'reschedule', step: 2 }, 'reschedule without dueOn');
  no(s, { action: 'reschedule', step: 2, dueOn: 'soon' }, 'a bad date');
  no(s, { action: 'reviewed', step: 11 }, 'step 11');
  no(s, { action: 'reviewed', step: -1 }, 'step -1');
  no(s, { action: 'reviewed' }, 'no step');
  no(s, { action: 'skip', step: 0 }, 'an unknown action');
  no(s, { action: 'reviewed', step: 0, userId: randomUUID() }, 'an extra key');
});

test('#84c A9 A32: reviewActionSchema takes only real calendar dates', async () => {
  const p = await load();
  const s = p.reviewActionSchema;
  for (const dueOn of ['2028-02-29', '2027-12-31', '2027-01-01'])
    ok(s, { action: 'reschedule', step: 0, dueOn }, dueOn);
  for (const dueOn of [
    '2027-02-29',
    '2027-02-30',
    '2026-12-32',
    '2027-13-01',
    '2027-00-10',
    '2027-04-31',
    '2027-01-00',
  ])
    no(s, { action: 'reschedule', step: 0, dueOn }, dueOn);
});

test('#84c A9 A32: reviewItemResponseSchema is strict', async () => {
  const p = await load();
  const s = p.reviewItemResponseSchema;
  const value = {
    today: '2026-12-22',
    item: {
      lessonKey: 'html.lesson-01',
      step: 1,
      dueOn: '2026-12-23',
      lastReviewedOn: '2026-12-22',
    },
  };
  ok(s, value, 'an item');
  no(s, { ...value, extra: 1 }, 'an extra key');
  no(s, { ...value, item: { ...value.item, title: 'x' } }, 'a title in item');
});

const milestones = (recorded: (string | null)[] = [null, null, null, null]) =>
  [10, 25, 50, 100].map((threshold, i) => ({
    threshold,
    recordedAt: recorded[i],
  }));

test('#84c A9 A32: milestonesResponseSchema needs exactly the 4 thresholds in order', async () => {
  const p = await load();
  const s = p.milestonesResponseSchema;
  const base = { configVersion: 1, streak: { days: 7, earned: false } };
  ok(s, { ...base, milestones: milestones() }, 'none recorded');
  ok(
    s,
    {
      ...base,
      milestones: milestones(['2026-12-01T10:00:00.000Z', null, null, null]),
    },
    'one recorded',
  );
  ok(s, { ...base, milestones: milestones(), streak: null }, 'streak null');
  no(s, { ...base, milestones: milestones().slice(0, 3) }, 'three');
  no(s, { ...base, milestones: [...milestones()].reverse() }, 'descending');
  no(
    s,
    {
      ...base,
      milestones: milestones().map((m, i) =>
        i === 1 ? { ...m, threshold: 30 } : m,
      ),
    },
    'threshold 30',
  );
  no(
    s,
    { ...base, milestones: milestones(['yesterday', null, null, null]) },
    'a bad datetime',
  );
  no(
    s,
    { ...base, milestones: milestones(), streak: { days: 8, earned: true } },
    'streak days 8',
  );
  no(s, { ...base, milestones: milestones(), xp: 0 }, 'an extra key (no XP)');
});
