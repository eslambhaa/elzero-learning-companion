import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, test } from 'node:test';
import * as databasePackage from '@elzero/database';
import {
  createAdminRoleStore,
  createManualReviewStore,
} from '@elzero/database';
import { createTestDatabase } from '@elzero/database/testing';
import * as shared from '@elzero/shared';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
} from 'jose';
import { createApp, type AppOptions } from './app.js';

// #37 (37b) AC10 (API part), AC12-AC14: the grading queue routes in
// apps/api/src/review-queue.ts, inside the authenticated /v1 plugin:
//   GET  /v1/review-queue
//   POST /v1/review-queue/checks/:jobId/start
//   GET  /v1/review-queue/reviews/:id
// Contract (beyond the spec): createApp takes `gradingQueue`, the store from
// createReviewQueueStore (queue(actor), startCheck(actor, jobId),
// reviewerView(actor, reviewId)), each returning { outcome: 'ok', review: T }
// or { outcome: 'forbidden' | 'conflict' | 'not_found' | 'invalid' }.
// Responses are parsed with the shared gradingQueueResponseSchema (the
// spec's reviewQueueResponseSchema is already a habits export),
// manualReviewReviewerSchema and reviewerWorkSchema. Problem codes:
// review_forbidden 403, review_not_found 404, review_conflict 409,
// rate_limited 429. Most tests use a stub store; the last ones run the real
// stores and migrations (PGlite as elzero_api).
const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
const email = 'reviewer.private@example.test';
const providerName = 'Mona Provider';
let privateKey: CryptoKey;
let auth: AppOptions['auth'];
const bodies: string[] = [];

type Method = 'GET' | 'POST' | 'PUT';
type App = ReturnType<typeof createApp>;
type Res = Awaited<ReturnType<App['inject']>>;
type Json = Record<string, unknown>;
type Result = { outcome: string; review?: unknown };

const sign = (sub: string) =>
  new SignJWT({
    role: 'authenticated',
    email,
    user_metadata: { full_name: providerName, name: providerName },
    app_metadata: { provider: 'github' },
  })
    .setProtectedHeader({ alg: 'ES256', kid })
    .setSubject(sub)
    .setIssuer(issuer)
    .setAudience('authenticated')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(privateKey);
async function call(
  target: App,
  method: Method,
  url: string,
  sub: string | null,
  payload?: object | string,
): Promise<Res> {
  const res = await target.inject({
    method,
    url: `/v1${url}`,
    payload,
    headers: {
      ...(typeof payload === 'string' && {
        'content-type': 'application/json',
      }),
      ...(sub && { authorization: `Bearer ${await sign(sub)}` }),
    },
  });
  bodies.push(res.body, JSON.stringify(res.headers));
  return res;
}
function problem(res: Res, status: number, code: string) {
  assert.equal(res.statusCode, status, res.body);
  assert.equal(res.json().code, code, res.body);
  assert.ok(res.json().requestId, 'requestId');
}
const withoutRequestId = (res: Res) => {
  const body = res.json() as Json;
  delete body.requestId;
  return { status: res.statusCode, body };
};
const loose = (options: Record<string, unknown>) =>
  options as unknown as AppOptions;
const schema = (name: string) => {
  const value = (shared as unknown as Record<string, unknown>)[name] as
    { safeParse(v: unknown): { success: boolean } } | undefined;
  assert.ok(value && typeof value.safeParse === 'function', `${name} schema`);
  return value;
};
const parses = (name: string, value: unknown) =>
  assert.equal(schema(name).safeParse(value).success, true, name);

// --- Fixtures -------------------------------------------------------------------

