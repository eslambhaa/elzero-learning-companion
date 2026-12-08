import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createXpStore } from '@elzero/database';
import { createTestDatabase } from '@elzero/database/testing';
import { rewardsResponseSchema } from '@elzero/shared';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
} from 'jose';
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
  const xp = createXpStore(database.db);
  await database.client.exec('set session authorization elzero_api');
  await xp.award(database.userA, 'assignment_pass', 'a-1', 1);
  app = createApp({ auth, rewards: xp });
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
async function get(sub: string | null) {
  return app.inject({
    method: 'GET',
    url: '/v1/rewards',
    headers: sub ? { authorization: `Bearer ${await sign(sub)}` } : {},
  });
}

test('GET /v1/rewards without a token gets 401', async () => {
  assert.equal((await get(null)).statusCode, 401);
});

test('GET /v1/rewards returns only the caller ledger, balance and level', async () => {
  const a = await get(database.userA);
  assert.equal(a.statusCode, 200, a.body);
  const body = rewardsResponseSchema.parse(a.json());
  assert.equal(body.configVersion, 1);
  assert.equal(body.balance, 20);
  assert.equal(body.level, 1);
  assert.equal(body.nextLevelAt, 50);
  assert.equal(body.ledger.length, 1);
  assert.ok(body.badges.includes('first_assignment'));

  const b = rewardsResponseSchema.parse((await get(database.userB)).json());
  assert.equal(b.balance, 0);
  assert.deepEqual(b.ledger, []);
});

test('award through the store is idempotent', async () => {
  const xp = createXpStore(database.db);
  assert.equal(
    await xp.award(database.userA, 'assignment_pass', 'a-1', 1),
    'duplicate',
  );
});
