import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan, habitsConfig, planResponseSchema } from './index.js';

const course = (key: string, remaining: number) => ({
  key,
  remaining,
  titleAr: null,
  titleEn: key,
});

test('AC5: plan spreads the tasks goal over courses in Roadmap order', () => {
  const items = buildPlan({
    courses: [course('html', 2), course('css', 10), course('js', 5)],
    tasksGoal: 4,
    minutesGoal: 60,
  });
  assert.deepEqual(
    items.map(({ key, tasks, minutes }) => [key, tasks, minutes]),
    [
      ['html', 2, 30],
      ['css', 2, 30],
    ],
  );
  assert.equal(planResponseSchema.safeParse({ items }).success, true);
});

test('AC5: without goals the plan uses the versioned defaults', () => {
  const items = buildPlan({
    courses: [course('html', 10)],
    tasksGoal: null,
    minutesGoal: null,
  });
  assert.equal(items[0]?.tasks, habitsConfig.planDefaultItems);
  assert.equal(
    items[0]?.minutes,
    habitsConfig.planDefaultItems * habitsConfig.planDefaultItemMinutes,
  );
});

test('AC5: completing items changes the suggestion; no open course gives an empty plan', () => {
  const before = buildPlan({
    courses: [course('html', 1), course('css', 3)],
    tasksGoal: 2,
    minutesGoal: null,
  });
  const after = buildPlan({
    courses: [course('css', 3)],
    tasksGoal: 2,
    minutesGoal: null,
  });
  assert.deepEqual(
    before.map((item) => item.key),
    ['html', 'css'],
  );
  assert.deepEqual(
    after.map((item) => item.key),
    ['css'],
  );
  assert.deepEqual(
    buildPlan({ courses: [], tasksGoal: 2, minutesGoal: 30 }),
    [],
  );
});
