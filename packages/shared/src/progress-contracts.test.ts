import { test } from 'node:test';
import assert from 'node:assert/strict';
import { progressResponseSchema } from './index.js';

const count = (completed: number, required: number) => ({
  completed,
  required,
});
const breakdown = {
  completed: 3,
  required: 6,
  percent: 50,
  lessons: count(2, 3),
  assignments: count(1, 2),
  quizzes: count(0, 1),
};
const ratio = { completedWeight: 3, requiredWeight: 6, percent: 50 };
const response = {
  version: { label: 'v1' },
  completion: { core: breakdown, full: breakdown },
  weighted: { weightSource: 'default', core: ratio, full: ratio },
  stageUnlock: {
    total: 4,
    unlocked: 1,
    percent: 25,
    states: { completed: 1, available: 0, locked: 1, unknown: 2 },
  },
  evidence: {
    bySource: { selfReport: 2, githubUrl: 1 },
    byVerification: { unverified: 3, verified: 0 },
  },
  unclassifiedStageCount: 0,
};
const parse = (value: unknown) => progressResponseSchema.safeParse(value);
const withFull = (full: object) => ({
  ...response,
  completion: { core: null, full },
});

test('a valid body is accepted, including an unavailable Core and no version', () => {
  assert.equal(parse(response).success, true);
  assert.equal(parse(withFull(breakdown)).success, true);
  const empty = {
    ...breakdown,
    completed: 0,
    required: 0,
    percent: null,
    lessons: count(0, 0),
    assignments: count(0, 0),
    quizzes: count(0, 0),
  };
  assert.equal(
    parse({
      ...response,
      version: null,
      completion: { core: null, full: empty },
      weighted: {
        weightSource: 'default',
        core: null,
        full: { completedWeight: 0, requiredWeight: 0, percent: null },
      },
      stageUnlock: {
        total: 0,
        unlocked: 0,
        percent: null,
        states: { completed: 0, available: 0, locked: 0, unknown: 0 },
      },
    }).success,
    true,
  );
});

test('completed above required is rejected', () => {
  assert.equal(
    parse(withFull({ ...breakdown, completed: 7, percent: 100 })).success,
    false,
  );
  assert.equal(
    parse(withFull({ ...breakdown, lessons: count(4, 3) })).success,
    false,
  );
  assert.equal(
    parse({
      ...response,
      stageUnlock: { ...response.stageUnlock, unlocked: 5 },
    }).success,
    false,
  );
});

test('percent is null exactly when the denominator is 0', () => {
  const zero = { ...breakdown, completed: 0, required: 0 };
  assert.equal(parse(withFull({ ...zero, percent: 0 })).success, false);
  assert.equal(
    parse({
      ...response,
      weighted: {
        weightSource: 'default',
        core: null,
        full: { completedWeight: 0, requiredWeight: 0, percent: 0 },
      },
    }).success,
    false,
  );
  assert.equal(parse(withFull({ ...breakdown, percent: null })).success, false);
});

test('unknown keys and negative counts are rejected', () => {
  assert.equal(parse({ ...response, userId: 'x' }).success, false);
  assert.equal(parse(withFull({ ...breakdown, extra: true })).success, false);
  assert.equal(
    parse(withFull({ ...breakdown, lessons: count(-1, 3) })).success,
    false,
  );
  assert.equal(
    parse({ ...response, unclassifiedStageCount: -1 }).success,
    false,
  );
  assert.equal(
    parse({
      ...response,
      weighted: { ...response.weighted, weightSource: 'published' },
    }).success,
    false,
  );
});
