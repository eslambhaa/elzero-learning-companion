import { and, asc, eq, gte, inArray, lt, not, sql } from 'drizzle-orm';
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
import {
  awardXp,
  reverseXp,
  type XpAwardResult,
  type XpReversalResult,
} from './xp.js';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export type ChallengeAward = ChallengeStatus & {
  award: XpAwardResult | 'none';
};

// One challenge award looked at after its evidence was reversed (#130).
// progress and target are null for a skipped award; periodStart is null
// when the award's source does not parse.
export type ChallengeReconciliation = {
  key: string;
  periodStart: string | null;
  sourceId: string;
  progress: number | null;
  target: number | null;
  outcome: 'kept' | 'reversed' | 'skipped';
};
export type ChallengeReconcileResult = {
  result: 'reconciled' | 'not_found' | 'not_evidence' | 'not_reversed';
  challenges: ChallengeReconciliation[];
};
export type ChallengeReversalResult = {
  reversal: XpReversalResult;
  challenges: ChallengeReconciliation[];
};
// An admin's reversal of one award (#37, 37c): admin_private.reverse_xp's
// outcome and the challenge awards looked at after it.
export type ChallengeAdminReversal = {
  outcome: 'reversed' | 'unchanged';
  occurredAt: Date | null;
  xpDelta: number | null;
  challenges: ChallengeReconciliation[];
};

type Evaluation = {
  status: ChallengeStatus;
  // Source id for an award of this period.
  source: string;
  // A live (never reversed) award exists for this key and local period
  // start, in any time zone or version.
  awarded: boolean;
};

type Window = { startMs: number; endMs: number };

const live = sql`not exists (select 1 from public.xp_ledger r where r.reverses_id = ${xpLedger.id})`;
const keyPrefix = (key: string) =>
  sql`left(${xpLedger.sourceId}, ${key.length + 1}) = ${`${key}:`}`;
const inWindow = (window: Window) =>
  and(
    gte(xpLedger.createdAt, new Date(window.startMs)),
    lt(xpLedger.createdAt, new Date(window.endMs)),
  )!;
const overlaps = (a: Window, b: Window) =>
  a.startMs < b.endMs && b.startMs < a.endMs;

// Distinct verified events created in window, never reversed and not inside
// a claimed window (one already used by an overlapping award of the same
// challenge). One event awarded under two reward versions counts once. Runs
// as the learner (RLS).
async function countVerified(
  tx: UserTransaction,
  userId: string,
  window: Window,
  claimed: Window[],
) {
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
        inWindow(window),
        live,
        ...claimed.map((other) => not(inWindow(other))),
      ),
    );
  return Number(row?.count ?? 0);
}

