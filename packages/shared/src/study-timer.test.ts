import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  studyTimerConfig,
  unionIntervalSeconds,
  countedSessionSeconds,
  studySessionActionSchema,
} from './index.js';

const min = 60_000;

test('AC4: studyTimerConfig is versioned with 4h max and 60s hidden grace', () => {
  assert.equal(typeof studyTimerConfig.version, 'number');
  assert.equal(studyTimerConfig.maxSessionSeconds, 4 * 3600);
  assert.equal(studyTimerConfig.hiddenGraceSeconds, 60);
});

test('AC3: two 30 min sessions overlapping 10 min count 50 min', () => {
  const seconds = unionIntervalSeconds([
    { startMs: 0, endMs: 30 * min },
    { startMs: 20 * min, endMs: 50 * min },
  ]);
  assert.equal(seconds, 50 * 60);
});

test('AC3: disjoint, nested, touching and empty inputs', () => {
  assert.equal(unionIntervalSeconds([]), 0);
  assert.equal(
    unionIntervalSeconds([
      { startMs: 0, endMs: 10 * min },
      { startMs: 20 * min, endMs: 30 * min },
    ]),
    20 * 60,
  );
  assert.equal(
    unionIntervalSeconds([
      { startMs: 0, endMs: 60 * min },
      { startMs: 10 * min, endMs: 20 * min },
    ]),
    60 * 60,
  );
  assert.equal(
    unionIntervalSeconds([
      { startMs: 10 * min, endMs: 20 * min },
      { startMs: 0, endMs: 10 * min },
    ]),
    20 * 60,
  );
});

test('AC4: counted time is capped at the max session length', () => {
  assert.equal(
    countedSessionSeconds({
      elapsedSeconds: 10 * 3600,
      hiddenForSeconds: null,
    }),
    4 * 3600,
  );
  assert.equal(
    countedSessionSeconds({ elapsedSeconds: 600, hiddenForSeconds: null }),
    600,
  );
});

test('AC4: hidden time past grace stops counting at hidden + 60s', () => {
  // visible 300s, then hidden for 500s: counts 300 + 60.
  assert.equal(
    countedSessionSeconds({ elapsedSeconds: 800, hiddenForSeconds: 500 }),
    360,
  );
  // hidden shorter than grace counts fully.
  assert.equal(
    countedSessionSeconds({ elapsedSeconds: 330, hiddenForSeconds: 30 }),
    330,
  );
});

test('AC2: PATCH action schema accepts only known actions and no client timestamps', () => {
  for (const action of ['pause', 'resume', 'end', 'hide', 'auto_pause']) {
    assert.equal(studySessionActionSchema.safeParse({ action }).success, true);
  }
  assert.equal(
    studySessionActionSchema.safeParse({ action: 'delete' }).success,
    false,
  );
  assert.equal(
    studySessionActionSchema.safeParse({
      action: 'end',
      endedAt: '2020-01-01T00:00:00Z',
    }).success,
    false,
  );
});
