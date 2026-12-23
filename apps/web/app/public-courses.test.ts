import assert from 'node:assert/strict';
import { test } from 'node:test';
import inventory from '../../../content/front-end-development.inventory.json';
import {
  extraCourseNames,
  mainCourseNames,
  orderedCourses,
} from './public-courses';

test('public preview follows the approved grouping and includes the full inventory', () => {
  const main = orderedCourses(inventory.courses, mainCourseNames);
  const extra = orderedCourses(inventory.courses, extraCourseNames);
  assert.deepEqual(
    main.map((course) => course.sourceLabel),
    ['main', 'main', 'main', 'main'],
  );
  assert.deepEqual(
    extra.map((course) => course.sourceLabel),
    ['extra', 'extra', 'extra', 'extra'],
  );
  assert.equal(
    new Set([...main, ...extra].map((course) => course.courseKey)).size,
    inventory.courses.length,
  );
  assert.equal(main[3].lessonCount, 84);
});
