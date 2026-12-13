import type { AdminActionStore, AdminRoleStore } from '@elzero/database';
import {
  adminCertificateQuerySchema,
  adminCertificateResponseSchema,
  adminXpQuerySchema,
  adminXpResponseSchema,
  certificateRevocationBodySchema,
  certificateRevocationResponseSchema,
  challengeSeeds,
  levelForXp,
  problemDetailsSchema,
  rewardsConfig,
  rewardsConfigViewSchema,
  rubricVersionsResponseSchema,
  xpReversalBodySchema,
  xpReversalResponseSchema,
} from '@elzero/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  ADMIN_ACTION_WRITES_PER_WINDOW,
  createWriteLimit,
} from './write-limit.js';

export { ADMIN_ACTION_WRITES_PER_WINDOW };

const errors = {
  unauthenticated: [401, 'Sign in to continue.'],
  invalid_request: [400, 'The request is invalid.'],
  forbidden: [403, 'You do not have access to this page.'],
  user_not_found: [404, 'No user has this id.'],
  ledger_entry_not_found: [404, 'No XP entry has this id for this learner.'],
  certificate_not_found: [404, 'No certificate was found.'],
  self_change: [409, 'You cannot change your own record.'],
  not_reversible: [422, 'This XP entry cannot be reversed here.'],
  rate_limited: [429, 'Please try again later.'],
  internal_error: [500, 'Something went wrong.'],
  service_unavailable: [503, 'Admin actions are not configured.'],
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
// 'not_found' depends on what the route looks for. Anything else is a 500.
type NotFound = 'ledger_entry_not_found' | 'certificate_not_found';
const storeCodes: Record<string, Code> = {
  invalid: 'invalid_request',
  forbidden: 'forbidden',
  target_not_found: 'user_not_found',
  self_change: 'self_change',
  not_reversible: 'not_reversible',
};
function codeOf(error: unknown, notFound: NotFound | null): Code | null {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code !== 'string') return null;
  if (code === 'not_found') return notFound;
  return Object.hasOwn(storeCodes, code) ? storeCodes[code] : null;
}

// Lists only field paths and issue codes, so input values are never echoed.
const issuesOf = (
  where: 'body' | 'query',
  error: { issues: { path: (string | number)[]; code: string }[] },
) =>
  error.issues.map((issue) => ({
    path: [where, ...issue.path].join('.'),
    code: issue.code,
  }));

const iso = (value: Date | string) => new Date(value).toISOString();
const maybeIso = (value: Date | string | null | undefined) =>
  value === null || value === undefined ? null : iso(value);

type Caller = { userId: string; store: AdminActionStore };
type Gate = { write: boolean; notFound: NotFound | null };
const category = 'admin_actions_failed';

