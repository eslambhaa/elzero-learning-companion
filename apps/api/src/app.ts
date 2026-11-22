import Fastify, {
  type FastifyLoggerOptions,
  type FastifyReply,
  type FastifyRequest,
} from 'fastify';
import type {
  ContentAdminStore,
  PreferenceStore,
  Preferences,
  ProfileStore,
  RoadmapStore,
} from '@elzero/database';
import {
  healthResponseSchema,
  meResponseSchema,
  preferencesPatchSchema,
  preferencesResponseSchema,
  problemDetailsSchema,
  roadmapResponseSchema,
  roadmapTrackKeySchema,
} from '@elzero/shared';
import { registerContentAdmin } from './content-admin.js';
import { authenticate, type AuthConfig } from './auth.js';

export type AppOptions = {
  contentAdmin?: ContentAdminStore | null;
  auth?: AuthConfig | null;
  profiles?: ProfileStore | null;
  preferences?: PreferenceStore | null;
  roadmap?: RoadmapStore | null;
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

export function createApp({
  contentAdmin = null,
  auth = null,
  profiles = null,
  preferences = null,
  roadmap = null,
  logStream,
}: AppOptions = {}) {
  const app = Fastify({
    logger: {
      redact: ['req.headers.authorization', 'headers.authorization'],
      ...(logStream && { stream: logStream }),
    },
  });
  app.decorateRequest('userId', null);
  app.get('/health', async () => healthResponseSchema.parse({ status: 'ok' }));
  app.register(
    async (v1) => {
      v1.addHook('onRequest', authenticate(auth));
      registerContentAdmin(v1, contentAdmin);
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
    },
    { prefix: '/v1' },
  );
  return app;
}
