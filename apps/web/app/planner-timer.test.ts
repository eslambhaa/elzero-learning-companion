import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plannerStatus, shouldAutoPause } from './planner-timer.js';

const base = {
  paused: false,
  minutes: 0,
  minutesGoal: 60,
  tasks: 0,
  tasksGoal: 2,
  dayFraction: 0.5,
};

test('AC7: Goal met only when both targets are reached', () => {
  assert.equal(plannerStatus({ ...base, minutes: 60, tasks: 2 }), 'goal_met');
  assert.notEqual(
    plannerStatus({ ...base, minutes: 60, tasks: 1 }),
    'goal_met',
  );
  assert.notEqual(
    plannerStatus({ ...base, minutes: 59, tasks: 2 }),
    'goal_met',
  );
});

test('AC7: Behind when below the pro-rata share of the day', () => {
  assert.equal(plannerStatus({ ...base, minutes: 10, tasks: 0 }), 'behind');
  assert.notEqual(plannerStatus({ ...base, minutes: 30, tasks: 1 }), 'behind');
});

test('AC5/AC7: a paused timer shows Paused', () => {
  assert.equal(plannerStatus({ ...base, paused: true }), 'paused');
});

test('AC5: auto-pause only after hidden longer than 60s', () => {
  assert.equal(shouldAutoPause(59_000), false);
  assert.equal(shouldAutoPause(60_001), true);
});
