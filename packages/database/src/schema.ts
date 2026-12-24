import { sql } from 'drizzle-orm';
import {
  boolean,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgSchema,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

// Managed by Supabase Auth; declared only so profiles can reference it.
const authUsers = pgSchema('auth').table('users', {
  id: uuid('id').primaryKey(),
});

export const profiles = pgTable('profiles', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => authUsers.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const userPreferences = pgTable('user_preferences', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => authUsers.id, { onDelete: 'cascade' }),
  locale: text('locale', { enum: ['ar', 'en'] }),
  theme: text('theme', { enum: ['light', 'dark'] }),
  timeZone: text('time_zone'),
  dailyMinutesGoal: integer('daily_minutes_goal'),
  dailyTasksGoal: integer('daily_tasks_goal'),
  onboardingCompletedAt: timestamp('onboarding_completed_at', {
    withTimezone: true,
  }),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// The content registry. Checks and the immutability triggers live in
// migrations/0002_content_registry.sql.
export const tracks = pgTable('tracks', {
  id: uuid('id').primaryKey().defaultRandom(),
  key: text('key').notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const contentVersions = pgTable(
  'content_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    trackId: uuid('track_id')
      .notNull()
      .references(() => tracks.id, { onDelete: 'restrict' }),
    label: text('label').notNull(),
    status: text('status', { enum: ['draft', 'published', 'archived'] })
      .notNull()
      .default('draft'),
    sourceSnapshotOn: date('source_snapshot_on'),
    sourceCourseCount: integer('source_course_count'),
    sourceLessonCount: integer('source_lesson_count'),
    sourceAssignmentCount: integer('source_assignment_count'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [unique().on(table.trackId, table.label)],
);

export const stageVersions = pgTable(
  'stage_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    contentVersionId: uuid('content_version_id')
      .notNull()
      .references(() => contentVersions.id, { onDelete: 'cascade' }),
    stageKey: text('stage_key').notNull(),
    position: integer('position').notNull(),
    titleAr: text('title_ar'),
    titleEn: text('title_en'),
  },
  (table) => [
    unique().on(table.contentVersionId, table.stageKey),
    unique().on(table.contentVersionId, table.position),
    unique().on(table.id, table.contentVersionId),
  ],
);

export const contentItems = pgTable(
  'content_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    stageVersionId: uuid('stage_version_id').notNull(),
    contentVersionId: uuid('content_version_id').notNull(),
    itemKey: text('item_key').notNull(),
    kind: text('kind', {
      enum: ['lesson', 'assignment', 'project', 'resource'],
    }).notNull(),
    position: integer('position').notNull(),
    titleAr: text('title_ar'),
    titleEn: text('title_en'),
  },
  (table) => [
    foreignKey({
      columns: [table.stageVersionId, table.contentVersionId],
      foreignColumns: [stageVersions.id, stageVersions.contentVersionId],
    }).onDelete('cascade'),
    unique().on(table.contentVersionId, table.itemKey),
    unique().on(table.stageVersionId, table.position),
    unique().on(table.id, table.contentVersionId),
  ],
);

export const sourceLinks = pgTable(
  'source_links',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    contentItemId: uuid('content_item_id').notNull(),
    contentVersionId: uuid('content_version_id').notNull(),
    url: text('url').notNull(),
    sourceName: text('source_name').notNull(),
    retrievedOn: date('retrieved_on').notNull(),
    attributionNote: text('attribution_note'),
  },
  (table) => [
    foreignKey({
      columns: [table.contentItemId, table.contentVersionId],
      foreignColumns: [contentItems.id, contentItems.contentVersionId],
    }).onDelete('cascade'),
    unique().on(table.contentItemId, table.url),
  ],
);

export const officialQuizAvailability = pgTable(
  'official_quiz_availability',
  {
    stageVersionId: uuid('stage_version_id').notNull(),
    contentVersionId: uuid('content_version_id').notNull(),
    state: text('state', { enum: ['available', 'absent'] }).notNull(),
    quizUrl: text('quiz_url'),
    sourceUrl: text('source_url').notNull(),
    sourceName: text('source_name').notNull(),
    retrievedOn: date('retrieved_on').notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.stageVersionId, table.contentVersionId],
      foreignColumns: [stageVersions.id, stageVersions.contentVersionId],
    }).onDelete('cascade'),
    unique().on(table.stageVersionId, table.contentVersionId),
  ],
);

