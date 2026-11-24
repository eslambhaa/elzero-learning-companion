import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createProgressStore, createStageAccessStore } from './index.js';
import { createStageAlternativeStore } from './stage-alternative.js';
import { createTestDatabase } from './testing.js';

// Contract: createStageAlternativeStore(db, config) where config maps
// stageKey -> required assignment item_keys. evaluate(userId, versionId, stageId)
// resolves to 'completed_alternative' | 'already_completed' | 'not_completed'.
let database: Awaited<ReturnType<typeof createTestDatabase>>;
let version = '';
let n = 0;
const stages: Record<string, string> = {};
const items: Record<string, string> = {};
const config = {
  alt: ['alt.a-01', 'alt.a-02'],
  quiz: ['quiz.a-01'],
  learned: ['learned.a-01'],
  empty: [] as string[],
  // 'absent' has no entry on purpose.
};
const store = () => createStageAlternativeStore(database.db, config);

async function id(text: string, params: unknown[]) {
  return (await database.client.query<{ id: string }>(text, params)).rows[0].id;
}
async function job(user: string, itemKey: string, state: string, age = 0) {
  const submission = await id(
    `insert into public.assignment_submissions (user_id, content_version_id, content_item_id,
      stage_version_id, status, evidence_source, verification_status, github_url)
     select $1, $2, i.id, i.stage_version_id, 'submitted', 'github_url', 'unverified', 'https://github.com/o/r'
     from public.content_items i where i.item_key = $3 returning id`,
    [user, version, itemKey],
  );
  await database.client.query(
    `insert into public.assignment_check_jobs (user_id, submission_id, content_item_id, state, created_at)
     values ($1, $2, $3, $4, now() - ($5 || ' seconds')::interval)`,
    [user, submission, items[itemKey], state, String(age)],
  );
}
async function rows(user: string, stageKey: string) {
  return (
    await database.client.query<{ source: string; outcome: string }>(
      'select source, outcome from public.stage_progress where user_id = $1 and stage_version_id = $2',
      [user, stages[stageKey]],
    )
  ).rows;
}
const run = (user: string, stageKey: string) =>
  store().evaluate(user, version, stages[stageKey]);
async function freshUser() {
  const user = crypto.randomUUID();
  await database.client.query('insert into auth.users (id) values ($1)', [
    user,
  ]);
  n++;
  return user;
}

before(async () => {
  database = await createTestDatabase();
  const track = await id(
    "insert into public.tracks (key) values ('front-end') returning id",
    [],
  );
  version = await id(
    "insert into public.content_versions (track_id, label) values ($1, 'v') returning id",
    [track],
  );
  let pos = 0;
  for (const key of ['alt', 'quiz', 'learned', 'empty', 'absent', 'next']) {
    stages[key] = await id(
      `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
       values ($1, $2, $3, $2) returning id`,
      [version, key, ++pos],
    );
    await database.client.query(
      `insert into public.stage_prerequisite_rules (content_version_id, stage_version_id, review_state)
       values ($1, $2, 'reviewed')`,
      [version, stages[key]],
    );
  }
  await database.client.query(
    `insert into public.stage_prerequisites (content_version_id, stage_version_id, prerequisite_stage_version_id)
     values ($1, $2, $3), ($1, $2, $4)`,
    [version, stages.next, stages.alt, stages.quiz],
  );
  for (const [stage, keys] of Object.entries(config)) {
    for (const [i, key] of keys.entries()) {
      items[key] = await id(
        `insert into public.content_items (stage_version_id, content_version_id, item_key, kind, position, title_en)
         values ($1, $2, $3, 'assignment', $4, $3) returning id`,
        [stages[stage], version, key, i + 1],
      );
    }
  }
  await database.client.query(
    "update public.content_versions set status = 'published' where id = $1",
    [version],
  );
});
after(() => database.close());

test('AC1: all required tasks passed writes a server completed_alternative row and unlocks dependents', async () => {
  const user = await freshUser();
  await job(user, 'alt.a-01', 'passed');
  await job(user, 'alt.a-02', 'passed');
  assert.equal(await run(user, 'alt'), 'completed_alternative');
  assert.deepEqual(await rows(user, 'alt'), [
    { source: 'server', outcome: 'completed_alternative' },
  ]);
  await database.client.query(
    `insert into public.stage_progress values ($1, $2, $3, 'server', 'completed_alternative')
     on conflict do nothing`,
    [user, version, stages.quiz],
  );
  assert.equal(
    await createStageAccessStore(database.db).get(user, version, stages.next),
    'available',
  );
});

