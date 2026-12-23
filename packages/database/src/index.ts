import { eq, sql } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { evaluateStageAccess, type StageAccess } from './stage-access.js';
import {
  contentVersions,
  officialQuizAvailability,
  stageVersions,
  tracks,
  profiles,
  userPreferences,
} from './schema.js';

export type { StageAccess } from './stage-access.js';

export {
  contentItems,
  contentVersions,
  profiles,
  sourceLinks,
  stageVersions,
  tracks,
  userPreferences,
} from './schema.js';

// The caller owns the connection and must close it during shutdown.
export function createDatabase(connectionString: string) {
  const client = postgres(connectionString);
  return { db: drizzle(client), close: () => client.end() };
}

// Any Drizzle Postgres database: postgres-js in the API, PGlite in tests.
export type Database = PgDatabase<PgQueryResultHKT, Record<string, unknown>>;
export type UserTransaction = Parameters<
  Parameters<Database['transaction']>[0]
>[0];

// Runs fn in a transaction as the authenticated role with the user's claims,
// so row level security scopes every query to that user.
export function withUserContext<T>(
  db: Database,
  userId: string,
  fn: (tx: UserTransaction) => Promise<T>,
  isolationLevel?: 'repeatable read',
): Promise<T> {
  const claims = JSON.stringify({ sub: userId, role: 'authenticated' });
  return db.transaction(
    async (tx) => {
      await tx.execute(sql`set local role authenticated`);
      await tx.execute(
        sql`select set_config('request.jwt.claims', ${claims}, true)`,
      );
      return fn(tx);
    },
    isolationLevel ? { isolationLevel } : undefined,
  );
}

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export function createStageAccessStore(db: Database) {
  return {
    // The server must supply the verified learner identity.
    async get(
      userId: string,
      contentVersionId: string,
      stageVersionId: string,
    ): Promise<StageAccess> {
      if (
        ![userId, contentVersionId, stageVersionId].every(
          (id) => typeof id === 'string' && uuid.test(id),
        )
      ) {
        return 'unknown';
      }
      try {
        return await withUserContext(
          db,
          userId,
          (tx) =>
            evaluateStageAccess(
              tx,
              userId,
              contentVersionId,
              stageVersionId.toLowerCase(),
            ),
          'repeatable read',
        );
      } catch {
        throw new Error('Stage access storage is unavailable.');
      }
    },
  };
}

export type Profile = { userId: string; createdAt: Date; updatedAt: Date };
export type ProfileStore = { getOrCreate(userId: string): Promise<Profile> };

export function createProfileStore(db: Database): ProfileStore {
  return {
    getOrCreate: (userId) =>
      withUserContext(db, userId, async (tx) => {
        await tx
          .insert(profiles)
          .values({ userId })
          .onConflictDoNothing({ target: profiles.userId });
        const [profile] = await tx
          .select()
          .from(profiles)
          .where(eq(profiles.userId, userId));
        if (!profile) throw new Error('Profile is not visible to its user.');
        return profile;
      }),
  };
}

export type Preferences = typeof userPreferences.$inferSelect;
export type PreferenceChanges = Partial<
  Pick<
    Preferences,
    'locale' | 'theme' | 'timeZone' | 'dailyMinutesGoal' | 'dailyTasksGoal'
  >
> & { completeOnboarding?: boolean };
export type PreferenceStore = {
  get(userId: string): Promise<Preferences | null>;
  update(userId: string, changes: PreferenceChanges): Promise<Preferences>;
};

export function createPreferenceStore(db: Database): PreferenceStore {
  return {
    get: (userId) =>
      withUserContext(db, userId, async (tx) => {
        const [row] = await tx
          .select()
          .from(userPreferences)
          .where(eq(userPreferences.userId, userId));
        return row ?? null;
      }),
    // Upserts so concurrent first updates leave one row. Only the given
    // columns change, and the first completion time is kept.
    update: (userId, { completeOnboarding, ...fields }) =>
      withUserContext(db, userId, async (tx) => {
        const [row] = await tx
          .insert(userPreferences)
          .values({
            userId,
            ...fields,
            ...(completeOnboarding && { onboardingCompletedAt: sql`now()` }),
          })
          .onConflictDoUpdate({
            target: userPreferences.userId,
            set: {
              ...fields,
              updatedAt: sql`now()`,
              ...(completeOnboarding && {
                onboardingCompletedAt: sql`coalesce(${userPreferences.onboardingCompletedAt}, now())`,
              }),
            },
          })
          .returning();
        if (!row) throw new Error('Preferences are not visible to their user.');
        return row;
      }),
  };
}

