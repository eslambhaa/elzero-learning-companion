import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aliasSchema, reservedAliases, checkAlias } from './index.js';

// B033 AC7. Contract: aliasSchema (zod, lowercases), reservedAliases (readonly string[]),
// checkAlias(alias, { email, names }) -> { ok: true } | { ok: false, reason }.
test('alias accepts 3-20 lowercase [a-z0-9_] starting with a letter', () => {
  for (const ok of ['abc', 'a_1', 'a'.repeat(20)])
    assert.equal(aliasSchema.safeParse(ok).success, true, ok);
  for (const bad of ['ab', 'a'.repeat(21), '1abc', '_abc', 'a-b', 'a b'])
    assert.equal(aliasSchema.safeParse(bad).success, false, bad);
});

test('alias is lowercased before validation', () => {
  assert.equal(aliasSchema.parse('MyAlias'), 'myalias');
});

test('Arabic aliases are rejected', () => {
  assert.equal(aliasSchema.safeParse('محمد_علي').success, false);
});

test('reserved list rejects admin, elzero, support, moderator, official, system, null', () => {
  for (const r of [
    'admin',
    'elzero',
    'support',
    'moderator',
    'official',
    'system',
    'null',
  ]) {
    assert.ok(reservedAliases.includes(r), r);
    assert.equal(checkAlias(r, { email: 'x@y.test', names: [] }).ok, false, r);
    assert.equal(
      checkAlias(r.toUpperCase(), { email: 'x@y.test', names: [] }).ok,
      false,
    );
  }
});

test('alias equal to email local-part or provider name is rejected', () => {
  const ctx = { email: 'Sara.Ahmed@example.test', names: ['Sara Ahmed'] };
  assert.equal(checkAlias('sara.ahmed', ctx).ok, false);
  assert.equal(checkAlias('sara_ahmed', ctx).ok, false);
  assert.equal(checkAlias('blue_owl', ctx).ok, true);
});