// Verified challenges (B028): progress is computed from the learner's own
// xp_ledger rows under RLS; nothing new is stored.
//
// Accepted once: the period follows the learner's current time zone, so the
// same instant can sit in two overlapping periods of different zones. Each
// award's source id holds its UTC window, and a verified event inside the
// window of an earlier live award of the same challenge never counts toward
// another period. A local period start has at most one live award, whatever
// the zone or seed version. evaluateAndAward holds an advisory lock per
// (learner, challenge) and reads and awards in one transaction.
//
// #130: when verified evidence is reversed, the challenge awards whose window
// held it are recounted and, below target, reversed with a ledger reversal
// (never a delete). A reversed award claims nothing, and the period can be
// awarded again under `<source>#<attempt>`.
//
// Accepted limitation (#130): the recount orders awards by (created_at, id).
// created_at is the transaction start, so two evaluateAndAward runs that
// start together in different zones with overlapping windows could be
// ordered differently from their lock order, and the recount could then
// exclude the wrong earlier window. That needs concurrent awards across
// zones, which nothing triggers today.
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
        .select({
          sourceId: xpLedger.sourceId,
          live: sql<boolean>`${live}`,
        })
        .from(xpLedger)
        .where(
          and(
            eq(xpLedger.userId, userId),
            eq(xpLedger.entryKind, 'award'),
            eq(xpLedger.eventKind, 'challenge_verified'),
            keyPrefix(key),
          ),
        );
      let awarded = false;
      // Awards of this period start so far, all reversed unless awarded.
      let attempts = 0;
      const claimed: Window[] = [];
      for (const { sourceId, live: isLive } of earlier) {
        const parsed = parseChallengeAwardSource(key, sourceId);
        if (!parsed) continue;
        if (parsed.periodStart === period.start) {
          attempts++;
          if (isLive) awarded = true;
          continue;
        }
        // A reversed award claims nothing.
        if (isLive && parsed.window && overlaps(parsed.window, period))
          claimed.push(parsed.window);
      }
      const progress = await countVerified(tx, userId, period, claimed);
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
        // Under the (learner, key) lock the count is stable, so the id is
        // new.
        source: challengeAwardSource(key, period, attempts + 1),
        awarded,
      });
    }
    return result;
  }

  // One read-committed transaction that takes every (learner, challenge)
  // lock, in sorted key order, before any read, then runs fn as the learner
  // under RLS (each statement sees rows committed before the locks). fn
  // switches to the API role (set local role none) for xp_private calls.
  function locked<T>(
    userId: string,
    fn: (tx: UserTransaction, asLearner: () => Promise<void>) => Promise<T>,
  ): Promise<T> {
    const claims = JSON.stringify({ sub: userId, role: 'authenticated' });
    return db.transaction(
      async (tx) => {
        for (const key of keys)
          await tx.execute(
            sql`select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(${`challenge_award:${userId}:${key}`}, 0))`,
          );
        const asLearner = async () => {
          await tx.execute(sql`set local role authenticated`);
          await tx.execute(
            sql`select set_config('request.jwt.claims', ${claims}, true)`,
          );
        };
        await asLearner();
        return fn(tx, asLearner);
      },
      { isolationLevel: 'read committed' },
    );
  }

  // The learner's evidence row, as the learner.
  async function evidenceRow(
    tx: UserTransaction,
    userId: string,
    ledgerId: string,
  ) {
    const [row] = await tx
      .select({
        id: xpLedger.id,
        entryKind: xpLedger.entryKind,
        eventKind: xpLedger.eventKind,
        createdAt: xpLedger.createdAt,
      })
      .from(xpLedger)
      .where(and(eq(xpLedger.id, ledgerId), eq(xpLedger.userId, userId)));
    if (!row) return null;
    const evidence =
      row.entryKind === 'award' &&
      (challengeEventKinds as readonly string[]).includes(row.eventKind);
    return { ...row, evidence };
  }

  // Recounts the live challenge awards whose UTC window holds the reversed
  // evidence and reverses each one that falls below its target. Starts and
  // ends as the learner, inside locked().
  async function reconcile(
    tx: UserTransaction,
    asLearner: () => Promise<void>,
    userId: string,
    evidence: { id: string; createdAt: Date },
  ): Promise<ChallengeReconcileResult> {
    const [reversal] = await tx
      .select({ reviewerId: xpLedger.reviewerId })
      .from(xpLedger)
      .where(
        and(eq(xpLedger.userId, userId), eq(xpLedger.reversesId, evidence.id)),
      );
    if (!reversal?.reviewerId)
      return { result: 'not_reversed', challenges: [] };
    const reviewerId = reversal.reviewerId;
    const at = evidence.createdAt.getTime();
    const awards = await tx
      .select({
        id: xpLedger.id,
        sourceId: xpLedger.sourceId,
        version: xpLedger.awardVersion,
      })
      .from(xpLedger)
      .where(
        and(
          eq(xpLedger.userId, userId),
          eq(xpLedger.entryKind, 'award'),
          eq(xpLedger.eventKind, 'challenge_verified'),
          live,
        ),
      )
      .orderBy(asc(xpLedger.createdAt), asc(xpLedger.id));
    const parsedAwards = awards.flatMap((award, order) => {
      // Keys hold no ':', so at most one key matches.
      const key = keys.find((k) => award.sourceId.startsWith(`${k}:`));
      if (!key) return [];
      return [
        {
          ...award,
          order,
          key,
          parsed: parseChallengeAwardSource(key, award.sourceId),
        },
      ];
    });
    const reversedIds = new Set<string>();
    const challenges: ChallengeReconciliation[] = [];
    for (const award of parsedAwards) {
      const { key, parsed, sourceId } = award;
      const skipped: ChallengeReconciliation = {
        key,
        periodStart: parsed?.periodStart ?? null,
        sourceId,
        progress: null,
        target: null,
        outcome: 'skipped',
      };
      const window = parsed?.window;
      if (!parsed || !window) {
        challenges.push(skipped);
        continue;
      }
      if (at < window.startMs || at >= window.endMs) continue;
      const seed = seeds.find(
        (candidate) =>
          candidate.key === key && candidate.version === award.version,
      );
      if (!seed) {
        challenges.push(skipped);
        continue;
      }
      // The windows this award was evaluated against: earlier live awards
      // of the key that overlap it. Later awards never claimed its evidence.
      const claimed = parsedAwards.flatMap((other) =>
        other.key === key &&
        other.order < award.order &&
        !reversedIds.has(other.id) &&
        other.parsed?.window &&
        overlaps(other.parsed.window, window)
          ? [other.parsed.window]
          : [],
      );
      const progress = await countVerified(tx, userId, window, claimed);
      let outcome: ChallengeReconciliation['outcome'] = 'kept';
      if (progress < seed.target) {
        await tx.execute(sql`set local role none`);
        const taken = await reverseXp(
          tx,
          userId,
          award.id,
          `challenge evidence reversed: ${evidence.id}`,
          reviewerId,
        );
        await asLearner();
        // The award was just read as live under the challenge locks, so
        // not_found cannot happen. already_reversed means another path,
        // outside these locks, reversed it first: still no longer live.
        if (taken === 'not_found')
          throw new Error('Challenge award to reverse was not found.');
        reversedIds.add(award.id);
        outcome = 'reversed';
      }
      challenges.push({
        key,
        periodStart: parsed.periodStart,
        sourceId,
        progress,
        target: seed.target,
        outcome,
      });
    }
    return { result: 'reconciled', challenges };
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
      return locked(userId, async (tx) => {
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
      });
    },
    // After a verified event (evidence) was reversed: takes back, with a
    // ledger reversal, each live challenge award whose window held it and
    // whose recount is now below target. The challenge reversal reuses the
    // evidence reversal's reviewer. Same locks and isolation as
    // evaluateAndAward; idempotent. Not wired yet.
    reconcileAfterReversal(
      learnerId: string,
      evidenceLedgerId: string,
    ): Promise<ChallengeReconcileResult> {
      if (!uuid.test(learnerId)) throw new Error('Invalid learner id.');
      if (!uuid.test(evidenceLedgerId)) throw new Error('Invalid ledger id.');
      const userId = learnerId.toLowerCase();
      const ledgerId = evidenceLedgerId.toLowerCase();
      return locked(userId, async (tx, asLearner) => {
        const evidence = await evidenceRow(tx, userId, ledgerId);
        if (!evidence) return { result: 'not_found', challenges: [] };
        if (!evidence.evidence)
          return { result: 'not_evidence', challenges: [] };
        return reconcile(tx, asLearner, userId, evidence);
      });
    },
    // Reverses a verified event (evidence) through xp_private.reverse and
    // reconciles its challenge awards in the same transaction, also when it
    // was already reversed (repair path). Throws, writing nothing, for
    // invalid input or a row that is not evidence. Lock order: challenge
    // locks, then xp_private.reverse's per-original lock, which
    // evaluateAndAward never takes. Authorizing the reviewer is the
    // caller's job; nothing calls this yet.
    reverseVerifiedEvent(
      learnerId: string,
      ledgerId: string,
      reason: string,
      reviewerId: string,
    ): Promise<ChallengeReversalResult> {
      if (!uuid.test(learnerId)) throw new Error('Invalid learner id.');
      if (!uuid.test(ledgerId)) throw new Error('Invalid ledger id.');
      if (!uuid.test(reviewerId)) throw new Error('Invalid reviewer id.');
      if (
        typeof reason !== 'string' ||
        reason.trim().length < 1 ||
        reason.length > 1000 ||
        reason.includes('\u0000')
      )
        throw new Error('Invalid reversal reason.');
      const userId = learnerId.toLowerCase();
      const id = ledgerId.toLowerCase();
      const reviewer = reviewerId.toLowerCase();
      return locked(userId, async (tx, asLearner) => {
        const evidence = await evidenceRow(tx, userId, id);
        if (!evidence) return { reversal: 'not_found', challenges: [] };
        if (!evidence.evidence)
          throw new Error('Only verified evidence can be reversed here.');
        await tx.execute(sql`set local role none`);
        const reversal = await reverseXp(tx, userId, id, reason, reviewer);
        await asLearner();
        if (reversal === 'not_found') return { reversal, challenges: [] };
        const { challenges } = await reconcile(tx, asLearner, userId, evidence);
        return { reversal, challenges };
      });
    },
    // An admin reverses an award of another learner (#37, 37c):
    // admin_private.reverse_xp decides the admin, the reason, the learner
    // and the row again, reverses it with the fixed learner-visible reason
    // and writes the audit row; then each challenge award whose window held
    // the evidence is recounted, also when the award was already reversed
    // (repair path), all in one transaction under the challenge locks. Lock
    // order: challenge locks, the admin grant (hold_admin), then
    // xp_private.reverse's per-original lock. A database refusal rolls back
    // everything and rejects with its admin_* message as the cause.
    reverseAsAdmin(
      adminId: string,
      learnerId: string,
      ledgerId: string,
      reason: string,
    ): Promise<ChallengeAdminReversal> {
      if (!uuid.test(adminId)) throw new Error('Invalid admin id.');
      if (!uuid.test(learnerId)) throw new Error('Invalid learner id.');
      if (!uuid.test(ledgerId)) throw new Error('Invalid ledger id.');
      if (typeof reason !== 'string') throw new Error('Invalid reason.');
      const admin = adminId.toLowerCase();
      const userId = learnerId.toLowerCase();
      const id = ledgerId.toLowerCase();
      return locked(userId, async (tx, asLearner) => {
        await tx.execute(sql`set local role none`);
        const [row] = await tx
          .select({
            outcome: sql<string>`r.outcome`,
            occurredAt: sql<Date | string | null>`r.occurred_at`,
            xpDelta: sql<number | null>`r.xp_delta`,
          })
          .from(
            sql`admin_private.reverse_xp(${admin}::uuid, ${userId}::uuid, ${id}::uuid, ${reason}::text) as r`,
          );
        await asLearner();
        if (row?.outcome !== 'reversed' && row?.outcome !== 'unchanged')
          throw new Error('XP reversal was not recorded.');
        const evidence = await evidenceRow(tx, userId, id);
        const challenges = evidence?.evidence
          ? (await reconcile(tx, asLearner, userId, evidence)).challenges
          : [];
        return row.outcome === 'reversed'
          ? {
              outcome: 'reversed',
              occurredAt:
                row.occurredAt === null ? null : new Date(row.occurredAt),
              xpDelta: row.xpDelta === null ? null : Number(row.xpDelta),
              challenges,
            }
          : {
              outcome: 'unchanged',
              occurredAt: null,
              xpDelta: null,
              challenges,
            };
      });
    },
  };
}
export type ChallengeStore = ReturnType<typeof createChallengeStore>;
