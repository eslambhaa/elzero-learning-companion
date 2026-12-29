import Fastify, {
  type FastifyLoggerOptions,
  type FastifyReply,
  type FastifyRequest,
} from 'fastify';
import type {
  AssignmentStore,
  AssignmentSubmission,
  CodeDraft,
  CodeDraftStore,
  ContentAdminStore,
  DataExportStore,
  GradingJobStore,
  HabitsStore,
  LessonNote,
  LessonNoteStore,
  LessonProgressStore,
  LessonStore,
  ManualReviewStore,
  PlacementAttempt,
  PlacementAttemptStore,
  PlacementPracticalStore,
  PreferenceStore,
  Preferences,
  ProfileStore,
  ProgressStore,
  RoadmapStore,
  ReleaseHistoryStore,
  StudySessionStore,
  StreakStore,
  ChallengeStore,
  XpStore,
  CommunityStore,
  ShowcaseStore,
  CertificateStore,
  AdminRoleStore,
  AdminActionStore,
  ReviewQueueStore,
  NotificationStore,
  AnalyticsStore,
  PlannerStore,
  MilestoneStore,
  HealthStore,
} from '@elzero/database';
import {
  assignmentResponseSchema,
  codeDraftConflictDetailsSchema,
  codeDraftPutSchema,
  codeDraftResponseSchema,
  contentKeySchema,
  healthResponseSchema,
  idempotencyKeySchema,
  lessonNotePutSchema,
  lessonNoteResponseSchema,
  lessonProgressPutSchema,
  lessonProgressResponseSchema,
  lessonResponseSchema,
  meResponseSchema,
  placementAttemptResponseSchema,
  placementQuestionsResponseSchema,
  placementSubmitSchema,
  preferencesPatchSchema,
  preferencesResponseSchema,
  problemDetailsSchema,
  progressResponseSchema,
  roadmapResponseSchema,
  releaseHistoryQuerySchema,
  releaseHistoryResponseSchema,
  releaseComparisonQuerySchema,
  releaseComparisonResponseSchema,
  roadmapTrackKeySchema,
  submissionCreateSchemaFor,
  submissionResponseSchema,
  taskFor,
  wroteCode,
  type AssignmentResults,
} from '@elzero/shared';
import { registerContentAdmin } from './content-admin.js';
import { registerHealth } from './health.js';
import { registerAdminRoles } from './admin-roles.js';
import { registerAdminActions } from './admin-actions.js';
import { registerAnalytics } from './analytics.js';
import { authenticate, type AuthConfig } from './auth.js';
import { createComparisonLimit } from './comparison-limit.js';
import {
  COMMUNITY_WRITES_PER_WINDOW,
  createWriteLimit,
  DRAFT_WRITES_PER_WINDOW,
  EXPORTS_PER_WINDOW,
  MODERATION_WRITES_PER_WINDOW,
  PLACEMENT_WRITES_PER_WINDOW,
  PLANNER_WRITES_PER_WINDOW,
  PROGRESS_WRITES_PER_WINDOW,
  SUBMISSIONS_PER_WINDOW,
} from './write-limit.js';
import { lessonVideo } from './lesson-videos.js';
import { registerStudySessions } from './study-sessions.js';
import { registerGradingJobs } from './grading-jobs.js';
import { registerManualReviews } from './manual-review.js';
import {
  maskPlacementPracticalPath,
  registerPlacementPractical,
} from './placement-practical.js';
import { maskReviewQueuePath, registerReviewQueue } from './review-queue.js';
import { registerHabits } from './habits.js';
import { registerPlanner } from './planner.js';
import { recordMilestones, registerMilestones } from './milestones.js';
import {
  maskNotificationPath,
  registerNotifications,
} from './notifications.js';
import { registerStreak } from './streak.js';
import { registerChallenges } from './challenges.js';
import { registerRewards } from './rewards.js';
import { registerCommunity } from './community.js';
import { registerShowcase } from './showcase.js';
import { registerModeration } from './moderation.js';
import { failure, redactedLogPaths, registerSecurity } from './security.js';
import {
  certificatePublicPath,
  createCertificateSharing,
  createCertificateVerification,
  maskCertificatePath,
  registerCertificates,
} from './certificates.js';

export type AppOptions = {
  contentAdmin?: ContentAdminStore | null;
  auth?: AuthConfig | null;
  profiles?: ProfileStore | null;
  preferences?: PreferenceStore | null;
  roadmap?: RoadmapStore | null;
  releaseHistory?: ReleaseHistoryStore | null;
  lessonProgress?: LessonProgressStore | null;
  lessons?: LessonStore | null;
  notes?: LessonNoteStore | null;
  drafts?: CodeDraftStore | null;
  assignments?: AssignmentStore | null;
  progress?: ProgressStore | null;
  placement?: PlacementAttemptStore | null;
  placementPractical?: PlacementPracticalStore | null;
  studySessions?: StudySessionStore | null;
  gradingJobs?: GradingJobStore | null;
  manualReviews?: ManualReviewStore | null;
  habits?: HabitsStore | null;
  streak?: StreakStore | null;
  challenges?: ChallengeStore | null;
  rewards?: XpStore | null;
  community?: CommunityStore | null;
  showcase?: ShowcaseStore | null;
  certificates?: CertificateStore | null;
  adminRoles?: AdminRoleStore | null;
  adminActions?: AdminActionStore | null;
  gradingQueue?: ReviewQueueStore | null;
  notifications?: NotificationStore | null;
  analytics?: AnalyticsStore | null;
  planner?: PlannerStore | null;
  milestones?: MilestoneStore | null;
  // #40 40f: the learner's own data export (GET /v1/me/export).
  dataExport?: DataExportStore | null;
  // GET /health/db (#42 42c); tests shorten its timeout.
  health?: HealthStore | null;
  healthTimeoutMs?: number;
  // Tests inject a fixed sequence to force a code collision.
  generateVerificationCode?: () => string;
  // Tests inject a fixed sequence to force a share code collision (#128).
  generateShareCode?: () => string;
  logStream?: FastifyLoggerOptions['stream'];
  // index.ts passes logLevel(process.env) (env-check.ts); default info.
  logLevel?: string;
};

