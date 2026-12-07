import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createManualReviewStore } from './manual-review.js';
import { createXpStore } from './xp.js';
import { createTestDatabase } from './testing.js';

// B027 AC6: a finalized manual review pass awards XP once, through the store
// the API uses (as elzero_api). A fail awards nothing.
let database: Awaited<ReturnType<typeof createTestDatabase>>;
let versionId = '';
let stageId = '';
let seq = 0;
const q = <R extends Record<string, unknown> = Record<string, string>>(
  text: string,
  params: unknown[] = [],
) => database.client.query<R>(text, params);
const one = async (text: string, params: unknown[]) =>
  (await q<{ id: string }>(text, params)).rows[0].id;
const P = 'manual_review_private';
const good = {
  correctness: 35,
  structure_semantics: 20,
  styling_responsive: 15,
  code_quality: 10,
};
const weak = {
  correctness: 30,
  structure_semantics: 15,
  styling_responsive: 10,
  code_quality: 5,
};

before(async () => {
  database = await createTestDatabase();
  const track = await one(
    `insert into public.tracks (key) values ('front-end') returning id`,
    [],
  );
  versionId = await one(
    `insert into public.content_versions (track_id, label) values ($1, 'v') returning id`,
    [track],
  );
  stageId = await one(
    `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
     values ($1, 'base', 1, 'base') returning id`,
    [versionId],
  );
});
after(() => database.close());

async function user() {
  const id = randomUUID();
  await q('insert into auth.users (id) values ($1)', [id]);
  return id;
}
async function submission(learner: string, key: string) {
  const item =
    (
      await q<{ id: string }>(
        `select id from public.content_items where item_key = $1`,
        [key],
      )
    ).rows[0]?.id ??
    (await one(
      `insert into public.content_items
       (stage_version_id, content_version_id, item_key, kind, position, title_en)
       values ($1, $2, $3, 'assignment', $4, $3) returning id`,
      [stageId, versionId, key, ++seq],
    ));
  return one(
    `insert into public.assignment_submissions
     (user_id, content_version_id, content_item_id, stage_version_id, status,
      evidence_source, verification_status, github_url)
     values ($1, $2, $3, $4, 'submitted', 'github_url', 'unverified',
      'https://github.com/owner/repo') returning id`,
    [learner, versionId, item, stageId],
  );
}
// Opens, claims and scores a review as postgres, then finalizes it through
// the store as elzero_api.
async function finalize(
  reviewer: string,
  sub: string,
  reason: string,
  scores: object,
) {
  const review = (
    await q<{ r: { id: string } }>(`select ${P}.open_review($1, $2) as r`, [
      sub,
      reason,
    ])
  ).rows[0].r.id;
  await score(reviewer, review, scores);
  return review;
}
async function score(reviewer: string, review: string, scores: object) {
  await q(`select ${P}.claim_review($1, $2, 1)`, [reviewer, review]);
  await q(`select ${P}.save_scores($1, $2, $3, 'ok')`, [
    reviewer,
    review,
    JSON.stringify(scores),
  ]);
  await database.client.exec('set session authorization elzero_api');
  try {
    const result = await createManualReviewStore(database.db).finalize(
      reviewer,
      review,
    );
    assert.equal(result.outcome, 'ok');
  } finally {
    await database.client.exec('set session authorization postgres');
  }
}
const ledger = async (learner: string) =>
  (
    await q<{ event_kind: string; source_id: string; xp: number }>(
      'select event_kind, source_id, xp from public.xp_ledger where user_id = $1 order by created_at',
      [learner],
    )
  ).rows;

test('a passed project review awards project_accepted once per assignment', async () => {
  const reviewer = await user();
  await q(`select ${P}.set_reviewer($1, true)`, [reviewer]);
  const learner = await user();
  await finalize(
    reviewer,
    await submission(learner, 'task.p'),
    'project_submission',
    good,
  );
  // A resubmission of the same assignment that passes again earns nothing.
  await finalize(
    reviewer,
    await submission(learner, 'task.p'),
    'project_submission',
    good,
  );
  assert.deepEqual(await ledger(learner), [
    { event_kind: 'project_accepted', source_id: 'task.p', xp: 60 },
  ]);
});

test('a passed failed-check review awards assignment_pass; a fail awards nothing', async () => {
  const reviewer = await user();
  await q(`select ${P}.set_reviewer($1, true)`, [reviewer]);
  const learner = await user();
  await finalize(
    reviewer,
    await submission(learner, 'task.f'),
    'check_failed',
    weak,
  );
  assert.deepEqual(await ledger(learner), []);
  await finalize(
    reviewer,
    await submission(learner, 'task.c'),
    'check_failed',
    good,
  );
  assert.deepEqual(await ledger(learner), [
    { event_kind: 'assignment_pass', source_id: 'task.c', xp: 20 },
  ]);
});

test('a passed appeal of a failed project review awards project_accepted', async () => {
  const [first, second, learner] = [await user(), await user(), await user()];
  for (const reviewer of [first, second])
    await q(`select ${P}.set_reviewer($1, true)`, [reviewer]);
  const original = await finalize(
    first,
    await submission(learner, 'task.a'),
    'project_submission',
    weak,
  );
  const appeal = (
    await q<{ r: { id: string } }>(`select ${P}.appeal_review($1, $2) as r`, [
      learner,
      original,
    ])
  ).rows[0].r.id;
  await score(second, appeal, good);
  assert.deepEqual(await ledger(learner), [
    { event_kind: 'project_accepted', source_id: 'task.a', xp: 60 },
  ]);
});

test('badges: server-completed stages and unreversed awards only', async () => {
  const learner = await user();
  const other = await one(
    `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
     values ($1, 'other', 2, 'other') returning id`,
    [versionId],
  );
  // Learners read stage keys of the published version only (0003).
  await q(
    `update public.content_versions set status = 'published' where id = $1`,
    [versionId],
  );
  await q(
    `insert into public.stage_progress (user_id, content_version_id, stage_version_id, source, outcome)
     values ($1, $2, $3, 'server', 'completed_learning'),
            ($1, $2, $4, 'self_report', 'completed_learning')`,
    [learner, versionId, stageId, other],
  );
  const xp = createXpStore(database.db);
  await xp.award(learner, 'assignment_pass', 'task.b');
  await xp.award(learner, 'project_accepted', 'task.q');
  const award = (
    await q<{ id: string }>(
      `select id from public.xp_ledger where user_id = $1 and source_id = 'task.b'`,
      [learner],
    )
  ).rows[0].id;
  await q(`select xp_private.reverse($1, $2, 'mistake', null)`, [
    learner,
    award,
  ]);
  const rewards = await xp.rewardsFor(learner);
  assert.deepEqual(rewards.badges.sort(), [
    'first_project',
    'stage_complete:base',
  ]);
  assert.equal(rewards.balance, 60);
  assert.equal(rewards.level, 2);
});
