import type {
  PreferenceStore,
  StudySessionRecord,
  StudySessionStore,
} from '@elzero/database';
import {
  idempotencyKeySchema,
  problemDetailsSchema,
  studySessionActionSchema,
  studySessionResponseSchema,
  studyTodayResponseSchema,
} from '@elzero/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  createWriteLimit,
  STUDY_SESSION_WRITES_PER_WINDOW,
} from './write-limit.js';

const errors = {
  invalid_request: [400, 'The request is invalid.'],
  unauthenticated: [401, 'Sign in to continue.'],
  study_session_not_found: [404, 'Study session not found.'],
  study_session_active: [
    409,
    'Another study session is already running or paused.',
  ],
  rate_limited: [429, 'Please try again later.'],
  internal_error: [500, 'Something went wrong.'],
  service_unavailable: [503, 'Study sessions are not configured.'],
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

const toSession = (session: StudySessionRecord) => ({
  id: session.id,
  state: session.state,
  startedAt: session.startedAt.toISOString(),
  endedAt: session.endedAt?.toISOString() ?? null,
  accumulatedSeconds: session.accumulatedSeconds,
  runningSince: session.runningSince?.toISOString() ?? null,
});

// Focus timer routes for the verified token's user. Every time comes from the
// server clock; study time never grants XP.
export function registerStudySessions(
  v1: FastifyInstance,
  store: StudySessionStore | null,
  preferences: PreferenceStore | null,
) {
  const limit = createWriteLimit({
    maxPerWindow: STUDY_SESSION_WRITES_PER_WINDOW,
  });
  const failed = (request: FastifyRequest, reply: FastifyReply) => {
    // The key, body and token stay out of the log.
    request.log.error(
      { category: 'study_session_failed' },
      'study session request failed',
    );
    return reject(request, reply, 'internal_error');
  };
  const admit = (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.userId) return reject(request, reply, 'unauthenticated');
    const result = limit.check(request.userId);
    if ('ok' in result) return null;
    reply.header('Retry-After', String(result.retryAfterSeconds));
    return reject(request, reply, 'rate_limited');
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

  v1.post('/study-sessions', {
    errorHandler: invalidBody,
    handler: async (request, reply) => {
      const key = idempotencyKeySchema.safeParse(
        request.headers['idempotency-key'],
      );
      if (!key.success)
        return reject(
          request,
          reply,
          'invalid_request',
          issuesAt('headers.idempotency-key', key),
        );
      const limited = admit(request, reply);
      if (limited) return limited;
      if (!store) return reject(request, reply, 'service_unavailable');
      try {
        const userId = request.userId;
        if (!userId) throw new Error('Unauthenticated study session request.');
        const result = await store.start(userId, key.data);
        if (result.outcome === 'conflict')
          return reject(request, reply, 'study_session_active');
        return reply.code(result.outcome === 'created' ? 201 : 200).send(
          studySessionResponseSchema.parse({
            session: toSession(result.session),
          }),
        );
      } catch {
        return failed(request, reply);
      }
    },
  });

  v1.patch('/study-sessions/:id', {
    errorHandler: invalidBody,
    handler: async (request, reply) => {
      const { id } = request.params as { id: string };
      const body = studySessionActionSchema.safeParse(request.body);
      if (!body.success)
        return reject(
          request,
          reply,
          'invalid_request',
          issuesAt('body', body),
        );
      const limited = admit(request, reply);
      if (limited) return limited;
      if (!store) return reject(request, reply, 'service_unavailable');
      try {
        const userId = request.userId;
        if (!userId) throw new Error('Unauthenticated study session request.');
        // Unknown and other learners' ids get the same 404.
        const result = await store.transition(userId, id, body.data.action);
        if (result.outcome === 'not_found')
          return reject(request, reply, 'study_session_not_found');
        return studySessionResponseSchema.parse({
          session: toSession(result.session),
        });
      } catch {
        return failed(request, reply);
      }
    },
  });

  v1.get('/study-sessions/today', async (request, reply) => {
    if (!request.userId) return reject(request, reply, 'unauthenticated');
    if (!store) return reject(request, reply, 'service_unavailable');
    try {
      const userId = request.userId;
      if (!userId) throw new Error('Unauthenticated study session request.');
      const saved = preferences ? await preferences.get(userId) : null;
      const today = await store.today(userId, {
        timeZone: saved?.timeZone ?? 'UTC',
      });
      return studyTodayResponseSchema.parse({
        ...today,
        minutesGoal: saved?.dailyMinutesGoal ?? null,
        tasksGoal: saved?.dailyTasksGoal ?? null,
        session: today.session && toSession(today.session),
      });
    } catch {
      return failed(request, reply);
    }
  });
}
