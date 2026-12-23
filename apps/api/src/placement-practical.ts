import type { PlacementPracticalStore } from '@elzero/database';
import {
  placementPracticalResponseSchema,
  placementPracticalSubmitResponseSchema,
  placementPracticalSubmitSchema,
  placementReviewDetailSchema,
  placementReviewFinalizeSchema,
  placementReviewQueueSchema,
  placementReviewStateResponseSchema,
  placementReviewVerdictResponseSchema,
  problemDetailsSchema,
} from '@elzero/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  createWriteLimit,
  MANUAL_REVIEW_WRITES_PER_WINDOW,
} from './write-limit.js';

type WriteLimit = ReturnType<typeof createWriteLimit>;

const errors = {
  invalid_request: [400, 'The request is invalid.'],
  unauthenticated: [401, 'Sign in to continue.'],
  review_forbidden: [403, 'You cannot perform this review action.'],
  placement_attempt_not_found: [404, 'Placement attempt not found.'],
  review_not_found: [404, 'Review not found.'],
  practical_not_open: [
    409,
    'The practical part of this attempt cannot be sent now.',
  ],
  practical_unavailable: [409, 'The practical part is not available yet.'],
  review_conflict: [409, 'The review cannot change in its current state.'],
  rate_limited: [429, 'Please try again later.'],
  internal_error: [500, 'Something went wrong.'],
  service_unavailable: [503, 'Placement reviews are not configured.'],
} as const;
type Code = keyof typeof errors;

