import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessonResponseSchema } from './index.js';

const titles = { titleAr: null, titleEn: 'Intro' };
const valid = {
  lesson: {
    key: 'html.lesson-07',
    number: 7,
    ...titles,
    sourceUrl: 'https://elzero.org/html-7',
    completion: null,
  },
  course: { key: 'html', titleAr: 'HTML', titleEn: 'HTML' },
  video: { playlistId: 'PLDoPjvoNmBAw_t_XWUFbBX-c9MafPk9ji', index: 7 },
  outline: [
    { key: 'html.lesson-06', number: 6, ...titles, completed: false },
    { key: 'html.lesson-07', number: 7, ...titles, completed: false },
  ],
  previousKey: 'html.lesson-06',
  nextKey: null,
};
const parse = (value: unknown) => lessonResponseSchema.safeParse(value).success;

test('accepts a valid lesson body, with or without a video', () => {
  assert.equal(parse(valid), true);
  assert.equal(parse({ ...valid, video: null }), true);
});

test('rejects extra keys at every level', () => {
  assert.equal(parse({ ...valid, id: 'x' }), false);
  assert.equal(
    parse({ ...valid, lesson: { ...valid.lesson, id: 'x' } }),
    false,
  );
  assert.equal(
    parse({ ...valid, course: { ...valid.course, id: 'x' } }),
    false,
  );
  assert.equal(parse({ ...valid, video: { ...valid.video!, x: 1 } }), false);
  assert.equal(
    parse({ ...valid, outline: [{ ...valid.outline[0], id: 'x' }] }),
    false,
  );
});

test('rejects a non-https source URL', () => {
  for (const sourceUrl of ['http://elzero.org/x', 'javascript:alert(1)', 'x']) {
    assert.equal(
      parse({ ...valid, lesson: { ...valid.lesson, sourceUrl } }),
      false,
    );
  }
  assert.equal(
    parse({ ...valid, lesson: { ...valid.lesson, sourceUrl: null } }),
    true,
  );
});

test('requires at least one lesson title', () => {
  assert.equal(
    parse({
      ...valid,
      lesson: { ...valid.lesson, titleAr: null, titleEn: null },
    }),
    false,
  );
});

test('rejects a bad playlist id or index', () => {
  for (const playlistId of ['short', 'PL bad id with spaces', 'a'.repeat(65)]) {
    assert.equal(parse({ ...valid, video: { playlistId, index: 7 } }), false);
  }
  assert.equal(
    parse({ ...valid, video: { ...valid.video!, index: 0 } }),
    false,
  );
});

test('rejects an empty outline', () => {
  assert.equal(parse({ ...valid, outline: [] }), false);
});
