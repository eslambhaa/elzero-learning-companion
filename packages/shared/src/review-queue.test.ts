import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as shared from './index.js';

// #37 (37b) spec section 5: the grading queue contracts in
// packages/shared/src/review-queue.ts and the review events added to the
// admin audit contracts in packages/shared/src/admin-roles.ts, all exported
// from the package index. Read through the namespace so a missing export
// fails each test on its own.
// Name (beyond the spec): the queue response schema is
// gradingQueueResponseSchema, because habits.ts already exports a
// reviewQueueResponseSchema (the spaced-repetition review queue).
type Schema = {
  safeParse(value: unknown): { success: boolean; data?: unknown };
};
const api = shared as unknown as Record<string, unknown>;
const schema = (name: string) => {
  const value = api[name] as Schema | undefined;
  assert.ok(value && typeof value.safeParse === 'function', `${name} schema`);
  return value;
};
const ok = (name: string, value: unknown) => {
  const result = schema(name).safeParse(value);
  assert.equal(
    result.success,
    true,
    `${name} accepts ${JSON.stringify(value)}`,
  );
  return result.data;
};
const bad = (name: string, value: unknown, why = JSON.stringify(value)) =>
  assert.equal(schema(name).safeParse(value).success, false, `${name}: ${why}`);

const reviewId = '6f1c2a4e-8b0d-4c3e-9a1f-2b3c4d5e6f70';
const jobId = '0b1c2d3e-4f50-4617-8899-aabbccddeeff';
const userId = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const when = '2026-12-12T10:15:30.000Z';
const later = '2026-12-15T10:15:30.000Z';

const assignment = {
  key: 'html.task-1',
  titleAr: null,
  titleEn: 'Landing page',
};
const queueReview = {
  id: reviewId,
  reason: 'check_failed',
  state: 'review_needed',
  dueAt: later,
  createdAt: when,
  claim: 'none',
  assignment,
};
const queueCheck = {
  jobId,
  waitingSince: when,
  attemptCount: 3,
  assignment,
};
const reviewerRow = {
  id: reviewId,
  reason: 'check_failed',
  state: 'review_needed',
  dueAt: later,
  createdAt: when,
  originalReviewId: null,
  reviewerId: userId,
  scores: null,
  feedback: null,
  total: null,
  verdict: null,
  finalizedAt: null,
};
const rubric = [
  { key: 'correctness', maxPoints: 40, position: 1 },
  { key: 'structure_semantics', maxPoints: 25, position: 2 },
  { key: 'styling_responsive', maxPoints: 20, position: 3 },
  { key: 'code_quality', maxPoints: 15, position: 4 },
];
const work = {
  review: reviewerRow,
  assignment: {
    ...assignment,
    githubUrl: 'https://github.com/owner/repo',
    submittedAt: when,
  },
  rubric,
  passThreshold: 70,
  check: {
    attemptCount: 3,
    criteria: [
      { id: 'has-title', label: 'The page has a title', passed: false },
    ],
  },
};

// --- Queue --------------------------------------------------------------------------

test('queueAssignmentSchema has a key and nullable titles', () => {
  ok('queueAssignmentSchema', assignment);
  ok('queueAssignmentSchema', { key: 'k', titleAr: 'صفحة', titleEn: null });
  bad('queueAssignmentSchema', { titleAr: null, titleEn: null }, 'no key');
  bad('queueAssignmentSchema', { key: 'k', titleAr: null }, 'missing titleEn');
});

test('queueReviewSchema accepts waiting and in-progress reviews with each claim state', () => {
  for (const reason of ['project_submission', 'check_failed', 'appeal'])
    ok('queueReviewSchema', { ...queueReview, reason });
  for (const state of ['review_needed', 'audit'])
    for (const claim of ['none', 'self', 'other'])
      ok('queueReviewSchema', { ...queueReview, state, claim });
});

