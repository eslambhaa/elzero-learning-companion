import { test } from 'node:test';
import assert from 'node:assert/strict';
import { meResponseSchema, problemDetailsSchema } from './index.js';

test('problem details contract requires code, message and requestId', () => {
  const problem = {
    code: 'unauthorized',
    message: 'Authentication required.',
    requestId: 'req-1',
  };
  assert.equal(problemDetailsSchema.safeParse(problem).success, true);
  assert.equal(
    problemDetailsSchema.safeParse({ ...problem, details: { field: 'x' } })
      .success,
    true,
  );
  assert.equal(
    problemDetailsSchema.safeParse({ code: 'unauthorized', message: 'x' })
      .success,
    false,
  );
  assert.equal(
    problemDetailsSchema.safeParse({ ...problem, requestId: 1 }).success,
    false,
  );
});
test('me contract accepts only a uuid id', () => {
  assert.equal(
    meResponseSchema.safeParse({ id: '0f8fad5b-d9cb-469f-a165-70867728950e' })
      .success,
    true,
  );
  assert.equal(meResponseSchema.safeParse({ id: 'not-a-uuid' }).success, false);
  assert.equal(meResponseSchema.safeParse({}).success, false);
});