export type RoadmapStore = {
  get(
    userId: string,
    trackKey: string,
  ): Promise<{
    version: { label: string } | null;
    stages: {
      key: string;
      position: number;
      titleAr: string | null;
      titleEn: string | null;
      access: { state: 'unknown' };
      quiz:
        | { state: 'unknown' }
        | {
            state: 'absent';
            sourceUrl: string;
            sourceName: string;
            retrievedOn: string;
          }
        | {
            state: 'available';
            sourceUrl: string;
            sourceName: string;
            retrievedOn: string;
            quizUrl: string;
          };
    }[];
  }>;
};

export function createRoadmapStore(db: Database): RoadmapStore {
  return {
    get: (userId, trackKey) =>
      withUserContext(
        db,
        userId,
        async (tx) => {
          const versions = await tx
            .select({ id: contentVersions.id, label: contentVersions.label })
            .from(contentVersions)
            .innerJoin(tracks, eq(contentVersions.trackId, tracks.id))
            .where(
              sql`${tracks.key} = ${trackKey} and ${contentVersions.status} = 'published'`,
            )
            .limit(2);
          if (versions.length > 1)
            throw new Error('Conflicting published versions');
          const version = versions[0];
          if (!version) return { version: null, stages: [] };
          const stages = await tx
            .select({
              id: stageVersions.id,
              key: stageVersions.stageKey,
              position: stageVersions.position,
              titleAr: stageVersions.titleAr,
              titleEn: stageVersions.titleEn,
            })
            .from(stageVersions)
            .where(eq(stageVersions.contentVersionId, version.id))
            .orderBy(stageVersions.position);
          const facts = await tx
            .select()
            .from(officialQuizAvailability)
            .where(eq(officialQuizAvailability.contentVersionId, version.id))
            .limit(1001);
          if (facts.length > 1000) throw new Error('Too many quiz facts');
          const byStage = new Map(
            facts.map((fact) => [fact.stageVersionId, fact]),
          );
          return {
            version: { label: version.label },
            stages: stages.map(({ id, ...stage }) => {
              const fact = byStage.get(id);
              const quiz = !fact
                ? { state: 'unknown' as const }
                : fact.state === 'available' && fact.quizUrl
                  ? {
                      state: 'available' as const,
                      quizUrl: fact.quizUrl,
                      sourceUrl: fact.sourceUrl,
                      sourceName: fact.sourceName,
                      retrievedOn: fact.retrievedOn,
                    }
                  : fact.state === 'absent' && fact.quizUrl === null
                    ? {
                        state: 'absent' as const,
                        sourceUrl: fact.sourceUrl,
                        sourceName: fact.sourceName,
                        retrievedOn: fact.retrievedOn,
                      }
                    : (() => {
                        throw new Error('Invalid quiz record');
                      })();
              return { ...stage, quiz, access: { state: 'unknown' as const } };
            }),
          };
        },
        'repeatable read',
      ),
  };
}