const reviewId = '6f1c2a4e-8b0d-4c3e-9a1f-2b3c4d5e6f70';
const jobId = '0b1c2d3e-4f50-4617-8899-aabbccddeeff';
const githubUrl = 'https://github.com/learner-alias/landing-page';
const feedbackText = 'Private feedback about the learner';
const assignment = {
  key: 'html.landing',
  titleAr: 'صفحة الهبوط',
  titleEn: 'Landing page',
};
const queueBody = () => ({
  reviews: [
    {
      id: reviewId,
      reason: 'check_failed',
      state: 'review_needed',
      dueAt: '2026-12-15T10:00:00.000Z',
      createdAt: '2026-12-12T10:00:00.000Z',
      claim: 'none',
      assignment,
    },
  ],
  reviewsMore: false,
  checks: [
    {
      jobId,
      waitingSince: '2026-12-11T09:00:00.000Z',
      attemptCount: 3,
      assignment,
    },
  ],
  checksMore: true,
});
const reviewerRow = (reviewer: string) => ({
  id: reviewId,
  reason: 'check_failed',
  state: 'review_needed',
  dueAt: '2026-12-15T10:00:00.000Z',
  createdAt: '2026-12-12T10:00:00.000Z',
  originalReviewId: null,
  reviewerId: reviewer,
  scores: null,
  feedback: null,
  total: null,
  verdict: null,
  finalizedAt: null,
});
const workBody = (reviewer: string) => ({
  review: reviewerRow(reviewer),
  assignment: {
    ...assignment,
    githubUrl,
    submittedAt: '2026-12-10T08:00:00.000Z',
  },
  rubric: [
    { key: 'correctness', maxPoints: 40, position: 1 },
    { key: 'structure_semantics', maxPoints: 25, position: 2 },
    { key: 'styling_responsive', maxPoints: 20, position: 3 },
    { key: 'code_quality', maxPoints: 15, position: 4 },
  ],
  passThreshold: 70,
  check: {
    attemptCount: 3,
    criteria: [
      { id: 'has-title', label: 'The page has a title', passed: false },
    ],
  },
});

// A stub of the store: reviewers get data, everyone else is forbidden.
function stubApp({
  reviewers = new Set<string>(),
  queue,
  startCheck,
  reviewerView,
  log = [] as string[],
}: {
  reviewers?: Set<string>;
  queue?: (actor: string) => Promise<Result>;
  startCheck?: (actor: string, job: string) => Promise<Result>;
  reviewerView?: (actor: string, id: string) => Promise<Result>;
  log?: string[];
} = {}) {
  const calls: { name: string; args: unknown[] }[] = [];
  const uuid = /^[0-9a-f-]{36}$/;
  const gradingQueue = {
    async queue(actor: string) {
      calls.push({ name: 'queue', args: [actor] });
      if (!reviewers.has(actor)) return { outcome: 'forbidden' };
      if (queue) return queue(actor);
      return { outcome: 'ok', review: queueBody() };
    },
    async startCheck(actor: string, job: string) {
      calls.push({ name: 'startCheck', args: [actor, job] });
      if (!uuid.test(job)) return { outcome: 'not_found' };
      if (!reviewers.has(actor)) return { outcome: 'forbidden' };
      if (startCheck) return startCheck(actor, job);
      return { outcome: 'ok', review: reviewerRow(actor) };
    },
    async reviewerView(actor: string, id: string) {
      calls.push({ name: 'reviewerView', args: [actor, id] });
      if (!uuid.test(id)) return { outcome: 'not_found' };
      if (!reviewers.has(actor)) return { outcome: 'forbidden' };
      if (reviewerView) return reviewerView(actor, id);
      return { outcome: 'ok', review: workBody(actor) };
    },
  };
  const app = createApp(
    loose({
      auth,
      gradingQueue,
      logStream: { write: (line: string) => void log.push(line) },
    }),
  );
  return {
    app,
    calls,
    count: (name: string) => calls.filter((c) => c.name === name).length,
  };
}

before(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: 'ES256' };
  auth = { issuer, keys: createLocalJWKSet({ keys: [jwk] }) };
});

const routes: [Method, string][] = [
  ['GET', '/review-queue'],
  ['POST', `/review-queue/checks/${jobId}/start`],
  ['GET', `/review-queue/reviews/${reviewId}`],
];

// --- 401 / 503 / cache ------------------------------------------------------------

test('AC12: every grading queue route is 401 without a valid token and reaches no store', async () => {
  const { app, calls } = stubApp();
  for (const [method, url] of routes) {
    assert.equal((await call(app, method, url, null)).statusCode, 401, url);
    const forged = await app.inject({
      method,
      url: `/v1${url}`,
      headers: { authorization: 'Bearer invalid' },
    });
    assert.equal(forged.statusCode, 401, `${url} forged`);
  }
  assert.equal(calls.length, 0);
});

