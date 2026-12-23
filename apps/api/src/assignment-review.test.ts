import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import {
  createAssignmentStore,
  createManualReviewStore,
  createReviewQueueStore,
} from '@elzero/database';
import { createTestDatabase } from '@elzero/database/testing';
import {
  gradingQueueResponseSchema,
  manualReviewLearnerSchema,
  submissionResponseSchema,
} from '@elzero/shared';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
} from 'jose';
import { createApp, type AppOptions } from './app.js';

// assignments-live (#41 part) AC2, AC5 and the API part of AC21:
// POST /v1/submissions records a link on an `unknown` stage (201) and refuses
// only a `locked` one (403 stage_locked); the route never emits
// stage_access_unknown. A new submission opens one assignment_submission
// review (migration 0036), which a reviewer sees in GET /v1/review-queue and
// the learner through GET /v1/manual-reviews/:id, unless the learner already
// has an unclaimed one for the same assignment (round 2): then the attempt is
// stored (201) and opens no second review. The docs say so.
//
// Stages: "css" is available, "locked" requires "css" and "absent" has no
// reviewed rule (unknown), as in submissions.test.ts.
const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
const url = 'https://github.com/owner/repo';
// Stage keys of the seeded stage that no course lists (an `unknown` stage).
const ABSENT_01 = 'absent.assignment-01';
const ABSENT_02 = 'absent.assignment-02';
let privateKey: CryptoKey;
let auth: AppOptions['auth'];
let database: Awaited<ReturnType<typeof createTestDatabase>>;
let app: ReturnType<typeof createApp>;
const logs: string[] = [];

const asApi = () =>
  database.client.exec('set session authorization elzero_api');
const asOwner = () =>
  database.client.exec('set session authorization postgres');
async function owner<T>(fn: () => Promise<T>) {
  await asOwner();
  try {
    return await fn();
  } finally {
    await asApi();
  }
}

before(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: 'ES256' };
  auth = { issuer, keys: createLocalJWKSet({ keys: [jwk] }) };
  database = await createTestDatabase();
  const { client } = database;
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
  const stages: Record<string, string> = {};
  for (const [index, stage] of ['css', 'locked', 'absent'].entries())
    stages[stage] = await id(
      `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
        values ($1, $2, $3, $2) returning id`,
      [version, stage, index + 1],
    );
  for (const stage of ['css', 'locked'])
    await client.query(
      "insert into public.stage_prerequisite_rules values ($1, $2, 'reviewed')",
      [version, stages[stage]],
    );
  await client.query(
    'insert into public.stage_prerequisites values ($1, $2, $3)',
    [version, stages.locked, stages.css],
  );
  for (const [index, [stage, key, kind]] of [
    ['css', 'css.assignment-01', 'assignment'],
    ['locked', 'locked.assignment-01', 'assignment'],
    ['absent', ABSENT_01, 'assignment'],
    ['absent', ABSENT_02, 'assignment'],
  ].entries())
    await client.query(
      `insert into public.content_items
        (stage_version_id, content_version_id, item_key, kind, position, title_en)
        values ($1, $2, $3, $4, $5, $6)`,
      [stages[stage], version, key, kind, index + 1, 'Assignment 1'],
    );
  await client.query(
    "update public.content_versions set status = 'published' where id = $1",
    [version],
  );
  app = createApp({
    auth,
    assignments: createAssignmentStore(database.db),
    manualReviews: createManualReviewStore(database.db),
    gradingQueue: createReviewQueueStore(database.db),
    logStream: { write: (line: string) => logs.push(line) },
  });
  await asApi();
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
async function post(
  sub: string,
  assignmentKey: string,
  key: string = randomUUID(),
) {
  return app.inject({
    method: 'POST',
    url: '/v1/submissions',
    headers: {
      authorization: `Bearer ${await sign(sub)}`,
      'idempotency-key': key,
    },
    payload: { assignmentKey, githubUrl: url },
  });
}
async function get(sub: string, path: string) {
  return app.inject({
    method: 'GET',
    url: path,
    headers: { authorization: `Bearer ${await sign(sub)}` },
  });
}
async function newUser() {
  const user = randomUUID();
  await owner(() =>
    database.client.query('insert into auth.users (id) values ($1)', [user]),
  );
  return user;
}
async function newReviewer() {
  const user = await newUser();
  await owner(() =>
    database.client.query(
      'select manual_review_private.set_reviewer($1, true)',
      [user],
    ),
  );
  return user;
}
async function count(table: string, userId: string) {
  return owner(async () => {
    const { rows } = await database.client.query<{ n: number }>(
      `select count(*)::int as n from ${table} where user_id = $1`,
      [userId],
    );
    return rows[0].n;
  });
}
async function reviewIds(userId: string) {
  return owner(async () => {
    const { rows } = await database.client.query<{ id: string }>(
      `select id from public.manual_reviews
        where user_id = $1 and reason = 'assignment_submission' order by created_at`,
      [userId],
    );
    return rows.map((r) => r.id);
  });
}

