import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Transaction } from '@electric-sql/pglite';
import * as shared from '@elzero/shared';
import { createGradingJobStore, type GradingJobStore } from './index.js';
import { createTestDatabase } from './testing.js';

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let store: GradingJobStore;
const items: string[] = [];
let version = '';
let stage = '';
const submissions = new Map<string, string>();

const criteria = [{ id: 'has-h1', label: 'Has an h1', passed: true }];

async function submission(user: string, item: string) {
  const key = `${user}:${item}`;
  const known = submissions.get(key);
  if (known) return known;
  const { rows } = await database.client.query<{ id: string }>(
    `insert into public.assignment_submissions (user_id, content_version_id, content_item_id,
      stage_version_id, status, evidence_source, verification_status, github_url)
     values ($1, $2, $3, $4, 'submitted', 'github_url', 'unverified', 'https://github.com/o/r')
     returning id`,
    [user, version, item, stage],
  );
  submissions.set(key, rows[0].id);
  return rows[0].id;
}
async function create(user: string, item = items[0], contentBytes = 100) {
  return store.createJob(user, {
    submissionId: await submission(user, item),
    contentBytes,
  });
}
async function createOk(user: string, item = items[0]) {
  const result = await create(user, item);
  if (result.outcome !== 'ok')
    throw new Error(`expected ok, got ${result.outcome}`);
  return result;
}
const asUser = <T>(sub: string, fn: (tx: Transaction) => Promise<T>) =>
  database.client.transaction(async (tx) => {
    await tx.query('set local role authenticated');
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({ sub, role: 'authenticated' }),
    ]);
    return fn(tx);
  });
const jobRows = (where = 'true', params: unknown[] = []) =>
  database.client
    .query<Record<string, unknown>>(
      `select * from public.assignment_check_jobs where ${where}`,
      params,
    )
    .then((r) => r.rows);
const reset = () =>
  database.client.query('delete from public.assignment_check_jobs');

before(async () => {
  database = await createTestDatabase();
  store = createGradingJobStore(database.db);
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
});
after(() => database.close());

test('AC1: table, CHECK states, forced RLS, browser/unverified defaults', async () => {
  await reset();
  const created = await create(database.userA);
  assert.equal(created.outcome, 'ok');
  const [row] = await jobRows();
  assert.equal(row.state, 'queued');
  assert.equal(row.attempt_count, 0);
  assert.equal(row.result_source, 'browser');
  assert.equal(row.verification_status, 'unverified');
  assert.equal(row.user_id, database.userA);
  const { rows } = await database.client.query<{
    relforcerowsecurity: boolean;
    relrowsecurity: boolean;
  }>(
    "select relrowsecurity, relforcerowsecurity from pg_class where oid = 'public.assignment_check_jobs'::regclass",
  );
  assert.deepEqual(rows[0], {
    relrowsecurity: true,
    relforcerowsecurity: true,
  });
  const bad = (set: string) =>
    database.client.query(`update public.assignment_check_jobs set ${set}`);
  await assert.rejects(bad("state = 'bogus'"), /check constraint/);
  await assert.rejects(bad("result_source = 'worker'"), /check constraint/);
  await assert.rejects(
    bad("verification_status = 'verified'"),
    /check constraint/,
  );
});

test('AC1: own-row select only; no direct writes by authenticated', async () => {
  await reset();
  await create(database.userA);
  await create(database.userB);
  const own = await asUser<{ rows: { user_id: string }[] }>(
    database.userA,
    (tx) => tx.query('select user_id from public.assignment_check_jobs'),
  );
  assert.ok(own.rows.length >= 1);
  assert.ok(own.rows.every((r) => r.user_id === database.userA));
  await assert.rejects(
    asUser(database.userA, (tx) =>
      tx.query("update public.assignment_check_jobs set state = 'passed'"),
    ),
    /permission denied/,
  );
  await assert.rejects(
    asUser(database.userA, (tx) =>
      tx.query('delete from public.assignment_check_jobs'),
    ),
    /permission denied/,
  );
});

test('AC1: private functions are not executable by authenticated', async () => {
  await assert.rejects(
    asUser(database.userA, (tx) =>
      tx.query('select grading_private.get_job($1, $2)', [
        database.userA,
        randomUUID(),
      ]),
    ),
    /permission denied/,
  );
});

