import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { assignmentResultsSchema, gradingLimits } from '@elzero/shared';
import {
  createAssignmentStore,
  createGradingJobStore,
  createManualReviewStore,
} from './index.js';
import { createTestDatabase } from './testing.js';

// #41 part 41b (spec .abdy/jobs/41b/spec.md AC4-AC7). The learner's results
// on the assignment page (their newest check job of the submission and the
// newest review of their submissions of that assignment, read under RLS and
// through learner_review), the refusal of check jobs for assignments with no
// browser check (grading_private.check_target, migration 0042) and the
// check data of an assignment_submission review (reviewer_review, 0042).
// Everything runs as elzero_api through the stores the API uses.
//
// Stages of the published version, all without a reviewed rule (unknown, so
// submissions are recorded): css, javascript and reactjs.
type Fixture = Awaited<ReturnType<typeof createTestDatabase>>;
type Row = Record<string, unknown>;
type Json = Record<string, unknown>;
let database: Fixture;
const url = 'https://github.com/owner/repo';
const P = 'manual_review_private';
const good = {
  correctness: 35,
  structure_semantics: 20,
  styling_responsive: 15,
  code_quality: 10,
}; // 80, a pass
const criteria = [
  { id: 'has-title', label: 'The page has a title', passed: false },
  {
    id: 'html-lang',
    label: 'The html element has a lang attribute',
    passed: true,
  },
];

const q = (text: string, params: unknown[] = []) =>
  database.client.query<Row>(text, params);

before(async () => {
  database = await createTestDatabase();
  const id = async (text: string, params: unknown[]) =>
    String((await q(text, params)).rows[0].id);
  const track = await id(
    "insert into public.tracks (key) values ('front-end') returning id",
    [],
  );
  const version = await id(
    "insert into public.content_versions (track_id, label) values ($1, 'v') returning id",
    [track],
  );
  const stages: Record<string, string> = {};
  for (const [index, key] of ['css', 'javascript', 'reactjs'].entries())
    stages[key] = await id(
      `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
        values ($1, $2, $3, $2) returning id`,
      [version, key, index + 1],
    );
  for (const [index, [stage, key]] of [
    ['css', 'css.assignment-01'],
    ['css', 'css.assignment-02'],
    ['javascript', 'javascript.assignment-001'],
    ['javascript', 'javascript.assignment-120'],
    ['reactjs', 'reactjs.assignment-09'],
  ].entries())
    await q(
      `insert into public.content_items
        (stage_version_id, content_version_id, item_key, kind, position, title_en)
        values ($1, $2, $3, 'assignment', $4, $3)`,
      [stages[stage], version, key, index + 1],
    );
  await q(
    "update public.content_versions set status = 'published' where id = $1",
    [version],
  );
});
after(() => database.close());

async function asApi<T>(fn: () => Promise<T>) {
  await database.client.exec('set session authorization elzero_api');
  try {
    return await fn();
  } finally {
    // PGlite retains the session role, so reset to the fixture owner.
    await database.client.exec('set session authorization postgres');
  }
}
const assignments = () => createAssignmentStore(database.db);
const reviews = () => createManualReviewStore(database.db);
const jobs = () => createGradingJobStore(database.db);
const call = <T = Json>(fn: string, ...args: unknown[]) =>
  asApi(async () => {
    const marks = args.map((_, i) => `$${i + 1}`).join(', ');
    return (await q(`select ${fn}(${marks}) as r`, args)).rows[0].r as T;
  });

async function user() {
  const id = randomUUID();
  await q('insert into auth.users (id) values ($1)', [id]);
  return id;
}
async function reviewer() {
  const id = await user();
  await q(`select ${P}.set_reviewer($1, true)`, [id]);
  return id;
}
async function submit(userId: string, assignmentKey: string) {
  const result = await asApi(() =>
    assignments().submit(
      userId,
      { assignmentKey, githubUrl: url },
      randomUUID(),
    ),
  );
  assert.ok(result.outcome === 'ok', JSON.stringify(result));
  return result.submission.id;
}
async function job(
  owner: string,
  submission: string,
  {
    state = 'failed',
    attempts = 1,
    at = new Date().toISOString(),
    rows = criteria as unknown[],
  } = {},
) {
  const { rows: found } = await q(
    `insert into public.assignment_check_jobs
       (user_id, submission_id, content_item_id, state, attempt_count, criteria,
        created_at, updated_at)
     select $1, s.id, s.content_item_id, $3, $4, $5, $6, $6
       from public.assignment_submissions s where s.id = $2
     returning id`,
    [owner, submission, state, attempts, JSON.stringify(rows), at],
  );
  return String(found[0].id);
}
// The created_at of a review, as the results give it (they carry no id).
const createdOf = async (review: string) =>
  new Date(
    String(
      (
        await q(
          "select to_jsonb(created_at) #>> '{}' as t from public.manual_reviews where id = $1",
          [review],
        )
      ).rows[0].t,
    ),
  ).toISOString();