test('AC12: every grading queue route is 503 without a store', async () => {
  const app = createApp(
    loose({ auth, gradingQueue: null, logStream: { write: () => undefined } }),
  );
  for (const [method, url] of routes)
    assert.equal(
      (await call(app, method, url, randomUUID())).statusCode,
      503,
      url,
    );
});

test('AC12: grading queue responses are private, no-store, also on a refusal', async () => {
  const reviewer = randomUUID();
  const { app } = stubApp({ reviewers: new Set([reviewer]) });
  for (const [method, url] of routes) {
    const res = await call(app, method, url, reviewer);
    assert.equal(res.statusCode, 200, `${url}: ${res.body}`);
    const cache = String(res.headers['cache-control']);
    assert.match(cache, /private/, url);
    assert.match(cache, /no-store/, url);
  }
  const refused = await call(app, 'GET', '/review-queue', randomUUID());
  assert.match(String(refused.headers['cache-control']), /no-store/);
});

// --- GET /review-queue -----------------------------------------------------------------

test('AC12: GET /review-queue returns the queue for the caller and ignores any userId in the query', async () => {
  const reviewer = randomUUID();
  const other = randomUUID();
  const { app, calls } = stubApp({ reviewers: new Set([reviewer, other]) });
  const res = await call(app, 'GET', '/review-queue', reviewer);
  assert.equal(res.statusCode, 200, res.body);
  assert.deepEqual(res.json(), queueBody());
  parses('gradingQueueResponseSchema', res.json());
  await call(
    app,
    'GET',
    `/review-queue?userId=${other}&user_id=${other}`,
    reviewer,
  );
  assert.deepEqual(
    calls.map((c) => c.args),
    [[reviewer], [reviewer]],
  );
});

// --- POST /review-queue/checks/:jobId/start --------------------------------------------

test('AC12: starting a review returns the claimed review; the caller is the actor whatever the body says', async () => {
  const reviewer = randomUUID();
  const other = randomUUID();
  const { app, calls } = stubApp({ reviewers: new Set([reviewer, other]) });
  const res = await call(
    app,
    'POST',
    `/review-queue/checks/${jobId}/start`,
    reviewer,
    { userId: other, reviewerId: other },
  );
  assert.equal(res.statusCode, 200, res.body);
  assert.deepEqual(res.json(), reviewerRow(reviewer));
  parses('manualReviewReviewerSchema', res.json());
  assert.deepEqual(calls[0], { name: 'startCheck', args: [reviewer, jobId] });
});

test('AC12: start maps not_found to 404, conflict to 409 and forbidden to 403', async () => {
  const reviewer = randomUUID();
  for (const [outcome, status, code] of [
    ['not_found', 404, 'review_not_found'],
    ['conflict', 409, 'review_conflict'],
    ['forbidden', 403, 'review_forbidden'],
  ] as const) {
    const { app } = stubApp({
      reviewers: new Set([reviewer]),
      startCheck: async () => ({ outcome }),
    });
    problem(
      await call(app, 'POST', `/review-queue/checks/${jobId}/start`, reviewer),
      status,
      code,
    );
  }
  const { app } = stubApp({ reviewers: new Set([reviewer]) });
  problem(
    await call(app, 'POST', '/review-queue/checks/not-a-uuid/start', reviewer),
    404,
    'review_not_found',
  );
});

// --- GET /review-queue/reviews/:id ------------------------------------------------------

