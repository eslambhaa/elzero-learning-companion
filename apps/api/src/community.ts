import type { CommunityStore } from '@elzero/database';
import {
  checkAlias,
  communityAliasSchema,
  communityConfig,
  communityJoinSchema,
  communityStatusSchema,
  leaderboardQuerySchema,
  leaderboardResponseSchema,
  problemDetailsSchema,
} from '@elzero/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

const errors = {
  unauthenticated: [401, 'Sign in to continue.'],
  invalid_request: [400, 'The request is invalid.'],
  invalid_alias: [400, 'Choose another alias.'],
  below_threshold: [403, 'The community opens at 50% of the Full Track.'],
  not_joined: [404, 'Join the community first.'],
  already_joined: [409, 'You already joined the community.'],
  alias_taken: [409, 'This alias is taken.'],
  internal_error: [500, 'Something went wrong.'],
  service_unavailable: [503, 'The community is not configured.'],
} as const;
type Code = keyof typeof errors;

function reject(
  request: FastifyRequest,
  reply: FastifyReply,
  code: Code,
  details?: unknown,
) {
  const [status, message] = errors[code];
  return reply.code(status).send(
    problemDetailsSchema.parse({
      code,
      message,
      requestId: request.id,
      ...(details !== undefined && { details }),
    }),
  );
}

const eligible = (pct: number) => pct >= communityConfig.joinThresholdPct;

// Community gate and opt-in pseudonym leaderboard (B033). The learner is the
// verified caller; eligibility comes from the server Full Track % only, and
// the database function re-checks it on join. Nobody is listed without an
// explicit join, and no output or log carries a user id.
export function registerCommunity(
  v1: FastifyInstance,
  store: CommunityStore | null,
) {
  const guarded =
    (
      handler: (
        userId: string,
        request: FastifyRequest,
        reply: FastifyReply,
        store: CommunityStore,
      ) => Promise<unknown>,
    ) =>
    async (request: FastifyRequest, reply: FastifyReply) => {
      const userId = request.userId;
      if (!userId) return reject(request, reply, 'unauthenticated');
      if (!store) return reject(request, reply, 'service_unavailable');
      try {
        return await handler(userId, request, reply, store);
      } catch (error) {
        if (hasCode(error)) return reject(request, reply, error.code);
        request.log.error({ category: 'community_failed' }, 'community failed');
        return reject(request, reply, 'internal_error');
      }
    };

  // Returns the alias or sends a 400; the reason is safe to show.
  const aliasFrom = (
    request: FastifyRequest,
    reply: FastifyReply,
    value: string,
  ) => {
    const result = checkAlias(value, request.identity ?? { email: null });
    if (result.ok) return result.alias;
    reject(request, reply, 'invalid_alias', { reason: result.reason });
    return null;
  };

  v1.get(
    '/community',
    guarded(async (userId, _request, _reply, store) => {
      const { fullTrackPct, joined, alias } = await store.status(userId);
      return communityStatusSchema.parse({
        joined,
        ...(alias && { alias }),
        ...(eligible(fullTrackPct) && { invitation_eligible: true }),
      });
    }),
  );

  v1.post(
    '/community/join',
    guarded(async (userId, request, reply, store) => {
      const body = communityJoinSchema.safeParse(request.body);
      if (!body.success) return reject(request, reply, 'invalid_request');
      const alias = aliasFrom(request, reply, body.data.alias);
      if (!alias) return reply;
      await store.join(userId, alias);
      return reply.code(204).send();
    }),
  );

  v1.put(
    '/community/alias',
    guarded(async (userId, request, reply, store) => {
      const body = communityAliasSchema.safeParse(request.body);
      if (!body.success) return reject(request, reply, 'invalid_request');
      const alias = aliasFrom(request, reply, body.data.alias);
      if (!alias) return reply;
      await store.setAlias(userId, alias);
      return reply.code(204).send();
    }),
  );

  v1.delete(
    '/community',
    guarded(async (userId, _request, reply, store) => {
      await store.withdraw(userId);
      return reply.code(204).send();
    }),
  );

  // Visible only to learners past the gate, like the invitation.
  v1.get(
    '/community/leaderboard',
    guarded(async (userId, request, reply, store) => {
      const query = leaderboardQuerySchema.safeParse(request.query);
      if (!query.success) return reject(request, reply, 'invalid_request');
      if (!eligible((await store.status(userId)).fullTrackPct))
        return reject(request, reply, 'below_threshold');
      return leaderboardResponseSchema.parse({
        rows: await store.leaderboard(query.data.limit, query.data.offset),
      });
    }),
  );
}

// A store failure with a known code (CommunityError); anything else is a 500.
function hasCode(error: unknown): error is { code: Code } {
  const code = (error as { code?: unknown } | null)?.code;
  return (
    typeof code === 'string' &&
    ['below_threshold', 'already_joined', 'alias_taken', 'not_joined'].includes(
      code,
    )
  );
}