// Admin actions (#37, 37c), under /v1/admin next to the 37a routes. Every
// route is for admins only. Order: sign-in, stores, the shared write limit
// for the two POSTs, the admin check (so a non-admin learns nothing about
// the query or body and gets one 403 body), validation, then the store,
// whose database functions decide the admin and every rule again. Logs
// carry the fixed category only, never a reason, an id, a code or a name.
export function registerAdminActions(
  v1: FastifyInstance,
  roles: AdminRoleStore | null,
  actions: AdminActionStore | null,
) {
  v1.register(
    async (admin) => {
      admin.addHook('onRequest', async (_request, reply) => {
        reply.header('Cache-Control', 'private, no-store');
      });
      // One limit for both POSTs, apart from the role-change limit.
      const writeLimit = createWriteLimit({
        maxPerWindow: ADMIN_ACTION_WRITES_PER_WINDOW,
      });

      // Sends the refusal and returns null, or returns the caller and store.
      const admit = async (
        request: FastifyRequest,
        reply: FastifyReply,
        write: boolean,
      ): Promise<Caller | null> => {
        const userId = request.userId;
        if (!userId) {
          reject(request, reply, 'unauthenticated');
          return null;
        }
        if (!roles || !actions) {
          reject(request, reply, 'service_unavailable');
          return null;
        }
        if (write) {
          const result = writeLimit.check(userId);
          if (!('ok' in result)) {
            reply.header('Retry-After', String(result.retryAfterSeconds));
            reject(request, reply, 'rate_limited');
            return null;
          }
        }
        if (!(await roles.myRoles(userId)).admin) {
          reject(request, reply, 'forbidden');
          return null;
        }
        return { userId, store: actions };
      };

      const fail = (
        request: FastifyRequest,
        reply: FastifyReply,
        error: unknown,
        notFound: NotFound | null,
      ) => {
        const code = codeOf(error, notFound);
        if (code) return reject(request, reply, code);
        request.log.error({ category }, 'admin request failed');
        return reject(request, reply, 'internal_error');
      };

      const route =
        (
          gate: Gate,
          handler: (
            caller: Caller,
            request: FastifyRequest,
            reply: FastifyReply,
          ) => Promise<unknown>,
        ) =>
        async (request: FastifyRequest, reply: FastifyReply) => {
          try {
            const caller = await admit(request, reply, gate.write);
            if (!caller) return reply;
            return await handler(caller, request, reply);
          } catch (error) {
            return fail(request, reply, error, gate.notFound);
          }
        };

      // A body that cannot be parsed gets the same gate before its 400.
      admin.setErrorHandler(async (error, request, reply) => {
        const code =
          typeof error === 'object' && error !== null && 'code' in error
            ? error.code
            : undefined;
        if (typeof code === 'string' && code.startsWith('FST_ERR_CTP_')) {
          try {
            const caller = await admit(
              request,
              reply,
              request.method === 'POST',
            );
            if (!caller) return reply;
            return reject(request, reply, 'invalid_request');
          } catch (failure) {
            return fail(request, reply, failure, null);
          }
        }
        request.log.error({ category }, 'admin request failed');
        return reject(request, reply, 'internal_error');
      });

      // The rewards and challenge rules of the running API, read-only.
      admin.get(
        '/rewards-config',
        route({ write: false, notFound: null }, async () =>
          rewardsConfigViewSchema.parse({
            version: rewardsConfig.version,
            xp: {
              assignment_pass: rewardsConfig.xp.assignment_pass,
              project_accepted: rewardsConfig.xp.project_accepted,
              placement_pass: rewardsConfig.xp.placement_pass,
            },
            levels: [...rewardsConfig.levels],
            challenges: challengeSeeds.map((seed) => ({
              key: seed.key,
              kind: seed.kind,
              version: seed.version,
              xp: seed.xp,
              target: seed.target,
              effectiveFrom: seed.effectiveFrom,
            })),
          }),
        ),
      );

      admin.get(
        '/xp',
        route(
          { write: false, notFound: null },
          async ({ userId, store }, request, reply) => {
            const query = adminXpQuerySchema.safeParse(request.query);
            if (!query.success)
              return reject(
                request,
                reply,
                'invalid_request',
                issuesOf('query', query.error),
              );
            const view = await store.xpLedger(userId, query.data.userId);
            const { level, nextLevelAt } = levelForXp(view.balance);
            return adminXpResponseSchema.parse({
              userId: query.data.userId,
              balance: view.balance,
              level,
              nextLevelAt,
              rows: view.rows.map((row) => ({
                id: row.id,
                entryKind: row.entryKind,
                eventKind: row.eventKind,
                sourceId: row.sourceId,
                awardVersion: row.awardVersion,
                xp: row.xp,
                createdAt: iso(row.createdAt),
                reversesId: row.reversesId,
                reversedAt: maybeIso(row.reversedAt),
                reversible: row.reversible,
              })),
              more: view.more,
            });
          },
        ),
      );

      // No Idempotency-Key: a repeat answers 'unchanged' and writes nothing.
      admin.post(
        '/xp-reversals',
        route(
          { write: true, notFound: 'ledger_entry_not_found' },
          async ({ userId, store }, request, reply) => {
            const body = xpReversalBodySchema.safeParse(request.body);
            if (!body.success)
              return reject(
                request,
                reply,
                'invalid_request',
                issuesOf('body', body.error),
              );
            const result = await store.reverseXp(userId, {
              userId: body.data.userId,
              ledgerId: body.data.ledgerId,
              reason: body.data.reason,
            });
            return xpReversalResponseSchema.parse({
              outcome: result.outcome,
              occurredAt: maybeIso(result.occurredAt),
              xpDelta: result.xpDelta,
              challengesTakenBack: result.challenges.filter(
                (c) => c.outcome === 'reversed',
              ).length,
            });
          },
        ),
      );

      admin.get(
        '/certificates',
        route(
          { write: false, notFound: 'certificate_not_found' },
          async ({ userId, store }, request, reply) => {
            const query = adminCertificateQuerySchema.safeParse(request.query);
            if (!query.success)
              return reject(
                request,
                reply,
                'invalid_request',
                issuesOf('query', query.error),
              );
            const found = await store.certificate(
              userId,
              'userId' in query.data
                ? { userId: query.data.userId }
                : { code: query.data.code },
            );
            if (!found) return reject(request, reply, 'certificate_not_found');
            return adminCertificateResponseSchema.parse({
              certificate: {
                userId: found.userId,
                verificationCode: found.verificationCode,
                printedName: found.printedName,
                status: found.status,
                issuedAt: iso(found.issuedAt),
                revokedAt: maybeIso(found.revokedAt),
                contentVersionId: found.contentVersionId,
              },
            });
          },
        ),
      );

      // No Idempotency-Key: a repeat answers 'unchanged' with the first time.
      admin.post(
        '/certificate-revocations',
        route(
          { write: true, notFound: 'certificate_not_found' },
          async ({ userId, store }, request, reply) => {
            const body = certificateRevocationBodySchema.safeParse(
              request.body,
            );
            if (!body.success)
              return reject(
                request,
                reply,
                'invalid_request',
                issuesOf('body', body.error),
              );
            const result = await store.revokeCertificate(userId, {
              userId: body.data.userId,
              reason: body.data.reason,
            });
            return certificateRevocationResponseSchema.parse({
              outcome: result.outcome,
              occurredAt: maybeIso(result.occurredAt),
              revokedAt: iso(result.revokedAt),
            });
          },
        ),
      );

      admin.get(
        '/rubrics',
        route({ write: false, notFound: null }, async ({ userId, store }) =>
          rubricVersionsResponseSchema.parse({
            versions: (await store.rubrics(userId)).map((version) => ({
              version: version.version,
              status: version.status,
              createdAt: iso(version.createdAt),
              total: version.total,
              criteria: version.criteria.map((c) => ({
                key: c.key,
                maxPoints: c.maxPoints,
                position: c.position,
              })),
              approval: version.approval && {
                occurredAt: iso(version.approval.occurredAt),
                by: version.approval.by,
                reason: version.approval.reason,
              },
            })),
          }),
        ),
      );
    },
    { prefix: '/admin' },
  );
}