function problem(
  request: FastifyRequest,
  reply: FastifyReply,
  status: number,
  code: string,
  message: string,
  details?: unknown,
) {
  return reply.code(status).send(
    problemDetailsSchema.parse({
      code,
      message,
      requestId: request.id,
      ...(details !== undefined && { details }),
    }),
  );
}

function submissionResponse(submission: AssignmentSubmission) {
  return {
    ...submission,
    submittedAt: submission.submittedAt.toISOString(),
  };
}

function attemptResponse(attempt: PlacementAttempt) {
  return placementAttemptResponseSchema.parse({
    ...attempt,
    retryEligibleAt: attempt.retryEligibleAt?.toISOString() ?? null,
    startedAt: attempt.startedAt.toISOString(),
    submittedAt: attempt.submittedAt?.toISOString() ?? null,
  });
}

function noteResponse(note: LessonNote) {
  return {
    ...note,
    updatedAt: note.updatedAt?.toISOString() ?? null,
  };
}

// A draft with no script (an HTML/CSS one) has no script key (#125).
function draftResponse(draft: CodeDraft) {
  return {
    html: draft.html,
    css: draft.css,
    ...(draft.script !== undefined && { script: draft.script }),
    version: draft.version,
    updatedAt: draft.updatedAt?.toISOString() ?? null,
  };
}

function preferencesResponse(row: Preferences | null) {
  return preferencesResponseSchema.parse({
    locale: row?.locale ?? null,
    theme: row?.theme ?? null,
    timeZone: row?.timeZone ?? null,
    dailyMinutesGoal: row?.dailyMinutesGoal ?? null,
    dailyTasksGoal: row?.dailyTasksGoal ?? null,
    onboardingCompletedAt: row?.onboardingCompletedAt?.toISOString() ?? null,
  });
}

// Lists only field paths and issue codes, so input values are never echoed.
function invalidPreferences(
  request: FastifyRequest,
  reply: FastifyReply,
  body: unknown,
) {
  const result = preferencesPatchSchema.safeParse(body);
  const details = result.success
    ? []
    : result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        code: issue.code,
      }));
  return problem(
    request,
    reply,
    400,
    'invalid_request',
    'The request is invalid.',
    details,
  );
}

// Lists only field paths and issue codes, so input values are never echoed.
function issuesAt(
  prefix: string,
  result: {
    error?: { issues: { path: (string | number)[]; code: string }[] };
  },
) {
  return (result.error?.issues ?? []).map((issue) => ({
    path: [prefix, ...issue.path].join('.'),
    code: issue.code,
  }));
}

