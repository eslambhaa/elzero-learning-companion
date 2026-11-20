import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  createRemoteJWKSet,
  errors,
  jwtVerify,
  type JWTVerifyGetKey,
} from 'jose';
import { meResponseSchema, problemDetailsSchema } from '@elzero/shared';

declare module 'fastify' {
  interface FastifyRequest {
    userId: string | null;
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
): Promise<{ userId: string } | { reason: string }> {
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
    const me = meResponseSchema.safeParse({ id: payload.sub });
    return me.success ? { userId: me.data.id } : { reason: 'invalid_subject' };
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
      request.log.info({ reason: result.reason }, 'authentication failed');
      return unauthorized(request, reply);
    }
    request.userId = result.userId;
  };
}