test('AC1: only the latest job per task counts', async () => {
  const user = await freshUser();
  await job(user, 'alt.a-01', 'failed', 60);
  await job(user, 'alt.a-01', 'passed', 10);
  await job(user, 'alt.a-02', 'passed', 60);
  await job(user, 'alt.a-02', 'failed', 10);
  assert.equal(await run(user, 'alt'), 'not_completed');
  assert.deepEqual(await rows(user, 'alt'), []);
});

for (const state of [
  'failed',
  'needs_review',
  'queued',
  'running',
  'error_retryable',
]) {
  test(`AC2: a required task in state ${state} writes nothing and keeps the stage locked`, async () => {
    const user = await freshUser();
    await job(user, 'alt.a-01', 'passed');
    await job(user, 'alt.a-02', state);
    assert.equal(await run(user, 'alt'), 'not_completed');
    assert.deepEqual(await rows(user, 'alt'), []);
    assert.equal(
      await createStageAccessStore(database.db).get(user, version, stages.next),
      'locked',
    );
  });
}

test('AC2: a missing required task writes nothing', async () => {
  const user = await freshUser();
  await job(user, 'alt.a-01', 'passed');
  assert.equal(await run(user, 'alt'), 'not_completed');
  assert.deepEqual(await rows(user, 'alt'), []);
});

test('AC2: empty or absent required-task list never completes via alternative', async () => {
  const user = await freshUser();
  assert.equal(await run(user, 'empty'), 'not_completed');
  assert.equal(await run(user, 'absent'), 'not_completed');
  assert.deepEqual(await rows(user, 'empty'), []);
  assert.deepEqual(await rows(user, 'absent'), []);
});

test('AC3: stage with an unverifiable quiz completes via alternative and nothing is verified', async () => {
  const user = await freshUser();
  await job(user, 'quiz.a-01', 'passed');
  assert.equal(await run(user, 'quiz'), 'completed_alternative');
  const { rows: verified } = await database.client.query(
    `select 1 from public.assignment_submissions where user_id = $1 and verification_status = 'verified'
     union all select 1 from public.assignment_check_jobs where user_id = $1 and verification_status <> 'unverified'`,
    [user],
  );
  assert.equal(verified.length, 0);
});

test('AC3: completed_learning is never downgraded to alternative', async () => {
  const user = await freshUser();
  await database.client.query(
    `insert into public.stage_progress values ($1, $2, $3, 'server', 'completed_learning')`,
    [user, version, stages.learned],
  );
  await job(user, 'learned.a-01', 'passed');
  assert.equal(await run(user, 'learned'), 'already_completed');
  assert.deepEqual(await rows(user, 'learned'), [
    { source: 'server', outcome: 'completed_learning' },
  ]);
});

test('AC4: self-reported or external scores never unlock or create completed_alternative', async () => {
  for (const source of ['self_report', 'external_unverified']) {
    const user = await freshUser();
    await database.client.query(
      `insert into public.stage_progress values ($1, $2, $3, $4, 'completed_alternative'),
        ($1, $2, $5, $4, 'completed_learning')`,
      [user, version, stages.alt, source, stages.quiz],
    );
    assert.equal(
      await createStageAccessStore(database.db).get(user, version, stages.next),
      'locked',
    );
    assert.equal(await run(user, 'alt'), 'not_completed');
    const stored = await rows(user, 'alt');
    assert.ok(stored.every((row) => row.source === source));
    const progress = await createProgressStore(database.db).get(user);
    assert.equal(progress.stageUnlock.states.completed, 0);
  }
});

test('AC5: progress shows the stage completed with no verified claim; re-evaluating is idempotent', async () => {
  const user = await freshUser();
  await job(user, 'alt.a-01', 'passed');
  await job(user, 'alt.a-02', 'passed');
  assert.equal(await run(user, 'alt'), 'completed_alternative');
  const again = await run(user, 'alt');
  assert.equal(again, 'already_completed');
  assert.deepEqual(await rows(user, 'alt'), [
    { source: 'server', outcome: 'completed_alternative' },
  ]);
  const progress = await createProgressStore(database.db).get(user);
  assert.equal(progress.stageUnlock.states.completed, 1);
  assert.equal(progress.evidence.byVerification.verified, 0);
});
