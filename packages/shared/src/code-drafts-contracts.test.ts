import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyticsForbiddenSources,
  CODE_DRAFT_MAX_LENGTH,
  CODE_DRAFT_MAX_VERSION,
  codeDraftConflictDetailsSchema,
  codeDraftFieldFits,
  codeDraftFieldSchema,
  codeDraftPutSchema,
  codeDraftResponseSchema,
  codeDraftSchema,
} from './index.js';

// #126 AC17: the code draft contracts (packages/shared/src/code-drafts.ts),
// with the cases of AC12, and 'code_drafts' as a forbidden analytics source.
const max = 50000;
const body = { html: '<p>Hi</p>', css: 'p{color:red}', baseVersion: 0 };
const draft = {
  html: '<p>Hi</p>',
  css: 'p{color:red}',
  version: 3,
  updatedAt: '2026-12-14T10:00:00.000Z',
};
const put = (value: unknown) => codeDraftPutSchema.safeParse(value).success;

test('AC17: the limit is 50000 characters per field', () => {
  assert.equal(CODE_DRAFT_MAX_LENGTH, max);
});

test('AC17: a field allows empty and 50000 characters, and refuses 50001 and NUL', () => {
  const field = (value: unknown) =>
    codeDraftFieldSchema.safeParse(value).success;
  assert.equal(field(''), true);
  assert.equal(field('x'.repeat(max)), true);
  assert.equal(field('<script>alert(1)</script>'), true, 'inert text');
  assert.equal(field('x'.repeat(max + 1)), false);
  assert.equal(field('a\u0000b'), false);
  for (const value of [42, null, undefined, ['x'], { html: 'x' }])
    assert.equal(field(value), false, String(value));
});

test('AC17: the save body is strict and never carries an owner', () => {
  assert.equal(put(body), true);
  assert.equal(put({ html: '', css: '', baseVersion: 4 }), true);
  for (const extra of ['userId', 'user_id', 'version', 'updatedAt', 'x'])
    assert.equal(put({ ...body, [extra]: 1 }), false, extra);
  assert.equal(put({ css: 'p{}', baseVersion: 0 }), false, 'no html');
  assert.equal(put({ html: '<p>', baseVersion: 0 }), false, 'no css');
  assert.equal(put({ html: '<p>', css: 'p{}' }), false, 'no baseVersion');
  for (const value of [{}, [], null, '', 'text', 0])
    assert.equal(put(value), false, JSON.stringify(value));
});

test('AC17: the save body refuses an oversized field, a NUL and a bad base version', () => {
  assert.equal(put({ ...body, html: 'x'.repeat(max) }), true);
  assert.equal(put({ ...body, css: 'x'.repeat(max) }), true);
  assert.equal(put({ ...body, html: 'x'.repeat(max + 1) }), false);
  assert.equal(put({ ...body, css: 'x'.repeat(max + 1) }), false);
  assert.equal(put({ ...body, html: 'a\u0000b' }), false);
  assert.equal(put({ ...body, css: 'a\u0000b' }), false);
  for (const baseVersion of [-1, 1.5, '1', null, Number.NaN])
    assert.equal(put({ ...body, baseVersion }), false, String(baseVersion));
  assert.equal(put({ ...body, baseVersion: 12 }), true);
});

test('AC17: the draft is strict, with a non-negative version and a datetime or null', () => {
  const parse = (value: unknown) => codeDraftSchema.safeParse(value).success;
  assert.equal(parse(draft), true);
  assert.equal(
    parse({ html: '', css: '', version: 0, updatedAt: null }),
    true,
    'the empty draft',
  );
  assert.equal(parse({ ...draft, userId: 'x' }), false);
  assert.equal(parse({ ...draft, version: -1 }), false);
  assert.equal(parse({ ...draft, version: 1.5 }), false);
  assert.equal(parse({ ...draft, updatedAt: 'yesterday' }), false);
  assert.equal(parse({ ...draft, html: 'x'.repeat(max + 1) }), false);
  assert.equal(
    parse({ html: draft.html, css: draft.css, version: draft.version }),
    false,
    'updatedAt is required',
  );
});

test('AC17: the response and the conflict details carry one strict draft', () => {
  for (const schema of [
    codeDraftResponseSchema,
    codeDraftConflictDetailsSchema,
  ]) {
    assert.equal(schema.safeParse({ draft }).success, true);
    assert.equal(
      schema.safeParse({
        draft: { html: '', css: '', version: 0, updatedAt: null },
      }).success,
      true,
    );
    assert.equal(schema.safeParse({ draft, extra: 1 }).success, false);
    assert.equal(
      schema.safeParse({ draft: { ...draft, userId: 'x' } }).success,
      false,
    );
    assert.equal(schema.safeParse({}).success, false);
    assert.equal(schema.safeParse({ note: draft }).success, false);
  }
});

test("AC17: analyticsForbiddenSources contains 'code_drafts'", () => {
  assert.ok(
    (analyticsForbiddenSources as readonly string[]).includes('code_drafts'),
  );
});

// #126 round 2: an unpaired UTF-16 surrogate cannot survive UTF-8, so the
// stored text would differ from the text sent. The field refuses it; a
// well-formed pair (an emoji) is fine. codeDraftFieldFits is the same rule
// for the web.
test('AC17: a field refuses an unpaired surrogate and takes a pair', () => {
  const field = (value: string) =>
    codeDraftFieldSchema.safeParse(value).success;
  for (const value of [
    '\uD800',
    'a\uDBFFb',
    '\uDC00',
    'x\uDFFF',
    '\uDE00\uD83D',
  ])
    for (const check of [field, codeDraftFieldFits])
      assert.equal(check(value), false, JSON.stringify(value));
  for (const value of ['\uD83D\uDE00', '<p>\uD83C\uDF89</p>', '', 'ع'])
    for (const check of [field, codeDraftFieldFits])
      assert.equal(check(value), true, JSON.stringify(value));
  assert.equal(codeDraftFieldFits('x'.repeat(max)), true);
  assert.equal(codeDraftFieldFits('x'.repeat(max + 1)), false);
  assert.equal(codeDraftFieldFits('a\u0000'), false);
  assert.equal(put({ ...body, html: 'a\uD800' }), false);
  assert.equal(put({ ...body, css: '\uDC00' }), false);
});

test('AC17: baseVersion and version stop at the PostgreSQL integer limit', () => {
  assert.equal(CODE_DRAFT_MAX_VERSION, 2147483647);
  assert.equal(put({ ...body, baseVersion: 2147483647 }), true);
  assert.equal(put({ ...body, baseVersion: 2147483648 }), false);
  const parse = (value: unknown) => codeDraftSchema.safeParse(value).success;
  assert.equal(parse({ ...draft, version: 2147483647 }), true);
  assert.equal(parse({ ...draft, version: 2147483648 }), false);
});
