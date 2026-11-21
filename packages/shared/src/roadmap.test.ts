import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roadmapResponseSchema } from './index.js';

test('roadmap accepts explicit unknown or locked preview and rejects invalid responses', () => {
  const stage = { key: 'intro', position: 1, titleAr: null, titleEn: 'Intro' };
  const base = {
    version: { label: 'v1' },
    stages: [{ ...stage, access: { state: 'unknown' } }],
  };
  assert.equal(roadmapResponseSchema.safeParse(base).success, true);
  assert.equal(
    roadmapResponseSchema.safeParse({
      ...base,
      stages: [
        {
          ...stage,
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
      stages: [{ ...stage, access: { state: 'unlocked' } }],
    }).success,
    false,
  );
  assert.equal(
    roadmapResponseSchema.safeParse({ version: null, stages: base.stages })
      .success,
    false,
  );
});
