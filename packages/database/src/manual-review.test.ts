// Contract tests for migration 0017 (manual review, B021). SQL contract:
//  tables  public.review_rubric_versions(id, version, status draft|approved),
//          public.review_rubric_criteria(rubric_version_id, key, max_points, position),
//          public.manual_review_config(version, pass_threshold),
//          public.manual_reviews(id, user_id, submission_id, reason, state, due_at,
//            created_at, finalized_at, reviewer_id, rubric_version_id, scores,
//            feedback, total, verdict, original_review_id),
//          public.manual_review_audit(id, review_id, actor, action, from_state, to_state, at),
//          manual_review_private.reviewers(user_id)
//  fns     manual_review_private.* (see tests); errors carry review_forbidden,
//          review_conflict, review_not_found or review_invalid in the message.
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Transaction } from '@electric-sql/pglite';
import { createTestDatabase } from './testing.js';

type Fixture = Awaited<ReturnType<typeof createTestDatabase>>;
let database: Fixture;
let itemSeq = 0;
let stageId: string;
let versionId: string;

before(async () => {
  database = await createTestDatabase();
  const q = database.client;
  const one = async (sql: string, p: unknown[]) =>
    (await q.query<{ id: string }>(sql, p)).rows[0].id;
  const track = await one(
    'insert into public.tracks (key) values ($1) returning id',
    ['front-end'],
  );
  versionId = await one(
    'insert into public.content_versions (track_id, label) values ($1, $2) returning id',
    [track, 'v'],
  );
  stageId = await one(
    `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
     values ($1, 'base', 1, 'base') returning id`,
    [versionId],
  );
});
after(async () => database.close());

const P = 'manual_review_private';
async function asApi<T>(fn: () => Promise<T>) {
  await database.client.exec('set session authorization elzero_api');
  try {
    return await fn();
  } finally {
    await database.client.exec('set session authorization postgres');
  }
}
const q = <R extends Record<string, unknown> = Record<string, unknown>>(
  sql: string,
  params: unknown[] = [],
) => database.client.query<R>(sql, params);
// The jsonb a private function returns.
type ReviewJson = { id: string; [column: string]: unknown };
// Calls a private function as elzero_api and returns the jsonb result.
const api = (fn: string, ...args: unknown[]) =>
  asApi(async () => {
    const marks = args.map((_, i) => `$${i + 1}`).join(', ');
    const { rows } = await q<{ r: ReviewJson }>(
      `select ${P}.${fn}(${marks}) as r`,
      args,
    );
    return rows[0].r;
  });
const forbidden = /review_forbidden/;
const conflict = /review_conflict/;
const invalid = /review_invalid/;

async function newUser() {
  const id = randomUUID();
  await q('insert into auth.users (id) values ($1)', [id]);
  return id;
}
async function newReviewer() {
  const id = await newUser();
  await q(`select ${P}.set_reviewer($1, true)`, [id]);
  return id;
}
async function newSubmission(userId: string) {
  const key = `task.${++itemSeq}`;
  const item = (
    await q<{ id: string }>(
      `insert into public.content_items
       (stage_version_id, content_version_id, item_key, kind, position, title_en)
       values ($1, $2, $3, 'assignment', $4, $3) returning id`,
      [stageId, versionId, key, itemSeq],
    )
  ).rows[0].id;
  return (
    await q<{ id: string }>(
      `insert into public.assignment_submissions
       (user_id, content_version_id, content_item_id, stage_version_id, status,
        evidence_source, verification_status, github_url)
       values ($1, $2, $3, $4, 'submitted', 'github_url', 'unverified',
        'https://github.com/owner/repo') returning id`,
      [userId, versionId, item, stageId],
    )
  ).rows[0].id;
}
const good = {
  correctness: 35,
  structure_semantics: 20,
  styling_responsive: 15,
  code_quality: 10,
}; // 80
const weak = {
  correctness: 30,
  structure_semantics: 15,
  styling_responsive: 10,
  code_quality: 5,
}; // 60
async function openReview(reason = 'project_submission') {
  const learner = await newUser();
  const submission = await newSubmission(learner);
  const review = await api('open_review', submission, reason);
  return { learner, submission, review };
}
async function finalized(reviewer: string, scores: object = good) {
  const ctx = await openReview();
  await api('claim_review', reviewer, ctx.review.id, 1);
  await api(
    'save_scores',
    reviewer,
    ctx.review.id,
    JSON.stringify(scores),
    'ok',
  );
  const done = await api('finalize_review', reviewer, ctx.review.id);
  return { ...ctx, done };
}
const audit = async (reviewId: string) =>
  (
    await q<{ action: string; from_state: string | null; to_state: string }>(
      'select action, from_state, to_state from public.manual_review_audit where review_id = $1 order by at, seq',
      [reviewId],
    )
  ).rows;