test('AC2: second active job for the same learner+assignment is rejected, nothing written', async () => {
  await reset();
  assert.equal((await create(database.userA)).outcome, 'ok');
  const second = await create(database.userA);
  assert.equal(second.outcome, 'active_conflict');
  assert.equal((await jobRows()).length, 1);
  // other assignment and other learner are fine
  assert.equal((await create(database.userA, items[1])).outcome, 'ok');
  assert.equal((await create(database.userB)).outcome, 'ok');
});

test('AC2: a partial unique index enforces it below the function', async () => {
  await reset();
  await create(database.userA);
  const [row] = await jobRows();
  await assert.rejects(
    database.client.query(
      `insert into public.assignment_check_jobs (user_id, submission_id, content_item_id, state)
       values ($1, $2, $3, 'running')`,
      [database.userA, row.submission_id, row.content_item_id],
    ),
    /unique|duplicate/,
  );
  await database.client.query(
    "update public.assignment_check_jobs set state = 'passed'",
  );
  assert.equal((await create(database.userA)).outcome, 'ok');
});

test('AC3: submission above 1 MB is too_large, no insert; exactly 1 MB is fine', async () => {
  await reset();
  const over = await create(database.userA, items[0], 1024 * 1024 + 1);
  assert.equal(over.outcome, 'too_large');
  assert.equal((await jobRows()).length, 0);
  assert.equal(
    (await create(database.userA, items[0], 1024 * 1024)).outcome,
    'ok',
  );
});

test('AC3: 11th job in an hour for one learner is learner_limited with retryAfterSeconds', async () => {
  await reset();
  const [row] = [await submission(database.userA, items[0])];
  await database.client.query(
    `insert into public.assignment_check_jobs (user_id, submission_id, content_item_id, state, created_at, updated_at)
     select $1, $2, $3, 'failed', now() - interval '5 minutes', now() - interval '5 minutes' from generate_series(1, 10)`,
    [database.userA, row, items[0]],
  );
  const result = await create(database.userA);
  assert.equal(result.outcome, 'learner_limited');
  if (result.outcome === 'learner_limited') {
    assert.ok(result.retryAfterSeconds > 0 && result.retryAfterSeconds <= 3600);
  }
  assert.equal((await jobRows()).length, 10);
  // old rows do not count: only the hour window
  await database.client.query(
    "update public.assignment_check_jobs set created_at = now() - interval '2 hours'",
  );
  assert.equal((await create(database.userA)).outcome, 'ok');
  // another learner is unaffected
  assert.equal((await create(database.userB)).outcome, 'ok');
});

test('AC3: 500 jobs in a day globally is global_limited with retryAfterSeconds', async () => {
  await reset();
  const sub = await submission(database.userB, items[0]);
  await database.client.query(
    `insert into public.assignment_check_jobs (user_id, submission_id, content_item_id, state, created_at, updated_at)
     select $1, $2, $3, 'failed', now() - interval '3 hours', now() - interval '3 hours' from generate_series(1, 500)`,
    [database.userB, sub, items[0]],
  );
  const result = await create(database.userA);
  assert.equal(result.outcome, 'global_limited');
  if (result.outcome === 'global_limited') {
    assert.ok(
      result.retryAfterSeconds > 0 && result.retryAfterSeconds <= 86400,
    );
  }
  assert.equal((await jobRows('user_id = $1', [database.userA])).length, 0);
});

test('AC5: error report gives error_retryable, never failed; 3rd error (after 2 retries) gives needs_review', async () => {
  await reset();
  const created = await create(database.userA);
  assert.equal(created.outcome, 'ok');
  const id = created.outcome === 'ok' ? created.job.id : '';
  for (const expected of [
    'error_retryable',
    'error_retryable',
    'needs_review',
  ]) {
    const running = await store.reportResult(database.userA, id, {
      outcome: 'running',
    });
    assert.equal(running.outcome, 'ok');
    const err = await store.reportResult(database.userA, id, {
      outcome: 'error',
    });
    assert.equal(err.outcome, 'ok');
    const [row] = await jobRows('id = $1', [id]);
    assert.equal(row.state, expected);
    assert.notEqual(row.state, 'failed');
  }
  const [row] = await jobRows('id = $1', [id]);
  assert.equal(row.attempt_count, 3);
  // needs_review is terminal and set by the DB, not the client
  const again = await store.reportResult(database.userA, id, {
    outcome: 'running',
  });
  assert.equal(again.outcome, 'invalid_transition');
});

