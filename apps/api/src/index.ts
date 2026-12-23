import {
  createAssignmentStore,
  createCodeDraftStore,
  createContentAdminStore,
  createDataExportStore,
  createDatabase,
  createGradingJobStore,
  createHabitsStore,
  createLessonNoteStore,
  createLessonProgressStore,
  createLessonStore,
  createManualReviewStore,
  createPlacementAttemptStore,
  createPlacementPracticalStore,
  createPreferenceStore,
  createProfileStore,
  createProgressStore,
  createRoadmapStore,
  createReleaseHistoryStore,
  createStreakStore,
  createChallengeStore,
  createStudySessionStore,
  createXpStore,
  createCommunityStore,
  createShowcaseStore,
  createCertificateStore,
  createAdminRoleStore,
  createAdminActionStore,
  createReviewQueueStore,
  createNotificationStore,
  createAnalyticsStore,
  createPlannerStore,
  createMilestoneStore,
  createHealthStore,
} from '@elzero/database';
import { createApp } from './app.js';
import { authConfigFromSupabaseUrl } from './auth.js';
import { logLevel, startupEnvError } from './env-check.js';

// #112 112b: in production, refuse to start without the required variables
// (names only, never a value), before anything connects or listens.
const envError = startupEnvError(process.env);
if (envError) {
  process.stderr.write(`${envError}\n`);
  process.exit(1);
}
const auth = authConfigFromSupabaseUrl(process.env.SUPABASE_URL);
const database = process.env.DATABASE_URL
  ? createDatabase(process.env.DATABASE_URL)
  : null;
// One challenge store, shared by the challenges routes and the admin XP
// reversal, so both always use the same seeds and options.
const challengeStore = database && createChallengeStore(database.db);
const app = createApp({
  auth,
  logLevel: logLevel(process.env),
  contentAdmin: database && createContentAdminStore(database.db),
  profiles: database && createProfileStore(database.db),
  dataExport: database && createDataExportStore(database.db),
  preferences: database && createPreferenceStore(database.db),
  roadmap: database && createRoadmapStore(database.db),
  releaseHistory: database && createReleaseHistoryStore(database.db),
  lessonProgress: database && createLessonProgressStore(database.db),
  lessons: database && createLessonStore(database.db),
  notes: database && createLessonNoteStore(database.db),
  drafts: database && createCodeDraftStore(database.db),
  assignments: database && createAssignmentStore(database.db),
  progress: database && createProgressStore(database.db),
  placement: database && createPlacementAttemptStore(database.db),
  placementPractical: database && createPlacementPracticalStore(database.db),
  studySessions: database && createStudySessionStore(database.db),
  gradingJobs: database && createGradingJobStore(database.db),
  manualReviews: database && createManualReviewStore(database.db),
  habits: database && createHabitsStore(database.db),
  streak: database && createStreakStore(database.db),
  challenges: challengeStore,
  rewards: database && createXpStore(database.db),
  community: database && createCommunityStore(database.db),
  showcase: database && createShowcaseStore(database.db),
  certificates: database && createCertificateStore(database.db),
  adminRoles: database && createAdminRoleStore(database.db),
  adminActions:
    database &&
    challengeStore &&
    createAdminActionStore(database.db, challengeStore),
  gradingQueue: database && createReviewQueueStore(database.db),
  notifications: database && createNotificationStore(database.db),
  analytics: database && createAnalyticsStore(database.db),
  planner: database && createPlannerStore(database.db),
  milestones: database && createMilestoneStore(database.db),
  health: database && createHealthStore(database.db),
});
if (!auth) {
  app.log.warn(
    'SUPABASE_URL is missing or invalid; protected routes will return 401.',
  );
}
if (database) {
  app.addHook('onClose', () => database.close());
} else {
  app.log.warn(
    'DATABASE_URL is missing; GET /v1/me, GET/PATCH /v1/me/preferences, GET /v1/lessons/:id, GET/PUT /v1/lessons/:id/notes, PUT /v1/lessons/:id/progress, GET /v1/progress, GET /v1/assignments/:id, GET/PUT /v1/assignments/:id/draft, POST /v1/submissions, GET /v1/submissions/:id, /v1/placement/*, /v1/study-sessions/*, /v1/check-jobs/*, /v1/manual-reviews/*, /v1/placement-reviews/*, /v1/habits/*, GET /v1/streak, GET /v1/challenges, GET /v1/rewards, GET /v1/rewards/milestones, /v1/community/*, /v1/certificates/*, /v1/notification-preferences, /v1/notifications/* and /v1/admin/{me,roles,role-changes,audit,rewards-config,xp,xp-reversals,certificates,certificate-revocations,rubrics,analytics} will return 503.',
  );
}
const port = Number(process.env.PORT ?? 3001);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535');
}
try {
  await app.listen({ port, host: process.env.HOST ?? '127.0.0.1' });
} catch (error) {
  app.log.error(error);
  process.exitCode = 1;
}
