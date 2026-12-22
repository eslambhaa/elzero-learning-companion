import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ZodType } from 'zod';
import * as shared from './index.js';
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

// --- #123 Part A, AC A18: friend challenge contracts -------------------------
// Read by name so this file typechecks before the schemas exist.
const named = (name: string) => {
  const value = (shared as Record<string, unknown>)[name];
  assert.ok(value, `${name} is exported`);
  return value as ZodType;
};
const challengeRow = {
  challenge_id: '6f1c2f4e-3c1b-4a8e-9a55-2b0d6f6e7a10',
  role: 'sent',
  alias: 'blue_owl',
  key: 'weekly_verified_passes',
  kind: 'weekly',
  version: 1,
  target: 2,
  period_end: '2026-12-26',
  ends_at: '2026-12-26T00:00:00.000Z',
  state: 'active',
  my_progress: 1,
  friend_progress: 2,
};

test('A18: friendChallengeKeys are the distinct challengeSeeds keys', () => {
  const keys = (shared as Record<string, unknown>).friendChallengeKeys;
  assert.ok(Array.isArray(keys), 'friendChallengeKeys is exported');
  assert.deepEqual(
    [...keys].sort(),
    [...new Set(shared.challengeSeeds.map((seed) => seed.key))].sort(),
  );
});

test('A18: the create body takes an alias and a seed key only', () => {
  const schema = named('friendChallengeCreateSchema');
  const parsed = schema.parse({
    alias: 'Blue_Owl',
    key: 'monthly_verified_passes',
  }) as Record<string, unknown>;
  assert.deepEqual(parsed, {
    alias: 'blue_owl',
    key: 'monthly_verified_passes',
  });
  for (const bad of [
    { alias: 'blue_owl', key: 'daily_passes' },
    { alias: 'blue_owl', key: 'WEEKLY_VERIFIED_PASSES' },
    { alias: 'blue_owl' },
    { key: 'weekly_verified_passes' },
    { alias: 'ab', key: 'weekly_verified_passes' },
    { alias: 'blue_owl', key: 7 },
  ])
    assert.equal(schema.safeParse(bad).success, false, JSON.stringify(bad));
});

test('A18: the created response is a strict { challenge_id: uuid }', () => {
  const schema = named('friendChallengeCreatedSchema');
  const id = challengeRow.challenge_id;
  assert.deepEqual(schema.parse({ challenge_id: id }), { challenge_id: id });
  assert.equal(schema.safeParse({ challenge_id: 'nope' }).success, false);
  assert.equal(
    schema.safeParse({ challenge_id: id, user_id: id }).success,
    false,
  );
});

test('A18: the challenges response parses valid rows and is strict', () => {
  const schema = named('friendChallengesResponseSchema');
  const valid = {
    challenges: [
      challengeRow,
      {
        ...challengeRow,
        challenge_id: '0b9f6a52-7b0e-4d43-8f76-5d0c93b1f2aa',
        role: 'received',
        key: 'monthly_verified_passes',
        kind: 'monthly',
        target: 6,
        period_end: '2027-01-01',
        ends_at: '2026-12-31T22:00:00.000Z',
        state: 'pending',
        my_progress: 0,
        friend_progress: null,
      },
      { ...challengeRow, state: 'finished', my_progress: 2 },
    ],
  };
  assert.deepEqual(schema.parse(valid), valid);
  assert.deepEqual(schema.parse({ challenges: [] }), { challenges: [] });
  assert.equal(schema.safeParse({ ...valid, extra: 1 }).success, false);
  const bad: Record<string, unknown>[] = [
    { ...challengeRow, user_id: challengeRow.challenge_id },
    { ...challengeRow, challenger_id: challengeRow.challenge_id },
    { ...challengeRow, challenge_id: 'nope' },
    { ...challengeRow, role: 'both' },
    { ...challengeRow, key: 'daily_passes' },
    { ...challengeRow, kind: 'daily' },
    { ...challengeRow, state: 'accepted' },
    { ...challengeRow, state: 'declined' },
    { ...challengeRow, my_progress: -1 },
    { ...challengeRow, my_progress: 1.5 },
    { ...challengeRow, friend_progress: -1 },
    { ...challengeRow, version: 0 },
    { ...challengeRow, period_end: '26/12/2026' },
    { ...challengeRow, ends_at: 'tomorrow' },
    // friend_progress is null exactly while pending.
    { ...challengeRow, state: 'pending', friend_progress: 0 },
    { ...challengeRow, state: 'active', friend_progress: null },
    { ...challengeRow, state: 'finished', friend_progress: null },
  ];
  for (const row of bad)
    assert.equal(
      schema.safeParse({ challenges: [row] }).success,
      false,
      JSON.stringify(row),
    );
  const missing: Record<string, unknown> = { ...challengeRow };
  delete missing.friend_progress;
  assert.equal(
    schema.safeParse({ challenges: [missing] }).success,
    false,
    'friend_progress is required (nullable)',
  );
});
