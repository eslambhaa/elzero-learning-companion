import type { FastifyInstance } from 'fastify';

// #112 112a (items 4, 13, 14): headers on every API response. The API only
// answers JSON to the web server, so its policy allows nothing to load and
// nothing to frame it. CORS stays closed by design: no Access-Control-*
// header is ever sent, so a browser on another origin cannot read a reply.
export const apiSecurityHeaders = {
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy':
    'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'cross-origin-opener-policy': 'same-origin',
} as const;

// #112 112b (item 8): refusals as fixed categories at warn. The line holds
// the method and the route pattern (never the URL, an id, a body or a
// token); a 401 is logged by authenticate() with its reason.
const refusals: Record<number, string> = {
  403: 'authz_refused',
  429: 'rate_limited',
};

export function registerSecurity(app: FastifyInstance) {
  app.addHook('onSend', async (request, reply, payload) => {
    // A route's own stricter value (the public certificate routes send
    // Referrer-Policy: no-referrer) is kept.
    for (const [name, value] of Object.entries(apiSecurityHeaders))
      if (!reply.hasHeader(name)) reply.header(name, value);
    // A reply to a request that carries credentials is never stored by a
    // cache; a route's own no-store value is kept as it is.
    const cache = reply.getHeader('cache-control');
    if (
      request.headers.authorization !== undefined &&
      !/\bno-store\b/.test(String(cache ?? ''))
    )
      reply.header('cache-control', 'private, no-store');
    return payload;
  });
  app.addHook('onResponse', async (request, reply) => {
    const category = refusals[reply.statusCode];
    if (!category) return;
    request.log.warn(
      {
        category,
        method: request.method,
        route: request.routeOptions.url ?? null,
      },
      'request refused',
    );
  });
}

// #112 112b: field paths redacted from every log line, at the top level,
// one level down and under request/response headers.
const secretFields = [
  'authorization',
  'cookie',
  'password',
  'token',
  'access_token',
  'refresh_token',
  'email',
];
export const redactedLogPaths = [
  ...secretFields,
  ...secretFields.map((field) => `*.${field}`),
  ...['req', 'res', 'request', 'reply'].flatMap((holder) =>
    ['authorization', 'cookie', '"set-cookie"'].map(
      (field) => `${holder}.headers.${field}`,
    ),
  ),
  '*.headers["set-cookie"]',
];

// #112 112b (item 8): the safe shape of a store failure for a log line: the
// error's type and a message, never the stack or extra fields. A database
// failure arrives wrapped by drizzle (DrizzleQueryError), whose message and
// `query`/`params` fields hold the SQL and its values (a user id, a body
// field); for that wrapper only the cause's message is kept.
export function failure(error: unknown) {
  if (!(error instanceof Error)) return { type: typeof error };
  const type = error.constructor.name || error.name;
  if ('query' in error || 'params' in error) {
    const cause = error.cause instanceof Error ? error.cause.message : null;
    return { type, message: cause ?? 'query failed' };
  }
  return { type, message: error.message };
}
