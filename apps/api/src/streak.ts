import type { PreferenceStore, StreakStore } from '@elzero/database';
import { problemDetailsSchema, streakResponseSchema } from '@elzero/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

const errors = {
  unauthenticated: [401, 'Sign in to continue.'],
  internal_error: [500, 'Something went wrong.'],
  service_unavailable: [503, 'Streaks are not configured.'],
} as const;

function reject(
  request: FastifyRequest,
  reply: FastifyReply,
  code: keyof typeof errors,
) {
  const [status, message] = errors[code];
  return reply
    .code(status)
    .send(problemDetailsSchema.parse({ code, message, requestId: request.id }));
}

// Read-only streak of the verified caller (B030). Days are attributed by the
// server only; there is no write or grace-choice endpoint.
export function registerStreak(
  v1: FastifyInstance,
  store: StreakStore | null,
  preferences: PreferenceStore | null,
) {
  v1.get('/streak', async (request, reply) => {
    const userId = request.userId;
    if (!userId) return reject(request, reply, 'unauthenticated');
    if (!store) return reject(request, reply, 'service_unavailable');
    try {
      const saved = preferences ? await preferences.get(userId) : null;
      return streakResponseSchema.parse(
        await store.streakFor(userId, saved?.timeZone, new Date()),
      );
    } catch {
      request.log.error({ category: 'streak_failed' }, 'streak read failed');
      return reject(request, reply, 'internal_error');
    }
  });
}
