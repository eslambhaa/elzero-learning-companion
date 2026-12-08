import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createChallengeStore } from '@elzero/database';
import { createTestDatabase } from '@elzero/database/testing';
import { challengesResponseSchema } from '@elzero/shared';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
} from 'jose';
import { createApp, type AppOptions } from './app.js';

// B028 AC6: GET /v1/challenges, read-only, caller only.
const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
let privateKey: CryptoKey;
let auth: AppOptions['auth'];
let database: Awaited<ReturnType<typeof createTestDatabase>>;
let app: ReturnType<typeof createApp>;
const seeds = [
  {
    key: 'wk',
    kind: 'weekly',
    version: 1,
    xp: 40,
    target: 2,
    effectiveFrom: '2020-01-01',
  },
] as const;

before(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: 'ES256' };
  auth = { issuer, keys: createLocalJWKSet({ keys: [jwk] }) };
  database = await createTestDatabase();
  // Two verified passes "now" for user A only.
  for (const n of [1, 2])
    await database.client.query(
      `insert into public.xp_ledger (user_id, entry_kind, event_kind, source_id, award_version, xp)
       values ($1, 'award', 'assignment_pass', $2, 1, 20)`,
      [database.userA, `a-${n}`],
    );
  await database.client.exec('set session authorization elzero_api');
  app = createApp({
    auth,
    challenges: createChallengeStore(database.db, seeds),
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
async function get(sub: string | null) {
  return app.inject({
    method: 'GET',
    url: '/v1/challenges',
    headers: sub ? { authorization: `Bearer ${await sign(sub)}` } : {},
  });
}

test('GET /v1/challenges without a token gets 401', async () => {
  assert.equal((await get(null)).statusCode, 401);
});

test('GET /v1/challenges returns period, progress, target and completed for the caller', async () => {
  const res = await get(database.userA);
  assert.equal(res.statusCode, 200, res.body);
  const { challenges } = challengesResponseSchema.parse(res.json());
  const wk = challenges.find((c) => c.key === 'wk');
  assert.ok(wk);
  assert.equal(wk.kind, 'weekly');
  assert.equal(wk.progress, 2);
  assert.equal(wk.target, 2);
  assert.equal(wk.completed, true);
  assert.match(wk.periodStart, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(wk.periodEnd > wk.periodStart);
});

test('GET /v1/challenges never shows another learner progress', async () => {
  const { challenges } = challengesResponseSchema.parse(
    (await get(database.userB)).json(),
  );
  const wk = challenges.find((c) => c.key === 'wk');
  assert.equal(wk?.progress, 0);
  assert.equal(wk?.completed, false);
});

test('GET /v1/challenges is read-only: no POST route', async () => {
  const res = await app.inject({
    method: 'POST',
    url: '/v1/challenges',
    headers: { authorization: `Bearer ${await sign(database.userA)}` },
  });
  assert.equal(res.statusCode, 404);
});
