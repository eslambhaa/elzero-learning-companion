import type { ShowcaseStore } from '@elzero/database';
import {
  communityReportSchema,
  problemDetailsSchema,
  showcaseListResponseSchema,
  showcaseMineResponseSchema,
  showcasePublishResponseSchema,
  showcasePublishSchema,
  showcaseQuerySchema,
} from '@elzero/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { createWriteLimit } from './write-limit.js';

export type WriteLimit = ReturnType<typeof createWriteLimit>;

const errors = {
  unauthenticated: [401, 'Sign in to continue.'],
  invalid_request: [400, 'The request is invalid.'],
  community_not_joined: [403, 'Join the community first.'],
  community_suspended: [403, 'A moderator has paused your community access.'],
  showcase_not_eligible: [
    404,
    'Only a project that passed review can be shared.',
  ],
  showcase_entry_not_found: [404, 'This project was not found.'],
  showcase_removed: [
    409,
    'A moderator removed this project from the showcase.',
  ],
  showcase_hidden: [409, 'A moderator hid this project.'],
  showcase_on_hold: [
    409,
    'A moderator hid this project. It can be shared again once a moderator restores it.',
  ],
  rate_limited: [429, 'Please try again later.'],
  internal_error: [500, 'Something went wrong.'],
  service_unavailable: [503, 'The showcase is not available.'],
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
  community_not_joined: 'community_not_joined',
  community_invalid: 'invalid_request',
  showcase_not_eligible: 'showcase_not_eligible',
  showcase_entry_not_found: 'showcase_entry_not_found',
  showcase_removed: 'showcase_removed',
  showcase_hidden: 'showcase_hidden',
  showcase_on_hold: 'showcase_on_hold',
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

// The showcase store of each registered instance, read by GET /v1/community
// (A16) without changing how the community module is registered.
const suspensionStores = new WeakMap<FastifyInstance, ShowcaseStore | null>();

// True only when the store says the learner is suspended. A failure (such as
// a database without 0039) counts as not suspended and is logged by
// category only, so GET /v1/community never fails because of it.
export async function isSuspended(
  v1: FastifyInstance,
  request: FastifyRequest,
  userId: string,
) {
  const store = suspensionStores.get(v1);
  if (!store) return false;
  try {
    return (await store.suspended(userId)) === true;
  } catch {
    request.log.error(
      { category: 'community_suspension_check_failed' },
      'community suspension check failed',
    );
    return false;
  }
}

// Optional project showcase (#124, owner Q3). A learner shares a project that
// a human reviewer passed; only community members see it, and only its
// alias, registry title, GitHub link and date. The learner is the verified
// caller only; no output or log line carries a user id, alias, URL or text.
export function registerShowcase(
  v1: FastifyInstance,
  store: ShowcaseStore | null,
  writeLimit: WriteLimit,
) {
  suspensionStores.set(v1, store);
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
        if (code === 'community_not_joined') {
          let suspended = false;
          try {
            suspended = (await store.suspended(userId)) === true;
          } catch {
            suspended = false;
          }
          return reject(
            request,
            reply,
            suspended ? 'community_suspended' : 'community_not_joined',
          );
        }
        if (code) return reject(request, reply, code);
        request.log.error({ category: 'showcase_failed' }, 'showcase failed');
        return reject(request, reply, 'internal_error');
      }
    };
  const param = (request: FastifyRequest) =>
    String((request.params as Record<string, unknown>).id ?? '');

  v1.get(
    '/community/showcase',
    guarded(async (userId, request, reply, store) => {
      const query = showcaseQuerySchema.safeParse(request.query);
      if (!query.success) return reject(request, reply, 'invalid_request');
      const { limit, offset } = query.data;
      const rows = await store.showcaseList(userId, limit + 1, offset);
      return showcaseListResponseSchema.parse({
        items: rows.slice(0, limit).map((row) => ({
          id: row.entryId,
          alias: row.alias,
          title: title(row.titleAr, row.titleEn),
          url: row.url,
          publishedAt: iso(row.publishedAt),
          mine: row.mine,
        })),
        hasMore: rows.length > limit,
      });
    }),
  );

  // Only the caller's own projects and entries. A suspended learner, or one
  // who left the community, still gets 200 here, so they can find the entry
  // ids to unpublish; a learner who never joined gets community_not_joined.
  v1.get(
    '/community/showcase/mine',
    guarded(async (userId, _request, _reply, store) => {
      const rows = await store.showcaseMine(userId);
      return showcaseMineResponseSchema.parse({
        items: rows.map((row) => ({
          submissionId: row.submissionId,
          title: title(row.titleAr, row.titleEn),
          reviewedAt: iso(row.reviewedAt),
          entry:
            row.entryId && row.entryState && row.publishedAt
              ? {
                  id: row.entryId,
                  state: row.entryState,
                  publishedAt: iso(row.publishedAt),
                }
              : null,
          removed: row.removed,
        })),
      });
    }),
  );

  v1.post(
    '/community/showcase',
    guarded(async (userId, request, reply, store) => {
      const body = showcasePublishSchema.safeParse(request.body);
      if (!body.success) return reject(request, reply, 'invalid_request');
      const id = await store.showcasePublish(userId, body.data.submissionId);
      return reply.code(201).send(showcasePublishResponseSchema.parse({ id }));
    }, true),
  );

  // Always 204, so it never confirms that another learner's entry exists.
  // A suspended learner, or one who left the community, can still unpublish
  // (owner Q3: at any time); a moderator's hold on the project stays.
  v1.delete(
    '/community/showcase/:id',
    guarded(async (userId, request, reply, store) => {
      const id = param(request);
      if (uuid.test(id)) await store.showcaseUnpublish(userId, id);
      return reply.code(204).send();
    }, true),
  );

  // Stored for moderators; nothing happens automatically and the owner is
  // never told who reported the entry. The body is the member report's,
  // without the alias (the entry names its owner).
  const reportBody = communityReportSchema.pick({
    reason: true,
    details: true,
  });
  v1.post(
    '/community/showcase/:id/report',
    guarded(async (userId, request, reply, store) => {
      const body = reportBody.safeParse(request.body);
      if (!body.success) return reject(request, reply, 'invalid_request');
      const id = param(request);
      if (!uuid.test(id))
        return reject(request, reply, 'showcase_entry_not_found');
      await store.reportShowcaseEntry(
        userId,
        id,
        body.data.reason,
        body.data.details ?? null,
      );
      return reply.code(204).send();
    }, true),
  );
}
