import Fastify from 'fastify';
import { healthResponseSchema } from '@elzero/shared';

export function createApp() {
  const app = Fastify({ logger: true });
  app.get('/health', async () => healthResponseSchema.parse({ status: 'ok' }));
  return app;
}
