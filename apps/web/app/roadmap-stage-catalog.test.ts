import { test } from 'node:test';
import assert from 'node:assert/strict';
import inventory from '../../../content/front-end-development.inventory.json';
import {
  hasPlacementTest,
  lessonGroup,
  stageDetail,
  stageSummaries,
  stageSummary,
} from './roadmap/stage-catalog';

// #80 Data section and AC 2, 5, 18, 20: the server-only stage catalog built
// from the committed inventory.

const lessonsOf = (courseKey: string) =>
  inventory.courses
    .find((course) => course.courseKey === courseKey)!
    .items.filter((item) => item.kind === 'lesson')
    .sort((a, b) => a.position - b.position);

test('stageSummary takes classification and stated counts from the inventory', () => {
  assert.deepEqual(stageSummary('html'), {
    classification: 'main',
    lessonCount: 37,
    assignmentCount: 47,
  });
  assert.deepEqual(stageSummary('command-line'), {
    classification: 'extra',
    lessonCount: 27,
    assignmentCount: 40,
  });
  for (const course of inventory.courses) {
    const summary = stageSummary(course.courseKey);
    assert.equal(summary.classification, course.sourceLabel, course.courseKey);
    assert.equal(summary.lessonCount, course.lessonCount);
    assert.equal(summary.assignmentCount, course.assignmentCount);
  }
});

test('a stage key missing from the inventory is unknown, with no counts', () => {
  assert.deepEqual(stageSummary('mystery'), {
    classification: 'unknown',
    lessonCount: null,
    assignmentCount: null,
  });
  assert.equal(stageDetail('mystery'), null);
  assert.equal(stageDetail(''), null);
  assert.equal(stageDetail('constructor'), null);
  assert.equal(stageSummary('__proto__').classification, 'unknown');
});

test('stageSummaries returns one entry per requested key, unknown ones included', () => {
  const all = stageSummaries(['html', 'jest', 'mystery']);
  assert.deepEqual(Object.keys(all).sort(), ['html', 'jest', 'mystery']);
  assert.equal(all.html!.classification, 'main');
  assert.equal(all.jest!.classification, 'extra');
  assert.equal(all.mystery!.classification, 'unknown');
});

test('stageDetail lists the HTML groups with looked-up lesson keys and Elzero pages', () => {
  const detail = stageDetail('html');
  assert.ok(detail);
  assert.equal(detail.classification, 'main');
  assert.equal(detail.lessonCount, 37);
  assert.equal(detail.assignmentCount, 47);
  assert.equal(detail.sourceUrl, 'https://elzero.org/courses/html');
  assert.equal(detail.retrievedOn, '2026-11-21');
  assert.equal(detail.groups.length, 7);
  assert.deepEqual(detail.groups[0], {
    key: 'html.assignments-01-05',
    firstLesson: 1,
    lastLesson: 5,
    titleEn: 'Elements And Comments',
    titleAr: null,
    lessonCount: 5,
    assignmentCount: 4,
    lessonKey: 'html.lesson-01',
    assignmentsUrl:
      'https://elzero.org/courses/html/assignments/elements-and-comments',
    assignments: [1, 2, 3, 4].map((n) => ({
      key: `html.assignment-0${n}`,
      titleEn: `Assignment ${n}`,
      titleAr: null,
    })),
  });
  assert.equal(detail.groups[1]!.lessonKey, 'html.lesson-06');
  assert.equal(detail.groups[6]!.lastLesson, 37);
});

test('JavaScript group lesson keys keep the 3-digit format', () => {
  const detail = stageDetail('javascript');
  assert.ok(detail);
  assert.equal(detail.groups[1]!.lessonKey, 'javascript.lesson-010');
  assert.equal(
    detail.sourceUrl,
    'https://elzero.org/courses/javascript-bootcamp',
  );
});

