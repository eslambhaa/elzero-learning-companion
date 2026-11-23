import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  lessonNoteConflictDetailsSchema,
  lessonNotePutSchema,
  lessonNoteResponseSchema,
  lessonNoteTextSchema,
} from './index.js';

const body = { text: 'A note', reviewLater: false, baseVersion: 0 };
const note = {
  text: 'A note',
  version: 3,
  reviewLater: true,
  updatedAt: '2026-11-23T10:00:00.000Z',
};
const put = (value: unknown) => lessonNotePutSchema.safeParse(value).success;

test('the save body is strict', () => {
  assert.equal(put(body), true);
  for (const extra of ['userId', 'user_id', 'version', 'updatedAt', 'x']) {
    assert.equal(put({ ...body, [extra]: 1 }), false, extra);
  }
  assert.equal(put({ text: 'x', reviewLater: false }), false);
  assert.equal(put({ text: 'x', baseVersion: 0 }), false);
  assert.equal(put({ reviewLater: false, baseVersion: 0 }), false);
});

test('the base version is a non-negative integer and the flag a boolean', () => {
  for (const baseVersion of [-1, 1.5, '1', null]) {
    assert.equal(put({ ...body, baseVersion }), false, String(baseVersion));
  }
  assert.equal(put({ ...body, baseVersion: 12 }), true);
  for (const reviewLater of ['true', 1, null]) {
    assert.equal(put({ ...body, reviewLater }), false, String(reviewLater));
  }
});

test('text allows empty and 20000 characters, and rejects 20001 and NUL', () => {
  const text = (value: unknown) =>
    lessonNoteTextSchema.safeParse(value).success;
  assert.equal(text(''), true);
  assert.equal(text('x'.repeat(20000)), true);
  assert.equal(text('x'.repeat(20001)), false);
  assert.equal(text('a\u0000b'), false);
  assert.equal(text(42), false);
  assert.equal(put({ ...body, text: '' }), true);
  assert.equal(put({ ...body, text: 'x'.repeat(20001) }), false);
  assert.equal(put({ ...body, text: 'a\u0000b' }), false);
});

test('the response and conflict details carry one strict note', () => {
  for (const schema of [
    lessonNoteResponseSchema,
    lessonNoteConflictDetailsSchema,
  ]) {
    assert.equal(schema.safeParse({ note }).success, true);
    assert.equal(
      schema.safeParse({
        note: { text: '', version: 0, reviewLater: false, updatedAt: null },
      }).success,
      true,
    );
    assert.equal(
      schema.safeParse({ note: { ...note, userId: 'x' } }).success,
      false,
    );
    assert.equal(schema.safeParse({ note, extra: 1 }).success, false);
    assert.equal(
      schema.safeParse({ note: { ...note, version: -1 } }).success,
      false,
    );
    assert.equal(
      schema.safeParse({ note: { ...note, updatedAt: 'yesterday' } }).success,
      false,
    );
  }
});