// --- AC2: the route -----------------------------------------------------------

test('AC2: 201 on an `unknown` stage, with a submitted, unverified submission', async () => {
  const user = await newUser();
  const response = await post(user, ABSENT_01);
  assert.equal(response.statusCode, 201, response.body);
  const { submission } = submissionResponseSchema.parse(response.json());
  assert.equal(submission.assignmentKey, ABSENT_01);
  assert.equal(submission.status, 'submitted');
  assert.equal(submission.evidenceSource, 'github_url');
  assert.equal(submission.verificationStatus, 'unverified');
  assert.equal(await count('public.assignment_submissions', user), 1);
  assert.doesNotMatch(response.body, /stage_access_unknown/);
  // No XP or streak from a submission.
  assert.equal(await count('public.xp_ledger', user), 0);
  assert.equal(await count('public.streak_days', user), 0);
});

test('AC2: 403 stage_locked is the only stage refusal, and it stores and opens nothing', async () => {
  const user = await newUser();
  const response = await post(user, 'locked.assignment-01');
  assert.equal(response.statusCode, 403, response.body);
  assert.equal(response.json().code, 'stage_locked');
  assert.equal(await count('public.assignment_submissions', user), 0);
  assert.equal(await count('public.manual_reviews', user), 0);
  assert.equal(await count('assignment_private.idempotency_keys', user), 0);
});