export const stageProgress = pgTable(
  'stage_progress',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => authUsers.id, { onDelete: 'cascade' }),
    contentVersionId: uuid('content_version_id').notNull(),
    stageVersionId: uuid('stage_version_id').notNull(),
    source: text('source', {
      enum: ['server', 'self_report', 'external_unverified'],
    }).notNull(),
    outcome: text('outcome', {
      enum: [
        'incomplete',
        'pending',
        'completed_learning',
        'completed_alternative',
      ],
    }).notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.userId, table.contentVersionId, table.stageVersionId],
    }),
    foreignKey({
      columns: [table.stageVersionId, table.contentVersionId],
      foreignColumns: [stageVersions.id, stageVersions.contentVersionId],
    }).onDelete('restrict'),
  ],
);

export const stagePrerequisiteRules = pgTable(
  'stage_prerequisite_rules',
  {
    contentVersionId: uuid('content_version_id').notNull(),
    stageVersionId: uuid('stage_version_id').notNull(),
    reviewState: text('review_state', {
      enum: ['pending', 'reviewed'],
    }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.contentVersionId, table.stageVersionId] }),
    foreignKey({
      columns: [table.stageVersionId, table.contentVersionId],
      foreignColumns: [stageVersions.id, stageVersions.contentVersionId],
    }).onDelete('cascade'),
  ],
);

export const stagePrerequisites = pgTable(
  'stage_prerequisites',
  {
    contentVersionId: uuid('content_version_id').notNull(),
    stageVersionId: uuid('stage_version_id').notNull(),
    prerequisiteStageVersionId: uuid('prerequisite_stage_version_id').notNull(),
  },
  (table) => [
    primaryKey({
      columns: [
        table.contentVersionId,
        table.stageVersionId,
        table.prerequisiteStageVersionId,
      ],
    }),
    foreignKey({
      columns: [table.contentVersionId, table.stageVersionId],
      foreignColumns: [
        stagePrerequisiteRules.contentVersionId,
        stagePrerequisiteRules.stageVersionId,
      ],
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.prerequisiteStageVersionId, table.contentVersionId],
      foreignColumns: [stageVersions.id, stageVersions.contentVersionId],
    }),
  ],
);

export const assignmentGroups = pgTable(
  'assignment_groups',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    contentVersionId: uuid('content_version_id').notNull(),
    stageVersionId: uuid('stage_version_id').notNull(),
    groupKey: text('group_key').notNull(),
    position: integer('position').notNull(),
    firstLesson: integer('first_lesson').notNull(),
    lastLesson: integer('last_lesson').notNull(),
    titleAr: text('title_ar'),
    titleEn: text('title_en'),
  },
  (table) => [
    foreignKey({
      columns: [table.stageVersionId, table.contentVersionId],
      foreignColumns: [stageVersions.id, stageVersions.contentVersionId],
    }).onDelete('cascade'),
    unique().on(table.contentVersionId, table.groupKey),
    unique().on(table.stageVersionId, table.position),
    unique().on(table.id, table.contentVersionId),
  ],
);

export const assignmentGroupSources = pgTable(
  'assignment_group_sources',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    assignmentGroupId: uuid('assignment_group_id').notNull(),
    contentVersionId: uuid('content_version_id').notNull(),
    url: text('url').notNull(),
    sourceName: text('source_name').notNull(),
    retrievedOn: date('retrieved_on').notNull(),
    attributionNote: text('attribution_note'),
  },
  (table) => [
    foreignKey({
      columns: [table.assignmentGroupId, table.contentVersionId],
      foreignColumns: [assignmentGroups.id, assignmentGroups.contentVersionId],
    }).onDelete('cascade'),
    unique().on(table.assignmentGroupId, table.url),
  ],
);

export const assignmentGroupItems = pgTable(
  'assignment_group_items',
  {
    contentItemId: uuid('content_item_id').primaryKey(),
    contentVersionId: uuid('content_version_id').notNull(),
    assignmentGroupId: uuid('assignment_group_id').notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.contentItemId, table.contentVersionId],
      foreignColumns: [contentItems.id, contentItems.contentVersionId],
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.assignmentGroupId, table.contentVersionId],
      foreignColumns: [assignmentGroups.id, assignmentGroups.contentVersionId],
    }).onDelete('cascade'),
  ],
);

