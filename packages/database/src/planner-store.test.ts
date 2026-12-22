import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { createTestDatabase } from './testing.js';

// #84 part 84c, Part A (spec .abdy/jobs/84c/spec.md A10, A11): the planner
// store (week, saveWeekPlan, reviewSchedule, saveReview) and the milestone
// store (record, list), called as the API role, as the API does. The stores
// are loaded from index.ts at run time so this file typechecks before they
// exist.
type Fixture = Awaited<ReturnType<typeof createTestDatabase>>;
type Safe = {
  safeParse(value: unknown): { success: boolean; error?: unknown };
};
type WeekDay = {
  date: string;
  weekday: number;
  plannedMinutes: number | null;
  suggestedMinutes: number | null;
  focusMinutes: number;
  completedItems: number;
  streak: string;
};
type Week = {
  configVersion: number;
  today: string;
  weekStart: string;
  plan: string;
  minutes: number[] | null;
  dailyTasksGoal: number | null;
  days: WeekDay[];
};
type ReviewItem = {
  lessonKey: string;
  title?: string;
  titleAr?: string | null;
  titleEn?: string | null;
  step: number;
  dueOn: string;
  lastReviewedOn: string | null;
};
type SaveResult =
  | string
  | {
      outcome: string;
      item?: {
        step: number;
        dueOn: string | null;
        lastReviewedOn: string | null;
      };
    };
type PlannerStore = {
  week(userId: string, options: { timeZone: string }): Promise<Week>;
  saveWeekPlan(userId: string, minutes: number[] | null): Promise<unknown>;
  reviewSchedule(
    userId: string,
    today: string,
    locale: 'ar' | 'en',
  ): Promise<ReviewItem[] | { items: ReviewItem[] }>;
  saveReview(
    userId: string,
    lessonKey: string,
    input: {
      expectedStep: number;
      newStep: number;
      dueOn: string;
      reviewedOn: string | null;
    },
  ): Promise<SaveResult>;
};
type MilestoneStore = {
  record(
    userId: string,
    thresholds: number[],
    versionLabel: string,
  ): Promise<unknown>;
  list(
    userId: string,
  ): Promise<{ threshold: number; recordedAt: Date | string }[]>;
};
type Index = {
  createPlannerStore(
    db: Fixture['db'],
    options?: { now?: () => Date },
  ): PlannerStore;
  createMilestoneStore(db: Fixture['db']): MilestoneStore;
};

let fixture: Fixture;
const version = { id: '', stage: '', items: {} as Record<string, string> };
const lessons = Array.from(
  { length: 25 },
  (_, i) => `html.lesson-${String(i + 1).padStart(2, '0')}`,
);
// Tuesday 2026-12-22, 10:00 UTC. The week runs Sun 12-20 to Sat 12-26.
const now = new Date('2026-12-22T10:00:00.000Z');
const weekDates = [
  '2026-12-20',
  '2026-12-21',
  '2026-12-22',
  '2026-12-23',
  '2026-12-24',
  '2026-12-25',
  '2026-12-26',
];

const indexPath = './index.js';
const sharedPath = '@elzero/shared';
async function stores(at: Date = now) {
  const index = (await import(indexPath)) as Record<string, unknown>;
  for (const name of ['createPlannerStore', 'createMilestoneStore'])
    assert.equal(typeof index[name], 'function', `index.ts exports ${name}`);
  const typed = index as unknown as Index;
  return {
    planner: typed.createPlannerStore(fixture.db, { now: () => at }),
    milestones: typed.createMilestoneStore(fixture.db),
  };
}
async function weekSchema() {
  const shared = (await import(sharedPath)) as Record<string, unknown>;
  assert.ok(shared.weekResponseSchema, 'weekResponseSchema');
  return shared.weekResponseSchema as Safe;
}