export function createApp({
  contentAdmin = null,
  auth = null,
  profiles = null,
  preferences = null,
  roadmap = null,
  releaseHistory = null,
  lessonProgress = null,
  lessons = null,
  notes = null,
  drafts = null,
  assignments = null,
  progress = null,
  placement = null,
  placementPractical = null,
  studySessions = null,
  gradingJobs = null,
  manualReviews = null,
  habits = null,
  streak = null,
  challenges = null,
  rewards = null,
  community = null,
  showcase = null,
  certificates = null,
  adminRoles = null,
  adminActions = null,
  gradingQueue = null,
  notifications = null,
  analytics = null,
  planner = null,
  milestones = null,
  dataExport = null,
  health = null,
  healthTimeoutMs,
  generateVerificationCode,
  generateShareCode,
  logStream,
  logLevel = 'info',
}: AppOptions = {}) {
  const certificateVerification = createCertificateVerification(certificates);
  const certificateSharing = createCertificateSharing(certificates);
  // A verify or share URL the router does not match gets the same 404, the
  // same headers and the same limit bucket as an unknown code on that route.
  const certificatePublicNotFound = (
    request: FastifyRequest,
    reply: FastifyReply,
  ) => {
    const kind = certificatePublicPath(request.url);
    if (kind === 'verify')
      return certificateVerification.notFound(request, reply);
    if (kind === 'share') return certificateSharing.notFound(request, reply);
    return null;
  };
  const app = Fastify({
    logger: {
      level: logLevel,
      // #112 112b: secrets and personal fields are redacted wherever a log
      // call puts them (the request serializer below logs no headers).
      redact: redactedLogPaths,
      serializers: {
        req: (request: { method?: string; url?: string }) => ({
          method: request.method,
          // The query is dropped, a certificate code is cut to 4
          // characters and grading queue, manual review, placement
          // practical and notification ids are masked.
          url:
            request.url === undefined
              ? undefined
              : maskCertificatePath(
                  maskNotificationPath(
                    maskPlacementPracticalPath(
                      maskReviewQueuePath(request.url.split('?')[0]),
                    ),
                  ),
                ),
        }),
      },
      ...(logStream && { stream: logStream }),
    },
    // Router errors (a path parameter over the router's limit, a malformed
    // URL) answer in the problem shape and never echo the URL. A verify or
    // share URL gets the same 404 as an unknown code.
    frameworkErrors: (error, request, reply) => {
      const certificateReply = certificatePublicNotFound(request, reply);
      if (certificateReply) return certificateReply;
      if (error.code === 'FST_ERR_MAX_PARAM_LENGTH')
        return problem(
          request,
          reply,
          414,
          'uri_too_long',
          'The request path is too long.',
        );
      if (error.code === 'FST_ERR_BAD_URL')
        return problem(
          request,
          reply,
          400,
          'invalid_request',
          'The request is invalid.',
        );
      request.log.error({ category: 'router_error' }, 'router error');
      return problem(
        request,
        reply,
        500,
        'internal_error',
        'Something went wrong.',
      );
    },
  });
  registerSecurity(app);
  // Unmatched routes log nothing beyond the masked request line and never
  // echo the URL (Fastify's default handler logs and returns it, which
  // would carry a verification code from a URL the route does not match).
  app.setNotFoundHandler(
    (request, reply) =>
      certificatePublicNotFound(request, reply) ??
      problem(request, reply, 404, 'not_found', 'Not found.'),
  );
  const comparisonLimit = createComparisonLimit();
  const progressLimit = createWriteLimit({
    maxPerWindow: PROGRESS_WRITES_PER_WINDOW,
  });
  const submissionLimit = createWriteLimit({
    maxPerWindow: SUBMISSIONS_PER_WINDOW,
  });
  const placementLimit = createWriteLimit({
    maxPerWindow: PLACEMENT_WRITES_PER_WINDOW,
  });
  const draftLimit = createWriteLimit({
    maxPerWindow: DRAFT_WRITES_PER_WINDOW,
  });
  // Showcase writes (#124): a bucket of their own, community-sized.
  const showcaseLimit = createWriteLimit({
    maxPerWindow: COMMUNITY_WRITES_PER_WINDOW,
  });
  const moderationLimit = createWriteLimit({
    maxPerWindow: MODERATION_WRITES_PER_WINDOW,
  });
  const plannerLimit = createWriteLimit({
    maxPerWindow: PLANNER_WRITES_PER_WINDOW,
  });
  // #40 40f: an export reads every own table, so it is limited like a write.
  const exportLimit = createWriteLimit({ maxPerWindow: EXPORTS_PER_WINDOW });
  const admitWrite = (
    limit: ReturnType<typeof createWriteLimit>,
    request: FastifyRequest,
    reply: FastifyReply,
  ) => {
    if (!request.userId) throw new Error('Unauthenticated request');
    const result = limit.check(request.userId);
    if ('ok' in result) return null;
    reply.header('Retry-After', String(result.retryAfterSeconds));
    return problem(
      request,
      reply,
      429,
      'rate_limited',
      'Please try again later.',
    );
  };
  app.decorateRequest('userId', null);
  app.decorateRequest('identity', null);
  app.get('/health', async () => healthResponseSchema.parse({ status: 'ok' }));
  registerHealth(app, health, healthTimeoutMs);
  app.register(
    async (v1) => {
      v1.addHook('onRequest', authenticate(auth));
      registerContentAdmin(v1, contentAdmin);
      registerAdminRoles(v1, adminRoles);
      registerAdminActions(v1, adminRoles, adminActions);
      registerAnalytics(v1, adminRoles, analytics);
      registerStudySessions(v1, studySessions, preferences);
      registerGradingJobs(v1, gradingJobs, (request, reply) =>
        admitWrite(submissionLimit, request, reply),
      );
      registerManualReviews(v1, manualReviews);
      registerPlacementPractical(v1, placementPractical, placementLimit);
      registerReviewQueue(v1, gradingQueue);
      registerNotifications(v1, notifications);
      registerHabits(v1, habits, preferences, streak);
      registerPlanner(v1, planner, preferences, plannerLimit);
      registerStreak(v1, streak, preferences);
      registerChallenges(v1, challenges, preferences);
      registerRewards(v1, rewards);
      registerMilestones(v1, milestones, progress, streak, preferences);
      registerCommunity(v1, community, preferences);
      registerShowcase(v1, showcase, showcaseLimit);
      registerModeration(v1, showcase, moderationLimit);
      registerCertificates(
        v1,
        certificates,
        progress,
        generateVerificationCode,
        generateShareCode,
      );
      v1.get('/tracks/front-end/releases', async (request, reply) => {
        const query = releaseHistoryQuerySchema.safeParse(request.query);
        if (!query.success)
          return problem(
            request,
            reply,
            400,
            'invalid_request',
            'The request is invalid.',
          );
        if (!releaseHistory)
          return problem(
            request,
            reply,
            503,
            'service_unavailable',
            'Release history is unavailable.',
          );
        try {
          return releaseHistoryResponseSchema.parse(
            await releaseHistory.list(query.data.before ?? null),
          );
        } catch {
          request.log.error(
            { category: 'release_history_read_failed' },
            'release history failed',
          );
          return problem(
            request,
            reply,
            503,
            'service_unavailable',
            'Release history is unavailable.',
          );
        }
      });
      v1.get('/tracks/front-end/releases/compare', async (request, reply) => {
        const query = releaseComparisonQuerySchema.safeParse(request.query);
        if (!query.success)
          return problem(
            request,
            reply,
            400,
            'invalid_request',
            'The request is invalid.',
          );
        if (!releaseHistory)
          return problem(
            request,
            reply,
            503,
            'service_unavailable',
            'Release history is unavailable.',
          );
        if (!request.userId) throw new Error('Unauthenticated request');
        const release = comparisonLimit.acquire(request.userId);
        if (release === 'rate')
          return problem(
            request,
            reply,
            429,
            'rate_limited',
            'Please try again later.',
          );
        if (release === 'busy')
          return problem(
            request,
            reply,
            503,
            'service_unavailable',
            'Release comparison is unavailable.',
          );
        try {
          const result = await releaseHistory.compare(
            query.data.prior,
            query.data.current,
          );
          if (
            typeof result !== 'object' ||
            result === null ||
            !('state' in result)
          )
            throw new Error();
          if (result.state === 'missing')
            return problem(
              request,
              reply,
              404,
              'release_not_found',
              'Release not found.',
            );
          if (result.state === 'stale')
            return problem(
              request,
              reply,
              409,
              'stale_release',
              'Reload history and choose again.',
            );
          if (result.state !== 'ok') throw new Error();
          const response = result as Record<string, unknown>;
          return releaseComparisonResponseSchema.parse({
            prior: response.prior,
            current: response.current,
            stages: response.stages,
            items: response.items,
          });
        } catch {
          request.log.error(
            { category: 'release_comparison_read_failed' },
            'release comparison failed',
          );
          return problem(
            request,
            reply,
            503,
            'service_unavailable',
            'Release comparison is unavailable.',
          );
        } finally {
          release();
        }
      });
      v1.get('/tracks/:trackKey', async (request, reply) => {
        const params = request.params as { trackKey?: unknown };
        const key = roadmapTrackKeySchema.safeParse(params.trackKey);
        if (!key.success)
          return problem(
            request,
            reply,
            400,
            'invalid_request',
            'The request is invalid.',
          );
        if (!roadmap)
          return problem(
            request,
            reply,
            503,
            'service_unavailable',
            'Roadmap storage is not configured.',
          );
        try {
          if (!request.userId) throw new Error('Unauthenticated request');
          return roadmapResponseSchema.parse(
            await roadmap.get(request.userId, key.data),
          );
        } catch (error) {
          request.log.error(
            { failure: failure(error) },
            'roadmap lookup failed',
          );
          return problem(
            request,
            reply,
            500,
            'internal_error',
            'Something went wrong.',
          );
        }
      });
      // Progress is calculated only for the verified token's user; the query
      // string is ignored.
      v1.get('/progress', async (request, reply) => {
        if (!progress)
          return problem(
            request,
            reply,
            503,
            'service_unavailable',
            'Progress storage is not configured.',
          );
        try {
          if (!request.userId) throw new Error('Unauthenticated request');
          const body = progressResponseSchema.parse(
            await progress.get(request.userId),
          );
          // Milestone badges are recorded from the server's own percentage,
          // best-effort: the body and status never change (#84c, D7).
          await recordMilestones(
            milestones,
            request.log,
            request.userId,
            body.version?.label,
            body.completion.full.percent,
          );
          return body;
        } catch {
          request.log.error({ category: 'progress_failed' }, 'progress failed');
          return problem(
            request,
            reply,
            500,
            'internal_error',
            'Something went wrong.',
          );
        }
      });
      // The profile is looked up only by the verified token's user id.
      v1.get('/me', async (request, reply) => {
        if (!profiles) {
          return problem(
            request,
            reply,
            503,
            'service_unavailable',
            'Profile storage is not configured.',
          );
        }
        try {
          const userId = request.userId;
          if (!userId) throw new Error('Unauthenticated request reached /me.');
          const profile = await profiles.getOrCreate(userId);
          return meResponseSchema.parse({
            id: userId,
            profile: {
              createdAt: profile.createdAt.toISOString(),
              updatedAt: profile.updatedAt.toISOString(),
            },
          });
        } catch (error) {
          request.log.error(
            { failure: failure(error) },
            'profile lookup failed',
          );
          return problem(
            request,
            reply,
            500,
            'internal_error',
            'Something went wrong.',
          );
        }
      });
      // #40 40f (AC-16): the caller's own data as a JSON download, read as
      // that learner only (the store takes the verified id, never a query,
      // header or body value). Failures log a fixed category and the #208
      // failure() shape (never the SQL or its parameters).
      v1.get('/me/export', async (request, reply) => {
        if (!dataExport)
          return problem(
            request,
            reply,
            503,
            'service_unavailable',
            'Data export is unavailable.',
          );
        const limited = admitWrite(exportLimit, request, reply);
        if (limited) return limited;
        try {
          const userId = request.userId;
          if (!userId) throw new Error('Unauthenticated export request.');
          const data = await dataExport.export(userId);
          reply
            .header(
              'content-disposition',
              'attachment; filename="elzero-data-export.json"',
            )
            .header('cache-control', 'private, no-store');
          return {
            format: 'elzero-learning-companion-export',
            version: 1,
            exportedAt: new Date().toISOString(),
            data,
          };
        } catch (error) {
          request.log.error(
            { category: 'data_export_failed', failure: failure(error) },
            'data export failed',
          );
          return problem(
            request,
            reply,
            500,
            'internal_error',
            'Something went wrong.',
          );
        }
      });
      // Preferences are read and written only for the verified token's user.
      const unavailable = (request: FastifyRequest, reply: FastifyReply) =>
        problem(
          request,
          reply,
          503,
          'service_unavailable',
          'Profile storage is not configured.',
        );
      const failed = (
        request: FastifyRequest,
        reply: FastifyReply,
        error: unknown,
      ) => {
        request.log.error(
          { failure: failure(error) },
          'preferences request failed',
        );
        return problem(
          request,
          reply,
          500,
          'internal_error',
          'Something went wrong.',
        );
      };
      v1.get('/me/preferences', async (request, reply) => {
        if (!preferences) return unavailable(request, reply);
        try {
          const userId = request.userId;
          if (!userId) throw new Error('Unauthenticated preferences request.');
          return preferencesResponse(await preferences.get(userId));
        } catch (error) {
          return failed(request, reply, error);
        }
      });
      v1.patch('/me/preferences', {
        // An empty, malformed or non-JSON body is an invalid request.
        errorHandler: (error, request, reply) =>
          error.code?.startsWith('FST_ERR_CTP_')
            ? invalidPreferences(request, reply, undefined)
            : failed(request, reply, error),
        handler: async (request, reply) => {
          if (!preferences) return unavailable(request, reply);
          const patch = preferencesPatchSchema.safeParse(request.body);
          if (!patch.success) {
            return invalidPreferences(request, reply, request.body);
          }
          try {
            const userId = request.userId;
            if (!userId) {
              throw new Error('Unauthenticated preferences request.');
            }
            return preferencesResponse(
              await preferences.update(userId, patch.data),
            );
          } catch (error) {
            return failed(request, reply, error);
          }
        },
      });
      // A self-reported completion for the verified token's user, recorded only
      // when the server finds the lesson's stage available.
      const progressFailed = (request: FastifyRequest, reply: FastifyReply) => {
        // The key, body and token stay out of the log.
        request.log.error(
          { category: 'lesson_progress_failed' },
          'lesson progress failed',
        );
        return problem(
          request,
          reply,
          500,
          'internal_error',
          'Something went wrong.',
        );
      };
      v1.put('/lessons/:id/progress', {
        // An empty, malformed or non-JSON body is an invalid request.
        errorHandler: (error, request, reply) =>
          error.code?.startsWith('FST_ERR_CTP_')
            ? problem(
                request,
                reply,
                400,
                'invalid_request',
                'The request is invalid.',
                [{ path: 'body', code: 'invalid_type' }],
              )
            : progressFailed(request, reply),
        handler: async (request, reply) => {
          // The lesson key, as on every other lesson route.
          const params = request.params as { id?: unknown };
          const id = contentKeySchema.safeParse(params.id);
          const key = idempotencyKeySchema.safeParse(
            request.headers['idempotency-key'],
          );
          const body = lessonProgressPutSchema.safeParse(request.body);
          if (!id.success || !key.success || !body.success)
            return problem(
              request,
              reply,
              400,
              'invalid_request',
              'The request is invalid.',
              [
                ...issuesAt('params.id', id),
                ...issuesAt('headers.idempotency-key', key),
                ...issuesAt('body', body),
              ],
            );
          const limited = admitWrite(progressLimit, request, reply);
          if (limited) return limited;
          if (!lessonProgress)
            return problem(
              request,
              reply,
              503,
              'service_unavailable',
              'Lesson progress storage is not configured.',
            );
          try {
            const userId = request.userId;
            if (!userId) throw new Error('Unauthenticated progress request.');
            const result = await lessonProgress.complete(
              userId,
              id.data,
              key.data,
              body.data.instance,
            );
            switch (result.outcome) {
              case 'not_found':
                return problem(
                  request,
                  reply,
                  404,
                  'lesson_not_found',
                  'Lesson not found.',
                );
              case 'locked':
                return problem(
                  request,
                  reply,
                  403,
                  'stage_locked',
                  'Complete the earlier stages first.',
                );
              case 'key_conflict':
                return problem(
                  request,
                  reply,
                  409,
                  'idempotency_key_reused',
                  'This idempotency key was used for another lesson.',
                );
              // The key now names another publication of the lesson (#187).
              case 'lesson_changed':
                return problem(
                  request,
                  reply,
                  409,
                  'lesson_changed',
                  'This lesson was updated. Reload it, then mark it again.',
                );
            }
            const { record } = result;
            return lessonProgressResponseSchema.parse({
              lessonKey: id.data,
              progress: {
                status: 'completed',
                evidenceSource: record.evidenceSource,
                verificationStatus: record.verificationStatus,
                completedAt: record.completedAt.toISOString(),
              },
              stageAccess: { state: result.stageAccess },
            });
          } catch {
            return progressFailed(request, reply);
          }
        },
      });
      // A lesson with its course outline, read for the verified token's user.
      // A locked stage is refused; an unknown one is served.
      v1.get('/lessons/:id', async (request, reply) => {
        const { id } = request.params as { id: string };
        if (!lessons)
          return problem(
            request,
            reply,
            503,
            'service_unavailable',
            'Lessons are not configured.',
          );
        try {
          const userId = request.userId;
          if (!userId) throw new Error('Unauthenticated lesson request.');
          const result = await lessons.get(userId, id);
          if (result.outcome !== 'ok')
            return result.outcome === 'locked'
              ? problem(
                  request,
                  reply,
                  403,
                  'stage_locked',
                  'Complete the earlier stages first.',
                )
              : problem(
                  request,
                  reply,
                  404,
                  'lesson_not_found',
                  'Lesson not found.',
                );
          const { lesson, course, outline, instance } = result.lesson;
          const numbered = outline.map((item, index) => ({
            ...item,
            number: index + 1,
          }));
          const position = numbered.findIndex(
            (item) => item.key === lesson.key,
          );
          const current = numbered[position];
          if (!current) throw new Error('Lesson is missing from its outline.');
          return lessonResponseSchema.parse({
            lesson: {
              ...lesson,
              number: current.number,
              completion: lesson.completion
                ? {
                    status: 'completed',
                    evidenceSource: 'self_report',
                    verificationStatus: 'unverified',
                    completedAt: new Date(
                      lesson.completion.completedAt,
                    ).toISOString(),
                  }
                : null,
              // The published item's opaque mark (#187 item 3), never its id.
              ...(instance !== undefined && { instance }),
            },
            course,
            video: lessonVideo(course.key, current.number),
            outline: numbered,
            previousKey: numbered[position - 1]?.key ?? null,
            nextKey: numbered[position + 1]?.key ?? null,
          });
        } catch {
          // The key, user and token stay out of the log.
          request.log.error({ category: 'lesson_failed' }, 'lesson failed');
          return problem(
            request,
            reply,
            500,
            'internal_error',
            'Something went wrong.',
          );
        }
      });
      // The verified token user's private note for a lesson. Like lesson
      // reads, a locked stage is refused and an unknown one is served. The
      // note text never reaches a log.
      const noteFailed = (request: FastifyRequest, reply: FastifyReply) => {
        // The key, user, body and token stay out of the log.
        request.log.error(
          { category: 'lesson_note_failed' },
          'lesson note failed',
        );
        return problem(
          request,
          reply,
          500,
          'internal_error',
          'Something went wrong.',
        );
      };
      const notesUnavailable = (request: FastifyRequest, reply: FastifyReply) =>
        problem(
          request,
          reply,
          503,
          'service_unavailable',
          'Lesson notes are not configured.',
        );
      const noteRefused = (
        request: FastifyRequest,
        reply: FastifyReply,
        outcome: 'locked' | 'not_found',
      ) =>
        outcome === 'locked'
          ? problem(
              request,
              reply,
              403,
              'stage_locked',
              'Complete the earlier stages first.',
            )
          : problem(
              request,
              reply,
              404,
              'lesson_not_found',
              'Lesson not found.',
            );
      v1.get('/lessons/:id/notes', async (request, reply) => {
        const { id } = request.params as { id: string };
        if (!notes) return notesUnavailable(request, reply);
        try {
          const userId = request.userId;
          if (!userId) throw new Error('Unauthenticated note request.');
          const result = await notes.get(userId, id);
          if (result.outcome !== 'ok')
            return noteRefused(request, reply, result.outcome);
          return lessonNoteResponseSchema.parse({
            note: noteResponse(result.note),
          });
        } catch {
          return noteFailed(request, reply);
        }
      });
      // Saves only when baseVersion matches the stored version. Otherwise a
      // 409 note_conflict carries the server's note and nothing is written.
      v1.put('/lessons/:id/notes', {
        // An empty, malformed or non-JSON body is an invalid request.
        errorHandler: (error, request, reply) =>
          error.code?.startsWith('FST_ERR_CTP_')
            ? problem(
                request,
                reply,
                400,
                'invalid_request',
                'The request is invalid.',
                [{ path: 'body', code: 'invalid_type' }],
              )
            : noteFailed(request, reply),
        handler: async (request, reply) => {
          const { id } = request.params as { id: string };
          const body = lessonNotePutSchema.safeParse(request.body);
          if (!body.success)
            return problem(
              request,
              reply,
              400,
              'invalid_request',
              'The request is invalid.',
              issuesAt('body', body),
            );
          if (!notes) return notesUnavailable(request, reply);
          try {
            const userId = request.userId;
            if (!userId) throw new Error('Unauthenticated note request.');
            const result = await notes.save(userId, id, body.data);
            if (result.outcome === 'conflict')
              return problem(
                request,
                reply,
                409,
                'note_conflict',
                'The note was changed on another device.',
                { note: noteResponse(result.note) },
              );
            if (result.outcome !== 'ok')
              return noteRefused(request, reply, result.outcome);
            return lessonNoteResponseSchema.parse({
              note: noteResponse(result.note),
            });
          } catch {
            return noteFailed(request, reply);
          }
        },
      });
      // The verified token user's private editor draft for an assignment
      // (#126): HTML and CSS, and the script of a JavaScript exercise (#125). Like notes, a locked stage is refused and an
      // unknown one is served. The draft is inert text: it is stored and
      // returned, never parsed, rendered or run, and never reaches a log.
      const draftFailed = (request: FastifyRequest, reply: FastifyReply) => {
        // The key, user, draft and token stay out of the log.
        request.log.error(
          { category: 'code_draft_failed' },
          'code draft failed',
        );
        return problem(
          request,
          reply,
          500,
          'internal_error',
          'Something went wrong.',
        );
      };
      const draftsUnavailable = (
        request: FastifyRequest,
        reply: FastifyReply,
      ) =>
        problem(
          request,
          reply,
          503,
          'service_unavailable',
          'Code drafts are not configured.',
        );
      const draftRefused = (
        request: FastifyRequest,
        reply: FastifyReply,
        outcome: 'locked' | 'not_found',
      ) =>
        outcome === 'locked'
          ? problem(
              request,
              reply,
              403,
              'stage_locked',
              'Complete the earlier stages first.',
            )
          : problem(
              request,
              reply,
              404,
              'assignment_not_found',
              'Assignment not found.',
            );
      v1.get('/assignments/:id/draft', async (request, reply) => {
        const { id } = request.params as { id: string };
        if (!drafts) return draftsUnavailable(request, reply);
        try {
          const userId = request.userId;
          if (!userId) throw new Error('Unauthenticated draft request.');
          const result = await drafts.get(userId, id);
          if (result.outcome !== 'ok')
            return draftRefused(request, reply, result.outcome);
          return codeDraftResponseSchema.parse({
            draft: draftResponse(result.draft),
          });
        } catch {
          return draftFailed(request, reply);
        }
      });
      // Saves only when baseVersion matches the stored version. Otherwise a
      // 409 draft_conflict carries the server's draft and nothing is written.
      v1.put('/assignments/:id/draft', {
        // Two fields of 50,000 characters stay well under 1 MiB, even escaped.
        bodyLimit: 1048576,
        // An empty, malformed, non-JSON or oversized body is invalid.
        errorHandler: (error, request, reply) =>
          error.code?.startsWith('FST_ERR_CTP_')
            ? problem(
                request,
                reply,
                400,
                'invalid_request',
                'The request is invalid.',
                [{ path: 'body', code: 'invalid_type' }],
              )
            : draftFailed(request, reply),
        handler: async (request, reply) => {
          const { id } = request.params as { id: string };
          const body = codeDraftPutSchema.safeParse(request.body);
          if (!body.success)
            return problem(
              request,
              reply,
              400,
              'invalid_request',
              'The request is invalid.',
              issuesAt('body', body),
            );
          if (!drafts) return draftsUnavailable(request, reply);
          const limited = admitWrite(draftLimit, request, reply);
          if (limited) return limited;
          try {
            const userId = request.userId;
            if (!userId) throw new Error('Unauthenticated draft request.');
            const result = await drafts.save(userId, id, body.data);
            if (result.outcome === 'conflict')
              return problem(
                request,
                reply,
                409,
                'draft_conflict',
                'The draft was changed on another device.',
                codeDraftConflictDetailsSchema.parse({
                  draft: draftResponse(result.draft),
                }),
              );
            if (result.outcome !== 'ok')
              return draftRefused(request, reply, result.outcome);
            return codeDraftResponseSchema.parse({
              draft: draftResponse(result.draft),
            });
          } catch {
            return draftFailed(request, reply);
          }
        },
      });
      // An assignment with its group and the caller's latest submission. A
      // locked stage is refused; an unknown one is served.
      v1.get('/assignments/:id', async (request, reply) => {
        const { id } = request.params as { id: string };
        if (!assignments)
          return problem(
            request,
            reply,
            503,
            'service_unavailable',
            'Assignments are not configured.',
          );
        try {
          const userId = request.userId;
          if (!userId) throw new Error('Unauthenticated assignment request.');
          const result = await assignments.get(userId, id);
          if (result.outcome !== 'ok')
            return result.outcome === 'locked'
              ? problem(
                  request,
                  reply,
                  403,
                  'stage_locked',
                  'Complete the earlier stages first.',
                )
              : problem(
                  request,
                  reply,
                  404,
                  'assignment_not_found',
                  'Assignment not found.',
                );
          const { latestSubmission, ...read } = result.assignment;
          // #41 41b: the learner's check and review results for their
          // latest submission (none without one). A failed lookup sends null
          // and leaves the rest of the answer as it is.
          let results: AssignmentResults | null | undefined;
          if (latestSubmission && assignments.results)
            try {
              results = await assignments.results(userId, latestSubmission.id);
            } catch {
              // The key, user and token stay out of the log.
              request.log.error(
                { category: 'assignment_results_failed' },
                'assignment results failed',
              );
              results = null;
            }
          return assignmentResponseSchema.parse({
            ...read,
            latestSubmission:
              latestSubmission && submissionResponse(latestSubmission),
            ...(results !== undefined && { results }),
          });
        } catch {
          // The key, user and token stay out of the log.
          request.log.error(
            { category: 'assignment_failed' },
            'assignment failed',
          );
          return problem(
            request,
            reply,
            500,
            'internal_error',
            'Something went wrong.',
          );
        }
      });
      // A submitted, unverified GitHub link or on-platform code (0044) for
      // the verified token's user,
      // recorded unless the server finds the assignment's stage locked.
      const submissionFailed = (
        request: FastifyRequest,
        reply: FastifyReply,
      ) => {
        // The key, body, URL and token stay out of the log.
        request.log.error(
          { category: 'submission_failed' },
          'submission failed',
        );
        return problem(
          request,
          reply,
          500,
          'internal_error',
          'Something went wrong.',
        );
      };
      const submissionsUnavailable = (
        request: FastifyRequest,
        reply: FastifyReply,
      ) =>
        problem(
          request,
          reply,
          503,
          'service_unavailable',
          'Submissions are not configured.',
        );
      v1.post('/submissions', {
        // An empty, malformed or non-JSON body is an invalid request.
        errorHandler: (error, request, reply) =>
          error.code?.startsWith('FST_ERR_CTP_')
            ? problem(
                request,
                reply,
                400,
                'invalid_request',
                'The request is invalid.',
                [{ path: 'body', code: 'invalid_type' }],
              )
            : submissionFailed(request, reply),
        handler: async (request, reply) => {
          const key = idempotencyKeySchema.safeParse(
            request.headers['idempotency-key'],
          );
          const body = submissionCreateSchemaFor(request.body).safeParse(
            request.body,
          );
          if (!key.success || !body.success)
            return problem(
              request,
              reply,
              400,
              'invalid_request',
              'The request is invalid.',
              [
                ...issuesAt('headers.idempotency-key', key),
                ...issuesAt('body', body),
              ],
            );
          const limited = admitWrite(submissionLimit, request, reply);
          if (limited) return limited;
          if (!assignments) return submissionsUnavailable(request, reply);
          try {
            const userId = request.userId;
            if (!userId) throw new Error('Unauthenticated submission request.');
            // A link, or the code of an on-platform task (0044). Code is
            // taken only for an assignment that has a task here; it is
            // stored as inert text and never run by the API.
            let result;
            if ('code' in body.data) {
              const task = taskFor(body.data.assignmentKey);
              if (!task)
                return problem(
                  request,
                  reply,
                  400,
                  'invalid_request',
                  'The request is invalid.',
                  [{ path: 'body.code', code: 'not_on_platform' }],
                );
              // The starter alone, or nothing, is not a submission.
              if (!wroteCode(task.starter, body.data.code))
                return problem(
                  request,
                  reply,
                  400,
                  'invalid_request',
                  'The request is invalid.',
                  [{ path: 'body.code', code: 'nothing_written' }],
                );
              if (!assignments.submitCode)
                return submissionsUnavailable(request, reply);
              result = await assignments.submitCode(
                userId,
                body.data,
                key.data,
              );
            } else
              result = await assignments.submit(userId, body.data, key.data);
            switch (result.outcome) {
              case 'not_found':
                return problem(
                  request,
                  reply,
                  404,
                  'assignment_not_found',
                  'Assignment not found.',
                );
              case 'locked':
                return problem(
                  request,
                  reply,
                  403,
                  'stage_locked',
                  'Complete the earlier stages first.',
                );
              case 'key_conflict':
                return problem(
                  request,
                  reply,
                  409,
                  'idempotency_key_reused',
                  'This idempotency key was used for another submission.',
                );
              case 'storage_full':
                return problem(
                  request,
                  reply,
                  409,
                  'submission_storage_full',
                  'Your stored code submissions reached the size limit.',
                );
            }
            return reply.code(201).send(
              submissionResponseSchema.parse({
                submission: submissionResponse(result.submission),
              }),
            );
          } catch {
            return submissionFailed(request, reply);
          }
        },
      });
      // Only the owner can read a submission. Malformed, unknown and other
      // learners' ids all get the same 404.
      v1.get('/submissions/:id', async (request, reply) => {
        const { id } = request.params as { id: string };
        if (!assignments) return submissionsUnavailable(request, reply);
        try {
          const userId = request.userId;
          if (!userId) throw new Error('Unauthenticated submission request.');
          const result = await assignments.getSubmission(userId, id);
          if (result.outcome !== 'ok')
            return problem(
              request,
              reply,
              404,
              'submission_not_found',
              'Submission not found.',
            );
          return submissionResponseSchema.parse({
            submission: submissionResponse(result.submission),
          });
        } catch {
          return submissionFailed(request, reply);
        }
      });
      // Theory-only placement attempts for the verified token's user. Unknown
      // stages, and attempts that are missing or owned by someone else, get
      // the same 404. Ids, answers and prompts stay out of the log.
      const placementFailed = (
        request: FastifyRequest,
        reply: FastifyReply,
      ) => {
        request.log.error({ category: 'placement_failed' }, 'placement failed');
        return problem(
          request,
          reply,
          500,
          'internal_error',
          'Something went wrong.',
        );
      };
      const placementUnavailable = (
        request: FastifyRequest,
        reply: FastifyReply,
      ) =>
        problem(
          request,
          reply,
          503,
          'service_unavailable',
          'Placement is not configured.',
        );
      const attemptNotFound = (request: FastifyRequest, reply: FastifyReply) =>
        problem(
          request,
          reply,
          404,
          'placement_attempt_not_found',
          'Placement attempt not found.',
        );
      v1.post('/placement/:stageId/attempts', async (request, reply) => {
        const { stageId } = request.params as { stageId: string };
        const limited = admitWrite(placementLimit, request, reply);
        if (limited) return limited;
        if (!placement) return placementUnavailable(request, reply);
        try {
          const userId = request.userId;
          if (!userId) throw new Error('Unauthenticated placement request.');
          const result = await placement.start(userId, stageId);
          if (
            result.outcome === 'retry_cooldown' ||
            result.outcome === 'attempt_locked'
          )
            return problem(
              request,
              reply,
              403,
              result.outcome,
              result.outcome === 'attempt_locked'
                ? 'Placement attempts for this stage are locked for now.'
                : 'Wait before retrying this placement test.',
              { retryEligibleAt: result.retryEligibleAt.toISOString() },
            );
          if (result.outcome === 'result_pending')
            return problem(
              request,
              reply,
              409,
              'placement_result_pending',
              'Your last placement attempt for this stage is waiting for its result.',
              result.attemptId === undefined
                ? undefined
                : { attemptId: result.attemptId },
            );
          if (result.outcome !== 'ok')
            return problem(
              request,
              reply,
              404,
              'placement_not_found',
              'No placement test is available for this stage.',
            );
          return reply.code(201).send(attemptResponse(result.attempt));
        } catch {
          return placementFailed(request, reply);
        }
      });
      v1.get('/placement/attempts/:id/questions', async (request, reply) => {
        const { id } = request.params as { id: string };
        if (!placement) return placementUnavailable(request, reply);
        try {
          const userId = request.userId;
          if (!userId) throw new Error('Unauthenticated placement request.');
          const result = await placement.questions(userId, id);
          if (result.outcome !== 'ok') return attemptNotFound(request, reply);
          return placementQuestionsResponseSchema.parse({
            questions: result.questions,
          });
        } catch {
          return placementFailed(request, reply);
        }
      });
      v1.post('/placement/attempts/:id/submit', {
        // An empty, malformed or non-JSON body is an invalid request.
        errorHandler: (error, request, reply) =>
          error.code?.startsWith('FST_ERR_CTP_')
            ? problem(
                request,
                reply,
                400,
                'invalid_request',
                'The request is invalid.',
                [{ path: 'body', code: 'invalid_type' }],
              )
            : placementFailed(request, reply),
        handler: async (request, reply) => {
          const { id } = request.params as { id: string };
          const body = placementSubmitSchema.safeParse(request.body);
          if (!body.success)
            return problem(
              request,
              reply,
              400,
              'invalid_request',
              'The request is invalid.',
              issuesAt('body', body),
            );
          const limited = admitWrite(placementLimit, request, reply);
          if (limited) return limited;
          if (!placement) return placementUnavailable(request, reply);
          try {
            const userId = request.userId;
            if (!userId) throw new Error('Unauthenticated placement request.');
            const result = await placement.submit(
              userId,
              id,
              body.data.answers,
            );
            switch (result.outcome) {
              case 'not_found':
                return attemptNotFound(request, reply);
              case 'invalid_answers':
                return problem(
                  request,
                  reply,
                  400,
                  'invalid_request',
                  'The request is invalid.',
                  [{ path: 'body.answers', code: 'unknown_question' }],
                );
              case 'already_submitted':
                return problem(
                  request,
                  reply,
                  409,
                  'placement_attempt_submitted',
                  'This placement attempt was already submitted.',
                );
            }
            return attemptResponse(result.attempt);
          } catch {
            return placementFailed(request, reply);
          }
        },
      });
      v1.get('/placement/attempts/:id/result', async (request, reply) => {
        const { id } = request.params as { id: string };
        if (!placement) return placementUnavailable(request, reply);
        try {
          const userId = request.userId;
          if (!userId) throw new Error('Unauthenticated placement request.');
          const result = await placement.get(userId, id);
          if (result.outcome !== 'ok') return attemptNotFound(request, reply);
          return attemptResponse(result.attempt);
        } catch {
          return placementFailed(request, reply);
        }
      });
    },
    { prefix: '/v1' },
  );
  // Public certificate verification and shared links: their own plugin, so
  // the authenticate hook above never runs for them.
  app.register(
    async (open) => {
      certificateVerification.register(open);
      certificateSharing.register(open);
    },
    { prefix: '/v1' },
  );
  return app;
}
