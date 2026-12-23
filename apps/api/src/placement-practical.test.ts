// #117 Part 117a (spec .abdy/jobs/117/spec2.md §4.4, AC14-AC17). Store:
// createPlacementPracticalStore(db) from @elzero/database, passed to createApp
// as `placementPractical`. Routes (all require a verified token):
//   GET  /v1/placement/attempts/:id/practical          learner (owner), 404 otherwise
//   POST /v1/placement/attempts/:id/practical          learner, { answers: [{ questionKey, text }] }
//   GET  /v1/placement-reviews                         reviewer queue
//   POST /v1/placement-reviews/:attemptId/claim        reviewer
//   POST /v1/placement-reviews/:attemptId/release      the claimer
//   GET  /v1/placement-reviews/:attemptId              the claimer
//   POST /v1/placement-reviews/:attemptId/finalize     the claimer, { criteria, feedback }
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
import * as databaseModule from '@elzero/database';
import * as sharedModule from '@elzero/shared';
import { createTestDatabase } from '@elzero/database/testing';
import { createApp, type AppOptions } from './app.js';

const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
let privateKey: CryptoKey;
let auth: AppOptions['auth'];
let database: Awaited<ReturnType<typeof createTestDatabase>>;
let app: ReturnType<typeof createApp>;
const lines: string[] = [];
const criteria = [
  'main-contains-form',
  'label-targets-email',
  'button-submits',
];
const all = (met: number) => ({
  'pp-practical': Object.fromEntries(criteria.map((k, i) => [k, i < met])),
});
const secretAnswer = '<main>answer-text-7f3a</main>';
const secretFeedback = 'feedback-text-9c2e';

type Schema = { safeParse(v: unknown): { success: boolean } };
const schema = (name: string) => {
  const found = (sharedModule as Record<string, unknown>)[name];
  assert.ok(found, `${name} is exported from @elzero/shared`);
  return found as Schema;
};
const valid = (name: string, body: unknown) =>
  assert.equal(
    schema(name).safeParse(body).success,
    true,
    `${name}: ${JSON.stringify(body)}`,
  );
const practicalStore = (db: unknown) => {
  const create = (databaseModule as Record<string, unknown>)
    .createPlacementPracticalStore as ((db: unknown) => unknown) | undefined;
  assert.ok(create, 'createPlacementPracticalStore is exported');
  return create(db);
};

