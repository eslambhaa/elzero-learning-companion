import type { ContentAdminStore } from '@elzero/database';
import {
  compareContentSnapshots,
  contentAdminActionSchema,
  contentAdminCatalogSchema,
  contentAdminDetailSchema,
  contentAdminEventSchema,
  contentAdminLegacyEntitiesSchema,
  contentAdminRemovalSchema,
  contentAdminTargetSchema,
  contentImportErrorDetails,
  contentImportMaxBytes,
  contentImportSchema,
  incompleteContentCourses,
  problemDetailsSchema,
} from '@elzero/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

const errors = {
  invalid_request: [400, 'Provide a valid content snapshot or comparison.'],
  payload_too_large: [413, 'The snapshot exceeds the upload limit.'],
  forbidden: [403, 'A content grant is required for this action.'],
  not_found: [404, 'The content draft was not found.'],
  conflict: [
    409,
    'Reload the comparison and check the current workflow state.',
  ],
  service_unavailable: [503, 'Content administration is unavailable.'],
  internal_error: [500, 'Something went wrong.'],
} as const;
type ErrorCode = keyof typeof errors;

function reject(
  request: FastifyRequest,
  reply: FastifyReply,
  code: ErrorCode,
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

const outcomes = {
  denied: 'forbidden',
  missing: 'not_found',
  conflict: 'conflict',
} as const;
type Operation = (
  actor: string,
  request: FastifyRequest,
  store: ContentAdminStore,
) => Promise<unknown>;

function run(
  store: ContentAdminStore | null,
  operation: Operation,
  parse: (data: unknown) => unknown,
  status = 200,
) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    if (!store) return reject(request, reply, 'service_unavailable');
    try {
      if (!request.userId) throw new Error('Missing verified actor');
      const response = await operation(request.userId, request, store);
      if (
        !response ||
        typeof response !== 'object' ||
        !('outcome' in response)
      ) {
        throw new Error('Invalid content administration response');
      }
      switch (response.outcome) {
        case 'ok':
          if ('data' in response)
            return reply.code(status).send(parse(response.data));
          break;
        case 'invalid':
          return reject(
            request,
            reply,
            'invalid_request',
            'details' in response ? response.details : undefined,
          );
        case 'denied':
        case 'missing':
        case 'conflict':
          return reject(request, reply, outcomes[response.outcome]);
      }
      throw new Error('Invalid content administration outcome');
    } catch {
      // Driver exceptions can include the SQL parameters, including the import.
      request.log.error('content administration request failed');
      return reject(request, reply, 'internal_error');
    }
  };
}

function detail(data: unknown) {
  if (typeof data !== 'object' || data === null)
    throw new Error('Invalid draft');
  const { snapshot, baselineSnapshot, legacyEntities, ...summary } = data as {
    snapshot: unknown;
    baselineSnapshot: unknown;
    legacyEntities: unknown;
  };
  const draft = contentImportSchema.parse(snapshot);
  const prior =
    baselineSnapshot === null
      ? null
      : contentImportSchema.parse(baselineSnapshot);
  const baseline =
    legacyEntities === null
      ? prior
      : contentAdminLegacyEntitiesSchema.parse(legacyEntities);
  return contentAdminDetailSchema.parse({
    ...summary,
    source: {
      roadmap: draft.inventory.roadmap,
      snapshot: draft.inventory.snapshot,
      rights: draft.rights,
    },
    incompleteCourses: incompleteContentCourses(draft),
    baselineIncompleteCourses: prior ? incompleteContentCourses(prior) : [],
    changes: compareContentSnapshots(draft, baseline),
  });
}

export function registerContentAdmin(
  api: FastifyInstance,
  store: ContentAdminStore | null,
) {
  api.register(
    async (admin) => {
      admin.addHook('onRequest', async (_request, reply) => {
        reply.header('Cache-Control', 'private, no-store');
      });
      admin.setErrorHandler((error, request, reply) => {
        const code =
          typeof error === 'object' && error !== null && 'code' in error
            ? error.code
            : undefined;
        if (code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
          return reject(request, reply, 'payload_too_large');
        }
        if (typeof code === 'string' && code.startsWith('FST_ERR_CTP_')) {
          return reject(request, reply, 'invalid_request');
        }
        request.log.error('content administration request failed');
        return reject(request, reply, 'internal_error');
      });
      admin.get(
        '/content-versions',
        run(
          store,
          (actor, _request, db) => db.catalog(actor),
          contentAdminCatalogSchema.parse,
        ),
      );
      admin.get(
        '/content-versions/:id',
        run(
          store,
          (actor, request, db) => {
            const target = contentAdminTargetSchema.safeParse(request.params);
            return target.success
              ? db.detail(actor, target.data.id)
              : Promise.resolve({ outcome: 'invalid' });
          },
          detail,
        ),
      );
      admin.post('/content-versions', {
        bodyLimit: contentImportMaxBytes,
        onRequest: async (request, reply) => {
          if (!store) return reject(request, reply, 'service_unavailable');
          try {
            if (!request.userId) throw new Error('Missing verified actor');
            const allowed = await store.canImport(request.userId);
            if (allowed === false) return reject(request, reply, 'forbidden');
            if (allowed !== true)
              throw new Error('Invalid content grant response');
          } catch {
            request.log.error('content import grant lookup failed');
            return reject(request, reply, 'internal_error');
          }
        },
        handler: run(
          store,
          (actor, request, db) => {
            const payload = contentImportSchema.safeParse(request.body);
            return payload.success
              ? db.importSnapshot(actor, payload.data)
              : Promise.resolve({
                  outcome: 'invalid',
                  details: contentImportErrorDetails(payload.error),
                });
          },
          contentAdminTargetSchema.parse,
          201,
        ),
      });
      for (const action of ['review', 'publish'] as const) {
        admin.post(`/content-versions/:id/${action}`, {
          bodyLimit: 1024,
          handler: run(
            store,
            (actor, request, db) => {
              const target = contentAdminTargetSchema.safeParse(request.params);
              const comparison = contentAdminActionSchema.safeParse(
                request.body,
              );
              return target.success && comparison.success
                ? db.transition(
                    actor,
                    target.data.id,
                    comparison.data.baselineId,
                    comparison.data.baselineRevision,
                    action,
                  )
                : Promise.resolve({ outcome: 'invalid' });
            },
            contentAdminEventSchema.parse,
          ),
        });
      }
      // Withdraw a publication (publisher) or discard a draft (editor). The
      // body is a strict empty object; the database rechecks the state.
      for (const action of ['withdraw', 'discard'] as const) {
        admin.post(`/content-versions/:id/${action}`, {
          bodyLimit: 1024,
          handler: run(
            store,
            (actor, request, db) => {
              const target = contentAdminTargetSchema.safeParse(request.params);
              const body = contentAdminRemovalSchema.safeParse(request.body);
              return target.success && body.success
                ? db[action](actor, target.data.id)
                : Promise.resolve({ outcome: 'invalid' });
            },
            contentAdminEventSchema.parse,
          ),
        });
      }
    },
    { prefix: '/admin' },
  );
}
