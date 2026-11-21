import { z } from 'zod';
export const healthResponseSchema = z.object({ status: z.literal('ok') });
export type HealthResponse = z.infer<typeof healthResponseSchema>;
export const problemDetailsSchema = z.object({
  code: z.string(),
  message: z.string(),
  requestId: z.string(),
  details: z.unknown().optional(),
});
export type ProblemDetails = z.infer<typeof problemDetailsSchema>;
export const userIdSchema = z.string().uuid();
export const meResponseSchema = z.object({
  id: userIdSchema,
  profile: z.object({
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  }),
});
export type MeResponse = z.infer<typeof meResponseSchema>;
export const localeSchema = z.enum(['ar', 'en']);
export type Locale = z.infer<typeof localeSchema>;
export const themeSchema = z.enum(['light', 'dark']);
export type Theme = z.infer<typeof themeSchema>;
// IANA zone names start with a letter; this rejects UTC-offset forms such as
// +02:00, which Intl also accepts.
export const timeZoneSchema = z
  .string()
  .min(1)
  .max(64)
  .refine((value) => {
    if (!/^[A-Za-z]/.test(value)) return false;
    try {
      new Intl.DateTimeFormat('en', { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }, 'Invalid time zone');
export type TimeZone = z.infer<typeof timeZoneSchema>;
// Provisional bounds: the PRD treats goal values as a tunable assumption, so
// these are deliberately wide and await owner review. There is no default or
// recommended goal.
export const DAILY_MINUTES_GOAL_MIN = 5;
export const DAILY_MINUTES_GOAL_MAX = 480;
export const DAILY_TASKS_GOAL_MIN = 1;
export const DAILY_TASKS_GOAL_MAX = 20;
export const dailyMinutesGoalSchema = z
  .number()
  .int()
  .min(DAILY_MINUTES_GOAL_MIN)
  .max(DAILY_MINUTES_GOAL_MAX);
export type DailyMinutesGoal = z.infer<typeof dailyMinutesGoalSchema>;
export const dailyTasksGoalSchema = z
  .number()
  .int()
  .min(DAILY_TASKS_GOAL_MIN)
  .max(DAILY_TASKS_GOAL_MAX);
export type DailyTasksGoal = z.infer<typeof dailyTasksGoalSchema>;
// Stored values match the database constraints rather than the provisional
// bounds, so tightening a bound later never breaks reading saved goals.
export const preferencesResponseSchema = z.object({
  locale: localeSchema.nullable(),
  theme: themeSchema.nullable(),
  timeZone: z.string().min(1).max(64).nullable(),
  dailyMinutesGoal: z.number().int().positive().nullable(),
  dailyTasksGoal: z.number().int().positive().nullable(),
  onboardingCompletedAt: z.string().datetime().nullable(),
});
export type PreferencesResponse = z.infer<typeof preferencesResponseSchema>;
export const preferencesPatchSchema = z
  .object({
    locale: localeSchema.optional(),
    theme: themeSchema.optional(),
    timeZone: timeZoneSchema.optional(),
    dailyMinutesGoal: dailyMinutesGoalSchema.optional(),
    dailyTasksGoal: dailyTasksGoalSchema.optional(),
    completeOnboarding: z.literal(true).optional(),
  })
  .strict()
  .refine((patch) => Object.keys(patch).length > 0, 'Empty patch');
export type PreferencesPatch = z.infer<typeof preferencesPatchSchema>;
export * from './content-registry.js';
export * from './content-inventory.js';

export * from './prerequisite-graph.js';