// AC1
test('AC1: rubric v1 has 4 weighted criteria summing to 100 and is approved', async () => {
  const { rows } = await q<{ key: string; max_points: number }>(
    `select c.key, c.max_points from public.review_rubric_criteria c
     join public.review_rubric_versions v on v.id = c.rubric_version_id
     where v.version = 1 and v.status = 'approved' order by c.position`,
  );
  assert.deepEqual(
    rows.map((r) => [r.key, r.max_points]),
    [
      ['correctness', 40],
      ['structure_semantics', 25],
      ['styling_responsive', 20],
      ['code_quality', 15],
    ],
  );
});

test('AC1: a draft rubric cannot be used to claim a review', async () => {
  await q(
    `insert into public.review_rubric_versions (version, status) values (2, 'draft')`,
  );
  const { review } = await openReview();
  const reviewer = await newReviewer();
  await assert.rejects(api('claim_review', reviewer, review.id, 2), invalid);
});

test('AC1: approving a rubric is operator-only and approved versions are immutable', async () => {
  await assert.rejects(
    asApi(() => q(`select ${P}.approve_rubric(2)`)),
    /permission denied|invalid/,
  );
  // Since 0027 (#37, 37c) a rubric is approved only with criteria totalling
  // 100; v2 copies v1's, so later claims score on the same criteria.
  await q(
    `insert into public.review_rubric_criteria (rubric_version_id, key, max_points, position)
     select (select id from public.review_rubric_versions where version = 2),
            c.key, c.max_points, c.position
       from public.review_rubric_criteria c
       join public.review_rubric_versions v on v.id = c.rubric_version_id
      where v.version = 1`,
  );
  await q(`select ${P}.approve_rubric(2)`);
  const { rows } = await q<{ status: string }>(
    'select status from public.review_rubric_versions where version = 2',
  );
  assert.equal(rows[0].status, 'approved');
  await assert.rejects(
    q(
      `update public.review_rubric_versions set status = 'draft' where version = 1`,
    ),
  );
  await assert.rejects(
    q(`update public.review_rubric_criteria set max_points = 50
       where key = 'correctness' and rubric_version_id =
       (select id from public.review_rubric_versions where version = 1)`),
  );
});

// AC2
test('AC2: opening creates a review_needed row due 72h later, idempotent per reason', async () => {
  const learner = await newUser();
  const submission = await newSubmission(learner);
  const first = await api('open_review', submission, 'project_submission');
  assert.equal(first.state, 'review_needed');
  assert.equal(first.reason, 'project_submission');
  const { rows } = await q<{ ok: boolean }>(
    `select due_at = created_at + interval '72 hours' as ok
     from public.manual_reviews where id = $1`,
    [first.id],
  );
  assert.equal(rows[0].ok, true);
  const again = await api('open_review', submission, 'project_submission');
  assert.equal(again.id, first.id);
  const other = await api('open_review', submission, 'check_failed');
  assert.notEqual(other.id, first.id);
  const n = await q(
    'select 1 from public.manual_reviews where submission_id = $1',
    [submission],
  );
  assert.equal(n.rows.length, 2);
});

