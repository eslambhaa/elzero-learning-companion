import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CODE_DRAFT_MAX_LENGTH,
  codeDraftConflictDetailsSchema,
  codeDraftPutSchema,
  codeDraftResponseSchema,
  codeDraftSchema,
} from './index.js';

// #125 part 125a (spec §2.4, AC13): the draft carries an optional `script`
// (the JavaScript of a js exercise). A PUT may leave it out (an HTML/CSS
// editor, or an older web build), and a draft without one reads back
// without the key, so the HTML/CSS contracts of #126 are unchanged.
const body = { html: '', css: '', baseVersion: 0 };
const draft = {
  html: '',
  css: '',
  version: 2,
  updatedAt: '2026-12-23T10:00:00.000Z',
};
const put = (value: unknown) => codeDraftPutSchema.safeParse(value).success;

test('AC13: a PUT may carry script, within the same 50000-character limit', () => {
  assert.ok(put(body), 'no script');
  assert.ok(put({ ...body, script: 'console.log(1);' }));
  assert.ok(put({ ...body, script: '' }));
  assert.ok(put({ ...body, script: 'x'.repeat(CODE_DRAFT_MAX_LENGTH) }));
  assert.ok(!put({ ...body, script: 'x'.repeat(CODE_DRAFT_MAX_LENGTH + 1) }));
  assert.ok(!put({ ...body, script: 'a\u0000b' }), 'NUL');
  assert.ok(!put({ ...body, script: 'a\uD800b' }), 'lone surrogate');
  assert.ok(!put({ ...body, script: 1 }));
  assert.ok(!put({ ...body, script: null }), 'leave it out instead');
  assert.ok(!put({ ...body, js: 'x' }), 'still strict');
});

test('AC13: a draft reads back with or without script', () => {
  assert.ok(codeDraftSchema.safeParse(draft).success, 'no script key');
  assert.ok(codeDraftSchema.safeParse({ ...draft, script: 'let a;' }).success);
  assert.ok(codeDraftSchema.safeParse({ ...draft, script: null }).success);
  assert.ok(
    !codeDraftSchema.safeParse({
      ...draft,
      script: 'x'.repeat(CODE_DRAFT_MAX_LENGTH + 1),
    }).success,
  );
  assert.ok(
    codeDraftResponseSchema.safeParse({ draft: { ...draft, script: 'x' } })
      .success,
  );
  assert.ok(
    codeDraftConflictDetailsSchema.safeParse({
      draft: { ...draft, script: 'x' },
    }).success,
  );
});
