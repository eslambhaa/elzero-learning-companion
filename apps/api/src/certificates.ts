import { randomBytes } from 'node:crypto';
import type {
  CertificateRecord,
  CertificateStore,
  ProgressStore,
} from '@elzero/database';
import {
  certificateIssueResponseSchema,
  certificateIssueSchema,
  certificateMeResponseSchema,
  certificateVerifyResponseSchema,
  normalizeVerificationCode,
  problemDetailsSchema,
  verificationCodeAlphabet,
} from '@elzero/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createWriteLimit } from './write-limit.js';

// Unofficial Full Track certificate (#36, 36a). Issue requests per learner
// per window, and anonymous verifications per window for the whole API
// process (one shared bucket: behind the web caller and the host's proxy the
// peer address is not the visitor's, so a per-address key would be wrong;
// the per-visitor limit lives in the web).
export const CERTIFICATE_WRITES_PER_WINDOW = 10;
export const CERTIFICATE_VERIFICATIONS_PER_WINDOW = 120;
const VERIFY_BUCKET = 'verify';

// 20 bytes from the CSPRNG as lower-case Crockford base32: 32 characters,
// 160 bits. Independent of the learner, the certificate id and the time.
export function generateVerificationCode(): string {
  const bytes = randomBytes(20);
  let bits = 0;
  let buffer = 0;
  let out = '';
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += verificationCodeAlphabet[(buffer >> bits) & 31];
    }
    buffer &= (1 << bits) - 1;
  }
  return out;
}

// Any path that names the verify route, in any spelling the router would
// not match (any case, repeated slashes, percent-encoding, any separator
// after "verify"), is logged with what follows "verify" cut to 4
// characters. Only the first 512 characters of a path are looked at or
// logged, and the pattern has no nested repetition, so a hostile path costs
// linear time.
const MAX_LOGGED_PATH = 512;
const verifyPrefix = /\/certificates\/+verify/i;
const leadingSeparators = /^[^\p{L}\p{N}]+/u;
function decodedPath(url: string): string {
  try {
    return decodeURIComponent(url);
  } catch {
    return url;
  }
}
export function isCertificateVerifyPath(url: string): boolean {
  const path = decodedPath(url.split('?')[0] ?? '');
  return verifyPrefix.test(path.slice(0, MAX_LOGGED_PATH));
}
export function maskCertificatePath(url: string): string {
  const head = decodedPath(url).slice(0, MAX_LOGGED_PATH);
  const match = verifyPrefix.exec(head);
  if (!match)
    return url.length > MAX_LOGGED_PATH
      ? `${url.slice(0, MAX_LOGGED_PATH)}…`
      : url;
  const end = match.index + match[0].length;
  const code = head.slice(end).replace(leadingSeparators, '');
  if (code === '') return head.slice(0, end);
  return `${head.slice(0, end)}/${code.slice(0, 4)}${code.length > 4 ? '…' : ''}`;
}