test('queueReviewSchema is strict: no finalized state, learner, reviewer, scores, feedback or URL', () => {
  bad('queueReviewSchema', { ...queueReview, state: 'finalized' }, 'finalized');
  bad('queueReviewSchema', { ...queueReview, claim: 'mine' }, 'claim');
  bad('queueReviewSchema', { ...queueReview, id: 'x' }, 'id uuid');
  bad('queueReviewSchema', { ...queueReview, dueAt: 'soon' }, 'dueAt');
  for (const [key, value] of Object.entries({
    userId,
    user_id: userId,
    reviewerId: userId,
    submissionId: jobId,
    scores: { correctness: 1 },
    feedback: 'x',
    githubUrl: 'https://github.com/owner/repo',
    learner: 'alias',
  }))
    bad('queueReviewSchema', { ...queueReview, [key]: value }, key);
});

test('queueCheckSchema has the job, waiting time, attempts and assignment only', () => {
  ok('queueCheckSchema', queueCheck);
  bad('queueCheckSchema', { ...queueCheck, jobId: 'job-1' }, 'jobId uuid');
  bad('queueCheckSchema', { ...queueCheck, attemptCount: 1.5 }, 'attempts');
  bad('queueCheckSchema', { ...queueCheck, waitingSince: 'now' }, 'time');
  for (const key of ['userId', 'submissionId', 'user_id', 'submission_id'])
    bad('queueCheckSchema', { ...queueCheck, [key]: userId }, key);
});

test('gradingQueueResponseSchema has both lists and both "more" flags', () => {
  ok('gradingQueueResponseSchema', {
    reviews: [queueReview],
    reviewsMore: false,
    checks: [queueCheck],
    checksMore: true,
  });
  ok('gradingQueueResponseSchema', {
    reviews: [],
    reviewsMore: false,
    checks: [],
    checksMore: false,
  });
  bad(
    'gradingQueueResponseSchema',
    { reviews: [], checks: [], checksMore: false },
    'missing reviewsMore',
  );
  bad(
    'gradingQueueResponseSchema',
    { reviews: [], reviewsMore: false, checks: [], checksMore: false, x: 1 },
    'extra key',
  );
  bad(
    'gradingQueueResponseSchema',
    {
      reviews: [{ ...queueReview, userId }],
      reviewsMore: false,
      checks: [],
      checksMore: false,
    },
    'a row with a learner id',
  );
});

// --- Reviewer work view -------------------------------------------------------------

test('reviewerWorkSchema accepts the working view with and without check data', () => {
  ok('reviewerWorkSchema', work);
  ok('reviewerWorkSchema', { ...work, check: null });
  ok('reviewerWorkSchema', {
    ...work,
    review: {
      ...reviewerRow,
      state: 'finalized',
      scores: {
        correctness: 35,
        structure_semantics: 20,
        styling_responsive: 15,
        code_quality: 10,
      },
      feedback: 'Good structure.',
      total: 80,
      verdict: 'pass',
      finalizedAt: later,
    },
  });
  ok('reviewerWorkSchema', {
    ...work,
    review: { ...reviewerRow, reason: 'appeal', originalReviewId: jobId },
    check: null,
  });
  // #109 r2: a stored criterion id that left the catalog still reads.
  ok('reviewerWorkSchema', {
    ...work,
    check: {
      attemptCount: 3,
      criteria: [
        { id: 'retired-criterion', label: 'An old label', passed: true },
      ],
    },
  });
  bad(
    'reviewerWorkSchema',
    {
      ...work,
      check: {
        attemptCount: 3,
        criteria: [{ id: 'Not An Id', label: 'x', passed: true }],
      },
    },
    'stored id format',
  );
});

test('reviewerWorkSchema is strict and never carries a learner id', () => {
  bad('reviewerWorkSchema', { ...work, userId }, 'top-level userId');
  bad(
    'reviewerWorkSchema',
    { ...work, review: { ...reviewerRow, userId } },
    'review.userId',
  );
  bad(
    'reviewerWorkSchema',
    { ...work, assignment: { ...work.assignment, userId } },
    'assignment.userId',
  );
  bad(
    'reviewerWorkSchema',
    { ...work, assignment: { ...work.assignment, githubUrl: undefined } },
    'githubUrl required',
  );
  bad(
    'reviewerWorkSchema',
    { ...work, rubric: [{ key: 'correctness', maxPoints: 40 }] },
    'rubric position',
  );
  bad('reviewerWorkSchema', { ...work, passThreshold: 70.5 }, 'threshold');
  bad(
    'reviewerWorkSchema',
    { ...work, check: { attemptCount: 3 } },
    'check without criteria',
  );
  bad(
    'reviewerWorkSchema',
    {
      ...work,
      check: {
        attemptCount: 3,
        criteria: [{ id: 'has-title', label: 'x', passed: 'yes' }],
      },
    },
    'criteria follow storedCheckCriterionSchema',
  );
  bad(
    'reviewerWorkSchema',
    { ...work, original: { scores: {}, feedback: 'x' } },
    'nothing of the original review',
  );
});

