import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  attributeActivity,
  computeStreak,
  resolveTimeZone,
  streakConfig,
  streakResponseSchema,
} from './index.js';

// Contract: attributeActivity({ occurredAt, timeZone, previousDayHasActivity })
// -> { attributedDate 'YYYY-MM-DD', grace, eventTimeZone }. Pure, no clock.
const at = (iso: string, tz: string, previousDayHasActivity = false) =>
  attributeActivity({
    occurredAt: new Date(iso),
    timeZone: tz,
    previousDayHasActivity,
  });
const day = (iso: string, tz: string, prev = false) =>
  at(iso, tz, prev).attributedDate;

test('AC8: streakConfig holds versioned values', () => {
  assert.equal(streakConfig.graceHours, 12);
  assert.ok(Number.isInteger(streakConfig.ruleVersion));
  assert.ok(streakConfig.ruleVersion > 0);
  assert.deepEqual([...streakConfig.eligibleKinds].sort(), [
    'assessment',
    'lesson',
    'task',
  ]);
});

test('AC3: before 12:00 local with empty previous day goes to previous day (grace)', () => {
  const r = at('2026-06-10T08:00:00Z', 'UTC');
  assert.deepEqual(r, {
    attributedDate: '2026-06-09',
    grace: true,
    eventTimeZone: 'UTC',
  });
});

test('AC3: before 12:00 with previous day active counts for its own day', () => {
  const r = at('2026-06-10T08:00:00Z', 'UTC', true);
  assert.equal(r.attributedDate, '2026-06-10');
  assert.equal(r.grace, false);
});

test('AC3/AC7: 23:59:59 / 00:00:00 / 11:59:59 / 12:00:00 local (UTC)', () => {
  assert.equal(day('2026-06-10T23:59:59Z', 'UTC'), '2026-06-10');
  assert.equal(day('2026-06-10T00:00:00Z', 'UTC'), '2026-06-09');
  assert.equal(day('2026-06-10T11:59:59Z', 'UTC'), '2026-06-09');
  assert.equal(day('2026-06-10T12:00:00Z', 'UTC'), '2026-06-10');
  assert.equal(at('2026-06-10T12:00:00Z', 'UTC').grace, false);
});

test('AC7: New York spring-forward 2026-03-08 (23h day)', () => {
  const tz = 'America/New_York';
  assert.equal(day('2026-03-08T04:59:59Z', tz), '2026-03-07'); // 03-07 23:59:59 EST
  assert.equal(day('2026-03-08T05:00:00Z', tz), '2026-03-07'); // 03-08 00:00 EST, grace
  assert.equal(day('2026-03-08T15:59:59Z', tz), '2026-03-07'); // 11:59:59 EDT
  assert.equal(day('2026-03-08T16:00:00Z', tz), '2026-03-08'); // 12:00 EDT
});

test('AC7: New York fall-back 2026-11-01 (25h day)', () => {
  const tz = 'America/New_York';
  assert.equal(day('2026-11-01T03:59:59Z', tz), '2026-10-31'); // 10-31 23:59:59 EDT
  assert.equal(day('2026-11-01T04:00:00Z', tz), '2026-10-31'); // 11-01 00:00 EDT, grace
  assert.equal(day('2026-11-01T16:59:59Z', tz), '2026-10-31'); // 11:59:59 EST
  assert.equal(day('2026-11-01T17:00:00Z', tz), '2026-11-01'); // 12:00 EST
  assert.equal(day('2026-11-02T05:00:00Z', tz), '2026-11-01'); // 11-02 00:00 EST, grace
});

test('AC7: Europe/London BST start and end', () => {
  const tz = 'Europe/London';
  assert.equal(day('2026-03-29T10:59:59Z', tz), '2026-03-28'); // 11:59:59 BST
  assert.equal(day('2026-03-29T11:00:00Z', tz), '2026-03-29'); // 12:00 BST
  assert.equal(day('2026-10-24T23:00:00Z', tz), '2026-10-24'); // 10-25 00:00 BST, grace
  assert.equal(day('2026-10-25T11:59:59Z', tz), '2026-10-24'); // 11:59:59 GMT
  assert.equal(day('2026-10-25T12:00:00Z', tz), '2026-10-25');
});

