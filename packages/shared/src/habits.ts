import { z } from 'zod';
import { contentKeySchema } from './content-registry.js';
import { localDay } from './local-day.js';

// Return-flow rules: review queue, ETA, weekly summary and the suggested
// plan. Everything is derived from existing data and nothing is stored.
// Change a value only with a new version.
export const habitsConfig = {
  version: 1,
  // The ETA pace is the average completed items per week over this window.
  paceWindowWeeks: 4,
  // The ETA stays hidden until this many weeks of the window have completions.
  etaMinWeeks: 2,
  // A learner away this many days or more sees the return flow.
  returnThresholdDays: 3,
  weeklySummaryDays: 7,
  reviewQueueLimit: 20,
  // Planned tasks when the learner has no daily tasks goal.
  planDefaultItems: 3,
  // Suggested minutes per task when the learner has no daily minutes goal.
  planDefaultItemMinutes: 20,
} as const;

const dayMs = 86_400_000;

export type Eta =
  | { status: 'ok'; pacePerWeek: number; weeksRemaining: number }
  | { status: 'insufficient_data' };

// Remaining required items (each weighs 1) over the average completed per
// week. Study timer minutes never feed it.
export function computeEta({
  remainingRequired,
  completedPerWeek,
}: {
  remainingRequired: number;
  completedPerWeek: number[];
}): Eta {
  const window = completedPerWeek.slice(-habitsConfig.paceWindowWeeks);
  const activeWeeks = window.filter((count) => count > 0).length;
  const total = window.reduce((sum, count) => sum + Math.max(0, count), 0);
  const pacePerWeek = total / habitsConfig.paceWindowWeeks;
  if (activeWeeks < habitsConfig.etaMinWeeks || pacePerWeek <= 0)
    return { status: 'insufficient_data' };
  return {
    status: 'ok',
    pacePerWeek,
    weeksRemaining: Math.ceil(Math.max(0, remainingRequired) / pacePerWeek),
  };
}

// No recorded activity is a new learner, not a returning one.
export function isReturningLearner({
  lastActiveAtMs,
  nowMs,
}: {
  lastActiveAtMs: number | null;
  nowMs: number;
}): boolean {
  if (lastActiveAtMs === null) return false;
  return nowMs - lastActiveAtMs >= habitsConfig.returnThresholdDays * dayMs;
}

// The last 7 days up to the end of the learner's local today.
export function weeklyWindow({
  nowMs,
  timeZone,
}: {
  nowMs: number;
  timeZone: string;
}) {
  const { endMs } = localDay(timeZone, nowMs);
  return { startMs: endMs - habitsConfig.weeklySummaryDays * dayMs, endMs };
}

export type PlanCourse = {
  key: string;
  remaining: number;
  titleAr: string | null;
  titleEn: string | null;
};

// A read-only suggestion at course level: the daily tasks goal is spread over
// the open courses in Roadmap order, and the daily minutes goal is split
// evenly across the planned tasks.
export function buildPlan({
  courses,
  tasksGoal,
  minutesGoal,
}: {
  courses: PlanCourse[];
  tasksGoal: number | null;
  minutesGoal: number | null;
}) {
  const planned = Math.max(1, tasksGoal ?? habitsConfig.planDefaultItems);
  const perTask =
    minutesGoal === null
      ? habitsConfig.planDefaultItemMinutes
      : Math.max(1, Math.floor(minutesGoal / planned));
  let left = planned;
  const items: PlanItem[] = [];
  for (const course of courses) {
    if (left === 0) break;
    if (course.remaining <= 0) continue;
    const tasks = Math.min(course.remaining, left);
    left -= tasks;
    items.push({
      key: course.key,
      minutes: tasks * perTask,
      tasks,
      remaining: course.remaining,
      titleAr: course.titleAr,
      titleEn: course.titleEn,
    });
  }
  return items;
}

const count = z.number().int().nonnegative();
const title = z.string().min(1).max(300).nullable();

export const etaResponseSchema = z.discriminatedUnion('status', [
  z
    .object({
      status: z.literal('ok'),
      pacePerWeek: z.number().positive(),
      weeksRemaining: count,
    })
    .strict(),
  z.object({ status: z.literal('insufficient_data') }).strict(),
]);
export type EtaResponse = z.infer<typeof etaResponseSchema>;

// Lessons the learner flagged for review, newest flag first. The title is in
// the learner's language when available.
export const reviewQueueResponseSchema = z
  .object({
    items: z
      .array(
        z
          .object({
            lessonKey: contentKeySchema,
            title: z.string().min(1).max(300),
            updatedAt: z.string().datetime(),
          })
          .strict(),
      )
      .max(habitsConfig.reviewQueueLimit),
  })
  .strict();
export type ReviewQueueResponse = z.infer<typeof reviewQueueResponseSchema>;

// `streak` comes from the same rules as GET /v1/streak; it is null (or absent
// from an older API) when it cannot be read.
export const weeklySummaryResponseSchema = z
  .object({
    completedItems: count,
    // An estimate from the focus timer, never evidence.
    timerMinutes: count,
    streak: z
      .object({ current: count, longest: count })
      .strict()
      .nullable()
      .optional(),
    // Completions by evidence kind, kept apart (PRD F31).
    evidence: z.record(z.string().min(1).max(40), count),
    from: z.string().datetime(),
    to: z.string().datetime(),
    returning: z.boolean().optional(),
  })
  .strict();
export type WeeklySummaryResponse = z.infer<typeof weeklySummaryResponseSchema>;

const planItemSchema = z
  .object({
    // A course key: the plan works at course level (no per-item read path).
    key: contentKeySchema,
    // Suggested, never measured.
    minutes: z.number().int().positive(),
    tasks: z.number().int().positive().optional(),
    remaining: count.optional(),
    titleAr: title.optional(),
    titleEn: title.optional(),
  })
  .strict();
export type PlanItem = z.infer<typeof planItemSchema>;
export const planResponseSchema = z
  .object({ items: z.array(planItemSchema).max(100) })
  .strict();
export type PlanResponse = z.infer<typeof planResponseSchema>;
