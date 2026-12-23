import type { GradingJob, GradingJobStore } from '@elzero/database';
import {
  checkJobCreateSchema,
  checkJobResponseSchema,
  gradingLimits,
  gradingReportSchema,
  problemDetailsSchema,
} from '@elzero/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

const errors = {
  invalid_request: [400, 'The request is invalid.'],
  unauthenticated: [401, 'Sign in to continue.'],
  check_job_not_found: [404, 'Check job not found.'],
  submission_not_found: [404, 'Submission not found.'],
  check_job_active: [409, 'A check is already running for this assignment.'],
  check_not_offered: [409, 'This assignment has no browser check.'],
  invalid_transition: [409, 'This check cannot change that way.'],
  submission_too_large: [413, 'The submission is too large to check.'],
  rate_limited: [429, 'Please try again later.'],
  internal_error: [500, 'Something went wrong.'],
  service_unavailable: [503, 'Checks are not configured.'],
} as const;

function reject(
  request: FastifyRequest,
  reply: FastifyReply,
  code: keyof typeof errors,
  details?: unknown,
) {
  const [status, message] = errors[code];
  return reply.code(status).send(
    problemDetailsSchema.parse({
      code,
      message,
      requestId: request.id,
      ...(details !== undefined && { details }),
    }),
  );
}

// Lists only field paths and issue codes, so input values are never echoed.
const issuesAt = (
  prefix: string,
  result: { error?: { issues: { path: PropertyKey[]; code: string }[] } },
) =>
  (result.error?.issues ?? []).map((issue) => ({
    path: [prefix, ...issue.path.map(String)].join('.'),
    code: issue.code,
  }));

// error_retryable reads as pending to the learner. A browser result is never
// verified, so it cannot pass an assignment or unlock a stage.
const toJob = (job: GradingJob) =>
  checkJobResponseSchema.parse({
    job: {
      id: job.id,
      submissionId: job.submissionId,
      status: job.state === 'error_retryable' ? 'pending' : job.state,
      attemptCount: job.attemptCount,
      resultSource: job.resultSource,
      verificationStatus: job.verificationStatus,
      verified: false,
      criteria: job.criteria,
    },
  });

// Browser check jobs for the verified token's user (ADR-T03). Creation shares
// the per-learner submission write limit; the hourly, daily and size limits
// come from gradingLimits and are counted in the database. Reports need no
// extra limiter: each job allows only a few transitions.
export function registerGradingJobs(
  v1: FastifyInstance,
  store: GradingJobStore | null,
  admitSubmission: (
    request: FastifyRequest,
    reply: FastifyReply,
  ) => FastifyReply | null,
) {
  const failed = (request: FastifyRequest, reply: FastifyReply) => {
    // Ids, bodies and the token stay out of the log.
    request.log.error({ category: 'check_job_failed' }, 'check job failed');
    return reject(request, reply, 'internal_error');
  };
  const invalidBody = (
    error: { code?: string },
    request: FastifyRequest,
    reply: FastifyReply,
  ) =>
    error.code?.startsWith('FST_ERR_CTP_')
      ? reject(request, reply, 'invalid_request', [
          { path: 'body', code: 'invalid_type' },
        ])
      : failed(request, reply);
  const limited = (reply: FastifyReply, retryAfterSeconds: number) =>
    reply.header('Retry-After', String(retryAfterSeconds));

  v1.post('/check-jobs', {
    errorHandler: invalidBody,
    handler: async (request, reply) => {
      const body = checkJobCreateSchema.safeParse(request.body);
      if (!body.success)
        return reject(
          request,
          reply,
          'invalid_request',
          issuesAt('body', body),
        );
      if (body.data.contentBytes > gradingLimits.maxSubmissionBytes)
        return reject(request, reply, 'submission_too_large');
      const admitted = admitSubmission(request, reply);
      if (admitted) return admitted;
      if (!store) return reject(request, reply, 'service_unavailable');
      try {
        const userId = request.userId;
        if (!userId) throw new Error('Unauthenticated check job request.');
        const result = await store.createJob(userId, body.data);
        switch (result.outcome) {
          case 'ok':
            return reply.code(201).send(toJob(result.job));
          case 'not_found':
            return reject(request, reply, 'submission_not_found');
          case 'too_large':
            return reject(request, reply, 'submission_too_large');
          case 'active_conflict':
            return reject(request, reply, 'check_job_active');
          // #41 41b: only HTML/CSS and keys with their own check definition.
          case 'not_offered':
            return reject(request, reply, 'check_not_offered');
          // Before 0042 is applied, or while check_target is paused.
          case 'unavailable':
            return reject(request, reply, 'service_unavailable');
          case 'learner_limited':
          case 'global_limited':
            limited(reply, result.retryAfterSeconds);
            return reject(request, reply, 'rate_limited');
        }
      } catch {
        return failed(request, reply);
      }
    },
  });

  v1.post('/check-jobs/:id/result', {
    errorHandler: invalidBody,
    handler: async (request, reply) => {
      const { id } = request.params as { id: string };
      const body = gradingReportSchema.safeParse(request.body);
      if (!body.success)
        return reject(
          request,
          reply,
          'invalid_request',
          issuesAt('body', body),
        );
      if (!request.userId) return reject(request, reply, 'unauthenticated');
      if (!store) return reject(request, reply, 'service_unavailable');
      try {
        // Unknown and other learners' ids get the same 404.
        const result = await store.reportResult(request.userId, id, body.data);
        if (result.outcome === 'not_found')
          return reject(request, reply, 'check_job_not_found');
        if (result.outcome === 'invalid_transition')
          return reject(request, reply, 'invalid_transition');
        return toJob(result.job);
      } catch {
        return failed(request, reply);
      }
    },
  });

  v1.get('/check-jobs/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!request.userId) return reject(request, reply, 'unauthenticated');
    if (!store) return reject(request, reply, 'service_unavailable');
    try {
      const result = await store.getJob(request.userId, id);
      if (result.outcome === 'not_found')
        return reject(request, reply, 'check_job_not_found');
      return toJob(result.job);
    } catch {
      return failed(request, reply);
    }
  });
}
