import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import * as shared from '@elzero/shared';
import * as databasePackage from './index.js';
import { createManualReviewStore } from './manual-review.js';
import { createTestDatabase } from './testing.js';

// #37 (37b) AC3-AC11: the reviewer functions of migration 0026
// (manual_review_private.review_queue, start_check_review, reviewer_review),
// called as elzero_api like the API does; the replaced
// admin_private.audit_feed with manual_review_audit as source 4; and the
// store in packages/database/src/review-queue.ts.
// Contract (beyond the spec):
// - review_queue(actor, max_rows) returns jsonb { reviews, reviewsMore,
//   checks, checksMore } with camelCase row keys exactly as spec 3.2.
// - start_check_review returns the claimed 0017 row (to_jsonb, snake_case)
//   like claim_review.
// - reviewer_review returns jsonb { review, assignment, rubric,
//   passThreshold, check }: `review` is the 0017 row (snake_case) without
//   user_id; the rest is camelCase as spec 3.2.
// - createReviewQueueStore(db) is exported from the package index with
//   queue(actor), startCheck(actor, jobId) and reviewerView(actor, reviewId).
//   Each returns the ManualReviewResult shape: { outcome: 'ok', review: T }
//   or { outcome: 'forbidden' | 'conflict' | 'not_found' | 'invalid' }, where
//   T is the shared gradingQueueResponseSchema (the spec's
//   reviewQueueResponseSchema is taken by habits.ts), manualReviewReviewerSchema or
//   reviewerWorkSchema value. The store and the new schemas are read through
//   namespaces so their absence fails each test on its own.
type Db = Awaited<ReturnType<typeof createTestDatabase>>;
type Json = Record<string, unknown>;
type QueueReview = {
  id: string;
  reason: string;
  state: string;
  dueAt: string;
  createdAt: string;
  claim: string;
  assignment: Json;
};
type QueueCheck = {
  jobId: string;
  waitingSince: string;
  attemptCount: number;
  assignment: Json;
};
type Queue = {
  reviews: QueueReview[];
  reviewsMore: boolean;
  checks: QueueCheck[];
  checksMore: boolean;
};

const P = 'manual_review_private';
const forbidden = /review_forbidden/;
const conflict = /review_conflict/;
const notFound = /review_not_found/;
const invalid = /review_invalid/;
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
const rubricV1 = [
  { key: 'correctness', maxPoints: 40, position: 1 },
  { key: 'structure_semantics', maxPoints: 25, position: 2 },
  { key: 'styling_responsive', maxPoints: 20, position: 3 },
  { key: 'code_quality', maxPoints: 15, position: 4 },
];
const day = (n: number, seconds = 0) =>
  new Date(Date.UTC(2026, 0, n, 0, 0, seconds)).toISOString();
const time = (value: unknown) => new Date(value as string).getTime();
const byString = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);

