import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { HealthStore } from '@elzero/database';
import { dbHealthResponseSchema, type DbHealthResponse } from '@elzero/shared';
import { createWriteLimit } from './write-limit.js';

// GET /health/db (#42 42c), the uptime check's database probe. Public like
// /health: no auth, and any Authorization header is ignored. One limit is
// shared by every caller and runs before the database is asked, so a flood
// costs at most DB_HEALTH_CHECKS_PER_WINDOW queries a minute. The body is
// only { status }; a failure is logged by category, never with its error
// (a connection error can name the host or the role).
export const DB_HEALTH_CHECKS_PER_WINDOW = 30;
export const DB_HEALTH_TIMEOUT_MS = 2000;
const BUCKET = 'health-db';

export function registerHealth(
  app: FastifyInstance,
  store: HealthStore | null,
  timeoutMs = DB_HEALTH_TIMEOUT_MS,
) {
  const limit = createWriteLimit({ maxPerWindow: DB_HEALTH_CHECKS_PER_WINDOW });
  const send = (
    reply: FastifyReply,
    code: number,
    status: DbHealthResponse['status'],
  ) => reply.code(code).send(dbHealthResponseSchema.parse({ status }));
  app.get('/health/db', async (request: FastifyRequest, reply) => {
    reply.header('Cache-Control', 'no-store');
    const admitted = limit.check(BUCKET);
    if (!('ok' in admitted)) {
      reply.header('Retry-After', String(admitted.retryAfterSeconds));
      return send(reply, 429, 'rate_limited');
    }
    if (!store) return send(reply, 503, 'unavailable');
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        store.ping(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('health check timed out')),
            timeoutMs,
          );
        }),
      ]);
      return send(reply, 200, 'ok');
    } catch {
      request.log.error({ category: 'health_db_failed' }, 'health db failed');
      return send(reply, 503, 'unavailable');
    } finally {
      clearTimeout(timer);
    }
  });
}
