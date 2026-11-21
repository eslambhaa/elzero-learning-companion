import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  errorKindForStatus,
  goalBounds,
  isSavedPreferences,
} from './api-preferences.ts';

const saved = {
  locale: 'ar',
  theme: 'dark',
  timeZone: 'Africa/Cairo',
  dailyMinutesGoal: 30,
  dailyTasksGoal: 2,
  onboardingCompletedAt: '2026-11-20T10:00:00.000Z',
};
const empty = {
  locale: null,
  theme: null,
  timeZone: null,
  dailyMinutesGoal: null,
  dailyTasksGoal: null,
  onboardingCompletedAt: null,
};

test('the guard accepts saved and empty preferences', () => {
  assert.equal(isSavedPreferences(saved), true);
  assert.equal(isSavedPreferences(empty), true);
});
test('the guard rejects anything else', () => {
  for (const value of [
    null,
    undefined,
    'preferences',
    [],
    {},
    { code: 'internal_error', message: 'Something went wrong.' },
    { ...saved, locale: 'fr' },
    { ...saved, theme: 'blue' },
    { ...saved, timeZone: 3 },
    { ...saved, dailyMinutesGoal: '30' },
    { ...saved, dailyMinutesGoal: 30.5 },
    { ...saved, dailyTasksGoal: 0 },
    { ...saved, onboardingCompletedAt: 'yesterday' },
    { ...saved, extra: true },
    { ...saved, locale: undefined },
  ]) {
    assert.equal(isSavedPreferences(value), false, JSON.stringify(value));
  }
});
test('status codes map to fixed error kinds', () => {
  assert.equal(errorKindForStatus(400), 'invalid');
  assert.equal(errorKindForStatus(401), 'unauthenticated');
  assert.equal(errorKindForStatus(503), 'unavailable');
  for (const status of [403, 404, 415, 429, 500, 502]) {
    assert.equal(errorKindForStatus(status), 'failed', String(status));
  }
});
test('goal bounds mirror the provisional API contract', () => {
  assert.deepEqual(goalBounds, {
    dailyMinutesGoal: { min: 5, max: 480 },
    dailyTasksGoal: { min: 1, max: 20 },
  });
});
