import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createAssignmentStore,
  createManualReviewStore,
  createReviewQueueStore,
} from './index.js';
import { createTestDatabase } from './testing.js';

// assignments-live (#41 part) AC1, AC3, AC8, AC9 and the database part of
// AC21: a submission is recorded on an `unknown` stage (refused only on a
// `locked` one, as lessons, #81b), and a new submission opens one
// `assignment_submission` review in the same transaction (migration
// 0036_assignment_review), so it reaches the reviewer queue, unless the
// learner already has an unclaimed one for that assignment (round 2). A finalized pass
// of that review is the only thing that earns XP and a streak day.
//
// Stages of the published version: "base" has a reviewed rule and no
// prerequisite (available), "second" requires "base" (locked for a new
// learner) and "absent" has no reviewed rule (unknown), as in
// assignment-submissions.test.ts. Everything runs as elzero_api through the
// stores the API uses.
type Fixture = Awaited<ReturnType<typeof createTestDatabase>>;
type Row = Record<string, unknown>;
let database: Fixture;
const url = 'https://github.com/owner/repo';
const P = 'manual_review_private';
const good = {
  correctness: 35,
  structure_semantics: 20,
  styling_responsive: 15,
  code_quality: 10,
}; // 80, a pass
const weak = {
  correctness: 30,
  structure_semantics: 15,
  styling_responsive: 10,
  code_quality: 5,
}; // 60, a fail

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
  for (const [index, key] of ['base', 'second', 'absent'].entries())
    stages[key] = await id(
      `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
        values ($1, $2, $3, $2) returning id`,
      [version, key, index + 1],
    );
  for (const key of ['base', 'second'])
    await q(
      "insert into public.stage_prerequisite_rules values ($1, $2, 'reviewed')",
      [version, stages[key]],
    );
  await q('insert into public.stage_prerequisites values ($1, $2, $3)', [
    version,
    stages.second,
    stages.base,
  ]);
  for (const [index, [stage, key, kind]] of [
    ['base', 'base.lesson', 'lesson'],
    ['base', 'base.task', 'assignment'],
    ['second', 'second.task', 'assignment'],
    ['absent', 'absent.task', 'assignment'],
    ['absent', 'absent.other', 'assignment'],
    ['absent', 'absent.third', 'assignment'],
  ].entries())
    await q(
      `insert into public.content_items
        (stage_version_id, content_version_id, item_key, kind, position, title_en)
        values ($1, $2, $3, $4, $5, $3)`,
      [stages[stage], version, key, kind, index + 1],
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
const queues = () => createReviewQueueStore(database.db);
const submit = (
  userId: string,
  assignmentKey: string,
  key: string = randomUUID(),
  githubUrl = url,
) =>
  asApi(() => assignments().submit(userId, { assignmentKey, githubUrl }, key));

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
async function count(table: string, userId: string) {
  const { rows } = await q(
    `select count(*)::int as n from ${table} where user_id = $1`,
    [userId],
  );
  return Number(rows[0].n);
}
const reviewsOf = async (userId: string) =>
  (
    await q(
      `select r.id, r.user_id, r.submission_id, r.reason, r.state,
          r.reviewer_id, r.original_review_id,
          extract(epoch from (r.due_at - r.created_at))::int as due_seconds
         from public.manual_reviews r where r.user_id = $1
        order by r.created_at, r.id`,
      [userId],
    )
  ).rows;
const submissionsOf = async (userId: string) =>
  (
    await q(
      'select id from public.assignment_submissions where user_id = $1 order by created_at, id',
      [userId],
    )
  ).rows.map((r) => String(r.id));

// Claims, scores and finalizes a review through the store, as elzero_api.
async function decide(actor: string, reviewId: string, scores: object) {
  return asApi(async () => {
    const claimed = await reviews().claim(actor, reviewId);
    assert.equal(claimed.outcome, 'ok', 'claim');
    const scored = await reviews().saveScores(
      actor,
      reviewId,
      { ...scores },
      'ok',
    );
    assert.equal(scored.outcome, 'ok', 'scores');
    const finalized = await reviews().finalize(actor, reviewId);
    assert.equal(finalized.outcome, 'ok', 'finalize');
    return finalized;
  });
}

// --- AC1 and AC3: an unknown stage records an unverified submission -------------

test('AC1/AC3: an `unknown` stage records one submitted, unverified github_url submission', async () => {
  const learner = await user();
  const result = await submit(learner, 'absent.task');
  assert.equal(result.outcome, 'ok', JSON.stringify(result));
  assert.ok(result.outcome === 'ok');
  assert.equal(result.submission.assignmentKey, 'absent.task');
  assert.equal(result.submission.status, 'submitted');
  assert.equal(result.submission.evidenceSource, 'github_url');
  assert.equal(result.submission.verificationStatus, 'unverified');
  assert.equal(result.submission.githubUrl, url);
  const { rows } = await q(
    `select status, evidence_source, verification_status, github_url
       from public.assignment_submissions where user_id = $1`,
    [learner],
  );
  assert.deepEqual(rows, [
    {
      status: 'submitted',
      evidence_source: 'github_url',
      verification_status: 'unverified',
      github_url: url,
    },
  ]);
  // The read is unchanged: the assignment is served and shows the attempt.
  const read = await asApi(() => assignments().get(learner, 'absent.task'));
  assert.ok(read.outcome === 'ok');
  assert.deepEqual(read.assignment.latestSubmission, result.submission);
});

test('AC3: an accepted submission writes no XP, streak, stage or lesson progress row', async () => {
  const learner = await user();
  for (const key of ['absent.task', 'absent.other', 'base.task'])
    assert.equal((await submit(learner, key)).outcome, 'ok', key);
  for (const table of [
    'public.xp_ledger',
    'public.streak_days',
    'public.stage_progress',
    'public.lesson_progress',
  ])
    assert.equal(await count(table, learner), 0, table);
});

// --- AC8: one assignment_submission review per new submission -------------------

test('AC8: a submission on an `unknown` stage opens one assignment_submission review, review_needed, due in 72h, for the learner', async () => {
  const learner = await user();
  const result = await submit(learner, 'absent.task');
  assert.ok(result.outcome === 'ok', JSON.stringify(result));
  const rows = await reviewsOf(learner);
  assert.deepEqual(
    rows.map((row) => ({ ...row, id: null })),
    [
      {
        id: null,
        user_id: learner,
        submission_id: result.submission.id,
        reason: 'assignment_submission',
        state: 'review_needed',
        reviewer_id: null,
        original_review_id: null,
        due_seconds: 72 * 3600,
      },
    ],
  );
  const [review] = rows;
  // open_review writes its 'created' audit row.
  const audit = await q(
    `select action, actor, from_state, to_state from public.manual_review_audit
      where review_id = $1`,
    [review.id],
  );
  assert.deepEqual(audit.rows, [
    {
      action: 'created',
      actor: null,
      from_state: null,
      to_state: 'review_needed',
    },
  ]);
});

test('AC8: a submission on an `available` stage opens one review too', async () => {
  const learner = await user();
  const result = await submit(learner, 'base.task');
  assert.ok(result.outcome === 'ok');
  const rows = await reviewsOf(learner);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].reason, 'assignment_submission');
  assert.equal(rows[0].submission_id, result.submission.id);
});

