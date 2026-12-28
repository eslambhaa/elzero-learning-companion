import { sql } from 'drizzle-orm';
import type {
  GradingCriterion,
  GradingQueueResponse,
  ManualReviewReviewerView,
  QueueAssignment,
  ReviewerWork,
} from '@elzero/shared';
import type { Database } from './index.js';
import {
  failureOf,
  iso,
  reviewer,
  uuid,
  type ManualReviewResult,
  type Stored,
} from './manual-review.js';

// The grading queue for reviewers (#37, 37b). Every call goes through the
// manual_review_private functions of migration 0026, which only the API role
// executes and which check the reviewer permission, ownership and state
// themselves. Their error codes map to the 0017 outcomes; no database detail
// leaves this module. No value returned here carries the learner's user id.
export type ReviewQueueStore = {
  queue(actor: string): Promise<ManualReviewResult<GradingQueueResponse>>;
  startCheck(
    actor: string,
    jobId: string,
  ): Promise<ManualReviewResult<ManualReviewReviewerView>>;
  reviewerView(
    actor: string,
    reviewId: string,
  ): Promise<ManualReviewResult<ReviewerWork>>;
};

type StoredAssignment = {
  key: string;
  titleAr: string | null;
  titleEn: string | null;
};
type StoredQueue = {
  reviews: {
    id: string;
    reason: GradingQueueResponse['reviews'][number]['reason'];
    state: GradingQueueResponse['reviews'][number]['state'];
    dueAt: string;
    createdAt: string;
    claim: GradingQueueResponse['reviews'][number]['claim'];
    assignment: StoredAssignment;
  }[];
  reviewsMore: boolean;
  checks: {
    jobId: string;
    waitingSince: string;
    attemptCount: number;
    assignment: StoredAssignment;
  }[];
  checksMore: boolean;
};
type StoredWork = {
  review: Stored & { rubric_version_id?: string | null };
  assignment: StoredAssignment & {
    githubUrl: string | null;
    submittedAt: string;
    // 0044: the code of a code submission, else null (absent before 0044).
    code?: { html: string; css: string; script: string } | null;
  };
  rubric: { key: string; maxPoints: number; position: number }[];
  passThreshold: number;
  check: {
    attemptCount: number;
    criteria: GradingCriterion[];
    // An assignment_submission review's job state (#41 41b, 0042).
    status?: 'passed' | 'failed' | 'needs_review';
  } | null;
};

const assignment = (value: StoredAssignment): QueueAssignment => ({
  key: value.key,
  titleAr: value.titleAr ?? null,
  titleEn: value.titleEn ?? null,
});

const queueOf = (value: StoredQueue): GradingQueueResponse => ({
  reviews: value.reviews.map((row) => ({
    id: row.id,
    reason: row.reason,
    state: row.state,
    dueAt: iso(row.dueAt),
    createdAt: iso(row.createdAt),
    claim: row.claim,
    assignment: assignment(row.assignment),
  })),
  reviewsMore: value.reviewsMore === true,
  checks: value.checks.map((row) => ({
    jobId: row.jobId,
    waitingSince: iso(row.waitingSince),
    attemptCount: row.attemptCount,
    assignment: assignment(row.assignment),
  })),
  checksMore: value.checksMore === true,
});

const workOf = (value: StoredWork): ReviewerWork => ({
  // reviewer_review leaves original_review_id out (question 5).
  review: { ...reviewer(value.review), originalReviewId: null },
  assignment: {
    ...assignment(value.assignment),
    githubUrl: value.assignment.githubUrl,
    code: value.assignment.code ?? null,
    submittedAt: iso(value.assignment.submittedAt),
  },
  rubric: value.rubric.map(({ key, maxPoints, position }) => ({
    key,
    maxPoints,
    position,
  })),
  passThreshold: value.passThreshold,
  check: value.check
    ? {
        attemptCount: value.check.attemptCount,
        criteria: value.check.criteria.map(({ id, label, passed }) => ({
          id,
          label,
          passed,
        })),
        ...(value.check.status !== undefined && {
          status: value.check.status,
        }),
      }
    : null,
});

export function createReviewQueueStore(db: Database): ReviewQueueStore {
  // Runs one private function; malformed ids are not_found without a query.
  // Each call is one statement; only the write runs in an explicit
  // transaction, so a read is one round trip.
  async function run<S, T>(
    ids: unknown[],
    call: ReturnType<typeof sql>,
    view: (value: S) => T,
    write = false,
  ): Promise<ManualReviewResult<T>> {
    if (!ids.every((id) => typeof id === 'string' && uuid.test(id)))
      return { outcome: 'not_found' };
    const once = async (q: Pick<Database, 'select'>) => {
      const [row] = await q
        .select({ result: sql<S>`result` })
        .from(sql`${call} as result`);
      return row?.result;
    };
    try {
      const value = write ? await db.transaction(once) : await once(db);
      if (!value) throw new Error('Review queue returned no value.');
      return { outcome: 'ok', review: view(value) };
    } catch (error) {
      const failure = failureOf(error);
      if (failure) return { outcome: failure };
      throw new Error('Review queue call failed.');
    }
  }
  return {
    queue: (actor) =>
      run(
        [actor],
        sql`manual_review_private.review_queue(${actor}::uuid, 100)`,
        queueOf,
      ),
    startCheck: (actor, jobId) =>
      run(
        [actor, jobId],
        sql`manual_review_private.start_check_review(${actor}::uuid, ${jobId}::uuid)`,
        reviewer,
        true,
      ),
    reviewerView: (actor, reviewId) =>
      run(
        [actor, reviewId],
        sql`manual_review_private.reviewer_review(${actor}::uuid, ${reviewId}::uuid)`,
        workOf,
      ),
  };
}