test('AC7: Africa/Cairo DST start (Apr 24) and end (Oct 29)', () => {
  const tz = 'Africa/Cairo';
  assert.equal(day('2026-04-23T21:59:59Z', tz), '2026-04-23'); // 23:59:59 EET
  assert.equal(day('2026-04-24T08:59:59Z', tz), '2026-04-23'); // 11:59:59 EEST
  assert.equal(day('2026-04-24T09:00:00Z', tz), '2026-04-24'); // 12:00 EEST
  assert.equal(day('2026-10-30T09:59:59Z', tz), '2026-10-29'); // 11:59:59 EET
  assert.equal(day('2026-10-30T10:00:00Z', tz), '2026-10-30'); // 12:00 EET
});

test('AC7: UTC+14 and UTC-12 extremes', () => {
  assert.equal(day('2026-06-15T09:59:59Z', 'Pacific/Kiritimati'), '2026-06-15');
  assert.equal(day('2026-06-15T10:00:00Z', 'Pacific/Kiritimati'), '2026-06-15'); // 06-16 00:00, grace
  assert.equal(day('2026-06-15T21:59:59Z', 'Pacific/Kiritimati'), '2026-06-15'); // 11:59:59
  assert.equal(day('2026-06-15T22:00:00Z', 'Pacific/Kiritimati'), '2026-06-16'); // 12:00
  assert.equal(day('2026-06-15T11:59:59Z', 'Etc/GMT+12'), '2026-06-14'); // 06-14 23:59:59
  assert.equal(day('2026-06-15T12:00:00Z', 'Etc/GMT+12'), '2026-06-14'); // 06-15 00:00, grace
  assert.equal(day('2026-06-15T23:59:59Z', 'Etc/GMT+12'), '2026-06-14'); // 11:59:59
  assert.equal(day('2026-06-16T00:00:00Z', 'Etc/GMT+12'), '2026-06-15'); // 12:00
});

test('AC7: stored event timezone is the one passed, a later change does not re-attribute', () => {
  const first = at('2026-06-10T08:00:00Z', 'Africa/Cairo', true);
  assert.equal(first.eventTimeZone, 'Africa/Cairo');
  const again = at('2026-06-10T08:00:00Z', 'Africa/Cairo', true);
  assert.deepEqual(first, again);
  assert.equal(
    at('2026-06-10T08:00:00Z', 'Pacific/Auckland', true).eventTimeZone,
    'Pacific/Auckland',
  );
});

test('AC7: invalid or missing timezone falls back to UTC', () => {
  for (const tz of ['Mars/Base', '', 'UTC+3', null, undefined]) {
    assert.equal(resolveTimeZone(tz as string | null | undefined), 'UTC');
  }
  assert.equal(resolveTimeZone('Africa/Cairo'), 'Africa/Cairo');
  assert.equal(resolveTimeZone('africa/cairo'), 'Africa/Cairo'); // Postgres needs exact case
  const r = at('2026-06-10T12:00:00Z', 'Mars/Base');
  assert.equal(r.eventTimeZone, 'UTC');
  assert.equal(r.attributedDate, '2026-06-10');
});

test('AC5: current counts a run ending today or yesterday; longest is history', () => {
  const dates = [
    '2026-06-01',
    '2026-06-02',
    '2026-06-03',
    '2026-06-08',
    '2026-06-09',
  ];
  assert.deepEqual(computeStreak(dates, '2026-06-09'), {
    current: 2,
    longest: 3,
    lastAttributedDate: '2026-06-09',
  });
  assert.equal(computeStreak(dates, '2026-06-10').current, 2); // yesterday, today still open
});

test('AC5: an uncovered missed day resets current to 0, longest stays', () => {
  const r = computeStreak(
    ['2026-06-01', '2026-06-02', '2026-06-03'],
    '2026-06-05',
  );
  assert.deepEqual(r, {
    current: 0,
    longest: 3,
    lastAttributedDate: '2026-06-03',
  });
});

test('AC5: no days gives zeros and null last date; duplicates and order are tolerated', () => {
  assert.deepEqual(computeStreak([], '2026-06-05'), {
    current: 0,
    longest: 0,
    lastAttributedDate: null,
  });
  assert.equal(
    computeStreak(['2026-06-05', '2026-06-04', '2026-06-04'], '2026-06-05')
      .current,
    2,
  );
});

test('AC9: response schema allows null current and rejects extras shape errors', () => {
  const ok = {
    current: null,
    longest: 0,
    lastAttributedDate: null,
    ruleVersion: 1,
  };
  assert.deepEqual(streakResponseSchema.parse(ok), ok);
  assert.equal(
    streakResponseSchema.safeParse({ ...ok, current: 'x' }).success,
    false,
  );
});
