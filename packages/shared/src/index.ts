import { z } from 'zod';
import { contentKeySchema } from './content-registry.js';
import { lessonInstanceSchema, lessonSelfReportSchema } from './lesson.js';
import { timeZoneSchema } from './time-zone.js';
export const healthResponseSchema = z.object({ status: z.literal('ok') });
export type HealthResponse = z.infer<typeof healthResponseSchema>;
// GET /health/db (#42 42c): only a status, never a detail of the failure.
export const dbHealthResponseSchema = z
  .object({ status: z.enum(['ok', 'unavailable', 'rate_limited']) })
  .strict();
export type DbHealthResponse = z.infer<typeof dbHealthResponseSchema>;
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
// Defined in its own module so streak.ts can use it without importing this
// barrel (which would make an import cycle).
export { timeZoneSchema, type TimeZone } from './time-zone.js';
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
// Self-reported lesson completion, written by lesson key. The server labels
// every record as a self-report that nobody verified; a response claiming
// otherwise is invalid. Only a locked stage is refused, so the stage is
// available or not yet reviewed (unknown).
export const idempotencyKeySchema = z
  .string()
  .min(8)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/);
// `instance` is the one the lesson read gave (#187 item 3). When it is not
// the published item's any more, the write is refused; without it, the write
// is as before, so an older web keeps working.
export const lessonProgressPutSchema = z
  .object({
    status: z.literal('completed'),
    instance: lessonInstanceSchema.optional(),
  })
  .strict();
export type LessonProgressPut = z.infer<typeof lessonProgressPutSchema>;
export const lessonProgressResponseSchema = z
  .object({
    lessonKey: contentKeySchema,
    progress: lessonSelfReportSchema,
    stageAccess: z.object({ state: z.enum(['available', 'unknown']) }).strict(),
  })
  .strict();
export type LessonProgressResponse = z.infer<
  typeof lessonProgressResponseSchema
>;
export * from './content-registry.js';
export * from './content-inventory.js';

export * from './prerequisite-graph.js';

export const roadmapTrackKeySchema = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[a-z0-9]+([._-][a-z0-9]+)*$/);
const httpsUrl = z
  .string()
  .max(2048)
  .url()
  .refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password;
    } catch {
      return false;
    }
  });
const quizEvidence = {
  sourceUrl: httpsUrl,
  sourceName: z.string().trim().min(1).max(200),
  retrievedOn: z.string().date(),
};
export const quizAvailabilitySchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('unknown') }).strict(),
  z.object({ state: z.literal('absent'), ...quizEvidence }).strict(),
  z
    .object({
      state: z.literal('available'),
      ...quizEvidence,
      quizUrl: httpsUrl,
    })
    .strict(),
]);
export const roadmapResponseSchema = z
  .object({
    version: z
      .object({ label: z.string().min(1).max(100) })
      .strict()
      .nullable(),
    stages: z
      .array(
        z
          .object({
            key: roadmapTrackKeySchema,
            position: z.number().int().positive(),
            titleAr: z.string().min(1).max(300).nullable(),
            titleEn: z.string().min(1).max(300).nullable(),
            quiz: quizAvailabilitySchema,
            access: z.discriminatedUnion('state', [
              z.object({ state: z.literal('unknown') }).strict(),
              z
                .object({
                  state: z.literal('locked'),
                  preview: z.string().min(1).max(2000),
                })
                .strict(),
            ]),
          })
          .strict()
          .refine((stage) => stage.titleAr !== null || stage.titleEn !== null),
      )
      .max(1000),
  })
  .strict()
  .refine((value) => value.version !== null || value.stages.length === 0);
export type RoadmapResponse = z.infer<typeof roadmapResponseSchema>;

export * from './content-admin.js';
export * from './release-history.js';
export * from './lesson.js';
export * from './assignment.js';
export * from './assignment-results.js';
export * from './lesson-notes.js';
export * from './code-drafts.js';
export * from './progress.js';
export * from './placement.js';
export * from './study-timer.js';
export * from './grading-limits.js';
export * from './grading.js';
export * from './assignment-checks.js';
export * from './assignment-tasks.js';
export * from './manual-review.js';
export * from './local-day.js';
export * from './habits.js';
export * from './streak.js';
export * from './rewards.js';
export * from './community.js';
export * from './showcase.js';
export * from './challenges.js';
export * from './certificates.js';
export * from './admin-roles.js';
export * from './admin-actions.js';
export * from './review-queue.js';
export * from './notifications.js';
export * from './analytics.js';
export * from './planner.js';
