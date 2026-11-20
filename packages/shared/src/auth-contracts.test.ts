import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  meResponseSchema,
  problemDetailsSchema,
  userIdSchema,
} from './index.js';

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
test('me contract requires a uuid id and profile timestamps', () => {
  const me = {
    id: '0f8fad5b-d9cb-469f-a165-70867728950e',
    profile: {
      createdAt: '2026-11-20T10:00:00.000Z',
      updatedAt: '2026-11-20T10:00:00.000Z',
    },
  };
  assert.equal(meResponseSchema.safeParse(me).success, true);
  assert.equal(meResponseSchema.safeParse({ id: me.id }).success, false);
  assert.equal(
    meResponseSchema.safeParse({ ...me, id: 'not-a-uuid' }).success,
    false,
  );
  assert.equal(
    meResponseSchema.safeParse({
      ...me,
      profile: { ...me.profile, createdAt: 'yesterday' },
    }).success,
    false,
  );
  assert.equal(meResponseSchema.safeParse({}).success, false);
});
test('user id contract accepts only a uuid', () => {
  assert.equal(
    userIdSchema.safeParse('0f8fad5b-d9cb-469f-a165-70867728950e').success,
    true,
  );
  assert.equal(userIdSchema.safeParse('user-1').success, false);
});