test('AC2: an unknown reason is rejected', async () => {
  const learner = await newUser();
  const submission = await newSubmission(learner);
  await assert.rejects(api('open_review', submission, 'whatever'), invalid);
});

// AC3
test('AC3: a non-reviewer cannot claim, score or finalize (raised in the DB function)', async () => {
  const { review } = await openReview();
  const nobody = await newUser();
  await assert.rejects(api('claim_review', nobody, review.id, 1), forbidden);
  await assert.rejects(
    api('save_scores', nobody, review.id, JSON.stringify(good), 'x'),
    forbidden,
  );
  await assert.rejects(api('finalize_review', nobody, review.id), forbidden);
});

test('AC3: reviewer grant is operator-only, audited and revocable', async () => {
  const user = await newUser();
  await assert.rejects(
    asApi(() => q(`select ${P}.set_reviewer($1, true)`, [user])),
    /permission denied|invalid/,
  );
  await q(`select ${P}.set_reviewer($1, true)`, [user]);
  const { review } = await openReview();
  await api('claim_review', user, review.id, 1);
  await q(`select ${P}.set_reviewer($1, false)`, [user]);
  await assert.rejects(
    api('save_scores', user, review.id, JSON.stringify(good), 'x'),
    forbidden,
  );
  const { rows } = await q(
    `select 1 from ${P}.reviewer_audit where target_user_id = $1`,
    [user],
  );
  assert.equal(rows.length, 2);
});

test('AC3: a reviewer cannot review their own submission', async () => {
  const reviewer = await newReviewer();
  const submission = await newSubmission(reviewer);
  const review = await api('open_review', submission, 'project_submission');
  await assert.rejects(api('claim_review', reviewer, review.id, 1), forbidden);
});

// AC4
test('AC4: scoring moves the review to audit, pins the rubric, and validates ranges', async () => {
  const reviewer = await newReviewer();
  const { review } = await openReview();
  await api('claim_review', reviewer, review.id, 1);
  await assert.rejects(
    api(
      'save_scores',
      reviewer,
      review.id,
      JSON.stringify({ ...good, correctness: 41 }),
      'x',
    ),
    invalid,
  );
  await assert.rejects(
    api(
      'save_scores',
      reviewer,
      review.id,
      JSON.stringify({ ...good, code_quality: -1 }),
      'x',
    ),
    invalid,
  );
  const saved = await api(
    'save_scores',
    reviewer,
    review.id,
    JSON.stringify(good),
    'nice',
  );
  assert.equal(saved.state, 'audit');
  const row = (
    await q<{ rubric_version_id: string }>(
      'select rubric_version_id from public.manual_reviews where id = $1',
      [review.id],
    )
  ).rows[0];
  assert.ok(row.rubric_version_id);
});

test('AC4: finalize totals the scores and applies the 70 threshold', async () => {
  const reviewer = await newReviewer();
  const pass = await finalized(reviewer, good);
  assert.equal(pass.done.state, 'finalized');
  assert.equal(pass.done.total, 80);
  assert.equal(pass.done.verdict, 'pass');
  const fail = await finalized(reviewer, weak);
  assert.equal(fail.done.total, 60);
  assert.equal(fail.done.verdict, 'fail');
  const { rows } = await q<{ finalized_at: Date | null }>(
    'select finalized_at from public.manual_reviews where id = $1',
    [pass.review.id],
  );
  assert.ok(rows[0].finalized_at);
  const cfg = await q<{ pass_threshold: number }>(
    'select pass_threshold from public.manual_review_config where version = 1',
  );
  assert.equal(cfg.rows[0].pass_threshold, 70);
});

test('AC4: finalize without a full score set is rejected', async () => {
  const reviewer = await newReviewer();
  const { review } = await openReview();
  await api('claim_review', reviewer, review.id, 1);
  await assert.rejects(api('finalize_review', reviewer, review.id), invalid);
});

