import { sql } from 'drizzle-orm';
import type {
  ManualReviewLearnerView,
  ManualReviewReviewerView,
} from '@elzero/shared';
import type { Database, UserTransaction } from './index.js';
import {
  recordVerifiedActivity,
  type VerifiedActivityResult,
} from './streak.js';
import { awardXp } from './xp.js';

// Outcomes of the manual_review_private functions (migration 0017). The
// functions check the reviewer permission, ownership and state themselves;
// their error codes map to these outcomes.
export type ManualReviewFailure =
  'forbidden' | 'conflict' | 'not_found' | 'invalid';
export type ManualReviewResult<T> =
  { outcome: 'ok'; review: T } | { outcome: ManualReviewFailure };

export type ManualReviewStore = {
  learnerView(
    userId: string,
    reviewId: string,
  ): Promise<ManualReviewResult<ManualReviewLearnerView>>;
  appeal(
    userId: string,
    reviewId: string,
  ): Promise<ManualReviewResult<ManualReviewLearnerView>>;
  claim(
    reviewerId: string,
    reviewId: string,
  ): Promise<ManualReviewResult<ManualReviewReviewerView>>;
  saveScores(
    reviewerId: string,
    reviewId: string,
    scores: Record<string, number>,
    feedback: string,
  ): Promise<ManualReviewResult<ManualReviewReviewerView>>;
  // A passed review also records a streak day after the commit (#118);
  // `streak` is present only when that was attempted.
  finalize(
    reviewerId: string,
    reviewId: string,
  ): Promise<
    ManualReviewResult<ManualReviewReviewerView> & {
      streak?: VerifiedActivityResult;
    }
  >;
};

// The 0017 row as to_jsonb returns it; review-queue.ts reads it too.
export type Stored = {
  id: string;
  user_id?: string;
  submission_id?: string;
  reason: ManualReviewLearnerView['reason'];
  state: ManualReviewLearnerView['state'];
  due_at: string;
  created_at: string;
  original_review_id: string | null;
  reviewer_id?: string | null;
  finalized_at?: string | null;
  total?: number | null;
  verdict?: 'pass' | 'fail' | null;
  scores?: Record<string, number> | null;
  feedback?: string | null;
};

export const uuid =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export const iso = (value: string) => new Date(value).toISOString();
const codes: [RegExp, ManualReviewFailure][] = [
  [/review_forbidden/, 'forbidden'],
  [/review_conflict/, 'conflict'],
  [/review_not_found/, 'not_found'],
  [/review_invalid/, 'invalid'],
];

export function failureOf(error: unknown): ManualReviewFailure | null {
  for (let e: unknown = error; e instanceof Error; e = e.cause) {
    const match = codes.find(([pattern]) => pattern.test(e.message));
    if (match) return match[1];
  }
  return null;
}

const learner = (row: Stored): ManualReviewLearnerView => ({
  id: row.id,
  reason: row.reason,
  state: row.state,
  dueAt: iso(row.due_at),
  createdAt: iso(row.created_at),
  originalReviewId: row.original_review_id,
  ...(row.state === 'finalized' && {
    finalizedAt: iso(row.finalized_at as string),
    total: row.total as number,
    verdict: row.verdict as 'pass' | 'fail',
    scores: row.scores as Record<string, number>,
    feedback: row.feedback as string,
  }),
});

export const reviewer = (row: Stored): ManualReviewReviewerView => ({
  id: row.id,
  reason: row.reason,
  state: row.state,
  dueAt: iso(row.due_at),
  createdAt: iso(row.created_at),
  originalReviewId: row.original_review_id,
  reviewerId: row.reviewer_id ?? null,
  scores: row.scores ?? null,
  feedback: row.feedback ?? null,
  total: row.total ?? null,
  verdict: row.verdict ?? null,
  finalizedAt: row.finalized_at ? iso(row.finalized_at) : null,
});

