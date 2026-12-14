import { test } from 'node:test';
import assert from 'node:assert/strict';
import { etaLabel, nextUpOrder } from './habits-view.js';

// #82 AC16: dashboardBlocks() became nextUpOrder(); the B031 AC6 intent (a
// returning learner sees what they flagged for review first) is kept.
test('AC6 and #82 AC16: a returning learner sees review rows before the plan', () => {
  assert.deepEqual(nextUpOrder({ returning: true }), ['review', 'plan']);
});

test('#82 AC16: other learners see the plan first, and both sources always appear', () => {
  assert.deepEqual(nextUpOrder({ returning: false }), ['plan', 'review']);
  for (const returning of [true, false])
    assert.deepEqual([...nextUpOrder({ returning })].sort(), [
      'plan',
      'review',
    ]);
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