before(async () => {
  fixture = await createTestDatabase();
  const { client } = fixture;
  const id = async (text: string, params: unknown[]) =>
    (await client.query<{ id: string }>(text, params)).rows[0].id;
  const track = await id(
    "insert into public.tracks (key) values ('front-end') returning id",
    [],
  );
  version.id = await id(
    "insert into public.content_versions (track_id, label) values ($1, 'v1') returning id",
    [track],
  );
  version.stage = await id(
    `insert into public.stage_versions (content_version_id, stage_key, position, title_en, title_ar)
      values ($1, 'html', 1, 'html', 'html-ar') returning id`,
    [version.id],
  );
  let position = 0;
  for (const lesson of lessons)
    version.items[lesson] = await id(
      `insert into public.content_items
        (stage_version_id, content_version_id, item_key, kind, position, title_en, title_ar)
        values ($1, $2, $3, 'lesson', $4, $3, 'عنوان ' || $3) returning id`,
      [version.stage, version.id, lesson, ++position],
    );
  await client.query(
    "update public.content_versions set status = 'published' where id = $1",
    [version.id],
  );
});
after(() => fixture?.close());

async function asApi<T>(fn: () => Promise<T>) {
  await fixture.client.exec('set session authorization elzero_api');
  try {
    return await fn();
  } finally {
    await fixture.client.exec('set session authorization postgres');
  }
}
async function newUser() {
  const user = randomUUID();
  await fixture.client.query('insert into auth.users (id) values ($1)', [user]);
  return user;
}
const sql = (text: string, params: unknown[] = []) =>
  fixture.client.query(text, params);
const goals = (user: string, minutes: number | null, tasks: number | null) =>
  sql(
    `insert into public.user_preferences (user_id, daily_minutes_goal, daily_tasks_goal)
      values ($1, $2, $3)`,
    [user, minutes, tasks],
  );
const session = (user: string, start: string, end: string) =>
  sql(
    `insert into public.study_sessions (user_id, idempotency_key, state, started_at, ended_at,
        accumulated_seconds, segments)
      values ($1, $2, 'ended', $3, $4, $5, $6)`,
    [
      user,
      randomUUID(),
      start,
      end,
      Math.round((Date.parse(end) - Date.parse(start)) / 1000),
      JSON.stringify([[start, end]]),
    ],
  );
const complete = (user: string, key: string, at: string) =>
  sql(
    `insert into public.lesson_progress (user_id, content_version_id, content_item_id,
      stage_version_id, evidence_source, verification_status, completed_at)
      values ($1, $2, $3, $4, 'self_report', 'unverified', $5)`,
    [user, version.id, version.items[key], version.stage, at],
  );
const streakDay = (user: string, date: string, grace: boolean) =>
  sql(
    `insert into public.streak_days (user_id, attributed_date, source_kind, source_ref,
        event_at, event_timezone, rule_version, grace)
      values ($1, $2, 'lesson', $3, $4, 'UTC', 1, $5)`,
    [user, date, randomUUID(), `${date}T08:00:00Z`, grace],
  );
const note = (user: string, key: string, flagged: boolean, at: string) =>
  sql(
    `insert into public.lesson_notes (user_id, lesson_key, body, version, review_later, updated_at)
      values ($1, $2, 'note', 1, $3, $4)`,
    [user, key, flagged, at],
  );
const outcomeOf = (result: SaveResult) =>
  typeof result === 'string' ? result : result.outcome;

// --- A10: week --------------------------------------------------------------------

test('#84c A10: week with no plan and no goal plans nothing, from the Sunday of the local week', async () => {
  const user = await newUser();
  const { planner } = await stores();
  const week = await asApi(() => planner.week(user, { timeZone: 'UTC' }));
  const schema = await weekSchema();
  assert.equal(schema.safeParse(week).success, true, 'parses');
  assert.equal(week.today, '2026-12-22');
  assert.equal(week.weekStart, '2026-12-20');
  assert.equal(week.plan, 'none');
  assert.equal(week.minutes, null);
  assert.equal(week.dailyTasksGoal, null);
  assert.deepEqual(
    week.days.map((d) => [d.date, d.weekday]),
    weekDates.map((date, i) => [date, [7, 1, 2, 3, 4, 5, 6][i]]),
  );
  for (const day of week.days) {
    assert.equal(day.plannedMinutes, null, day.date);
    assert.equal(day.suggestedMinutes, null, day.date);
    assert.equal(day.streak, 'none', day.date);
  }
});

