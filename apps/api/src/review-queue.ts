import type { ManualReviewResult, ReviewQueueStore } from '@elzero/database';
import {
  gradingQueueResponseSchema,
  manualReviewReviewerSchema,
  problemDetailsSchema,
  reviewerWorkSchema,
} from '@elzero/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  createWriteLimit,
  MANUAL_REVIEW_WRITES_PER_WINDOW,
} from './write-limit.js';

const errors = {
  unauthenticated: [401, 'Sign in to continue.'],
  review_forbidden: [403, 'You cannot perform this review action.'],
  review_not_found: [404, 'Review not found.'],
  review_conflict: [409, 'The review cannot change in its current state.'],
  invalid_request: [400, 'The request is invalid.'],
  rate_limited: [429, 'Please try again later.'],
  internal_error: [500, 'Something went wrong.'],
  service_unavailable: [503, 'The grading queue is not configured.'],
} as const;
type Code = keyof typeof errors;

function reject(request: FastifyRequest, reply: FastifyReply, code: Code) {
  const [status, message] = errors[code];
  return reply
    .code(status)
    .send(problemDetailsSchema.parse({ code, message, requestId: request.id }));
}

const failures = {
  forbidden: 'review_forbidden',
  not_found: 'review_not_found',
  conflict: 'review_conflict',
  invalid: 'invalid_request',
} as const;

// The ids in grading queue paths, and in the 0017 /manual-reviews/:id paths
// the review screen calls (claim, scores, finalize), are replaced before a
// path is logged, so a log line names no job or review. Applied to the
// decoded path, since the router matches percent-encoded spellings too.
const queuePath =
  /(\/(?:review-queue\/+(?:checks|reviews)|manual-reviews)\/+)[^/]+/gi;
export function maskReviewQueuePath(url: string): string {
  let path = url;
  try {
    path = decodeURIComponent(url);
  } catch {
    // A malformed escape is logged as given, still masked below.
  }
  const masked = path.replace(queuePath, '$1:id');
  return masked === path ? url : masked;
}

// The grading queue for reviewers (#37, 37b). The verified token's user is
// the actor; a userId in a query or body is ignored. The database functions
// decide the reviewer permission, ownership and state; every response is
// parsed with its shared schema, so nothing outside the contract (a learner
// id) is ever sent. Logs carry a fixed category only.
export function registerReviewQueue(
  v1: FastifyInstance,
  store: ReviewQueueStore | null,
) {
  const limit = createWriteLimit({
    maxPerWindow: MANUAL_REVIEW_WRITES_PER_WINDOW,
  });
  type Action<T> = (
    store: ReviewQueueStore,
    userId: string,
    params: Record<string, string>,
  ) => Promise<ManualReviewResult<T>>;

  const handle =
    <T>(
      action: Action<T>,
      respond: (value: T) => unknown,
      { write }: { write: boolean },
    ) =>
    async (request: FastifyRequest, reply: FastifyReply) => {
      reply.header('Cache-Control', 'private, no-store');
      const userId = request.userId;
      if (!userId) return reject(request, reply, 'unauthenticated');
      if (write) {
        const admitted = limit.check(userId);
        if (!('ok' in admitted)) {
          reply.header('Retry-After', String(admitted.retryAfterSeconds));
          return reject(request, reply, 'rate_limited');
        }
      }
      if (!store) return reject(request, reply, 'service_unavailable');
      try {
        const result = await action(
          store,
          userId,
          request.params as Record<string, string>,
        );
        if (result.outcome !== 'ok')
          return reject(request, reply, failures[result.outcome]);
        return reply.code(200).send(respond(result.review));
      } catch {
        request.log.error(
          { category: 'review_queue_failed' },
          'review queue request failed',
        );
        return reject(request, reply, 'internal_error');
      }
    };

  v1.get(
    '/review-queue',
    handle(
      (s, user) => s.queue(user),
      (value) => gradingQueueResponseSchema.parse(value),
      { write: false },
    ),
  );
  // The body is ignored; one that cannot be parsed is a 400 that echoes
  // nothing.
  v1.post('/review-queue/checks/:jobId/start', {
    errorHandler: (error: { code?: string }, request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return error.code?.startsWith('FST_ERR_CTP_')
        ? reject(request, reply, 'invalid_request')
        : reject(request, reply, 'internal_error');
    },
    handler: handle(
      (s, user, params) => s.startCheck(user, String(params.jobId)),
      (value) => manualReviewReviewerSchema.parse(value),
      { write: true },
    ),
  });
  v1.get(
    '/review-queue/reviews/:id',
    handle(
      (s, user, params) => s.reviewerView(user, String(params.id)),
      (value) => reviewerWorkSchema.parse(value),
      { write: false },
    ),
  );
}
