import { sql } from 'drizzle-orm';
import {
  addDays,
  habitsConfig,
  isoWeekday,
  localDay,
  localMidnight,
  rebalanceWeek,
  resolveTimeZone,
  weekDates,
  weekPlanConfig,
  type PlannerDay,
  type WeekResponse,
} from '@elzero/shared';
import {
  createPreferenceStore,
  type Database,
  type UserTransaction,
} from './index.js';
import { studyMinutes } from './study-sessions.js';

export type PlannerReviewItem = {
  lessonKey: string;
  title: string;
  step: number;
  dueOn: string;
  lastReviewedOn: string | null;
};
export type PlannerReviewState = {
  step: number;
  dueOn: string | null;
  lastReviewedOn: string | null;
};
export type PlannerReviewSave = {
  expectedStep: number;
  newStep: number;
  dueOn: string;
  reviewedOn: string | null;
};
export type PlannerReviewResult =
  | { outcome: 'ok'; item: PlannerReviewState & { dueOn: string } }
  | { outcome: 'changed'; item: PlannerReviewState }
  | { outcome: 'not_flagged' }
  | { outcome: 'invalid' };

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const isoDate = /^\d{4}-\d{2}-\d{2}$/;

function checkUser(userId: unknown) {
  if (typeof userId !== 'string' || !uuid.test(userId))
    throw new Error('Invalid learner id.');
}

async function asLearner(tx: UserTransaction, userId: string) {
  const claims = JSON.stringify({ sub: userId, role: 'authenticated' });
  await tx.execute(sql`set local role authenticated`);
  await tx.execute(
    sql`select set_config('request.jwt.claims', ${claims}, true)`,
  );
}

// Lessons self-reported and assignments first submitted inside the bounds,
// read as the learner under RLS: the same count as the weekly summary.
async function completions(
  tx: UserTransaction,
  userId: string,
  fromMs: number,
  toMs: number,
) {
  const from = new Date(fromMs).toISOString();
  const to = new Date(toMs).toISOString();
  const [row] = await tx
    .select({
      items: sql<number>`(
        select count(*) from public.lesson_progress p
        where p.user_id = ${userId}
          and p.completed_at >= ${from}::timestamptz
          and p.completed_at < ${to}::timestamptz
      ) + (
        select count(*) from (
          select min(s.created_at) as first_at
          from public.assignment_submissions s
          where s.user_id = ${userId}
          group by s.content_item_id, s.content_version_id
        ) f
        where f.first_at >= ${from}::timestamptz
          and f.first_at < ${to}::timestamptz
      )`,
    })
    .from(sql`(select 1) as one`);
  return Number(row?.items ?? 0);
}

const reviewState = (value: unknown): PlannerReviewState => {
  const item = (value ?? {}) as Record<string, unknown>;
  const day = (v: unknown) =>
    typeof v === 'string' && isoDate.test(v) ? v : null;
  return {
    step: Number(item.step ?? 0),
    dueOn: day(item.dueOn),
    lastReviewedOn: day(item.lastReviewedOn),
  };
};

function isInvalidReview(error: unknown) {
  for (let e: unknown = error; e instanceof Error; e = e.cause)
    if (e.message.includes('invalid review request')) return true;
  return false;
}

