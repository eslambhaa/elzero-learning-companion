import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  createAssignmentStore,
  createGradingJobStore,
  type AssignmentStore,
} from '@elzero/database';
import { createTestDatabase } from '@elzero/database/testing';
import { assignmentResponseSchema } from '@elzero/shared';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
} from 'jose';
import { createApp, type AppOptions } from './app.js';

// #41 part 41b (spec .abdy/jobs/41b/spec.md AC9, AC10).
// GET /v1/assignments/:id carries the learner's results: { check, review }
// (each null when there is none), or null when the results lookup failed,
// while the rest of the answer stays as it was. POST /v1/check-jobs refuses
// an assignment that has no browser check with 409 check_not_offered and
// keeps accepting HTML/CSS and JavaScript keys with their own definition.
const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
const url = 'https://github.com/owner/repo';
let privateKey: CryptoKey;
let auth: AppOptions['auth'];
let database: Awaited<ReturnType<typeof createTestDatabase>>;
let app: ReturnType<typeof createApp>;
let broken: ReturnType<typeof createApp>;
const logs: string[] = [];
const brokenLogs: string[] = [];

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
  for (const [index, stage] of ['css', 'javascript', 'reactjs'].entries())
    stages[stage] = await id(
      `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
        values ($1, $2, $3, $2) returning id`,
      [version, stage, index + 1],
    );
  for (const [index, [stage, key]] of [
    ['css', 'css.assignment-01'],
    ['javascript', 'javascript.assignment-001'],
    ['javascript', 'javascript.assignment-050'],
    ['reactjs', 'reactjs.assignment-01'],
  ].entries())
    await client.query(
      `insert into public.content_items
        (stage_version_id, content_version_id, item_key, kind, position, title_en)
        values ($1, $2, $3, 'assignment', $4, $3)`,
      [stages[stage], version, key, index + 1],
    );
  await client.query(
    "update public.content_versions set status = 'published' where id = $1",
    [version],
  );
  const assignments = createAssignmentStore(database.db);
  app = createApp({
    auth,
    assignments,
    gradingJobs: createGradingJobStore(database.db),
    logStream: { write: (line: string) => logs.push(line) },
  });
  const failing: AssignmentStore = {
    ...assignments,
    results: async () => {
      throw new Error('results lookup failed');
    },
  };
  broken = createApp({
    auth,
    assignments: failing,
    logStream: { write: (line: string) => brokenLogs.push(line) },
  });
  await client.exec('set session authorization elzero_api');
});
after(async () => {
  await app.close();
  await broken.close();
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
async function owner<T>(fn: () => Promise<T>) {
  await database.client.exec('set session authorization postgres');
  try {
    return await fn();
  } finally {
    await database.client.exec('set session authorization elzero_api');
  }
}
async function user() {
  const id = randomUUID();
  await owner(() =>
    database.client.query('insert into auth.users (id) values ($1)', [id]),
  );
  return id;
}
async function submit(sub: string, assignmentKey: string) {
  const response = await app.inject({
    method: 'POST',
    url: '/v1/submissions',
    headers: {
      authorization: `Bearer ${await sign(sub)}`,
      'idempotency-key': randomUUID(),
    },
    payload: { assignmentKey, githubUrl: url },
  });
  assert.equal(response.statusCode, 201, response.body);
  return String(response.json().submission.id);
}
async function read(
  target: ReturnType<typeof createApp>,
  sub: string,
  key: string,
) {
  return target.inject({
    method: 'GET',
    url: `/v1/assignments/${encodeURIComponent(key)}`,
    headers: { authorization: `Bearer ${await sign(sub)}` },
  });
}
async function createJob(sub: string, submissionId: string) {
  return app.inject({
    method: 'POST',
    url: '/v1/check-jobs',
    headers: { authorization: `Bearer ${await sign(sub)}` },
    payload: { submissionId, contentBytes: 10 },
  });
}

test('AC9: with no submission the answer carries no results (as today)', async () => {
  const learner = await user();
  const response = await read(app, learner, 'css.assignment-01');
  assert.equal(response.statusCode, 200, response.body);
  const body = assignmentResponseSchema.parse(response.json());
  assert.equal(body.latestSubmission, null);
  assert.equal('results' in response.json(), false);
});

test('AC9: after a submission and a check the answer has the check and the waiting review', async () => {
  const learner = await user();
  const submissionId = await submit(learner, 'css.assignment-01');
  const created = await createJob(learner, submissionId);
  assert.equal(created.statusCode, 201, created.body);
  const jobId = String(created.json().job.id);
  for (const outcome of ['running', 'failed'])
    assert.equal(
      (
        await app.inject({
          method: 'POST',
          url: `/v1/check-jobs/${jobId}/result`,
          headers: { authorization: `Bearer ${await sign(learner)}` },
          payload:
            outcome === 'running'
              ? { outcome }
              : {
                  outcome,
                  criteria: [{ id: 'has-title', label: 'x', passed: false }],
                },
        })
      ).statusCode,
      200,
      outcome,
    );
  const response = await read(app, learner, 'css.assignment-01');
  assert.equal(response.statusCode, 200, response.body);
  const body = assignmentResponseSchema.parse(response.json());
  assert.ok(body.results);
  assert.equal(body.results.check?.status, 'failed');
  assert.equal(body.results.check?.verified, false);
  assert.equal(body.results.check?.verificationStatus, 'unverified');
  assert.deepEqual(
    body.results.check?.criteria.map((c) => [c.id, c.passed]),
    [['has-title', false]],
  );
  assert.equal(body.results.review?.state, 'review_needed');
  assert.equal(body.results.review?.reason, 'assignment_submission');
  assert.ok(!response.body.includes(learner), 'no learner id');
  // The submission id stays the only id in the answer.
  assert.deepEqual(
    response.body.match(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
    ),
    [submissionId],
  );
});

test('AC9: a failed results lookup sends results: null and the rest unchanged, logging the category only', async () => {
  const learner = await user();
  const submissionId = await submit(learner, 'css.assignment-01');
  const good = assignmentResponseSchema.parse(
    (await read(app, learner, 'css.assignment-01')).json(),
  );
  const response = await read(broken, learner, 'css.assignment-01');
  assert.equal(response.statusCode, 200, response.body);
  const body = assignmentResponseSchema.parse(response.json());
  assert.equal(body.results, null);
  assert.deepEqual({ ...body, results: good.results }, good);
  assert.equal(body.latestSubmission?.id, submissionId);
  const text = brokenLogs.join('\n');
  assert.match(text, /assignment_results_failed/);
  assert.ok(!text.includes(learner), 'no user id in the log');
  assert.ok(!text.includes(submissionId), 'no submission id in the log');
});

test('AC10: a check job is refused with 409 check_not_offered where the page has no browser check', async () => {
  const learner = await user();
  for (const key of ['javascript.assignment-050', 'reactjs.assignment-01']) {
    const response = await createJob(learner, await submit(learner, key));
    assert.equal(response.statusCode, 409, `${key}: ${response.body}`);
    assert.equal(response.json().code, 'check_not_offered', key);
  }
});

test('AC10: HTML/CSS and a JavaScript key with its own definition still get a job', async () => {
  const learner = await user();
  for (const key of ['css.assignment-01', 'javascript.assignment-001']) {
    const response = await createJob(learner, await submit(learner, key));
    assert.equal(response.statusCode, 201, `${key}: ${response.body}`);
  }
});

test('AC10: before 0042 (no check_target) or while it is paused, POST /v1/check-jobs answers 503 service_unavailable with no job row', async () => {
  const learner = await user();
  const submissionId = await submit(learner, 'css.assignment-01');
  const fn = 'grading_private.check_target(uuid, uuid)';
  const jobs = () =>
    owner(async () =>
      Number(
        (
          await database.client.query<{ n: number }>(
            'select count(*)::int n from public.assignment_check_jobs where user_id = $1',
            [learner],
          )
        ).rows[0].n,
      ),
    );
  const refused = async (label: string) => {
    const response = await createJob(learner, submissionId);
    assert.equal(response.statusCode, 503, `${label}: ${response.body}`);
    assert.equal(response.json().code, 'service_unavailable', label);
    assert.equal(await jobs(), 0, label);
  };
  // The documented pause: execute revoked from elzero_api (42501).
  await owner(() =>
    database.client.exec(`revoke execute on function ${fn} from elzero_api`),
  );
  try {
    await refused('paused');
  } finally {
    await owner(() =>
      database.client.exec(`grant execute on function ${fn} to elzero_api`),
    );
  }
  // A database before 0042: the function does not exist (42883).
  await owner(() =>
    database.client.exec(
      `alter function ${fn} rename to check_target_before_0042`,
    ),
  );
  try {
    await refused('before 0042');
  } finally {
    await owner(() =>
      database.client.exec(
        'alter function grading_private.check_target_before_0042(uuid, uuid) rename to check_target',
      ),
    );
  }
  const response = await createJob(learner, submissionId);
  assert.equal(response.statusCode, 201, response.body);
});
