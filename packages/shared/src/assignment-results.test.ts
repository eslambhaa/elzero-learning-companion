import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assignmentCheckCatalog,
  assignmentResponseSchema,
  assignmentResultsSchema,
  browserCheckOffered,
  reviewerWorkSchema,
} from './index.js';

// #41 part 41b (spec .abdy/jobs/41b/spec.md AC1-AC3): the learner's results
// on the assignment page, the reviewer's check data and the one rule that
// decides which assignments have a browser check.

const submissionId = '7b0c3f5e-3a52-4b8f-9c55-1f1d9a0c2e11';
const reviewId = '0f3d9c6e-8a1b-4c2d-9e7f-6a5b4c3d2e1f';

const base = {
  assignment: {
    key: 'css.assignment-01',
    titleAr: null,
    titleEn: 'Assignment 1',
    source: null,
  },
  course: { key: 'css', titleAr: null, titleEn: 'CSS' },
  group: null,
  latestSubmission: null,
};
const check = {
  status: 'failed',
  attemptCount: 1,
  resultSource: 'browser',
  verificationStatus: 'unverified',
  verified: false,
  criteria: [{ id: 'has-title', label: 'The page has a title', passed: false }],
  checkedAt: '2026-12-20T10:00:00.000Z',
};
// No ids: the submission id stays the answer's only one.
const waiting = {
  reason: 'assignment_submission',
  state: 'review_needed',
  dueAt: '2026-12-23T10:00:00.000Z',
  createdAt: '2026-12-20T10:00:00.000Z',
};
const finalized = {
  ...waiting,
  state: 'finalized',
  finalizedAt: '2026-12-21T10:00:00.000Z',
  total: 80,
  verdict: 'pass',
  scores: { correctness: 35 },
  feedback: 'Clear structure.',
};

test('AC2: results is optional, null or { check, review } with each part nullable', () => {
  assert.equal(assignmentResponseSchema.safeParse(base).success, true);
  for (const results of [
    null,
    { check: null, review: null },
    { check, review: null },
    { check: null, review: waiting },
    { check, review: finalized },
  ]) {
    const parsed = assignmentResponseSchema.safeParse({ ...base, results });
    assert.equal(parsed.success, true, JSON.stringify(results));
    assert.deepEqual(parsed.data?.results, results);
  }
});

test('AC2: results is strict and never carries a reviewer, a verified check or any id', () => {
  const bad = [
    { check: null },
    { review: null },
    { check: null, review: null, extra: 1 },
    { check: { ...check, verified: true }, review: null },
    { check: { ...check, verificationStatus: 'verified' }, review: null },
    { check: { ...check, resultSource: 'worker' }, review: null },
    { check: { ...check, id: submissionId }, review: null },
    { check: { ...check, userId: submissionId }, review: null },
    { check: { ...check, checkedAt: 'yesterday' }, review: null },
    { check: { ...check, status: 'error_retryable' }, review: null },
    { check: null, review: { ...waiting, reviewerId: submissionId } },
    { check: null, review: { ...finalized, reviewer_id: submissionId } },
    { check: null, review: { ...waiting, userId: submissionId } },
    { check: null, review: { ...waiting, id: reviewId } },
    { check: null, review: { ...waiting, originalReviewId: null } },
  ];
  for (const results of bad) {
    assert.equal(
      assignmentResultsSchema.safeParse(results).success,
      false,
      JSON.stringify(results),
    );
    assert.equal(
      assignmentResponseSchema.safeParse({ ...base, results }).success,
      false,
      JSON.stringify(results),
    );
  }
});

test('AC1: browserCheckOffered is true for html and css and for any key with a catalog definition', () => {
  assert.equal(browserCheckOffered('html', 'html.assignment-01'), true);
  assert.equal(browserCheckOffered('css', 'anything'), true);
  assert.equal(
    browserCheckOffered('javascript', 'javascript.assignment-050'),
    false,
  );
  assert.equal(browserCheckOffered('reactjs', 'reactjs.assignment-01'), false);
  assert.equal(browserCheckOffered('sass', 'sass.assignment-01'), false);
  assert.equal(
    browserCheckOffered('command-line', 'command-line.assignment-01'),
    false,
  );
  // Every catalog definition (html-css, js and, with 125b, react) is offered,
  // whatever course the caller names.
  assert.ok(assignmentCheckCatalog.definitions.length > 0);
  for (const definition of assignmentCheckCatalog.definitions)
    assert.equal(
      browserCheckOffered('javascript', definition.assignmentKey),
      true,
      definition.assignmentKey,
    );
});

const work = {
  review: {
    id: reviewId,
    reason: 'assignment_submission',
    state: 'review_needed',
    dueAt: '2026-12-23T10:00:00.000Z',
    createdAt: '2026-12-20T10:00:00.000Z',
    originalReviewId: null,
    reviewerId: submissionId,
    scores: null,
    feedback: null,
    total: null,
    verdict: null,
    finalizedAt: null,
  },
  assignment: {
    key: 'css.assignment-01',
    titleAr: null,
    titleEn: 'Assignment 1',
    githubUrl: 'https://github.com/owner/repo',
    submittedAt: '2026-12-20T10:00:00.000Z',
  },
  rubric: [{ key: 'correctness', maxPoints: 40, position: 1 }],
  passThreshold: 70,
  check: { attemptCount: 2, criteria: check.criteria },
};

test('AC3: the reviewer check takes an optional status; without it the body still parses', () => {
  assert.equal(reviewerWorkSchema.safeParse(work).success, true);
  assert.equal(
    reviewerWorkSchema.safeParse({ ...work, check: null }).success,
    true,
  );
  for (const status of ['passed', 'failed', 'needs_review'])
    assert.equal(
      reviewerWorkSchema.safeParse({
        ...work,
        check: { ...work.check, status },
      }).success,
      true,
      status,
    );
  for (const status of ['queued', 'running', 'pending', 'verified'])
    assert.equal(
      reviewerWorkSchema.safeParse({
        ...work,
        check: { ...work.check, status },
      }).success,
      false,
      status,
    );
});
