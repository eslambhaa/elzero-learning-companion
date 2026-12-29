import { sql } from 'drizzle-orm';
import type { Database } from './index.js';
import { awardXp } from './xp.js';

// Pins, scores and, once a trusted source recorded the practical score, the
// verdict decided by the database from the pinned config (B026).
export type PlacementThresholds = {
  overall: number;
  theory: number;
  practical: number;
};
export type PlacementAttempt = {
  id: string;
  stageKey: string;
  assessmentRevision: number;
  configVersion: number;
  theoryScore: number | null;
  practicalScore: number | null;
  overallScore: number | null;
  verdict: 'pass' | 'fail' | null;
  thresholds: PlacementThresholds;
  retryEligibleAt: Date | null;
  startedAt: Date;
  submittedAt: Date | null;
};
export type PlacementQuestion = {
  questionKey: string;
  prompt: string;
  // The English text; missing when the question has none (migration 0046).
  promptEn?: string;
};
export type PlacementAnswer = { questionKey: string; answer: string };

export type PlacementStartResult =
  | { outcome: 'ok'; attempt: PlacementAttempt }
  | { outcome: 'not_found' }
  // The submitted attempt that waits; missing before migration 0045.
  | { outcome: 'result_pending'; attemptId?: string }
  | { outcome: 'retry_cooldown' | 'attempt_locked'; retryEligibleAt: Date };
export type PlacementQuestionsResult =
  { outcome: 'ok'; questions: PlacementQuestion[] } | { outcome: 'not_found' };
export type PlacementSubmitResult =
  | { outcome: 'ok'; attempt: PlacementAttempt }
  | { outcome: 'not_found' | 'already_submitted' | 'invalid_answers' };
export type PlacementAttemptResult =
  { outcome: 'ok'; attempt: PlacementAttempt } | { outcome: 'not_found' };
// Only these server paths may record a verified practical score.
export type PlacementResultSource = 'grading_job' | 'manual_review';
export type PlacementRecordResult =
  | { outcome: 'ok'; verdict: 'pass' | 'fail' }
  | {
      outcome:
        | 'not_found'
        | 'not_submitted'
        | 'already_recorded'
        | 'unverified'
        | 'untrusted_source'
        | 'practical_pending'
        | 'invalid_score';
    };

type Score = number | string | null;
type StoredAttempt = Omit<
  PlacementAttempt,
  | 'theoryScore'
  | 'practicalScore'
  | 'overallScore'
  | 'thresholds'
  | 'retryEligibleAt'
  | 'startedAt'
  | 'submittedAt'
> & {
  theoryScore: Score;
  practicalScore: Score;
  overallScore: Score;
  thresholds: { overall: Score; theory: Score; practical: Score };
  retryEligibleAt: string | null;
  startedAt: string;
  submittedAt: string | null;
};

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
// Same format as contentKeySchema in @elzero/shared.
const stageKeyFormat = /^[a-z0-9]+([._-][a-z0-9]+)*$/;

function checkUser(userId: string) {
  if (typeof userId !== 'string' || !uuid.test(userId))
    throw new Error('Invalid learner id.');
}

const isId = (value: unknown): value is string =>
  typeof value === 'string' && uuid.test(value);

const score = (value: Score) => (value === null ? null : Number(value));

function attempt(stored: StoredAttempt): PlacementAttempt {
  return {
    id: stored.id,
    stageKey: stored.stageKey,
    assessmentRevision: stored.assessmentRevision,
    configVersion: stored.configVersion,
    theoryScore: score(stored.theoryScore),
    practicalScore: score(stored.practicalScore),
    overallScore: score(stored.overallScore),
    verdict: stored.verdict ?? null,
    thresholds: {
      overall: Number(stored.thresholds.overall),
      theory: Number(stored.thresholds.theory),
      practical: Number(stored.thresholds.practical),
    },
    retryEligibleAt:
      stored.retryEligibleAt === null ? null : new Date(stored.retryEligibleAt),
    startedAt: new Date(stored.startedAt),
    submittedAt:
      stored.submittedAt === null ? null : new Date(stored.submittedAt),
  };
}

