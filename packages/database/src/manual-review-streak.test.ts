import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createManualReviewStore } from './manual-review.js';
import { createTestDatabase } from './testing.js';

// #118 (118a): a manual review finalized as a pass records one streak day,
// kind 'task', ref = the submission id, after the finalize transaction commits
// and best-effort. The day comes from the submission time (Q1 = A) in the
// learner's saved time zone. Finalize runs through the store as elzero_api
// (AC11), like xp-hooks.test.ts.
//
// Contract: finalize(actor, id) ->
//   ManualReviewResult<ManualReviewReviewerView> & { streak?: VerifiedActivityResult }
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
const recordFn =
  'streak_private.record_activity(uuid,text,text,timestamptz,text,integer,integer)';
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

type Finalized = Awaited<
  ReturnType<ReturnType<typeof createManualReviewStore>['finalize']>
> & { streak?: string };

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

async function user(timeZone?: string | null) {
  const id = randomUUID();
  await q('insert into auth.users (id) values ($1)', [id]);
  if (timeZone !== undefined)
    await q(
      'insert into public.user_preferences (user_id, time_zone) values ($1, $2)',
      [id, timeZone],
    );
  return id;
}
async function reviewer() {
  const id = await user();
  await q(`select ${P}.set_reviewer($1, true)`, [id]);
  return id;
}
// A submission with a fixed submission time (created_at), never "now".
async function submission(learner: string, submittedAt: string) {
  const key = `task.${++seq}`;
  const item = await one(
    `insert into public.content_items
     (stage_version_id, content_version_id, item_key, kind, position, title_en)
     values ($1, $2, $3, 'assignment', $4, $3) returning id`,
    [stageId, versionId, key, seq],
  );
  return one(
    `insert into public.assignment_submissions
     (user_id, content_version_id, content_item_id, stage_version_id, status,
      evidence_source, verification_status, github_url, created_at)
     values ($1, $2, $3, $4, 'submitted', 'github_url', 'unverified',
      'https://github.com/owner/repo', $5) returning id`,
    [learner, versionId, item, stageId, submittedAt],
  );
}
async function open(sub: string, reason: string) {
  return (
    await q<{ r: { id: string } }>(`select ${P}.open_review($1, $2) as r`, [
      sub,
      reason,
    ])
  ).rows[0].r.id;
}
async function appeal(learner: string, original: string) {
  return (
    await q<{ r: { id: string } }>(`select ${P}.appeal_review($1, $2) as r`, [
      learner,
      original,
    ])
  ).rows[0].r.id;
}
// Claims and scores as postgres.
async function score(actor: string, review: string, scores: object) {
  await q(`select ${P}.claim_review($1, $2, 1)`, [actor, review]);
  await q(`select ${P}.save_scores($1, $2, $3, 'ok')`, [
    actor,
    review,
    JSON.stringify(scores),
  ]);
}
// Finalizes through the store as elzero_api and returns the whole result.
async function finalizeAsApi(actor: string, review: string) {
  await database.client.exec('set session authorization elzero_api');
  try {
    return (await createManualReviewStore(database.db).finalize(
      actor,
      review,
    )) as Finalized;
  } finally {
    await database.client.exec('set session authorization postgres');
  }
}
async function scoreAndFinalize(actor: string, review: string, scores: object) {
  await score(actor, review, scores);
  return finalizeAsApi(actor, review);
}
const streakRows = async (learner: string) =>
  (
    await q<{
      source_kind: string;
      source_ref: string;
      attributed_date: string;
      grace: boolean;
      event_timezone: string;
    }>(
      `select source_kind, source_ref,
        to_char(attributed_date, 'YYYY-MM-DD') as attributed_date, grace,
        event_timezone
       from public.streak_days where user_id = $1 order by attributed_date`,
      [learner],
    )
  ).rows;

test('T1 (AC1, AC4): a passed project review records the submission day in the saved zone, with grace', async () => {
  const actor = await reviewer();
  const learner = await user('Africa/Cairo');
  // 01:30 local on 06-11 in Cairo; 06-10 has no row, so grace gives 06-10.
  const sub = await submission(learner, '2026-06-10T22:30:00Z');
  const result = await scoreAndFinalize(
    actor,
    await open(sub, 'project_submission'),
    good,
  );
  assert.equal(result.outcome, 'ok');
  assert.equal(result.streak, 'grace');
  assert.deepEqual(await streakRows(learner), [
    {
      source_kind: 'task',
      source_ref: sub,
      attributed_date: '2026-06-10',
      grace: true,
      event_timezone: 'Africa/Cairo',
    },
  ]);
});

test('T1 (AC10): the finalize review view carries no learner or submission id', async () => {
  const actor = await reviewer();
  const learner = await user();
  const sub = await submission(learner, '2026-06-12T15:00:00Z');
  const result = await scoreAndFinalize(
    actor,
    await open(sub, 'project_submission'),
    good,
  );
  assert.equal(result.outcome, 'ok');
  assert.ok(result.outcome === 'ok');
  const text = JSON.stringify(result.review);
  for (const banned of [
    'user_id',
    'userId',
    'submission_id',
    'submissionId',
    'streak',
    learner,
    sub,
  ])
    assert.ok(!text.includes(banned), `review view leaks ${banned}`);
  assert.equal(result.streak, 'attributed');
});

