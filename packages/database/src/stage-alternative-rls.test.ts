import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createStageAlternativeStore } from './stage-alternative.js';
import { createTestDatabase } from './testing.js';

// Real roles: the API role writes only through the private function.
let database: Awaited<ReturnType<typeof createTestDatabase>>;
let version = '';
let stage = '';
let item = '';
const config = { s: ['s.a-01'] };

const q = (text: string, params: unknown[] = []) =>
  database.client.query<{ id: string }>(text, params);
const id = async (text: string, params: unknown[]) =>
  (await q(text, params)).rows[0].id;
async function asRole<T>(role: string, fn: () => Promise<T>) {
  await database.client.exec(`set session authorization ${role}`);
  try {
    return await fn();
  } finally {
    await database.client.exec('set session authorization postgres');
  }
}
async function passedUser() {
  const user = crypto.randomUUID();
  await q('insert into auth.users (id) values ($1)', [user]);
  const submission = await id(
    `insert into public.assignment_submissions (user_id, content_version_id, content_item_id,
      stage_version_id, status, evidence_source, verification_status, github_url)
     values ($1, $2, $3, $4, 'submitted', 'github_url', 'unverified', 'https://github.com/o/r') returning id`,
    [user, version, item, stage],
  );
  await q(
    `insert into public.assignment_check_jobs (user_id, submission_id, content_item_id, state)
     values ($1, $2, $3, 'passed')`,
    [user, submission, item],
  );
  return user;
}
const rowCount = async (user: string) =>
  (
    await q('select 1 as id from public.stage_progress where user_id = $1', [
      user,
    ])
  ).rows.length;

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
  stage = await id(
    `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
     values ($1, 's', 1, 's') returning id`,
    [version],
  );
  item = await id(
    `insert into public.content_items (stage_version_id, content_version_id, item_key, kind, position, title_en)
     values ($1, $2, 's.a-01', 'assignment', 1, 'a') returning id`,
    [stage, version],
  );
  await q(
    "update public.content_versions set status = 'published' where id = $1",
    [version],
  );
});
after(() => database.close());

test('elzero_api completes a stage through the store', async () => {
  const user = await passedUser();
  const result = await asRole('elzero_api', () =>
    createStageAlternativeStore(database.db, config).evaluate(
      user,
      version,
      stage,
    ),
  );
  assert.equal(result, 'completed_alternative');
  assert.equal(await rowCount(user), 1);
});

test('elzero_api cannot insert or update stage_progress directly', async () => {
  const user = await passedUser();
  await assert.rejects(
    asRole('elzero_api', () =>
      q(
        `insert into public.stage_progress values ($1, $2, $3, 'server', 'completed_alternative')`,
        [user, version, stage],
      ),
    ),
    /permission denied/,
  );
  await assert.rejects(
    asRole('elzero_api', () =>
      q("update public.stage_progress set outcome = 'completed_learning'"),
    ),
    /permission denied/,
  );
  assert.equal(await rowCount(user), 0);
});

for (const role of ['authenticated', 'anon', 'service_role']) {
  test(`${role} cannot execute the private function`, async () => {
    const user = await passedUser();
    await assert.rejects(
      asRole(role, () =>
        q(
          `select stage_alternative_private.complete($1, $2, $3, array['s.a-01'])`,
          [user, version, stage],
        ),
      ),
      /permission denied/,
    );
    assert.equal(await rowCount(user), 0);
  });
}

test('a key outside the stage never completes it', async () => {
  const user = await passedUser();
  const result = await asRole(
    'elzero_api',
    async () =>
      (
        await database.client.query<{ r: string }>(
          `select stage_alternative_private.complete($1, $2, $3, array['s.a-01', 'other']) as r`,
          [user, version, stage],
        )
      ).rows[0].r,
  );
  assert.equal(result, 'not_completed');
  assert.equal(await rowCount(user), 0);
});

test('a non-completed row becomes completed_alternative once all tasks pass', async () => {
  for (const [source, outcome] of [
    ['self_report', 'completed_alternative'],
    ['self_report', 'incomplete'],
    ['external_unverified', 'completed_learning'],
    ['server', 'incomplete'],
    ['server', 'pending'],
  ]) {
    const user = await passedUser();
    await q('insert into public.stage_progress values ($1, $2, $3, $4, $5)', [
      user,
      version,
      stage,
      source,
      outcome,
    ]);
    const result = await asRole('elzero_api', () =>
      createStageAlternativeStore(database.db, config).evaluate(
        user,
        version,
        stage,
      ),
    );
    assert.equal(result, 'completed_alternative', `${source}/${outcome}`);
    const { rows } = await database.client.query(
      'select source, outcome from public.stage_progress where user_id = $1',
      [user],
    );
    assert.deepEqual(rows, [
      { source: 'server', outcome: 'completed_alternative' },
    ]);
  }
});

test('a server completed_learning row is never changed', async () => {
  const user = await passedUser();
  await q(
    "insert into public.stage_progress values ($1, $2, $3, 'server', 'completed_learning')",
    [user, version, stage],
  );
  const result = await asRole('elzero_api', () =>
    createStageAlternativeStore(database.db, config).evaluate(
      user,
      version,
      stage,
    ),
  );
  assert.equal(result, 'already_completed');
  const { rows } = await database.client.query(
    'select source, outcome from public.stage_progress where user_id = $1',
    [user],
  );
  assert.deepEqual(rows, [{ source: 'server', outcome: 'completed_learning' }]);
});