const reviewOf = async (submission: string) =>
  String(
    (
      await q(
        `select id from public.manual_reviews where submission_id = $1
          order by created_at desc, id desc limit 1`,
        [submission],
      )
    ).rows[0].id,
  );
const results = (userId: string, submission: string) =>
  asApi(() => assignments().results(userId, submission));
const day = (n: number) => new Date(Date.UTC(2026, 11, n)).toISOString();

// --- AC4: the learner's results --------------------------------------------------

test('AC4: a new submission has no check and its waiting review, state only', async () => {
  const learner = await user();
  const sub = await submit(learner, 'css.assignment-01');
  const got = await results(learner, sub);
  assert.deepEqual(assignmentResultsSchema.parse(got), got);
  assert.equal(got.check, null);
  assert.ok(got.review);
  assert.equal(got.review.createdAt, await createdOf(await reviewOf(sub)));
  assert.equal('id' in got.review, false, 'no review id');
  assert.equal('originalReviewId' in got.review, false, 'no original id');
  assert.equal(got.review.reason, 'assignment_submission');
  assert.equal(got.review.state, 'review_needed');
  for (const key of ['total', 'verdict', 'scores', 'feedback', 'finalizedAt'])
    assert.equal(key in got.review, false, key);
});

test('AC4: check is the newest job of that submission, unverified, error_retryable read as pending', async () => {
  const learner = await user();
  const sub = await submit(learner, 'css.assignment-01');
  await job(learner, sub, { state: 'passed', at: day(1), rows: [] });
  await job(learner, sub, { state: 'failed', attempts: 2, at: day(2) });
  const got = await results(learner, sub);
  assert.deepEqual(got.check, {
    status: 'failed',
    attemptCount: 2,
    resultSource: 'browser',
    verificationStatus: 'unverified',
    verified: false,
    criteria,
    checkedAt: day(2),
  });
  await job(learner, sub, { state: 'error_retryable', at: day(3), rows: [] });
  const pending = await results(learner, sub);
  assert.equal(pending.check?.status, 'pending');
  assert.deepEqual(pending.check?.criteria, []);
});

test('AC4: a job of another submission or another learner is never the check', async () => {
  const learner = await user();
  const first = await submit(learner, 'css.assignment-02');
  await job(learner, first, { state: 'passed', at: day(4) });
  const second = await submit(learner, 'css.assignment-02');
  const other = await user();
  const theirs = await submit(other, 'css.assignment-02');
  await job(other, theirs, { state: 'passed', at: day(5) });
  assert.equal((await results(learner, second)).check, null);
  assert.equal((await results(learner, first)).check?.status, 'passed');
});

test("AC4: the review is the newest one on any of the learner's submissions of that assignment (a waiting review covers resubmissions)", async () => {
  const learner = await user();
  const first = await submit(learner, 'javascript.assignment-120');
  const second = await submit(learner, 'javascript.assignment-120');
  assert.equal(await reviewOf(first).catch(() => null), null, 'it moved');
  const waiting = await reviewOf(second);
  const got = await results(learner, second);
  assert.equal(got.review?.createdAt, await createdOf(waiting));
  assert.equal(got.review?.state, 'review_needed');
  // Another assignment's review is not this one's.
  const elsewhere = await submit(learner, 'reactjs.assignment-09');
  assert.equal(
    (await results(learner, elsewhere)).review?.createdAt,
    await createdOf(await reviewOf(elsewhere)),
  );
  assert.notEqual(await reviewOf(elsewhere), waiting);
});

test('AC4: a finalized review gives total, verdict, scores and feedback, and nothing about the reviewer', async () => {
  const learner = await user();
  const sub = await submit(learner, 'css.assignment-01');
  const review = await reviewOf(sub);
  const me = await reviewer();
  await asApi(async () => {
    assert.equal((await reviews().claim(me, review)).outcome, 'ok');
    assert.equal(
      (await reviews().saveScores(me, review, { ...good }, 'Clear structure.'))
        .outcome,
      'ok',
    );
    assert.equal((await reviews().finalize(me, review)).outcome, 'ok');
  });
  const got = await results(learner, sub);
  assert.ok(got.review);
  assert.equal(got.review.state, 'finalized');
  assert.equal(got.review.total, 80);
  assert.equal(got.review.verdict, 'pass');
  assert.deepEqual(got.review.scores, good);
  assert.equal(got.review.feedback, 'Clear structure.');
  assert.ok(got.review.finalizedAt);
  const text = JSON.stringify(got);
  assert.ok(!text.includes(me), 'no reviewer id anywhere');
  assert.ok(!text.includes(review), 'no review id anywhere');
  assert.ok(!/reviewer/i.test(Object.keys(got.review).join(' ')));
  // An appeal is newer, so it is the one shown.
  await asApi(() => reviews().appeal(learner, review));
  const appealed = await results(learner, sub);
  assert.equal(appealed.review?.reason, 'appeal');
  assert.equal(appealed.review?.state, 'review_needed');
});