test('AC8: a replay with the same key returns the same submission and opens no second review', async () => {
  const learner = await user();
  const key = randomUUID();
  const first = await submit(learner, 'absent.task', key);
  assert.equal(first.outcome, 'ok');
  assert.deepEqual(await submit(learner, 'absent.task', key), first);
  assert.equal((await reviewsOf(learner)).length, 1);
  // Concurrent requests with one key: one submission, one review.
  const other = randomUUID();
  const results = await Promise.all(
    Array.from({ length: 4 }, () => submit(learner, 'absent.other', other)),
  );
  for (const result of results) assert.deepEqual(result, results[0]);
  assert.equal((await submissionsOf(learner)).length, 2);
  assert.equal((await reviewsOf(learner)).length, 2);
});

test('AC8 (S2, round 2): a resubmission while the review is unclaimed is stored but opens no second review; after a claim the next one opens a new review', async () => {
  const learner = await user();
  const one = await submit(learner, 'absent.task');
  const two = await submit(
    learner,
    'absent.task',
    randomUUID(),
    'https://github.com/owner/repo/tree/main',
  );
  assert.ok(one.outcome === 'ok' && two.outcome === 'ok');
  assert.notEqual(one.submission.id, two.submission.id, 'two stored attempts');
  assert.deepEqual(
    (await submissionsOf(learner)).sort(),
    [one.submission.id, two.submission.id].sort(),
    'both attempts stored',
  );
  let open = await reviewsOf(learner);
  assert.deepEqual(
    open.map((r) => [r.submission_id, r.reason, r.state]),
    [[two.submission.id, 'assignment_submission', 'review_needed']],
    'one review, on the newest attempt',
  );
  // Another assignment gets its own review.
  const other = await submit(learner, 'absent.other');
  assert.equal(other.outcome, 'ok');
  open = await reviewsOf(learner);
  assert.equal(open.length, 2);
  assert.equal(
    open[1]!.submission_id,
    other.outcome === 'ok' ? other.submission.id : null,
  );
  // Once a reviewer claims the first, the next attempt opens a new review.
  const actor = await reviewer();
  const claimed = await asApi(() =>
    reviews().claim(actor, String(open[0]!.id)),
  );
  assert.equal(claimed.outcome, 'ok', 'claim');
  const three = await submit(learner, 'absent.task');
  assert.equal(three.outcome, 'ok');
  open = await reviewsOf(learner);
  assert.deepEqual(
    open.map((r) => r.submission_id),
    [
      two.submission.id,
      other.outcome === 'ok' ? other.submission.id : null,
      three.outcome === 'ok' ? three.submission.id : null,
    ],
  );
});

