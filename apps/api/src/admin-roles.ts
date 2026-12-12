import type { AdminRoleStore } from '@elzero/database';
import {
  adminMeResponseSchema,
  auditFeedDefaultLimit,
  auditFeedQuerySchema,
  auditFeedResponseSchema,
  problemDetailsSchema,
  roleChangeBodySchema,
  roleChangeResponseSchema,
  roleHoldersResponseSchema,
} from '@elzero/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  ADMIN_ROLE_WRITES_PER_WINDOW,
  createWriteLimit,
} from './write-limit.js';

export { ADMIN_ROLE_WRITES_PER_WINDOW };

const errors = {
  unauthenticated: [401, 'Sign in to continue.'],
  invalid_request: [400, 'The request is invalid.'],
  forbidden: [403, 'You do not have access to this page.'],
  user_not_found: [404, 'No user has this id.'],
  self_change: [409, 'You cannot change your own roles.'],
  role_not_grantable: [422, 'Only the owner manages this role.'],
  rate_limited: [429, 'Please try again later.'],
  internal_error: [500, 'Something went wrong.'],
  service_unavailable: [503, 'Admin roles are not configured.'],
} as const;
type Code = keyof typeof errors;

function reject(
  request: FastifyRequest,
  reply: FastifyReply,
  code: Code,
  details?: { path: string; code: string }[],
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

// A store failure with a known code (AdminRoleError) maps to its API code;
// anything else is a 500.
const storeCodes: Record<string, Code> = {
  invalid: 'invalid_request',
  forbidden: 'forbidden',
  target_not_found: 'user_not_found',
  self_change: 'self_change',
  not_grantable: 'role_not_grantable',
};
function codeOf(error: unknown): Code | null {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && Object.hasOwn(storeCodes, code)
    ? storeCodes[code]
    : null;
}

// Lists only field paths and issue codes, so input values are never echoed.
const issuesOf = (error: {
  issues: { path: (string | number)[]; code: string }[];
}) =>
  error.issues.map((issue) => ({
    path: ['body', ...issue.path].join('.'),
    code: issue.code,
  }));

type Gate = { admin: boolean; write: boolean };

// Admin roles and audit trail (#37, 37a), under /v1/admin. The caller is the
// verified token subject; no route takes a user id for the caller. Order for
// admin routes that take input: write limit, then the admin check (so a
// non-admin learns nothing about the body or query), then validation, then
// the store, whose database functions decide every rule again. Logs carry fixed categories
// only, never a reason, a target id or a body.
export function registerAdminRoles(
  v1: FastifyInstance,
  store: AdminRoleStore | null,
) {
  v1.register(
    async (admin) => {
      admin.addHook('onRequest', async (_request, reply) => {
        reply.header('Cache-Control', 'private, no-store');
      });
      const writeLimit = createWriteLimit({
        maxPerWindow: ADMIN_ROLE_WRITES_PER_WINDOW,
      });

      // Sends the refusal and returns null, or returns the caller and store.
      const admit = async (
        request: FastifyRequest,
        reply: FastifyReply,
        gate: Gate,
      ): Promise<{ userId: string; store: AdminRoleStore } | null> => {
        const userId = request.userId;
        if (!userId) {
          reject(request, reply, 'unauthenticated');
          return null;
        }
        if (!store) {
          reject(request, reply, 'service_unavailable');
          return null;
        }
        if (gate.write) {
          const result = writeLimit.check(userId);
          if (!('ok' in result)) {
            reply.header('Retry-After', String(result.retryAfterSeconds));
            reject(request, reply, 'rate_limited');
            return null;
          }
        }
        if (gate.admin && !(await store.myRoles(userId)).admin) {
          reject(request, reply, 'forbidden');
          return null;
        }
        return { userId, store };
      };

      const fail = (
        request: FastifyRequest,
        reply: FastifyReply,
        error: unknown,
        category: 'admin_roles_failed' | 'admin_audit_failed',
      ) => {
        const code = codeOf(error);
        if (code) return reject(request, reply, code);
        request.log.error({ category }, 'admin request failed');
        return reject(request, reply, 'internal_error');
      };

      const route =
        (
          gate: Gate,
          category: 'admin_roles_failed' | 'admin_audit_failed',
          handler: (
            caller: { userId: string; store: AdminRoleStore },
            request: FastifyRequest,
            reply: FastifyReply,
          ) => Promise<unknown>,
        ) =>
        async (request: FastifyRequest, reply: FastifyReply) => {
          try {
            const caller = await admit(request, reply, gate);
            if (!caller) return reply;
            return await handler(caller, request, reply);
          } catch (error) {
            return fail(request, reply, error, category);
          }
        };

      // A body that cannot be parsed (malformed JSON, wrong content type)
      // gets the same gate as any other body before its 400.
      admin.setErrorHandler(async (error, request, reply) => {
        const code =
          typeof error === 'object' && error !== null && 'code' in error
            ? error.code
            : undefined;
        if (typeof code === 'string' && code.startsWith('FST_ERR_CTP_')) {
          try {
            const caller = await admit(request, reply, {
              admin: true,
              write: request.method === 'POST',
            });
            if (!caller) return reply;
            return reject(request, reply, 'invalid_request');
          } catch (failure) {
            return fail(request, reply, failure, 'admin_roles_failed');
          }
        }
        request.log.error(
          { category: 'admin_roles_failed' },
          'admin request failed',
        );
        return reject(request, reply, 'internal_error');
      });

      // Any signed-in user may read their own roles.
      admin.get(
        '/me',
        route(
          { admin: false, write: false },
          'admin_roles_failed',
          async ({ userId, store }) =>
            adminMeResponseSchema.parse({
              roles: await store.myRoles(userId),
            }),
        ),
      );

      // No pre-check: the route takes no input, and role_holders refuses a
      // non-admin with admin_forbidden, which maps to the same 403 body. One
      // database round trip instead of two.
      admin.get(
        '/roles',
        route(
          { admin: false, write: false },
          'admin_roles_failed',
          async ({ userId, store }) =>
            roleHoldersResponseSchema.parse({
              holders: (await store.holders(userId)).map((holder) => ({
                userId: holder.userId,
                role: holder.role,
                grantedAt: holder.grantedAt
                  ? new Date(holder.grantedAt).toISOString()
                  : null,
              })),
            }),
        ),
      );

      // No Idempotency-Key: a repeat answers 'unchanged' and writes nothing.
      admin.post(
        '/role-changes',
        route(
          { admin: true, write: true },
          'admin_roles_failed',
          async ({ userId, store }, request, reply) => {
            const body = roleChangeBodySchema.safeParse(request.body);
            if (!body.success)
              return reject(
                request,
                reply,
                'invalid_request',
                issuesOf(body.error),
              );
            const result = await store.setRole(userId, {
              target: body.data.userId,
              role: body.data.role,
              enabled: body.data.enabled,
              reason: body.data.reason,
            });
            return roleChangeResponseSchema.parse({
              outcome: result.outcome,
              occurredAt: result.occurredAt
                ? new Date(result.occurredAt).toISOString()
                : null,
            });
          },
        ),
      );

      admin.get(
        '/audit',
        route(
          { admin: true, write: false },
          'admin_audit_failed',
          async ({ userId, store }, request, reply) => {
            const query = auditFeedQuerySchema.safeParse(request.query);
            if (!query.success)
              return reject(request, reply, 'invalid_request');
            return auditFeedResponseSchema.parse(
              await store.auditFeed(
                userId,
                query.data.cursor ?? null,
                query.data.limit ?? auditFeedDefaultLimit,
              ),
            );
          },
        ),
      );
    },
    { prefix: '/admin' },
  );
}