test('AC2: app.ts has no stage_access_unknown, and its comment says only a locked stage is refused', () => {
  const source = readFileSync(new URL('./app.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /stage_access_unknown/);
  assert.doesNotMatch(source, /case 'unknown':/);
  assert.match(
    source,
    /recorded unless the server finds the assignment's stage locked/,
  );
});

test("AC8: a replay returns 201 with the same submission and the learner's one review", async () => {
  const user = await newUser();
  const key = randomUUID();
  const first = await post(user, ABSENT_02, key);
  const again = await post(user, ABSENT_02, key);
  assert.equal(first.statusCode, 201, first.body);
  assert.equal(again.statusCode, 201, again.body);
  assert.deepEqual(again.json(), first.json());
  const ids = await reviewIds(user);
  assert.equal(ids.length, 1, 'one review per submission');
  // The learner reads it through the manual-review route.
  const view = await get(user, `/v1/manual-reviews/${ids[0]}`);
  assert.equal(view.statusCode, 200, view.body);
  const parsed = manualReviewLearnerSchema.parse(view.json());
  assert.equal(parsed.reason, 'assignment_submission');
  assert.equal(parsed.state, 'review_needed');
});

test('AC8 (round 2): resubmissions while the review is unclaimed answer 201 and open no second review; after a claim the next one opens a new review', async () => {
  const reviewer = await newReviewer();
  const learner = await newUser();
  const ids: string[] = [];
  for (let n = 0; n < 4; n++) {
    const response = await post(learner, ABSENT_02);
    assert.equal(response.statusCode, 201, response.body);
    ids.push(submissionResponseSchema.parse(response.json()).submission.id);
  }
  assert.equal(new Set(ids).size, 4, 'four stored attempts');
  assert.equal(await count('public.assignment_submissions', learner), 4);
  const [review, ...rest] = await reviewIds(learner);
  assert.ok(review);
  assert.deepEqual(rest, [], 'one review for the four attempts');
  const queue = gradingQueueResponseSchema.parse(
    (await get(reviewer, '/v1/review-queue')).json(),
  );
  assert.equal(
    queue.reviews.filter((r) => r.id === review).length,
    1,
    'listed once',
  );
  // Another assignment opens its own review.
  assert.equal((await post(learner, ABSENT_01)).statusCode, 201);
  assert.equal((await reviewIds(learner)).length, 2);
  // Once claimed, the next attempt on the first assignment opens a new one.
  const claim = await app.inject({
    method: 'POST',
    url: `/v1/manual-reviews/${review}/claim`,
    headers: { authorization: `Bearer ${await sign(reviewer)}` },
  });
  assert.equal(claim.statusCode, 200, claim.body);
  assert.equal((await post(learner, ABSENT_02)).statusCode, 201);
  const after = await reviewIds(learner);
  assert.equal(after.length, 3);
  assert.equal(after[0], review);
});

test('AC8: an open_review failure answers 500 internal_error and stores no submission', async () => {
  const user = await newUser();
  const fn = 'manual_review_private.open_review(uuid, text)';
  await owner(() =>
    database.client.query(`revoke execute on function ${fn} from elzero_api`),
  );
  let response;
  try {
    response = await post(user, ABSENT_01);
  } finally {
    await owner(() =>
      database.client.query(`grant execute on function ${fn} to elzero_api`),
    );
  }
  assert.equal(response.statusCode, 500, response.body);
  assert.equal(response.json().code, 'internal_error');
  assert.equal(await count('public.assignment_submissions', user), 0);
  assert.equal(await count('public.manual_reviews', user), 0);
});

test('AC21: the new review is in GET /v1/review-queue with its reason and assignment', async () => {
  const reviewer = await newReviewer();
  const learner = await newUser();
  const created = await post(learner, ABSENT_01);
  assert.equal(created.statusCode, 201, created.body);
  const [review] = await reviewIds(learner);
  const response = await get(reviewer, '/v1/review-queue');
  assert.equal(response.statusCode, 200, response.body);
  const queue = gradingQueueResponseSchema.parse(response.json());
  const row = queue.reviews.find((r) => r.id === review);
  assert.ok(row, 'listed');
  assert.equal(row.reason, 'assignment_submission');
  assert.equal(row.claim, 'none');
  assert.deepEqual(row.assignment, {
    key: ABSENT_01,
    titleAr: null,
    titleEn: 'Assignment 1',
  });
  // Rows never name the learner.
  assert.ok(!response.body.includes(learner));
});

// --- AC5: the docs --------------------------------------------------------------

const read = (relative: string) =>
  readFileSync(new URL(`../../../${relative}`, import.meta.url), 'utf8');
const paragraph = (text: string, start: string) => {
  const line = text.split('\n').find((l) => l.startsWith(start));
  assert.ok(line, start);
  return line;
};

test('AC5: README says a submission is refused only on a locked stage and earns nothing by itself', () => {
  const text = paragraph(read('README.md'), '`POST /v1/submissions`');
  assert.doesNotMatch(text, /stage_access_unknown/);
  assert.doesNotMatch(
    text,
    /refused unless the caller's stage access is `available`/,
  );
  assert.match(text, /refused only (on|when)[^.]*`locked`/i);
  assert.match(text, /`stage_locked`/);
  assert.match(
    text,
    /403 `stage_locked`[;,]/,
    'one 403 code in the error list',
  );
  assert.match(text, /no XP/i);
  assert.match(text, /no streak/i);
  assert.match(text, /no stage outcome/i);
});

test('AC5: docs/architecture.md says reads and submissions refuse only `locked`', () => {
  const text = read('docs/architecture.md');
  assert.ok(
    text.includes(
      'Reads and submissions refuse only `locked`; `unknown` is accepted as for lessons (#81b)',
    ),
  );
  assert.ok(!text.includes('submissions need `available`'));
});
