import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { createAssignmentStore } from '@elzero/database';
import { createTestDatabase } from '@elzero/database/testing';
import { submissionResponseSchema, taskFor } from '@elzero/shared';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
} from 'jose';
import { createApp, type AppOptions } from './app.js';

// POST /v1/submissions with the code of an on-platform task (0044): stored
// as a submitted, unverified code submission with no link, replayed by its
// key, refused for an assignment without a task here, for a locked stage
// and for a body with both a link and code. The code never reaches the log.
const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
const code = {
  html: '<h1>marker_code_e2e</h1>',
  css: 'h1 { color: navy; }',
  script: '',
};
let privateKey: CryptoKey;
let auth: AppOptions['auth'];
let database: Awaited<ReturnType<typeof createTestDatabase>>;
let app: ReturnType<typeof createApp>;
const logs: string[] = [];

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
  for (const [index, stage] of ['html', 'locked'].entries())
    stages[stage] = await id(
      `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
        values ($1, $2, $3, $2) returning id`,
      [version, stage, index + 1],
    );
  for (const stage of ['html', 'locked'])
    await client.query(
      "insert into public.stage_prerequisite_rules values ($1, $2, 'reviewed')",
      [version, stages[stage]],
    );
  await client.query(
    'insert into public.stage_prerequisites values ($1, $2, $3)',
    [version, stages.locked, stages.html],
  );
  for (const [index, [stage, key]] of [
    ['html', 'html.assignment-01'],
    ['html', 'css.assignment-01'],
    // A task key in a stage the learner has not reached.
    ['locked', 'html.assignment-02'],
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
  app = createApp({
    auth,
    assignments: createAssignmentStore(database.db),
    logStream: { write: (line: string) => logs.push(line) },
  });
  await client.exec('set session authorization elzero_api');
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
async function post(sub: string, body: object, key = randomUUID()) {
  return app.inject({
    method: 'POST',
    url: '/v1/submissions',
    headers: {
      authorization: `Bearer ${await sign(sub)}`,
      'idempotency-key': key,
    },
    payload: body,
  });
}
async function newUser() {
  await database.client.exec('set session authorization postgres');
  const id = randomUUID();
  await database.client.query('insert into auth.users (id) values ($1)', [id]);
  await database.client.exec('set session authorization elzero_api');
  return id;
}

test('201 stores the code of an on-platform task as a code submission with no link', async () => {
  const user = await newUser();
  const key = randomUUID();
  const body = { assignmentKey: 'html.assignment-01', code };
  const response = await post(user, body, key);
  assert.equal(response.statusCode, 201, response.body);
  const { submission } = submissionResponseSchema.parse(response.json());
  assert.equal(submission.evidenceSource, 'code');
  assert.equal(submission.githubUrl, null);
  assert.equal(submission.status, 'submitted');
  assert.equal(submission.verificationStatus, 'unverified');
  const replay = await post(user, body, key);
  assert.equal(replay.statusCode, 201);
  assert.deepEqual(replay.json(), response.json());
  const other = await post(user, { ...body, code: { ...code, css: '' } }, key);
  assert.equal(other.statusCode, 409);
  assert.equal(other.json().code, 'idempotency_key_reused');
  // The latest submission of the assignment is the code one.
  const read = await app.inject({
    method: 'GET',
    url: '/v1/assignments/html.assignment-01',
    headers: { authorization: `Bearer ${await sign(user)}` },
  });
  assert.equal(read.statusCode, 200, read.body);
  assert.equal(read.json().latestSubmission.id, submission.id);
  assert.equal(read.json().latestSubmission.githubUrl, null);
  assert.ok(
    !logs.some((line) => line.includes('marker_code_e2e')),
    'no code in the log',
  );
});

test('409 submission_storage_full once the stored code of the learner reaches the cap', async () => {
  const user = await newUser();
  const body = { assignmentKey: 'html.assignment-01', code };
  const first = await post(user, body);
  assert.equal(first.statusCode, 201, first.body);
  await database.client.exec('set session authorization postgres');
  await database.client.query(
    `with copies as (
       insert into public.assignment_submissions (user_id, content_version_id,
         content_item_id, stage_version_id, status, evidence_source,
         verification_status, github_url)
       select s.user_id, s.content_version_id, s.content_item_id,
         s.stage_version_id, s.status, s.evidence_source,
         s.verification_status, s.github_url
         from public.assignment_submissions s, generate_series(1, 70)
        where s.id = $1 returning id)
     insert into public.assignment_submission_code (submission_id, html, css, script)
       select id, repeat('a', 50000), repeat('a', 50000), repeat('a', 50000) from copies`,
    [first.json().submission.id],
  );
  await database.client.exec('set session authorization elzero_api');
  const full = await post(user, body);
  assert.equal(full.statusCode, 409, full.body);
  assert.equal(full.json().code, 'submission_storage_full');
});

test('400 not_on_platform for code to an assignment without a task here', async () => {
  const user = await newUser();
  const response = await post(user, {
    assignmentKey: 'sass.assignment-01',
    code,
  });
  assert.equal(response.statusCode, 400, response.body);
  assert.deepEqual(response.json().details, [
    { path: 'body.code', code: 'not_on_platform' },
  ]);
});

test('400 nothing_written for the untouched starter or no code at all', async () => {
  const user = await newUser();
  const { starter } = taskFor('html.assignment-01')!;
  for (const empty of [starter, { html: '', css: '', script: '' }]) {
    const response = await post(user, {
      assignmentKey: 'html.assignment-01',
      code: empty,
    });
    assert.equal(response.statusCode, 400, response.body);
    assert.deepEqual(response.json().details, [
      { path: 'body.code', code: 'nothing_written' },
    ]);
  }
  const wrong = await post(user, {
    assignmentKey: 'html.assignment-01',
    code: { ...starter, html: `${starter.html}<b>` },
  });
  assert.equal(wrong.statusCode, 201, wrong.body);
});

test('403 for a locked stage, 400 for a body with a link and code or bad code', async () => {
  const user = await newUser();
  const locked = await post(user, {
    assignmentKey: 'html.assignment-02',
    code,
  });
  assert.equal(locked.statusCode, 403, locked.body);
  assert.equal(locked.json().code, 'stage_locked');
  for (const body of [
    {
      assignmentKey: 'html.assignment-01',
      code,
      githubUrl: 'https://github.com/owner/repo',
    },
    { assignmentKey: 'html.assignment-01', code: { html: '', css: '' } },
    {
      assignmentKey: 'html.assignment-01',
      code: { ...code, html: 'x'.repeat(50001) },
    },
    { assignmentKey: 'html.assignment-01', code: { ...code, extra: '' } },
  ]) {
    const response = await post(user, body);
    assert.equal(response.statusCode, 400, JSON.stringify(body).slice(0, 80));
    assert.equal(response.json().code, 'invalid_request');
  }
});