// AC5
test('AC5: a finalized review cannot be changed by function, as elzero_api, or by the owner', async () => {
  const reviewer = await newReviewer();
  const { review } = await finalized(reviewer);
  await assert.rejects(
    api('save_scores', reviewer, review.id, JSON.stringify(weak), 'changed'),
    conflict,
  );
  await assert.rejects(
    asApi(() =>
      q(
        `update public.manual_reviews set feedback = 'x', verdict = 'fail' where id = $1`,
        [review.id],
      ),
    ),
    /permission denied/,
  );
  await assert.rejects(
    q(
      `update public.manual_reviews set total = 100, verdict = 'pass' where id = $1`,
      [review.id],
    ),
    /finalized|immutable/,
  );
  const row = (
    await q<{ total: number; feedback: string }>(
      'select total, feedback from public.manual_reviews where id = $1',
      [review.id],
    )
  ).rows[0];
  assert.equal(row.total, 80);
  assert.equal(row.feedback, 'ok');
});

test('AC5: every state change writes an audit row', async () => {
  const reviewer = await newReviewer();
  const { review } = await finalized(reviewer);
  const actions = (await audit(review.id)).map((r) => r.action);
  assert.deepEqual(actions, ['created', 'claimed', 'scored', 'finalized']);
  const last = (await audit(review.id)).at(-1);
  assert.equal(last?.from_state, 'audit');
  assert.equal(last?.to_state, 'finalized');
});

test('AC5: elzero_api cannot update or delete audit rows', async () => {
  const { review } = await openReview();
  await assert.rejects(
    asApi(() =>
      q(
        `update public.manual_review_audit set action = 'x' where review_id = $1`,
        [review.id],
      ),
    ),
    /permission denied/,
  );
  await assert.rejects(
    asApi(() =>
      q('delete from public.manual_review_audit where review_id = $1', [
        review.id,
      ]),
    ),
    /permission denied/,
  );
  assert.ok((await audit(review.id)).length >= 1);
});

// AC6
test('AC6: before finalize the learner view carries only state; after, the full result', async () => {
  const reviewer = await newReviewer();
  const { learner, review } = await openReview();
  let view = await api('learner_review', learner, review.id);
  assert.equal(view.state, 'review_needed');
  await api('claim_review', reviewer, review.id, 1);
  await api('save_scores', reviewer, review.id, JSON.stringify(good), 'secret');
  view = await api('learner_review', learner, review.id);
  assert.equal(view.state, 'audit');
  for (const k of ['scores', 'feedback', 'total', 'verdict'])
    assert.equal(view[k], undefined, k);
  await api('finalize_review', reviewer, review.id);
  view = await api('learner_review', learner, review.id);
  assert.equal(view.state, 'finalized');
  assert.equal(view.total, 80);
  assert.equal(view.verdict, 'pass');
  assert.equal(view.feedback, 'secret');
  assert.deepEqual(view.scores, good);
});

test('AC6: another learner cannot read the review', async () => {
  const { review } = await openReview();
  const other = await newUser();
  await assert.rejects(
    api('learner_review', other, review.id),
    /review_not_found/,
  );
});

// AC7
test('AC7: appeal creates a linked appeal review; a second appeal and an early appeal are 409', async () => {
  const reviewer = await newReviewer();
  const { learner, review } = await finalized(reviewer, weak);
  const appeal = await api('appeal_review', learner, review.id);
  assert.equal(appeal.reason, 'appeal');
  assert.equal(appeal.state, 'review_needed');
  const link = (
    await q<{ original_review_id: string }>(
      'select original_review_id from public.manual_reviews where id = $1',
      [appeal.id],
    )
  ).rows[0];
  assert.equal(link.original_review_id, review.id);
  await assert.rejects(api('appeal_review', learner, review.id), conflict);
  const early = await openReview();
  await assert.rejects(
    api('appeal_review', early.learner, early.review.id),
    conflict,
  );
});

test('AC7: only the owner can appeal', async () => {
  const reviewer = await newReviewer();
  const { review } = await finalized(reviewer);
  const other = await newUser();
  await assert.rejects(
    api('appeal_review', other, review.id),
    /review_not_found|review_forbidden/,
  );
});

