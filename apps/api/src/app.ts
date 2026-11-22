import Fastify, {
  type FastifyLoggerOptions,
  type FastifyReply,
  type FastifyRequest,
} from 'fastify';
import type {
  ContentAdminStore,
  LessonProgressStore,
  LessonStore,
  PreferenceStore,
  Preferences,
  ProfileStore,
  RoadmapStore,
  ReleaseHistoryStore,
} from '@elzero/database';
import {
  healthResponseSchema,
  idempotencyKeySchema,
  lessonIdSchema,
  lessonProgressPutSchema,
  lessonProgressResponseSchema,
  lessonResponseSchema,
  meResponseSchema,
  preferencesPatchSchema,
  preferencesResponseSchema,
  problemDetailsSchema,
  roadmapResponseSchema,
  releaseHistoryQuerySchema,
  releaseHistoryResponseSchema,
  releaseComparisonQuerySchema,
  releaseComparisonResponseSchema,
  roadmapTrackKeySchema,
} from '@elzero/shared';
import { registerContentAdmin } from './content-admin.js';
import { authenticate, type AuthConfig } from './auth.js';
import { createComparisonLimit } from './comparison-limit.js';
import { lessonVideo } from './lesson-videos.js';

export type AppOptions = {
  contentAdmin?: ContentAdminStore | null;
  auth?: AuthConfig | null;
  profiles?: ProfileStore | null;
  preferences?: PreferenceStore | null;
  roadmap?: RoadmapStore | null;
  releaseHistory?: ReleaseHistoryStore | null;
  lessonProgress?: LessonProgressStore | null;
  lessons?: LessonStore | null;
  logStream?: FastifyLoggerOptions['stream'];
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
  logStream,
}: AppOptions = {}) {
  const app = Fastify({
    logger: {
      redact: ['req.headers.authorization', 'headers.authorization'],
      serializers: {
        req: (request: { method?: string; url?: string }) => ({
          method: request.method,
          url: request.url?.split('?')[0],
        }),
      },
      ...(logStream && { stream: logStream }),
    },
  });
  const comparisonLimit = createComparisonLimit();
  app.decorateRequest('userId', null);
  app.get('/health', async () => healthResponseSchema.parse({ status: 'ok' }));
  app.register(
    async (v1) => {
      v1.addHook('onRequest', authenticate(auth));
      registerContentAdmin(v1, contentAdmin);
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
          request.log.error({ err: error }, 'roadmap lookup failed');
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
          request.log.error({ err: error }, 'profile lookup failed');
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
        request.log.error({ err: error }, 'preferences request failed');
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
          const params = request.params as { id?: unknown };
          const id = lessonIdSchema.safeParse(params.id);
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
              case 'unknown':
                return problem(
                  request,
                  reply,
                  403,
                  'stage_access_unknown',
                  'This stage cannot be recorded yet.',
                );
              case 'key_conflict':
                return problem(
                  request,
                  reply,
                  409,
                  'idempotency_key_reused',
                  'This idempotency key was used for another lesson.',
                );
            }
            const { record } = result;
            return lessonProgressResponseSchema.parse({
              lessonId: record.lessonId,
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
          const { lesson, course, outline } = result.lesson;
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
            lesson: { ...lesson, number: current.number },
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
    },
    { prefix: '/v1' },
  );
  return app;
}
