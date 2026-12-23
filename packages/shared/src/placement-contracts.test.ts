import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  placementAttemptResponseSchema,
  placementSubmitSchema,
} from './index.js';

test('placement submit accepts unique theory keys and rejects duplicates and extras', () => {
  const answer = { questionKey: 'seed-library-heading', answer: 'h2' };
  assert.ok(placementSubmitSchema.safeParse({ answers: [answer] }).success);
  assert.ok(placementSubmitSchema.safeParse({ answers: [] }).success);
  for (const body of [
    { answers: [answer, { ...answer, answer: 'h3' }] },
    { answers: [{ ...answer, questionKey: 'Bad Key' }] },
    { answers: [{ ...answer, answer: 'x'.repeat(2001) }] },
    { answers: [{ ...answer, expectedAnswer: 'h2' }] },
    { answers: [answer], score: 100 },
  ])
    assert.equal(placementSubmitSchema.safeParse(body).success, false);
});

test('placement submit refuses NUL and unpaired surrogates in a theory answer', () => {
  const answer = (text: string) => ({
    answers: [{ questionKey: 'seed-library-heading', answer: text }],
  });
  assert.ok(placementSubmitSchema.safeParse(answer('h2 \u{1F600}')).success);
  for (const text of ['h\u00002', 'h2\uD800', '\uDC00h2', '\uDC00\uD800'])
    assert.equal(
      placementSubmitSchema.safeParse(answer(text)).success,
      false,
      JSON.stringify(text),
    );
});

test('placement attempt response carries the server verdict and no extra keys', () => {
  const attempt = {
    id: '00000000-0000-4000-8000-000000000000',
    stageKey: 'html',
    assessmentRevision: 1,
    configVersion: 1,
    theoryScore: 100,
    practicalScore: null,
    overallScore: null,
    verdict: null,
    thresholds: { overall: 80, theory: 60, practical: 70 },
    retryEligibleAt: null,
    startedAt: new Date().toISOString(),
    submittedAt: new Date().toISOString(),
  };
  assert.ok(placementAttemptResponseSchema.safeParse(attempt).success);
  assert.ok(
    placementAttemptResponseSchema.safeParse({
      ...attempt,
      practicalScore: 10,
      overallScore: 46,
      verdict: 'fail',
      retryEligibleAt: new Date().toISOString(),
    }).success,
  );
  for (const extra of [
    { passed: true },
    { verdict: 'passed' },
    { overallScore: 101 },
    { expectedAnswer: 'h1' },
  ])
    assert.equal(
      placementAttemptResponseSchema.safeParse({ ...attempt, ...extra })
        .success,
      false,
    );
});