export {
  createContentAdminStore,
  type ContentAdminStore,
} from './content-admin.js';
export {
  createReleaseHistoryStore,
  type ReleaseHistoryStore,
} from './release-history.js';
export {
  createLessonProgressStore,
  type LessonCompletion,
  type LessonProgressResult,
  type LessonProgressStore,
} from './lesson-progress.js';
export {
  createLessonStore,
  type LessonRead,
  type LessonReadResult,
  type LessonStore,
} from './lesson-read.js';
export {
  createAssignmentStore,
  type AssignmentRead,
  type AssignmentReadResult,
  type AssignmentStore,
  type AssignmentSubmission,
  type SubmissionReadResult,
  type SubmissionResult,
} from './assignments.js';
export {
  createLessonNoteStore,
  type LessonNote,
  type LessonNoteReadResult,
  type LessonNoteSave,
  type LessonNoteSaveResult,
  type LessonNoteStore,
} from './lesson-notes.js';
export {
  createCodeDraftStore,
  type CodeDraft,
  type CodeDraftReadResult,
  type CodeDraftSave,
  type CodeDraftSaveResult,
  type CodeDraftStore,
} from './code-drafts.js';
export {
  calculateProgress,
  createProgressStore,
  type Progress,
  type ProgressInput,
  type ProgressStore,
  type ProgressStructure,
} from './progress.js';
export {
  createPlacementAttemptStore,
  type PlacementAnswer,
  type PlacementAttempt,
  type PlacementAttemptResult,
  type PlacementAttemptStore,
  type PlacementQuestion,
  type PlacementQuestionsResult,
  type PlacementRecordResult,
  type PlacementResultSource,
  type PlacementStartResult,
  type PlacementSubmitResult,
  type PlacementThresholds,
} from './placement-attempts.js';
export {
  createPlacementPracticalStore,
  type PlacementPracticalFailure,
  type PlacementPracticalStore,
  type PlacementPracticalSubmitResult,
} from './placement-practical.js';
export {
  createStudySessionStore,
  type StudySessionRecord,
  type StudySessionStartResult,
  type StudySessionStore,
  type StudySessionTransitionResult,
  type StudyToday,
} from './study-sessions.js';
export {
  createGradingJobStore,
  type GradingJob,
  type GradingJobCreateResult,
  type GradingJobReadResult,
  type GradingJobReportResult,
  type GradingJobStore,
} from './grading-jobs.js';
export {
  createManualReviewStore,
  type ManualReviewFailure,
  type ManualReviewResult,
  type ManualReviewStore,
} from './manual-review.js';
export {
  createStageAlternativeStore,
  stageAlternativeConfig,
  stageAlternativeConfigVersion,
  type StageAlternativeConfig,
  type StageAlternativeResult,
  type StageAlternativeStore,
} from './stage-alternative.js';
export {
  createHabitsStore,
  type HabitsStore,
  type ReviewQueueEntry,
  type WeeklySummary,
} from './habits.js';
export {
  createStreakStore,
  recordVerifiedActivity,
  type StreakRecordResult,
  type StreakStore,
  type VerifiedActivityResult,
} from './streak.js';
export {
  awardXp,
  createXpStore,
  type XpAwardResult,
  type XpReversalResult,
  type XpStore,
} from './xp.js';
export {
  CommunityError,
  createCommunityStore,
  type CommunityFailure,
  type CommunityStore,
  type FriendChallengeRow,
} from './community.js';
export {
  createShowcaseStore,
  ModerationError,
  ShowcaseError,
  type ModerationFailure,
  type ModerationHoldRow,
  type ModerationQueueRow,
  type ShowcaseFailure,
  type ShowcaseListRow,
  type ShowcaseMineRow,
  type ShowcaseStore,
} from './showcase.js';
export {
  createChallengeStore,
  type ChallengeAdminReversal,
  type ChallengeAward,
  type ChallengeReconcileResult,
  type ChallengeReconciliation,
  type ChallengeReversalResult,
  type ChallengeStore,
} from './challenges.js';
export {
  CertificateError,
  createCertificateStore,
  type CertificateFailure,
  type CertificateIssueResult,
  type CertificateRecord,
  type CertificateRecordWithShare,
  type CertificateShareRecord,
  type CertificateStore,
  type CertificateVerification,
} from './certificates.js';
export {
  AdminRoleError,
  createAdminRoleStore,
  type AdminAuditEvent,
  type AdminAuditFeed,
  type AdminRoleChange,
  type AdminRoleChangeResult,
  type AdminRoleFailure,
  type AdminRoleHolder,
  type AdminRoleStore,
  type AdminRoles,
} from './admin-roles.js';
export {
  createAdminActionStore,
  type AdminActionStore,
  type AdminCertificate,
  type AdminCertificateRevocation,
  type AdminRubricVersion,
  type AdminXpEventKind,
  type AdminXpLedger,
  type AdminXpRow,
} from './admin-actions.js';
export {
  createReviewQueueStore,
  type ReviewQueueStore,
} from './review-queue.js';
export {
  createNotificationStore,
  type NotificationSignals,
  type NotificationState,
  type NotificationStore,
  type NotificationStoreItem,
} from './notifications.js';
export {
  AnalyticsError,
  createAnalyticsStore,
  type AnalyticsFailure,
  type AnalyticsReport,
  type AnalyticsStore,
} from './analytics.js';
export {
  createPlannerStore,
  type PlannerReviewItem,
  type PlannerReviewResult,
  type PlannerReviewSave,
  type PlannerReviewState,
  type PlannerStore,
} from './planner.js';
export {
  createMilestoneStore,
  type MilestoneRecord,
  type MilestoneStore,
} from './milestones.js';
export {
  createDataExportStore,
  dataExportSections,
  type DataExport,
  type DataExportCommunity,
  type DataExportRow,
  type DataExportStore,
} from './data-export.js';
export { createHealthStore, type HealthStore } from './health.js';