test('AC12: the reviewer view returns the working view; not_found is 404 and forbidden 403', async () => {
  const reviewer = randomUUID();
  const { app, calls } = stubApp({ reviewers: new Set([reviewer]) });
  const res = await call(
    app,
    'GET',
    `/review-queue/reviews/${reviewId}`,
    reviewer,
  );
  assert.equal(res.statusCode, 200, res.body);
  assert.deepEqual(res.json(), workBody(reviewer));
  parses('reviewerWorkSchema', res.json());
  assert.deepEqual(calls[0], {
    name: 'reviewerView',
    args: [reviewer, reviewId],
  });
  problem(
    await call(app, 'GET', '/review-queue/reviews/x', reviewer),
    404,
    'review_not_found',
  );
  for (const [outcome, status, code] of [
    ['not_found', 404, 'review_not_found'],
    ['forbidden', 403, 'review_forbidden'],
  ] as const) {
    const stub = stubApp({
      reviewers: new Set([reviewer]),
      reviewerView: async () => ({ outcome }),
    });
    problem(
      await call(
        stub.app,
        'GET',
        `/review-queue/reviews/${reviewId}`,
        reviewer,
      ),
      status,
      code,
    );
  }
});

// --- AC12: identical refusals ---------------------------------------------------------------

test('AC12: non-reviewers get identical 403 bodies from all three routes', async () => {
  const { app } = stubApp();
  const seen = new Set<string>();
  for (const user of [randomUUID(), randomUUID()])
    for (const [method, url] of routes) {
      const res = await call(app, method, url, user);
      problem(res, 403, 'review_forbidden');
      seen.add(JSON.stringify(withoutRequestId(res)));
    }
  assert.equal(seen.size, 1, 'one 403 body for every refusal');
});

// --- AC12: rate limit -------------------------------------------------------------------------

test('AC12: the 31st start in a minute is 429 with Retry-After and no store call; reads and other reviewers are not limited', async () => {
  const reviewer = randomUUID();
  const other = randomUUID();
  const { app, count } = stubApp({ reviewers: new Set([reviewer, other]) });
  for (let n = 0; n < 30; n++)
    assert.equal(
      (await call(app, 'POST', `/review-queue/checks/${jobId}/start`, reviewer))
        .statusCode,
      200,
      `start ${n + 1}`,
    );
  const limited = await call(
    app,
    'POST',
    `/review-queue/checks/${jobId}/start`,
    reviewer,
  );
  problem(limited, 429, 'rate_limited');
  const retry = Number(limited.headers['retry-after']);
  assert.ok(retry >= 1 && retry <= 60, `Retry-After ${retry}`);
  assert.equal(count('startCheck'), 30, 'no store call when limited');
  assert.equal(
    (await call(app, 'POST', `/review-queue/checks/${jobId}/start`, other))
      .statusCode,
    200,
    'another reviewer',
  );
  assert.equal(
    (await call(app, 'GET', '/review-queue', reviewer)).statusCode,
    200,
  );
  assert.equal(
    (await call(app, 'GET', `/review-queue/reviews/${reviewId}`, reviewer))
      .statusCode,
    200,
  );
});

// --- AC12/AC13: failures, response checks and quiet logs ------------------------------------------

test('AC12: store failures are 500 with a fixed log category and no details', async () => {
  const reviewer = randomUUID();
  const log: string[] = [];
  const boom = async (): Promise<Result> => {
    throw new Error(`failed for ${githubUrl}: ${feedbackText}`);
  };
  const { app } = stubApp({
    reviewers: new Set([reviewer]),
    queue: boom,
    startCheck: boom,
    reviewerView: boom,
    log,
  });
  for (const [method, url] of routes) {
    const res = await call(app, method, url, reviewer);
    problem(res, 500, 'internal_error');
    assert.ok(!res.body.includes(githubUrl), url);
  }
  assert.ok(
    log.some((line) => line.includes('review_queue_failed')),
    'review_queue_failed category',
  );
});

test('AC13: a store value outside the shared schemas is never sent (500), so no learner id leaks', async () => {
  const reviewer = randomUUID();
  const learner = randomUUID();
  const { app } = stubApp({
    reviewers: new Set([reviewer]),
    queue: async () => {
      const body = queueBody();
      return {
        outcome: 'ok',
        review: { ...body, reviews: [{ ...body.reviews[0], userId: learner }] },
      };
    },
    startCheck: async (actor) => ({
      outcome: 'ok',
      review: { ...reviewerRow(actor), userId: learner },
    }),
    reviewerView: async (actor) => ({
      outcome: 'ok',
      review: {
        ...workBody(actor),
        assignment: { ...workBody(actor).assignment, userId: learner },
      },
    }),
  });
  for (const [method, url] of routes) {
    const res = await call(app, method, url, reviewer);
    assert.equal(res.statusCode, 500, `${url}: ${res.body}`);
    assert.ok(!res.body.includes(learner), url);
  }
});

