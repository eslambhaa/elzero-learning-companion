import type { ShowcaseStore } from '@elzero/database';
import {
  liftSuspensionSchema,
  moderationActionResponseSchema,
  moderationActionSchema,
  moderationHoldsResponseSchema,
  moderationQueueResponseSchema,
  problemDetailsSchema,
  restoreEntrySchema,
  showcaseQuerySchema,
} from '@elzero/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { WriteLimit } from './showcase.js';

const errors = {
  unauthenticated: [401, 'Sign in to continue.'],
  invalid_request: [400, 'The request is invalid.'],
  moderation_forbidden: [403, 'Only moderators can do this.'],
  moderation_self: [403, 'You cannot moderate a report about yourself.'],
  moderation_not_found: [404, 'This item was not found.'],
  moderation_resolved: [409, 'This report was already handled.'],
  moderation_not_applicable: [409, 'This action does not apply here.'],
  rate_limited: [429, 'Please try again later.'],
  internal_error: [500, 'Something went wrong.'],
  service_unavailable: [503, 'Moderation is not available.'],
} as const;
type Code = keyof typeof errors;

function reject(request: FastifyRequest, reply: FastifyReply, code: Code) {
  const [status, message] = errors[code];
  return reply
    .code(status)
    .send(problemDetailsSchema.parse({ code, message, requestId: request.id }));
}

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const storeCodes: Record<string, Code> = {
  moderation_forbidden: 'moderation_forbidden',
  moderation_self: 'moderation_self',
  moderation_not_found: 'moderation_not_found',
  moderation_resolved: 'moderation_resolved',
  moderation_not_applicable: 'moderation_not_applicable',
  moderation_invalid: 'invalid_request',
  community_invalid: 'invalid_request',
  unavailable: 'service_unavailable',
};
function codeOf(error: unknown): Code | null {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && Object.hasOwn(storeCodes, code)
    ? storeCodes[code]
    : null;
}
const iso = (value: Date | string) => new Date(value).toISOString();
const title = (ar: string | null, en: string | null) => ({ ar, en });

// Moderation queue (#124, owner Q4). The database decides who moderates (the
// 'moderator' role; admin alone is not enough) and refuses a report about
// the moderator. Every action is manual and needs a reason. No route returns
// the reporter or any user id, and no log line carries an alias, reason,
// details or id.
export function registerModeration(
  v1: FastifyInstance,
  store: ShowcaseStore | null,
  writeLimit: WriteLimit,
) {
  const guarded =
    (
      handler: (
        userId: string,
        request: FastifyRequest,
        reply: FastifyReply,
        store: ShowcaseStore,
      ) => Promise<unknown>,
      write = false,
    ) =>
    async (request: FastifyRequest, reply: FastifyReply) => {
      const userId = request.userId;
      if (!userId) return reject(request, reply, 'unauthenticated');
      if (!store) return reject(request, reply, 'service_unavailable');
      if (write) {
        const result = writeLimit.check(userId);
        if (!('ok' in result)) {
          reply.header('Retry-After', String(result.retryAfterSeconds));
          return reject(request, reply, 'rate_limited');
        }
      }
      try {
        return await handler(userId, request, reply, store);
      } catch (error) {
        const code = codeOf(error);
        if (code) return reject(request, reply, code);
        request.log.error(
          { category: 'moderation_failed' },
          'moderation failed',
        );
        return reject(request, reply, 'internal_error');
      }
    };
  const param = (request: FastifyRequest) =>
    String((request.params as Record<string, unknown>).id ?? '');

  v1.get(
    '/admin/moderation/queue',
    guarded(async (userId, request, reply, store) => {
      const query = showcaseQuerySchema.safeParse(request.query);
      if (!query.success) return reject(request, reply, 'invalid_request');
      const { limit, offset } = query.data;
      const rows = await store.moderationQueue(userId, limit + 1, offset);
      return moderationQueueResponseSchema.parse({
        items: rows.slice(0, limit).map((row) => ({
          reportId: row.reportId,
          createdAt: iso(row.createdAt),
          target: row.targetKind,
          reason: row.reportReason,
          details: row.reportDetails,
          reportedAlias: row.reportedAlias,
          currentAlias: row.currentAlias,
          entry: row.entryId
            ? {
                id: row.entryId,
                title: title(row.entryTitleAr, row.entryTitleEn),
                url: row.entryUrl,
                state: row.entryState ?? 'gone',
              }
            : null,
          openReports: row.openReports,
          memberSuspended: row.memberSuspended,
        })),
        hasMore: rows.length > limit,
      });
    }),
  );

  v1.post(
    '/admin/moderation/reports/:id',
    guarded(async (userId, request, reply, store) => {
      const id = param(request);
      const body = moderationActionSchema.safeParse(request.body);
      if (!uuid.test(id) || !body.success)
        return reject(request, reply, 'invalid_request');
      const state = await store.moderate(
        userId,
        id,
        body.data.action,
        body.data.reason,
      );
      return moderationActionResponseSchema.parse({ state });
    }, true),
  );

  v1.get(
    '/admin/moderation/holds',
    guarded(async (userId, _request, _reply, store) => {
      const rows = await store.moderationHolds(userId);
      return moderationHoldsResponseSchema.parse({
        entries: rows
          .filter((row) => row.kind === 'entry' && row.entryId)
          .map((row) => ({
            id: row.entryId,
            alias: row.alias,
            title: title(row.titleAr, row.titleEn),
            since: iso(row.since),
          })),
        members: rows
          .filter((row) => row.kind === 'member')
          .map((row) => ({ alias: row.alias, since: iso(row.since) })),
      });
    }),
  );

  v1.post(
    '/admin/moderation/entries/:id/restore',
    guarded(async (userId, request, reply, store) => {
      const id = param(request);
      const body = restoreEntrySchema.safeParse(request.body);
      if (!uuid.test(id) || !body.success)
        return reject(request, reply, 'invalid_request');
      await store.restoreEntry(userId, id, body.data.reason);
      return reply.code(204).send();
    }, true),
  );

  v1.post(
    '/admin/moderation/suspensions/lift',
    guarded(async (userId, request, reply, store) => {
      const body = liftSuspensionSchema.safeParse(request.body);
      if (!body.success) return reject(request, reply, 'invalid_request');
      await store.liftSuspension(userId, body.data.alias, body.data.reason);
      return reply.code(204).send();
    }, true),
  );
}
