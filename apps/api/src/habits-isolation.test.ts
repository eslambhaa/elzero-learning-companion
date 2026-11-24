import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
} from 'jose';
import { createHabitsStore, createPreferenceStore } from '@elzero/database';
import { createTestDatabase } from '@elzero/database/testing';
import {
  etaResponseSchema,
  planResponseSchema,
  reviewQueueResponseSchema,
  weeklySummaryResponseSchema,
} from '@elzero/shared';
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
    habits: createHabitsStore(database.db),
    preferences: createPreferenceStore(database.db),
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
async function get(sub: string | null, url: string) {
  return app.inject({
    method: 'GET',
    url,
    headers: sub ? { authorization: `Bearer ${await sign(sub)}` } : {},
  });
}

const routes = [
  '/v1/habits/review-queue',
  '/v1/habits/eta',
  '/v1/habits/weekly-summary',
  '/v1/habits/plan',
];

test('AC7: every habits route requires auth', async () => {
  for (const url of routes)
    assert.equal((await get(null, url)).statusCode, 401, url);
});

test('AC1/AC7: a learner with no data gets Zod-valid empty/insufficient responses', async () => {
  const q = await get(database.userA, '/v1/habits/review-queue');
  assert.equal(q.statusCode, 200);
  assert.deepEqual(reviewQueueResponseSchema.parse(q.json()).items, []);
  const eta = await get(database.userA, '/v1/habits/eta');
  assert.equal(etaResponseSchema.parse(eta.json()).status, 'insufficient_data');
  const week = await get(database.userA, '/v1/habits/weekly-summary');
  assert.equal(
    weeklySummaryResponseSchema.safeParse(week.json()).success,
    true,
  );
  const plan = await get(database.userA, '/v1/habits/plan');
  assert.equal(planResponseSchema.safeParse(plan.json()).success, true);
});

test("AC1: another learner's id is refused or ignored, never returns their rows", async () => {
  const res = await get(
    database.userA,
    `/v1/habits/review-queue?userId=${database.userB}`,
  );
  if (res.statusCode === 200) {
    assert.deepEqual(res.json().items, []);
  } else {
    assert.ok([400, 403, 404].includes(res.statusCode));
  }
});

test('AC5/AC7: plan is read-only (no write verbs) and adds no review_queue table', async () => {
  const post = await app.inject({
    method: 'POST',
    url: '/v1/habits/plan',
    headers: { authorization: `Bearer ${await sign(database.userA)}` },
  });
  assert.ok([404, 405].includes(post.statusCode));
  const { rows } = await database.client.query(
    "select 1 from information_schema.tables where table_name = 'review_queue'",
  );
  assert.equal(rows.length, 0);
});