test('#84c A10: week without a template plans the daily goal every day and carries missed minutes forward', async () => {
  const user = await newUser();
  await goals(user, 40, 2);
  const { planner } = await stores();
  const week = await asApi(() => planner.week(user, { timeZone: 'UTC' }));
  assert.equal(week.plan, 'daily_goal');
  assert.equal(week.minutes, null);
  assert.equal(week.dailyTasksGoal, 2);
  assert.deepEqual(
    week.days.map((d) => d.plannedMinutes),
    Array(7).fill(40),
  );
  // Sun and Mon missed 80 minutes, over the 5 days from today.
  assert.deepEqual(
    week.days.map((d) => d.suggestedMinutes),
    [null, null, 56, 56, 56, 56, 56],
  );
});

test("#84c A10: week with a template reads the learner's focus, completions and streak days, and gives future days 0", async () => {
  const user = await newUser();
  const other = await newUser();
  await goals(user, 40, 3);
  // ISO order: Mon 10, Tue 20, Wed 30, Thu 40, Fri 50, Sat 60, Sun 70.
  await sql(
    "insert into public.study_week_plans (user_id, minutes) values ($1, '{10,20,30,40,50,60,70}')",
    [user],
  );
  await session(user, '2026-12-20T10:00:00.000Z', '2026-12-20T11:05:00.000Z');
  await session(user, '2026-12-13T10:00:00.000Z', '2026-12-13T12:00:00.000Z');
  await complete(user, 'html.lesson-01', '2026-12-21T09:00:00.000Z');
  await complete(user, 'html.lesson-02', '2026-12-22T09:00:00.000Z');
  // A completion stamped later this week still counts nowhere yet.
  await complete(user, 'html.lesson-03', '2026-12-24T09:00:00.000Z');
  await streakDay(user, '2026-12-20', false);
  await streakDay(user, '2026-12-21', true);
  // Another learner's activity never shows.
  await session(other, '2026-12-21T10:00:00.000Z', '2026-12-21T13:00:00.000Z');
  await complete(other, 'html.lesson-04', '2026-12-21T09:00:00.000Z');
  await streakDay(other, '2026-12-22', false);
  const { planner } = await stores();
  const week = await asApi(() => planner.week(user, { timeZone: 'UTC' }));
  assert.equal(week.plan, 'week_plan');
  assert.deepEqual(week.minutes, [10, 20, 30, 40, 50, 60, 70]);
  assert.equal(week.dailyTasksGoal, 3);
  assert.deepEqual(
    week.days.map((d) => d.plannedMinutes),
    [70, 10, 20, 30, 40, 50, 60],
    'Sunday first, read by ISO weekday',
  );
  assert.deepEqual(
    week.days.map((d) => d.focusMinutes),
    [65, 0, 0, 0, 0, 0, 0],
  );
  assert.deepEqual(
    week.days.map((d) => d.completedItems),
    [0, 1, 1, 0, 0, 0, 0],
  );
  assert.deepEqual(
    week.days.map((d) => d.streak),
    ['counted', 'grace', 'none', 'none', 'none', 'none', 'none'],
  );
  // Missed: Sun 70-65 = 5, Mon 10: 15 over Tue..Sat.
  assert.deepEqual(
    week.days.map((d) => d.suggestedMinutes),
    [null, null, 23, 33, 43, 53, 63],
  );
  const schema = await weekSchema();
  assert.equal(schema.safeParse(week).success, true, 'parses');
});

