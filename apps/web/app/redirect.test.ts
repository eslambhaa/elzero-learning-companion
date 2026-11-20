import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeNextPath } from './redirect.ts';

test('same-origin relative paths are accepted', () => {
  assert.equal(safeNextPath('/dashboard'), '/dashboard');
  assert.equal(safeNextPath('/roadmap?x=1'), '/roadmap?x=1');
});
test('unsafe or missing values fall back to the dashboard', () => {
  for (const value of [
    null,
    undefined,
    '',
    'dashboard',
    '//evil.com',
    '/\\evil.com',
    'https://evil.com',
    '/%0d%0aSet-Cookie:x=1',
    '/\r\nevil',
    '/%2fevil.com',
    '/%5cevil.com',
    '/%E0%A4%A',
    'javascript:alert(1)',
  ]) {
    assert.equal(safeNextPath(value), '/dashboard', String(value));
  }
});
