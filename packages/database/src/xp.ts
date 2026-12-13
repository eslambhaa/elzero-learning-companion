import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import {
  levelForXp,
  rewardsConfig,
  type RewardsResponse,
  type XpEventKind,
} from '@elzero/shared';
import {
  withUserContext,
  type Database,
  type UserTransaction,
} from './index.js';
import { stageProgress, stageVersions, xpLedger } from './schema.js';

export type XpAwardResult = 'awarded' | 'duplicate';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const ledgerLimit = 100;
const kindBadges: Record<string, string> = {
  assignment_pass: 'first_assignment',
  project_accepted: 'first_project',
  placement_pass: 'placement_passed',
};

// Awards XP for a server-verified event through xp_private (migration 0021).
// Pass the caller's transaction to award together with the verified result.
// The same (learner, kind, source, version) is awarded once.
export async function awardXp(
  db: Database | UserTransaction,
  userId: string,
  kind: XpEventKind,
  sourceId: string,
  version: number = rewardsConfig.version,
  xp: number = rewardsConfig.xp[kind],
): Promise<XpAwardResult> {
  const [row] = await db
    .select({ result: sql<XpAwardResult>`result` })
    .from(
      sql`xp_private.award(${userId}::uuid, ${kind}, ${sourceId}, ${version}::integer, ${xp}::integer) as result`,
    );
  if (!row) throw new Error('XP award was not recorded.');
  return row.result;
}

export type XpReversalResult = 'reversed' | 'already_reversed' | 'not_found';

// Reverses a ledger row through xp_private.reverse (migration 0021) with a
// compensating row; never a delete. Runs as the API role. Internal to this
// package: reverse verified evidence through
// ChallengeStore.reverseVerifiedEvent, which also takes back the challenge
// awards that depended on it (#130). A direct call skips that reconcile.
export async function reverseXp(
  db: Database | UserTransaction,
  userId: string,
  ledgerId: string,
  reason: string,
  reviewerId: string,
): Promise<XpReversalResult> {
  const [row] = await db
    .select({ result: sql<XpReversalResult>`result` })
    .from(
      sql`xp_private.reverse(${userId}::uuid, ${ledgerId}::uuid, ${reason}, ${reviewerId}::uuid) as result`,
    );
  if (!row) throw new Error('XP reversal was not recorded.');
  return row.result;
}

// The learner's badges: one per kind that has an award not reversed, and
// one per stage completed on the server. tx must run as that learner.
async function badgesOf(tx: UserTransaction, userId: string) {
  const mine = eq(xpLedger.userId, userId);
  // A kind earns its badge while one of its awards is not reversed.
  const earned = await tx
    .selectDistinct({ kind: xpLedger.eventKind })
    .from(xpLedger)
    .where(mine)
    .groupBy(xpLedger.eventKind, xpLedger.sourceId)
    .having(sql`sum(${xpLedger.xp}) > 0`);
  const stages = await tx
    .selectDistinct({ key: stageVersions.stageKey })
    .from(stageProgress)
    .innerJoin(
      stageVersions,
      eq(stageVersions.id, stageProgress.stageVersionId),
    )
    .where(
      and(
        eq(stageProgress.userId, userId),
        eq(stageProgress.source, 'server'),
        inArray(stageProgress.outcome, [
          'completed_learning',
          'completed_alternative',
        ]),
      ),
    )
    .orderBy(stageVersions.stageKey);
  return [
    ...earned.flatMap(({ kind }) => kindBadges[kind] ?? []),
    ...stages.map(({ key }) => `stage_complete:${key}`),
  ];
}

export function createXpStore(db: Database) {
  return {
    award: (
      userId: string,
      kind: XpEventKind,
      sourceId: string,
      version?: number,
      xp?: number,
    ) => awardXp(db, userId, kind, sourceId, version, xp),
    // Only the verified caller's badges (as rewardsFor), read as that
    // learner under RLS in one snapshot, without the balance or the ledger.
    badgesFor(userId: string): Promise<string[]> {
      if (!uuid.test(userId)) throw new Error('Invalid learner id.');
      return withUserContext(
        db,
        userId,
        (tx) => badgesOf(tx, userId),
        'repeatable read',
      );
    },
    // The verified caller's balance, level, badges and newest ledger rows,
    // read as that learner under RLS in one snapshot.
    rewardsFor(userId: string): Promise<RewardsResponse> {
      if (!uuid.test(userId)) throw new Error('Invalid learner id.');
      return withUserContext(
        db,
        userId,
        async (tx) => {
          const mine = eq(xpLedger.userId, userId);
          const [total] = await tx
            .select({ xp: sql<string>`coalesce(sum(${xpLedger.xp}), 0)` })
            .from(xpLedger)
            .where(mine);
          const badges = await badgesOf(tx, userId);
          const ledger = await tx
            .select()
            .from(xpLedger)
            .where(mine)
            .orderBy(desc(xpLedger.createdAt), desc(xpLedger.id))
            .limit(ledgerLimit);
          const balance = Number(total?.xp ?? 0);
          const { level, nextLevelAt } = levelForXp(balance);
          return {
            configVersion: rewardsConfig.version,
            balance,
            level,
            nextLevelAt,
            badges,
            ledger: ledger.map((row) => ({
              id: row.id,
              eventKind: row.eventKind,
              sourceId: row.sourceId,
              entryKind: row.entryKind,
              xp: row.xp,
              createdAt: row.createdAt.toISOString(),
            })),
          };
        },
        'repeatable read',
      );
    },
  };
}
export type XpStore = ReturnType<typeof createXpStore>;
