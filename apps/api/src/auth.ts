import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  createRemoteJWKSet,
  errors,
  jwtVerify,
  type JWTVerifyGetKey,
} from 'jose';
import { problemDetailsSchema, userIdSchema } from '@elzero/shared';

declare module 'fastify' {
  interface FastifyRequest {
    userId: string | null;
    // Email and Google/GitHub names from the verified token, used only to
    // keep them out of a public alias. Never logged.
    identity: { email: string | null; names: string[] } | null;
  }
}

export type AuthConfig = { issuer: string; keys: JWTVerifyGetKey };

const algorithms = ['ES256', 'RS256'];
const bearer = /^bearer +(\S+)$/i;
const localHosts = new Set(['localhost', '127.0.0.1']);

// Returns null for a missing or unsafe URL so protected routes fail closed.
export function authConfigFromSupabaseUrl(
  value: string | undefined,
): AuthConfig | null {
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const allowed =
    url.protocol === 'https:' ||
    (url.protocol === 'http:' && localHosts.has(url.hostname));
  if (!allowed) return null;
  return {
    issuer: `${url.origin}/auth/v1`,
    keys: createRemoteJWKSet(
      new URL(`${url.origin}/auth/v1/.well-known/jwks.json`),
    ),
  };
}

function unauthorized(request: FastifyRequest, reply: FastifyReply) {
  return reply
    .code(401)
    .header('WWW-Authenticate', 'Bearer')
    .send(
      problemDetailsSchema.parse({
        code: 'unauthorized',
        message: 'Authentication required.',
        requestId: request.id,
      }),
    );
}

async function verify(
  header: string | undefined,
  auth: AuthConfig | null,
): Promise<
  | { userId: string; identity: NonNullable<FastifyRequest['identity']> }
  | { reason: string }
> {
  if (!auth) return { reason: 'not_configured' };
  const token = header?.match(bearer)?.[1];
  if (!token) return { reason: 'missing_credentials' };
  try {
    const { payload } = await jwtVerify(token, auth.keys, {
      algorithms,
      issuer: auth.issuer,
      audience: 'authenticated',
      requiredClaims: ['exp', 'sub'],
    });
    const sub = userIdSchema.safeParse(payload.sub);
    if (!sub.success) return { reason: 'invalid_subject' };
    const meta =
      payload.user_metadata && typeof payload.user_metadata === 'object'
        ? (payload.user_metadata as Record<string, unknown>)
        : {};
    const names = ['full_name', 'name', 'user_name', 'preferred_username']
      .map((key) => meta[key])
      .filter((value): value is string => typeof value === 'string');
    const email = typeof payload.email === 'string' ? payload.email : null;
    return { userId: sub.data, identity: { email, names } };
  } catch (error) {
    // jose error codes are fixed categories such as ERR_JWT_EXPIRED.
    return {
      reason: error instanceof errors.JOSEError ? error.code : 'invalid_token',
    };
  }
}

export function authenticate(auth: AuthConfig | null) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const result = await verify(request.headers.authorization, auth);
    if ('reason' in result) {
      // #112 112b: a fixed category and the jose reason code, never the token.
      request.log.warn(
        { category: 'auth_rejected', reason: result.reason },
        'authentication failed',
      );
      return unauthorized(request, reply);
    }
    request.userId = result.userId;
    request.identity = result.identity;
  };
}
