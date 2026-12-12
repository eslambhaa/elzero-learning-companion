import { and, eq, isNull, sql } from 'drizzle-orm';
import type { LeaderboardResponse } from '@elzero/shared';
import { withUserContext, type Database } from './index.js';
import { createProgressStore } from './progress.js';
import { communityConsent, publicAliases } from './schema.js';

export type CommunityFailure =
  | 'below_threshold'
  | 'already_joined'
  | 'alias_taken'
  | 'not_joined'
  | 'invalid'
  | 'member_not_found'
  | 'self'
  | 'already_friends'
  | 'incoming_request_exists'
  | 'request_limit'
  | 'request_not_found';

export type FriendRelation = 'none' | 'friend' | 'outgoing' | 'incoming';
export type MemberMatch = {
  alias: string;
  full_track_pct: number;
  relation: FriendRelation;
  request_id: string | null;
};
export type RelationRow = {
  kind: 'friend' | 'incoming' | 'outgoing' | 'blocked';
  request_id: string | null;
  alias: string;
  full_track_pct: number | null;
  at: Date;
};
export type ReportReason =
  'harassment' | 'spam' | 'inappropriate' | 'impersonation' | 'other';

export class CommunityError extends Error {
  constructor(readonly code: CommunityFailure) {
    super(code);
  }
}

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const failures: CommunityFailure[] = [
  'below_threshold',
  'already_joined',
  'alias_taken',
  'not_joined',
  'invalid',
  'member_not_found',
  'self',
  'already_friends',
  'incoming_request_exists',
  'request_limit',
  'request_not_found',
];

// Maps the fixed messages raised by community_private (migrations 0022 and
// 0023) and
// drops everything else, so no database detail (or user id) leaks.
function failureOf(error: unknown): CommunityFailure | null {
  for (let e: unknown = error; e instanceof Error; e = e.cause) {
    const match = failures.find((code) => e.message === `community_${code}`);
    if (match) return match;
  }
  return null;
}

function checkId(userId: string) {
  if (typeof userId !== 'string' || !uuid.test(userId))
    throw new Error('Invalid learner id.');
}

