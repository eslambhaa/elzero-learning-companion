import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
} from 'jose';
import type { ProfileStore } from '@elzero/database';
import { createApp } from './app.js';

const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
const userId = '0f8fad5b-d9cb-469f-a165-70867728950e';
const createdAt = new Date('2026-11-20T10:00:00.000Z');
const profiles: ProfileStore = {
  getOrCreate: async (id) => ({ userId: id, createdAt, updatedAt: createdAt }),
};
const logs: string[] = [];
const tokens: string[] = [];
let privateKey: CryptoKey;
let app: ReturnType<typeof createApp>;

before(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: 'ES256' };
  app = createApp({
    auth: { issuer, keys: createLocalJWKSet({ keys: [jwk] }) },
    profiles,
    logStream: { write: (line: string) => logs.push(line) },
  });
});
after(async () => {
  await app.close();
  for (const token of tokens) {
    assert.equal(logs.join('').includes(token), false);
  }
});

type Claims = { sub?: string; iss?: string; aud?: string; exp?: number };
async function sign(
  claims: Claims = {},
  key: CryptoKey | Uint8Array = privateKey,
  alg = 'ES256',
) {
  const token = await new SignJWT({ role: 'authenticated' })
    .setProtectedHeader({ alg, kid })
    .setSubject(claims.sub ?? userId)
    .setIssuer(claims.iss ?? issuer)
    .setAudience(claims.aud ?? 'authenticated')
    .setIssuedAt()
    .setExpirationTime(claims.exp ?? '5m')
    .sign(key);
  tokens.push(token);
  return token;
}
function me(authorization?: string) {
  return app.inject({
    method: 'GET',
    url: '/v1/me',
    headers: authorization ? { authorization } : {},
  });
}
async function assertUnauthorized(authorization?: string) {
  const response = await me(authorization);
  assert.equal(response.statusCode, 401);
  assert.equal(response.headers['www-authenticate'], 'Bearer');
  const body = response.json();
  assert.deepEqual(Object.keys(body).sort(), ['code', 'message', 'requestId']);
  assert.equal(body.code, 'unauthorized');
  assert.equal(body.message, 'Authentication required.');
  assert.equal(typeof body.requestId, 'string');
  assert.notEqual(body.requestId, '');
}

test('a valid token returns the verified user id and profile', async () => {
  const response = await me(`Bearer ${await sign()}`);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), {
    id: userId,
    profile: {
      createdAt: createdAt.toISOString(),
      updatedAt: createdAt.toISOString(),
    },
  });
});
test('the bearer scheme is case-insensitive', async () => {
  const response = await me(`bearer ${await sign()}`);
  assert.equal(response.statusCode, 200);
});
test('a missing header is rejected', async () => {
  await assertUnauthorized();
});
test('a non-Bearer scheme is rejected', async () => {
  await assertUnauthorized(`Basic ${await sign()}`);
});
test('a malformed token is rejected', async () => {
  tokens.push('abc.def.ghi');
  await assertUnauthorized('Bearer abc.def.ghi');
  await assertUnauthorized('Bearer ');
  await assertUnauthorized(`Bearer ${await sign()} extra`);
});
test('an expired token is rejected', async () => {
  const exp = Math.floor(Date.now() / 1000) - 60;
  await assertUnauthorized(`Bearer ${await sign({ exp })}`);
});
test('a token signed by a different key with the same kid is rejected', async () => {
  const other = await generateKeyPair('ES256');
  await assertUnauthorized(`Bearer ${await sign({}, other.privateKey)}`);
});
test('a wrong issuer is rejected', async () => {
  const iss = 'https://other-ref.supabase.co/auth/v1';
  await assertUnauthorized(`Bearer ${await sign({ iss })}`);
});
test('a wrong audience is rejected', async () => {
  await assertUnauthorized(`Bearer ${await sign({ aud: 'anon' })}`);
});
test('an HS256 token is rejected', async () => {
  const secret = new TextEncoder().encode('a-local-test-secret-of-32-bytes!');
  await assertUnauthorized(`Bearer ${await sign({}, secret, 'HS256')}`);
});
test('a non-UUID subject is rejected', async () => {
  await assertUnauthorized(`Bearer ${await sign({ sub: 'user-1' })}`);
});
test('protected routes fail closed without auth configuration', async () => {
  const unconfigured = createApp({
    profiles,
    logStream: { write: () => undefined },
  });
  try {
    const response = await unconfigured.inject({
      method: 'GET',
      url: '/v1/me',
      headers: { authorization: `Bearer ${await sign()}` },
    });
    assert.equal(response.statusCode, 401);
    assert.equal(response.json().code, 'unauthorized');
  } finally {
    await unconfigured.close();
  }
});
test('/health stays public', async () => {
  const response = await app.inject({ method: 'GET', url: '/health' });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { status: 'ok' });
});
test('logs never contain a token', async () => {
  const token = await sign();
  await me(`Bearer ${token}`);
  await me(`Bearer ${token}x`);
  tokens.push(`${token}x`);
  assert.ok(logs.length > 0);
  for (const value of tokens) {
    assert.equal(logs.join('').includes(value), false);
  }
});