// --- Audit events -------------------------------------------------------------------

const reviewActions = [
  'review.created',
  'review.claimed',
  'review.scored',
  'review.finalized',
  'review.appeal_opened',
  'review.appeal_assigned',
];
const reviewEvent = {
  // #115: event ids are `${src}-${uuid}`.
  id: '4-5c1e9b62-3f0a-4d8e-9b71-0a6f2c4d8e13',
  occurredAt: when,
  action: 'review.claimed',
  actor: { kind: 'user', userId },
  targetUserId: null,
  role: null,
  contentVersionId: null,
  reason: null,
  reviewId,
  // 37c fields, null outside xp.reverse and rubric.approve.
  xpLedgerId: null,
  xpDelta: null,
  rubricVersion: null,
};

test('adminAuditActions has the five role and content actions and the six review actions', () => {
  const actions = api.adminAuditActions as readonly string[] | undefined;
  assert.ok(Array.isArray(actions), 'adminAuditActions');
  for (const action of reviewActions)
    assert.ok(actions.includes(action), action);
  // 37c adds xp.reverse, certificate.revoke and rubric.approve;
  // admin-unpublish adds content.withdraw and content.discard.
  assert.equal(actions.length, 16);
});

test('auditEventSchema accepts review events with a user or no recorded actor', () => {
  for (const action of reviewActions)
    ok('auditEventSchema', { ...reviewEvent, action });
  ok('auditEventSchema', {
    ...reviewEvent,
    action: 'review.created',
    actor: { kind: 'none' },
  });
  ok('auditEventSchema', {
    ...reviewEvent,
    id: '3-a7d04e85-12bc-4f39-8e60-b3c9d5f1a2e7',
    action: 'role.grant',
    actor: { kind: 'operator' },
    targetUserId: userId,
    role: 'reviewer',
    reviewId: null,
  });
});

test('auditEventSchema: reviewId is required, a uuid or null; ids run from source 1 to 4', () => {
  ok('auditEventSchema', reviewEvent);
  const { reviewId: _omit, ...withoutReview } = reviewEvent;
  void _omit;
  bad('auditEventSchema', withoutReview, 'missing reviewId');
  bad('auditEventSchema', { ...reviewEvent, reviewId: 'r-1' }, 'reviewId uuid');
  bad(
    'auditEventSchema',
    { ...reviewEvent, id: '5-5c1e9b62-3f0a-4d8e-9b71-0a6f2c4d8e13' },
    'source 5',
  );
  bad(
    'auditEventSchema',
    { ...reviewEvent, id: '0-5c1e9b62-3f0a-4d8e-9b71-0a6f2c4d8e13' },
    'source 0',
  );
  bad(
    'auditEventSchema',
    { ...reviewEvent, action: 'review.deleted' },
    'unknown review action',
  );
  bad(
    'auditEventSchema',
    { ...reviewEvent, actor: { kind: 'none', userId } },
    'none with an id',
  );
  bad(
    'auditEventSchema',
    { ...reviewEvent, scores: { correctness: 1 } },
    'scores',
  );
  bad('auditEventSchema', { ...reviewEvent, feedback: 'x' }, 'feedback');
  bad('auditEventSchema', { ...reviewEvent, total: 80 }, 'total');
  bad('auditEventSchema', { ...reviewEvent, verdict: 'pass' }, 'verdict');
});

test('adminAuditCursorSchema accepts source 4 and nothing above', () => {
  // #115: the cursor id is a lowercase uuid.
  const id = '5c1e9b62-3f0a-4d8e-9b71-0a6f2c4d8e13';
  ok('adminAuditCursorSchema', { at: when, src: 4, id });
  bad('adminAuditCursorSchema', { at: when, src: 5, id }, 'src 5');
  bad('adminAuditCursorSchema', { at: when, src: 0, id }, 'src 0');
});
