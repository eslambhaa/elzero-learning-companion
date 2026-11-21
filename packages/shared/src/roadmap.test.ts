import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roadmapResponseSchema } from './index.js';

test('roadmap accepts explicit unknown or locked preview and rejects invalid responses', () => {
  const stage = { key: 'intro', position: 1, titleAr: null, titleEn: 'Intro' };
  const base = {
    version: { label: 'v1' },
    stages: [
      { ...stage, quiz: { state: 'unknown' }, access: { state: 'unknown' } },
    ],
  };
  assert.equal(roadmapResponseSchema.safeParse(base).success, true);
  assert.equal(
    roadmapResponseSchema.safeParse({
      ...base,
      stages: [
        {
          ...stage,
          quiz: { state: 'unknown' },
          access: {
            state: 'locked',
            preview: 'Preview from test access source',
          },
        },
      ],
    }).success,
    true,
  );
  assert.equal(
    roadmapResponseSchema.safeParse({
      ...base,
      stages: [
        { ...stage, quiz: { state: 'unknown' }, access: { state: 'unlocked' } },
      ],
    }).success,
    false,
  );
  assert.equal(
    roadmapResponseSchema.safeParse({ version: null, stages: base.stages })
      .success,
    false,
  );
});

test('quiz evidence distinguishes unknown, sourced absence and safe external quizzes', () => {
  const evidence = {
    sourceUrl: 'https://example.org/source',
    sourceName: 'Example',
    retrievedOn: '2026-01-02',
  };
  for (const quiz of [
    { state: 'unknown' },
    { state: 'absent', ...evidence },
    { state: 'available', ...evidence, quizUrl: 'https://example.org/quiz' },
  ]) {
    assert.equal(
      roadmapResponseSchema.safeParse({
        version: { label: 'v' },
        stages: [
          {
            key: 'a',
            position: 1,
            titleAr: null,
            titleEn: 'A',
            access: { state: 'unknown' },
            quiz,
          },
        ],
      }).success,
      true,
    );
  }
  for (const quiz of [
    { state: 'absent', ...evidence, quizUrl: 'https://example.org' },
    { state: 'available', ...evidence, quizUrl: 'javascript:alert(1)' },
    {
      state: 'available',
      ...evidence,
      quizUrl: 'https://user:pass@example.org',
    },
    { state: 'absent', ...evidence, retrievedOn: '2026-02-30' },
    { state: 'absent' },
  ]) {
    assert.equal(
      roadmapResponseSchema.safeParse({
        version: { label: 'v' },
        stages: [
          {
            key: 'a',
            position: 1,
            titleAr: null,
            titleEn: 'A',
            access: { state: 'unknown' },
            quiz,
          },
        ],
      }).success,
      false,
    );
  }
});
