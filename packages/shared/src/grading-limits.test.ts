import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gradingLimits, gradingReportSchema } from './index.js';

test('AC4: gradingLimits is one versioned config with the approved values', () => {
  assert.equal(typeof gradingLimits.version, 'number');
  assert.equal(gradingLimits.perLearnerPerHour, 10);
  assert.equal(gradingLimits.activePerLearnerAssignment, 1);
  assert.equal(gradingLimits.globalPerDay, 500);
  assert.equal(gradingLimits.maxSubmissionBytes, 1024 * 1024);
  assert.equal(gradingLimits.maxRetries, 2);
  assert.deepEqual(gradingLimits.job, {
    vCpu: 1,
    memoryMb: 512,
    wallSeconds: 30,
  });
});

test('AC7: report body accepts running/passed/failed/error with a short criteria list', () => {
  const criteria = [{ id: 'has-h1', label: 'Has an h1', passed: true }];
  for (const outcome of ['running', 'passed', 'failed', 'error']) {
    assert.ok(gradingReportSchema.safeParse({ outcome, criteria }).success);
  }
  assert.ok(gradingReportSchema.safeParse({ outcome: 'error' }).success);
});

test('AC7: report body rejects unknown outcomes, extra keys, long text and big lists', () => {
  const bad = (value: unknown) =>
    assert.equal(gradingReportSchema.safeParse(value).success, false);
  bad({ outcome: 'needs_review' });
  bad({ outcome: 'error_retryable' });
  bad({ outcome: 'passed', html: '<b>x</b>' });
  bad({
    outcome: 'passed',
    criteria: [{ id: 'a', label: 'x', passed: true, html: '<i>' }],
  });
  bad({
    outcome: 'passed',
    criteria: [{ id: 'a', label: 'x'.repeat(5000), passed: true }],
  });
  bad({
    outcome: 'passed',
    criteria: Array.from({ length: 200 }, (_, i) => ({
      id: `c${i}`,
      label: 'x',
      passed: true,
    })),
  });
});
