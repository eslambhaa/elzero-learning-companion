import { randomBytes } from 'node:crypto';
import type {
  CertificateRecord,
  CertificateShareRecord,
  CertificateStore,
  CertificateVerification,
  ProgressStore,
} from '@elzero/database';
import {
  certificateIssueResponseSchema,
  certificateIssueSchema,
  certificateMeResponseSchema,
  certificateShareResponseSchema,
  certificateShareUpdateSchema,
  certificateVerifyResponseSchema,
  normalizeShareCode,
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
// Share link (#128, 36c): switch changes per learner per window (apart from
// issuance), and anonymous shared-page lookups per window for the whole API
// process, in one bucket apart from verification by code, so a popular link
// cannot starve verification or the reverse.
export const CERTIFICATE_SHARE_WRITES_PER_WINDOW = 10;
export const CERTIFICATE_SHARE_VIEWS_PER_WINDOW = 120;
const SHARE_BUCKET = 'share';

// byteCount bytes from the CSPRNG as lower-case Crockford base32, no
// padding. Independent of the learner, the certificate id and the time.
function crockfordRandom(byteCount: number): string {
  const bytes = randomBytes(byteCount);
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

// Verification code: 20 bytes, 32 characters, 160 bits.
export function generateVerificationCode(): string {
  return crockfordRandom(20);
}

// Share code: 15 bytes, 24 characters, 120 bits. A different length from the
// verification code, so neither can be read as the other.
export function generateShareCode(): string {
  return crockfordRandom(15);
}

// Any path that names the verify or share route, in any spelling the router
// would not match (any case, repeated slashes, percent-encoding, any
// separator after "verify" or "share"), is logged with what follows cut to 4
// characters. Only the first 512 characters of a path are looked at or
// logged, and the pattern has no nested repetition, so a hostile path costs
// linear time.
const MAX_LOGGED_PATH = 512;
const publicPrefix = /\/certificates\/+(verify|share)/i;
const leadingSeparators = /^[^\p{L}\p{N}]+/u;
function decodedPath(url: string): string {
  try {
    return decodeURIComponent(url);
  } catch {
    return url;
  }
}
// The public certificate route a path names first, if any.
export function certificatePublicPath(url: string): 'verify' | 'share' | null {
  const path = decodedPath(url.split('?')[0] ?? '');
  const match = publicPrefix.exec(path.slice(0, MAX_LOGGED_PATH));
  if (!match) return null;
  return match[1].toLowerCase() === 'share' ? 'share' : 'verify';
}
export function isCertificateVerifyPath(url: string): boolean {
  return certificatePublicPath(url) === 'verify';
}
export function isCertificateSharePath(url: string): boolean {
  return certificatePublicPath(url) === 'share';
}
export function maskCertificatePath(url: string): string {
  const head = decodedPath(url).slice(0, MAX_LOGGED_PATH);
  const match = publicPrefix.exec(head);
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
  certificate_not_issued: [409, 'No certificate has been issued.'],
  certificate_revoked: [409, 'A revoked certificate cannot be shared.'],
  certificate_share_stale: [
    409,
    'The page shows another certificate. Reload it and try again.',
  ],
  certificate_share_changed: [
    409,
    'The public link has changed. Reload the page and try again.',
  ],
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

// #176: the caller's connection already closed (the web timed out and
// aborted). A share change is then not written: the web reports the result
// as unknown and reloads /me, so a write landing later could show the wrong
// state or bring a link back after the learner turned it off elsewhere.
const callerGone = (request: FastifyRequest) =>
  request.raw.socket?.destroyed === true;

// Writes nothing and sends nothing (the connection is gone). Only the
// category is logged, never a code.
function abandonShare(request: FastifyRequest) {
  request.log.warn(
    { category: 'certificate_share_abandoned' },
    'certificate share abandoned',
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

// The learner's link as the API shows it: off, or on with its code.
function shareView(share: CertificateShareRecord | null | undefined) {
  return share
    ? {
        enabled: true as const,
        shareCode: share.shareCode,
        sharedAt: share.sharedAt.toISOString(),
      }
    : { enabled: false as const };
}

// The public body of verify and of a shared link: a revoked certificate
// shows only its status and revocation date.
function publicView(result: CertificateVerification) {
  return certificateVerifyResponseSchema.parse(
    result.status === 'active'
      ? {
          status: 'active',
          printedName: result.printedName,
          issuedAt: result.issuedAt.toISOString(),
        }
      : { status: 'revoked', revokedAt: result.revokedAt.toISOString() },
  );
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
  generateShare: () => string = generateShareCode,
) {
  const writeLimit = createWriteLimit({
    maxPerWindow: CERTIFICATE_WRITES_PER_WINDOW,
  });
  const shareLimit = createWriteLimit({
    maxPerWindow: CERTIFICATE_SHARE_WRITES_PER_WINDOW,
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
          share: shareView(row.share),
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
        // The certificate alone: issuing never reads certificate_public_links,
        // so it keeps working before migration 0033 is applied (#128).
        const existing = await store.find(userId);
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

  // The learner turns their public link on or off (#128, 36c). The learner
  // is always the token's user; turning on makes a fresh random share code
  // (the store keeps an existing link), turning off deletes the link. The
  // body names the certificate the page showed (its verification code): a
  // tab left open for another account gets 409 certificate_share_stale and
  // changes nothing. Turning off also names the link the page showed, and
  // set_share retires only that link (409 certificate_share_changed when
  // another one is stored). No code is ever logged.
  v1.put('/certificates/me/share', {
    // An empty, malformed or non-JSON body is an invalid request.
    errorHandler: (error, request, reply) => {
      if (error.code?.startsWith('FST_ERR_CTP_'))
        return reject(request, reply, 'invalid_request', [
          { path: 'body', code: 'invalid_type' },
        ]);
      request.log.error(
        { category: 'certificate_share_failed' },
        'certificate share failed',
      );
      return reject(request, reply, 'internal_error');
    },
    handler: async (request, reply) => {
      const userId = request.userId;
      if (!userId) return reject(request, reply, 'unauthorized');
      if (!store) return reject(request, reply, 'service_unavailable');
      const limit = shareLimit.check(userId);
      if (!('ok' in limit)) {
        reply.header('Retry-After', String(limit.retryAfterSeconds));
        return reject(request, reply, 'rate_limited');
      }
      const body = certificateShareUpdateSchema.safeParse(request.body);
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
      const update = body.data;
      try {
        // The certificate alone, for the token's user. A learner with none
        // is told so; a different certificate means the page is stale.
        const shown = await store.find(userId);
        if (!shown) return reject(request, reply, 'certificate_not_issued');
        if (shown.verificationCode !== update.verificationCode)
          return reject(request, reply, 'certificate_share_stale');
        let share: CertificateShareRecord | null;
        // #176: right before each write, the web must still be waiting.
        if (callerGone(request)) return abandonShare(request);
        if (!update.enabled)
          share = await store.setShare(userId, false, update.shareCode);
        else {
          try {
            share = await store.setShare(userId, true, generateShare());
          } catch (error) {
            if (failureCode(error) !== 'code_conflict') throw error;
            request.log.warn(
              { category: 'certificate_share_code_conflict' },
              'certificate share code conflict',
            );
            if (callerGone(request)) return abandonShare(request);
            share = await store.setShare(userId, true, generateShare());
          }
          if (!share) throw new Error('No share link returned.');
        }
        return reply
          .code(200)
          .send(
            certificateShareResponseSchema.parse({ share: shareView(share) }),
          );
      } catch (error) {
        const code = failureCode(error);
        if (code === 'not_found')
          return reject(request, reply, 'certificate_not_issued');
        if (code === 'revoked')
          return reject(request, reply, 'certificate_revoked');
        if (code === 'share_changed')
          return reject(request, reply, 'certificate_share_changed');
        request.log.error(
          {
            category:
              code === 'code_conflict'
                ? 'certificate_share_code_conflict'
                : 'certificate_share_failed',
          },
          'certificate share failed',
        );
        // The owner stopped sharing (execute revoked on set_share), or
        // (#176) the database cancelled set_share at its own timeout, below
        // the web's: nothing was written.
        return reject(
          request,
          reply,
          code === 'unavailable' || code === 'timeout'
            ? 'service_unavailable'
            : 'internal_error',
        );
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
            return publicView(result);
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

// The anonymous shared-link route (#128, 36c), registered like verification
// in the open /v1 plugin: any Authorization header is ignored and the answer
// is the same for every caller. Unknown, malformed, turned-off and deleted
// links are one identical 404, also for share URLs the route does not match
// (notFound). It shows exactly what verification shows, never a code.
export function createCertificateSharing(store: CertificateStore | null) {
  const viewLimit = createWriteLimit({
    maxPerWindow: CERTIFICATE_SHARE_VIEWS_PER_WINDOW,
  });
  // The public headers and the shared limit; a reply when over the limit.
  const admit = (request: FastifyRequest, reply: FastifyReply) => {
    reply.header('Cache-Control', 'no-store');
    reply.header('X-Robots-Tag', 'noindex, nofollow');
    reply.header('Referrer-Policy', 'no-referrer');
    const limit = viewLimit.check(SHARE_BUCKET);
    if ('ok' in limit) return null;
    reply.header('Retry-After', String(limit.retryAfterSeconds));
    return reject(request, reply, 'rate_limited');
  };
  return {
    register(v1: FastifyInstance) {
      v1.get<{ Params: { code: string } }>(
        '/certificates/share/:code',
        async (request, reply) => {
          const limited = admit(request, reply);
          if (limited) return limited;
          if (!store) return reject(request, reply, 'service_unavailable');
          const code = normalizeShareCode(String(request.params.code ?? ''));
          if (!code) return reject(request, reply, 'certificate_not_found');
          try {
            const result = await store.viewShared(code);
            if (!result) return reject(request, reply, 'certificate_not_found');
            return publicView(result);
          } catch (error) {
            request.log.error(
              { category: 'certificate_share_view_failed' },
              'certificate share view failed',
            );
            // The owner stopped sharing (execute revoked on view_shared).
            return reject(
              request,
              reply,
              failureCode(error) === 'unavailable'
                ? 'service_unavailable'
                : 'internal_error',
            );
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