test('AC8: locked, not-found and key-conflict outcomes store nothing and open nothing', async () => {
  const learner = await user();
  for (const [assignment, outcome] of [
    ['second.task', 'locked'],
    ['base.lesson', 'not_found'],
    ['base.missing', 'not_found'],
  ])
    assert.deepEqual(
      await submit(learner, assignment, 'refused-key-1'),
      { outcome },
      assignment,
    );
  assert.equal(await count('public.assignment_submissions', learner), 0);
  assert.equal(await count('public.manual_reviews', learner), 0);
  const key = randomUUID();
  assert.equal((await submit(learner, 'absent.task', key)).outcome, 'ok');
  assert.deepEqual(
    await submit(learner, 'absent.task', key, 'https://github.com/owner/other'),
    { outcome: 'key_conflict' },
  );
  assert.deepEqual(await submit(learner, 'absent.other', key), {
    outcome: 'key_conflict',
  });
  assert.equal(await count('public.assignment_submissions', learner), 1);
  assert.equal(await count('public.manual_reviews', learner), 1);
});

test('AC1: `unknown` is no longer a submission outcome; only `locked` is refused', async () => {
  const learner = await user();
  const outcomes = new Set<string>();
  for (const key of ['absent.task', 'absent.other', 'second.task', 'base.task'])
    outcomes.add((await submit(learner, key)).outcome);
  assert.deepEqual([...outcomes].sort(), ['locked', 'ok']);
});

test('AC8: an open_review failure rolls the submission back and keeps the key free', async () => {
  const learner = await user();
  const key = randomUUID();
  const fn = `${P}.open_review(uuid, text)`;
  await q(`revoke execute on function ${fn} from elzero_api`);
  try {
    await assert.rejects(submit(learner, 'absent.task', key));
  } finally {
    await q(`grant execute on function ${fn} to elzero_api`);
  }
  assert.equal(await count('public.assignment_submissions', learner), 0);
  assert.equal(await count('assignment_private.idempotency_keys', learner), 0);
  assert.equal(await count('public.manual_reviews', learner), 0);
  // The same key then records normally, with its review.
  const retry = await submit(learner, 'absent.task', key);
  assert.equal(retry.outcome, 'ok');
  assert.equal(await count('public.manual_reviews', learner), 1);
});