const errors = {
  unauthorized: [401, 'Authentication is required.'],
  invalid_request: [400, 'The request is invalid.'],
  not_eligible: [403, 'The certificate requires 100% of the Full Track.'],
  certificate_not_found: [404, 'No certificate matches this code.'],
  rate_limited: [429, 'Please try again later.'],
  internal_error: [500, 'Something went wrong.'],
  service_unavailable: [503, 'Certificates are not configured.'],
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

const failureCode = (error: unknown) =>
  error && typeof error === 'object' && 'code' in error
    ? (error as { code: unknown }).code
    : undefined;

function view(row: CertificateRecord) {
  return {
    verificationCode: row.verificationCode,
    printedName: row.printedName,
    status: row.status,
    issuedAt: row.issuedAt.toISOString(),
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
  };
}

// Full Track complete: integer counts, never a floating percent. The lean
// completion read has the same formula as GET /v1/progress without its
// per-stage access queries.
async function fullTrackDone(progress: ProgressStore, userId: string) {
  const { completion } = await progress.completion(userId);
  const full = completion.full;
  return {
    done: full.required > 0 && full.completed === full.required,
    percent: full.percent,
  };
}

// Learner routes, inside the authenticated /v1 plugin. The learner is the
// verified token's user; the printed name comes only from the request body
// (never from the token's names or email), and nothing returned or logged
// carries a user id or certificate id.
export function registerCertificates(
  v1: FastifyInstance,
  store: CertificateStore | null,
  progress: ProgressStore | null,
  generate: () => string = generateVerificationCode,
) {
  const writeLimit = createWriteLimit({
    maxPerWindow: CERTIFICATE_WRITES_PER_WINDOW,
  });

  v1.get('/certificates/me', async (request, reply) => {
    const userId = request.userId;
    if (!userId) return reject(request, reply, 'unauthorized');
    if (!store || !progress)
      return reject(request, reply, 'service_unavailable');
    try {
      const row = await store.get(userId);
      if (row)
        return certificateMeResponseSchema.parse({
          state: 'issued',
          certificate: view(row),
        });
      const { done, percent } = await fullTrackDone(progress, userId);
      // No profile name exists yet; the token identity is never used.
      return certificateMeResponseSchema.parse(
        done
          ? { state: 'eligible', suggestedName: null }
          : { state: 'locked', fullTrackPercent: percent },
      );
    } catch {
      request.log.error(
        { category: 'certificate_read_failed' },
        'certificate read failed',
      );
      return reject(request, reply, 'internal_error');
    }
  });

  v1.post('/certificates', {
    // An empty, malformed or non-JSON body is an invalid request.
    errorHandler: (error, request, reply) => {
      if (error.code?.startsWith('FST_ERR_CTP_'))
        return reject(request, reply, 'invalid_request', [
          { path: 'body', code: 'invalid_type' },
        ]);
      request.log.error(
        { category: 'certificate_issue_failed' },
        'certificate issue failed',
      );
      return reject(request, reply, 'internal_error');
    },
    handler: async (request, reply) => {
      const userId = request.userId;
      if (!userId) return reject(request, reply, 'unauthorized');
      if (!store || !progress)
        return reject(request, reply, 'service_unavailable');
      const limit = writeLimit.check(userId);
      if (!('ok' in limit)) {
        reply.header('Retry-After', String(limit.retryAfterSeconds));
        return reject(request, reply, 'rate_limited');
      }
      const body = certificateIssueSchema.safeParse(request.body);
      if (!body.success)
        return reject(
          request,
          reply,
          'invalid_request',
          body.error.issues.map((issue) => ({
            path: ['body', ...issue.path].join('.'),
            code: issue.code,
          })),
        );
      try {
        const existing = await store.get(userId);
        if (existing)
          return reply.code(200).send(
            certificateIssueResponseSchema.parse({
              certificate: view(existing),
            }),
          );
        if (!(await fullTrackDone(progress, userId)).done)
          return reject(request, reply, 'not_eligible');
        const name = body.data.printedName;
        let result;
        try {
          result = await store.issue(userId, generate(), name);
        } catch (error) {
          if (failureCode(error) !== 'code_conflict') throw error;
          request.log.warn(
            { category: 'certificate_code_conflict' },
            'certificate code conflict',
          );
          result = await store.issue(userId, generate(), name);
        }
        return reply
          .code(result.created ? 201 : 200)
          .send(
            certificateIssueResponseSchema.parse({ certificate: view(result) }),
          );
      } catch (error) {
        if (failureCode(error) === 'not_eligible')
          return reject(request, reply, 'not_eligible');
        request.log.error(
          {
            category:
              failureCode(error) === 'code_conflict'
                ? 'certificate_code_conflict'
                : 'certificate_issue_failed',
          },
          'certificate issue failed',
        );
        return reject(request, reply, 'internal_error');
      }
    },
  });
}

// The anonymous verification route. Register it in its own /v1 plugin with
// no authenticate hook: any Authorization header is ignored, and the answer
// is the same for every caller. Unknown, malformed and deleted codes are one
// identical 404. notFound gives that same 404 (with the same headers and
// the same shared limit) to verify URLs the route does not match, such as a
// trailing slash or a code longer than the router's parameter limit; the
// app's not-found and framework-error handlers call it.
export function createCertificateVerification(store: CertificateStore | null) {
  const verifyLimit = createWriteLimit({
    maxPerWindow: CERTIFICATE_VERIFICATIONS_PER_WINDOW,
  });
  // The public headers and the shared limit; a reply when over the limit.
  const admit = (request: FastifyRequest, reply: FastifyReply) => {
    reply.header('Cache-Control', 'no-store');
    reply.header('X-Robots-Tag', 'noindex, nofollow');
    reply.header('Referrer-Policy', 'no-referrer');
    const limit = verifyLimit.check(VERIFY_BUCKET);
    if ('ok' in limit) return null;
    reply.header('Retry-After', String(limit.retryAfterSeconds));
    return reject(request, reply, 'rate_limited');
  };
  return {
    register(v1: FastifyInstance) {
      v1.get<{ Params: { code: string } }>(
        '/certificates/verify/:code',
        async (request, reply) => {
          const limited = admit(request, reply);
          if (limited) return limited;
          if (!store) return reject(request, reply, 'service_unavailable');
          const code = normalizeVerificationCode(
            String(request.params.code ?? ''),
          );
          if (!code) return reject(request, reply, 'certificate_not_found');
          try {
            const result = await store.verify(code);
            if (!result) return reject(request, reply, 'certificate_not_found');
            return certificateVerifyResponseSchema.parse(
              result.status === 'active'
                ? {
                    status: 'active',
                    printedName: result.printedName,
                    issuedAt: result.issuedAt.toISOString(),
                  }
                : {
                    status: 'revoked',
                    revokedAt: result.revokedAt.toISOString(),
                  },
            );
          } catch {
            request.log.error(
              { category: 'certificate_verify_failed' },
              'certificate verify failed',
            );
            return reject(request, reply, 'internal_error');
          }
        },
      );
    },
    notFound(request: FastifyRequest, reply: FastifyReply) {
      return (
        admit(request, reply) ?? reject(request, reply, 'certificate_not_found')
      );
    },
  };
}
