import type {
  AssignmentResults,
  AssignmentReviewResult,
  CheckJobStatus,
  StoredCheckCriterion,
} from '@elzero/shared';
import { sql } from 'drizzle-orm';
import type { Database } from './index.js';
import { iso, uuid, type Stored } from './manual-review.js';
import type { assignmentCheckJobs } from './schema.js';

// #41 part 41b: the learner's results on the assignment page. The newest
// check job of their submission and the newest review of their submissions
// of the same assignment (item and version) are read as the learner, so RLS
// limits both to their own rows; a waiting unclaimed review moves to the
// newest submission (0044), but before 0044, or once claimed, the review may
// sit on an earlier submission. The review itself comes from learner_review as the API role:
// state only until it is finalized, never the reviewer. No migration.

type JobState = (typeof assignmentCheckJobs.$inferSelect)['state'];
const empty: AssignmentResults = { check: null, review: null };

// The learner's view (learner_review) without its ids.
const learnerView = (row: Stored): AssignmentReviewResult => ({
  reason: row.reason,
  state: row.state,
  dueAt: iso(row.due_at),
  createdAt: iso(row.created_at),
  ...(row.state === 'finalized' && {
    finalizedAt: iso(row.finalized_at as string),
    total: row.total as number,
    verdict: row.verdict as 'pass' | 'fail',
    scores: row.scores as Record<string, number>,
    feedback: row.feedback as string,
  }),
});

// error_retryable reads as pending, as on GET /v1/check-jobs/:id.
const statusOf = (state: JobState): CheckJobStatus =>
  state === 'error_retryable' ? 'pending' : state;

export async function readAssignmentResults(
  db: Database,
  userId: string,
  submissionId: unknown,
): Promise<AssignmentResults> {
  if (typeof userId !== 'string' || !uuid.test(userId))
    throw new Error('Invalid learner id.');
  if (typeof submissionId !== 'string' || !uuid.test(submissionId))
    return empty;
  return db.transaction(async (tx) => {
    const claims = JSON.stringify({ sub: userId, role: 'authenticated' });
    await tx.execute(sql`set local role authenticated`);
    await tx.execute(
      sql`select set_config('request.jwt.claims', ${claims}, true)`,
    );
    const [job] = await tx
      .select({
        state: sql<JobState>`state`,
        attemptCount: sql<number>`attempt_count`,
        criteria: sql<StoredCheckCriterion[]>`criteria`,
        updatedAt: sql<string>`updated_at`,
      })
      .from(sql`public.assignment_check_jobs`)
      .where(
        sql`user_id = ${userId}::uuid and submission_id = ${submissionId}::uuid`,
      )
      .orderBy(sql`updated_at desc, id desc`)
      .limit(1);
    const [found] = await tx
      .select({ id: sql<string>`r.id` })
      .from(
        sql`public.manual_reviews r
          join public.assignment_submissions s on s.id = r.submission_id
          join public.assignment_submissions mine
            on mine.content_item_id = s.content_item_id
           and mine.content_version_id = s.content_version_id`,
      )
      .where(
        sql`mine.id = ${submissionId}::uuid and mine.user_id = ${userId}::uuid
          and s.user_id = ${userId}::uuid and r.user_id = ${userId}::uuid`,
      )
      .orderBy(sql`r.created_at desc, r.id desc`)
      .limit(1);
    await tx.execute(sql`reset role`);
    let review: AssignmentReviewResult | null = null;
    if (found) {
      const [row] = await tx
        .select({ result: sql<Stored>`result` })
        .from(
          sql`manual_review_private.learner_review(${userId}::uuid, ${found.id}::uuid) as result`,
        );
      if (!row?.result) throw new Error('Review was not read.');
      review = learnerView(row.result);
    }
    return {
      check: job
        ? {
            status: statusOf(job.state),
            attemptCount: Number(job.attemptCount),
            resultSource: 'browser',
            verificationStatus: 'unverified',
            verified: false,
            criteria: (job.criteria ?? []).map(({ id, label, passed }) => ({
              id,
              label,
              passed,
            })),
            checkedAt: iso(job.updatedAt),
          }
        : null,
      review,
    };
  });
}
