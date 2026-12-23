import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessonProgressPutSchema, lessonResponseSchema } from './index.js';

// #187 item 3 (job 187c, spec .abdy/jobs/81/spec-final.md L1): the lesson read
// carries an opaque `instance` of the published item, and the completion write
// may send it back. Both are optional, so either side can deploy first.

const instance = '0123456789abcdef0123456789abcdef';
const titles = { titleAr: null, titleEn: 'Intro' };
const body = (lessonExtra: object = {}) => ({
  lesson: {
    key: 'html.lesson-07',
    number: 7,
    ...titles,
    sourceUrl: 'https://elzero.org/html-7',
    completion: null,
    ...lessonExtra,
  },
  course: { key: 'html', titleAr: 'HTML', titleEn: 'HTML' },
  video: null,
  outline: [{ key: 'html.lesson-07', number: 7, ...titles, completed: false }],
  previousKey: null,
  nextKey: null,
});
const badInstances: unknown[] = [
  '0123456789ABCDEF0123456789ABCDEF',
  instance.slice(0, 31),
  `${instance}0`,
  '3f2b8c1e-5d4a-4b6f-9e7d-2a1c0b9e8f7d',
  `${instance.slice(0, 31)}g`,
  ` ${instance.slice(1)}`,
  '',
  null,
  42,
  [instance],
];

test('187c AC1: the lesson response keeps a 32-hex instance as sent', () => {
  const parsed = lessonResponseSchema.safeParse(body({ instance }));
  assert.equal(parsed.success, true);
  assert.equal(
    (parsed.data!.lesson as { instance?: unknown }).instance,
    instance,
  );
});

test('187c AC1: any other instance value fails the lesson response', () => {
  for (const value of badInstances)
    assert.equal(
      lessonResponseSchema.safeParse(body({ instance: value })).success,
      false,
      JSON.stringify(value),
    );
});

test('187c compatibility: a lesson body from an API without instance still parses, with no instance', () => {
  const parsed = lessonResponseSchema.safeParse(body());
  assert.equal(parsed.success, true);
  assert.equal(
    (parsed.data!.lesson as { instance?: unknown }).instance,
    undefined,
  );
  assert.equal('instance' in parsed.data!.lesson, false);
});

test('187c AC2/AC4: the progress body takes an optional instance, and stays strict', () => {
  for (const ok of [{ status: 'completed' }, { status: 'completed', instance }])
    assert.equal(
      lessonProgressPutSchema.safeParse(ok).success,
      true,
      JSON.stringify(ok),
    );
  const parsed = lessonProgressPutSchema.parse({
    status: 'completed',
    instance,
  });
  assert.deepEqual(parsed, { status: 'completed', instance });
  for (const value of badInstances)
    assert.equal(
      lessonProgressPutSchema.safeParse({
        status: 'completed',
        instance: value,
      }).success,
      false,
      JSON.stringify(value),
    );
  for (const extra of [
    { status: 'completed', instance, userId: 'x' },
    { status: 'completed', instance, lessonId: 'x' },
    { instance },
  ])
    assert.equal(
      lessonProgressPutSchema.safeParse(extra).success,
      false,
      JSON.stringify(extra),
    );
});
