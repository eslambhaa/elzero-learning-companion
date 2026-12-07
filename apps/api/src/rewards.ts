import type { XpStore } from '@elzero/database';
import { problemDetailsSchema, rewardsResponseSchema } from '@elzero/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

const errors = {
  unauthenticated: [401, 'Sign in to continue.'],
  internal_error: [500, 'Something went wrong.'],
  service_unavailable: [503, 'Rewards are not configured.'],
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

// Read-only XP, level and badges of the verified caller (B027). XP is awarded
// by the server only; there is no write endpoint.
export function registerRewards(v1: FastifyInstance, store: XpStore | null) {
  v1.get('/rewards', async (request, reply) => {
    const userId = request.userId;
    if (!userId) return reject(request, reply, 'unauthenticated');
    if (!store) return reject(request, reply, 'service_unavailable');
    try {
      return rewardsResponseSchema.parse(await store.rewardsFor(userId));
    } catch {
      request.log.error({ category: 'rewards_failed' }, 'rewards read failed');
      return reject(request, reply, 'internal_error');
    }
  });
}
