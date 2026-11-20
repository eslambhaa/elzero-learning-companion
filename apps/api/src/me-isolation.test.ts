import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
} from 'jose';
import { createProfileStore, type ProfileStore } from '@elzero/database';
import { createTestDatabase } from '@elzero/database/testing';
import { createApp, type AppOptions } from './app.js';

const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
let privateKey: CryptoKey;
let auth: AppOptions['auth'];
let database: Awaited<ReturnType<typeof createTestDatabase>>;
let app: ReturnType<typeof createApp>;

before(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: 'ES256' };
  auth = { issuer, keys: createLocalJWKSet({ keys: [jwk] }) };
  database = await createTestDatabase();
  app = createApp({
    auth,
    profiles: createProfileStore(database.db),
    logStream: { write: () => undefined },
  });
});
after(async () => {
  await app.close();
  await database.close();
});

function sign(sub: string) {
  return new SignJWT({ role: 'authenticated' })
    .setProtectedHeader({ alg: 'ES256', kid })
    .setSubject(sub)
    .setIssuer(issuer)
    .setAudience('authenticated')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(privateKey);
}
async function me(
  sub: string | null,
  { url = '/v1/me', headers = {} as Record<string, string> } = {},
  target = app,
) {
  return target.inject({
    method: 'GET',
    url,
    headers: sub
      ? { ...headers, authorization: `Bearer ${await sign(sub)}` }
      : headers,
  });
}
async function profileCount(userId: string) {
  const { rows } = await database.client.query(
    'select 1 from public.profiles where user_id = $1',
    [userId],
  );
  return rows.length;
}

let profileA: { createdAt: string };

test('A and B each get their own profile', async () => {
  const responseA = await me(database.userA);
  assert.equal(responseA.statusCode, 200);
  const bodyA = responseA.json();
  assert.equal(bodyA.id, database.userA);
  profileA = bodyA.profile;
  // Separate rows, created in separate transactions, have distinct timestamps.
  await new Promise((resolve) => setTimeout(resolve, 5));

  const responseB = await me(database.userB);
  assert.equal(responseB.statusCode, 200);
  const bodyB = responseB.json();
  assert.equal(bodyB.id, database.userB);
  assert.notEqual(bodyB.profile.createdAt, bodyA.profile.createdAt);

  assert.equal(await profileCount(database.userA), 1);
  assert.equal(await profileCount(database.userB), 1);
  const { rows } = await database.client.query(
    'select user_id from public.profiles',
  );
  assert.equal(rows.length, 2);
});

test('B cannot read A by swapping the id in the query or headers', async () => {
  const attempts = [
    { url: `/v1/me?userId=${database.userA}` },
    { url: `/v1/me?user_id=${database.userA}` },
    { headers: { 'x-user-id': database.userA } },
  ];
  for (const attempt of attempts) {
    const response = await me(database.userB, attempt);
    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.equal(body.id, database.userB);
    assert.notEqual(body.profile.createdAt, profileA.createdAt);
    assert.equal(response.body.includes(database.userA), false);
  }
});

test('concurrent first calls for a new user create one profile', async () => {
  const fresh = randomUUID();
  await database.client.query('insert into auth.users (id) values ($1)', [
    fresh,
  ]);
  const responses = await Promise.all([me(fresh), me(fresh)]);
  for (const response of responses) {
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().id, fresh);
  }
  assert.equal(
    responses[0].json().profile.createdAt,
    responses[1].json().profile.createdAt,
  );
  assert.equal(await profileCount(fresh), 1);
});

test('a request without a token is rejected', async () => {
  const response = await me(null);
  assert.equal(response.statusCode, 401);
  assert.equal(response.json().code, 'unauthorized');
});

test('without a profile store /v1/me returns 503', async () => {
  const unconfigured = createApp({
    auth,
    profiles: null,
    logStream: { write: () => undefined },
  });
  try {
    const unauthenticated = await me(null, {}, unconfigured);
    assert.equal(unauthenticated.statusCode, 401);
    const response = await me(database.userA, {}, unconfigured);
    assert.equal(response.statusCode, 503);
    const body = response.json();
    assert.deepEqual(Object.keys(body).sort(), [
      'code',
      'message',
      'requestId',
    ]);
    assert.equal(body.code, 'service_unavailable');
    assert.equal(body.message, 'Profile storage is not configured.');
    assert.equal(typeof body.requestId, 'string');
  } finally {
    await unconfigured.close();
  }
});

test('a failing profile store returns 500 without leaking the error', async () => {
  const secret = 'relation profiles violates select-from-secret';
  const failing: ProfileStore = {
    getOrCreate: async () => {
      throw new Error(secret);
    },
  };
  const logs: string[] = [];
  const broken = createApp({
    auth,
    profiles: failing,
    logStream: { write: (line: string) => logs.push(line) },
  });
  try {
    const response = await me(database.userA, {}, broken);
    assert.equal(response.statusCode, 500);
    const body = response.json();
    assert.deepEqual(Object.keys(body).sort(), [
      'code',
      'message',
      'requestId',
    ]);
    assert.equal(body.code, 'internal_error');
    assert.equal(body.message, 'Something went wrong.');
    assert.equal(response.body.includes('profiles'), false);
    assert.equal(response.body.includes('secret'), false);
    assert.ok(logs.join('').includes(secret));
  } finally {
    await broken.close();
  }
});
