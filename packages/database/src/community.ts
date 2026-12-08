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
  | 'invalid';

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
];

// Maps the fixed messages raised by community_private (migration 0022) and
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
  const call = async (query: ReturnType<typeof sql>) => {
    try {
      await db.execute(query);
    } catch (error) {
      const code = failureOf(error);
      if (code) throw new CommunityError(code);
      throw new Error('Community write failed.');
    }
  };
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
    async leaderboard(
      limit: number,
      offset: number,
    ): Promise<LeaderboardResponse['rows']> {
      const rows = await db
        .select({
          rank: sql<number>`rank`,
          alias: sql<string>`alias`,
          full_track_pct: sql<number>`full_track_pct`,
        })
        .from(
          sql`community_private.leaderboard(${limit}::integer, ${offset}::integer)`,
        );
      return rows.map((row) => ({
        rank: Number(row.rank),
        alias: row.alias,
        full_track_pct: Number(row.full_track_pct),
      }));
    },
  };
}
export type CommunityStore = ReturnType<typeof createCommunityStore>;
