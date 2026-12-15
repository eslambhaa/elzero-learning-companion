import { z } from 'zod';

// Product analytics (#39, 39a): activation, retention and stage dropout,
// derived on read from records the app already keeps for its own working.
// Nothing new is collected: no event table, column, cookie, client event or
// third-party script. Admin-only SQL functions in `analytics_private` return
// aggregates only, never a user id, with a minimum cell size and staff
// excluded (see docs/architecture.md, "Product analytics").

export const analyticsEventSchema = {
  version: 1,
  // Every event is derived from an existing timestamped record. `dimension`
  // is the only attribute an event may carry: none, or the stage key.
  events: [
    {
      name: 'account_created',
      table: 'public.profiles',
      column: 'created_at',
      dimension: 'none',
      usedBy: ['activation', 'retention'],
    },
    {
      name: 'onboarding_completed',
      table: 'public.user_preferences',
      column: 'onboarding_completed_at',
      dimension: 'none',
      usedBy: ['activation'],
    },
    {
      name: 'lesson_completed',
      table: 'public.lesson_progress',
      column: 'completed_at',
      dimension: 'stage',
      usedBy: ['activation', 'retention', 'stages'],
    },
    {
      name: 'assignment_submitted',
      table: 'public.assignment_submissions',
      column: 'created_at',
      dimension: 'stage',
      usedBy: ['activation', 'retention', 'stages'],
    },
    {
      name: 'placement_started',
      table: 'public.placement_attempts',
      column: 'created_at',
      dimension: 'none',
      usedBy: ['retention'],
    },
    {
      name: 'placement_submitted',
      table: 'public.placement_attempts',
      column: 'submitted_at',
      dimension: 'none',
      usedBy: ['retention'],
    },
    {
      name: 'study_session_started',
      table: 'public.study_sessions',
      column: 'started_at',
      dimension: 'none',
      usedBy: ['retention'],
    },
    {
      name: 'stage_finished_outcome',
      table: 'public.stage_progress',
      column: 'outcome',
      dimension: 'stage',
      usedBy: ['stages'],
    },
  ],
  // Every schema-qualified table or function an analytics_private function
  // body may reference. A test reads each body and fails on anything else.
  allowedSources: [
    'public.profiles',
    'public.user_preferences',
    'public.lesson_progress',
    'public.assignment_submissions',
    'public.placement_attempts',
    'public.study_sessions',
    'public.stage_progress',
    'admin_private.role_grants',
    'admin_private.check_admin',
    'content_admin.grants',
    'manual_review_private.reviewers',
    // Published content only: the stage key and titles of each stage.
    'public.stage_versions',
    'progress_read.version_structure',
    'analytics_private.staff',
    'analytics_private.learners',
    'analytics_private.activity',
    'analytics_private.check_args',
    'analytics_private.cell',
    'analytics_private.rate',
    'analytics_private.shown_total',
  ],
} as const satisfies {
  version: number;
  events: readonly {
    name: string;
    table: string;
    column: string;
    dimension: 'none' | 'stage';
    usedBy: readonly ('activation' | 'retention' | 'stages')[];
  }[];
  allowedSources: readonly string[];
};
export type AnalyticsEventSchema = typeof analyticsEventSchema;

// Sources no analytics function may read or name: learner-typed text, scores,
// identity and contact data, and private settings.
export const analyticsForbiddenSources = [
  'lesson_notes',
  'lesson_note_revisions',
  'code_drafts',
  'placement_private.attempt_answers',
  'assignment_submissions.github_url',
  'theory_score',
  'practical_score',
  'certificates.printed_name',
  'certificate_public_links',
  'notifications.payload',
  'public_aliases',
  'reports',
  'reports.details',
  'audit_events',
  'audit_events.reason',
  'auth.users',
  'study_sessions.segments',
  'user_preferences.time_zone',
];