test('AC13: responses never carry an email or provider name; logs never carry an id, GitHub URL, score or feedback', async () => {
  const reviewer = randomUUID();
  const log: string[] = [];
  const scoredWork = (actor: string) => ({
    ...workBody(actor),
    review: {
      ...reviewerRow(actor),
      state: 'audit',
      scores: {
        correctness: 37,
        structure_semantics: 23,
        styling_responsive: 19,
        code_quality: 13,
      },
      feedback: feedbackText,
    },
  });
  const ok = stubApp({
    reviewers: new Set([reviewer]),
    reviewerView: async (actor) => ({
      outcome: 'ok',
      review: scoredWork(actor),
    }),
    log,
  });
  const start = bodies.length;
  for (const [method, url] of routes)
    assert.equal((await call(ok.app, method, url, reviewer)).statusCode, 200);
  for (const [method, url] of routes)
    await call(ok.app, method, `${url}?userId=${reviewer}`, randomUUID());
  const failing = stubApp({
    reviewers: new Set([reviewer]),
    queue: async () => {
      throw new Error(`queue failed for ${reviewer} ${jobId} ${githubUrl}`);
    },
    startCheck: async () => {
      throw new Error(`start failed for ${jobId} ${reviewId}`);
    },
    reviewerView: async () => {
      throw new Error(`view failed: ${feedbackText} 37/40`);
    },
    log,
  });
  for (const [method, url] of routes)
    await call(failing.app, method, url, reviewer);
  const responses = bodies.slice(start).join('\n');
  for (const value of [email, providerName, '"github"'])
    assert.ok(!responses.includes(value), `response contains ${value}`);
  assert.ok(log.length > 0, 'logs were captured');
  const logged = log.join('\n');
  for (const value of [
    reviewer,
    jobId,
    reviewId,
    githubUrl,
    'github.com',
    feedbackText,
    '37/40',
    email,
    providerName,
  ])
    assert.ok(!logged.includes(value), `log contains ${value}`);
});

// --- AC14: review events through /v1/admin/audit --------------------------------------------------

test('AC14: GET /admin/audit passes review events with reviewId and a none actor', async () => {
  const admin = randomUUID();
  const events = [
    {
      id: '4-00000000-0000-4000-8000-000000000009',
      occurredAt: '2026-12-12T10:00:02.000Z',
      action: 'review.claimed',
      actor: { kind: 'user', userId: randomUUID() },
      targetUserId: null,
      role: null,
      contentVersionId: null,
      reason: null,
      reviewId,
      xpLedgerId: null,
      xpDelta: null,
      rubricVersion: null,
    },
    {
      id: '4-00000000-0000-4000-8000-000000000008',
      occurredAt: '2026-12-12T10:00:01.000Z',
      action: 'review.created',
      actor: { kind: 'none' },
      targetUserId: null,
      role: null,
      contentVersionId: null,
      reason: null,
      reviewId,
      xpLedgerId: null,
      xpDelta: null,
      rubricVersion: null,
    },
  ];
  const adminRoles = {
    myRoles: async () => ({
      admin: true,
      editor: false,
      publisher: false,
      reviewer: false,
      moderator: false,
    }),
    holders: async () => [],
    setRole: async () => ({ outcome: 'unchanged', occurredAt: null }),
    auditFeed: async () => ({ events, nextCursor: null }),
  };
  const app = createApp(
    loose({ auth, adminRoles, logStream: { write: () => undefined } }),
  );
  const res = await call(app, 'GET', '/admin/audit', admin);
  assert.equal(res.statusCode, 200, res.body);
  assert.deepEqual(res.json(), { events, nextCursor: null });
});

// --- AC10/AC14 (API): the real stores, end to end -------------------------------------------------

