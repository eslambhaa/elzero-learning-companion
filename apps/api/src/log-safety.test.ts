import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { before, test } from 'node:test';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
} from 'jose';
import { createApp, type AppOptions } from './app.js';
import { ADMIN_ROLE_WRITES_PER_WINDOW } from './write-limit.js';

// #112 112b (items 8 and 20): refusals are logged as fixed categories
// (auth_rejected, authz_refused, rate_limited) at warn, with no token, user
// id, email or cookie; known secret fields are redacted from any log call;
// an error's message (which can repeat a value) never reaches a log line or
// a response body; and product code has no console debug output.
const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
const emailSentinel = 'learner-sentinel-5e1d@example.com';
const cookieSentinel = 'COOKIE-SENTINEL-8a2f';
let privateKey: CryptoKey;
let auth: AppOptions['auth'];

before(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: 'ES256' };
  auth = { issuer, keys: createLocalJWKSet({ keys: [jwk] }) };
});
const sign = (sub: string, expiresIn: number | string = '5m') =>
  new SignJWT({ role: 'authenticated', email: emailSentinel })
    .setProtectedHeader({ alg: 'ES256', kid })
    .setSubject(sub)
    .setIssuer(issuer)
    .setAudience('authenticated')
    .setIssuedAt(Math.floor(Date.now() / 1000) - 600)
    .setExpirationTime(expiresIn)
    .sign(privateKey);
const loose = (options: Record<string, unknown>) =>
  options as unknown as AppOptions;
const noRoles = {
  admin: false,
  editor: false,
  publisher: false,
  reviewer: false,
  moderator: false,
};

type Line = Record<string, unknown>;
const lines = (log: string[]) => log.map((line) => JSON.parse(line) as Line);
const withCategory = (log: string[], category: string) =>
  lines(log).filter((line) => line.category === category);
const assertClean = (log: string[], secrets: string[], label: string) => {
  assert.ok(log.length > 0, `${label}: logs captured`);
  const text = log.join('\n');
  for (const secret of secrets)
    assert.ok(!text.includes(secret), `${label}: log holds ${secret}`);
};

test('112b B1: a 401 logs one auth_rejected warn with the reason and no token', async () => {
  const log: string[] = [];
  const app = createApp({
    auth,
    logStream: { write: (line: string) => void log.push(line) },
  });
  const user = randomUUID();
  const expired = await sign(user, Math.floor(Date.now() / 1000) - 60);
  const forged = `${expired.slice(0, -8)}AAAAAAAA`;
  for (const token of [expired, forged, 'not-a-token']) {
    log.length = 0;
    const res = await app.inject({
      method: 'GET',
      url: '/v1/me',
      headers: {
        authorization: `Bearer ${token}`,
        cookie: `sb-access-token=${cookieSentinel}`,
      },
    });
    assert.equal(res.statusCode, 401);
    const rejected = withCategory(log, 'auth_rejected');
    assert.equal(rejected.length, 1, log.join('\n'));
    assert.equal(rejected[0].level, 40, 'warn');
    assert.equal(typeof rejected[0].reason, 'string');
    assertClean(
      log,
      [
        token,
        token.split('.')[1] ?? token,
        user,
        emailSentinel,
        cookieSentinel,
      ],
      'rejected token',
    );
  }
  log.length = 0;
  await app.inject({ method: 'GET', url: '/v1/me' });
  assert.equal(
    withCategory(log, 'auth_rejected')[0]?.reason,
    'missing_credentials',
  );
  await app.close();
});

test('112b B1: a 403 logs authz_refused and a 429 logs rate_limited, without ids', async () => {
  const log: string[] = [];
  const app = createApp(
    loose({
      auth,
      logStream: { write: (line: string) => void log.push(line) },
      adminRoles: { myRoles: async () => noRoles },
    }),
  );
  const user = randomUUID();
  const target = randomUUID();
  const token = await sign(user);
  const post = () =>
    app.inject({
      method: 'POST',
      url: '/v1/admin/role-changes',
      payload: { userId: target, role: 'editor', enabled: true, reason: 'x' },
      headers: {
        authorization: `Bearer ${token}`,
        cookie: `sb=${cookieSentinel}`,
      },
    });
  const first = await post();
  assert.equal(first.statusCode, 403, first.body);
  const refused = withCategory(log, 'authz_refused');
  assert.equal(refused.length, 1, log.join('\n'));
  assert.equal(refused[0].level, 40);
  for (let i = 1; i < ADMIN_ROLE_WRITES_PER_WINDOW; i++) await post();
  log.length = 0;
  const limited = await post();
  assert.equal(limited.statusCode, 429, limited.body);
  const lines429 = withCategory(log, 'rate_limited');
  assert.equal(lines429.length, 1, log.join('\n'));
  assert.equal(lines429[0].level, 40);
  assertClean(log, [user, target, token, emailSentinel, cookieSentinel], '429');
  await app.close();
});

