import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  gradingQueueResponseSchema,
  manualReviewLearnerSchema,
  manualReviewReasonSchema,
  manualReviewReviewerSchema,
  queueReviewSchema,
  submissionResponseSchema,
} from './index.js';

// assignments-live (#41 part) AC7: manualReviewReasonSchema gains
// 'assignment_submission', the reason of the review every new submission
// opens (migration 0036_assignment_review). No other shared schema changes.
const reviewId = '6f1c2a4e-8b0d-4c3e-9a1f-2b3c4d5e6f70';
const userId = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const when = '2026-12-22T10:15:30.000Z';
const later = '2026-12-25T10:15:30.000Z';
const JS_01 = 'js.assignment-01';

test('AC7: manualReviewReasonSchema is exactly the three old reasons plus assignment_submission', () => {
  assert.deepEqual(manualReviewReasonSchema.options, [
    'project_submission',
    'check_failed',
    'appeal',
    'assignment_submission',
  ]);
  assert.equal(manualReviewReasonSchema.safeParse('assignment').success, false);
  assert.equal(manualReviewReasonSchema.safeParse('submission').success, false);
});

test('AC7: the learner, reviewer and queue schemas accept an assignment_submission review', () => {
  const learner = {
    id: reviewId,
    reason: 'assignment_submission',
    state: 'review_needed',
    dueAt: later,
    createdAt: when,
    originalReviewId: null,
  };
  assert.equal(manualReviewLearnerSchema.safeParse(learner).success, true);
  assert.equal(
    manualReviewReviewerSchema.safeParse({
      ...learner,
      reviewerId: userId,
      scores: null,
      feedback: null,
      total: null,
      verdict: null,
      finalizedAt: null,
    }).success,
    true,
  );
  const row = {
    id: reviewId,
    reason: 'assignment_submission',
    state: 'review_needed',
    dueAt: later,
    createdAt: when,
    claim: 'none',
    assignment: {
      key: 'html.assignment-05',
      titleAr: null,
      titleEn: 'Assignment 1',
    },
  };
  assert.equal(queueReviewSchema.safeParse(row).success, true);
  assert.equal(
    gradingQueueResponseSchema.safeParse({
      reviews: [row],
      reviewsMore: false,
      checks: [],
      checksMore: false,
    }).success,
    true,
  );
});

test('AC7: a submission stays submitted, github_url and unverified in the response schema', () => {
  const submission = {
    id: reviewId,
    assignmentKey: JS_01,
    status: 'submitted',
    evidenceSource: 'github_url',
    verificationStatus: 'unverified',
    githubUrl: 'https://github.com/owner/repo',
    submittedAt: when,
  };
  assert.equal(
    submissionResponseSchema.safeParse({ submission }).success,
    true,
  );
  for (const [field, value] of [
    ['verificationStatus', 'verified'],
    ['status', 'reviewed'],
  ])
    assert.equal(
      submissionResponseSchema.safeParse({
        submission: { ...submission, [field]: value },
      }).success,
      false,
      field,
    );
});
