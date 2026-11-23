import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createProgressStore } from '@elzero/database';
import { createTestDatabase } from '@elzero/database/testing';
import { progressResponseSchema } from '@elzero/shared';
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
  const { client, userA } = database;
  const id = async (text: string, params: unknown[]) =>
    (await client.query<{ id: string }>(text, params)).rows[0].id;
  const track = await id(
    "insert into public.tracks (key) values ('front-end') returning id",
    [],
  );
  const version = await id(
    "insert into public.content_versions (track_id, label) values ($1, 'v') returning id",
    [track],
  );
  const stage = await id(
    `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
      values ($1, 'css', 1, 'css') returning id`,
    [version],
  );
  await client.query(
    "insert into public.stage_classifications values ($1, $2, 'main')",
    [stage, version],
  );
  const items: string[] = [];
  for (const [index, kind] of ['lesson', 'lesson', 'assignment'].entries())
    items.push(
      await id(
        `insert into public.content_items
          (stage_version_id, content_version_id, item_key, kind, position, title_en)
          values ($1, $2, $3, $4, $5, $3) returning id`,
        [stage, version, `css.item-${index}`, kind, index + 1],
      ),
    );
  await client.query(
    "update public.content_versions set status = 'published' where id = $1",
    [version],
  );
  // Only user A has records: one lesson and one assignment attempt.
  await client.query(
    `insert into public.lesson_progress (user_id, content_version_id, content_item_id,
      stage_version_id, evidence_source, verification_status)
      values ($1, $2, $3, $4, 'self_report', 'unverified')`,
    [userA, version, items[0], stage],
  );
  await client.query(
    `insert into public.assignment_submissions (user_id, content_version_id, content_item_id,
      stage_version_id, status, evidence_source, verification_status, github_url)
      values ($1, $2, $3, $4, 'submitted', 'github_url', 'unverified',
        'https://github.com/learner/work')`,
    [userA, version, items[2], stage],
  );
  app = createApp({ auth, progress: createProgressStore(database.db) });
  await client.exec('set session authorization elzero_api');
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

async function get(sub: string | null, query = '', target = app) {
  return target.inject({
    method: 'GET',
    url: `/v1/progress${query}`,
    headers: sub ? { authorization: `Bearer ${await sign(sub)}` } : {},
  });
}

test('a request without a token gets 401', async () => {
  const response = await get(null);
  assert.equal(response.statusCode, 401);
  assert.equal(response.json().code, 'unauthorized');
});

test('without a store the route answers 503', async () => {
  const bare = createApp({ auth });
  try {
    const response = await get(database.userA, '', bare);
    assert.equal(response.statusCode, 503);
    assert.equal(response.json().code, 'service_unavailable');
  } finally {
    await bare.close();
  }
});

test('each learner sees only their own counts', async () => {
  const a = await get(database.userA);
  assert.equal(a.statusCode, 200, a.body);
  const progress = progressResponseSchema.parse(a.json());
  assert.equal(progress.completion.core?.completed, 2);
  assert.equal(progress.completion.core?.required, 3);
  assert.equal(progress.evidence.bySource.selfReport, 1);
  assert.equal(progress.evidence.bySource.githubUrl, 1);

  const b = await get(database.userB);
  assert.equal(b.statusCode, 200, b.body);
  const other = progressResponseSchema.parse(b.json());
  assert.equal(other.completion.full.completed, 0);
  assert.equal(other.completion.full.required, 3);
  assert.deepEqual(other.evidence.bySource, { selfReport: 0, githubUrl: 0 });
});

test('a learner with no records gets zero completions and nothing verified', async () => {
  const response = await get(database.userB);
  const body = progressResponseSchema.parse(response.json());
  for (const track of [body.completion.core, body.completion.full]) {
    assert.equal(track?.completed, 0);
    assert.equal(track?.lessons.completed, 0);
    assert.equal(track?.assignments.completed, 0);
    assert.equal(track?.quizzes.completed, 0);
  }
  assert.equal(body.evidence.byVerification.verified, 0);
});

test('a userId in the query string has no effect', async () => {
  const plain = await get(database.userB);
  const forged = await get(
    database.userB,
    `?userId=${database.userA}&sub=${database.userA}`,
  );
  assert.equal(forged.statusCode, 200);
  assert.deepEqual(forged.json(), plain.json());
  assert.equal(forged.json().completion.full.completed, 0);
});

test('the body contains no UUIDs and validates against the contract', async () => {
  const response = await get(database.userA);
  assert.equal(
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(
      response.body,
    ),
    false,
  );
  assert.equal(progressResponseSchema.safeParse(response.json()).success, true);
});