// AC8
test('AC8: an appeal cannot be claimed by the original finalizing reviewer', async () => {
  const first = await newReviewer();
  const second = await newReviewer();
  const { learner, review } = await finalized(first, weak);
  const appeal = await api('appeal_review', learner, review.id);
  await assert.rejects(api('claim_review', first, appeal.id, 1), forbidden);
  const claimed = await api('claim_review', second, appeal.id, 1);
  assert.equal(claimed.reviewer_id, second);
  assert.ok(
    (await audit(appeal.id)).some((r) => r.action === 'appeal_assigned'),
  );
});

// AC9
test('AC9: learners read only their own review rows, safe columns only', async () => {
  const mine = await openReview();
  const theirs = await openReview();
  const asUser = <T>(sub: string, fn: (tx: Transaction) => Promise<T>) =>
    database.client.transaction(async (tx) => {
      await tx.query('set local role authenticated');
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [
        JSON.stringify({ sub, role: 'authenticated' }),
      ]);
      return fn(tx);
    });
  const { rows } = await asUser(mine.learner, (tx) =>
    tx.query<{ id: string }>('select id from public.manual_reviews'),
  );
  assert.deepEqual(
    rows.map((r) => r.id),
    [mine.review.id],
  );
  assert.ok(!rows.some((r) => r.id === theirs.review.id));
  await assert.rejects(
    asUser(mine.learner, (tx) =>
      tx.query('select scores, feedback from public.manual_reviews'),
    ),
    /permission denied/,
  );
  await assert.rejects(
    asUser(mine.learner, (tx) =>
      tx.query(
        `update public.manual_reviews set state = 'finalized' where id = $1`,
        [mine.review.id],
      ),
    ),
    /permission denied/,
  );
  await assert.rejects(
    asUser(mine.learner, (tx) =>
      tx.query(`select ${P}.open_review($1, 'appeal')`, [mine.submission]),
    ),
    /permission denied/,
  );
});

test('AC9: anon has no access', async () => {
  for (const table of ['manual_reviews', 'manual_review_audit'])
    await assert.rejects(
      database.client.transaction(async (tx) => {
        await tx.query('set local role anon');
        return tx.query(`select * from public.${table}`);
      }),
      /permission denied/,
    );
});

test('AC9: elzero_api has no direct write on reviews and cannot reach the private functions of others', async () => {
  const { review } = await openReview();
  await assert.rejects(
    asApi(() =>
      q(`delete from public.manual_reviews where id = $1`, [review.id]),
    ),
    /permission denied/,
  );
  await assert.rejects(
    asApi(() =>
      q(`insert into ${P}.reviewers (user_id) values ($1)`, [randomUUID()]),
    ),
    /permission denied/,
  );
});

test('AC9: deleting a learner cascades through reviews, appeals and audit rows', async () => {
  const reviewer = await newReviewer();
  const { learner, review } = await finalized(reviewer, weak);
  const appeal = await api('appeal_review', learner, review.id);
  await assert.doesNotReject(
    q('delete from auth.users where id = $1', [learner]),
  );
  for (const id of [review.id, appeal.id]) {
    assert.equal(
      (await q('select 1 from public.manual_reviews where id = $1', [id])).rows
        .length,
      0,
    );
    assert.equal(
      (
        await q(
          'select 1 from public.manual_review_audit where review_id = $1',
          [id],
        )
      ).rows.length,
      0,
    );
  }
});

test('AC9: deleting a reviewer account does not fail on finalized reviews', async () => {
  const reviewer = await newReviewer();
  const { review } = await finalized(reviewer);
  await assert.doesNotReject(
    q('delete from auth.users where id = $1', [reviewer]),
  );
  const row = await q<{ total: number }>(
    'select total from public.manual_reviews where id = $1',
    [review.id],
  );
  assert.equal(row.rows[0].total, 80);
});