export function createCommunityStore(db: Database) {
  const progress = createProgressStore(db);
  // Runs one community_private call; a known failure becomes a
  // CommunityError and anything else a generic error without details.
  const guard = async <T>(run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (error) {
      const code = failureOf(error);
      if (code) throw new CommunityError(code);
      throw new Error('Community call failed.');
    }
  };
  const call = (query: ReturnType<typeof sql>) =>
    guard(async () => {
      await db.execute(query);
    });
  // A request id that is not a uuid cannot exist: answer like an unknown id
  // without reaching SQL.
  const checkRequest = (requestId: string) => {
    if (typeof requestId !== 'string' || !uuid.test(requestId))
      throw new CommunityError('request_not_found');
  };
  const pct = (value: unknown) => Number(value ?? 0);
  return {
    // Full Track % comes from the same progress calculation as /progress;
    // community_private.join recomputes it in SQL and has the last word.
    async status(
      userId: string,
    ): Promise<{ fullTrackPct: number; joined: boolean; alias?: string }> {
      checkId(userId);
      const fullTrackPct =
        (await progress.get(userId)).completion.full.percent ?? 0;
      const mine = await withUserContext(db, userId, async (tx) => {
        const [consent] = await tx
          .select({ id: communityConsent.id })
          .from(communityConsent)
          .where(
            and(
              eq(communityConsent.userId, userId),
              isNull(communityConsent.withdrawnAt),
            ),
          );
        const [alias] = await tx
          .select({ alias: publicAliases.alias })
          .from(publicAliases)
          .where(eq(publicAliases.userId, userId));
        return { joined: Boolean(consent), alias: alias?.alias };
      });
      return { fullTrackPct, ...mine };
    },
    join(userId: string, alias: string) {
      checkId(userId);
      return call(
        sql`select community_private.join(${userId}::uuid, ${alias})`,
      );
    },
    setAlias(userId: string, alias: string) {
      checkId(userId);
      return call(
        sql`select community_private.set_alias(${userId}::uuid, ${alias})`,
      );
    },
    withdraw(userId: string) {
      checkId(userId);
      return call(sql`select community_private.withdraw(${userId}::uuid)`);
    },
    // Ranked over every active member, without members blocked either way
    // with the caller.
    async leaderboard(
      userId: string,
      limit: number,
      offset: number,
    ): Promise<LeaderboardResponse['rows']> {
      checkId(userId);
      const rows = await guard(() =>
        db
          .select({
            rank: sql<number>`rank`,
            alias: sql<string>`alias`,
            full_track_pct: sql<number>`full_track_pct`,
          })
          .from(
            sql`community_private.leaderboard_for(${userId}::uuid, ${limit}::integer, ${offset}::integer)`,
          ),
      );
      return rows.map((row) => ({
        rank: Number(row.rank),
        alias: row.alias,
        full_track_pct: Number(row.full_track_pct),
      }));
    },
    // Exact alias search; null when the alias is not a visible member.
    async findMember(
      userId: string,
      alias: string,
    ): Promise<MemberMatch | null> {
      checkId(userId);
      const [row] = await guard(() =>
        db
          .select({
            alias: sql<string>`alias`,
            full_track_pct: sql<number>`full_track_pct`,
            relation: sql<FriendRelation>`relation`,
            request_id: sql<string | null>`request_id`,
          })
          .from(
            sql`community_private.find_member(${userId}::uuid, ${alias}::text)`,
          ),
      );
      if (!row) return null;
      return {
        alias: row.alias,
        full_track_pct: pct(row.full_track_pct),
        relation: row.relation,
        request_id: row.request_id ?? null,
      };
    },
    // Returns the pending request id (the same id when repeated).
    async requestFriend(userId: string, alias: string): Promise<string> {
      checkId(userId);
      const [row] = await guard(() =>
        db
          .select({ id: sql<string>`request.id` })
          .from(
            sql`community_private.request_friend(${userId}::uuid, ${alias}::text) as request(id)`,
          ),
      );
      if (!row?.id) throw new Error('Community call failed.');
      return String(row.id);
    },
    async respondFriend(userId: string, requestId: string, accept: boolean) {
      checkId(userId);
      checkRequest(requestId);
      return call(
        sql`select community_private.respond_friend(${userId}::uuid, ${requestId}::uuid, ${accept}::boolean)`,
      );
    },
    async cancelFriendRequest(userId: string, requestId: string) {
      checkId(userId);
      checkRequest(requestId);
      return call(
        sql`select community_private.cancel_friend_request(${userId}::uuid, ${requestId}::uuid)`,
      );
    },
    async removeFriend(userId: string, alias: string) {
      checkId(userId);
      return call(
        sql`select community_private.remove_friend(${userId}::uuid, ${alias}::text)`,
      );
    },
    async block(userId: string, alias: string) {
      checkId(userId);
      return call(
        sql`select community_private.block_member(${userId}::uuid, ${alias}::text)`,
      );
    },
    async unblock(userId: string, alias: string) {
      checkId(userId);
      return call(
        sql`select community_private.unblock_member(${userId}::uuid, ${alias}::text)`,
      );
    },
    async report(
      userId: string,
      alias: string,
      reason: ReportReason,
      details: string | null,
    ) {
      checkId(userId);
      return call(
        sql`select community_private.report_member(${userId}::uuid, ${alias}::text, ${reason}::text, ${details}::text)`,
      );
    },
    // Friends, pending requests both ways and the caller's blocks.
    async relations(userId: string): Promise<RelationRow[]> {
      checkId(userId);
      const rows = await guard(() =>
        db
          .select({
            kind: sql<RelationRow['kind']>`kind`,
            request_id: sql<string | null>`request_id`,
            alias: sql<string>`alias`,
            full_track_pct: sql<number | null>`full_track_pct`,
            at: sql<string | Date>`at`,
          })
          .from(sql`community_private.relations(${userId}::uuid)`),
      );
      return rows.map((row) => ({
        kind: row.kind,
        request_id: row.request_id ?? null,
        alias: row.alias,
        full_track_pct:
          row.full_track_pct === null ? null : Number(row.full_track_pct),
        at: new Date(row.at),
      }));
    },
  };
}
export type CommunityStore = ReturnType<typeof createCommunityStore>;
