import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DAILY_MINUTES_GOAL_MAX,
  DAILY_MINUTES_GOAL_MIN,
  DAILY_TASKS_GOAL_MAX,
  DAILY_TASKS_GOAL_MIN,
  dailyMinutesGoalSchema,
  dailyTasksGoalSchema,
  localeSchema,
  preferencesPatchSchema,
  preferencesResponseSchema,
  themeSchema,
  timeZoneSchema,
} from './index.js';

function accepts(value: unknown) {
  return preferencesPatchSchema.safeParse(value).success;
}

test('goal bounds are the provisional 5–480 minutes and 1–20 tasks', () => {
  assert.deepEqual([DAILY_MINUTES_GOAL_MIN, DAILY_MINUTES_GOAL_MAX], [5, 480]);
  assert.deepEqual([DAILY_TASKS_GOAL_MIN, DAILY_TASKS_GOAL_MAX], [1, 20]);
});
test('goal edges are accepted', () => {
  for (const patch of [
    { dailyMinutesGoal: 5 },
    { dailyMinutesGoal: 480 },
    { dailyTasksGoal: 1 },
    { dailyTasksGoal: 20 },
  ]) {
    assert.equal(accepts(patch), true, JSON.stringify(patch));
  }
  assert.equal(dailyMinutesGoalSchema.safeParse(30).success, true);
  assert.equal(dailyTasksGoalSchema.safeParse(3).success, true);
});
test('goals outside the bounds or not whole numbers are rejected', () => {
  for (const patch of [
    { dailyMinutesGoal: 4 },
    { dailyMinutesGoal: 481 },
    { dailyMinutesGoal: 30.5 },
    { dailyMinutesGoal: '30' },
    { dailyMinutesGoal: null },
    { dailyTasksGoal: 0 },
    { dailyTasksGoal: 21 },
    { dailyTasksGoal: 2.5 },
    { dailyTasksGoal: -1 },
  ]) {
    assert.equal(accepts(patch), false, JSON.stringify(patch));
  }
});
test('time zones must be valid IANA names', () => {
  for (const zone of ['Africa/Cairo', 'UTC', 'Asia/Riyadh', 'Europe/London']) {
    assert.equal(timeZoneSchema.safeParse(zone).success, true, zone);
    assert.equal(accepts({ timeZone: zone }), true, zone);
  }
  for (const zone of [
    'Mars/Olympus',
    '+02:00',
    '-0500',
    '',
    'x'.repeat(65),
    42,
  ]) {
    assert.equal(timeZoneSchema.safeParse(zone).success, false, String(zone));
    assert.equal(accepts({ timeZone: zone }), false, String(zone));
  }
});
test('locale and theme accept only the fixed lists', () => {
  assert.equal(localeSchema.safeParse('ar').success, true);
  assert.equal(localeSchema.safeParse('en').success, true);
  assert.equal(themeSchema.safeParse('light').success, true);
  assert.equal(themeSchema.safeParse('dark').success, true);
  assert.equal(accepts({ locale: 'fr' }), false);
  assert.equal(accepts({ theme: 'blue' }), false);
});
test('patch is strict, non-empty and completes only with true', () => {
  assert.equal(accepts({}), false);
  assert.equal(
    accepts({ userId: '0f8fad5b-d9cb-469f-a165-70867728950e' }),
    false,
  );
  assert.equal(
    accepts({
      locale: 'en',
      userId: '0f8fad5b-d9cb-469f-a165-70867728950e',
    }),
    false,
  );
  assert.equal(accepts({ completeOnboarding: false }), false);
  assert.equal(accepts({ completeOnboarding: true }), true);
  assert.equal(accepts(null), false);
  assert.equal(accepts('locale=en'), false);
  assert.equal(
    accepts({
      locale: 'ar',
      theme: 'dark',
      timeZone: 'Africa/Cairo',
      dailyMinutesGoal: 30,
      dailyTasksGoal: 2,
      completeOnboarding: true,
    }),
    true,
  );
});
test('response has every field nullable and an ISO completion time', () => {
  const empty = {
    locale: null,
    theme: null,
    timeZone: null,
    dailyMinutesGoal: null,
    dailyTasksGoal: null,
    onboardingCompletedAt: null,
  };
  assert.equal(preferencesResponseSchema.safeParse(empty).success, true);
  const saved = {
    locale: 'ar',
    theme: 'dark',
    timeZone: 'Africa/Cairo',
    dailyMinutesGoal: 30,
    dailyTasksGoal: 2,
    onboardingCompletedAt: '2026-11-20T10:00:00.000Z',
  };
  assert.equal(preferencesResponseSchema.safeParse(saved).success, true);
  assert.equal(
    preferencesResponseSchema.safeParse({
      ...saved,
      onboardingCompletedAt: 'yesterday',
    }).success,
    false,
  );
  assert.equal(
    preferencesResponseSchema.safeParse({ ...saved, locale: undefined })
      .success,
    false,
  );
});
