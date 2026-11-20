import Fastify, { type FastifyLoggerOptions } from 'fastify';
import { healthResponseSchema, meResponseSchema } from '@elzero/shared';
import { authenticate, type AuthConfig } from './auth.js';

export type AppOptions = {
  auth?: AuthConfig | null;
  logStream?: FastifyLoggerOptions['stream'];
};

export function createApp({ auth = null, logStream }: AppOptions = {}) {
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
      v1.get('/me', async (request) =>
        meResponseSchema.parse({ id: request.userId }),
      );
    },
    { prefix: '/v1' },
  );
  return app;
}