test('AC10/AC14: real stores: a reviewer starts, scores, re-scores and finalizes a stuck check once; the admin sees the review events', async () => {
  const create = (databasePackage as Record<string, unknown>)
    .createReviewQueueStore as ((db: unknown) => unknown) | undefined;
  assert.equal(typeof create, 'function', 'createReviewQueueStore exported');
  const database = await createTestDatabase();
  const c = database.client;
  const asOperator = () => c.exec('set session authorization postgres');
  const asApi = () => c.exec('set session authorization elzero_api');
  const id = async (text: string, params: unknown[] = []) =>
    String((await c.query<{ id: string }>(text, params)).rows[0].id);
  const logs: string[] = [];
  try {
    const { userA: reviewer, userB: learner } = database;
    const admin = randomUUID();
    const other = randomUUID();
    const nobody = randomUUID();
    await c.query('insert into auth.users (id) values ($1), ($2), ($3)', [
      admin,
      other,
      nobody,
    ]);
    for (const r of [reviewer, other])
      await c.query('select manual_review_private.set_reviewer($1, true)', [r]);
    await c.query(
      `select admin_private.operator_set_role($1, 'admin', true, 'Initial admin')`,
      [admin],
    );
    const track = await id(
      `insert into public.tracks (key) values ('front-end') returning id`,
    );
    const version = await id(
      `insert into public.content_versions (track_id, label) values ($1, 'v') returning id`,
      [track],
    );
    const stage = await id(
      `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
       values ($1, 'base', 1, 'base') returning id`,
      [version],
    );
    const item = await id(
      `insert into public.content_items
       (stage_version_id, content_version_id, item_key, kind, position, title_ar, title_en)
       values ($1, $2, 'html.landing', 'assignment', 1, 'صفحة الهبوط', 'Landing page')
       returning id`,
      [stage, version],
    );
    const submission = await id(
      `insert into public.assignment_submissions
       (user_id, content_version_id, content_item_id, stage_version_id, status,
        evidence_source, verification_status, github_url)
       values ($1, $2, $3, $4, 'submitted', 'github_url', 'unverified', $5)
       returning id`,
      [learner, version, item, stage, githubUrl],
    );
    const job = await id(
      `insert into public.assignment_check_jobs
       (user_id, submission_id, content_item_id, state, attempt_count)
       values ($1, $2, $3, 'needs_review', 3) returning id`,
      [learner, submission, item],
    );
    await asApi();
    const app = createApp(
      loose({
        auth,
        gradingQueue: create!(database.db),
        manualReviews: createManualReviewStore(database.db),
        adminRoles: createAdminRoleStore(database.db),
        logStream: { write: (line: string) => void logs.push(line) },
      }),
    );
    const queue = await call(app, 'GET', '/review-queue', reviewer);
    assert.equal(queue.statusCode, 200, queue.body);
    parses('gradingQueueResponseSchema', queue.json());
    assert.deepEqual(
      (queue.json().checks as Json[]).map((x) => [x.jobId, x.attemptCount]),
      [[job, 3]],
    );
    problem(
      await call(app, 'GET', '/review-queue', nobody),
      403,
      'review_forbidden',
    );
    problem(
      await call(app, 'POST', `/review-queue/checks/${job}/start`, learner),
      403,
      'review_forbidden',
    );

    const started = await call(
      app,
      'POST',
      `/review-queue/checks/${job}/start`,
      reviewer,
    );
    assert.equal(started.statusCode, 200, started.body);
    const review = String(started.json().id);
    assert.equal(started.json().reviewerId, reviewer);
    problem(
      await call(app, 'POST', `/review-queue/checks/${job}/start`, other),
      409,
      'review_conflict',
    );
    problem(
      await call(
        app,
        'POST',
        `/review-queue/checks/${randomUUID()}/start`,
        reviewer,
      ),
      404,
      'review_not_found',
    );
    const afterStart = await call(app, 'GET', '/review-queue', reviewer);
    assert.deepEqual(afterStart.json().checks, [], 'the job left the queue');
    assert.equal(
      (afterStart.json().reviews as Json[]).find((r) => r.id === review)?.claim,
      'self',
    );

    const work = await call(
      app,
      'GET',
      `/review-queue/reviews/${review}`,
      reviewer,
    );
    assert.equal(work.statusCode, 200, work.body);
    parses('reviewerWorkSchema', work.json());
    assert.equal(work.json().assignment.githubUrl, githubUrl);
    assert.equal(work.json().check.attemptCount, 3);
    assert.ok(!work.body.includes(learner), 'no learner id');
    for (const who of [other, learner, nobody])
      problem(
        await call(app, 'GET', `/review-queue/reviews/${review}`, who),
        403,
        'review_forbidden',
      );

    // Scores go through the unchanged 0017 route, with its Zod and rubric checks.
    const scores = {
      correctness: 35,
      structure_semantics: 20,
      styling_responsive: 15,
      code_quality: 10,
    };
    const bad = await call(
      app,
      'PUT',
      `/manual-reviews/${review}/scores`,
      reviewer,
      {
        scores: 'all good',
        feedback: feedbackText,
      },
    );
    problem(bad, 400, 'invalid_request');
    assert.ok(!bad.body.includes('all good'), 'the value is not echoed');
    problem(
      await call(app, 'PUT', `/manual-reviews/${review}/scores`, reviewer, {
        scores: { ...scores, correctness: 41 },
        feedback: feedbackText,
      }),
      400,
      'invalid_request',
    );
    for (const feedback of ['First pass', feedbackText])
      assert.equal(
        (
          await call(app, 'PUT', `/manual-reviews/${review}/scores`, reviewer, {
            scores,
            feedback,
          })
        ).statusCode,
        200,
      );
    const done = await call(
      app,
      'POST',
      `/manual-reviews/${review}/finalize`,
      reviewer,
    );
    assert.equal(done.statusCode, 200, done.body);
    assert.equal(done.json().verdict, 'pass');
    assert.equal(done.json().total, 80);
    problem(
      await call(app, 'POST', `/manual-reviews/${review}/finalize`, reviewer),
      409,
      'review_conflict',
    );
    const finalView = await call(
      app,
      'GET',
      `/review-queue/reviews/${review}`,
      reviewer,
    );
    assert.equal(finalView.statusCode, 200);
    assert.equal(finalView.json().review.state, 'finalized');

    const audit = await call(app, 'GET', '/admin/audit?limit=100', admin);
    assert.equal(audit.statusCode, 200, audit.body);
    const events = (audit.json().events as Json[]).filter((e) =>
      String(e.action).startsWith('review.'),
    );
    assert.deepEqual(
      events.map((e) => e.action),
      [
        'review.finalized',
        'review.scored',
        'review.scored',
        'review.claimed',
        'review.created',
      ],
    );
    for (const e of events) assert.equal(e.reviewId, review);
    assert.deepEqual(events.at(-1)?.actor, { kind: 'none' });
    assert.deepEqual(events[0].actor, { kind: 'user', userId: reviewer });
    for (const value of [learner, feedbackText, githubUrl, '"scores"'])
      assert.ok(!audit.body.includes(value), `audit contains ${value}`);
    problem(await call(app, 'GET', '/admin/audit', reviewer), 403, 'forbidden');

    // The 0017 routes the review screen calls are logged with the id masked.
    const claimed = await call(
      app,
      'POST',
      `/manual-reviews/${review}/claim`,
      reviewer,
    );
    assert.ok(claimed.statusCode >= 200, 'claim answered');
    const logged = logs.join('\n');
    for (const path of [
      '/v1/manual-reviews/:id/claim',
      '/v1/manual-reviews/:id/scores',
      '/v1/manual-reviews/:id/finalize',
      '/v1/review-queue/checks/:id/start',
    ])
      assert.ok(logged.includes(path), `log line for ${path}`);
    for (const value of [review, job, learner])
      assert.ok(!logged.includes(value), `logs contain ${value}`);

    await asOperator();
    const ledger = await c.query<{ event_kind: string; source_id: string }>(
      'select event_kind, source_id from public.xp_ledger where user_id = $1',
      [learner],
    );
    assert.deepEqual(ledger.rows, [
      { event_kind: 'assignment_pass', source_id: 'html.landing' },
    ]);
    await app.close();
  } finally {
    await asOperator();
    await database.close();
  }
});
