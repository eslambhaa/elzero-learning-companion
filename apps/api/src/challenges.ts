import type { PreferenceStore, ChallengeStore } from '@elzero/database';
import { problemDetailsSchema, challengesResponseSchema } from '@elzero/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

const errors = {
  unauthenticated: [401, 'Sign in to continue.'],
  internal_error: [500, 'Something went wrong.'],
  service_unavailable: [503, 'Challenges are not configured.'],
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

// Read-only verified challenges of the caller (B028): period, progress and
// target. There is no write endpoint. Awards are to be made on the server by
// evaluateAndAward (@elzero/database), which is not wired to any verified
// award path yet, so no challenge XP is awarded today. Taking an award back
// when its evidence is reversed (reconcileAfterReversal and
// reverseVerifiedEvent, #130) is not wired to any route either.
export function registerChallenges(
  v1: FastifyInstance,
  store: ChallengeStore | null,
  preferences: PreferenceStore | null,
) {
  v1.get('/challenges', async (request, reply) => {
    const userId = request.userId;
    if (!userId) return reject(request, reply, 'unauthenticated');
    if (!store) return reject(request, reply, 'service_unavailable');
    try {
      const saved = preferences ? await preferences.get(userId) : null;
      return challengesResponseSchema.parse({
        challenges: await store.statusFor(userId, saved?.timeZone, new Date()),
      });
    } catch {
      request.log.error(
        { category: 'challenges_failed' },
        'challenges read failed',
      );
      return reject(request, reply, 'internal_error');
    }
  });
}
