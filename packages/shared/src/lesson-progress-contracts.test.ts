import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as shared from './index.js';
import {
  idempotencyKeySchema,
  lessonProgressPutSchema,
  lessonProgressResponseSchema,
  lessonResponseSchema,
} from './index.js';

// #81b: the write takes the lesson key, so the response names the lesson by
// key, and the stage may be available or unknown (only locked is refused).
const lessonKey = 'html.lesson-07';
const uuid = '3f2b8c1e-5d4a-4b6f-9e7d-2a1c0b9e8f7d';
const progress = {
  status: 'completed',
  evidenceSource: 'self_report',
  verificationStatus: 'unverified',
  completedAt: '2026-11-22T10:00:00.000Z',
};
const response = {
  lessonKey,
  progress,
  stageAccess: { state: 'available' },
};
const accepts = (value: unknown) =>
  lessonProgressResponseSchema.safeParse(value).success;

test('#81b AC7: lessonIdSchema is removed with the UUID route', () => {
  assert.equal('lessonIdSchema' in shared, false);
});

test('idempotency keys are 8 to 128 URL-safe characters', () => {
  for (const key of ['abcdefgh', uuid, 'A_b-9'.repeat(25), 'x'.repeat(128)]) {
    assert.equal(idempotencyKeySchema.safeParse(key).success, true, key);
  }
  for (const key of [
    'abcdefg',
    'x'.repeat(129),
    'has space1',
    'slash/key1',
    'émoji-key',
    undefined,
    ['abcdefgh'],
  ]) {
    assert.equal(
      idempotencyKeySchema.safeParse(key).success,
      false,
      String(key),
    );
  }
});

test('the request body is exactly a completed status', () => {
  assert.equal(
    lessonProgressPutSchema.safeParse({ status: 'completed' }).success,
    true,
  );
  for (const body of [
    undefined,
    null,
    {},
    'completed',
    { status: 'incomplete' },
    { status: 'completed', userId: uuid },
    { status: 'completed', lessonKey },
    { status: 'completed', verificationStatus: 'verified' },
    { status: 'completed', evidenceSource: 'github_url' },
  ]) {
    assert.equal(
      lessonProgressPutSchema.safeParse(body).success,
      false,
      JSON.stringify(body),
    );
  }
});

test('#81b AC7: a response names the lesson by key, never by id', () => {
  assert.equal(accepts(response), true);
  for (const key of ['', 'Not A Key', '../x', 'a'.repeat(101), 7, null]) {
    assert.equal(
      accepts({ ...response, lessonKey: key }),
      false,
      JSON.stringify(key),
    );
  }
  const withoutKey = { progress, stageAccess: response.stageAccess };
  assert.equal(accepts(withoutKey), false, 'lessonKey is required');
  assert.equal(accepts({ ...withoutKey, lessonId: uuid }), false, 'lessonId');
  assert.equal(accepts({ ...response, lessonId: uuid }), false, 'both');
});

test('#81b AC7: the stage access is available or unknown, never locked', () => {
  for (const state of ['available', 'unknown']) {
    assert.equal(accepts({ ...response, stageAccess: { state } }), true, state);
  }
  for (const stageAccess of [
    { state: 'locked' },
    { state: 'completed' },
    { state: 'available', reason: 'x' },
    {},
    null,
    'available',
  ]) {
    assert.equal(
      accepts({ ...response, stageAccess }),
      false,
      JSON.stringify(stageAccess),
    );
  }
});

test('a response must be a self-reported, unverified completion', () => {
  assert.equal(accepts(response), true, 'baseline');
  for (const change of [
    { verificationStatus: 'verified' },
    { evidenceSource: 'server' },
    { evidenceSource: 'github_url' },
    { status: 'mastered' },
    { completedAt: 'yesterday' },
    { xp: 10 },
  ]) {
    assert.equal(
      accepts({ ...response, progress: { ...progress, ...change } }),
      false,
      JSON.stringify(change),
    );
  }
  for (const extra of [{ userId: uuid }, { xp: 0 }, { id: uuid }]) {
    assert.equal(
      accepts({ ...response, ...extra }),
      false,
      JSON.stringify(extra),
    );
  }
});

// --- #81b AC7: completion in the lesson read -----------------------------------