test('#84c A10: week uses the local day of the time zone', async () => {
  const user = await newUser();
  // 23:00 UTC on Saturday 12-19 is 01:00 on Sunday 12-20 in Cairo.
  const { planner } = await stores(new Date('2026-12-19T23:00:00.000Z'));
  const cairo = await asApi(() =>
    planner.week(user, { timeZone: 'Africa/Cairo' }),
  );
  assert.equal(cairo.today, '2026-12-20');
  assert.equal(cairo.weekStart, '2026-12-20');
  const utc = await asApi(() => planner.week(user, { timeZone: 'UTC' }));
  assert.equal(utc.today, '2026-12-19');
  assert.equal(utc.weekStart, '2026-12-13');
});

test('#84c A10: saveWeekPlan upserts the template as the learner, and null deletes it', async () => {
  const user = await newUser();
  const other = await newUser();
  await goals(user, 30, null);
  const { planner } = await stores();
  await asApi(() => planner.saveWeekPlan(user, [5, 10, 15, 20, 25, 30, 35]));
  await asApi(() => planner.saveWeekPlan(other, [0, 0, 0, 0, 0, 0, 60]));
  await asApi(() => planner.saveWeekPlan(user, [60, 60, 60, 60, 60, 0, 0]));
  const stored = await sql(
    'select minutes from public.study_week_plans where user_id = $1',
    [user],
  );
  assert.deepEqual(
    stored.rows.map((r) => (r as { minutes: number[] }).minutes),
    [[60, 60, 60, 60, 60, 0, 0]],
  );
  assert.equal(
    (await asApi(() => planner.week(user, { timeZone: 'UTC' }))).plan,
    'week_plan',
  );
  await asApi(() => planner.saveWeekPlan(user, null));
  const left = await sql(
    'select count(*)::int n from public.study_week_plans where user_id = $1',
    [user],
  );
  assert.equal((left.rows[0] as { n: number }).n, 0);
  assert.equal(
    (await asApi(() => planner.week(user, { timeZone: 'UTC' }))).plan,
    'daily_goal',
  );
  const kept = await sql(
    'select minutes from public.study_week_plans where user_id = $1',
    [other],
  );
  assert.equal(kept.rows.length, 1, "the other learner's plan stays");
});

// --- A10: review schedule ---------------------------------------------------------

const itemsOf = (out: ReviewItem[] | { items: ReviewItem[] }) =>
  Array.isArray(out) ? out : out.items;
const titleOf = (item: ReviewItem, locale: 'ar' | 'en') =>
  item.title ?? (locale === 'ar' ? item.titleAr : item.titleEn);

test('#84c A10: reviewSchedule orders by due date, then newest flag, drops unpublished lessons and gives step 0 due today without a row', async () => {
  const user = await newUser();
  const other = await newUser();
  await note(user, 'html.lesson-01', true, '2026-12-01T10:00:00Z');
  await note(user, 'html.lesson-02', true, '2026-12-05T10:00:00Z');
  await note(user, 'html.lesson-03', true, '2026-11-01T10:00:00Z');
  await note(user, 'html.lesson-04', true, '2026-12-10T10:00:00Z');
  await note(user, 'html.lesson-05', false, '2026-12-10T10:00:00Z');
  await note(user, 'gone.lesson-01', true, '2026-12-11T10:00:00Z');
  await note(other, 'html.lesson-06', true, '2026-12-11T10:00:00Z');
  await sql(
    `insert into public.lesson_review_schedule (user_id, lesson_key, step, due_on, last_reviewed_on)
      values ($1, 'html.lesson-03', 2, '2026-12-20', '2026-12-17'),
             ($1, 'html.lesson-04', 3, '2026-12-30', '2026-12-23')`,
    [user],
  );
  const { planner } = await stores();
  const en = itemsOf(
    await asApi(() => planner.reviewSchedule(user, '2026-12-22', 'en')),
  );
  assert.deepEqual(
    en.map((i) => [i.lessonKey, i.step, i.dueOn, i.lastReviewedOn]),
    [
      ['html.lesson-03', 2, '2026-12-20', '2026-12-17'],
      ['html.lesson-02', 0, '2026-12-22', null],
      ['html.lesson-01', 0, '2026-12-22', null],
      ['html.lesson-04', 3, '2026-12-30', '2026-12-23'],
    ],
  );
  assert.equal(titleOf(en[0], 'en'), 'html.lesson-03');
  const ar = itemsOf(
    await asApi(() => planner.reviewSchedule(user, '2026-12-22', 'ar')),
  );
  assert.equal(titleOf(ar[0], 'ar'), 'عنوان html.lesson-03');
});

