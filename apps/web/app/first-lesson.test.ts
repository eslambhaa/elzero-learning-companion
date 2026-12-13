import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import inventory from '../../../content/front-end-development.inventory.json';
import { firstLessonKey, firstLessonKeys } from './roadmap/first-lesson';

test('first lesson keeps each stage key format (2-digit and 3-digit)', () => {
  assert.equal(firstLessonKey('css'), 'css.lesson-01');
  assert.equal(firstLessonKey('javascript'), 'javascript.lesson-001');
});

test('an unknown stage has no first lesson', () => {
  assert.equal(firstLessonKey('unknown'), null);
  assert.equal(firstLessonKey(''), null);
});

test('every inventory course resolves to a lesson that exists in the inventory', () => {
  for (const course of inventory.courses) {
    const key = firstLessonKey(course.courseKey);
    assert.ok(key, `no first lesson for ${course.courseKey}`);
    const item = course.items.find((entry) => entry.itemKey === key);
    assert.equal(item?.kind, 'lesson', `${key} is not a lesson`);
    const lowest = Math.min(
      ...course.items
        .filter((entry) => entry.kind === 'lesson')
        .map((entry) => entry.position),
    );
    assert.equal(item?.position, lowest, `${key} is not the first lesson`);
  }
});

test('firstLessonKeys leaves out stages without a lesson', () => {
  assert.deepEqual(firstLessonKeys(['css', 'javascript', 'unknown']), {
    css: 'css.lesson-01',
    javascript: 'javascript.lesson-001',
  });
});

test('roadmap view no longer builds a guessed lesson key', () => {
  const read = (path: string) =>
    readFileSync(new URL(path, import.meta.url), 'utf8');
  const view = read('./roadmap/roadmap-view.tsx');
  assert.doesNotMatch(view, /\.lesson-01/);
  // The client view gets the keys from the server page, not the inventory.
  assert.doesNotMatch(view, /inventory|first-lesson/);
  // #80 Q3: cards no longer link a first lesson; the page passes the
  // inventory summaries from the server instead.
  assert.match(read('./roadmap/page.tsx'), /stageSummaries\(/);
});