test("AC4: another learner's submission, an unknown or malformed id gives nothing", async () => {
  const learner = await user();
  const other = await user();
  const theirs = await submit(other, 'css.assignment-01');
  await job(other, theirs, { state: 'passed' });
  for (const id of [theirs, randomUUID(), 'not-a-uuid'])
    assert.deepEqual(await results(learner, id), { check: null, review: null });
  await assert.rejects(results('not-a-uuid', theirs), /Invalid learner id/);
});

// --- AC5 and AC7: check jobs only where the page offers a check ------------------

const create = (userId: string, submissionId: string, contentBytes = 10) =>
  asApi(() => jobs().createJob(userId, { submissionId, contentBytes }));
const jobCount = async (userId: string) =>
  Number(
    (
      await q(
        'select count(*)::int n from public.assignment_check_jobs where user_id = $1',
        [userId],
      )
    ).rows[0].n,
  );

test('AC5: html/css and a JavaScript key with its own definition get a job', async () => {
  const learner = await user();
  for (const key of ['css.assignment-01', 'javascript.assignment-001']) {
    const created = await create(learner, await submit(learner, key));
    assert.equal(created.outcome, 'ok', key);
  }
});

test('AC5: a key with no browser check is refused as not_offered, with no row and nothing counted', async () => {
  const learner = await user();
  for (const key of ['javascript.assignment-120', 'reactjs.assignment-09']) {
    const created = await create(learner, await submit(learner, key));
    assert.deepEqual(created, { outcome: 'not_offered' }, key);
  }
  assert.equal(await jobCount(learner), 0);
  // The refusals did not use the hourly allowance.
  const sub = await submit(learner, 'css.assignment-02');
  for (let i = 0; i < gradingLimits.perLearnerPerHour; i += 1) {
    const created = await create(learner, sub);
    assert.equal(created.outcome, 'ok', `job ${i + 1}`);
    await q(
      "update public.assignment_check_jobs set state = 'failed' where user_id = $1",
      [learner],
    );
  }
});

test('AC5: too_large comes first; a foreign or unknown submission stays not_found', async () => {
  const learner = await user();
  const sub = await submit(learner, 'javascript.assignment-120');
  assert.deepEqual(
    await create(learner, sub, gradingLimits.maxSubmissionBytes + 1),
    { outcome: 'too_large' },
  );
  const other = await user();
  const theirs = await submit(other, 'css.assignment-01');
  assert.deepEqual(await create(learner, theirs), { outcome: 'not_found' });
  assert.deepEqual(await create(learner, randomUUID()), {
    outcome: 'not_found',
  });
});

test("AC7: check_target names the key and course of the actor's own submission only", async () => {
  const learner = await user();
  const sub = await submit(learner, 'javascript.assignment-120');
  assert.deepEqual(await call('grading_private.check_target', learner, sub), {
    assignmentKey: 'javascript.assignment-120',
    courseKey: 'javascript',
  });
  assert.equal(
    await call('grading_private.check_target', await user(), sub),
    null,
  );
  assert.equal(
    await call('grading_private.check_target', learner, randomUUID()),
    null,
  );
});

// --- AC6: the reviewer sees the check of an assignment_submission review --------

const view = (actor: string, review: string) =>
  call<Json>(`${P}.reviewer_review`, actor, review);

test('AC6: an assignment_submission review shows the newest finished job of its submission, with its status', async () => {
  const learner = await user();
  const sub = await submit(learner, 'css.assignment-01');
  const review = await reviewOf(sub);
  const me = await reviewer();
  await asApi(() => reviews().claim(me, review));
  assert.equal((await view(me, review)).check, null, 'no job yet');
  await job(learner, sub, { state: 'failed', attempts: 1, at: day(1) });
  await job(learner, sub, { state: 'passed', attempts: 2, at: day(2) });
  // A newer run that has not finished is not shown.
  await job(learner, sub, { state: 'running', attempts: 3, at: day(3) });
  assert.deepEqual((await view(me, review)).check, {
    attemptCount: 2,
    criteria,
    status: 'passed',
  });
  await job(learner, sub, { state: 'needs_review', attempts: 3, at: day(4) });
  assert.deepEqual((await view(me, review)).check, {
    attemptCount: 3,
    criteria,
    status: 'needs_review',
  });
});

test('AC6: a job of a submission made after the claim is not on the review', async () => {
  const learner = await user();
  const first = await submit(learner, 'css.assignment-02');
  const review = await reviewOf(first);
  const me = await reviewer();
  await asApi(() => reviews().claim(me, review));
  const later = await submit(learner, 'css.assignment-02');
  await job(learner, later, { state: 'passed', at: day(6) });
  assert.equal((await view(me, review)).check, null);
});

test('AC6: a check_failed review keeps its 0026 shape (no status key)', async () => {
  const learner = await user();
  const sub = await submit(learner, 'css.assignment-01');
  const jobId = await job(learner, sub, {
    state: 'needs_review',
    attempts: 3,
    at: day(7),
  });
  const me = await reviewer();
  const started = await call<Json>(`${P}.start_check_review`, me, jobId);
  const work = await view(me, String(started.id));
  assert.deepEqual(work.check, { attemptCount: 3, criteria });
});
