import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filterSearch, searchItems } from './shell-search.ts';

test('quick search lists Main courses before Extra courses', () => {
  const courses = searchItems('en')
    .filter((item) => item.group === 'courses')
    .map((item) => item.label);
  assert.deepEqual(courses, [
    'HTML',
    'CSS',
    'JavaScript',
    'Reactjs',
    'Command Line',
    'Jest',
    'TypeScript',
    'SASS',
  ]);
});

test('quick search filters case-insensitively in both languages', () => {
  assert.deepEqual(
    filterSearch(searchItems('en'), '  react ').map((item) => item.id),
    ['course-Reactjs'],
  );
  assert.deepEqual(
    filterSearch(searchItems('ar'), 'خارطة').map((item) => item.id),
    ['page-roadmap'],
  );
  assert.equal(filterSearch(searchItems('en'), '').length, 13);
  assert.equal(filterSearch(searchItems('en'), 'zzz').length, 0);
});

test('quick search only links to routes that exist', () => {
  const routes = new Set(searchItems('en').map((item) => item.href));
  assert.deepEqual([...routes].sort(), [
    '/community',
    '/dashboard',
    '/onboarding',
    '/planner',
    '/roadmap',
  ]);
});
