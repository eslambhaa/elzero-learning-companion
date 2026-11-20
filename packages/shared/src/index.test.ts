import { test } from 'node:test';
import assert from 'node:assert/strict';
import { healthResponseSchema } from './index.js';

test('health contract accepts only the expected status', () => {
  assert.equal(healthResponseSchema.safeParse({ status: 'ok' }).success, true);
  assert.equal(
    healthResponseSchema.safeParse({ status: 'failed' }).success,
    false,
  );
});