// Checks, RLS, policies and the private idempotency table live in migration 0011.
export const assignmentSubmissions = pgTable(
  'assignment_submissions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => authUsers.id, { onDelete: 'cascade' }),
    contentVersionId: uuid('content_version_id').notNull(),
    contentItemId: uuid('content_item_id').notNull(),
    stageVersionId: uuid('stage_version_id').notNull(),
    status: text('status', { enum: ['submitted'] }).notNull(),
    // 0044: 'code' for a submission written in the in-app editor, which has
    // no link (github_url null) and a row in assignment_submission_code.
    evidenceSource: text('evidence_source', {
      enum: ['github_url', 'code'],
    }).notNull(),
    verificationStatus: text('verification_status', {
      enum: ['unverified'],
    }).notNull(),
    githubUrl: text('github_url'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.contentItemId, table.contentVersionId],
      foreignColumns: [contentItems.id, contentItems.contentVersionId],
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.stageVersionId, table.contentVersionId],
      foreignColumns: [stageVersions.id, stageVersions.contentVersionId],
    }).onDelete('restrict'),
  ],
);

// Filled from the import snapshot when a release is published; read only by
// progress_read.version_structure(). RLS and grants live in migration 0013.
export const stageClassifications = pgTable(
  'stage_classifications',
  {
    stageVersionId: uuid('stage_version_id').notNull(),
    contentVersionId: uuid('content_version_id').notNull(),
    classification: text('classification', {
      enum: ['main', 'extra'],
    }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.stageVersionId, table.contentVersionId] }),
    foreignKey({
      columns: [table.stageVersionId, table.contentVersionId],
      foreignColumns: [stageVersions.id, stageVersions.contentVersionId],
    }).onDelete('cascade'),
  ],
);

// Focus timer sessions (0015). Times come from the server clock only.
export const studySessions = pgTable('study_sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .references(() => authUsers.id, { onDelete: 'cascade' }),
  idempotencyKey: text('idempotency_key').notNull(),
  state: text('state', { enum: ['running', 'paused', 'ended'] })
    .notNull()
    .default('running'),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
  endedAt: timestamp('ended_at', { withTimezone: true }),
  accumulatedSeconds: integer('accumulated_seconds').notNull().default(0),
  lastResumedAt: timestamp('last_resumed_at', { withTimezone: true }),
  hiddenAt: timestamp('hidden_at', { withTimezone: true }),
  segments: jsonb('segments').$type<[string, string][]>().notNull().default([]),
  configVersion: integer('config_version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// Browser check jobs (B020). RLS, grants and the write functions live in
// migration 0016; the API writes only through grading_private.
export const assignmentCheckJobs = pgTable('assignment_check_jobs', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .references(() => authUsers.id, { onDelete: 'cascade' }),
  submissionId: uuid('submission_id')
    .notNull()
    .references(() => assignmentSubmissions.id, { onDelete: 'cascade' }),
  contentItemId: uuid('content_item_id')
    .notNull()
    .references(() => contentItems.id, { onDelete: 'restrict' }),
  state: text('state', {
    enum: [
      'queued',
      'running',
      'passed',
      'failed',
      'needs_review',
      'error_retryable',
    ],
  })
    .notNull()
    .default('queued'),
  attemptCount: integer('attempt_count').notNull().default(0),
  resultSource: text('result_source', { enum: ['browser'] })
    .notNull()
    .default('browser'),
  verificationStatus: text('verification_status', { enum: ['unverified'] })
    .notNull()
    .default('unverified'),
  criteria: jsonb('criteria')
    .$type<{ id: string; label: string; passed: boolean }[]>()
    .notNull()
    .default([]),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// Daily streak days (B030). Insert-only; RLS, the guard and the write
// function live in migration 0020; the API writes only through streak_private.
export const streakDays = pgTable(
  'streak_days',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => authUsers.id, { onDelete: 'cascade' }),
    attributedDate: date('attributed_date').notNull(),
    sourceKind: text('source_kind', {
      enum: ['task', 'assessment', 'lesson'],
    }).notNull(),
    sourceRef: text('source_ref').notNull(),
    eventAt: timestamp('event_at', { withTimezone: true }).notNull(),
    eventTimezone: text('event_timezone').notNull(),
    ruleVersion: integer('rule_version').notNull(),
    grace: boolean('grace').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique().on(table.userId, table.attributedDate),
    unique().on(table.userId, table.sourceKind, table.sourceRef),
  ],
);

// XP ledger (B027). Insert-only; RLS, the guard, the idempotency index and the
// write functions live in migration 0021; the API writes only through
// xp_private.
export const xpLedger = pgTable(
  'xp_ledger',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => authUsers.id, { onDelete: 'cascade' }),
    entryKind: text('entry_kind', { enum: ['award', 'reversal'] }).notNull(),
    eventKind: text('event_kind', {
      enum: [
        'assignment_pass',
        'project_accepted',
        'placement_pass',
        'challenge_verified',
      ],
    }).notNull(),
    sourceId: text('source_id').notNull(),
    awardVersion: integer('award_version').notNull(),
    xp: integer('xp').notNull(),
    reversesId: uuid('reverses_id')
      .unique()
      .references((): AnyPgColumn => xpLedger.id, { onDelete: 'cascade' }),
    reason: text('reason'),
    reviewerId: uuid('reviewer_id'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('xp_ledger_award_once')
      .on(table.userId, table.eventKind, table.sourceId, table.awardVersion)
      .where(sql`${table.entryKind} = 'award'`),
    index('xp_ledger_user_created').on(table.userId, table.createdAt.desc()),
  ],
);

