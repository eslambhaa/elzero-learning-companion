import { sql } from 'drizzle-orm';
import {
  browserCheckOffered,
  checkCriterionById,
  gradingLimits,
  type GradingReport,
} from '@elzero/shared';
import type { Database } from './index.js';
import type { assignmentCheckJobs } from './schema.js';

type Row = typeof assignmentCheckJobs.$inferSelect;

export type GradingJob = {
  id: string;
  submissionId: string;
  contentItemId: string;
  state: Row['state'];
  attemptCount: number;
  resultSource: 'browser';
  verificationStatus: 'unverified';
  criteria: Row['criteria'];
  createdAt: Date;
  updatedAt: Date;
};
export type GradingJobCreateResult =
  | { outcome: 'ok'; job: GradingJob }
  | { outcome: 'too_large' }
  | { outcome: 'active_conflict' }
  | { outcome: 'learner_limited'; retryAfterSeconds: number }
  | { outcome: 'global_limited'; retryAfterSeconds: number }
  | { outcome: 'not_found' }
  | { outcome: 'not_offered' }
  | { outcome: 'unavailable' };
export type GradingJobReportResult =
  | { outcome: 'ok'; job: GradingJob }
  | { outcome: 'not_found' }
  | { outcome: 'invalid_transition' };
export type GradingJobReadResult =
  { outcome: 'ok'; job: GradingJob } | { outcome: 'not_found' };
export type GradingJobStore = {
  createJob(
    userId: string,
    input: { submissionId: string; contentBytes: number },
  ): Promise<GradingJobCreateResult>;
  reportResult(
    userId: string,
    jobId: string,
    report: GradingReport,
  ): Promise<GradingJobReportResult>;
  getJob(userId: string, jobId: string): Promise<GradingJobReadResult>;
};

// A row as returned by the private functions (to_jsonb).
type StoredJob = {
  id: string;
  submission_id: string;
  content_item_id: string;
  state: Row['state'];
  attempt_count: number;
  result_source: 'browser';
  verification_status: 'unverified';
  criteria: Row['criteria'];
  created_at: string;
  updated_at: string;
};

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
// First run plus the allowed retries.
const maxAttempts = gradingLimits.maxRetries + 1;

function checkUser(userId: unknown) {
  if (typeof userId !== 'string' || !uuid.test(userId))
    throw new Error('Invalid learner id.');
}

// Before 0042 is applied (42883 undefined function) or while its execute is
// revoked (42501, the documented pause), check_target cannot be called; the
// route answers 503 instead of 500. Any other error is rethrown.
const checkTargetMissing = new Set(['42883', '42501']);
function checkTargetUnavailable(error: unknown) {
  for (let e: unknown = error; e instanceof Error; e = e.cause) {
    const code = (e as { code?: unknown }).code;
    if (
      typeof code === 'string' &&
      checkTargetMissing.has(code) &&
      e.message.includes('check_target')
    )
      return true;
  }
  return false;
}

const toJob = (stored: StoredJob): GradingJob => ({
  id: stored.id,
  submissionId: stored.submission_id,
  contentItemId: stored.content_item_id,
  state: stored.state,
  attemptCount: stored.attempt_count,
  resultSource: stored.result_source,
  verificationStatus: stored.verification_status,
  criteria: stored.criteria,
  createdAt: new Date(stored.created_at),
  updatedAt: new Date(stored.updated_at),
});

// Browser check jobs. Every state change, limit and expiry is decided by the
// grading_private functions; a result is unverified feedback and never
// touches submissions, stage progress or XP.
export function createGradingJobStore(db: Database): GradingJobStore {
  const call = async <T>(query: ReturnType<typeof sql>) => {
    const [row] = await db
      .select({ result: sql<T>`result` })
      .from(sql`${query} as result`);
    return row?.result ?? null;
  };
  return {
    async createJob(userId, { submissionId, contentBytes }) {
      checkUser(userId);
      if (!Number.isSafeInteger(contentBytes) || contentBytes < 0)
        throw new Error('Invalid content size.');
      if (contentBytes > gradingLimits.maxSubmissionBytes)
        return { outcome: 'too_large' };
      if (typeof submissionId !== 'string' || !uuid.test(submissionId))
        return { outcome: 'not_found' };
      // #41 41b (0042): only an assignment the page offers a browser check
      // for gets a job; nothing is stored or counted otherwise.
      let target: { assignmentKey: string; courseKey: string } | null;
      try {
        target = await call<{
          assignmentKey: string;
          courseKey: string;
        } | null>(
          sql`grading_private.check_target(${userId}::uuid, ${submissionId}::uuid)`,
        );
      } catch (error) {
        if (checkTargetUnavailable(error)) return { outcome: 'unavailable' };
        throw error;
      }
      if (!target) return { outcome: 'not_found' };
      if (!browserCheckOffered(target.courseKey, target.assignmentKey))
        return { outcome: 'not_offered' };
      const result = await call<
        | { outcome: 'ok'; job: StoredJob }
        | Exclude<GradingJobCreateResult, { outcome: 'ok' }>
      >(
        sql`grading_private.create_job(${userId}::uuid, ${submissionId}::uuid, ${contentBytes}::bigint, ${gradingLimits.maxSubmissionBytes}::integer, ${gradingLimits.perLearnerPerHour}::integer, ${gradingLimits.globalPerDay}::integer, ${gradingLimits.job.wallSeconds}::integer, ${maxAttempts}::integer)`,
      );
      if (!result) throw new Error('Check job was not created.');
      return result.outcome === 'ok'
        ? { outcome: 'ok', job: toJob(result.job) }
        : result;
    },
    async reportResult(userId, jobId, report) {
      checkUser(userId);
      if (typeof jobId !== 'string' || !uuid.test(jobId))
        return { outcome: 'not_found' };
      // Labels come from the shared catalog, never from the client.
      const criteria = JSON.stringify(
        (report.criteria ?? []).map(({ id, passed }) => ({
          id,
          label: checkCriterionById(id)?.en ?? id,
          passed,
        })),
      );
      const result = await call<
        | { outcome: 'ok'; job: StoredJob }
        | { outcome: 'not_found' | 'invalid_transition' }
      >(
        sql`grading_private.report_result(${userId}::uuid, ${jobId}::uuid, ${report.outcome}, ${criteria}::jsonb, ${gradingLimits.job.wallSeconds}::integer, ${maxAttempts}::integer)`,
      );
      if (!result) throw new Error('Check job result was not saved.');
      return result.outcome === 'ok'
        ? { outcome: 'ok', job: toJob(result.job) }
        : result;
    },
    // Reading first turns the learner's abandoned queued or running jobs
    // into error_retryable, so a closed tab cannot hold the active slot.
    async getJob(userId, jobId) {
      checkUser(userId);
      if (typeof jobId !== 'string' || !uuid.test(jobId))
        return { outcome: 'not_found' };
      return db.transaction(async (tx) => {
        await tx.execute(
          sql`select grading_private.expire_stale(${userId}::uuid, ${gradingLimits.job.wallSeconds}::integer, ${maxAttempts}::integer)`,
        );
        const [row] = await tx
          .select({ result: sql<StoredJob | null>`result` })
          .from(
            sql`grading_private.get_job(${userId}::uuid, ${jobId}::uuid) as result`,
          );
        return row?.result
          ? { outcome: 'ok', job: toJob(row.result) }
          : { outcome: 'not_found' };
      });
    },
  };
}
