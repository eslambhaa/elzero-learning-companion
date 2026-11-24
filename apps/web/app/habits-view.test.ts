import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dashboardBlocks, etaLabel } from './habits-view.js';

test('AC6: returning learner sees continue target, review items, weekly card in order', () => {
  assert.deepEqual(dashboardBlocks({ returning: true }), [
    'continue',
    'review',
    'weekly',
  ]);
});

test('AC4: weekly card is on Dashboard for non-returning learners too', () => {
  assert.ok(dashboardBlocks({ returning: false }).includes('weekly'));
});

test('AC2: ETA label says estimate and shows the pace used', () => {
  const l = etaLabel({ status: 'ok', pacePerWeek: 4, weeksRemaining: 8 }, 'en');
  assert.match(l, /estimate/i);
  assert.match(l, /4/);
});

test('AC3: insufficient data gives neutral text with no date or number of weeks', () => {
  const l = etaLabel({ status: 'insufficient_data' }, 'en');
  assert.ok(l.length > 0);
  assert.doesNotMatch(l, /\d/);
});

test('AC8: ETA label has Arabic copy', () => {
  assert.match(etaLabel({ status: 'insufficient_data' }, 'ar'), /[؀-ۿ]/);
});
