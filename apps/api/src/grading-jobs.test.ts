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
import { createGradingJobStore } from '@elzero/database';
import * as shared from '@elzero/shared';
import { createTestDatabase } from '@elzero/database/testing';
import { createApp, type AppOptions } from './app.js';

const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
let privateKey: CryptoKey;
let auth: AppOptions['auth'];
let database: Awaited<ReturnType<typeof createTestDatabase>>;
let app: ReturnType<typeof createApp>;
let version = '';
let stage = '';
const items: string[] = [];
const subs = new Map<string, string>();
const criteria = [{ id: 'has-h1', label: 'Has an h1', passed: true }];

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
  version = await id(
    "insert into public.content_versions (track_id, label) values ($1, 'v') returning id",
    [track],
  );
  stage = await id(
    `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
     values ($1, 'css', 1, 'css') returning id`,
    [version],
  );
  for (const [i, key] of ['css.a-01', 'css.a-02'].entries()) {
    items.push(
      await id(
        `insert into public.content_items (stage_version_id, content_version_id, item_key, kind, position, title_en)
         values ($1, $2, $3, 'assignment', $4, $3) returning id`,
        [stage, version, key, i + 1],
      ),
    );
  }
  app = createApp({
    auth,
    gradingJobs: createGradingJobStore(database.db),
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
  method: 'GET' | 'POST',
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
async function submission(user: string, item = items[0]) {
  const key = `${user}:${item}`;
  const known = subs.get(key);
  if (known) return known;
  const { rows } = await database.client.query<{ id: string }>(
    `insert into public.assignment_submissions (user_id, content_version_id, content_item_id,
      stage_version_id, status, evidence_source, verification_status, github_url)
     values ($1, $2, $3, $4, 'submitted', 'github_url', 'unverified', 'https://github.com/o/r')
     returning id`,
    [user, version, item, stage],
  );
  subs.set(key, rows[0].id);
  return rows[0].id;
}
const create = async (
  user: string | null,
  item = items[0],
  contentBytes = 100,
) =>
  call('POST', user, '/v1/check-jobs', {
    submissionId: await submission(user ?? database.userA, item),
    contentBytes,
  });
const report = (user: string, id: string, body: object) =>
  call('POST', user, `/v1/check-jobs/${id}/result`, body);
const reset = () =>
  database.client.query('delete from public.assignment_check_jobs');
const rows = () =>
  database.client
    .query<Record<string, unknown>>(
      'select * from public.assignment_check_jobs',
    )
    .then((r) => r.rows);

test('AC2: requires auth; creates a queued unverified job (201)', async () => {
  await reset();
  assert.equal((await create(null)).statusCode, 401);
  const res = await create(database.userA);
  assert.equal(res.statusCode, 201);
  const { job } = res.json();
  assert.equal(job.status, 'queued');
  assert.equal(job.verified, false);
  assert.equal(job.resultSource, 'browser');
  assert.equal(job.verificationStatus, 'unverified');
  assert.equal((await rows()).length, 1);
});

test('AC2: second active job for the same assignment is 409 and writes no row', async () => {
  await reset();
  assert.equal((await create(database.userA)).statusCode, 201);
  const second = await create(database.userA);
  assert.equal(second.statusCode, 409);
  assert.equal((await rows()).length, 1);
});

test('AC3: submission above 1 MB is 413 before any insert', async () => {
  await reset();
  const res = await create(database.userA, items[0], 1024 * 1024 + 1);
  assert.equal(res.statusCode, 413);
  assert.equal((await rows()).length, 0);
});

test('AC3: 11th job in an hour is 429 with Retry-After (survives a new app instance)', async () => {
  await reset();
  const sub = await submission(database.userA);
  await database.client.query(
    `insert into public.assignment_check_jobs (user_id, submission_id, content_item_id, state, created_at, updated_at)
     select $1, $2, $3, 'failed', now() - interval '5 minutes', now() - interval '5 minutes' from generate_series(1, 10)`,
    [database.userA, sub, items[0]],
  );
  const res = await create(database.userA);
  assert.equal(res.statusCode, 429);
  assert.ok(Number(res.headers['retry-after']) > 0);
  assert.equal((await rows()).length, 10);
});

test('AC3: 500 jobs in a day globally is 429 with Retry-After', async () => {
  await reset();
  const sub = await submission(database.userB);
  await database.client.query(
    `insert into public.assignment_check_jobs (user_id, submission_id, content_item_id, state, created_at, updated_at)
     select $1, $2, $3, 'failed', now() - interval '3 hours', now() - interval '3 hours' from generate_series(1, 500)`,
    [database.userB, sub, items[0]],
  );
  const res = await create(database.userA);
  assert.equal(res.statusCode, 429);
  assert.ok(Number(res.headers['retry-after']) > 0);
  assert.equal(
    (await rows()).filter((r) => r.user_id === database.userA).length,
    0,
  );
});

test('AC5: error report is pending to the learner, error_retryable in the DB, never failed', async () => {
  await reset();
  const { job } = (await create(database.userA)).json();
  assert.equal(
    (await report(database.userA, job.id, { outcome: 'running' })).statusCode,
    200,
  );
  const res = await report(database.userA, job.id, { outcome: 'error' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().job.status, 'pending');
  assert.equal(res.json().job.verified, false);
  assert.equal((await rows())[0].state, 'error_retryable');
  const read = await call('GET', database.userA, `/v1/check-jobs/${job.id}`);
  assert.equal(read.json().job.status, 'pending');
});

test('AC5: after 2 retries the job is needs_review (set server-side)', async () => {
  await reset();
  const { job } = (await create(database.userA)).json();
  let last: Awaited<ReturnType<typeof report>> | undefined;
  for (let i = 0; i < 3; i += 1) {
    await report(database.userA, job.id, { outcome: 'running' });
    last = await report(database.userA, job.id, { outcome: 'error' });
  }
  assert.equal(last?.json().job.status, 'needs_review');
  assert.equal((await rows())[0].state, 'needs_review');
  // the client cannot set it
  const forged = await report(database.userA, job.id, {
    outcome: 'needs_review',
  });
  assert.equal(forged.statusCode, 400);
});

test('AC6: passed/failed are unverified and change nothing else', async () => {
  await reset();
  const before = await database.client.query(
    'select * from public.assignment_submissions order by id',
  );
  const { job } = (await create(database.userA)).json();
  await report(database.userA, job.id, { outcome: 'running' });
  const res = await report(database.userA, job.id, {
    outcome: 'passed',
    criteria,
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().job.status, 'passed');
  assert.equal(res.json().job.verified, false);
  const after = await database.client.query(
    'select * from public.assignment_submissions order by id',
  );
  assert.deepEqual(after.rows, before.rows);
  const tables = await database.client.query<{ n: string }>(
    `select table_name n from information_schema.tables where table_schema = 'public'
     and table_name in ('stage_progress','xp_events','xp_ledger')`,
  );
  for (const { n } of tables.rows) {
    const c = await database.client.query<{ c: number }>(
      `select count(*)::int c from public.${n}`,
    );
    assert.equal(c.rows[0].c, 0, `${n} untouched`);
  }
});

test('AC7: another learner reporting or reading gets 404 and no change', async () => {
  await reset();
  const { job } = (await create(database.userA)).json();
  assert.equal(
    (await report(database.userB, job.id, { outcome: 'running' })).statusCode,
    404,
  );
  assert.equal(
    (await call('GET', database.userB, `/v1/check-jobs/${job.id}`)).statusCode,
    404,
  );
  assert.equal(
    (await report(database.userB, randomUUID(), { outcome: 'running' }))
      .statusCode,
    404,
  );
  assert.equal((await rows())[0].state, 'queued');
});

test('AC7: illegal transition is 409; invalid body is 400', async () => {
  await reset();
  const { job } = (await create(database.userA)).json();
  await report(database.userA, job.id, { outcome: 'running' });
  await report(database.userA, job.id, { outcome: 'passed', criteria });
  assert.equal(
    (await report(database.userA, job.id, { outcome: 'running' })).statusCode,
    409,
  );
  assert.equal((await rows())[0].state, 'passed');
  assert.equal(
    (await report(database.userA, job.id, { outcome: 'nope' })).statusCode,
    400,
  );
  assert.equal(
    (await report(database.userA, job.id, { outcome: 'failed', html: '<b>' }))
      .statusCode,
    400,
  );
});

test('AC9: job creation reuses the per-learner submission write limit (429 after the per-window cap)', async () => {
  await reset();
  const codes: number[] = [];
  for (let i = 0; i < 12; i += 1) {
    const res = await create(database.userB, items[1]);
    codes.push(res.statusCode);
    await reset();
  }
  assert.ok(
    codes.slice(0, 10).every((c) => c === 201),
    codes.join(),
  );
  assert.ok(
    codes.slice(10).every((c) => c === 429),
    codes.join(),
  );
});

// --- #109: per-task criteria (spec .abdy/jobs/109/spec.md) -------------------
// checkCriterionById and checksFor come from @elzero/shared; read through
// the namespace so a missing export fails only these tests.

const exampleIds = () =>
  shared.checksFor('local-smoke-assignment').map((c) => c.id);
// A learner of its own, so the per-learner write limit used up by the tests
// above does not apply.
let learner = '';
const learnerC = async () => {
  if (learner) return learner;
  learner = randomUUID();
  await database.client.query('insert into auth.users (id) values ($1)', [
    learner,
  ]);
  return learner;
};

test('#109 AC11: catalog criteria ids are accepted and stored with catalog labels', async () => {
  await reset();
  const ids = exampleIds();
  assert.ok(ids.includes('form-three-inputs'));
  const user = await learnerC();
  const { job } = (await create(user)).json();
  await report(user, job.id, { outcome: 'running' });
  const res = await report(user, job.id, {
    outcome: 'failed',
    criteria: ids.map((id) => ({
      id,
      label: 'Client text',
      passed: id !== 'form-three-inputs',
    })),
  });
  assert.equal(res.statusCode, 200);
  const expected = ids.map((id) => ({
    id,
    label: shared.checkCriterionById(id)?.en,
    passed: id !== 'form-three-inputs',
  }));
  assert.ok(expected.every((c) => c.label && c.label !== 'Client text'));
  assert.deepEqual(res.json().job.criteria, expected);
  assert.equal(res.json().job.status, 'failed');
  assert.deepEqual((await rows())[0].criteria, expected);
  const read = await call('GET', user, `/v1/check-jobs/${job.id}`);
  assert.deepEqual(read.json().job.criteria, expected);
});

test('#109 AC11: an unknown criterion id is 400 invalid_request and changes nothing', async () => {
  await reset();
  const user = await learnerC();
  const { job } = (await create(user)).json();
  await report(user, job.id, { outcome: 'running' });
  const res = await report(user, job.id, {
    outcome: 'passed',
    criteria: [
      ...exampleIds().map((id) => ({ id, label: id, passed: true })),
      { id: 'not-a-criterion', label: 'x', passed: true },
    ],
  });
  assert.equal(res.statusCode, 400);
  assert.equal(res.json().code, 'invalid_request');
  const [row] = await rows();
  assert.equal(row.state, 'running');
});

test('#109 AC12: a passed example-definition job stays unverified browser feedback', async () => {
  await reset();
  const user = await learnerC();
  const { job } = (await create(user)).json();
  await report(user, job.id, { outcome: 'running' });
  const res = await report(user, job.id, {
    outcome: 'passed',
    criteria: exampleIds().map((id) => ({ id, label: id, passed: true })),
  });
  assert.equal(res.statusCode, 200);
  const body = res.json().job;
  assert.equal(body.status, 'passed');
  assert.equal(body.verified, false);
  assert.equal(body.resultSource, 'browser');
  assert.equal(body.verificationStatus, 'unverified');
  const [row] = await rows();
  assert.equal(row.result_source, 'browser');
  assert.equal(row.verification_status, 'unverified');
});

test('#109 r2: a stored job whose criterion id left the catalog still reads back (GET)', async () => {
  await reset();
  const user = await learnerC();
  const { job } = (await create(user)).json();
  await report(user, job.id, { outcome: 'running' });
  await report(user, job.id, {
    outcome: 'failed',
    criteria: [{ id: 'has-title', label: 'x', passed: false }],
  });
  assert.equal(shared.checkCriterionById('retired-criterion'), undefined);
  const stored = [
    { id: 'has-title', label: 'The page has a title', passed: false },
    { id: 'retired-criterion', label: 'An old catalog label', passed: true },
  ];
  await database.client.query(
    'update public.assignment_check_jobs set criteria = $1::jsonb where id = $2',
    [JSON.stringify(stored), job.id],
  );
  const read = await call('GET', user, `/v1/check-jobs/${job.id}`);
  assert.equal(read.statusCode, 200);
  assert.deepEqual(read.json().job.criteria, stored);
  assert.equal(read.json().job.verified, false);
});

// --- #125 125a: JavaScript exercise criteria (spec .abdy/jobs/125/spec.md AC7) ---
// A browser JS check reports like an HTML/CSS one: catalog ids, catalog
// labels, unverified, browser source, and nothing else changes.

let jsLearner = '';
const learnerJs = async () => {
  if (jsLearner) return jsLearner;
  jsLearner = randomUUID();
  await database.client.query('insert into auth.users (id) values ($1)', [
    jsLearner,
  ]);
  return jsLearner;
};
const jsIds = () =>
  [
    'javascript.assignment-001',
    'javascript.assignment-002',
    'javascript.assignment-003',
  ].flatMap((key) => shared.checksFor(key).map((c) => c.id));

test('#125 AC7: JavaScript criterion ids are accepted and stored with catalog labels', async () => {
  await reset();
  const ids = jsIds();
  assert.ok(ids.length >= 3);
  assert.ok(ids.every((id) => id.startsWith('js-')));
  const user = await learnerJs();
  const { job } = (await create(user)).json();
  await report(user, job.id, { outcome: 'running' });
  const res = await report(user, job.id, {
    outcome: 'failed',
    criteria: ids.map((id, i) => ({
      id,
      label: 'Client text',
      passed: i > 0,
    })),
  });
  assert.equal(res.statusCode, 200, res.body);
  const expected = ids.map((id, i) => ({
    id,
    label: shared.checkCriterionById(id)?.en,
    passed: i > 0,
  }));
  assert.ok(expected.every((c) => c.label && c.label !== 'Client text'));
  assert.deepEqual(res.json().job.criteria, expected);
  assert.deepEqual((await rows())[0].criteria, expected);
});

test('#125 AC7: a forged all-passed JavaScript report stays unverified browser feedback and changes nothing else', async () => {
  await reset();
  const user = await learnerJs();
  const before = await database.client.query(
    'select * from public.assignment_submissions order by id',
  );
  const { job } = (await create(user)).json();
  await report(user, job.id, { outcome: 'running' });
  const res = await report(user, job.id, {
    outcome: 'passed',
    criteria: jsIds().map((id) => ({ id, label: id, passed: true })),
  });
  assert.equal(res.statusCode, 200);
  const body = res.json().job;
  assert.equal(body.status, 'passed');
  assert.equal(body.verified, false);
  assert.equal(body.resultSource, 'browser');
  assert.equal(body.verificationStatus, 'unverified');
  const [row] = await rows();
  assert.equal(row.result_source, 'browser');
  assert.equal(row.verification_status, 'unverified');
  const after = await database.client.query(
    'select * from public.assignment_submissions order by id',
  );
  assert.deepEqual(after.rows, before.rows);
  for (const table of [
    'stage_progress',
    'xp_events',
    'xp_ledger',
    'manual_reviews',
    'streak_days',
  ]) {
    const exists = await database.client.query<{ n: string | null }>(
      'select to_regclass($1)::text n',
      [`public.${table}`],
    );
    if (!exists.rows[0].n) continue;
    const c = await database.client.query<{ c: number }>(
      `select count(*)::int c from public.${table}`,
    );
    assert.equal(c.rows[0].c, 0, `${table} untouched`);
  }
});

test('#125 AC3: a timed-out JavaScript run (error report) is pending, error_retryable, never failed', async () => {
  await reset();
  const user = await learnerJs();
  const { job } = (await create(user)).json();
  await report(user, job.id, { outcome: 'running' });
  const res = await report(user, job.id, { outcome: 'error' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().job.status, 'pending');
  const [row] = await rows();
  assert.equal(row.state, 'error_retryable');
});

// --- #125 125b: React exercise criteria (spec .abdy/jobs/125/spec.md AC7, AC18) ---
// A browser React check reports like the others: catalog ids and labels,
// unverified browser feedback.

test('#125 125b: React criterion ids are accepted, stored with catalog labels and stay unverified', async () => {
  await reset();
  const ids = ['reactjs.assignment-05', 'reactjs.assignment-06'].flatMap(
    (key) => shared.checksFor(key).map((c) => c.id),
  );
  assert.ok(ids.length >= 2);
  assert.ok(ids.every((id) => id.startsWith('react-')));
  const user = await learnerJs();
  const { job } = (await create(user)).json();
  await report(user, job.id, { outcome: 'running' });
  const res = await report(user, job.id, {
    outcome: 'passed',
    criteria: ids.map((id) => ({ id, label: 'Client text', passed: true })),
  });
  assert.equal(res.statusCode, 200, res.body);
  const body = res.json().job;
  assert.deepEqual(
    body.criteria,
    ids.map((id) => ({
      id,
      label: shared.checkCriterionById(id)?.en,
      passed: true,
    })),
  );
  assert.equal(body.verified, false);
  assert.equal(body.resultSource, 'browser');
  assert.equal(body.verificationStatus, 'unverified');
  const [row] = await rows();
  assert.equal(row.verification_status, 'unverified');
});