export function createPlacementAttemptStore(db: Database) {
  // Runs one placement function as the API role and returns its JSON result.
  const call = async <T>(query: ReturnType<typeof sql>) => {
    const [row] = await db
      .select({ result: sql<T | null>`result` })
      .from(sql`${query} as result`);
    return row?.result ?? null;
  };
  return {
    // The server must supply the verified learner identity.
    async start(
      userId: string,
      stageKey: string,
    ): Promise<PlacementStartResult> {
      checkUser(userId);
      if (
        typeof stageKey !== 'string' ||
        stageKey.length > 100 ||
        !stageKeyFormat.test(stageKey)
      )
        return { outcome: 'not_found' };
      const result = await call<
        | { outcome: 'not_found' }
        | { outcome: 'result_pending'; attemptId?: string }
        | { outcome: 'ok'; attempt: StoredAttempt }
        | {
            outcome: 'retry_cooldown' | 'attempt_locked';
            retryEligibleAt: string;
          }
      >(
        sql`placement_attempts_private.start_attempt(${userId}::uuid, ${stageKey})`,
      );
      if (!result) throw new Error('Placement attempt was not started.');
      if (
        result.outcome === 'retry_cooldown' ||
        result.outcome === 'attempt_locked'
      )
        return {
          outcome: result.outcome,
          retryEligibleAt: new Date(result.retryEligibleAt),
        };
      if (result.outcome === 'result_pending') return result;
      if (result.outcome !== 'ok') return { outcome: 'not_found' };
      return { outcome: 'ok', attempt: attempt(result.attempt) };
    },
    async questions(
      userId: string,
      attemptId: string,
    ): Promise<PlacementQuestionsResult> {
      checkUser(userId);
      if (!isId(attemptId)) return { outcome: 'not_found' };
      const result = await call<{ questions: PlacementQuestion[] }>(
        sql`placement_attempts_private.get_questions(${userId}::uuid, ${attemptId}::uuid)`,
      );
      if (!result) return { outcome: 'not_found' };
      return {
        outcome: 'ok',
        questions: result.questions.map(
          ({ questionKey, prompt, promptEn }) => ({
            questionKey,
            prompt,
            ...(promptEn ? { promptEn } : {}),
          }),
        ),
      };
    },
    async submit(
      userId: string,
      attemptId: string,
      answers: PlacementAnswer[],
    ): Promise<PlacementSubmitResult> {
      checkUser(userId);
      if (!isId(attemptId)) return { outcome: 'not_found' };
      const payload = JSON.stringify(
        answers.map(({ questionKey, answer }) => ({ questionKey, answer })),
      );
      const result = await call<
        | { outcome: 'not_found' | 'already_submitted' | 'invalid_answers' }
        | { outcome: 'ok'; attempt: StoredAttempt }
      >(
        sql`placement_attempts_private.submit_attempt(${userId}::uuid, ${attemptId}::uuid, ${payload}::jsonb)`,
      );
      if (!result) throw new Error('Placement attempt was not submitted.');
      if (result.outcome !== 'ok') return { outcome: result.outcome };
      return { outcome: 'ok', attempt: attempt(result.attempt) };
    },
    async get(
      userId: string,
      attemptId: string,
    ): Promise<PlacementAttemptResult> {
      checkUser(userId);
      if (!isId(attemptId)) return { outcome: 'not_found' };
      const result = await call<StoredAttempt>(
        sql`placement_attempts_private.get_attempt(${userId}::uuid, ${attemptId}::uuid)`,
      );
      if (!result) return { outcome: 'not_found' };
      return { outcome: 'ok', attempt: attempt(result) };
    },
    // Server-only: the grading job or a finalized manual review records a
    // verified practical score. The database decides the verdict and unlock.
    // A pass awards placement XP in the same transaction, once per learner
    // and stage (B027). The attempt must belong to userId.
    async recordResult(
      userId: string,
      attemptId: string,
      practicalScore: number,
      source: PlacementResultSource,
      verified: boolean,
    ): Promise<PlacementRecordResult> {
      checkUser(userId);
      if (!isId(attemptId)) return { outcome: 'not_found' };
      if (!Number.isFinite(practicalScore)) return { outcome: 'invalid_score' };
      return db.transaction(async (tx) => {
        const one = async <T>(query: ReturnType<typeof sql>) =>
          (
            await tx
              .select({ result: sql<T | null>`result` })
              .from(sql`${query} as result`)
          )[0]?.result ?? null;
        const owned = await one<StoredAttempt>(
          sql`placement_attempts_private.get_attempt(${userId}::uuid, ${attemptId}::uuid)`,
        );
        if (!owned) return { outcome: 'not_found' };
        const result = await one<PlacementRecordResult>(
          sql`placement_attempts_private.record_result(${attemptId}::uuid, ${practicalScore}::numeric, ${source}, ${verified === true})`,
        );
        if (!result) throw new Error('Placement result was not recorded.');
        if (result.outcome === 'ok' && result.verdict === 'pass')
          await awardXp(tx, userId, 'placement_pass', owned.stageKey);
        return result;
      });
    },
  };
}
export type PlacementAttemptStore = ReturnType<
  typeof createPlacementAttemptStore
>;