const titles = { titleAr: null, titleEn: 'Intro' };
const lesson = {
  lesson: {
    key: lessonKey,
    number: 7,
    ...titles,
    sourceUrl: 'https://elzero.org/html-7',
    completion: progress,
  },
  course: { key: 'html', titleAr: 'HTML', titleEn: 'HTML' },
  video: { playlistId: 'PLDoPjvoNmBAw_t_XWUFbBX-c9MafPk9ji', index: 7 },
  outline: [
    { key: 'html.lesson-06', number: 6, ...titles, completed: false },
    { key: lessonKey, number: 7, ...titles, completed: true },
  ],
  previousKey: 'html.lesson-06',
  nextKey: null,
};
const reads = (value: unknown) => lessonResponseSchema.safeParse(value).success;
const withLesson = (change: Record<string, unknown>) => ({
  ...lesson,
  lesson: { ...lesson.lesson, ...change },
});
const withItem = (change: Record<string, unknown>, index = 0) => ({
  ...lesson,
  outline: lesson.outline.map((item, at) =>
    at === index ? { ...item, ...change } : item,
  ),
});

test('#81b AC7: a lesson read carries a self-reported completion or null', () => {
  assert.equal(reads(lesson), true);
  assert.equal(reads(withLesson({ completion: null })), true);
  const noCompletion = Object.fromEntries(
    Object.entries(lesson.lesson).filter(([name]) => name !== 'completion'),
  );
  assert.equal(
    lessonResponseSchema.parse({ ...lesson, lesson: noCompletion }).lesson
      .completion,
    null,
    'a missing completion reads as not done',
  );
  for (const change of [
    { verificationStatus: 'verified' },
    { evidenceSource: 'github_url' },
    { evidenceSource: 'server' },
    { status: 'mastered' },
    { completedAt: 'yesterday' },
    { completedAt: null },
    { xp: 0 },
    { userId: uuid },
    { id: uuid },
  ]) {
    assert.equal(
      reads(withLesson({ completion: { ...progress, ...change } })),
      false,
      JSON.stringify(change),
    );
  }
  for (const completion of [true, 'completed', {}, { completedAt: 'x' }])
    assert.equal(
      reads(withLesson({ completion })),
      false,
      JSON.stringify(completion),
    );
});

test('#81b AC7: every outline item carries a boolean completed', () => {
  assert.equal(reads(withItem({ completed: true })), true);
  for (const completed of [null, 'true', 1, 0])
    assert.equal(
      reads(withItem({ completed })),
      false,
      `completed ${JSON.stringify(completed)}`,
    );
  const outline = lesson.outline.map(({ key, number, titleAr, titleEn }) => ({
    key,
    number,
    titleAr,
    titleEn,
  }));
  assert.deepEqual(
    lessonResponseSchema
      .parse({ ...lesson, outline })
      .outline.map((item) => item.completed),
    [false, false],
    'a missing completed reads as not done',
  );
});

test('#81b: a lesson body from an API before #81b parses with not-done defaults', () => {
  const without = (value: object, name: string) =>
    Object.fromEntries(Object.entries(value).filter(([key]) => key !== name));
  const oldLesson = without(lesson.lesson, 'completion');
  const old = {
    ...lesson,
    lesson: oldLesson,
    outline: lesson.outline.map((item) => without(item, 'completed')),
  };
  const body = lessonResponseSchema.parse(old);
  assert.equal(body.lesson.completion, null);
  assert.deepEqual(
    body.outline.map((item) => item.completed),
    [false, false],
  );
  assert.equal(body.lesson.key, lessonKey);
  // Tolerating the absence loosens nothing else: an unknown key still fails.
  assert.equal(reads({ ...old, lesson: { ...oldLesson, xp: 0 } }), false);
});

test('#81b AC7: an id, versionId or stageId anywhere in a lesson read fails to parse', () => {
  assert.equal(reads(lesson), true, 'baseline');
  const at: [string, (name: string) => unknown][] = [
    ['top level', (name) => ({ ...lesson, [name]: uuid })],
    ['lesson', (name) => withLesson({ [name]: uuid })],
    [
      'course',
      (name) => ({ ...lesson, course: { ...lesson.course, [name]: uuid } }),
    ],
    ['outline item', (name) => withItem({ [name]: uuid }, 1)],
    [
      'completion',
      (name) => withLesson({ completion: { ...progress, [name]: uuid } }),
    ],
    [
      'video',
      (name) => ({ ...lesson, video: { ...lesson.video, [name]: uuid } }),
    ],
  ];
  for (const name of ['id', 'versionId', 'stageId', 'lessonId', 'itemId'])
    for (const [where, build] of at)
      assert.equal(reads(build(name)), false, `${name} in ${where}`);
});
