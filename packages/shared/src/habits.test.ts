import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  habitsConfig,
  computeEta,
  isReturningLearner,
  weeklyWindow,
  reviewQueueResponseSchema,
  etaResponseSchema,
  weeklySummaryResponseSchema,
  planResponseSchema,
} from './index.js';

const day = 86_400_000;

test('AC7: habitsConfig is versioned with 4w pace, 2w ETA minimum, 3d return', () => {
  assert.equal(typeof habitsConfig.version, 'number');
  assert.equal(habitsConfig.paceWindowWeeks, 4);
  assert.equal(habitsConfig.etaMinWeeks, 2);
  assert.equal(habitsConfig.returnThresholdDays, 3);
});

test('AC2: ETA = remaining required / average completed per week over 4 weeks', () => {
  const eta = computeEta({
    remainingRequired: 32,
    completedPerWeek: [4, 4, 4, 4],
  });
  assert.equal(eta.status, 'ok');
  if (eta.status === 'ok') {
    assert.equal(eta.pacePerWeek, 4);
    assert.equal(eta.weeksRemaining, 8);
  }
});

test('AC3: fewer than 2 weeks of completions gives insufficient data', () => {
  assert.equal(
    computeEta({ remainingRequired: 10, completedPerWeek: [0, 0, 0, 5] })
      .status,
    'insufficient_data',
  );
});

test('AC3: pace 0 gives insufficient data with no date or weeks', () => {
  const eta = computeEta({
    remainingRequired: 10,
    completedPerWeek: [0, 0, 0, 0],
  });
  assert.equal(eta.status, 'insufficient_data');
  assert.equal('weeksRemaining' in eta, false);
});

test('AC2: ETA response schema rejects an ok state without pace', () => {
  assert.equal(etaResponseSchema.safeParse({ status: 'ok' }).success, false);
  assert.equal(
    etaResponseSchema.safeParse({ status: 'insufficient_data' }).success,
    true,
  );
});

test('AC6: returning after 3+ days (config value) is detected, 2 days is not', () => {
  const now = Date.UTC(2026, 10, 24, 12);
  assert.equal(
    isReturningLearner({ lastActiveAtMs: now - 3 * day, nowMs: now }),
    true,
  );
  assert.equal(
    isReturningLearner({ lastActiveAtMs: now - 2 * day, nowMs: now }),
    false,
  );
  assert.equal(isReturningLearner({ lastActiveAtMs: null, nowMs: now }), false);
});

test('AC4: weekly window is 7 days in the learner timezone, not server time', () => {
  // 2026-11-24 23:30 UTC is already 2026-11-25 in Africa/Cairo (UTC+2).
  const now = Date.UTC(2026, 10, 24, 23, 30);
  const cairo = weeklyWindow({ nowMs: now, timeZone: 'Africa/Cairo' });
  const utc = weeklyWindow({ nowMs: now, timeZone: 'UTC' });
  assert.equal(cairo.endMs - cairo.startMs, 7 * day);
  assert.equal(utc.endMs - utc.startMs, 7 * day);
  assert.notEqual(cairo.startMs, utc.startMs);
});

test('AC4: weekly summary accepts null streak (#30 absent) and separates evidence kinds', () => {
  const ok = weeklySummaryResponseSchema.safeParse({
    completedItems: 3,
    timerMinutes: 90,
    streak: null,
    evidence: { video: 2, quiz: 1, assignment: 0, external: 0 },
    from: '2026-11-18T00:00:00.000Z',
    to: '2026-11-25T00:00:00.000Z',
  });
  assert.equal(ok.success, true);
  const noStreak = weeklySummaryResponseSchema.safeParse({
    completedItems: 0,
    timerMinutes: 0,
    evidence: {},
    from: '2026-11-18T00:00:00.000Z',
    to: '2026-11-25T00:00:00.000Z',
  });
  assert.equal(noStreak.success, true);
});

test('AC1: review queue schema carries lesson link data and allows empty', () => {
  assert.equal(
    reviewQueueResponseSchema.safeParse({ items: [] }).success,
    true,
  );
  const parsed = reviewQueueResponseSchema.safeParse({
    items: [
      {
        lessonKey: 'css.lesson-01',
        title: 'Intro',
        updatedAt: '2026-11-20T10:00:00.000Z',
      },
    ],
  });
  assert.equal(parsed.success, true);
});

test('AC5: plan schema is a read-only list of next required items', () => {
  assert.equal(
    planResponseSchema.safeParse({
      items: [{ key: 'css.lesson-02', minutes: 20 }],
    }).success,
    true,
  );
});