// Change a value only together with a new version. The SQL floor on minCell
// stays whatever this says.
export const analyticsConfig = {
  version: 1,
  minCell: 5,
  inactiveDays: 14,
  defaultWeeks: 12,
  maxWeeks: 26,
  retentionOffsets: [1, 2, 4, 8],
  activationHours: 168,
} as const;
export type AnalyticsConfig = typeof analyticsConfig;

export const analyticsQuerySchema = z
  .object({
    weeks: z
      .string()
      .regex(/^[0-9]{1,2}$/)
      .transform(Number)
      .pipe(z.number().int().min(1).max(analyticsConfig.maxWeeks))
      .optional(),
  })
  .strict()
  .transform((query) => ({
    weeks: query.weeks ?? analyticsConfig.defaultWeeks,
  }));
export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;

// A count is 0 or at least the minimum cell size, or suppressed.
export const analyticsCellSchema = z.union([
  z
    .object({
      value: z
        .number()
        .int()
        .refine((n) => n === 0 || n >= analyticsConfig.minCell),
      suppressed: z.literal(false),
    })
    .strict(),
  z.object({ value: z.null(), suppressed: z.literal(true) }).strict(),
]);
export type AnalyticsCell = z.infer<typeof analyticsCellSchema>;

export const analyticsRateSchema = z.number().min(0).max(1).nullable();

const weekStartSchema = z
  .string()
  .regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/)
  .date();

const funnelShape = {
  signedUp: analyticsCellSchema,
  onboardingCompleted: analyticsCellSchema,
  anyLearningAction: analyticsCellSchema,
  // null while the cohort's 7 days have not all passed.
  activated: analyticsCellSchema.nullable(),
  activationRate: analyticsRateSchema,
};
export const analyticsFunnelSchema = z.object(funnelShape).strict();
export type AnalyticsFunnel = z.infer<typeof analyticsFunnelSchema>;

const stageKeySchema = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[a-z0-9]+([._-][a-z0-9]+)*$/)
  .refine(
    (key) =>
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(
        key,
      ),
  );

export const analyticsResponseSchema = z
  .object({
    eventSchemaVersion: z.literal(analyticsEventSchema.version),
    generatedAt: z.string().datetime(),
    minCell: z.literal(analyticsConfig.minCell),
    inactiveDays: z.number().int().min(7).max(90),
    activation: z
      .object({
        total: analyticsFunnelSchema,
        cohorts: z
          .array(
            z.object({ weekStart: weekStartSchema, ...funnelShape }).strict(),
          )
          .max(analyticsConfig.maxWeeks),
      })
      .strict(),
    retention: z
      .object({
        cohorts: z
          .array(
            z
              .object({
                weekStart: weekStartSchema,
                size: analyticsCellSchema,
                weeks: z
                  .array(
                    z
                      .object({
                        offset: z.union([
                          z.literal(1),
                          z.literal(2),
                          z.literal(4),
                          z.literal(8),
                        ]),
                        retained: analyticsCellSchema.nullable(),
                        rate: analyticsRateSchema,
                      })
                      .strict(),
                  )
                  .max(analyticsConfig.retentionOffsets.length),
              })
              .strict(),
          )
          .max(analyticsConfig.maxWeeks),
      })
      .strict(),
    version: z
      .object({ label: z.string().min(1).max(100) })
      .strict()
      .nullable(),
    stages: z
      .array(
        z
          .object({
            key: stageKeySchema,
            titleAr: z.string().min(1).max(300).nullable(),
            titleEn: z.string().min(1).max(300).nullable(),
            reached: analyticsCellSchema,
            finished: analyticsCellSchema,
            inProgress: analyticsCellSchema,
            dropped: analyticsCellSchema,
            dropoutRate: analyticsRateSchema,
          })
          .strict(),
      )
      .max(1000),
    excludedOtherVersion: analyticsCellSchema,
  })
  .strict();
export type AnalyticsResponse = z.infer<typeof analyticsResponseSchema>;
