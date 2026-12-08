import { and, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import {
  challengeEventKinds,
  challengePeriod,
  challengeSeeds,
  challengeVersionFor,
  type ChallengeSeed,
  type ChallengeStatus,
} from '@elzero/shared';
import { withUserContext, type Database } from './index.js';
import { xpLedger } from './schema.js';
import { awardXp, type XpAwardResult } from './xp.js';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export type ChallengeAward = ChallengeStatus & {
  award: XpAwardResult | 'none';
};

// Verified challenges (B028): progress is computed from the learner's own
// xp_ledger rows under RLS; nothing new is stored. An award goes through
// xp_private.award, whose unique index makes retries and races 'duplicate'.
export function createChallengeStore(
  db: Database,
  seeds: readonly ChallengeSeed[] = challengeSeeds,
) {
  const keys = [...new Set(seeds.map((seed) => seed.key))];

  // Read only: the caller's active challenges with their period and progress.
  function statusFor(
    userId: string,
    timeZone: string | null | undefined,
    now: Date,
  ): Promise<ChallengeStatus[]> {
    if (!uuid.test(userId)) throw new Error('Invalid learner id.');
    return withUserContext(
      db,
      userId,
      async (tx) => {
        const result: ChallengeStatus[] = [];
        for (const key of keys) {
          // shortcut: a key keeps its kind across versions; a kind change needs a new key.
          const kind = seeds.find((seed) => seed.key === key)!.kind;
          const period = challengePeriod(kind, timeZone, now);
          const seed = challengeVersionFor(key, period.start, seeds);
          if (!seed) continue;
          // Award rows created in the period that were never reversed.
          const [row] = await tx
            .select({ count: sql<string>`count(*)` })
            .from(xpLedger)
            .where(
              and(
                eq(xpLedger.userId, userId),
                eq(xpLedger.entryKind, 'award'),
                inArray(xpLedger.eventKind, [...challengeEventKinds]),
                gte(xpLedger.createdAt, new Date(period.startMs)),
                lt(xpLedger.createdAt, new Date(period.endMs)),
                sql`not exists (select 1 from public.xp_ledger r where r.reverses_id = ${xpLedger.id})`,
              ),
            );
          const progress = Number(row?.count ?? 0);
          result.push({
            key,
            kind: seed.kind,
            version: seed.version,
            xp: seed.xp,
            periodStart: period.start,
            periodEnd: period.end,
            progress,
            target: seed.target,
            completed: progress >= seed.target,
          });
        }
        return result;
      },
      'repeatable read',
    );
  }

  return {
    statusFor,
    // Awards each met challenge once per period. Runs as the API role, after
    // the read transaction, because only it may execute xp_private.
    async evaluateAndAward(
      userId: string,
      timeZone: string | null | undefined,
      now: Date,
    ): Promise<ChallengeAward[]> {
      const result: ChallengeAward[] = [];
      for (const status of await statusFor(userId, timeZone, now))
        result.push({
          ...status,
          award: status.completed
            ? await awardXp(
                db,
                userId,
                'challenge_verified',
                `${status.key}:${status.periodStart}`,
                status.version,
                status.xp,
              )
            : 'none',
        });
      return result;
    },
  };
}
export type ChallengeStore = ReturnType<typeof createChallengeStore>;
