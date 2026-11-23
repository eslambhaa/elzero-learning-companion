import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWriteLimit } from './write-limit.js';

const options = { windowMs: 60_000, maxPerWindow: 3, maxIdentities: 2 };

test('admits up to the limit, then rejects with a bounded retry delay', () => {
  const limit = createWriteLimit(options);
  for (let i = 0; i < 3; i++)
    assert.deepEqual(limit.check('a', 1000), { ok: true });
  const rejected = limit.check('a', 1000);
  assert.ok('retryAfterSeconds' in rejected);
  assert.equal(rejected.retryAfterSeconds, 60);
  const later = limit.check('a', 30_500);
  assert.ok('retryAfterSeconds' in later);
  assert.equal(later.retryAfterSeconds, 31);
});

test('rejected calls do not extend the window and a new window starts fresh', () => {
  const limit = createWriteLimit(options);
  for (let i = 0; i < 3; i++) limit.check('a', 0);
  limit.check('a', 59_999);
  assert.deepEqual(limit.check('a', 60_000), { ok: true });
  assert.deepEqual(limit.check('a', 60_001), { ok: true });
  assert.deepEqual(limit.check('a', 60_002), { ok: true });
  assert.ok('retryAfterSeconds' in limit.check('a', 60_003));
});

test('one learner over the limit does not block another', () => {
  const limit = createWriteLimit(options);
  for (let i = 0; i < 4; i++) limit.check('a', 0);
  assert.deepEqual(limit.check('b', 0), { ok: true });
});

test('a full table rejects new learners without changing live entries', () => {
  const limit = createWriteLimit(options);
  limit.check('a', 0);
  limit.check('b', 0);
  const full = limit.check('c', 10);
  assert.ok('retryAfterSeconds' in full);
  assert.equal(full.retryAfterSeconds, 60);
  assert.deepEqual(limit.check('a', 20), { ok: true });
  assert.deepEqual(limit.check('a', 20), { ok: true });
  assert.ok('retryAfterSeconds' in limit.check('a', 20));
  assert.deepEqual(limit.check('c', 60_000), { ok: true });
});