test('every group row has a range, counts and a real lesson key of rank firstLesson', () => {
  for (const course of inventory.courses) {
    const detail = stageDetail(course.courseKey);
    assert.ok(detail, course.courseKey);
    const lessons = lessonsOf(course.courseKey);
    let previous = 0;
    for (const group of detail.groups) {
      assert.ok(group.firstLesson > previous, `${group.key} out of order`);
      assert.ok(group.lastLesson >= group.firstLesson, group.key);
      previous = group.lastLesson;
      assert.equal(
        group.lessonCount,
        group.lastLesson - group.firstLesson + 1,
        group.key,
      );
      assert.equal(
        group.lessonKey,
        lessons[group.firstLesson - 1]!.itemKey,
        group.key,
      );
      const source = course.assignmentGroups.find(
        (entry) => entry.groupKey === group.key,
      );
      if (source) {
        assert.equal(
          group.assignmentCount,
          course.items.filter(
            (item) =>
              'assignmentGroupKey' in item &&
              item.assignmentGroupKey === group.key,
          ).length,
          group.key,
        );
        assert.equal(group.assignmentsUrl, source.sources[0]!.url);
        assert.equal(group.titleEn, source.titleEn);
      } else {
        assert.equal(group.assignmentsUrl, null, group.key);
        assert.equal(group.assignmentCount, 0, group.key);
      }
    }
    // Every lesson of the course sits in exactly one row.
    assert.equal(previous, lessons.length, course.courseKey);
    assert.equal(
      detail.groups.reduce((sum, group) => sum + group.lessonCount, 0),
      lessons.length,
      course.courseKey,
    );
    // The source is always the course page on elzero.org.
    assert.match(detail.sourceUrl ?? '', /^https:\/\/elzero\.org\/courses\//);
  }
});

test('React lessons 11-84 that no group covers get one trailing row with only lessons', () => {
  const detail = stageDetail('reactjs');
  assert.ok(detail);
  assert.deepEqual(
    detail.groups.map((group) => [
      group.key,
      group.firstLesson,
      group.lastLesson,
    ]),
    [
      ['reactjs.assignments-01-06', 1, 6],
      ['reactjs.assignments-07-10', 7, 10],
      ['reactjs.lessons-11-84', 11, 84],
    ],
  );
  // The key is looked up by rank: reactjs.lesson-07 sits at position 11.
  assert.equal(detail.groups[1]!.lessonKey, 'reactjs.lesson-07');
  assert.deepEqual(detail.groups[2], {
    key: 'reactjs.lessons-11-84',
    firstLesson: 11,
    lastLesson: 84,
    titleEn: null,
    titleAr: null,
    lessonCount: 74,
    assignmentCount: 0,
    lessonKey: 'reactjs.lesson-11',
    assignmentsUrl: null,
    assignments: [],
  });
});

test('Jest source is the Elzero course page, not its playlist', () => {
  assert.equal(
    stageDetail('jest')?.sourceUrl,
    'https://elzero.org/courses/jest',
  );
});

// #81a AC 23-24: lessonGroup(stageKey, number) finds the StageGroup whose
// range holds the lesson's 1-based rank in its course.

test('#81 lessonGroup finds the HTML group at both ends of its range', () => {
  const groups = stageDetail('html')!.groups;
  for (const n of [1, 3, 5])
    assert.deepEqual(lessonGroup('html', n), groups[0]);
  assert.deepEqual(lessonGroup('html', 6), groups[1]);
  assert.deepEqual(lessonGroup('html', 37), groups[6]);
  assert.equal(lessonGroup('html', 1)!.key, 'html.assignments-01-05');
});

test('#81 lessonGroup handles 3-digit JavaScript lessons', () => {
  const group = lessonGroup('javascript', 88);
  assert.ok(group);
  assert.equal(group.key, 'javascript.assignments-086-101');
  assert.equal(group.firstLesson, 86);
  assert.equal(group.lastLesson, 101);
  assert.equal(group.titleEn, 'Document Object Model');
  assert.equal(group.lessonKey, 'javascript.lesson-086');
  assert.equal(group.assignmentCount, 11);
  assert.match(group.assignmentsUrl ?? '', /^https:\/\/elzero\.org\/courses\//);
  assert.equal(
    lessonGroup('javascript', 188)!.key,
    'javascript.assignments-179-188',
  );
  assert.equal(
    lessonGroup('javascript', 100)!.key,
    'javascript.assignments-086-101',
  );
});

test('#81 lessonGroup returns the uncovered React row with no assignments', () => {
  for (const n of [11, 15, 20, 21, 84])
    assert.deepEqual(lessonGroup('reactjs', n), {
      key: 'reactjs.lessons-11-84',
      firstLesson: 11,
      lastLesson: 84,
      titleEn: null,
      titleAr: null,
      lessonCount: 74,
      assignmentCount: 0,
      lessonKey: 'reactjs.lesson-11',
      assignmentsUrl: null,
      assignments: [],
    });
  assert.equal(lessonGroup('reactjs', 10)!.key, 'reactjs.assignments-07-10');
});

test('#81 lessonGroup is null out of range and for unknown courses', () => {
  for (const n of [0, -1, 38, 1000, 1.5, Number.NaN, Infinity])
    assert.equal(lessonGroup('html', n), null, `html ${n}`);
  for (const key of ['mystery', '', '__proto__', 'constructor', 'toString'])
    assert.equal(lessonGroup(key, 1), null, key);
});

test('#81 lessonGroup returns a copy each time', () => {
  const first = lessonGroup('html', 1)!;
  first.titleEn = 'changed';
  first.lastLesson = 99;
  assert.equal(lessonGroup('html', 1)!.titleEn, 'Elements And Comments');
  assert.equal(lessonGroup('html', 1)!.lastLesson, 5);
  assert.equal(
    stageDetail('html')!.groups[0]!.titleEn,
    'Elements And Comments',
  );
});

test('#81 every lesson of every course falls in exactly the group stageDetail lists for it', () => {
  for (const course of inventory.courses) {
    const groups = stageDetail(course.courseKey)!.groups;
    const total = lessonsOf(course.courseKey).length;
    for (let n = 1; n <= total; n += 1) {
      const expected = groups.find(
        (group) => group.firstLesson <= n && n <= group.lastLesson,
      );
      assert.deepEqual(
        lessonGroup(course.courseKey, n),
        expected,
        `${course.courseKey} ${n}`,
      );
    }
    assert.equal(lessonGroup(course.courseKey, total + 1), null);
  }
});

test('#41: only HTML, CSS, JavaScript and React have a placement test, and every listed stage is a real course', () => {
  assert.deepEqual(
    inventory.courses
      .map((course) => course.courseKey)
      .filter((key) => hasPlacementTest(key)),
    ['html', 'css', 'javascript', 'reactjs'],
  );
  assert.equal(hasPlacementTest('constructor'), false);
});
