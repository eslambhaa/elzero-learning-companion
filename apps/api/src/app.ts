import Fastify, {
  type FastifyLoggerOptions,
  type FastifyReply,
  type FastifyRequest,
} from 'fastify';
import type { ProfileStore } from '@elzero/database';
import {
  healthResponseSchema,
  meResponseSchema,
  problemDetailsSchema,
} from '@elzero/shared';
import { authenticate, type AuthConfig } from './auth.js';

export type AppOptions = {
  auth?: AuthConfig | null;
  profiles?: ProfileStore | null;
  logStream?: FastifyLoggerOptions['stream'];
};

function problem(
  request: FastifyRequest,
  reply: FastifyReply,
  status: number,
  code: string,
  message: string,
) {
  return reply
    .code(status)
    .send(problemDetailsSchema.parse({ code, message, requestId: request.id }));
}

export function createApp({
  auth = null,
  profiles = null,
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
    },
    { prefix: '/v1' },
  );
  return app;
}
