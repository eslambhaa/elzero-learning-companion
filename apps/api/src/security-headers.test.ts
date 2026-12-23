import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { before, test } from 'node:test';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
} from 'jose';
import { createApp, type AppOptions } from './app.js';

// #112 112a (items 4, 13, 14): every API response carries the security
// headers, a request with credentials is never cached, and CORS stays
// closed: the API sends no Access-Control-* header, so a browser on another
// origin cannot read it. Only the web server calls the API.
const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
let privateKey: CryptoKey;
let auth: AppOptions['auth'];

before(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: 'ES256' };
  auth = { issuer, keys: createLocalJWKSet({ keys: [jwk] }) };
});
const sign = () =>
  new SignJWT({ role: 'authenticated' })
    .setProtectedHeader({ alg: 'ES256', kid })
    .setSubject(randomUUID())
    .setIssuer(issuer)
    .setAudience('authenticated')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(privateKey);
const loose = (options: Record<string, unknown>) =>
  options as unknown as AppOptions;
const quiet = { write: () => undefined };

type Headers = Record<string, string | string[] | number | undefined>;
const assertSecurityHeaders = (headers: Headers, label: string) => {
  assert.equal(
    headers['strict-transport-security'],
    'max-age=31536000; includeSubDomains',
    label,
  );
  assert.equal(headers['x-content-type-options'], 'nosniff', label);
  assert.equal(headers['x-frame-options'], 'DENY', label);
  assert.equal(
    headers['content-security-policy'],
    "default-src 'none'; frame-ancestors 'none'",
    label,
  );
  assert.equal(
    headers['referrer-policy'],
    'strict-origin-when-cross-origin',
    label,
  );
  assert.match(String(headers['permissions-policy']), /camera=\(\)/, label);
  assert.match(String(headers['permissions-policy']), /microphone=\(\)/);
  assert.match(String(headers['permissions-policy']), /geolocation=\(\)/);
  assert.equal(headers['cross-origin-opener-policy'], 'same-origin', label);
};

test('112a A1: /health, a 404, a 401 and a 503 all carry the security headers', async () => {
  const app = createApp({ auth, logStream: quiet });
  const health = await app.inject({ method: 'GET', url: '/health' });
  assert.equal(health.statusCode, 200);
  assertSecurityHeaders(health.headers, '/health');
  const missing = await app.inject({ method: 'GET', url: '/nowhere' });
  assert.equal(missing.statusCode, 404);
  assertSecurityHeaders(missing.headers, '404');
  const anonymous = await app.inject({ method: 'GET', url: '/v1/me' });
  assert.equal(anonymous.statusCode, 401);
  assertSecurityHeaders(anonymous.headers, '401');
  const unavailable = await app.inject({
    method: 'GET',
    url: '/v1/me',
    headers: { authorization: `Bearer ${await sign()}` },
  });
  assert.equal(unavailable.statusCode, 503, unavailable.body);
  assertSecurityHeaders(unavailable.headers, '503');
  await app.close();
});

test('112a A2: a response to a request with credentials is never cached; a route’s own value stays', async () => {
  const app = createApp(
    loose({
      auth,
      logStream: quiet,
      adminRoles: {
        myRoles: async () => ({
          admin: false,
          editor: false,
          publisher: false,
          reviewer: false,
          moderator: false,
        }),
      },
    }),
  );
  const token = await sign();
  for (const headers of [
    { authorization: `Bearer ${token}` },
    { authorization: 'Bearer not-a-token' },
  ]) {
    const res = await app.inject({ method: 'GET', url: '/v1/me', headers });
    assert.match(String(res.headers['cache-control']), /no-store/, res.body);
  }
  const own = await app.inject({
    method: 'GET',
    url: '/v1/admin/me',
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(own.statusCode, 200, own.body);
  assert.equal(own.headers['cache-control'], 'private, no-store');
  await app.close();
});

const corsHeaders = (headers: Headers) =>
  Object.keys(headers).filter((name) => name.startsWith('access-control-'));

test('112a A3: CORS stays closed: no Access-Control-* header for a foreign origin', async () => {
  const app = createApp({ auth, logStream: quiet });
  const origin = 'https://evil.example';
  const preflight = await app.inject({
    method: 'OPTIONS',
    url: '/v1/me',
    headers: {
      origin,
      'access-control-request-method': 'GET',
      'access-control-request-headers': 'authorization',
    },
  });
  assert.deepEqual(corsHeaders(preflight.headers), [], 'preflight');
  for (const url of ['/health', '/v1/me']) {
    const res = await app.inject({
      method: 'GET',
      url,
      headers: { origin, authorization: `Bearer ${await sign()}` },
    });
    assert.deepEqual(corsHeaders(res.headers), [], url);
  }
  await app.close();
  const manifest = JSON.parse(
    readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
  ) as Record<string, Record<string, string> | undefined>;
  const names = [
    ...Object.keys(manifest.dependencies ?? {}),
    ...Object.keys(manifest.devDependencies ?? {}),
  ];
  assert.deepEqual(
    names.filter((name) => /cors/i.test(name)),
    [],
    'no CORS package',
  );
  const products = readdirSync(new URL('.', import.meta.url)).filter(
    (name) => name.endsWith('.ts') && !name.endsWith('.test.ts'),
  );
  for (const name of products)
    assert.doesNotMatch(
      readFileSync(new URL(name, import.meta.url), 'utf8'),
      /access-control-allow/i,
      name,
    );
});