test('112b B2: known secret and personal fields are redacted from any log call', async () => {
  const log: string[] = [];
  const app = createApp({
    auth,
    logStream: { write: (line: string) => void log.push(line) },
  });
  // Built from the field names, so no literal sits next to a secret name.
  const fields = [
    'authorization',
    'cookie',
    'password',
    'token',
    'access_token',
    'refresh_token',
    'email',
  ];
  const values = Object.fromEntries(
    fields.map((field, i) => [field, `${field.toUpperCase()}-SENTINEL-${i}`]),
  );
  app.log.info({ headers: { ...values }, ...values }, 'probe top level');
  app.log.info({ user: { ...values } }, 'probe nested');
  app.log.info({ req: { headers: { ...values } } }, 'probe request');
  assertClean(log, Object.values(values), 'redaction');
  assert.match(log.join('\n'), /\[Redacted\]/);
  await app.close();
});

test("112b B3: a store error's message and stack never reach the body; category routes keep it out of the log", async () => {
  const log: string[] = [];
  const failure = async () => {
    throw new Error(
      `duplicate key value (email)=(${emailSentinel}) violates unique`,
    );
  };
  const app = createApp(
    loose({
      auth,
      logStream: { write: (line: string) => void log.push(line) },
      profiles: { getOrCreate: failure },
      lessons: { get: failure },
    }),
  );
  const headers = { authorization: `Bearer ${await sign(randomUUID())}` };
  for (const url of ['/v1/me', '/v1/lessons/html.lesson-01']) {
    const res = await app.inject({ method: 'GET', url, headers });
    assert.equal(res.statusCode, 500, url);
    assert.deepEqual(Object.keys(res.json()).sort(), [
      'code',
      'message',
      'requestId',
    ]);
    assert.ok(!res.body.includes(emailSentinel), `${url}: no echo`);
    assert.doesNotMatch(res.body, /\bat \S+:\d+/, `${url}: no stack`);
    assert.doesNotMatch(res.body, /duplicate key/, url);
  }
  // The lesson route logs a fixed category only.
  log.length = 0;
  await app.inject({
    method: 'GET',
    url: '/v1/lessons/html.lesson-01',
    headers,
  });
  assert.equal(withCategory(log, 'lesson_failed')[0]?.level, 50);
  assertClean(log, [emailSentinel, 'duplicate key'], 'lesson store error');
  await app.close();
});

// drizzle-orm is a dependency of @elzero/database, not of the API; the test
// takes the real error class from there.
const { DrizzleQueryError } = createRequire(
  new URL('../../../packages/database/package.json', import.meta.url),
)('drizzle-orm') as {
  DrizzleQueryError: new (
    query: string,
    params: unknown[],
    cause?: Error,
  ) => Error;
};

test("112b B8: a failed query's SQL and parameters never reach the log; its cause and type do", async () => {
  const log: string[] = [];
  const userSentinel = randomUUID();
  const querySentinel = 'select-sentinel-from-user_preferences';
  const queryFailure = async () => {
    throw new DrizzleQueryError(
      `${querySentinel} where user_id = $1`,
      [userSentinel, 'SENTINEL-TZ'],
      new Error('boom'),
    );
  };
  const app = createApp(
    loose({
      auth,
      logStream: { write: (line: string) => void log.push(line) },
      profiles: { getOrCreate: queryFailure },
      preferences: { get: queryFailure, update: queryFailure },
      roadmap: { get: queryFailure },
    }),
  );
  const headers = { authorization: `Bearer ${await sign(userSentinel)}` };
  for (const [method, url, payload] of [
    ['GET', '/v1/me', undefined],
    ['GET', '/v1/me/preferences', undefined],
    ['PATCH', '/v1/me/preferences', { locale: 'en' }],
    ['GET', '/v1/tracks/test', undefined],
  ] as const) {
    log.length = 0;
    const res = await app.inject({ method, url, headers, payload });
    assert.equal(res.statusCode, 500, `${method} ${url}`);
    const errors = lines(log).filter((line) => line.level === 50);
    assert.equal(errors.length, 1, `${method} ${url}: one error line`);
    assert.deepEqual(errors[0]?.failure, {
      type: 'DrizzleQueryError',
      message: 'boom',
    });
    assertClean(
      log,
      [userSentinel, 'SENTINEL-TZ', querySentinel, 'Failed query'],
      `${method} ${url}`,
    );
  }
  await app.close();
});

test('112b B4: no console debug output in API product code', () => {
  const products = readdirSync(new URL('.', import.meta.url)).filter(
    (name) => name.endsWith('.ts') && !name.endsWith('.test.ts'),
  );
  assert.ok(products.length > 10);
  for (const name of products) {
    const source = readFileSync(new URL(name, import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(
      source,
      /\bconsole\.(log|debug|trace|info|dir)\s*\(/,
      name,
    );
  }
});