test('AC5: error_retryable is not an active state (a new job may be created)', async () => {
  await reset();
  const created = await createOk(database.userA);
  await store.reportResult(database.userA, created.job.id, {
    outcome: 'running',
  });
  await store.reportResult(database.userA, created.job.id, {
    outcome: 'error',
  });
  assert.equal((await create(database.userA)).outcome, 'ok');
});

test('AC5: queued/running older than 30 s read as error_retryable and free the active slot', async () => {
  await reset();
  const created = await createOk(database.userA);
  await database.client.query(
    "update public.assignment_check_jobs set updated_at = now() - interval '31 seconds'",
  );
  const read = await store.getJob(database.userA, created.job.id);
  assert.equal(read.outcome, 'ok');
  assert.equal(
    (await jobRows('id = $1', [created.job.id]))[0].state,
    'error_retryable',
  );
  // and on create, without a prior read
  await reset();
  await create(database.userA);
  await database.client.query(
    "update public.assignment_check_jobs set state = 'running', updated_at = now() - interval '31 seconds'",
  );
  assert.equal((await create(database.userA)).outcome, 'ok');
});

test('AC6: passed/failed are stored unverified and never touch submissions', async () => {
  await reset();
  const before = await database.client.query(
    'select * from public.assignment_submissions order by id',
  );
  const created = await createOk(database.userA);
  await store.reportResult(database.userA, created.job.id, {
    outcome: 'running',
  });
  const done = await store.reportResult(database.userA, created.job.id, {
    outcome: 'passed',
    criteria,
  });
  assert.equal(done.outcome, 'ok');
  const [row] = await jobRows('id = $1', [created.job.id]);
  assert.equal(row.state, 'passed');
  assert.equal(row.verification_status, 'unverified');
  assert.equal(row.result_source, 'browser');
  const after = await database.client.query(
    'select * from public.assignment_submissions order by id',
  );
  assert.deepEqual(after.rows, before.rows);
  const failed = await createOk(database.userA, items[1]);
  await store.reportResult(database.userA, failed.job.id, {
    outcome: 'running',
  });
  await store.reportResult(database.userA, failed.job.id, {
    outcome: 'failed',
    criteria,
  });
  assert.equal((await jobRows('id = $1', [failed.job.id]))[0].state, 'failed');
});

test('AC7: foreign job is not_found with no change; illegal transitions are refused', async () => {
  await reset();
  const created = await createOk(database.userA);
  const id = created.job.id as string;
  const foreign = await store.reportResult(database.userB, id, {
    outcome: 'running',
  });
  assert.equal(foreign.outcome, 'not_found');
  assert.equal((await store.getJob(database.userB, id)).outcome, 'not_found');
  assert.equal(
    (
      await store.reportResult(database.userA, randomUUID(), {
        outcome: 'running',
      })
    ).outcome,
    'not_found',
  );
  assert.equal((await jobRows('id = $1', [id]))[0].state, 'queued');
  // queued cannot jump to passed
  assert.equal(
    (
      await store.reportResult(database.userA, id, {
        outcome: 'passed',
        criteria,
      })
    ).outcome,
    'invalid_transition',
  );
  await store.reportResult(database.userA, id, { outcome: 'running' });
  await store.reportResult(database.userA, id, { outcome: 'passed', criteria });
  const back = await store.reportResult(database.userA, id, {
    outcome: 'running',
  });
  assert.equal(back.outcome, 'invalid_transition');
  assert.equal((await jobRows('id = $1', [id]))[0].state, 'passed');
});

