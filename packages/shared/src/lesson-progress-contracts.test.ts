import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  idempotencyKeySchema,
  lessonIdSchema,
  lessonProgressPutSchema,
  lessonProgressResponseSchema,
} from './index.js';

const lessonId = '3f2b8c1e-5d4a-4b6f-9e7d-2a1c0b9e8f7d';
const response = {
  lessonId,
  progress: {
    status: 'completed',
    evidenceSource: 'self_report',
    verificationStatus: 'unverified',
    completedAt: '2026-11-22T10:00:00.000Z',
  },
  stageAccess: { state: 'available' },
};

test('lesson ids must be UUIDs', () => {
  assert.equal(lessonIdSchema.safeParse(lessonId).success, true);
  for (const id of ['', 'lesson-one', '123', `${lessonId}x`, null, 1]) {
    assert.equal(lessonIdSchema.safeParse(id).success, false, String(id));
  }
});

test('idempotency keys are 8 to 128 URL-safe characters', () => {
  for (const key of [
    'abcdefgh',
    lessonId,
    'A_b-9'.repeat(25),
    'x'.repeat(128),
  ]) {
    assert.equal(idempotencyKeySchema.safeParse(key).success, true, key);
  }
  for (const key of [
    'abcdefg',
    'x'.repeat(129),
    'has space1',
    'slash/key1',
    'émoji-key',
    undefined,
    ['abcdefgh'],
  ]) {
    assert.equal(
      idempotencyKeySchema.safeParse(key).success,
      false,
      String(key),
    );
  }
});

test('the request body is exactly a completed status', () => {
  assert.equal(
    lessonProgressPutSchema.safeParse({ status: 'completed' }).success,
    true,
  );
  for (const body of [
    undefined,
    null,
    {},
    'completed',
    { status: 'incomplete' },
    { status: 'completed', userId: lessonId },
    { status: 'completed', verificationStatus: 'verified' },
  ]) {
    assert.equal(
      lessonProgressPutSchema.safeParse(body).success,
      false,
      JSON.stringify(body),
    );
  }
});

test('a response must be a self-reported, unverified completion', () => {
  assert.equal(lessonProgressResponseSchema.safeParse(response).success, true);
  for (const progress of [
    { verificationStatus: 'verified' },
    { evidenceSource: 'server' },
    { status: 'mastered' },
    { completedAt: 'yesterday' },
    { xp: 10 },
  ]) {
    const claim = {
      ...response,
      progress: { ...response.progress, ...progress },
    };
    assert.equal(
      lessonProgressResponseSchema.safeParse(claim).success,
      false,
      JSON.stringify(progress),
    );
  }
  for (const state of ['locked', 'unknown']) {
    assert.equal(
      lessonProgressResponseSchema.safeParse({
        ...response,
        stageAccess: { state },
      }).success,
      false,
    );
  }
  assert.equal(
    lessonProgressResponseSchema.safeParse({ ...response, userId: lessonId })
      .success,
    false,
  );
});
