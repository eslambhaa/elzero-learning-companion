import type { AdminRoleStore, AnalyticsStore } from '@elzero/database';
import {
  analyticsConfig,
  analyticsEventSchema,
  analyticsQuerySchema,
  analyticsResponseSchema,
  problemDetailsSchema,
} from '@elzero/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ANALYTICS_READS_PER_WINDOW, createWriteLimit } from './write-limit.js';

export { ANALYTICS_READS_PER_WINDOW };

const errors = {
  unauthenticated: [401, 'Sign in to continue.'],
  invalid_request: [400, 'The request is invalid.'],
  forbidden: [403, 'You do not have access to this page.'],
  rate_limited: [429, 'Please try again later.'],
  internal_error: [500, 'Something went wrong.'],
  service_unavailable: [503, 'Analytics is not configured.'],
  analytics_unavailable: [503, 'Analytics is unavailable right now.'],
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

// A store failure with a known code maps to its API code; anything else is
// a 500.
const storeCodes: Record<string, Code> = {
  forbidden: 'forbidden',
  unavailable: 'analytics_unavailable',
};
function codeOf(error: unknown): Code | null {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code !== 'string') return null;
  return Object.hasOwn(storeCodes, code) ? storeCodes[code] : null;
}

const category = 'admin_analytics_failed';

// Product analytics (#39, 39a): GET /v1/admin/analytics, for admins only.
// Order: sign-in, stores, the admin check (so a non-admin gets one 403 body
// and nothing about the query is parsed), the query, the per-admin read
// limit, then the store, whose database functions decide the admin, the
// argument ranges, the minimum cell size and the staff exclusion again. The
// time is always the server's own clock. Logs carry the fixed category only,
// never a user id, a query value or the response.
export function registerAnalytics(
  v1: FastifyInstance,
  roles: AdminRoleStore | null,
  analytics: AnalyticsStore | null,
) {
  v1.register(
    async (admin) => {
      admin.addHook('onRequest', async (_request, reply) => {
        reply.header('Cache-Control', 'private, no-store');
      });
      const readLimit = createWriteLimit({
        maxPerWindow: ANALYTICS_READS_PER_WINDOW,
      });

      admin.get('/analytics', async (request, reply) => {
        try {
          const userId = request.userId;
          if (!userId) return reject(request, reply, 'unauthenticated');
          if (!roles || !analytics)
            return reject(request, reply, 'service_unavailable');
          if (!(await roles.myRoles(userId)).admin)
            return reject(request, reply, 'forbidden');
          const query = analyticsQuerySchema.safeParse(request.query);
          if (!query.success)
            return reject(
              request,
              reply,
              'invalid_request',
              query.error.issues.map((issue) => ({
                path: ['query', ...issue.path].join('.'),
                code: issue.code,
              })),
            );
          const result = readLimit.check(userId);
          if (!('ok' in result)) {
            reply.header('Retry-After', String(result.retryAfterSeconds));
            return reject(request, reply, 'rate_limited');
          }
          const asOf = new Date();
          const report = await analytics.read(userId, {
            asOf,
            weeks: query.data.weeks,
          });
          return analyticsResponseSchema.parse({
            eventSchemaVersion: analyticsEventSchema.version,
            generatedAt: asOf.toISOString(),
            minCell: analyticsConfig.minCell,
            inactiveDays: analyticsConfig.inactiveDays,
            activation: report.activation,
            retention: report.retention,
            version: report.version,
            stages: report.stages,
            excludedOtherVersion: report.excludedOtherVersion,
          });
        } catch (error) {
          const code = codeOf(error);
          if (code) return reject(request, reply, code);
          request.log.error({ category }, 'admin analytics failed');
          return reject(request, reply, 'internal_error');
        }
      });
    },
    { prefix: '/admin' },
  );
}
