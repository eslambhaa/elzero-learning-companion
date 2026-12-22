import { z } from 'zod';
import { contentKeySchema } from './content-registry.js';
import { habitsConfig } from './habits.js';
import { addDays } from './streak.js';

// Planner week schedule, spaced review and milestone badges (#84c). Change a
// value only with a new version.
export const weekPlanConfig = {
  version: 1,
  // The week starts on Sunday (0), as in the design. Stored minutes are
  // indexed by ISO weekday, so changing this never moves saved data.
  startsOn: 0,
  maxDayMinutes: 480,
  minuteStep: 5,
} as const;

export const reviewScheduleConfig = {
  version: 1,
  // Days until the next review after steps 1 to 5; step 5 then repeats.
  intervalsDays: [1, 3, 7, 14, 30],
  rescheduleMaxDays: 90,
  maxStep: 10,
} as const;

export const milestoneBadgeConfig = {
  version: 1,
  thresholds: [10, 25, 50, 100],
  streakDays: 7,
} as const;

export type MilestoneThreshold =
  (typeof milestoneBadgeConfig.thresholds)[number];

// ISO weekday of a 'YYYY-MM-DD' date, from its UTC parts: Monday 1, Sunday 7.
export function isoWeekday(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  const day = new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
  return day === 0 ? 7 : day;
}

// The 7 dates of the week that starts (startsOn: 0 Sunday to 6 Saturday) on
// or before today.
export function weekDates(today: string, startsOn: number): string[] {
  const jsDay = isoWeekday(today) % 7;
  const back = (jsDay - startsOn + 7) % 7;
  const start = addDays(today, -back);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

// The next step and due date after a review. Past the last interval the step
// stays there and the last interval repeats.
export function nextReview(step: number, today: string) {
  const intervals = reviewScheduleConfig.intervalsDays;
  const next = Math.min(Math.max(0, step) + 1, intervals.length);
  return { step: next, dueOn: addDays(today, intervals[next - 1]!) };
}

export function milestonesReached(percent: number | null): number[] {
  if (percent === null || !Number.isFinite(percent)) return [];
  return milestoneBadgeConfig.thresholds.filter(
    (threshold) => threshold <= percent,
  );
}

export type RebalanceDay = { planned: number | null; focus: number };

// Read-time carry-over (D3): minutes planned on earlier days and not studied
// go evenly to today and the later days with a plan above 0, remainder to the
// earliest, each day capped. Past days have no suggestion.
export function rebalanceWeek(
  days: RebalanceDay[],
  todayIndex: number,
): (number | null)[] {
  let missed = 0;
  for (let i = 0; i < Math.min(todayIndex, days.length); i++) {
    const { planned, focus } = days[i]!;
    if (planned !== null) missed += Math.max(0, planned - Math.max(0, focus));
  }
  const targets: number[] = [];
  for (let i = Math.max(0, todayIndex); i < days.length; i++)
    if ((days[i]!.planned ?? 0) > 0) targets.push(i);
  return days.map(({ planned }, i) => {
    if (i < todayIndex) return null;
    const at = targets.indexOf(i);
    if (at === -1) return planned;
    const share =
      Math.floor(missed / targets.length) +
      (at < missed % targets.length ? 1 : 0);
    return Math.min(weekPlanConfig.maxDayMinutes, planned! + share);
  });
}

// A YYYY-MM-DD string that names a real calendar day: 2027-02-30 or
// 2026-12-32 would pass the pattern but fail the database's ::date cast.
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const [y, m, d] = value.split('-').map(Number) as [number, number, number];
    const at = new Date(Date.UTC(y, m - 1, d));
    return (
      at.getUTCFullYear() === y &&
      at.getUTCMonth() === m - 1 &&
      at.getUTCDate() === d
    );
  }, 'Invalid date');
const count = z.number().int().nonnegative();
const step = z.number().int().min(0).max(reviewScheduleConfig.maxStep);
const dayMinutes = z
  .number()
  .int()
  .min(0)
  .max(weekPlanConfig.maxDayMinutes)
  .multipleOf(weekPlanConfig.minuteStep);

export const weekPlanPutSchema = z
  .object({ minutes: z.array(dayMinutes).length(7).nullable() })
  .strict();
export type WeekPlanPut = z.infer<typeof weekPlanPutSchema>;

export const plannerDaySchema = z
  .object({
    date: isoDate,
    weekday: z.number().int().min(1).max(7),
    plannedMinutes: count.nullable(),
    suggestedMinutes: count.nullable(),
    // An estimate from the focus timer, never evidence.
    focusMinutes: count,
    completedItems: count,
    streak: z.enum(['counted', 'grace', 'none']),
  })
  .strict();
export type PlannerDay = z.infer<typeof plannerDaySchema>;

export const weekResponseSchema = z
  .object({
    configVersion: z.number().int().positive(),
    today: isoDate,
    weekStart: isoDate,
    plan: z.enum(['week_plan', 'daily_goal', 'none']),
    // ISO order: minutes[0] is Monday, minutes[6] Sunday.
    minutes: z.array(count).length(7).nullable(),
    dailyTasksGoal: z.number().int().positive().nullable(),
    days: z.array(plannerDaySchema).length(7),
  })
  .strict();
export type WeekResponse = z.infer<typeof weekResponseSchema>;

export const reviewScheduleItemSchema = z
  .object({
    step,
    dueOn: isoDate,
    lastReviewedOn: isoDate.nullable(),
  })
  .strict();

export const reviewScheduleResponseSchema = z
  .object({
    configVersion: z.number().int().positive(),
    today: isoDate,
    items: z
      .array(
        z
          .object({
            lessonKey: contentKeySchema,
            title: z.string().min(1).max(300),
            step,
            dueOn: isoDate,
            lastReviewedOn: isoDate.nullable(),
          })
          .strict(),
      )
      .max(habitsConfig.reviewQueueLimit),
  })
  .strict();
export type ReviewScheduleResponse = z.infer<
  typeof reviewScheduleResponseSchema
>;

export const reviewActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('reviewed'), step }).strict(),
  z.object({ action: z.literal('reschedule'), step, dueOn: isoDate }).strict(),
]);
export type ReviewAction = z.infer<typeof reviewActionSchema>;

export const reviewItemResponseSchema = z
  .object({
    today: isoDate,
    item: z
      .object({
        lessonKey: contentKeySchema,
        step,
        dueOn: isoDate,
        lastReviewedOn: isoDate.nullable(),
      })
      .strict(),
  })
  .strict();
export type ReviewItemResponse = z.infer<typeof reviewItemResponseSchema>;

const milestone = (threshold: MilestoneThreshold) =>
  z
    .object({
      threshold: z.literal(threshold),
      recordedAt: z.string().datetime().nullable(),
    })
    .strict();

// Badges give no XP (PRD section 8), so the contract has no XP field.
export const milestonesResponseSchema = z
  .object({
    configVersion: z.number().int().positive(),
    milestones: z.tuple([
      milestone(10),
      milestone(25),
      milestone(50),
      milestone(100),
    ]),
    streak: z
      .object({
        days: z.literal(milestoneBadgeConfig.streakDays),
        earned: z.boolean(),
      })
      .strict()
      .nullable(),
  })
  .strict();
export type MilestonesResponse = z.infer<typeof milestonesResponseSchema>;