// Helpers bound to one database, so tests that count whole lists can use a
// fresh one.
async function world(d: Db) {
  const q = (text: string, params: unknown[] = []) =>
    d.client.query<Json>(text, params);
  const one = async (text: string, params: unknown[] = []) =>
    String((await q(text, params)).rows[0].id);
  const track = await one(
    `insert into public.tracks (key) values ('front-end') returning id`,
  );
  const version = await one(
    `insert into public.content_versions (track_id, label) values ($1, 'v') returning id`,
    [track],
  );
  const stage = await one(
    `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
     values ($1, 'base', 1, 'base') returning id`,
    [version],
  );
  let seq = 0;
  async function asApi<T>(fn: () => Promise<T>) {
    await d.client.exec('set session authorization elzero_api');
    try {
      return await fn();
    } finally {
      await d.client.exec('set session authorization postgres');
    }
  }
  const call = <T = Json>(fn: string, ...args: unknown[]) =>
    asApi(async () => {
      const marks = args.map((_, i) => `$${i + 1}`).join(', ');
      return (await q(`select ${P}.${fn}(${marks}) as r`, args)).rows[0].r as T;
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
  type Titles = { titleAr?: string | null; titleEn?: string | null };
  async function submission(owner: string, titles: Titles = {}) {
    const n = ++seq;
    const key = `task.${n}`;
    const titleEn = titles.titleEn === undefined ? `Task ${n}` : titles.titleEn;
    const titleAr = titles.titleAr ?? null;
    const item = await one(
      `insert into public.content_items
       (stage_version_id, content_version_id, item_key, kind, position, title_ar, title_en)
       values ($1, $2, $3, 'assignment', $4, $5, $6) returning id`,
      [stage, version, key, n, titleAr, titleEn],
    );
    const githubUrl = `https://github.com/learner-${n}/repo-${n}`;
    const id = await one(
      `insert into public.assignment_submissions
       (user_id, content_version_id, content_item_id, stage_version_id, status,
        evidence_source, verification_status, github_url)
       values ($1, $2, $3, $4, 'submitted', 'github_url', 'unverified', $5)
       returning id`,
      [owner, version, item, stage, githubUrl],
    );
    return { id, key, item, githubUrl, titleAr, titleEn };
  }
  type Sub = Awaited<ReturnType<typeof submission>>;
  async function job(
    owner: string,
    sub: Sub,
    {
      state = 'needs_review',
      attempts = 3,
      at = new Date().toISOString(),
      criteria = [] as unknown[],
    } = {},
  ) {
    return one(
      `insert into public.assignment_check_jobs
       (user_id, submission_id, content_item_id, state, attempt_count, criteria,
        created_at, updated_at)
       values ($1, $2, $3, $4, $5, $6, $7, $7) returning id`,
      [owner, sub.id, sub.item, state, attempts, JSON.stringify(criteria), at],
    );
  }
  const open = async (sub: Sub, reason = 'project_submission') =>
    (await call<Json>('open_review', sub.id, reason)).id as string;
  const claim = (actor: string, review: string) =>
    call('claim_review', actor, review, 1);
  const score = (
    actor: string,
    review: string,
    scores: object = good,
    feedback = 'ok',
  ) => call('save_scores', actor, review, JSON.stringify(scores), feedback);
  const finalize = (actor: string, review: string) =>
    call('finalize_review', actor, review);
  const due = (review: string, at: string) =>
    q('update public.manual_reviews set due_at = $2 where id = $1', [
      review,
      at,
    ]);
  const queue = (actor: string | null, max: number | null = 100) =>
    call<Queue>('review_queue', actor, max);
  const start = (actor: string | null, jobId: string | null) =>
    call<Json>('start_check_review', actor, jobId);
  const view = (actor: string | null, review: string | null) =>
    call<Json>('reviewer_review', actor, review);
  const audit = async (review: string) =>
    (
      await q(
        `select action, actor from public.manual_review_audit
          where review_id = $1 order by at, seq`,
        [review],
      )
    ).rows.map((r) => [r.action, r.actor]);
  return {
    d,
    q,
    stage,
    version,
    asApi,
    call,
    user,
    reviewer,
    submission,
    job,
    open,
    claim,
    score,
    finalize,
    due,
    queue,
    start,
    view,
    audit,
  };
}
type World = Awaited<ReturnType<typeof world>>;

let database: Db;
let w: World;
before(async () => {
  database = await createTestDatabase();
  w = await world(database);
});
after(() => database.close());

// A fresh database for tests that read whole lists.
async function fresh(fn: (w: World) => Promise<void>) {
  const d = await createTestDatabase();
  try {
    await fn(await world(d));
  } finally {
    await d.close();
  }
}

// --- AC3: the review list ----------------------------------------------------------

// #115 round 2: inside one (time, source) the feed orders by seq, the old
// numeric id (the written order), newest written first. seq never leaves the
// database, so the tests read it as the owner.
const feedSeqSql = `select '4-' || id k, seq from public.manual_review_audit
  union all select '3-' || id, seq from admin_private.audit_events
  union all select '2-' || id, seq from content_admin.audit
  union all select '1-' || id, seq from manual_review_private.reviewer_audit`;
const bySeq = (rows: Record<string, unknown>[]) => {
  const seq = new Map(rows.map((r) => [String(r.k), Number(r.seq)]));
  const of = (x: { src: number; id: string | number }) => {
    const value = seq.get(`${x.src}-${x.id}`);
    assert.ok(value !== undefined, `seq of ${x.src}-${x.id}`);
    return value;
  };
  return (
    x: { src: number; id: string | number },
    y: { src: number; id: string | number },
  ) => of(y) - of(x);
};

test('AC3: review_queue refuses a non-reviewer, a revoked reviewer and a null actor', async () => {
  const nobody = await w.user();
  await assert.rejects(w.queue(nobody), forbidden);
  const revoked = await w.reviewer();
  await w.queue(revoked);
  await w.q(`select ${P}.set_reviewer($1, false)`, [revoked]);
  await assert.rejects(w.queue(revoked), forbidden);
  await assert.rejects(w.queue(null), /review_forbidden|review_invalid/);
  await assert.rejects(w.queue(randomUUID()), forbidden);
});

test('AC3: reviews are listed by due_at then id, waiting and in progress only, with claim none/self/other', async () => {
  await fresh(async (f) => {
    const me = await f.reviewer();
    const other = await f.reviewer();
    const learner = await f.user();
    // r1: waiting, unclaimed, from a failed check.
    const r1 = await f.open(await f.submission(learner), 'check_failed');
    // r2: claimed by me, still waiting.
    const r2 = await f.open(await f.submission(learner));
    await f.claim(me, r2);
    // r3: claimed and scored by the other reviewer (audit).
    const r3 = await f.open(await f.submission(learner));
    await f.claim(other, r3);
    await f.score(other, r3);
    // r4: finalized by me: never listed.
    const r4 = await f.open(await f.submission(learner));
    await f.claim(me, r4);
    await f.score(me, r4, weak);
    await f.finalize(me, r4);
    // r5: my own submission: never listed for me.
    const r5 = await f.open(await f.submission(me));
    // r6: the appeal of r4, which I finalized: never listed for me.
    const r6 = (await f.call<Json>('appeal_review', learner, r4)).id as string;
    // r7, r8: the same due time, so id breaks the tie.
    const r7 = await f.open(await f.submission(learner));
    const r8 = await f.open(await f.submission(learner));
    await f.due(r2, day(1));
    await f.due(r3, day(2));
    await f.due(r7, day(3));
    await f.due(r8, day(3));
    await f.due(r1, day(4));
    await f.due(r5, day(5));
    await f.due(r6, day(6));

    const mine = await f.queue(me);
    const [first, second] = [r7, r8].sort(byString);
    assert.deepEqual(
      mine.reviews.map((r) => r.id),
      [r2, r3, first, second, r1],
      'due_at, then id; no finalized, own or own-appeal review',
    );
    const row = (list: QueueReview[], id: string) => {
      const found = list.find((r) => r.id === id);
      assert.ok(found, id);
      return found;
    };
    assert.deepEqual(
      [r1, r2, r3, r7].map((id) => {
        const r = row(mine.reviews, id);
        return [r.reason, r.state, r.claim];
      }),
      [
        ['check_failed', 'review_needed', 'none'],
        ['project_submission', 'review_needed', 'self'],
        ['project_submission', 'audit', 'other'],
        ['project_submission', 'review_needed', 'none'],
      ],
    );
    assert.equal(time(row(mine.reviews, r2).dueAt), time(day(1)));
    assert.ok(!Number.isNaN(time(row(mine.reviews, r2).createdAt)));

    // The other reviewer sees my submission's review and the appeal.
    const theirs = await f.queue(other);
    assert.deepEqual(
      theirs.reviews.map((r) => r.id),
      [r2, r3, first, second, r1, r5, r6],
    );
    assert.equal(row(theirs.reviews, r2).claim, 'other');
    assert.equal(row(theirs.reviews, r3).claim, 'self');
    assert.deepEqual(
      [row(theirs.reviews, r6).reason, row(theirs.reviews, r6).claim],
      ['appeal', 'none'],
    );
    assert.equal(mine.reviewsMore, false);
    assert.equal(theirs.reviewsMore, false);
  });
});

// --- AC4: the stuck-check list --------------------------------------------------

test('AC4: needs_review jobs are listed once per submission (latest job), oldest first, with the exclusions', async () => {
  await fresh(async (f) => {
    const me = await f.reviewer();
    const other = await f.reviewer();
    const learner = await f.user();
    // s1: two stuck jobs; the later one is the row.
    const s1 = await f.submission(learner);
    await f.job(learner, s1, { at: day(5), attempts: 3 });
    const j1 = await f.job(learner, s1, { at: day(6), attempts: 4 });
    // s2: the oldest waiting.
    const s2 = await f.submission(learner);
    const j2 = await f.job(learner, s2, { at: day(2) });
    // s3: a check_failed review is open: hidden.
    const s3 = await f.submission(learner);
    await f.job(learner, s3, { at: day(1) });
    await f.open(s3, 'check_failed');
    // s4: a check_failed review was finalized: hidden too.
    const s4 = await f.submission(learner);
    await f.job(learner, s4, { at: day(1) });
    const r4 = await f.open(s4, 'check_failed');
    await f.claim(other, r4);
    await f.score(other, r4);
    await f.finalize(other, r4);
    // s5: my own stuck job: hidden for me only.
    const s5 = await f.submission(me);
    const j5 = await f.job(me, s5, { at: day(3) });
    // s6-s10: jobs in every other state: hidden.
    for (const state of [
      'queued',
      'running',
      'passed',
      'failed',
      'error_retryable',
    ])
      await f.job(learner, await f.submission(learner), { state, at: day(1) });
    // s11, s12: the same waiting time, so id breaks the tie.
    const j11 = await f.job(learner, await f.submission(learner), {
      at: day(7),
    });
    const j12 = await f.job(learner, await f.submission(learner), {
      at: day(7),
    });
    // s13: only a project review exists: still listed.
    const s13 = await f.submission(learner);
    const j13 = await f.job(learner, s13, { at: day(8) });
    await f.open(s13, 'project_submission');
    // s14: an older stuck job, then a newer job that passed: hidden.
    const s14 = await f.submission(learner);
    await f.job(learner, s14, { at: day(4) });
    await f.job(learner, s14, { state: 'passed', at: day(9) });

    const [first, second] = [j11, j12].sort(byString);
    const mine = await f.queue(me);
    assert.deepEqual(
      mine.checks.map((c) => c.jobId),
      [j2, j1, first, second, j13],
    );
    const one = mine.checks.find((c) => c.jobId === j1);
    assert.equal(one?.attemptCount, 4);
    assert.equal(time(one?.waitingSince), time(day(6)));
    assert.deepEqual(one?.assignment, {
      key: s1.key,
      titleAr: null,
      titleEn: s1.titleEn,
    });
    assert.equal(mine.checksMore, false);
    const theirs = await f.queue(other);
    assert.deepEqual(
      theirs.checks.map((c) => c.jobId),
      [j2, j5, j1, first, second, j13],
    );
  });
});

// --- AC5: what a queue row carries -------------------------------------------------

test('AC5: queue rows carry exactly the spec keys and no learner, reviewer, submission, score, feedback or URL', async () => {
  await fresh(async (f) => {
    const me = await f.reviewer();
    const other = await f.reviewer();
    const learner = await f.user();
    const plain = await f.submission(learner, {
      titleAr: null,
      titleEn: 'Landing page',
    });
    const arabicOnly = await f.submission(learner, {
      titleAr: 'صفحة الهبوط',
      titleEn: null,
    });
    const scored = await f.open(plain);
    await f.claim(other, scored);
    await f.score(other, scored, good, 'Private feedback text');
    await f.open(arabicOnly, 'check_failed');
    await f.claim(me, await f.open(await f.submission(learner)));
    const stuck = await f.submission(learner);
    await f.job(learner, stuck, {
      criteria: [
        { id: 'has-title', label: 'The page has a title', passed: false },
      ],
    });

    const result = await f.queue(me);
    assert.deepEqual(Object.keys(result).sort(), [
      'checks',
      'checksMore',
      'reviews',
      'reviewsMore',
    ]);
    assert.equal(result.reviews.length, 3);
    assert.equal(result.checks.length, 1);
    for (const r of result.reviews) {
      assert.deepEqual(Object.keys(r).sort(), [
        'assignment',
        'claim',
        'createdAt',
        'dueAt',
        'id',
        'reason',
        'state',
      ]);
      assert.deepEqual(Object.keys(r.assignment).sort(), [
        'key',
        'titleAr',
        'titleEn',
      ]);
    }
    for (const c of result.checks)
      assert.deepEqual(Object.keys(c).sort(), [
        'assignment',
        'attemptCount',
        'jobId',
        'waitingSince',
      ]);
    const byId = new Map(result.reviews.map((r) => [r.id, r]));
    assert.deepEqual(byId.get(scored)?.assignment, {
      key: plain.key,
      titleAr: null,
      titleEn: 'Landing page',
    });
    assert.ok(
      result.reviews.some(
        (r) =>
          r.assignment.titleAr === 'صفحة الهبوط' &&
          r.assignment.titleEn === null,
      ),
      'a null English title stays null',
    );
    const text = JSON.stringify(result);
    for (const [name, value] of Object.entries({
      learner,
      me,
      other,
      submission: plain.id,
      stuckSubmission: stuck.id,
      url: 'github.com',
      feedback: 'Private feedback text',
      user_id: 'user_id',
      reviewer_id: 'reviewer_id',
      submission_id: 'submission_id',
      scores: 'scores',
      criteria: 'criteria',
    }))
      assert.ok(!text.includes(value), `queue contains ${name}`);
  });
});

test('AC5: max_rows is clamped to 1-100 and the "more" flags are exact at 100 and 101 rows', async () => {
  await fresh(async (f) => {
    const me = await f.reviewer();
    const learner = await f.user();
    // Bulk rows, written as the owner.
    const bulk = async (from: number, to: number) => {
      await f.q(
        `insert into public.content_items
         (stage_version_id, content_version_id, item_key, kind, position, title_en)
         select $1, $2, 'bulk.' || g, 'assignment', 1000 + g, 'Bulk ' || g
           from generate_series($3::int, $4::int) g`,
        [f.stage, f.version, from, to],
      );
      await f.q(
        `insert into public.assignment_submissions
         (user_id, content_version_id, content_item_id, stage_version_id, status,
          evidence_source, verification_status, github_url)
         select $1, $2, i.id, $3, 'submitted', 'github_url', 'unverified',
           'https://github.com/owner/repo'
           from public.content_items i
          where i.item_key like 'bulk.%'
            and split_part(i.item_key, '.', 2)::int between $4 and $5`,
        [learner, f.version, f.stage, from, to],
      );
      await f.q(
        `insert into public.manual_reviews (user_id, submission_id, reason, due_at)
         select s.user_id, s.id, 'project_submission',
           now() + make_interval(hours => split_part(i.item_key, '.', 2)::int)
           from public.assignment_submissions s
           join public.content_items i on i.id = s.content_item_id
          where i.item_key like 'bulk.%'
            and split_part(i.item_key, '.', 2)::int between $1 and $2`,
        [from, to],
      );
      await f.q(
        `insert into public.assignment_check_jobs
         (user_id, submission_id, content_item_id, state, attempt_count, updated_at)
         select s.user_id, s.id, s.content_item_id, 'needs_review', 3,
           now() - make_interval(hours => 1000 - split_part(i.item_key, '.', 2)::int)
           from public.assignment_submissions s
           join public.content_items i on i.id = s.content_item_id
          where i.item_key like 'bulk.%'
            and split_part(i.item_key, '.', 2)::int between $1 and $2`,
        [from, to],
      );
    };
    await bulk(1, 100);
    const sizes = async (max: number | null) => {
      const r = await f.queue(me, max);
      return [r.reviews.length, r.reviewsMore, r.checks.length, r.checksMore];
    };
    assert.deepEqual(await sizes(100), [100, false, 100, false], '100 rows');
    assert.deepEqual(await sizes(null), [100, false, 100, false], 'default');
    assert.deepEqual(await sizes(1000), [100, false, 100, false], 'clamped');
    await bulk(101, 101);
    assert.deepEqual(await sizes(100), [100, true, 100, true], '101 rows');
    assert.deepEqual(await sizes(null), [100, true, 100, true]);
    assert.deepEqual(await sizes(1000), [100, true, 100, true]);
    assert.deepEqual(await sizes(7), [7, true, 7, true]);
    assert.deepEqual(await sizes(0), [1, true, 1, true], 'at least 1');
    assert.deepEqual(await sizes(-5), [1, true, 1, true]);
    // The first page is the earliest due and the longest waiting.
    const first = await f.queue(me, 1);
    assert.equal(first.reviews[0].assignment.key, 'bulk.1');
    assert.equal(first.checks[0].assignment.key, 'bulk.1');
  });
});

// --- AC6: starting a review from a stuck check ---------------------------------------

test('AC6: start_check_review opens and claims one check_failed review, audited, and repeats idempotently', async () => {
  const me = await w.reviewer();
  const other = await w.reviewer();
  const learner = await w.user();
  const sub = await w.submission(learner);
  const at = day(9);
  const jobId = await w.job(learner, sub, { at, attempts: 3 });
  const started = await w.start(me, jobId);
  assert.equal(started.reason, 'check_failed');
  assert.equal(started.state, 'review_needed');
  assert.equal(started.reviewer_id, me);
  assert.equal(started.submission_id, sub.id);
  assert.ok(started.rubric_version_id, 'the approved rubric is pinned');
  const review = String(started.id);
  assert.deepEqual(await w.audit(review), [
    ['created', null],
    ['claimed', me],
  ]);
  const again = await w.start(me, jobId);
  assert.equal(again.id, review, 'the same review');
  assert.equal((await w.audit(review)).length, 2, 'no new audit row');
  const reviews = await w.q(
    'select id, reason from public.manual_reviews where submission_id = $1',
    [sub.id],
  );
  assert.deepEqual(reviews.rows, [{ id: review, reason: 'check_failed' }]);
  const stored = (
    await w.q(
      'select state, attempt_count, updated_at from public.assignment_check_jobs where id = $1',
      [jobId],
    )
  ).rows[0];
  assert.equal(stored.state, 'needs_review', 'the job stays needs_review');
  assert.equal(stored.attempt_count, 3);
  assert.equal(time(stored.updated_at), time(at), 'the job is not touched');
  // From now on the queue shows the review, not the job.
  const mine = await w.queue(me);
  assert.ok(!mine.checks.some((c) => c.jobId === jobId), 'job hidden');
  assert.equal(mine.reviews.find((r) => r.id === review)?.claim, 'self');
  assert.equal(
    (await w.queue(other)).reviews.find((r) => r.id === review)?.claim,
    'other',
  );
});

test('AC6: start_check_review claims a check_failed review that was already open for the submission', async () => {
  const me = await w.reviewer();
  const learner = await w.user();
  const sub = await w.submission(learner);
  const jobId = await w.job(learner, sub);
  const opened = await w.open(sub, 'check_failed');
  const started = await w.start(me, jobId);
  assert.equal(started.id, opened);
  assert.equal(started.reviewer_id, me);
  assert.deepEqual(await w.audit(opened), [
    ['created', null],
    ['claimed', me],
  ]);
});

// --- AC7: refusals change nothing --------------------------------------------------

test('AC7: start_check_review refusals change nothing', async () => {
  const me = await w.reviewer();
  const other = await w.reviewer();
  const learner = await w.user();
  const sub = await w.submission(learner);
  const jobId = await w.job(learner, sub);
  const snapshot = async () => [
    (await w.q('select count(*)::int n from public.manual_reviews')).rows[0].n,
    (await w.q('select count(*)::int n from public.manual_review_audit'))
      .rows[0].n,
    (
      await w.q(
        'select to_jsonb(j) j from public.assignment_check_jobs j where id = $1',
        [jobId],
      )
    ).rows[0].j,
  ];
  const unchanged = async (
    action: () => Promise<unknown>,
    error: RegExp,
    why: string,
  ) => {
    const before = await snapshot();
    await assert.rejects(action(), error, why);
    assert.deepEqual(await snapshot(), before, `${why} changed nothing`);
  };
  const nobody = await w.user();
  await unchanged(() => w.start(nobody, jobId), forbidden, 'non-reviewer');
  const revoked = await w.reviewer();
  await w.q(`select ${P}.set_reviewer($1, false)`, [revoked]);
  await unchanged(() => w.start(revoked, jobId), forbidden, 'revoked reviewer');
  // A reviewer cannot start a review of their own stuck check.
  const ownSub = await w.submission(me);
  const ownJob = await w.job(me, ownSub);
  await unchanged(() => w.start(me, ownJob), forbidden, 'own job');
  assert.equal(
    (
      await w.q(
        'select 1 from public.manual_reviews where submission_id = $1',
        [ownSub.id],
      )
    ).rows.length,
    0,
  );
  await unchanged(() => w.start(me, randomUUID()), notFound, 'unknown job');
  await unchanged(() => w.start(null, jobId), invalid, 'null actor');
  await unchanged(() => w.start(me, null), invalid, 'null job');
  for (const state of [
    'queued',
    'running',
    'passed',
    'failed',
    'error_retryable',
  ]) {
    const s = await w.submission(learner);
    const j = await w.job(learner, s, { state });
    await unchanged(() => w.start(me, j), conflict, state);
    assert.equal(
      (
        await w.q(
          'select 1 from public.manual_reviews where submission_id = $1',
          [s.id],
        )
      ).rows.length,
      0,
      `${state}: no review`,
    );
  }
  // Another reviewer holds the review of this job.
  await w.start(other, jobId);
  await unchanged(
    () => w.start(me, jobId),
    conflict,
    'held by another reviewer',
  );
  // Past review_needed, even for the reviewer who holds it.
  const held = String((await w.start(other, jobId)).id);
  await w.score(other, held);
  await unchanged(() => w.start(other, jobId), conflict, 'already scored');
});

// --- AC8: concurrency -------------------------------------------------------------

test('AC8: two reviewers starting the same job at once give one claimed review and one review_conflict', async () => {
  const a = await w.reviewer();
  const b = await w.reviewer();
  const learner = await w.user();
  const sub = await w.submission(learner);
  const jobId = await w.job(learner, sub);
  await database.client.exec('set session authorization elzero_api');
  let results: PromiseSettledResult<unknown>[];
  try {
    const run = (actor: string) =>
      w.q(`select ${P}.start_check_review($1, $2) as r`, [actor, jobId]);
    results = await Promise.allSettled([run(a), run(b)]);
  } finally {
    await database.client.exec('set session authorization postgres');
  }
  const won = results.filter((r) => r.status === 'fulfilled');
  const lost = results.filter(
    (r): r is PromiseRejectedResult => r.status === 'rejected',
  );
  assert.equal(won.length, 1, 'one claimed review');
  assert.equal(lost.length, 1, 'one refusal');
  assert.match(String(lost[0].reason), conflict);
  const rows = (
    await w.q(
      'select id, reviewer_id from public.manual_reviews where submission_id = $1',
      [sub.id],
    )
  ).rows;
  assert.equal(rows.length, 1, 'one review');
  assert.ok(([a, b] as string[]).includes(String(rows[0].reviewer_id)));
  assert.deepEqual(
    (await w.audit(String(rows[0].id))).map((r) => r[0]),
    ['created', 'claimed'],
  );
});

// --- AC9: the reviewer's working view -------------------------------------------------

test('AC9: reviewer_review gives the holder the review, assignment, rubric, threshold and no check for a project', async () => {
  const me = await w.reviewer();
  const learner = await w.user();
  const sub = await w.submission(learner, {
    titleAr: 'صفحة شخصية',
    titleEn: 'Profile page',
  });
  const review = await w.open(sub);
  await w.claim(me, review);
  const work = await w.view(me, review);
  assert.deepEqual(Object.keys(work).sort(), [
    'assignment',
    'check',
    'passThreshold',
    'review',
    'rubric',
  ]);
  const row = work.review as Json;
  assert.equal(row.id, review);
  assert.equal(row.reviewer_id, me);
  assert.equal(row.state, 'review_needed');
  assert.equal(row.reason, 'project_submission');
  assert.equal('user_id' in row, false, 'no learner id');
  const assignment = work.assignment as Json;
  assert.deepEqual(Object.keys(assignment).sort(), [
    // 0044: the code of a code submission, null for a link.
    'code',
    'githubUrl',
    'key',
    'submittedAt',
    'titleAr',
    'titleEn',
  ]);
  assert.equal(assignment.key, sub.key);
  assert.equal(assignment.titleAr, 'صفحة شخصية');
  assert.equal(assignment.titleEn, 'Profile page');
  assert.equal(assignment.githubUrl, sub.githubUrl);
  assert.equal(assignment.code, null);
  assert.ok(!Number.isNaN(time(assignment.submittedAt)));
  assert.deepEqual(work.rubric, rubricV1);
  assert.equal(work.passThreshold, 70);
  assert.equal(work.check, null);
  assert.ok(!JSON.stringify(work).includes(learner), 'no learner id anywhere');
});

test('AC9: a check_failed review shows the latest job attempts and criteria; the view stays readable once finalized', async () => {
  const me = await w.reviewer();
  const learner = await w.user();
  const sub = await w.submission(learner);
  await w.job(learner, sub, { state: 'failed', attempts: 1, at: day(1) });
  const criteria = [
    { id: 'has-title', label: 'The page has a title', passed: false },
    {
      id: 'html-lang',
      label: 'The html element has a lang attribute',
      passed: true,
    },
  ];
  const jobId = await w.job(learner, sub, {
    attempts: 4,
    at: day(2),
    criteria,
  });
  const review = String((await w.start(me, jobId)).id);
  const work = await w.view(me, review);
  assert.deepEqual(work.check, { attemptCount: 4, criteria });
  await w.score(me, review, weak, 'first pass');
  await w.score(me, review, good, 'Clear structure.');
  await w.finalize(me, review);
  const done = (await w.view(me, review)).review as Json;
  assert.equal(done.state, 'finalized');
  assert.equal(done.total, 80);
  assert.equal(done.verdict, 'pass');
  assert.equal(done.feedback, 'Clear structure.');
  assert.deepEqual(done.scores, good);
});

test('AC9: the view of a check_failed review shows the stopped job, not a newer one', async () => {
  const me = await w.reviewer();
  const learner = await w.user();
  const sub = await w.submission(learner);
  const jobId = await w.job(learner, sub, { attempts: 3, at: day(2) });
  const review = String((await w.start(me, jobId)).id);
  await w.job(learner, sub, { state: 'passed', attempts: 1, at: day(3) });
  const work = await w.view(me, review);
  assert.deepEqual(work.check, { attemptCount: 3, criteria: [] });
});

test('AC3: an in-progress review whose reviewer account was deleted reads as claimed by another reviewer', async () => {
  await fresh(async (f) => {
    const me = await f.reviewer();
    const gone = await f.reviewer();
    const learner = await f.user();
    const review = await f.open(await f.submission(learner));
    await f.claim(gone, review);
    await f.score(gone, review);
    await f.q('delete from auth.users where id = $1', [gone]);
    const row = (await f.queue(me)).reviews.find((r) => r.id === review);
    assert.equal(row?.state, 'audit');
    assert.equal(row?.claim, 'other');
  });
});

test('AC9: only the holder reads the view; others, unclaimed reviews and non-reviewers are refused', async () => {
  const me = await w.reviewer();
  const other = await w.reviewer();
  const learner = await w.user();
  const held = await w.open(await w.submission(learner));
  await w.claim(me, held);
  const unclaimed = await w.open(await w.submission(learner));
  await assert.rejects(w.view(other, held), forbidden, 'another reviewer');
  await assert.rejects(w.view(me, unclaimed), forbidden, 'unclaimed');
  await assert.rejects(w.view(learner, held), forbidden, 'the learner');
  await assert.rejects(w.view(await w.user(), held), forbidden, 'non-reviewer');
  await assert.rejects(w.view(me, randomUUID()), notFound, 'unknown review');
  await assert.rejects(w.view(null, held), invalid, 'null actor');
  await assert.rejects(w.view(me, null), invalid, 'null review');
  // A reviewer whose role was revoked loses the view of their own claim.
  await w.q(`select ${P}.set_reviewer($1, false)`, [me]);
  await assert.rejects(w.view(me, held), forbidden, 'revoked');
});

test('AC9: an appeal view shows nothing of the original review (question 5)', async () => {
  const first = await w.reviewer();
  const second = await w.reviewer();
  const learner = await w.user();
  const original = await w.open(await w.submission(learner));
  await w.claim(first, original);
  await w.score(first, original, weak, 'Original private feedback');
  await w.finalize(first, original);
  const appeal = (await w.call<Json>('appeal_review', learner, original))
    .id as string;
  await w.claim(second, appeal);
  const work = await w.view(second, appeal);
  const row = work.review as Json;
  assert.equal(row.reason, 'appeal');
  for (const key of ['scores', 'feedback', 'total', 'verdict'])
    assert.equal(row[key] ?? null, null, key);
  assert.equal(work.check, null);
  const text = JSON.stringify(work);
  assert.ok(!text.includes('Original private feedback'), 'original feedback');
  assert.ok(!text.includes(first), 'original reviewer');
  assert.ok(!text.includes(original), 'original review id');
  assert.ok(!text.includes(learner), 'learner');
  assert.deepEqual(Object.keys(work).sort(), [
    'assignment',
    'check',
    'passThreshold',
    'review',
    'rubric',
  ]);
  await assert.rejects(w.view(first, appeal), forbidden);
});

// --- AC10: score, re-score and finalize through the 0017 functions ---------------------

test('AC10: a review started from the queue scores, re-scores and finalizes; a pass awards XP once', async () => {
  const create = (databasePackage as Record<string, unknown>)
    .createReviewQueueStore as ((db: unknown) => Store) | undefined;
  assert.equal(typeof create, 'function', 'createReviewQueueStore exported');
  const me = await w.reviewer();
  const learner = await w.user();
  const sub = await w.submission(learner);
  const jobId = await w.job(learner, sub);
  const reviews = createManualReviewStore(database.db);
  const queue = create!(database.db);
  const started = await w.asApi(() => queue.startCheck(me, jobId));
  assert.equal(started.outcome, 'ok');
  const id = String((started.review as Json).id);
  const saved = await w.asApi(() =>
    reviews.saveScores(me, id, weak, 'Needs work'),
  );
  assert.equal(saved.outcome, 'ok');
  const again = await w.asApi(() => reviews.saveScores(me, id, good, 'Fixed'));
  assert.equal(again.outcome, 'ok');
  const done = await w.asApi(() => reviews.finalize(me, id));
  assert.equal(done.outcome, 'ok');
  assert.ok(done.outcome === 'ok');
  assert.equal(done.review.total, 80);
  assert.equal(done.review.verdict, 'pass');
  const ledger = async () =>
    (
      await w.q(
        'select event_kind, source_id from public.xp_ledger where user_id = $1',
        [learner],
      )
    ).rows;
  assert.deepEqual(await ledger(), [
    { event_kind: 'assignment_pass', source_id: sub.key },
  ]);
  const twice = await w.asApi(() => reviews.finalize(me, id));
  assert.equal(twice.outcome, 'conflict');
  assert.deepEqual((await ledger()).length, 1, 'XP once');
  assert.deepEqual(
    (await w.audit(id)).map((r) => r[0]),
    ['created', 'claimed', 'scored', 'scored', 'finalized'],
  );
});

// --- AC11: review events in the audit feed --------------------------------------------

type FeedRow = {
  src: number;
  id: string | number;
  occurred_at: string | Date;
  action: string;
  actor_id: string | null;
  by_operator: boolean;
  target_user_id: string | null;
  role: string | null;
  content_version_id: string | null;
  reason: string | null;
  review_id: string | null;
};

test('AC11: audit_feed adds review.* events with review_id, keeps a null actor null, names no learner and pages without gaps', async () => {
  await fresh(async (f) => {
    const feed = async (
      actor: string,
      cursor: [string, number, string] | null,
      size: number,
    ) =>
      (
        await f.asApi(() =>
          f.q(`select * from admin_private.audit_feed($1, $2, $3, $4, $5)`, [
            actor,
            cursor?.[0] ?? null,
            cursor?.[1] ?? null,
            cursor?.[2] ?? null,
            size,
          ]),
        )
      ).rows as unknown as FeedRow[];
    const admin = await f.user();
    await f.q(
      `select admin_private.operator_set_role($1, 'admin', true, 'Initial admin')`,
      [admin],
    );
    const reviewerA = await f.reviewer();
    const reviewerB = await f.reviewer();
    const gone = await f.user();
    const learner = await f.user();
    const appellant = await f.user();
    const t = (seconds: number) => day(10, seconds);
    // Reviews written as the owner, so no automatic audit rows exist.
    const review = async (owner: string, extra = '') => {
      const sub = await f.submission(owner);
      return String(
        (
          await f.q(
            `insert into public.manual_reviews
             (user_id, submission_id, reason, due_at${extra ? ', state, scores, feedback, rubric_version_id' : ''})
             values ($1, $2, 'project_submission', now()${
               extra
                 ? `, 'audit', $3::jsonb, 'Secret review feedback',
                   (select id from public.review_rubric_versions where version = 1)`
                 : ''
             }) returning id`,
            extra ? [owner, sub.id, JSON.stringify(good)] : [owner, sub.id],
          )
        ).rows[0].id,
      );
    };
    const reviewed = await review(learner, 'scored');
    const appealed = await review(appellant);
    const reviewLog = async (
      id: string,
      action: string,
      actor: string | null,
      seconds: number,
    ) =>
      String(
        (
          await f.q(
            `insert into public.manual_review_audit (review_id, actor, action, from_state, to_state, at)
             values ($1, $2, $3, 'review_needed', 'audit', $4) returning id`,
            [id, actor, action, t(seconds)],
          )
        ).rows[0].id,
      );
    const adminLog = async (seconds: number) =>
      String(
        (
          await f.q(
            `insert into admin_private.audit_events
               (action, actor_id, operator_name, target_user_id, role, reason, occurred_at)
             values ('role.grant', $1, null, $2, 'moderator', 'Moderates reports', $3)
             returning id`,
            [admin, reviewerA, t(seconds)],
          )
        ).rows[0].id,
      );
    const reviewerLog = async (seconds: number) =>
      String(
        (
          await f.q(
            `insert into manual_review_private.reviewer_audit (action, operator_name, target_user_id, at)
             values ('grant', 'eslam_owner', $1, $2) returning id`,
            [reviewerB, t(seconds)],
          )
        ).rows[0].id,
      );
    const contentLog = async (seconds: number) =>
      String(
        (
          await f.q(
            `insert into content_admin.audit (action, operator_name, target_user_id, target_role, occurred_at)
             values ('grant', 'eslam_owner', $1, 'editor', $2) returning id`,
            [reviewerA, t(seconds)],
          )
        ).rows[0].id,
      );

    type Expected = Omit<FeedRow, 'occurred_at' | 'id'> & {
      id: string;
      at: string;
    };
    const expected: Expected[] = [];
    const none = {
      target_user_id: null,
      role: null,
      content_version_id: null,
      reason: null,
    };
    const fromReview = (
      id: string,
      action: string,
      actor: string | null,
      review: string,
      seconds: number,
    ) =>
      expected.push({
        src: 4,
        id,
        at: t(seconds),
        action: `review.${action}`,
        actor_id: actor,
        by_operator: false,
        ...none,
        review_id: review,
      });
    fromReview(
      await reviewLog(reviewed, 'created', null, 1),
      'created',
      null,
      reviewed,
      1,
    );
    // Four sources at one instant: 4, 3, 2, 1 (newest first).
    fromReview(
      await reviewLog(reviewed, 'claimed', reviewerA, 2),
      'claimed',
      reviewerA,
      reviewed,
      2,
    );
    expected.push({
      src: 3,
      id: await adminLog(2),
      at: t(2),
      action: 'role.grant',
      actor_id: admin,
      by_operator: false,
      target_user_id: reviewerA,
      role: 'moderator',
      content_version_id: null,
      reason: 'Moderates reports',
      review_id: null,
    });
    expected.push({
      src: 2,
      id: await contentLog(2),
      at: t(2),
      action: 'role.grant',
      actor_id: null,
      by_operator: true,
      target_user_id: reviewerA,
      role: 'editor',
      content_version_id: null,
      reason: null,
      review_id: null,
    });
    expected.push({
      src: 1,
      id: await reviewerLog(2),
      at: t(2),
      action: 'role.grant',
      actor_id: null,
      by_operator: true,
      target_user_id: reviewerB,
      role: 'reviewer',
      content_version_id: null,
      reason: null,
      review_id: null,
    });
    fromReview(
      await reviewLog(reviewed, 'scored', reviewerA, 3),
      'scored',
      reviewerA,
      reviewed,
      3,
    );
    // Same instant and source: seq (the written order) breaks the tie.
    fromReview(
      await reviewLog(reviewed, 'scored', reviewerA, 4),
      'scored',
      reviewerA,
      reviewed,
      4,
    );
    fromReview(
      await reviewLog(reviewed, 'finalized', reviewerA, 4),
      'finalized',
      reviewerA,
      reviewed,
      4,
    );
    // 0017 appeal_review writes appeal_opened and the appeal's created with
    // the learner as actor: the feed shows no actor for either, so no
    // learner id reaches admins.
    fromReview(
      await reviewLog(appealed, 'appeal_opened', appellant, 5),
      'appeal_opened',
      null,
      appealed,
      5,
    );
    fromReview(
      await reviewLog(appealed, 'created', appellant, 5),
      'created',
      null,
      appealed,
      5,
    );
    // Not a reviewer action: no actor, whoever wrote it.
    fromReview(
      await reviewLog(reviewed, 'created', reviewerB, 5),
      'created',
      null,
      reviewed,
      5,
    );
    // A reviewer action whose actor owns the review: no actor either.
    fromReview(
      await reviewLog(appealed, 'claimed', appellant, 5),
      'claimed',
      null,
      appealed,
      5,
    );
    fromReview(
      await reviewLog(appealed, 'appeal_assigned', reviewerB, 6),
      'appeal_assigned',
      reviewerB,
      appealed,
      6,
    );
    // An account deleted after acting: the actor becomes null and stays null.
    const goneId = await reviewLog(appealed, 'claimed', gone, 7);
    await f.q('delete from auth.users where id = $1', [gone]);
    fromReview(goneId, 'claimed', null, appealed, 7);

    const bySeqOf = bySeq((await f.q(feedSeqSql)).rows);
    expected.sort(
      (x, y) => time(y.at) - time(x.at) || y.src - x.src || bySeqOf(x, y),
    );
    const norm = (r: FeedRow) => ({
      src: Number(r.src),
      id: String(r.id),
      at: new Date(r.occurred_at).toISOString(),
      action: r.action,
      actor_id: r.actor_id,
      by_operator: r.by_operator,
      target_user_id: r.target_user_id,
      role: r.role,
      content_version_id: r.content_version_id,
      reason: r.reason,
      review_id: r.review_id,
    });
    // Set aside the events written by the fixtures themselves (the bootstrap
    // admin grant and the reviewer grants, all at "now").
    const all = (await feed(admin, null, 100)).map(norm);
    const fixed = all.filter((r) => r.at.startsWith('2026-01-10'));
    assert.deepEqual(fixed, expected);
    for (const size of [1, 2, 3, 5]) {
      const seen: ReturnType<typeof norm>[] = [];
      let cursor: [string, number, string] | null = null;
      for (let page = 0; page < 60; page++) {
        const rows: ReturnType<typeof norm>[] = (
          await feed(admin, cursor, size)
        ).map(norm);
        assert.ok(rows.length <= size);
        if (rows.length === 0) break;
        seen.push(...rows);
        const last = rows[rows.length - 1];
        cursor = [last.at, last.src, last.id];
      }
      assert.deepEqual(seen, all, `paging by ${size}`);
    }
    for (const r of all.filter((x) => x.src !== 4))
      assert.equal(r.review_id, null, `${r.src}-${r.id} review_id`);
    const text = JSON.stringify(all);
    for (const value of [
      learner,
      appellant,
      'Secret review feedback',
      'scores',
      'feedback',
      'verdict',
      'eslam_owner',
    ])
      assert.ok(!text.includes(value), `feed contains ${value}`);
  });
});

test('AC11: audit_feed is still admin_forbidden for reviewers and learners', async () => {
  for (const actor of [await w.reviewer(), await w.user()])
    await assert.rejects(
      w.asApi(() =>
        w.q(
          `select * from admin_private.audit_feed($1, null, null, null, 10)`,
          [actor],
        ),
      ),
      /admin_forbidden/,
    );
});

test('AC11: the admin store maps review events to review.* with reviewId and a none actor', async () => {
  await fresh(async (f) => {
    const create = (databasePackage as Record<string, unknown>)
      .createAdminRoleStore as (db: unknown) => {
      auditFeed(
        actor: string,
        cursor: string | null,
        size: number,
      ): Promise<{ events: Json[]; nextCursor: string | null }>;
    };
    const eventSchema = (shared as unknown as Record<string, unknown>)
      .auditEventSchema as { safeParse(v: unknown): { success: boolean } };
    const store = create(f.d.db);
    const admin = await f.user();
    await f.q(
      `select admin_private.operator_set_role($1, 'admin', true, 'Initial admin')`,
      [admin],
    );
    const me = await f.reviewer();
    const learner = await f.user();
    const sub = await f.submission(learner);
    const jobId = await f.job(learner, sub);
    const review = String((await f.start(me, jobId)).id);
    await f.score(me, review, good, 'Hidden feedback');
    await f.finalize(me, review);
    const events: Json[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 20; page++) {
      const result: { events: Json[]; nextCursor: string | null } =
        await f.asApi(() => store.auditFeed(admin, cursor, 2));
      events.push(...result.events);
      if (!result.nextCursor) break;
      cursor = result.nextCursor;
    }
    const reviewEvents = events.filter((e) =>
      String(e.action).startsWith('review.'),
    );
    assert.deepEqual(
      reviewEvents.map((e) => e.action),
      ['review.finalized', 'review.scored', 'review.claimed', 'review.created'],
    );
    for (const e of reviewEvents) {
      assert.match(
        String(e.id),
        /^4-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
      );
      assert.equal(e.reviewId, review);
      assert.equal(e.targetUserId, null);
      assert.equal(e.role, null);
      assert.equal(e.contentVersionId, null);
      assert.equal(e.reason, null);
    }
    assert.deepEqual(reviewEvents.at(-1)?.actor, { kind: 'none' });
    for (const e of reviewEvents.slice(0, -1))
      assert.deepEqual(e.actor, { kind: 'user', userId: me });
    for (const e of events.filter(
      (x) => !String(x.action).startsWith('review.'),
    ))
      assert.equal(e.reviewId, null);
    assert.ok(eventSchema && typeof eventSchema.safeParse === 'function');
    for (const e of events)
      assert.equal(eventSchema.safeParse(e).success, true, JSON.stringify(e));
    const text = JSON.stringify(events);
    for (const value of [learner, 'Hidden feedback', sub.githubUrl])
      assert.ok(!text.includes(value), `events contain ${value}`);
  });
});

// --- Store: packages/database/src/review-queue.ts -----------------------------------------

type Result = { outcome: string; review?: unknown };
type Store = {
  queue(actor: string): Promise<Result>;
  startCheck(actor: string, jobId: string): Promise<Result>;
  reviewerView(actor: string, reviewId: string): Promise<Result>;
};
function store(db: unknown = database.db): Store {
  const create = (databasePackage as Record<string, unknown>)
    .createReviewQueueStore as ((db: unknown) => Store) | undefined;
  assert.equal(typeof create, 'function', 'createReviewQueueStore exported');
  return create!(db);
}
const parses = (name: string, value: unknown) => {
  const schema = (shared as unknown as Record<string, unknown>)[name] as
    | { safeParse(v: unknown): { success: boolean; error?: unknown } }
    | undefined;
  assert.ok(schema && typeof schema.safeParse === 'function', `${name} schema`);
  const result = schema.safeParse(value);
  assert.equal(result.success, true, `${name}: ${JSON.stringify(value)}`);
};

test('store: queue, startCheck and reviewerView return shared-schema values', async () => {
  const s = store();
  const me = await w.reviewer();
  const learner = await w.user();
  const sub = await w.submission(learner);
  const jobId = await w.job(learner, sub, {
    criteria: [
      { id: 'has-h1', label: 'The page has one h1 heading', passed: false },
    ],
  });
  const listed = await w.asApi(() => s.queue(me));
  assert.equal(listed.outcome, 'ok');
  parses('gradingQueueResponseSchema', listed.review);
  assert.ok(
    (listed.review as Queue).checks.some((c) => c.jobId === jobId),
    'the stuck job is listed',
  );
  const started = await w.asApi(() => s.startCheck(me, jobId));
  assert.equal(started.outcome, 'ok');
  parses('manualReviewReviewerSchema', started.review);
  const row = started.review as Json;
  assert.equal(row.reviewerId, me);
  assert.equal(row.reason, 'check_failed');
  const work = await w.asApi(() => s.reviewerView(me, String(row.id)));
  assert.equal(work.outcome, 'ok');
  parses('reviewerWorkSchema', work.review);
  const value = work.review as {
    review: Json;
    assignment: Json;
    check: Json | null;
  };
  assert.equal(value.review.id, row.id);
  assert.equal(value.assignment.githubUrl, sub.githubUrl);
  assert.equal(
    value.assignment.submittedAt,
    new Date(value.assignment.submittedAt as string).toISOString(),
    'ISO time',
  );
  assert.equal(value.check?.attemptCount, 3);
  assert.ok(!JSON.stringify(work.review).includes(learner), 'no learner id');
});

test('store: failures map to forbidden, conflict, not_found and invalid without details', async () => {
  const s = store();
  const me = await w.reviewer();
  const other = await w.reviewer();
  const nobody = await w.user();
  const learner = await w.user();
  const sub = await w.submission(learner);
  const jobId = await w.job(learner, sub);
  const outcome = async (action: () => Promise<Result>) =>
    JSON.stringify(await w.asApi(action));
  assert.equal(await outcome(() => s.queue(nobody)), '{"outcome":"forbidden"}');
  assert.equal(
    await outcome(() => s.startCheck(nobody, jobId)),
    '{"outcome":"forbidden"}',
  );
  assert.equal(
    await outcome(() => s.startCheck(me, randomUUID())),
    '{"outcome":"not_found"}',
  );
  const started = await w.asApi(() => s.startCheck(me, jobId));
  assert.equal(started.outcome, 'ok');
  assert.equal(
    await outcome(() => s.startCheck(other, jobId)),
    '{"outcome":"conflict"}',
  );
  const id = String((started.review as Json).id);
  assert.equal(
    await outcome(() => s.reviewerView(other, id)),
    '{"outcome":"forbidden"}',
  );
  assert.equal(
    await outcome(() => s.reviewerView(me, randomUUID())),
    '{"outcome":"not_found"}',
  );
});

test('store: malformed ids are not_found without touching the database', async () => {
  const trap = new Proxy(
    {},
    {
      get() {
        throw new Error('the database was used');
      },
    },
  );
  const s = store(trap);
  const id = randomUUID();
  for (const [name, promise] of [
    ['queue', s.queue('not-a-uuid')],
    ['startCheck actor', s.startCheck('x', id)],
    ['startCheck job', s.startCheck(id, 'job-1')],
    ['reviewerView actor', s.reviewerView('', id)],
    ['reviewerView review', s.reviewerView(id, `${id}'; drop table x; --`)],
  ] as const)
    assert.deepEqual(await promise, { outcome: 'not_found' }, name);
});
