import type { NotificationStore } from '@elzero/database';
import {
  notificationPreferencesPatchSchema,
  notificationPreferencesResponseSchema,
  notificationsConfig,
  notificationsResponseSchema,
  problemDetailsSchema,
} from '@elzero/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  createWriteLimit,
  NOTIFICATION_WRITES_PER_WINDOW,
  WRITE_MAX_IDENTITIES,
} from './write-limit.js';

const errors = {
  unauthenticated: [401, 'Sign in to continue.'],
  invalid_request: [400, 'The request is invalid.'],
  not_found: [404, 'Not found.'],
  rate_limited: [429, 'Please try again later.'],
  internal_error: [500, 'Something went wrong.'],
  service_unavailable: [503, 'Notifications are not configured.'],
} as const;
type Code = keyof typeof errors;

function reject(
  request: FastifyRequest,
  reply: FastifyReply,
  code: Code,
  details?: { path: string; code: string }[],
) {
  const [status, message] = errors[code];
  reply.header('Cache-Control', 'private, no-store');
  return reply.code(status).send(
    problemDetailsSchema.parse({
      code,
      message,
      requestId: request.id,
      ...(details && { details }),
    }),
  );
}

// The notice id in /notifications/:id/read is replaced before a path is
// logged, so a log line names no notice. Applied to the decoded path, since
// the router matches percent-encoded spellings too.
const noticePath = /(\/notifications\/+)[^/]+(\/+read)/gi;
export function maskNotificationPath(url: string): string {
  let path = url;
  try {
    path = decodeURIComponent(url);
  } catch {
    // A malformed escape is logged as given, still masked below.
  }
  const masked = path.replace(noticePath, '$1:id$2');
  return masked === path ? url : masked;
}

// GET /notifications evaluates at most once per learner per window; inside
// the window the stored list is returned. Per process and in memory, like
// the write limit; an expired entry is removed before a new learner is
// admitted, and a full table skips evaluation rather than growing.
export function createEvaluationThrottle({
  windowMs = notificationsConfig.evaluateEverySeconds * 1000,
  maxIdentities = WRITE_MAX_IDENTITIES,
}: { windowMs?: number; maxIdentities?: number } = {}) {
  const last = new Map<string, number>();
  return {
    due(user: string, now = Date.now()) {
      const since = last.get(user);
      if (since !== undefined && now - since < windowMs) return false;
      if (since === undefined) {
        for (const [key, value] of last)
          if (now - value >= windowMs) last.delete(key);
        if (last.size >= maxIdentities) return false;
      }
      last.set(user, now);
      return true;
    },
  };
}

// In-app notifications (#38, 38a). The verified token's user is the only
// learner; an id in a query or body is ignored. Bodies are strict and a
// refusal lists only paths and issue codes. Every response is parsed with
// its shared schema and is private, no-store. Logs carry a fixed category
// only: no ids, payloads or bodies.
export function registerNotifications(
  v1: FastifyInstance,
  store: NotificationStore | null,
) {
  // Preference writes and read-state writes, each 30 per 60 s per learner;
  // /:id/read and /read-all share one limit.
  const preferenceLimit = createWriteLimit({
    maxPerWindow: NOTIFICATION_WRITES_PER_WINDOW,
  });
  const readLimit = createWriteLimit({
    maxPerWindow: NOTIFICATION_WRITES_PER_WINDOW,
  });
  const throttle = createEvaluationThrottle();

  const failed = (request: FastifyRequest, reply: FastifyReply) => {
    request.log.error(
      { category: 'notifications_failed' },
      'notifications request failed',
    );
    return reject(request, reply, 'internal_error');
  };
  // An empty, malformed or non-JSON body is an invalid request that echoes
  // nothing; any other framework error is a 500.
  const errorHandler = (
    error: { code?: string },
    request: FastifyRequest,
    reply: FastifyReply,
  ) =>
    error.code?.startsWith('FST_ERR_CTP_')
      ? reject(request, reply, 'invalid_request', [
          { path: 'body', code: 'invalid_type' },
        ])
      : failed(request, reply);

  const invalidPatch = (request: FastifyRequest, reply: FastifyReply) => {
    const result = notificationPreferencesPatchSchema.safeParse(request.body);
    return reject(
      request,
      reply,
      'invalid_request',
      (result.error?.issues ?? []).map((issue) => ({
        path: issue.path.join('.'),
        code: issue.code,
      })),
    );
  };

  type Handler = (
    store: NotificationStore,
    userId: string,
    request: FastifyRequest,
    reply: FastifyReply,
  ) => Promise<unknown>;
  const handle =
    (
      action: Handler,
      limit?: ReturnType<typeof createWriteLimit>,
      invalid?: (request: FastifyRequest) => boolean,
    ) =>
    async (request: FastifyRequest, reply: FastifyReply) => {
      reply.header('Cache-Control', 'private, no-store');
      const userId = request.userId;
      if (!userId) return reject(request, reply, 'unauthenticated');
      if (limit) {
        const admitted = limit.check(userId);
        if (!('ok' in admitted)) {
          reply.header('Retry-After', String(admitted.retryAfterSeconds));
          return reject(request, reply, 'rate_limited');
        }
      }
      if (invalid?.(request)) return invalidPatch(request, reply);
      if (!store) return reject(request, reply, 'service_unavailable');
      try {
        return await action(store, userId, request, reply);
      } catch {
        return failed(request, reply);
      }
    };

  const preferencesResponse = (state: {
    reminders: boolean;
    milestones: boolean;
    weeklySummary: boolean;
  }) =>
    notificationPreferencesResponseSchema.parse({
      reminders: state.reminders,
      milestones: state.milestones,
      weeklySummary: state.weeklySummary,
      reminderHour: notificationsConfig.reminderHour,
      summaryDay: notificationsConfig.summaryDay,
    });

  v1.get(
    '/notification-preferences',
    handle(async (s, userId) =>
      preferencesResponse(await s.preferences(userId)),
    ),
  );
  v1.patch('/notification-preferences', {
    errorHandler,
    handler: handle(
      async (s, userId, request) =>
        preferencesResponse(
          await s.updatePreferences(
            userId,
            notificationPreferencesPatchSchema.parse(request.body),
          ),
        ),
      preferenceLimit,
      (request) =>
        !notificationPreferencesPatchSchema.safeParse(request.body).success,
    ),
  });
  v1.get(
    '/notifications',
    handle(async (s, userId) => {
      if (throttle.due(userId)) await s.evaluate(userId);
      const items = await s.list(userId);
      return notificationsResponseSchema.parse({
        items: items.map((item) => ({
          id: item.id,
          kind: item.kind,
          createdAt: new Date(item.createdAt).toISOString(),
          read: item.read,
          params: item.params,
        })),
      });
    }),
  );
  // Bodies are ignored. A foreign, unknown or malformed id gets one 404.
  v1.post('/notifications/:id/read', {
    errorHandler,
    handler: handle(async (s, userId, request, reply) => {
      const { id } = request.params as { id?: string };
      if (!(await s.markRead(userId, String(id ?? ''))))
        return reject(request, reply, 'not_found');
      return reply.code(204).send();
    }, readLimit),
  });
  v1.post('/notifications/read-all', {
    errorHandler,
    handler: handle(async (s, userId, _request, reply) => {
      await s.markAllRead(userId);
      return reply.code(204).send();
    }, readLimit),
  });
}