// The planner's week, spaced-review schedule and their writes (#84c). The
// server supplies the verified learner id. Learner rows are read and the week
// plan is written only as that learner, so RLS limits them to the caller;
// review dates are written only through planner_private as the API role.
export function createPlannerStore(
  db: Database,
  { now = () => new Date() }: { now?: () => Date } = {},
) {
  const preferences = createPreferenceStore(db);
  return {
    async week(
      userId: string,
      { timeZone }: { timeZone: string | null | undefined },
    ): Promise<WeekResponse> {
      checkUser(userId);
      const zone = resolveTimeZone(timeZone);
      const nowMs = now().getTime();
      const today = localDay(zone, nowMs).date;
      const dates = weekDates(today, weekPlanConfig.startsOn);
      const todayIndex = dates.indexOf(today);
      const saved = await preferences.get(userId);
      return db.transaction(
        async (tx) => {
          await asLearner(tx, userId);
          const [plan] = await tx
            .select({ minutes: sql<number[]>`minutes` })
            .from(sql`public.study_week_plans`)
            .where(sql`user_id = ${userId}`);
          const streakRows = await tx
            .select({
              date: sql<string>`to_char(attributed_date, 'YYYY-MM-DD')`,
              grace: sql<boolean>`grace`,
            })
            .from(sql`public.streak_days`)
            .where(
              sql`user_id = ${userId} and attributed_date >= ${dates[0]}::date and attributed_date <= ${dates[6]}::date`,
            );
          const streak = new Map(streakRows.map((r) => [r.date, r.grace]));
          const minutes = plan?.minutes ? plan.minutes.map(Number) : null;
          const goal = saved?.dailyMinutesGoal ?? null;
          const kind: WeekResponse['plan'] = minutes
            ? 'week_plan'
            : goal !== null
              ? 'daily_goal'
              : 'none';
          const days: Omit<PlannerDay, 'suggestedMinutes'>[] = [];
          for (const [index, date] of dates.entries()) {
            const weekday = isoWeekday(date);
            const plannedMinutes = minutes
              ? minutes[weekday - 1]!
              : (goal ?? null);
            let focusMinutes = 0;
            let completedItems = 0;
            if (index <= todayIndex) {
              const bounds = {
                startMs: localMidnight(zone, date),
                endMs: localMidnight(zone, addDays(date, 1)),
              };
              focusMinutes = await studyMinutes(tx, userId, bounds, nowMs);
              completedItems = await completions(
                tx,
                userId,
                bounds.startMs,
                bounds.endMs,
              );
            }
            const graced = streak.get(date);
            days.push({
              date,
              weekday,
              plannedMinutes,
              focusMinutes,
              completedItems,
              streak:
                graced === undefined ? 'none' : graced ? 'grace' : 'counted',
            });
          }
          const suggested = rebalanceWeek(
            days.map((d) => ({
              planned: d.plannedMinutes,
              focus: d.focusMinutes,
            })),
            todayIndex,
          );
          return {
            configVersion: weekPlanConfig.version,
            today,
            weekStart: dates[0]!,
            plan: kind,
            minutes,
            dailyTasksGoal: saved?.dailyTasksGoal ?? null,
            days: days.map((d, i) => ({
              ...d,
              suggestedMinutes: suggested[i] ?? null,
            })),
          };
        },
        { isolationLevel: 'repeatable read' },
      );
    },
    // Upserts the learner's template, or deletes it for null (every day then
    // follows the daily goal).
    async saveWeekPlan(userId: string, minutes: number[] | null) {
      checkUser(userId);
      await db.transaction(async (tx) => {
        await asLearner(tx, userId);
        if (minutes === null) {
          await tx.execute(
            sql`delete from public.study_week_plans where user_id = ${userId}`,
          );
          return;
        }
        const value = `{${minutes.map((m) => String(Math.trunc(m))).join(',')}}`;
        await tx.execute(
          sql`insert into public.study_week_plans (user_id, minutes)
            values (${userId}, ${value}::integer[])
            on conflict (user_id) do update
              set minutes = excluded.minutes, updated_at = now()`,
        );
      });
    },
    // Flagged lessons with their schedule, the earliest due first (a lesson
    // with no schedule row is due today at step 0), then the newest flag.
    // Lessons no longer in the published version are left out.
    async reviewSchedule(
      userId: string,
      today: string,
      locale: 'ar' | 'en',
    ): Promise<PlannerReviewItem[]> {
      checkUser(userId);
      if (!isoDate.test(today)) throw new Error('Invalid date.');
      return db.transaction(async (tx) => {
        await asLearner(tx, userId);
        const flagged = await tx
          .select({
            lessonKey: sql<string>`n.lesson_key`,
            step: sql<number | null>`s.step`,
            dueOn: sql<string | null>`to_char(s.due_on, 'YYYY-MM-DD')`,
            lastReviewedOn: sql<
              string | null
            >`to_char(s.last_reviewed_on, 'YYYY-MM-DD')`,
          })
          .from(
            sql`public.lesson_notes n left join public.lesson_review_schedule s
              on s.user_id = n.user_id and s.lesson_key = n.lesson_key`,
          )
          .where(sql`n.user_id = ${userId} and n.review_later`)
          .orderBy(
            sql`coalesce(s.due_on, ${today}::date), n.updated_at desc, n.lesson_key`,
          )
          .limit(habitsConfig.reviewQueueLimit);
        await tx.execute(sql`reset role`);
        const items: PlannerReviewItem[] = [];
        for (const row of flagged) {
          const [read] = await tx
            .select({
              result: sql<{
                lesson: { titleAr: string | null; titleEn: string | null };
              } | null>`result`,
            })
            .from(sql`lesson_read.get_lesson(${row.lessonKey}) as result`);
          const lesson = read?.result?.lesson;
          if (!lesson) continue;
          const title =
            locale === 'ar'
              ? (lesson.titleAr ?? lesson.titleEn)
              : (lesson.titleEn ?? lesson.titleAr);
          if (!title) continue;
          items.push({
            lessonKey: row.lessonKey,
            title,
            step: row.step === null ? 0 : Number(row.step),
            dueOn: row.dueOn ?? today,
            lastReviewedOn: row.lastReviewedOn,
          });
        }
        return items;
      });
    },
    // Moves one review through planner_private.save_review, as the API role.
    async saveReview(
      userId: string,
      lessonKey: string,
      { expectedStep, newStep, dueOn, reviewedOn }: PlannerReviewSave,
    ): Promise<PlannerReviewResult> {
      checkUser(userId);
      let result: unknown;
      try {
        const [row] = await db
          .select({ result: sql<unknown>`result` })
          .from(
            sql`planner_private.save_review(${userId}::uuid, ${lessonKey}::text, ${expectedStep}::integer, ${newStep}::integer, ${dueOn}::date, ${reviewedOn}::date) as result`,
          );
        result = row?.result;
      } catch (error) {
        if (isInvalidReview(error)) return { outcome: 'invalid' };
        throw error;
      }
      const value = (
        typeof result === 'string' ? JSON.parse(result) : result
      ) as { outcome?: unknown; item?: unknown } | null;
      switch (value?.outcome) {
        case 'not_flagged':
          return { outcome: 'not_flagged' };
        case 'changed':
          return { outcome: 'changed', item: reviewState(value.item) };
        case 'ok': {
          const item = reviewState(value.item);
          if (item.dueOn === null) throw new Error('Invalid review record.');
          return { outcome: 'ok', item: { ...item, dueOn: item.dueOn } };
        }
        default:
          throw new Error('Invalid review record.');
      }
    },
  };
}
export type PlannerStore = ReturnType<typeof createPlannerStore>;