test('AC1: the store comments say a submission is refused only when the stage is locked', () => {
  const source = readFileSync(
    new URL('./assignments.ts', import.meta.url),
    'utf8',
  );
  const matches =
    source.match(
      /refused only when the stage is locked, as lessons \(#81b\)/g,
    ) ?? [];
  assert.ok(matches.length >= 2, 'recordChecked and submit comments');
  assert.doesNotMatch(source, /only when the stage is available/i);
  assert.doesNotMatch(
    source,
    /'not_found' \| 'locked' \| 'unknown' \| 'key_conflict'/,
    'SubmissionResult drops unknown',
  );
});

// --- AC8 and AC21: the reviewer queue ------------------------------------------

test('AC21: the queue lists the new review with its assignment, as reviewers see it', async () => {
  const actor = await reviewer();
  const learner = await user();
  const result = await submit(learner, 'absent.third');
  assert.ok(result.outcome === 'ok');
  const [review] = await reviewsOf(learner);
  const raw = await asApi(
    async () =>
      (await q(`select ${P}.review_queue($1, 100) as r`, [actor])).rows[0]
        .r as { reviews: Row[] },
  );
  const row = raw.reviews.find((r) => r.id === review.id);
  assert.ok(row, 'the review is in the queue');
  assert.equal(row.reason, 'assignment_submission');
  assert.equal(row.state, 'review_needed');
  assert.equal(row.claim, 'none');
  assert.deepEqual(row.assignment, {
    key: 'absent.third',
    titleAr: null,
    titleEn: 'absent.third',
  });
  // Through the store, so the shared schemas accept the new reason.
  const viaStore = await asApi(() => queues().queue(actor));
  assert.equal(viaStore.outcome, 'ok', JSON.stringify(viaStore));
  assert.ok(viaStore.outcome === 'ok');
  const listed = (
    viaStore.review as unknown as { reviews: { id: string; reason: string }[] }
  ).reviews.find((r) => r.id === review.id);
  assert.equal(listed?.reason, 'assignment_submission');
  // The learner's own submission is never in their own queue.
  await q(`select ${P}.set_reviewer($1, true)`, [learner]);
  const own = await asApi(
    async () =>
      (await q(`select ${P}.review_queue($1, 100) as r`, [learner])).rows[0]
        .r as { reviews: Row[] },
  );
  assert.ok(!own.reviews.some((r) => r.id === review.id));
});

test('AC21: a needs_review check of a submission that has an assignment_submission review is not in checks', async () => {
  const actor = await reviewer();
  const learner = await user();
  const result = await submit(learner, 'absent.task');
  assert.ok(result.outcome === 'ok');
  const item = String(
    (
      await q(
        "select id from public.content_items where item_key = 'absent.task'",
      )
    ).rows[0].id,
  );
  const job = String(
    (
      await q(
        `insert into public.assignment_check_jobs
         (user_id, submission_id, content_item_id, state, attempt_count, criteria)
         values ($1, $2, $3, 'needs_review', 3, '[]') returning id`,
        [learner, result.submission.id, item],
      )
    ).rows[0].id,
  );
  // A submission stored before 0036 (no review) with a stuck check is listed.
  const older = String(
    (
      await q(
        `insert into public.assignment_submissions
         (user_id, content_version_id, content_item_id, stage_version_id, status,
          evidence_source, verification_status, github_url)
         select $1, i.content_version_id, i.id, i.stage_version_id, 'submitted',
           'github_url', 'unverified', $2
           from public.content_items i where i.id = $3 returning id`,
        [learner, url, item],
      )
    ).rows[0].id,
  );
  const olderJob = String(
    (
      await q(
        `insert into public.assignment_check_jobs
         (user_id, submission_id, content_item_id, state, attempt_count, criteria)
         values ($1, $2, $3, 'needs_review', 3, '[]') returning id`,
        [learner, older, item],
      )
    ).rows[0].id,
  );
  const queue = await asApi(
    async () =>
      (await q(`select ${P}.review_queue($1, 100) as r`, [actor])).rows[0]
        .r as { reviews: Row[]; checks: Row[] },
  );
  const jobs = queue.checks.map((c) => c.jobId);
  assert.ok(
    !jobs.includes(job),
    'hidden behind its assignment_submission review',
  );
  assert.ok(
    jobs.includes(olderJob),
    'a submission without a review stays listed',
  );
});

// --- AC9: verified results come only from a finalized review ---------------------

const ledger = async (learner: string) =>
  (
    await q(
      'select event_kind, source_id from public.xp_ledger where user_id = $1 order by created_at',
      [learner],
    )
  ).rows;

test('AC9: a finalized pass awards assignment_pass once per assignment key and records one streak day', async () => {
  const actor = await reviewer();
  const learner = await user();
  const first = await submit(learner, 'absent.task');
  assert.ok(first.outcome === 'ok');
  const [review] = await reviewsOf(learner);
  const finalized = await decide(actor, String(review.id), good);
  assert.ok(finalized.outcome === 'ok');
  assert.equal(finalized.review.reason, 'assignment_submission');
  assert.equal(finalized.review.verdict, 'pass');
  assert.ok(
    finalized.streak === 'attributed' || finalized.streak === 'grace',
    String(finalized.streak),
  );
  assert.deepEqual(await ledger(learner), [
    { event_kind: 'assignment_pass', source_id: 'absent.task' },
  ]);
  const days = await q(
    'select source_kind, source_ref from public.streak_days where user_id = $1',
    [learner],
  );
  assert.deepEqual(days.rows, [
    { source_kind: 'task', source_ref: first.submission.id },
  ]);
  // A resubmission of the same assignment that passes earns no more XP.
  const again = await submit(learner, 'absent.task');
  assert.ok(again.outcome === 'ok');
  const second = (await reviewsOf(learner)).find(
    (r) => r.submission_id === again.submission.id,
  );
  assert.ok(second);
  await decide(actor, String(second.id), good);
  assert.deepEqual(await ledger(learner), [
    { event_kind: 'assignment_pass', source_id: 'absent.task' },
  ]);
  // The submission itself stays unverified; stage progress is untouched.
  assert.equal(await count('public.stage_progress', learner), 0);
});

test('AC9: a fail awards nothing; one appeal is allowed and its pass awards assignment_pass', async () => {
  const actor = await reviewer();
  const other = await reviewer();
  const learner = await user();
  const result = await submit(learner, 'absent.other');
  assert.ok(result.outcome === 'ok');
  const [review] = await reviewsOf(learner);
  const failed = await decide(actor, String(review.id), weak);
  assert.ok(failed.outcome === 'ok');
  assert.equal(failed.review.verdict, 'fail');
  assert.deepEqual(await ledger(learner), []);
  assert.equal(await count('public.streak_days', learner), 0);
  // The learner sees the review and appeals it once.
  const seen = await asApi(() =>
    reviews().learnerView(learner, String(review.id)),
  );
  assert.equal(seen.outcome, 'ok', JSON.stringify(seen));
  assert.ok(seen.outcome === 'ok');
  assert.equal(seen.review.reason, 'assignment_submission');
  const appealed = await asApi(() =>
    reviews().appeal(learner, String(review.id)),
  );
  assert.equal(appealed.outcome, 'ok', JSON.stringify(appealed));
  assert.ok(appealed.outcome === 'ok');
  assert.equal(appealed.review.reason, 'appeal');
  const twice = await asApi(() => reviews().appeal(learner, String(review.id)));
  assert.notEqual(twice.outcome, 'ok', 'one appeal per attempt');
  // Another reviewer passes the appeal.
  await decide(other, appealed.review.id, good);
  assert.deepEqual(await ledger(learner), [
    { event_kind: 'assignment_pass', source_id: 'absent.other' },
  ]);
});
