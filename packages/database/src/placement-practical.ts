import { sql } from 'drizzle-orm';
import type {
  PlacementPracticalResponse,
  PlacementReviewDetail,
  PlacementReviewQueue,
} from '@elzero/shared';
import type { Database } from './index.js';
import {
  failureOf,
  iso,
  uuid,
  type ManualReviewFailure,
} from './manual-review.js';
import {
  recordVerifiedActivity,
  type VerifiedActivityResult,
} from './streak.js';
import { awardXp } from './xp.js';

// The practical part of a placement attempt, reviewed by people (#117,
// migration 0040). The placement_attempts_private functions check ownership,
// the reviewer permission and state themselves; their error codes map to the
// same outcomes as manual reviews (manual-review.ts).
export type PlacementPracticalFailure = ManualReviewFailure;
export type PlacementPracticalSubmitResult =
  | { outcome: 'ok' }
  | {
      outcome:
        | 'not_found'
        | 'not_submitted'
        | 'already_recorded'
        | 'already_submitted'
        | 'unavailable'
        | 'invalid';
    };
export type PlacementPracticalStore = {
  // The learner's view of their own attempt.
  questions(
    userId: string,
    attemptId: string,
  ): Promise<
    | { outcome: 'ok'; practical: PlacementPracticalResponse }
    | { outcome: 'not_found' }
  >;
  submit(
    userId: string,
    attemptId: string,
    answers: { questionKey: string; text: string }[],
  ): Promise<PlacementPracticalSubmitResult>;
  queue(
    reviewerId: string,
  ): Promise<
    | { outcome: 'ok'; reviews: PlacementReviewQueue['reviews'] }
    | { outcome: PlacementPracticalFailure }
  >;
  claim(
    reviewerId: string,
    attemptId: string,
  ): Promise<
    { outcome: 'ok'; state: 'claimed' } | { outcome: PlacementPracticalFailure }
  >;
  release(
    reviewerId: string,
    attemptId: string,
  ): Promise<
    | { outcome: 'ok'; state: 'review_needed' }
    | { outcome: PlacementPracticalFailure }
  >;
  detail(
    reviewerId: string,
    attemptId: string,
  ): Promise<
    | { outcome: 'ok'; review: PlacementReviewDetail }
    | { outcome: PlacementPracticalFailure }
  >;
  // A pass also records a streak day after the commit (#117 D5); `streak` is
  // present only when that was attempted. The learner id never leaves here.
  finalize(
    reviewerId: string,
    attemptId: string,
    criteria: Record<string, Record<string, boolean>>,
    feedback: string | null,
  ): Promise<
    | {
        outcome: 'ok';
        verdict: 'pass' | 'fail';
        streak?: VerifiedActivityResult;
      }
    | { outcome: PlacementPracticalFailure }
  >;
};

type StoredView = {
  questions: { questionKey: string; prompt: string; promptEn?: string }[];
  submitted: boolean;
  review: {
    state: 'review_needed' | 'claimed' | 'finalized';
    dueAt: string;
    finalizedAt: string | null;
    feedback: string | null;
  } | null;
};
type StoredQueueRow = PlacementReviewQueue['reviews'][number];
type StoredFinalize = {
  outcome: 'ok';
  verdict: 'pass' | 'fail';
  userId: string;
  stageKey: string;
  submittedAt: string;
};

const isId = (value: unknown): value is string =>
  typeof value === 'string' && uuid.test(value);
function checkUser(userId: string) {
  if (!isId(userId)) throw new Error('Invalid user id.');
}