// Community consent and pseudonyms (B033). RLS, indexes and the write
// functions live in migration 0022; the API writes only through
// community_private.
export const communityConsent = pgTable(
  'community_consent',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => authUsers.id, { onDelete: 'cascade' }),
    consentedAt: timestamp('consented_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('community_consent_active')
      .on(table.userId)
      .where(sql`${table.withdrawnAt} is null`),
  ],
);

export const publicAliases = pgTable(
  'public_aliases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .unique()
      .references(() => authUsers.id, { onDelete: 'cascade' }),
    alias: text('alias').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('public_aliases_alias_lower').on(sql`lower(${table.alias})`),
  ],
);

// Unofficial Full Track certificate (#36, 36a). Checks, RLS, the immutability
// trigger and the issue/verify functions live in migration 0024; the API
// writes only through certificates_private.
export const certificates = pgTable(
  'certificates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => authUsers.id, { onDelete: 'cascade' }),
    contentVersionId: uuid('content_version_id')
      .notNull()
      .references(() => contentVersions.id),
    verificationCode: text('verification_code').notNull(),
    printedName: text('printed_name').notNull(),
    status: text('status', { enum: ['active', 'revoked'] })
      .notNull()
      .default('active'),
    issuedAt: timestamp('issued_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('certificates_one_per_user').on(table.userId),
    uniqueIndex('certificates_verification_code').on(table.verificationCode),
    index('certificates_content_version').on(table.contentVersionId),
  ],
);

// The optional public share link of a certificate (#128, 36c). One row means
// the link is on. The check, the immutability trigger, RLS and the
// set_share/view_shared functions live in migration 0033; the API writes
// only through certificates_private.
export const certificatePublicLinks = pgTable(
  'certificate_public_links',
  {
    certificateId: uuid('certificate_id')
      .primaryKey()
      .references(() => certificates.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => authUsers.id, { onDelete: 'cascade' }),
    shareCode: text('share_code').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('certificate_public_links_one_per_user').on(table.userId),
    uniqueIndex('certificate_public_links_share_code').on(table.shareCode),
  ],
);

// One private HTML/CSS editor draft per learner and assignment key (#126,
// B035c). Checks, RLS and the save_draft function live in migration 0032; the
// API writes only through code_drafts_private.
export const codeDrafts = pgTable(
  'code_drafts',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => authUsers.id, { onDelete: 'cascade' }),
    assignmentKey: text('assignment_key').notNull(),
    html: text('html').notNull(),
    css: text('css').notNull(),
    // #125 (0041): the JavaScript of a js exercise; null when there is none.
    script: text('script'),
    version: integer('version').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.assignmentKey] })],
);

// Planner week template (#84c): minutes per ISO weekday, minutes[1] Monday.
// Checks, RLS and grants live in migration 0038; learners write their own
// row under RLS.
export const studyWeekPlans = pgTable('study_week_plans', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => authUsers.id, { onDelete: 'cascade' }),
  minutes: integer('minutes').array().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// Spaced-review schedule of a lesson flagged "review later" (#84c). Written
// only through planner_private.save_review (migration 0038); turning the flag
// off deletes the row.
export const lessonReviewSchedule = pgTable(
  'lesson_review_schedule',
  {
    userId: uuid('user_id').notNull(),
    lessonKey: text('lesson_key').notNull(),
    step: smallint('step').notNull(),
    dueOn: date('due_on').notNull(),
    lastReviewedOn: date('last_reviewed_on'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.lessonKey] })],
);

// Full Track milestone badges (#84c), recorded once and never changed. Written
// only through planner_private.record_milestones (migration 0038).
export const learnerMilestones = pgTable(
  'learner_milestones',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => authUsers.id, { onDelete: 'cascade' }),
    threshold: smallint('threshold').notNull(),
    versionLabel: text('version_label').notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.threshold] })],
);
