import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { createAssignmentStore, type AssignmentStore } from '@elzero/database';
import { createTestDatabase } from '@elzero/database/testing';
import { submissionResponseSchema } from '@elzero/shared';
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
const url = 'https://github.com/owner/repo';
// Stage key of the seeded stage that no course lists (an `unknown` stage).
const ABSENT_01 = 'absent.assignment-01';
let privateKey: CryptoKey;
let auth: AppOptions['auth'];
let database: Awaited<ReturnType<typeof createTestDatabase>>;
let app: ReturnType<typeof createApp>;
const logs: string[] = [];

const asApi = () =>
  database.client.exec('set session authorization elzero_api');
const asOwner = () =>
  database.client.exec('set session authorization postgres');

// "css" is available, "locked" requires "css" and "absent" has no reviewed rule.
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
  for (const [index, stage] of ['css', 'locked', 'absent'].entries()) {
    stages[stage] = await id(
      `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
        values ($1, $2, $3, $2) returning id`,
      [version, stage, index + 1],
    );
  }
  for (const stage of ['css', 'locked']) {
    await client.query(
      "insert into public.stage_prerequisite_rules values ($1, $2, 'reviewed')",
      [version, stages[stage]],
    );
  }
  await client.query(
    'insert into public.stage_prerequisites values ($1, $2, $3)',
    [version, stages.locked, stages.css],
  );
  for (const [index, [stage, key, kind]] of [
    ['css', 'css.lesson-01', 'lesson'],
    ['css', 'css.assignment-01', 'assignment'],
    ['css', 'css.assignment-02', 'assignment'],
    ['locked', 'locked.assignment-01', 'assignment'],
    ['absent', ABSENT_01, 'assignment'],
  ].entries()) {
    await client.query(
      `insert into public.content_items
        (stage_version_id, content_version_id, item_key, kind, position, title_en)
        values ($1, $2, $3, $4, $5, $3)`,
      [stages[stage], version, key, kind, index + 1],
    );
  }
  await client.query(
    "update public.content_versions set status = 'published' where id = $1",
    [version],
  );
  app = createApp({
    auth,
    assignments: createAssignmentStore(database.db),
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

type Request = {
  key?: string | null;
  body?: object;
  payload?: string;
  contentType?: string;
};
async function post(
  sub: string | null,
  {
    key = randomUUID(),
    body = { assignmentKey: 'css.assignment-01', githubUrl: url },
    payload,
    contentType,
  }: Request = {},
  target = app,
) {
  return target.inject({
    method: 'POST',
    url: '/v1/submissions',
    headers: {
      ...(sub && { authorization: `Bearer ${await sign(sub)}` }),
      ...(key !== null && { 'idempotency-key': key }),
      ...(contentType && { 'content-type': contentType }),
    },
    payload: payload ?? body,
  });
}
async function read(sub: string | null, id: string, target = app) {
  return target.inject({
    method: 'GET',
    url: `/v1/submissions/${id}`,
    headers: sub ? { authorization: `Bearer ${await sign(sub)}` } : {},
  });
}

async function owner<T>(fn: () => Promise<T>) {
  await asOwner();
  try {
    return await fn();
  } finally {
    await asApi();
  }
}
const count = (table: string, userId: string) =>
  owner(async () => {
    const { rows } = await database.client.query<{ n: number }>(
      `select count(*)::int as n from ${table} where user_id = $1`,
      [userId],
    );
    return rows[0].n;
  });
const newUser = () =>
  owner(async () => {
    const id = randomUUID();
    await database.client.query('insert into auth.users (id) values ($1)', [
      id,
    ]);
    return id;
  });
function expectProblem(
  response: Awaited<ReturnType<typeof post>>,
  status: number,
  code: string,
) {
  assert.equal(response.statusCode, status, response.body);
  const body = response.json();
  assert.equal(body.code, code);
  assert.equal(typeof body.requestId, 'string');
  return body;
}

test('401 without a token on every route', async () => {
  expectProblem(await post(null), 401, 'unauthorized');
  expectProblem(await read(null, randomUUID()), 401, 'unauthorized');
});

test('201 stores a normalized, submitted and unverified link', async () => {
  const user = await newUser();
  const key = randomUUID();
  const body = {
    assignmentKey: 'css.assignment-01',
    githubUrl: 'https://GitHub.com/owner/repo/',
  };
  const response = await post(user, { key, body });
  assert.equal(response.statusCode, 201, response.body);
  const { submission } = submissionResponseSchema.parse(response.json());
  assert.deepEqual(
    { ...submission, id: null, submittedAt: null },
    {
      id: null,
      assignmentKey: 'css.assignment-01',
      status: 'submitted',
      evidenceSource: 'github_url',
      verificationStatus: 'unverified',
      githubUrl: 'https://github.com/owner/repo',
      submittedAt: null,
    },
  );
  const replay = await post(user, { key, body });
  assert.equal(replay.statusCode, 201);
  assert.deepEqual(replay.json(), response.json());
  assert.equal(await count('public.assignment_submissions', user), 1);

  const fetched = await read(user, submission.id);
  assert.equal(fetched.statusCode, 200);
  assert.deepEqual(
    submissionResponseSchema.parse(fetched.json()),
    response.json(),
  );
});

test('concurrent requests with one key store one submission', async () => {
  const user = await newUser();
  const key = randomUUID();
  const responses = await Promise.all(
    Array.from({ length: 5 }, () => post(user, { key })),
  );
  for (const response of responses) {
    assert.equal(response.statusCode, 201);
    assert.deepEqual(response.json(), responses[0].json());
  }
  assert.equal(await count('public.assignment_submissions', user), 1);
});

test('409 when a key is reused for another URL or assignment; a new key is a new attempt', async () => {
  const user = await newUser();
  const key = randomUUID();
  const first = await post(user, { key });
  assert.equal(first.statusCode, 201);
  for (const body of [
    { assignmentKey: 'css.assignment-01', githubUrl: `${url}-other` },
    { assignmentKey: 'css.assignment-02', githubUrl: url },
  ]) {
    expectProblem(
      await post(user, { key, body }),
      409,
      'idempotency_key_reused',
    );
  }
  const second = await post(user);
  assert.equal(second.statusCode, 201);
  assert.notEqual(second.json().submission.id, first.json().submission.id);
  assert.equal(await count('public.assignment_submissions', user), 2);
  assert.equal((await read(user, first.json().submission.id)).statusCode, 200);
});

// #101 AC24: a stored key is honoured for 24 hours; an older one records a
// new attempt and keeps the earlier one.
test('a key aged 23 hours replays the submission; one aged 25 hours records a new attempt (#101)', async () => {
  const user = await newUser();
  const key = randomUUID();
  const ageKey = (interval: string) =>
    owner(() =>
      database.client.query(
        `update assignment_private.idempotency_keys
            set created_at = now() - $3::interval
          where user_id = $1 and idempotency_key = $2`,
        [user, key, interval],
      ),
    );
  const first = await post(user, { key });
  assert.equal(first.statusCode, 201, first.body);
  const firstId = first.json().submission.id;

  await ageKey('23 hours');
  const replay = await post(user, { key });
  assert.equal(replay.statusCode, 201, replay.body);
  assert.deepEqual(replay.json(), first.json());
  assert.equal(await count('public.assignment_submissions', user), 1);

  await ageKey('25 hours');
  const again = await post(user, { key });
  assert.equal(again.statusCode, 201, again.body);
  const { submission } = submissionResponseSchema.parse(again.json());
  assert.notEqual(submission.id, firstId, 'a new submission id');
  assert.equal(await count('public.assignment_submissions', user), 2);
  assert.equal((await read(user, firstId)).statusCode, 200);
});

test('403 for a locked stage, storing nothing; an unknown stage records (201)', async () => {
  const user = await newUser();
  const key = randomUUID();
  const body = expectProblem(
    await post(user, {
      key,
      body: { assignmentKey: 'locked.assignment-01', githubUrl: url },
    }),
    403,
    'stage_locked',
  );
  assert.equal(body.details, undefined);
  assert.equal(await count('public.assignment_submissions', user), 0);
  assert.equal(await count('assignment_private.idempotency_keys', user), 0);
  // #41: an unknown stage is accepted, as for lessons.
  const accepted = await post(user, {
    key: randomUUID(),
    body: { assignmentKey: ABSENT_01, githubUrl: url },
  });
  assert.equal(accepted.statusCode, 201);
  assert.equal(await count('public.assignment_submissions', user), 1);
});

test('404 assignment_not_found for lessons and unknown assignments', async () => {
  const user = await newUser();
  for (const assignmentKey of ['css.lesson-01', 'css.assignment-99']) {
    expectProblem(
      await post(user, { body: { assignmentKey, githubUrl: url } }),
      404,
      'assignment_not_found',
    );
  }
  assert.equal(await count('assignment_private.idempotency_keys', user), 0);
});

test('400 for invalid keys, bodies and URLs, without echoing values', async () => {
  const user = await newUser();
  const badUrls = [
    'http://github.com/owner/repo',
    'ftp://github.com/owner/repo',
    'javascript:alert(1)',
    'https://www.github.com/owner/repo',
    'https://owner.github.io/repo',
    'https://gist.github.com/owner/repo',
    'https://github.com.evil.com/owner/repo',
    'https://evilgithub.com/owner/repo',
    'https://user@github.com/owner/repo',
    'https://user:pass@github.com/owner/repo',
    'https://github.com:443/owner/repo',
    'https://github.com:8080/owner/repo',
    'https://github.com/owner',
    'https://github.com/',
    'https://github.com/owner/..',
    'https://github.com/owner/repo//x',
    'https://github.com/owner/repo/%2e%2e/x',
    'https://github.com/owner/repo?tab=1',
    'https://github.com/owner/repo#readme',
    'https://github.com/owner/re po',
    'https://github.com/owner\\repo',
    `https://github.com/owner/repo/${'a'.repeat(500)}`,
  ];
  logs.length = 0;
  for (const githubUrl of badUrls) {
    const response = await post(user, {
      body: { assignmentKey: 'css.assignment-01', githubUrl },
    });
    const body = expectProblem(response, 400, 'invalid_request');
    assert.ok(Array.isArray(body.details));
    assert.ok(
      body.details.every(
        (detail: object) =>
          Object.keys(detail).sort().join() === 'code,path' &&
          'path' in detail &&
          detail.path === 'body.githubUrl',
      ),
      githubUrl,
    );
    assert.ok(!response.body.includes(githubUrl), githubUrl);
  }
  const valid = { assignmentKey: 'css.assignment-01', githubUrl: url };
  for (const request of [
    { body: { ...valid, userId: user } },
    { body: { ...valid, status: 'passed' } },
    { body: { ...valid, verificationStatus: 'verified' } },
    { body: { githubUrl: url } },
    { body: { ...valid, assignmentKey: 'CSS.Assignment' } },
    { body: [valid] },
    { key: null },
    { key: 'short' },
    { key: 'has spaces in it' },
    { payload: '{"assignmentKey":', contentType: 'application/json' },
    { payload: 'plain text', contentType: 'text/plain' },
    { payload: '', contentType: 'application/json' },
  ] as Request[]) {
    const response = await post(user, request);
    expectProblem(response, 400, 'invalid_request');
    assert.ok(!response.body.includes(user));
    assert.ok(!response.body.includes('passed'));
  }
  assert.equal(await count('public.assignment_submissions', user), 0);
  assert.equal(await count('assignment_private.idempotency_keys', user), 0);
  for (const githubUrl of badUrls)
    assert.ok(!logs.some((line) => line.includes(githubUrl)), githubUrl);
});

test('404 submission_not_found for other learners, unknown and malformed ids', async () => {
  const learnerA = await newUser();
  const learnerB = await newUser();
  const created = await post(learnerA);
  const id = created.json().submission.id;
  assert.equal((await read(learnerA, id)).statusCode, 200);
  const bodies = [];
  for (const [user, target] of [
    [learnerB, id],
    [learnerB, randomUUID()],
    [learnerB, 'not-a-uuid'],
  ]) {
    const response = await read(user, target);
    const body = expectProblem(response, 404, 'submission_not_found');
    assert.ok(!response.body.includes(url));
    const { requestId, ...rest } = body;
    assert.equal(typeof requestId, 'string');
    bodies.push(rest);
  }
  assert.deepEqual(bodies[0], bodies[1]);
  assert.deepEqual(bodies[0], bodies[2]);
});

test('503 on every route without a store', async () => {
  const bare = createApp({ auth, logStream: { write: () => undefined } });
  try {
    const user = await newUser();
    expectProblem(await post(user, {}, bare), 503, 'service_unavailable');
    expectProblem(
      await read(user, randomUUID(), bare),
      503,
      'service_unavailable',
    );
  } finally {
    await bare.close();
  }
});

test('500 on store failure, logging only a category', async () => {
  const failing: AssignmentStore = {
    get: async () => {
      throw new Error('unused');
    },
    submit: async () => {
      throw new Error(`boom ${url}`);
    },
    getSubmission: async () => {
      throw new Error(`boom ${url}`);
    },
  };
  const broken = createApp({
    auth,
    assignments: failing,
    logStream: { write: (line: string) => logs.push(line) },
  });
  try {
    const user = await newUser();
    const key = randomUUID();
    const token = await sign(user);
    logs.length = 0;
    expectProblem(await post(user, { key }, broken), 500, 'internal_error');
    expectProblem(
      await read(user, randomUUID(), broken),
      500,
      'internal_error',
    );
    const failures = logs.filter((line) => line.includes('"level":50'));
    assert.equal(failures.length, 2);
    for (const line of failures) assert.ok(line.includes('submission_failed'));
    for (const text of [key, url, 'boom', user, token.slice(0, 40), 'Bearer'])
      assert.ok(!logs.some((line) => line.includes(text)), text);
  } finally {
    await broken.close();
  }
});

test('successful requests keep keys, URLs and tokens out of the logs', async () => {
  const user = await newUser();
  const key = randomUUID();
  const githubUrl = 'https://github.com/secret-owner/secret-repo';
  logs.length = 0;
  const response = await post(user, {
    key,
    body: { assignmentKey: 'css.assignment-01', githubUrl },
  });
  assert.equal(response.statusCode, 201);
  for (const text of [key, githubUrl, 'secret-repo', 'Bearer'])
    assert.ok(!logs.some((line) => line.includes(text)), text);
});