test('round 2: a late result after the wall limit is refused; labels come from the server', async () => {
  await reset();
  const late = await createOk(database.userA);
  await store.reportResult(database.userA, late.job.id, { outcome: 'running' });
  await database.client.query(
    "update public.assignment_check_jobs set updated_at = now() - interval '31 seconds'",
  );
  const refused = await store.reportResult(database.userA, late.job.id, {
    outcome: 'passed',
    criteria,
  });
  assert.equal(refused.outcome, 'invalid_transition');
  assert.equal(
    (await jobRows('id = $1', [late.job.id]))[0].state,
    'error_retryable',
  );
  const fresh = await createOk(database.userA, items[1]);
  await store.reportResult(database.userA, fresh.job.id, {
    outcome: 'running',
  });
  await store.reportResult(database.userA, fresh.job.id, {
    outcome: 'passed',
    criteria: [{ id: 'has-h1', label: 'Client text', passed: true }],
  });
  const [row] = await jobRows('id = $1', [fresh.job.id]);
  assert.deepEqual(row.criteria, [
    { id: 'has-h1', label: 'The page has one h1 heading', passed: true },
  ]);
});

// --- #109: per-task criteria (spec .abdy/jobs/109/spec.md) -------------------
// checksFor and checkCriterionById come from @elzero/shared; read through
// the namespace so a missing export fails only these tests.

const exampleCriteria = () => shared.checksFor('local-smoke-assignment');

test('#109 AC11: catalog criteria are stored with the catalog label, never the client text', async () => {
  await reset();
  const created = await createOk(database.userA);
  await store.reportResult(database.userA, created.job.id, {
    outcome: 'running',
  });
  const ids = exampleCriteria().map((c) => c.id);
  assert.ok(ids.includes('has-form'));
  const done = await store.reportResult(database.userA, created.job.id, {
    outcome: 'failed',
    criteria: ids.map((id) => ({
      id,
      label: 'Client text',
      passed: id === 'has-title',
    })),
  });
  assert.equal(done.outcome, 'ok');
  const [row] = await jobRows('id = $1', [created.job.id]);
  assert.deepEqual(
    row.criteria,
    ids.map((id) => ({
      id,
      label: shared.checkCriterionById(id)?.en,
      passed: id === 'has-title',
    })),
  );
  assert.ok(
    (row.criteria as { label: string }[]).every(
      (c) => typeof c.label === 'string' && c.label !== 'Client text',
    ),
  );
  // A generic id keeps its generic label.
  assert.equal(
    (row.criteria as { id: string; label: string }[]).find(
      (c) => c.id === 'has-title',
    )?.label,
    'The page has a title',
  );
});

test('#109 AC12: a passed example-definition job changes no submission, progress, XP or streak', async () => {
  await reset();
  const tables = (
    await database.client.query<{ n: string }>(
      `select table_name n from information_schema.tables where table_schema = 'public'
       and table_name in ('assignment_submissions', 'stage_progress', 'xp_ledger', 'streak_days')
       order by table_name`,
    )
  ).rows.map((r) => r.n);
  assert.deepEqual(tables, [
    'assignment_submissions',
    'stage_progress',
    'streak_days',
    'xp_ledger',
  ]);
  const snapshot = async () => {
    const out: Record<string, unknown[]> = {};
    for (const n of tables)
      out[n] = (
        await database.client.query(`select * from public.${n} order by 1`)
      ).rows;
    return out;
  };
  const created = await createOk(database.userA);
  const before = await snapshot();
  await store.reportResult(database.userA, created.job.id, {
    outcome: 'running',
  });
  const done = await store.reportResult(database.userA, created.job.id, {
    outcome: 'passed',
    criteria: exampleCriteria().map(({ id }) => ({
      id,
      label: id,
      passed: true,
    })),
  });
  assert.equal(done.outcome, 'ok');
  if (done.outcome === 'ok') {
    assert.equal(done.job.state, 'passed');
    assert.equal(done.job.resultSource, 'browser');
    assert.equal(done.job.verificationStatus, 'unverified');
  }
  const [row] = await jobRows('id = $1', [created.job.id]);
  assert.equal(row.state, 'passed');
  assert.equal(row.result_source, 'browser');
  assert.equal(row.verification_status, 'unverified');
  assert.deepEqual(await snapshot(), before);
});

test('#109 r2: a stored job whose criterion id left the catalog still reads back', async () => {
  await reset();
  const created = await createOk(database.userA);
  await store.reportResult(database.userA, created.job.id, {
    outcome: 'running',
  });
  await store.reportResult(database.userA, created.job.id, {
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
    [JSON.stringify(stored), created.job.id],
  );
  const read = await store.getJob(database.userA, created.job.id);
  assert.equal(read.outcome, 'ok');
  assert.deepEqual(read.outcome === 'ok' && read.job.criteria, stored);
});