// A finalized pass is a human-verified result, so it earns XP in the same
// transaction (B027): a project review earns project_accepted, a failed-check
// or assignment-submission review assignment_pass, and an appeal the kind of
// the review it appeals.
// The source is the assignment key, so a resubmission or a passed appeal of
// the same assignment earns nothing more.
async function awardPass(tx: UserTransaction, row: Stored) {
  if (row.state !== 'finalized' || row.verdict !== 'pass') return;
  const userId = row.user_id as string;
  let reason: string | undefined = row.reason;
  if (reason === 'appeal') {
    const [original] = await tx
      .select({ result: sql<{ reason: string }>`result` })
      .from(
        sql`manual_review_private.learner_review(${userId}::uuid, ${row.original_review_id}::uuid) as result`,
      );
    reason = original?.result.reason;
  }
  const [submission] = await tx
    .select({ result: sql<{ assignmentKey: string } | null>`result` })
    .from(
      sql`assignment_private.get_submission(${userId}::uuid, ${row.submission_id}::uuid) as result`,
    );
  const key = submission?.result?.assignmentKey;
  if (!key) throw new Error('Reviewed submission was not found.');
  await awardXp(
    tx,
    userId,
    reason === 'project_submission' ? 'project_accepted' : 'assignment_pass',
    key,
  );
}

// A finalized pass records one streak day (kind task, ref = submission id)
// after the finalize transaction has committed, so a streak error never rolls
// back the review or its XP. The day is the one the learner submitted the
// work (owner Q1-A). Best-effort: any error is 'failed', never thrown. An
// appeal of the same submission reuses the ref and adds nothing.
async function recordPassDay(
  db: Database,
  row: Stored,
): Promise<VerifiedActivityResult> {
  try {
    const userId = row.user_id as string;
    const [submission] = await db
      .select({ result: sql<{ submittedAt: string } | null>`result` })
      .from(
        sql`assignment_private.get_submission(${userId}::uuid, ${row.submission_id}::uuid) as result`,
      );
    const submittedAt = submission?.result?.submittedAt;
    if (!submittedAt) return 'failed';
    return await recordVerifiedActivity(db, {
      userId,
      kind: 'task',
      ref: row.submission_id as string,
      occurredAt: new Date(submittedAt),
    });
  } catch {
    return 'failed';
  }
}

export function createManualReviewStore(db: Database): ManualReviewStore {
  // Runs one private function; unknown ids are not_found without a query.
  // Returns the committed row too, for work that must follow the commit.
  async function call(
    ids: unknown[],
    query: ReturnType<typeof sql>,
    after?: (tx: UserTransaction, row: Stored) => Promise<void>,
  ): Promise<
    { outcome: 'ok'; row: Stored } | { outcome: ManualReviewFailure }
  > {
    if (!ids.every((id) => typeof id === 'string' && uuid.test(id)))
      return { outcome: 'not_found' };
    try {
      const row = await db.transaction(async (tx) => {
        const [result] = await tx
          .select({ result: sql<Stored>`result` })
          .from(sql`${query} as result`);
        if (result && after) await after(tx, result.result);
        return result?.result;
      });
      if (!row) throw new Error('Manual review returned no row.');
      return { outcome: 'ok', row };
    } catch (error) {
      const failure = failureOf(error);
      if (failure) return { outcome: failure };
      throw error;
    }
  }
  async function run<T>(
    ids: unknown[],
    query: ReturnType<typeof sql>,
    view: (row: Stored) => T,
  ): Promise<ManualReviewResult<T>> {
    const result = await call(ids, query);
    return result.outcome === 'ok'
      ? { outcome: 'ok', review: view(result.row) }
      : result;
  }
  return {
    learnerView: (userId, id) =>
      run(
        [userId, id],
        sql`manual_review_private.learner_review(${userId}::uuid, ${id}::uuid)`,
        learner,
      ),
    appeal: (userId, id) =>
      run(
        [userId, id],
        sql`manual_review_private.appeal_review(${userId}::uuid, ${id}::uuid)`,
        learner,
      ),
    // Pins the latest approved rubric version.
    claim: (actor, id) =>
      run(
        [actor, id],
        sql`manual_review_private.claim_review(${actor}::uuid, ${id}::uuid, null::integer)`,
        reviewer,
      ),
    saveScores: (actor, id, scores, feedback) =>
      run(
        [actor, id],
        sql`manual_review_private.save_scores(${actor}::uuid, ${id}::uuid, ${JSON.stringify(scores)}::jsonb, ${feedback})`,
        reviewer,
      ),
    finalize: async (actor, id) => {
      const result = await call(
        [actor, id],
        sql`manual_review_private.finalize_review(${actor}::uuid, ${id}::uuid)`,
        awardPass,
      );
      if (result.outcome !== 'ok') return result;
      const { row } = result;
      const review = reviewer(row);
      if (row.state !== 'finalized' || row.verdict !== 'pass')
        return { outcome: 'ok', review };
      return { outcome: 'ok', review, streak: await recordPassDay(db, row) };
    },
  };
}