function reject(
  request: FastifyRequest,
  reply: FastifyReply,
  code: Code,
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

const reviewFailures = {
  forbidden: 'review_forbidden',
  not_found: 'review_not_found',
  conflict: 'review_conflict',
  invalid: 'invalid_request',
} as const satisfies Record<string, Code>;
const submitFailures = {
  not_found: 'placement_attempt_not_found',
  not_submitted: 'practical_not_open',
  already_recorded: 'practical_not_open',
  already_submitted: 'practical_not_open',
  unavailable: 'practical_unavailable',
  invalid: 'invalid_request',
} as const satisfies Record<string, Code>;

// Lists only field paths and issue codes, so input values are never echoed.
const issues = (error: {
  issues: { path: (string | number)[]; code: string }[];
}) =>
  error.issues.map((issue) => ({
    path: ['body', ...issue.path.map(String)].join('.'),
    code: issue.code,
  }));

// The ids in /placement-reviews/:attemptId and in
// /placement/attempts/:id/practical are replaced before a path is logged, so
// a log line names no attempt. Applied to the decoded path, since the router
// matches percent-encoded spellings too.
const reviewPath = /(\/placement-reviews\/+)[^/]+/gi;
const practicalPath = /(\/placement\/+attempts\/+)[^/]+(?=\/+practical\/*$)/i;
export function maskPlacementPracticalPath(url: string): string {
  let path = url;
  try {
    path = decodeURIComponent(url);
  } catch {
    // A malformed escape is logged as given, still masked below.
  }
  const masked = path
    .replace(reviewPath, '$1:id')
    .replace(practicalPath, '$1:id');
  return masked === path ? url : masked;
}

// The practical part of placement, reviewed by people (#117). The verified
// token's user is the actor; a userId in a query or body is ignored. The
// database functions decide ownership, the reviewer permission and state;
// every response is parsed with its shared schema and is private, no-store.
// Logs carry a fixed category only: never ids, answers or feedback.
export function registerPlacementPractical(
  v1: FastifyInstance,
  store: PlacementPracticalStore | null,
  placementLimit: WriteLimit,
) {
  const reviewLimit = createWriteLimit({
    maxPerWindow: MANUAL_REVIEW_WRITES_PER_WINDOW,
  });
  const admit = (
    limit: WriteLimit,
    userId: string,
    reply: FastifyReply,
  ): boolean => {
    const admitted = limit.check(userId);
    if ('ok' in admitted) return true;
    reply.header('Retry-After', String(admitted.retryAfterSeconds));
    return false;
  };
  const failed = (request: FastifyRequest, reply: FastifyReply) => {
    request.log.error(
      { category: 'placement_practical_failed' },
      'placement practical request failed',
    );
    return reject(request, reply, 'internal_error');
  };
  const send = (reply: FastifyReply, status: number, body: unknown) =>
    reply.code(status).header('Cache-Control', 'private, no-store').send(body);
  // An empty, malformed or non-JSON body is an invalid request.
  const bodyErrors = (
    error: { code?: string },
    request: FastifyRequest,
    reply: FastifyReply,
  ) =>
    error.code?.startsWith('FST_ERR_CTP_')
      ? reject(request, reply, 'invalid_request', [
          { path: 'body', code: 'invalid_type' },
        ])
      : failed(request, reply);

  v1.get('/placement/attempts/:id/practical', async (request, reply) => {
    const userId = request.userId;
    if (!userId) return reject(request, reply, 'unauthenticated');
    if (!store) return reject(request, reply, 'service_unavailable');
    const { id } = request.params as { id: string };
    try {
      const result = await store.questions(userId, id);
      if (result.outcome !== 'ok')
        return reject(request, reply, 'placement_attempt_not_found');
      return send(
        reply,
        200,
        placementPracticalResponseSchema.parse(result.practical),
      );
    } catch {
      return failed(request, reply);
    }
  });

  v1.post('/placement/attempts/:id/practical', {
    errorHandler: bodyErrors,
    handler: async (request, reply) => {
      const userId = request.userId;
      if (!userId) return reject(request, reply, 'unauthenticated');
      const body = placementPracticalSubmitSchema.safeParse(request.body);
      if (!body.success)
        return reject(request, reply, 'invalid_request', issues(body.error));
      if (!admit(placementLimit, userId, reply))
        return reject(request, reply, 'rate_limited');
      if (!store) return reject(request, reply, 'service_unavailable');
      const { id } = request.params as { id: string };
      try {
        const result = await store.submit(userId, id, body.data.answers);
        if (result.outcome !== 'ok')
          return reject(request, reply, submitFailures[result.outcome]);
        return send(
          reply,
          201,
          placementPracticalSubmitResponseSchema.parse({ submitted: true }),
        );
      } catch {
        return failed(request, reply);
      }
    },
  });

  type Outcome<T> = { outcome: 'ok' } & T;
  const reviewRoute =
    <T>(
      action: (
        store: PlacementPracticalStore,
        userId: string,
        attemptId: string,
        request: FastifyRequest,
      ) => Promise<Outcome<T> | { outcome: keyof typeof reviewFailures }>,
      respond: (result: Outcome<T>) => unknown,
      { write }: { write: boolean },
    ) =>
    async (request: FastifyRequest, reply: FastifyReply) => {
      const userId = request.userId;
      if (!userId) return reject(request, reply, 'unauthenticated');
      if (write && !admit(reviewLimit, userId, reply))
        return reject(request, reply, 'rate_limited');
      if (!store) return reject(request, reply, 'service_unavailable');
      const { attemptId = '' } = request.params as { attemptId?: string };
      try {
        const result = await action(store, userId, attemptId, request);
        if (result.outcome !== 'ok')
          return reject(
            request,
            reply,
            reviewFailures[result.outcome as keyof typeof reviewFailures],
          );
        return send(reply, 200, respond(result as Outcome<T>));
      } catch {
        return failed(request, reply);
      }
    };

  v1.get(
    '/placement-reviews',
    reviewRoute(
      (s, user) => s.queue(user),
      (result) => placementReviewQueueSchema.parse({ reviews: result.reviews }),
      { write: false },
    ),
  );
  v1.get(
    '/placement-reviews/:attemptId',
    reviewRoute(
      (s, user, attempt) => s.detail(user, attempt),
      (result) => placementReviewDetailSchema.parse(result.review),
      { write: false },
    ),
  );
  v1.post(
    '/placement-reviews/:attemptId/claim',
    reviewRoute(
      (s, user, attempt) => s.claim(user, attempt),
      (result) =>
        placementReviewStateResponseSchema.parse({ state: result.state }),
      { write: true },
    ),
  );
  v1.post(
    '/placement-reviews/:attemptId/release',
    reviewRoute(
      (s, user, attempt) => s.release(user, attempt),
      (result) =>
        placementReviewStateResponseSchema.parse({ state: result.state }),
      { write: true },
    ),
  );
  v1.post('/placement-reviews/:attemptId/finalize', {
    errorHandler: bodyErrors,
    handler: async (request, reply) => {
      if (!request.userId) return reject(request, reply, 'unauthenticated');
      const body = placementReviewFinalizeSchema.safeParse(request.body);
      if (!body.success)
        return reject(request, reply, 'invalid_request', issues(body.error));
      return reviewRoute(
        async (s, user, attempt, req) => {
          const result = await s.finalize(
            user,
            attempt,
            body.data.criteria,
            body.data.feedback,
          );
          // A pass still succeeds when its streak day was not saved
          // (best-effort, #117 D5); log the category only, never ids.
          if (result.outcome === 'ok' && result.streak === 'failed')
            req.log.warn(
              { category: 'streak_record_failed' },
              'streak record failed',
            );
          return result;
        },
        (result) =>
          placementReviewVerdictResponseSchema.parse({
            verdict: result.verdict,
          }),
        { write: true },
      )(request, reply);
    },
  });
}