test('#84c A10: reviewSchedule returns at most 20 items', async () => {
  const user = await newUser();
  for (const [i, key] of lessons.slice(0, 22).entries())
    await note(
      user,
      key,
      true,
      new Date(Date.UTC(2026, 11, 1, i)).toISOString(),
    );
  const { planner } = await stores();
  const items = itemsOf(
    await asApi(() => planner.reviewSchedule(user, '2026-12-22', 'en')),
  );
  assert.equal(items.length, 20);
  assert.equal(items[0].lessonKey, 'html.lesson-22', 'newest flag first');
});

test('#84c A10: saveReview maps ok, changed, not_flagged and invalid', async () => {
  const user = await newUser();
  await note(user, 'html.lesson-07', true, '2026-12-01T10:00:00Z');
  const { planner } = await stores();
  const save = (
    key: string,
    expectedStep: number,
    newStep: number,
    dueOn: string,
    reviewedOn: string | null,
  ) =>
    asApi(() =>
      planner.saveReview(user, key, {
        expectedStep,
        newStep,
        dueOn,
        reviewedOn,
      }),
    );
  const ok = await save('html.lesson-07', 0, 1, '2026-12-23', '2026-12-22');
  assert.equal(outcomeOf(ok), 'ok');
  assert.deepEqual(typeof ok === 'string' ? null : ok.item, {
    step: 1,
    dueOn: '2026-12-23',
    lastReviewedOn: '2026-12-22',
  });
  const changed = await save('html.lesson-07', 0, 1, '2026-12-24', null);
  assert.equal(outcomeOf(changed), 'changed');
  assert.deepEqual(typeof changed === 'string' ? null : changed.item, {
    step: 1,
    dueOn: '2026-12-23',
    lastReviewedOn: '2026-12-22',
  });
  assert.equal(
    outcomeOf(await save('html.lesson-08', 0, 1, '2026-12-23', null)),
    'not_flagged',
  );
  assert.equal(
    outcomeOf(await save('html.lesson-07', 1, 11, '2026-12-23', null)),
    'invalid',
  );
});

// --- A11: milestones ----------------------------------------------------------------

test('#84c A11: the milestone store records once and lists the learner own rows', async () => {
  const user = await newUser();
  const other = await newUser();
  const { milestones } = await stores();
  await asApi(() => milestones.record(user, [10, 25], 'v1'));
  await asApi(() => milestones.record(user, [], 'v1'));
  await asApi(() => milestones.record(user, [10, 25, 50], 'v2'));
  await asApi(() => milestones.record(other, [10], 'v1'));
  const list = await asApi(() => milestones.list(user));
  const rows = [...list].sort((a, b) => a.threshold - b.threshold);
  assert.deepEqual(
    rows.map((r) => r.threshold),
    [10, 25, 50],
  );
  for (const row of rows)
    assert.ok(
      !Number.isNaN(new Date(row.recordedAt).getTime()),
      `recordedAt ${row.threshold}`,
    );
  const labels = await sql(
    'select threshold, version_label from public.learner_milestones where user_id = $1 order by threshold',
    [user],
  );
  assert.deepEqual(
    labels.rows.map((r) => (r as { version_label: string }).version_label),
    ['v1', 'v1', 'v2'],
    'kept with the version first recorded',
  );
  const stranger = await newUser();
  assert.equal((await asApi(() => milestones.list(stranger))).length, 0);
});