export function createPlacementPracticalStore(
  db: Database,
): PlacementPracticalStore {
  const one = async <T>(query: ReturnType<typeof sql>) => {
    const [row] = await db
      .select({ result: sql<T | null>`result` })
      .from(sql`${query} as result`);
    return row?.result ?? null;
  };
  // A reviewer function; its error codes become outcomes.
  async function reviewer<T>(
    ids: unknown[],
    query: ReturnType<typeof sql>,
  ): Promise<
    { outcome: 'ok'; value: T | null } | { outcome: PlacementPracticalFailure }
  > {
    if (!ids.every(isId)) return { outcome: 'not_found' };
    try {
      return { outcome: 'ok', value: await one<T>(query) };
    } catch (error) {
      const failure = failureOf(error);
      if (failure) return { outcome: failure };
      throw error;
    }
  }
  return {
    async questions(userId, attemptId) {
      checkUser(userId);
      if (!isId(attemptId)) return { outcome: 'not_found' };
      const view = await one<StoredView>(
        sql`placement_attempts_private.practical_questions(${userId}::uuid, ${attemptId}::uuid)`,
      );
      if (!view) return { outcome: 'not_found' };
      return {
        outcome: 'ok',
        practical: {
          questions: view.questions.map(
            ({ questionKey, prompt, promptEn }) => ({
              questionKey,
              prompt,
              ...(promptEn ? { promptEn } : {}),
            }),
          ),
          submitted: view.submitted === true,
          review: view.review && {
            // The learner never learns that someone holds the review.
            state:
              view.review.state === 'finalized' ? 'finalized' : 'review_needed',
            dueAt: iso(view.review.dueAt),
            finalizedAt: view.review.finalizedAt
              ? iso(view.review.finalizedAt)
              : null,
            feedback:
              view.review.state === 'finalized'
                ? (view.review.feedback ?? null)
                : null,
          },
        },
      };
    },
    async submit(userId, attemptId, answers) {
      checkUser(userId);
      if (!isId(attemptId)) return { outcome: 'not_found' };
      const payload = JSON.stringify(
        answers.map(({ questionKey, text }) => ({ questionKey, answer: text })),
      );
      const result = await one<PlacementPracticalSubmitResult>(
        sql`placement_attempts_private.submit_practical(${userId}::uuid, ${attemptId}::uuid, ${payload}::jsonb)`,
      );
      if (!result) throw new Error('Placement practical was not submitted.');
      return { outcome: result.outcome } as PlacementPracticalSubmitResult;
    },
    async queue(actor) {
      const result = await reviewer<StoredQueueRow[]>(
        [actor],
        sql`placement_attempts_private.practical_queue(${actor}::uuid)`,
      );
      if (result.outcome !== 'ok') return result;
      return {
        outcome: 'ok',
        reviews: (result.value ?? []).map((row) => ({
          attemptId: row.attemptId,
          stageKey: row.stageKey,
          state: row.state,
          dueAt: iso(row.dueAt),
          createdAt: iso(row.createdAt),
          claimedByMe: row.claimedByMe === true,
        })),
      };
    },
    async claim(actor, attemptId) {
      const result = await reviewer<{ state: string }>(
        [actor, attemptId],
        sql`placement_attempts_private.claim_practical(${actor}::uuid, ${attemptId}::uuid)`,
      );
      return result.outcome === 'ok'
        ? { outcome: 'ok', state: 'claimed' }
        : result;
    },
    async release(actor, attemptId) {
      const result = await reviewer<{ state: string }>(
        [actor, attemptId],
        sql`placement_attempts_private.release_practical(${actor}::uuid, ${attemptId}::uuid)`,
      );
      return result.outcome === 'ok'
        ? { outcome: 'ok', state: 'review_needed' }
        : result;
    },
    async detail(actor, attemptId) {
      const result = await reviewer<PlacementReviewDetail>(
        [actor, attemptId],
        sql`placement_attempts_private.practical_detail(${actor}::uuid, ${attemptId}::uuid)`,
      );
      if (result.outcome !== 'ok') return result;
      const stored = result.value;
      if (!stored) return { outcome: 'not_found' };
      return {
        outcome: 'ok',
        review: {
          attemptId: stored.attemptId,
          stageKey: stored.stageKey,
          dueAt: iso(stored.dueAt),
          questions: stored.questions.map((q) => ({
            questionKey: q.questionKey,
            prompt: q.prompt,
            ...(q.promptEn ? { promptEn: q.promptEn } : {}),
            rubric: q.rubric.map(
              ({ key, observation, observationEn, checks, person }) => ({
                key,
                observation,
                ...(observationEn ? { observationEn } : {}),
                ...(checks ? { checks } : {}),
                ...(person ? { person } : {}),
              }),
            ),
            answer: q.answer,
          })),
        },
      };
    },
    async finalize(actor, attemptId, criteria, feedback) {
      if (![actor, attemptId].every(isId)) return { outcome: 'not_found' };
      const body = JSON.stringify(criteria);
      let stored: StoredFinalize;
      try {
        // The verdict, result, unlock and placement XP commit together.
        stored = await db.transaction(async (tx) => {
          const [row] = await tx
            .select({ result: sql<StoredFinalize | null>`result` })
            .from(
              sql`placement_attempts_private.finalize_practical(${actor}::uuid, ${attemptId}::uuid, ${body}::jsonb, ${feedback}::text) as result`,
            );
          const saved = row?.result;
          if (!saved || saved.outcome !== 'ok')
            throw new Error('Placement practical was not finalized.');
          if (saved.verdict === 'pass')
            await awardXp(tx, saved.userId, 'placement_pass', saved.stageKey);
          return saved;
        });
      } catch (error) {
        const failure = failureOf(error);
        if (failure) return { outcome: failure };
        throw error;
      }
      if (stored.verdict !== 'pass') return { outcome: 'ok', verdict: 'fail' };
      // After the commit and best-effort: the day the learner sent the work.
      const streak = await recordVerifiedActivity(db, {
        userId: stored.userId,
        kind: 'assessment',
        ref: attemptId,
        occurredAt: new Date(stored.submittedAt),
      });
      return { outcome: 'ok', verdict: 'pass', streak };
    },
  };
}