before(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: 'ES256' };
  auth = { issuer, keys: createLocalJWKSet({ keys: [jwk] }) };
  database = await createTestDatabase();
  const rubric = JSON.stringify(
    criteria.map((key) => ({ key, observation: `Check ${key}.` })),
  );
  await database.client.exec(`
    insert into placement_private.assessment_revisions (assessment_key, revision, skill_scope) values
      ('pp-html', 1, '{"inventory":{"trackKey":"front-end","courseKey":"html"},"skills":[{"key":"s"}]}'),
      ('pp-css', 1, '{"inventory":{"trackKey":"front-end","courseKey":"css"},"skills":[{"key":"s"}]}');
    insert into placement_private.question_revisions
      (question_key, revision, kind, skill_keys, prompt, expected_answer, rubric) values
      ('pp-theory', 1, 'theory', '{s}', 'Theory?', 'main', null),
      ('pp-practical', 1, 'practical', '{s}', 'Write a form inside main.', null, '${rubric}'),
      ('pp-css-theory', 1, 'theory', '{s}', 'Colour?', 'color', null);
    insert into placement_private.assessment_questions
      (assessment_key, assessment_revision, position, question_key, question_revision) values
      ('pp-html', 1, 1, 'pp-theory', 1), ('pp-html', 1, 2, 'pp-practical', 1),
      ('pp-css', 1, 1, 'pp-css-theory', 1);
    update placement_private.assessment_revisions set review_state = 'reviewed';
  `);
  app = createApp({
    auth,
    placementPractical: practicalStore(database.db),
    logStream: { write: (line: string) => void lines.push(line) },
  } as AppOptions);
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
  method: 'GET' | 'POST',
  sub: string | null,
  url: string,
  body?: unknown,
  target = app,
) {
  return target.inject({
    method,
    url,
    headers: sub ? { authorization: `Bearer ${await sign(sub)}` } : {},
    ...(body !== undefined && { payload: body as object }),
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
async function attempt(learner: string, key = 'pp-html', submitted = true) {
  const { rows } = await database.client.query<{ id: string }>(
    `insert into public.placement_attempts
      (user_id, assessment_key, assessment_revision, config_version)
     values ($1, $2, 1, 1) returning id`,
    [learner, key],
  );
  if (submitted)
    await database.client.query(
      'update public.placement_attempts set theory_score = 90, submitted_at = now() where id = $1',
      [rows[0].id],
    );
  return rows[0].id;
}
const practical = (id: string) => `/v1/placement/attempts/${id}/practical`;
const review = (id: string, tail = '') => `/v1/placement-reviews/${id}${tail}`;
const body = (text = secretAnswer) => ({
  answers: [{ questionKey: 'pp-practical', text }],
});
async function sent() {
  const learner = await user();
  const id = await attempt(learner);
  const res = await call('POST', learner, practical(id), body());
  assert.equal(res.statusCode, 201, res.body);
  return { learner, id };
}
const privateNoStore = (res: { headers: Record<string, unknown> }) =>
  assert.equal(res.headers['cache-control'], 'private, no-store');
const code = (res: { body: string }) => JSON.parse(res.body).code as string;

test('AC15: without a token every route is 401', async () => {
  const id = randomUUID();
  for (const [method, url] of [
    ['GET', practical(id)],
    ['POST', practical(id)],
    ['GET', '/v1/placement-reviews'],
    ['POST', review(id, '/claim')],
    ['POST', review(id, '/release')],
    ['GET', review(id)],
    ['POST', review(id, '/finalize')],
  ] as const)
    assert.equal(
      (await call(method, null, url, method === 'POST' ? {} : undefined))
        .statusCode,
      401,
      `${method} ${url}`,
    );
});

test('AC15: without the store every route is 503', async () => {
  const bare = createApp({ auth, logStream: { write: () => undefined } });
  try {
    const learner = await user(true);
    const id = randomUUID();
    for (const [method, url, payload] of [
      ['GET', practical(id), undefined],
      ['POST', practical(id), body()],
      ['GET', '/v1/placement-reviews', undefined],
      ['POST', review(id, '/claim'), undefined],
      ['GET', review(id), undefined],
      ['POST', review(id, '/finalize'), { criteria: all(3), feedback: null }],
    ] as const) {
      const res = await call(method, learner, url, payload, bare);
      assert.equal(res.statusCode, 503, `${method} ${url}`);
    }
  } finally {
    await bare.close();
  }
});

test('AC15 AC16: the learner reads the practical part of their own attempt; others get 404', async () => {
  const learner = await user();
  const id = await attempt(learner);
  const res = await call('GET', learner, practical(id));
  assert.equal(res.statusCode, 200, res.body);
  privateNoStore(res);
  const view = JSON.parse(res.body);
  valid('placementPracticalResponseSchema', view);
  assert.deepEqual(view, {
    questions: [
      { questionKey: 'pp-practical', prompt: 'Write a form inside main.' },
    ],
    submitted: false,
    review: null,
  });
  assert.ok(!res.body.includes('observation'), 'no rubric');
  const other = await call('GET', await user(), practical(id));
  assert.equal(other.statusCode, 404);
  assert.equal(code(other), 'placement_attempt_not_found');
  assert.equal(
    (await call('GET', learner, practical('not-a-uuid'))).statusCode,
    404,
  );
});

test('AC15: submit answers 201 once, then 409 practical_not_open; the state is waiting with a due date', async () => {
  const { learner, id } = await sent();
  const again = await call('POST', learner, practical(id), body('again'));
  assert.equal(again.statusCode, 409);
  assert.equal(code(again), 'practical_not_open');
  const res = await call('GET', learner, practical(id));
  const view = JSON.parse(res.body);
  valid('placementPracticalResponseSchema', view);
  assert.equal(view.submitted, true);
  assert.equal(view.review.state, 'review_needed');
  assert.equal(view.review.feedback, null);
  assert.ok(Date.parse(view.review.dueAt) > Date.now() + 71 * 3600 * 1000);
});

test('AC15: submit refusals: 400 invalid, 404 other learner, 409 not open, 409 unavailable', async () => {
  const learner = await user();
  const id = await attempt(learner);
  for (const payload of [
    {},
    { answers: [] },
    { answers: [{ questionKey: 'pp-practical', text: '' }] },
    { answers: [{ questionKey: 'pp-practical', text: 'a'.repeat(20001) }] },
    { answers: [{ questionKey: 'pp-practical', text: 'a', extra: true }] },
    { answers: [{ questionKey: 'pp-theory', text: 'main' }] },
    { answers: [{ questionKey: 'pp-practical', text: '   ' }] },
  ]) {
    const res = await call('POST', learner, practical(id), payload);
    assert.equal(res.statusCode, 400, JSON.stringify(payload));
    assert.equal(code(res), 'invalid_request');
    assert.ok(!res.body.includes('a'.repeat(50)), 'input is never echoed');
  }
  const malformed = await app.inject({
    method: 'POST',
    url: practical(id),
    headers: {
      authorization: `Bearer ${await sign(learner)}`,
      'content-type': 'application/json',
    },
    payload: '{not json',
  });
  assert.equal(malformed.statusCode, 400);
  const foreign = await call('POST', await user(), practical(id), body());
  assert.equal(foreign.statusCode, 404);
  assert.equal(code(foreign), 'placement_attempt_not_found');
  const open = await attempt(learner, 'pp-html', false);
  const notOpen = await call('POST', learner, practical(open), body());
  assert.equal(notOpen.statusCode, 409);
  assert.equal(code(notOpen), 'practical_not_open');
  const cssLearner = await user();
  const css = await attempt(cssLearner, 'pp-css');
  const unavailable = await call('POST', cssLearner, practical(css), {
    answers: [{ questionKey: 'pp-css-theory', text: 'color' }],
  });
  assert.equal(unavailable.statusCode, 409);
  assert.equal(code(unavailable), 'practical_unavailable');
});

test('AC15 AC16: the reviewer queue, claim, detail, release and finalize; bodies pass their schemas and carry no learner id', async () => {
  const { learner, id } = await sent();
  const actor = await user(true);
  const queue = await call('GET', actor, '/v1/placement-reviews');
  assert.equal(queue.statusCode, 200, queue.body);
  privateNoStore(queue);
  valid('placementReviewQueueSchema', JSON.parse(queue.body));
  assert.ok(queue.body.includes(id));
  assert.ok(!queue.body.includes(learner), 'no learner id in the queue');
  assert.ok(!queue.body.includes(secretAnswer), 'no answer in the queue');

  assert.equal((await call('GET', actor, review(id))).statusCode, 403);
  const claim = await call('POST', actor, review(id, '/claim'));
  assert.equal(claim.statusCode, 200, claim.body);
  privateNoStore(claim);
  assert.deepEqual(JSON.parse(claim.body), { state: 'claimed' });
  valid('placementReviewStateResponseSchema', JSON.parse(claim.body));

  const detail = await call('GET', actor, review(id));
  assert.equal(detail.statusCode, 200, detail.body);
  privateNoStore(detail);
  const parsed = JSON.parse(detail.body);
  valid('placementReviewDetailSchema', parsed);
  assert.equal(parsed.questions[0].answer, secretAnswer);
  assert.equal(parsed.questions[0].rubric.length, 3);
  assert.ok(!detail.body.includes(learner), 'no learner id in the detail');

  const release = await call('POST', actor, review(id, '/release'));
  assert.equal(release.statusCode, 200);
  assert.deepEqual(JSON.parse(release.body), { state: 'review_needed' });
  assert.equal(
    (await call('POST', actor, review(id, '/claim'))).statusCode,
    200,
  );

  const finalize = await call('POST', actor, review(id, '/finalize'), {
    criteria: all(3),
    feedback: secretFeedback,
  });
  assert.equal(finalize.statusCode, 200, finalize.body);
  privateNoStore(finalize);
  assert.deepEqual(JSON.parse(finalize.body), { verdict: 'pass' });
  valid('placementReviewVerdictResponseSchema', JSON.parse(finalize.body));
  for (const banned of [learner, 'userId', 'stageKey', 'streak'])
    assert.ok(!finalize.body.includes(banned), `finalize leaks ${banned}`);

  const view = await call('GET', learner, practical(id));
  const learnerView = JSON.parse(view.body);
  valid('placementPracticalResponseSchema', learnerView);
  assert.equal(learnerView.review.state, 'finalized');
  assert.equal(learnerView.review.feedback, secretFeedback);
  assert.ok(!view.body.includes(actor), 'no reviewer id for the learner');
  const again = await call('POST', actor, review(id, '/finalize'), {
    criteria: all(3),
    feedback: null,
  });
  assert.equal(again.statusCode, 409);
  assert.equal(code(again), 'review_conflict');
});

test('AC15 AC16: reviewer refusals: 403 non-reviewer and own attempt, 404 unknown, 409 claimed by another, 400 bad criteria', async () => {
  const { learner, id } = await sent();
  const outsider = await user();
  for (const [method, url, payload] of [
    ['GET', '/v1/placement-reviews', undefined],
    ['POST', review(id, '/claim'), undefined],
    ['POST', review(id, '/release'), undefined],
    ['GET', review(id), undefined],
    ['POST', review(id, '/finalize'), { criteria: all(3), feedback: null }],
  ] as const) {
    const res = await call(method, outsider, url, payload);
    assert.equal(res.statusCode, 403, `${method} ${url}`);
    assert.equal(code(res), 'review_forbidden');
  }
  await database.client.query(
    'select manual_review_private.set_reviewer($1, true)',
    [learner],
  );
  assert.equal(
    (await call('POST', learner, review(id, '/claim'))).statusCode,
    403,
    'own attempt',
  );
  const actor = await user(true);
  const unknown = await call('POST', actor, review(randomUUID(), '/claim'));
  assert.equal(unknown.statusCode, 404);
  assert.equal(code(unknown), 'review_not_found');
  assert.equal(
    (await call('POST', actor, review('not-a-uuid', '/claim'))).statusCode,
    404,
  );
  assert.equal(
    (await call('POST', actor, review(id, '/claim'))).statusCode,
    200,
  );
  const second = await call('POST', await user(true), review(id, '/claim'));
  assert.equal(second.statusCode, 409);
  assert.equal(code(second), 'review_conflict');
  for (const payload of [
    { criteria: all(3) },
    { criteria: all(3), feedback: 'a'.repeat(10001) },
    {
      criteria: { 'pp-practical': { 'main-contains-form': 'yes' } },
      feedback: null,
    },
    {
      criteria: { 'pp-practical': { 'main-contains-form': true } },
      feedback: null,
    },
    { criteria: all(3), feedback: null, score: 100 },
  ]) {
    const res = await call('POST', actor, review(id, '/finalize'), payload);
    assert.equal(res.statusCode, 400, JSON.stringify(payload));
    assert.equal(code(res), 'invalid_request');
  }
  assert.equal(
    (
      await call('POST', actor, review(id, '/finalize'), {
        criteria: all(2),
        feedback: null,
      })
    ).statusCode,
    200,
  );
});

test('AC16: log lines name no attempt, learner or reviewer id, no answer and no feedback', async () => {
  const before = lines.length;
  const { learner, id } = await sent();
  const actor = await user(true);
  await call('GET', learner, practical(id));
  await call('GET', actor, '/v1/placement-reviews');
  await call('POST', actor, review(id, '/claim'));
  await call('GET', actor, review(id));
  await call('POST', actor, review(id, '/finalize'), {
    criteria: all(3),
    feedback: secretFeedback,
  });
  const logged = lines.slice(before).join('\n');
  assert.ok(logged.length > 0, 'request lines are logged');
  for (const banned of [id, learner, actor, secretAnswer, secretFeedback])
    assert.ok(!logged.includes(banned), `log leaks ${banned}`);
  assert.match(logged, /\/v1\/placement\/attempts\/:id\/practical/);
  assert.match(logged, /\/v1\/placement-reviews\/:id/);
});

test('AC14: a pass whose streak write fails still answers 200 with the verdict and logs one streak_record_failed line without ids', async () => {
  const captured: string[] = [];
  const logged = createApp({
    auth,
    placementPractical: practicalStore(database.db),
    logStream: { write: (line: string) => void captured.push(line) },
  } as AppOptions);
  const fn =
    'streak_private.record_activity(uuid,text,text,timestamptz,text,integer,integer)';
  try {
    const { learner, id } = await sent();
    const actor = await user(true);
    assert.equal(
      (await call('POST', actor, review(id, '/claim'), undefined, logged))
        .statusCode,
      200,
    );
    await database.client.exec(
      `alter function ${fn} rename to record_activity_off`,
    );
    let res;
    try {
      res = await call(
        'POST',
        actor,
        review(id, '/finalize'),
        { criteria: all(3), feedback: null },
        logged,
      );
    } finally {
      await database.client.exec(
        'alter function streak_private.record_activity_off(uuid,text,text,timestamptz,text,integer,integer) rename to record_activity',
      );
    }
    assert.equal(res.statusCode, 200, res.body);
    assert.deepEqual(JSON.parse(res.body), { verdict: 'pass' });
    const failures = captured.filter((line) =>
      line.includes('"category":"streak_record_failed"'),
    );
    assert.equal(failures.length, 1, captured.join('\n'));
    for (const banned of [id, learner, actor])
      assert.ok(!failures[0].includes(banned), `streak line leaks ${banned}`);
    const results = await database.client.query<{ verdict: string }>(
      'select verdict from public.placement_results where attempt_id = $1',
      [id],
    );
    assert.deepEqual(results.rows, [{ verdict: 'pass' }]);
  } finally {
    await logged.close();
  }
});

test('AC17: learner submits share the placement limit (10 a minute); reviewer writes have the review limit (30 a minute)', async () => {
  const learner = await user();
  const id = await attempt(learner, 'pp-html', false);
  const statuses: number[] = [];
  for (let i = 0; i < 11; i++)
    statuses.push(
      (await call('POST', learner, practical(id), body())).statusCode,
    );
  assert.deepEqual(statuses.slice(0, 10), Array(10).fill(409));
  assert.equal(statuses[10], 429);
  const limited = await call('POST', learner, practical(id), body());
  assert.equal(limited.statusCode, 429);
  assert.ok(limited.headers['retry-after']);
  const actor = await user(true);
  const target = randomUUID();
  const codes: number[] = [];
  for (let i = 0; i < 31; i++)
    codes.push(
      (await call('POST', actor, review(target, '/claim'))).statusCode,
    );
  assert.deepEqual(codes.slice(0, 30), Array(30).fill(404));
  assert.equal(codes[30], 429);
  assert.equal(
    (await call('GET', actor, '/v1/placement-reviews')).statusCode,
    200,
    'reads are not limited',
  );
});

// Round 3: PostgreSQL text and jsonb cannot hold NUL, and an unpaired UTF-16
// surrogate cannot survive UTF-8, so the schemas refuse both as invalid input
// (400), never a store failure (500).
const unstorable = [
  ['<main>a\u0000b</main>', 'NUL'],
  ['<main>a\uD800</main>', 'lone high surrogate'],
  ['<main>\uDC00a</main>', 'lone low surrogate'],
] as const;

test('AC15 round 3: an answer with NUL or an unpaired surrogate is 400 invalid_request with paths and codes only; nothing is stored', async () => {
  const learner = await user();
  const id = await attempt(learner);
  for (const [text, why] of unstorable) {
    const res = await call('POST', learner, practical(id), body(text));
    assert.equal(res.statusCode, 400, `${why}: ${res.body}`);
    const problem = JSON.parse(res.body);
    assert.equal(problem.code, 'invalid_request');
    assert.deepEqual(problem.details, [
      { path: 'body.answers.0.text', code: 'custom' },
    ]);
    assert.ok(!res.body.includes('<main>'), 'input is never echoed');
  }
  const view = JSON.parse((await call('GET', learner, practical(id))).body);
  assert.equal(view.submitted, false, 'nothing is stored');
  assert.equal(view.review, null);
  const { rows } = await database.client.query(
    'select 1 from public.placement_practical_reviews where attempt_id = $1',
    [id],
  );
  assert.equal(rows.length, 0, 'no review row');
  const ok = await call('POST', learner, practical(id), body());
  assert.equal(ok.statusCode, 201, 'the attempt still takes a valid answer');
});

test('AC15 round 3: feedback with NUL or an unpaired surrogate is 400 invalid_request; the review stays claimed', async () => {
  const { id } = await sent();
  const actor = await user(true);
  assert.equal(
    (await call('POST', actor, review(id, '/claim'))).statusCode,
    200,
  );
  for (const [feedback, why] of unstorable) {
    const res = await call('POST', actor, review(id, '/finalize'), {
      criteria: all(3),
      feedback,
    });
    assert.equal(res.statusCode, 400, `${why}: ${res.body}`);
    const problem = JSON.parse(res.body);
    assert.equal(problem.code, 'invalid_request');
    assert.deepEqual(problem.details, [
      { path: 'body.feedback', code: 'custom' },
    ]);
    assert.ok(!res.body.includes('<main>'), 'input is never echoed');
  }
  const queue = JSON.parse(
    (await call('GET', actor, '/v1/placement-reviews')).body,
  );
  const entry = queue.reviews.find(
    (r: { attemptId: string }) => r.attemptId === id,
  );
  assert.equal(entry.state, 'claimed');
  assert.equal(entry.claimedByMe, true);
  assert.equal((await call('GET', actor, review(id))).statusCode, 200);
  const done = await call('POST', actor, review(id, '/finalize'), {
    criteria: all(3),
    feedback: 'ok',
  });
  assert.equal(done.statusCode, 200, 'the claim still takes a valid verdict');
});
