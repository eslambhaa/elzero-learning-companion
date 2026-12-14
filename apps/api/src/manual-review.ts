import type { ManualReviewResult, ManualReviewStore } from '@elzero/database';
import {
  manualReviewLearnerSchema,
  manualReviewReviewerSchema,
  manualReviewScoresBodySchema,
  problemDetailsSchema,
} from '@elzero/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  createWriteLimit,
  MANUAL_REVIEW_WRITES_PER_WINDOW,
} from './write-limit.js';

const errors = {
  invalid_request: [400, 'The request is invalid.'],
  unauthenticated: [401, 'Sign in to continue.'],
  review_forbidden: [403, 'You cannot perform this review action.'],
  review_not_found: [404, 'Review not found.'],
  review_conflict: [409, 'The review cannot change in its current state.'],
  rate_limited: [429, 'Please try again later.'],
  internal_error: [500, 'Something went wrong.'],
  service_unavailable: [503, 'Manual reviews are not configured.'],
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

const failures = {
  forbidden: 'review_forbidden',
  not_found: 'review_not_found',
  conflict: 'review_conflict',
  invalid: 'invalid_request',
} as const;

// Manual rubric review routes (B021). The verified token's user is the actor;
// the database functions decide reviewer permission, ownership and state.
// Reviews are done by people only.
export function registerManualReviews(
  v1: FastifyInstance,
  store: ManualReviewStore | null,
) {
  const limit = createWriteLimit({
    maxPerWindow: MANUAL_REVIEW_WRITES_PER_WINDOW,
  });
  type Action<T> = (
    store: ManualReviewStore,
    userId: string,
    id: string,
    request: FastifyRequest,
  ) => Promise<ManualReviewResult<T>>;

  const handle =
    <T>(
      action: Action<T>,
      respond: (review: T) => unknown,
      { write, status = 200 }: { write: boolean; status?: number },
    ) =>
    async (request: FastifyRequest, reply: FastifyReply) => {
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
      const { id } = request.params as { id: string };
      try {
        const result = await action(store, userId, id, request);
        if (result.outcome !== 'ok')
          return reject(request, reply, failures[result.outcome]);
        return reply.code(status).send(respond(result.review));
      } catch {
        // The body and token stay out of the log.
        request.log.error(
          { category: 'manual_review_failed' },
          'manual review request failed',
        );
        return reject(request, reply, 'internal_error');
      }
    };
  const asLearner = manualReviewLearnerSchema.parse.bind(
    manualReviewLearnerSchema,
  );
  const asReviewer = manualReviewReviewerSchema.parse.bind(
    manualReviewReviewerSchema,
  );

  v1.get(
    '/manual-reviews/:id',
    handle((s, user, id) => s.learnerView(user, id), asLearner, {
      write: false,
    }),
  );
  v1.post(
    '/manual-reviews/:id/appeal',
    handle((s, user, id) => s.appeal(user, id), asLearner, {
      write: true,
      status: 201,
    }),
  );
  v1.post(
    '/manual-reviews/:id/claim',
    handle((s, user, id) => s.claim(user, id), asReviewer, { write: true }),
  );
  v1.post(
    '/manual-reviews/:id/finalize',
    handle(
      async (s, user, id, request) => {
        const result = await s.finalize(user, id);
        // A passed review still succeeds when its streak day was not saved
        // (best-effort, #118); log the category only, never ids.
        if ('streak' in result && result.streak === 'failed')
          request.log.warn(
            { category: 'streak_record_failed' },
            'streak record failed',
          );
        return result;
      },
      asReviewer,
      { write: true },
    ),
  );
  v1.put('/manual-reviews/:id/scores', {
    errorHandler: (error: { code?: string }, request, reply) =>
      error.code?.startsWith('FST_ERR_CTP_')
        ? reject(request, reply, 'invalid_request')
        : reject(request, reply, 'internal_error'),
    handler: async (request, reply) => {
      const body = manualReviewScoresBodySchema.safeParse(request.body);
      if (!body.success)
        return reject(
          request,
          reply,
          'invalid_request',
          // Paths and issue codes only, so input values are never echoed.
          body.error.issues.map((issue) => ({
            path: ['body', ...issue.path.map(String)].join('.'),
            code: issue.code,
          })),
        );
      return handle(
        (s, user, id) =>
          s.saveScores(user, id, body.data.scores, body.data.feedback),
        asReviewer,
        { write: true },
      )(request, reply);
    },
  });
}
