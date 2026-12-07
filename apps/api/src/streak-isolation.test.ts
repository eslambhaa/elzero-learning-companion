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
import { createPreferenceStore, createStreakStore } from '@elzero/database';
import { createTestDatabase } from '@elzero/database/testing';
import { streakResponseSchema } from '@elzero/shared';
import { createApp, type AppOptions } from './app.js';

const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
let privateKey: CryptoKey;
let auth: AppOptions['auth'];
let database: Awaited<ReturnType<typeof createTestDatabase>>;
let app: ReturnType<typeof createApp>;
let store: ReturnType<typeof createStreakStore>;

before(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: 'ES256' };
  auth = { issuer, keys: createLocalJWKSet({ keys: [jwk] }) };
  database = await createTestDatabase();
  store = createStreakStore(database.db);
  app = createApp({
    auth,
    preferences: createPreferenceStore(database.db),
    streak: store,
    logStream: { write: () => undefined },
  });
});
after(async () => {
  await app.close();
  await database.close();
});

const sign = (sub: string) =>
  new SignJWT({ role: 'authenticated' })
    .setProtectedHeader({ alg: 'ES256', kid })
    .setSubject(sub)
    .setIssuer(issuer)
    .setAudience('authenticated')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(privateKey);
async function call(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  sub: string | null,
  url = '/v1/streak',
) {
  return app.inject({
    method,
    url,
    headers: sub ? { authorization: `Bearer ${await sign(sub)}` } : {},
  });
}
const today = () => new Date();

test('AC9: GET /v1/streak requires auth', async () => {
  assert.equal((await call('GET', null)).statusCode, 401);
});

test('AC9: returns the caller shape with zeros for a new learner', async () => {
  const res = await call('GET', database.userA);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(streakResponseSchema.parse(res.json()), {
    current: 0,
    longest: 0,
    lastAttributedDate: null,
    ruleVersion: 1,
  });
});

test('AC9/AC5: returns only the caller streak, never another learner rows', async () => {
  const owner = randomUUID();
  const other = randomUUID();
  await database.client.query('insert into auth.users (id) values ($1), ($2)', [
    owner,
    other,
  ]);
  await store.recordActivity({
    userId: owner,
    kind: 'task',
    ref: 'a',
    occurredAt: today(),
    timeZone: 'UTC',
  });
  const mine = (await call('GET', owner)).json();
  assert.equal(mine.current, 1);
  assert.equal(mine.longest, 1);
  assert.ok(mine.lastAttributedDate);
  const theirs = (await call('GET', other)).json();
  assert.deepEqual(
    { c: theirs.current, l: theirs.longest, d: theirs.lastAttributedDate },
    { c: 0, l: 0, d: null },
  );
});

test('AC9: no write or choice endpoint exists', async () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const) {
    const res = await call(method, database.userA);
    assert.ok(
      [404, 405].includes(res.statusCode),
      `${method} ${res.statusCode}`,
    );
  }
  assert.equal(
    (await call('POST', database.userA, '/v1/streak/grace')).statusCode,
    404,
  );
});
