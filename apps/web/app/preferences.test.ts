import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveLocale, resolveTheme } from './preferences.ts';

test('locale accepts supported values and defaults safely', () => {
  assert.equal(resolveLocale('en'), 'en');
  assert.equal(resolveLocale('ar'), 'ar');
  assert.equal(resolveLocale(), 'en');
  assert.equal(resolveLocale('invalid'), 'en');
});
test('theme accepts supported values and defaults safely', () => {
  assert.equal(resolveTheme('light'), 'light');
  assert.equal(resolveTheme('dark'), 'dark');
  assert.equal(resolveTheme(), 'light');
  assert.equal(resolveTheme('invalid'), 'light');
});
