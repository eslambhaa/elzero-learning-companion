// API contract for B021. Store: createManualReviewStore(db) from @elzero/database,
// passed to createApp as `manualReviews`. Routes (all require auth):
//   GET  /v1/manual-reviews/:id          learner view (owner only, else 404)
//   POST /v1/manual-reviews/:id/appeal   learner appeal (409 conflict)
//   POST /v1/manual-reviews/:id/claim    reviewer, 403 if not reviewer/own/same appeal reviewer
//   PUT  /v1/manual-reviews/:id/scores   reviewer, body { scores, feedback }
//   POST /v1/manual-reviews/:id/finalize reviewer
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
import { createManualReviewStore } from '@elzero/database';
import { manualReviewReviewerSchema } from '@elzero/shared';
import { createTestDatabase } from '@elzero/database/testing';
import { createApp, type AppOptions } from './app.js';

const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
let privateKey: CryptoKey;
let auth: AppOptions['auth'];
let database: Awaited<ReturnType<typeof createTestDatabase>>;
let app: ReturnType<typeof createApp>;
let stage: string;
let version: string;
let seq = 0;
const scores = {
  correctness: 35,
  structure_semantics: 20,
  styling_responsive: 15,
  code_quality: 10,
};

before(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: 'ES256' };
  auth = { issuer, keys: createLocalJWKSet({ keys: [jwk] }) };
  database = await createTestDatabase();
  const c = database.client;
  const id = async (s: string, p: unknown[]) =>
    (await c.query<{ id: string }>(s, p)).rows[0].id;
  const track = await id(
    'insert into public.tracks (key) values ($1) returning id',
    ['t'],
  );
  version = await id(
    'insert into public.content_versions (track_id, label) values ($1, $2) returning id',
    [track, 'v'],
  );
  stage = await id(
    `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
     values ($1, 'base', 1, 'base') returning id`,
    [version],
  );
  app = createApp({
    auth,
    manualReviews: createManualReviewStore(database.db),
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
async function call(
  method: 'GET' | 'POST' | 'PUT',
  sub: string | null,
  url: string,
  body?: object,
) {
  return app.inject({
    method,
    url,
    headers: sub ? { authorization: `Bearer ${await sign(sub)}` } : {},
    ...(body !== undefined && { payload: body }),
  });
}
async function user(reviewer = false) {
  const id = randomUUID();
  await database.client.query('insert into auth.users (id) values ($1)', [id]);
  if (reviewer)
    await database.client.query(
      'select manual_review_private.set_reviewer($1, true)',
      [id],
    );
  return id;
}
async function review(owner: string) {
  return (await reviewOf(owner)).id;
}
// Also returns the submission id (#118 streak tests).
async function reviewOf(owner: string) {
  const key = `task.${++seq}`;
  const c = database.client;
  const item = (
    await c.query<{ id: string }>(
      `insert into public.content_items (stage_version_id, content_version_id, item_key, kind, position, title_en)
     values ($1, $2, $3, 'assignment', $4, $3) returning id`,
      [stage, version, key, seq],
    )
  ).rows[0].id;
  const sub = (
    await c.query<{ id: string }>(
      `insert into public.assignment_submissions (user_id, content_version_id, content_item_id, stage_version_id,
      status, evidence_source, verification_status, github_url)
     values ($1, $2, $3, $4, 'submitted', 'github_url', 'unverified', 'https://github.com/o/r') returning id`,
      [owner, version, item, stage],
    )
  ).rows[0].id;
  const id = (
    await c.query<{ id: string }>(
      `select (manual_review_private.open_review($1, 'project_submission')->>'id') as id`,
      [sub],
    )
  ).rows[0].id;
  return { id, sub };
}
const path = (id: string, tail = '') => `/v1/manual-reviews/${id}${tail}`;

test('AC3: unauthenticated is 401; a non-reviewer gets 403 on claim, scores and finalize', async () => {
  const learner = await user();
  const id = await review(learner);
  assert.equal((await call('POST', null, path(id, '/claim'))).statusCode, 401);
  const nobody = await user();
  assert.equal(
    (await call('POST', nobody, path(id, '/claim'))).statusCode,
    403,
  );
  assert.equal(
    (await call('PUT', nobody, path(id, '/scores'), { scores, feedback: 'x' }))
      .statusCode,
    403,
  );
  assert.equal(
    (await call('POST', nobody, path(id, '/finalize'))).statusCode,
    403,
  );
});

test('AC3: a reviewer cannot claim their own submission (403)', async () => {
  const reviewer = await user(true);
  const id = await review(reviewer);
  assert.equal(
    (await call('POST', reviewer, path(id, '/claim'))).statusCode,
    403,
  );
});

test('AC4/AC6: full flow; learner sees only state until finalized', async () => {
  const learner = await user();
  const reviewer = await user(true);
  const id = await review(learner);
  assert.equal(
    (await call('POST', reviewer, path(id, '/claim'))).statusCode,
    200,
  );
  assert.equal(
    (
      await call('PUT', reviewer, path(id, '/scores'), {
        scores,
        feedback: 'secret',
      })
    ).statusCode,
    200,
  );
  const early = await call('GET', learner, path(id));
  assert.equal(early.statusCode, 200);
  assert.equal(early.json().state, 'audit');
  assert.ok(!early.body.includes('secret'));
  assert.equal(
    (await call('POST', reviewer, path(id, '/finalize'))).statusCode,
    200,
  );
  const done = (await call('GET', learner, path(id))).json();
  assert.equal(done.total, 80);
  assert.equal(done.verdict, 'pass');
  assert.equal(done.feedback, 'secret');
});

test('AC6: another learner gets 404', async () => {
  const id = await review(await user());
  assert.equal((await call('GET', await user(), path(id))).statusCode, 404);
});

test('AC7/AC8: appeal 409 rules and a different reviewer for the appeal', async () => {
  const learner = await user();
  const first = await user(true);
  const second = await user(true);
  const id = await review(learner);
  assert.equal(
    (await call('POST', learner, path(id, '/appeal'))).statusCode,
    409,
  );
  await call('POST', first, path(id, '/claim'));
  await call('PUT', first, path(id, '/scores'), { scores, feedback: 'ok' });
  await call('POST', first, path(id, '/finalize'));
  const appeal = await call('POST', learner, path(id, '/appeal'));
  assert.equal(appeal.statusCode, 201);
  assert.equal(
    (await call('POST', learner, path(id, '/appeal'))).statusCode,
    409,
  );
  const appealId = appeal.json().id;
  assert.equal(
    (await call('POST', first, path(appealId, '/claim'))).statusCode,
    403,
  );
  assert.equal(
    (await call('POST', second, path(appealId, '/claim'))).statusCode,
    200,
  );
});

// #118 (118a): a passed finalize records a streak day without changing the
// response; a failed streak record is logged by category only.
const streakCount = async (learner: string) =>
  (
    await database.client.query<{ n: number }>(
      'select count(*)::int as n from public.streak_days where user_id = $1',
      [learner],
    )
  ).rows[0].n;
async function claimAndScore(
  target: ReturnType<typeof createApp>,
  actor: string,
  id: string,
) {
  const send = async (method: 'POST' | 'PUT', url: string, body?: object) =>
    target.inject({
      method,
      url,
      headers: { authorization: `Bearer ${await sign(actor)}` },
      ...(body !== undefined && { payload: body }),
    });
  assert.equal((await send('POST', path(id, '/claim'))).statusCode, 200);
  assert.equal(
    (await send('PUT', path(id, '/scores'), { scores, feedback: 'ok' }))
      .statusCode,
    200,
  );
  return () => send('POST', path(id, '/finalize'));
}

test('#118 AC10: a passed finalize keeps its body and records one streak day', async () => {
  const learner = await user();
  const reviewer = await user(true);
  const { id, sub } = await reviewOf(learner);
  const finalize = await claimAndScore(app, reviewer, id);
  const res = await finalize();
  assert.equal(res.statusCode, 200, res.body);
  const body = manualReviewReviewerSchema.parse(res.json());
  assert.equal(body.verdict, 'pass');
  for (const banned of [
    'user_id',
    'userId',
    'submission_id',
    'submissionId',
    'streak',
    learner,
    sub,
  ])
    assert.ok(!res.body.includes(banned), `body leaks ${banned}`);
  assert.equal(await streakCount(learner), 1);
});

test('#118 AC9: a failed streak record still answers 200 and logs one id-free line', async () => {
  const lines: string[] = [];
  const logged = createApp({
    auth,
    manualReviews: createManualReviewStore(database.db),
    logStream: { write: (line: string) => void lines.push(line) },
  });
  const learner = await user();
  const reviewer = await user(true);
  const { id, sub } = await reviewOf(learner);
  const fn =
    'streak_private.record_activity(uuid,text,text,timestamptz,text,integer,integer)';
  try {
    const finalize = await claimAndScore(logged, reviewer, id);
    await database.client.query(
      `alter function ${fn} rename to record_activity_off`,
    );
    let res: Awaited<ReturnType<typeof finalize>> | undefined;
    try {
      res = await finalize();
    } finally {
      await database.client.query(
        'alter function streak_private.record_activity_off(uuid,text,text,timestamptz,text,integer,integer) rename to record_activity',
      );
    }
    assert.ok(res);
    assert.equal(res.statusCode, 200, res.body);
    const body = manualReviewReviewerSchema.parse(res.json());
    assert.equal(body.verdict, 'pass');
    assert.ok(!res.body.includes('streak'));
    assert.equal(await streakCount(learner), 0);
    const failures = lines.filter((line) =>
      line.includes('"category":"streak_record_failed"'),
    );
    assert.equal(failures.length, 1, lines.join('\n'));
    for (const value of [id, learner, sub, reviewer])
      assert.ok(!failures[0].includes(value), 'log line leaks an id');
  } finally {
    await logged.close();
  }
});