test('T2 (AC1, AC5): a learner without preferences is attributed in UTC', async () => {
  const actor = await reviewer();
  const learner = await user();
  const sub = await submission(learner, '2026-06-10T15:00:00Z');
  const result = await scoreAndFinalize(
    actor,
    await open(sub, 'project_submission'),
    good,
  );
  assert.equal(result.outcome, 'ok');
  assert.equal(result.streak, 'attributed');
  assert.deepEqual(await streakRows(learner), [
    {
      source_kind: 'task',
      source_ref: sub,
      attributed_date: '2026-06-10',
      grace: false,
      event_timezone: 'UTC',
    },
  ]);
});

test('T2 (AC5): a preferences row with a null time zone is attributed in UTC', async () => {
  const actor = await reviewer();
  const learner = await user(null);
  const sub = await submission(learner, '2026-06-10T15:00:00Z');
  const result = await scoreAndFinalize(
    actor,
    await open(sub, 'project_submission'),
    good,
  );
  assert.equal(result.streak, 'attributed');
  const rows = await streakRows(learner);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].attributed_date, '2026-06-10');
  assert.equal(rows[0].event_timezone, 'UTC');
});

test('T3 (AC2): a passed check_failed review records one task row', async () => {
  const actor = await reviewer();
  const learner = await user();
  const sub = await submission(learner, '2026-06-10T15:00:00Z');
  const result = await scoreAndFinalize(
    actor,
    await open(sub, 'check_failed'),
    good,
  );
  assert.equal(result.outcome, 'ok');
  assert.equal(result.streak, 'attributed');
  const rows = await streakRows(learner);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].source_kind, 'task');
  assert.equal(rows[0].source_ref, sub);
});

test('T4 (AC3): a failed review records nothing and has no streak field', async () => {
  const actor = await reviewer();
  const learner = await user();
  const sub = await submission(learner, '2026-06-10T15:00:00Z');
  const result = await scoreAndFinalize(
    actor,
    await open(sub, 'project_submission'),
    weak,
  );
  assert.equal(result.outcome, 'ok');
  assert.ok(result.outcome === 'ok');
  assert.equal(result.review.verdict, 'fail');
  assert.ok(!('streak' in result), 'a fail has no streak field');
  assert.deepEqual(await streakRows(learner), []);
});

test('T5 (AC6): a passed appeal of a failed review records one row for the same submission', async () => {
  const [first, second] = [await reviewer(), await reviewer()];
  const learner = await user();
  const sub = await submission(learner, '2026-06-10T15:00:00Z');
  const original = await open(sub, 'project_submission');
  const failed = await scoreAndFinalize(first, original, weak);
  assert.ok(!('streak' in failed));
  assert.deepEqual(await streakRows(learner), []);
  const passed = await scoreAndFinalize(
    second,
    await appeal(learner, original),
    good,
  );
  assert.equal(passed.outcome, 'ok');
  assert.equal(passed.streak, 'attributed');
  const rows = await streakRows(learner);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].source_ref, sub);
  assert.equal(rows[0].attributed_date, '2026-06-10');
});

test('T5 (AC6): a passed appeal of a passed review adds no second row and returns duplicate', async () => {
  const [first, second] = [await reviewer(), await reviewer()];
  const learner = await user();
  const sub = await submission(learner, '2026-06-10T15:00:00Z');
  const original = await open(sub, 'project_submission');
  assert.equal(
    (await scoreAndFinalize(first, original, good)).streak,
    'attributed',
  );
  const again = await scoreAndFinalize(
    second,
    await appeal(learner, original),
    good,
  );
  assert.equal(again.outcome, 'ok');
  assert.equal(again.streak, 'duplicate');
  const rows = await streakRows(learner);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].source_ref, sub);
});

test('T6 (AC7): finalizing twice is a conflict and records nothing more', async () => {
  const actor = await reviewer();
  const learner = await user();
  const sub = await submission(learner, '2026-06-10T15:00:00Z');
  const review = await open(sub, 'project_submission');
  assert.equal(
    (await scoreAndFinalize(actor, review, good)).streak,
    'attributed',
  );
  const second = await finalizeAsApi(actor, review);
  assert.equal(second.outcome, 'conflict');
  assert.ok(!('streak' in second));
  assert.equal((await streakRows(learner)).length, 1);
});

test('T7 (AC8): a failing streak record leaves the review finalized and XP awarded', async () => {
  const actor = await reviewer();
  const learner = await user();
  const sub = await submission(learner, '2026-06-10T15:00:00Z');
  const review = await open(sub, 'project_submission');
  await score(actor, review, good);
  await q(`alter function ${recordFn} rename to record_activity_off`);
  let result: Finalized | undefined;
  try {
    result = await finalizeAsApi(actor, review);
  } finally {
    await q(
      'alter function streak_private.record_activity_off(uuid,text,text,timestamptz,text,integer,integer) rename to record_activity',
    );
  }
  assert.ok(result);
  assert.equal(result.outcome, 'ok');
  assert.ok(result.outcome === 'ok');
  assert.equal(result.review.id, review);
  assert.equal(result.review.state, 'finalized');
  assert.equal(result.review.verdict, 'pass');
  assert.equal(result.streak, 'failed');
  const saved = (
    await q<{ state: string; verdict: string }>(
      'select state, verdict from public.manual_reviews where id = $1',
      [review],
    )
  ).rows[0];
  assert.deepEqual({ ...saved }, { state: 'finalized', verdict: 'pass' });
  const xp = (
    await q<{ n: number }>(
      'select count(*)::int as n from public.xp_ledger where user_id = $1',
      [learner],
    )
  ).rows[0].n;
  assert.equal(xp, 1);
  assert.deepEqual(await streakRows(learner), []);
});
