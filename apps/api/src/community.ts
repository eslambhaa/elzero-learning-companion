import type { CommunityStore, PreferenceStore } from '@elzero/database';
import {
  aliasSchema,
  checkAlias,
  communityAliasSchema,
  communityConfig,
  communityJoinSchema,
  communityReportSchema,
  communityStatusSchema,
  communityTargetSchema,
  friendChallengeCreatedSchema,
  friendChallengeCreateSchema,
  friendChallengeKeys,
  friendChallengesResponseSchema,
  friendRequestCreatedSchema,
  friendsResponseSchema,
  leaderboardQuerySchema,
  leaderboardResponseSchema,
  memberSearchQuerySchema,
  memberSearchResponseSchema,
  problemDetailsSchema,
} from '@elzero/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  COMMUNITY_SEARCHES_PER_WINDOW,
  COMMUNITY_WRITES_PER_WINDOW,
  createWriteLimit,
} from './write-limit.js';
import { isSuspended } from './showcase.js';

const knownChallengeKeys: ReadonlySet<string> = new Set(friendChallengeKeys);

const errors = {
  unauthenticated: [401, 'Sign in to continue.'],
  invalid_request: [400, 'The request is invalid.'],
  invalid_alias: [400, 'Choose another alias.'],
  below_threshold: [403, 'The community opens at 50% of the Full Track.'],
  not_joined: [404, 'Join the community first.'],
  already_joined: [409, 'You already joined the community.'],
  alias_taken: [409, 'This alias is taken.'],
  invalid_target: [400, 'You cannot do this to yourself.'],
  member_not_found: [404, 'No member with this exact pseudonym.'],
  already_friends: [409, 'You are already friends.'],
  incoming_request_exists: [409, 'This member already sent you a request.'],
  request_limit: [409, 'You have too many pending requests.'],
  request_not_found: [404, 'This request was not found.'],
  not_friends: [409, 'You can challenge friends only.'],
  challenge_exists: [409, 'You already have this challenge with this friend.'],
  incoming_challenge_exists: [409, 'This friend already challenged you.'],
  challenge_limit: [409, 'You have too many open challenges.'],
  challenge_not_found: [404, 'This challenge was not found.'],
  rate_limited: [429, 'Please try again later.'],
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
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

// Community gate and opt-in pseudonym leaderboard (B033). The learner is the
// verified caller; eligibility comes from the server Full Track % only, and
// the database function re-checks it on join. Nobody is listed without an
// explicit join, and no output or log carries a user id. preferences gives
// the inviter's time zone for friend challenges (UTC when missing).
export function registerCommunity(
  v1: FastifyInstance,
  store: CommunityStore | null,
  preferences: PreferenceStore | null = null,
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
        const code = codeOf(error);
        if (code) return reject(request, reply, code);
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
    guarded(async (userId, request, _reply, store) => {
      const { fullTrackPct, joined, alias } = await store.status(userId);
      // A moderator's suspension (#124); a failed check counts as none.
      const suspended = await isSuspended(v1, request, userId);
      return communityStatusSchema.parse({
        joined,
        ...(alias && { alias }),
        ...(eligible(fullTrackPct) && { invitation_eligible: true }),
        ...(suspended && { suspended: true }),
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
        rows: await store.leaderboard(
          userId,
          query.data.limit,
          query.data.offset,
        ),
      });
    }),
  );

  // Friends, blocks and reports (#34, 34a). Every route answers a hidden
  // member (withdrawn, blocked either way) exactly like an unknown alias.
  // Limits run before any store call; ids in paths are request ids only.
  const writeLimit = createWriteLimit({
    maxPerWindow: COMMUNITY_WRITES_PER_WINDOW,
  });
  const searchLimit = createWriteLimit({
    maxPerWindow: COMMUNITY_SEARCHES_PER_WINDOW,
  });
  const limited = (
    limit: ReturnType<typeof createWriteLimit>,
    userId: string,
    request: FastifyRequest,
    reply: FastifyReply,
  ) => {
    const result = limit.check(userId);
    if ('ok' in result) return false;
    reply.header('Retry-After', String(result.retryAfterSeconds));
    reject(request, reply, 'rate_limited');
    return true;
  };
  const write = (
    handler: (
      userId: string,
      request: FastifyRequest,
      reply: FastifyReply,
      store: CommunityStore,
    ) => Promise<unknown>,
  ) =>
    guarded(async (userId, request, reply, store) =>
      limited(writeLimit, userId, request, reply)
        ? reply
        : handler(userId, request, reply, store),
    );
  const param = (request: FastifyRequest, name: string) =>
    String((request.params as Record<string, unknown>)[name] ?? '');

  v1.get(
    '/community/members',
    guarded(async (userId, request, reply, store) => {
      if (limited(searchLimit, userId, request, reply)) return reply;
      const query = memberSearchQuerySchema.safeParse(request.query);
      if (!query.success) return reject(request, reply, 'invalid_request');
      const member = await store.findMember(userId, query.data.alias);
      if (!member) return reject(request, reply, 'member_not_found');
      return memberSearchResponseSchema.parse({
        alias: member.alias,
        full_track_pct: member.full_track_pct,
        relation: member.relation,
        ...(member.request_id && { request_id: member.request_id }),
      });
    }),
  );

  v1.get(
    '/community/friends',
    guarded(async (userId, _request, _reply, store) => {
      const rows = await store.relations(userId);
      const pct = (value: number | null) => value ?? 0;
      return friendsResponseSchema.parse({
        friends: rows
          .filter((row) => row.kind === 'friend')
          .map((row) => ({
            alias: row.alias,
            full_track_pct: pct(row.full_track_pct),
            since: row.at.toISOString(),
          })),
        ...Object.fromEntries(
          (['incoming', 'outgoing'] as const).map((kind) => [
            kind,
            rows
              .filter((row) => row.kind === kind)
              .map((row) => ({
                request_id: row.request_id,
                alias: row.alias,
                full_track_pct: pct(row.full_track_pct),
                sent_at: row.at.toISOString(),
              })),
          ]),
        ),
        blocked: rows
          .filter((row) => row.kind === 'blocked')
          .map((row) => ({
            alias: row.alias,
            blocked_at: row.at.toISOString(),
          })),
      });
    }),
  );

  v1.post(
    '/community/friend-requests',
    write(async (userId, request, reply, store) => {
      const body = communityTargetSchema.safeParse(request.body);
      if (!body.success) return reject(request, reply, 'invalid_request');
      const id = await store.requestFriend(userId, body.data.alias);
      return reply
        .code(201)
        .send(friendRequestCreatedSchema.parse({ request_id: id }));
    }),
  );

  for (const [action, accept] of [
    ['accept', true],
    ['decline', false],
  ] as const)
    v1.post(
      `/community/friend-requests/:id/${action}`,
      write(async (userId, request, reply, store) => {
        const id = param(request, 'id');
        if (!uuid.test(id)) return reject(request, reply, 'request_not_found');
        await store.respondFriend(userId, id, accept);
        return reply.code(204).send();
      }),
    );

  v1.delete(
    '/community/friend-requests/:id',
    write(async (userId, request, reply, store) => {
      const id = param(request, 'id');
      if (!uuid.test(id)) return reject(request, reply, 'request_not_found');
      await store.cancelFriendRequest(userId, id);
      return reply.code(204).send();
    }),
  );

  // Always 204 for a well-formed alias, so it reveals nothing.
  v1.delete(
    '/community/friends/:alias',
    write(async (userId, request, reply, store) => {
      const alias = aliasSchema.safeParse(param(request, 'alias'));
      if (!alias.success) return reject(request, reply, 'invalid_request');
      await store.removeFriend(userId, alias.data);
      return reply.code(204).send();
    }),
  );

  v1.post(
    '/community/blocks',
    write(async (userId, request, reply, store) => {
      const body = communityTargetSchema.safeParse(request.body);
      if (!body.success) return reject(request, reply, 'invalid_request');
      await store.block(userId, body.data.alias);
      return reply.code(204).send();
    }),
  );

  v1.delete(
    '/community/blocks/:alias',
    write(async (userId, request, reply, store) => {
      const alias = aliasSchema.safeParse(param(request, 'alias'));
      if (!alias.success) return reject(request, reply, 'invalid_request');
      await store.unblock(userId, alias.data);
      return reply.code(204).send();
    }),
  );

  // Stored for moderators (34c); nothing happens automatically and the
  // reported member is never told who reported them.
  v1.post(
    '/community/reports',
    write(async (userId, request, reply, store) => {
      const body = communityReportSchema.safeParse(request.body);
      if (!body.success) return reject(request, reply, 'invalid_request');
      await store.report(
        userId,
        body.data.alias,
        body.data.reason,
        body.data.details ?? null,
      );
      return reply.code(202).send();
    }),
  );

  // Friend challenges (#123): a friend invited to one of the #28 challenges
  // over the inviter's current period, verified passes only, no XP. Writes
  // share the 34a write budget; ids in paths are challenge ids only.
  v1.get(
    '/community/challenges',
    guarded(async (userId, _request, _reply, store) => {
      const rows = await store.challenges(userId);
      // A stored key that is no longer in challengeSeeds is skipped, so one
      // retired challenge cannot fail the whole list.
      return friendChallengesResponseSchema.parse({
        challenges: rows
          .filter((row) => knownChallengeKeys.has(row.key))
          .map((row) => ({
            challenge_id: row.challenge_id,
            role: row.role,
            alias: row.alias,
            key: row.key,
            kind: row.kind,
            version: row.version,
            target: row.target,
            period_end: row.period_end,
            ends_at: row.ends_at.toISOString(),
            state: row.state,
            my_progress: row.my_progress,
            friend_progress: row.friend_progress,
          })),
      });
    }),
  );

  v1.post(
    '/community/challenges',
    write(async (userId, request, reply, store) => {
      const body = friendChallengeCreateSchema.safeParse(request.body);
      if (!body.success) return reject(request, reply, 'invalid_request');
      const saved = preferences ? await preferences.get(userId) : null;
      const id = await store.createChallenge(
        userId,
        body.data.alias,
        body.data.key,
        saved?.timeZone ?? 'UTC',
        new Date(),
      );
      return reply
        .code(201)
        .send(friendChallengeCreatedSchema.parse({ challenge_id: id }));
    }),
  );

  for (const [action, accept] of [
    ['accept', true],
    ['decline', false],
  ] as const)
    v1.post(
      `/community/challenges/:id/${action}`,
      write(async (userId, request, reply, store) => {
        const id = param(request, 'id');
        if (!uuid.test(id))
          return reject(request, reply, 'challenge_not_found');
        await store.respondChallenge(userId, id, accept);
        return reply.code(204).send();
      }),
    );

  v1.delete(
    '/community/challenges/:id',
    write(async (userId, request, reply, store) => {
      const id = param(request, 'id');
      if (!uuid.test(id)) return reject(request, reply, 'challenge_not_found');
      await store.cancelChallenge(userId, id);
      return reply.code(204).send();
    }),
  );
}

// A store failure with a known code (CommunityError) maps to its API code;
// anything else is a 500.
const storeCodes: Record<string, Code> = {
  below_threshold: 'below_threshold',
  already_joined: 'already_joined',
  alias_taken: 'alias_taken',
  not_joined: 'not_joined',
  invalid: 'invalid_request',
  self: 'invalid_target',
  member_not_found: 'member_not_found',
  already_friends: 'already_friends',
  incoming_request_exists: 'incoming_request_exists',
  request_limit: 'request_limit',
  request_not_found: 'request_not_found',
  not_friends: 'not_friends',
  challenge_exists: 'challenge_exists',
  incoming_challenge_exists: 'incoming_challenge_exists',
  challenge_limit: 'challenge_limit',
  challenge_not_found: 'challenge_not_found',
};
function codeOf(error: unknown): Code | null {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && Object.hasOwn(storeCodes, code)
    ? storeCodes[code]
    : null;
}
