import { and, eq, gte, inArray, lt, not, sql, type SQL } from 'drizzle-orm';
import {
  challengeAwardSource,
  challengeEventKinds,
  challengePeriod,
  challengeSeeds,
  challengeVersionFor,
  checkChallengeSeeds,
  parseChallengeAwardSource,
  type ChallengeSeed,
  type ChallengeStatus,
} from '@elzero/shared';
import {
  withUserContext,
  type Database,
  type UserTransaction,
} from './index.js';
import { xpLedger } from './schema.js';
import { awardXp, type XpAwardResult } from './xp.js';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export type ChallengeAward = ChallengeStatus & {
  award: XpAwardResult | 'none';
};

type Evaluation = {
  status: ChallengeStatus;
  // Source id for an award of this period.
  source: string;
  // An award already exists for this key and local period start, in any
  // time zone or version.
  awarded: boolean;
};

// Verified challenges (B028): progress is computed from the learner's own
// xp_ledger rows under RLS; nothing new is stored.
//
// Accepted once: the period follows the learner's current time zone, so the
// same instant can sit in two overlapping periods of different zones. Each
// award's source id holds its UTC window, and a verified event inside the
// window of an earlier award of the same challenge never counts toward
// another period. A local period start is awarded at most once, whatever the
// zone or seed version. evaluateAndAward holds an advisory lock per
// (learner, challenge) and reads and awards in one transaction.
export function createChallengeStore(
  db: Database,
  seeds: readonly ChallengeSeed[] = challengeSeeds,
) {
  checkChallengeSeeds(seeds);
  const keys = [...new Set(seeds.map((seed) => seed.key))].sort();

  // Runs as the learner (authenticated, RLS) inside the caller's transaction.
  async function evaluate(
    tx: UserTransaction,
    userId: string,
    timeZone: string | null | undefined,
    now: Date,
  ): Promise<Evaluation[]> {
    const result: Evaluation[] = [];
    for (const key of keys) {
      // checkChallengeSeeds: a key keeps one kind across its versions.
      const kind = seeds.find((seed) => seed.key === key)!.kind;
      const period = challengePeriod(kind, timeZone, now);
      const seed = challengeVersionFor(key, period.start, seeds);
      if (!seed) continue;
      // Earlier awards of this challenge, reversed or not.
      const earlier = await tx
        .select({ sourceId: xpLedger.sourceId })
        .from(xpLedger)
        .where(
          and(
            eq(xpLedger.userId, userId),
            eq(xpLedger.entryKind, 'award'),
            eq(xpLedger.eventKind, 'challenge_verified'),
            sql`left(${xpLedger.sourceId}, ${key.length + 1}) = ${`${key}:`}`,
          ),
        );
      let awarded = false;
      const claimed: SQL[] = [];
      for (const { sourceId } of earlier) {
        const parsed = parseChallengeAwardSource(key, sourceId);
        if (!parsed) continue;
        if (parsed.periodStart === period.start) {
          awarded = true;
          continue;
        }
        const window = parsed.window;
        if (
          window &&
          window.startMs < period.endMs &&
          period.startMs < window.endMs
        )
          claimed.push(
            and(
              gte(xpLedger.createdAt, new Date(window.startMs)),
              lt(xpLedger.createdAt, new Date(window.endMs)),
            )!,
          );
      }
      // Distinct verified events created in the period, never reversed and
      // not already used by an overlapping award of this challenge. One event
      // awarded under two reward versions counts once.
      const [row] = await tx
        .select({
          count: sql<string>`count(distinct ${xpLedger.eventKind} || ':' || ${xpLedger.sourceId})`,
        })
        .from(xpLedger)
        .where(
          and(
            eq(xpLedger.userId, userId),
            eq(xpLedger.entryKind, 'award'),
            inArray(xpLedger.eventKind, [...challengeEventKinds]),
            gte(xpLedger.createdAt, new Date(period.startMs)),
            lt(xpLedger.createdAt, new Date(period.endMs)),
            sql`not exists (select 1 from public.xp_ledger r where r.reverses_id = ${xpLedger.id})`,
            ...claimed.map((window) => not(window)),
          ),
        );
      const progress = Number(row?.count ?? 0);
      result.push({
        status: {
          key,
          kind: seed.kind,
          version: seed.version,
          xp: seed.xp,
          periodStart: period.start,
          periodEnd: period.end,
          progress,
          target: seed.target,
          completed: progress >= seed.target,
        },
        source: challengeAwardSource(key, period),
        awarded,
      });
    }
    return result;
  }

  // Read only: the caller's active challenges with their period and progress.
  function statusFor(
    learnerId: string,
    timeZone: string | null | undefined,
    now: Date,
  ): Promise<ChallengeStatus[]> {
    if (!uuid.test(learnerId)) throw new Error('Invalid learner id.');
    const userId = learnerId.toLowerCase();
    return withUserContext(
      db,
      userId,
      async (tx) =>
        (await evaluate(tx, userId, timeZone, now)).map(({ status }) => status),
      'repeatable read',
    );
  }

  return {
    statusFor,
    // Awards each met challenge once per period. One transaction, pinned to
    // read committed: lock each (learner, challenge) first, read as the
    // learner under RLS (each statement sees awards committed before the
    // lock), then reset to the API role, which alone may execute
    // xp_private.award. The learner id is lowercased so one learner always
    // takes the same lock. Not wired yet: no verified-award path calls this.
    evaluateAndAward(
      learnerId: string,
      timeZone: string | null | undefined,
      now: Date,
    ): Promise<ChallengeAward[]> {
      if (!uuid.test(learnerId)) throw new Error('Invalid learner id.');
      const userId = learnerId.toLowerCase();
      const claims = JSON.stringify({ sub: userId, role: 'authenticated' });
      return db.transaction(
        async (tx) => {
          for (const key of keys)
            await tx.execute(
              sql`select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(${`challenge_award:${userId}:${key}`}, 0))`,
            );
          await tx.execute(sql`set local role authenticated`);
          await tx.execute(
            sql`select set_config('request.jwt.claims', ${claims}, true)`,
          );
          const evaluations = await evaluate(tx, userId, timeZone, now);
          await tx.execute(sql`set local role none`);
          const result: ChallengeAward[] = [];
          for (const { status, source, awarded } of evaluations)
            result.push({
              ...status,
              award: awarded
                ? 'duplicate'
                : status.completed
                  ? await awardXp(
                      tx,
                      userId,
                      'challenge_verified',
                      source,
                      status.version,
                      status.xp,
                    )
                  : 'none',
            });
          return result;
        },
        { isolationLevel: 'read committed' },
      );
    },
  };
}
export type ChallengeStore = ReturnType<typeof createChallengeStore>;
