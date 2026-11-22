import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareRecordedStructure } from './release-comparison.js';

test('compares stable keys and counts a move as a change', () => {
  const a = { key: 'a', position: 1, titleAr: 'أ', titleEn: 'A' };
  const b = { key: 'b', position: 2, titleAr: 'ب', titleEn: 'B' };
  const c = { key: 'c', position: 2, titleAr: 'ج', titleEn: 'C' };
  const oldItem = { key: 'item', stageKey: 'a', position: 1, kind: 'lesson' };
  const prior = {
    stages: [a, b],
    items: [oldItem, { ...oldItem, key: 'removed' }],
  };
  const current = {
    stages: [{ ...a, titleEn: 'Updated', position: 3 }, c],
    items: [
      { ...oldItem, stageKey: 'c', position: 2, kind: 'project' },
      { ...oldItem, key: 'added' },
    ],
  };
  const result = compareRecordedStructure(prior, current);
  assert.deepEqual(result.stages.added, [c]);
  assert.deepEqual(result.stages.removed, [b]);
  assert.deepEqual(result.stages.changed, [
    { before: a, after: current.stages[0] },
  ]);
  assert.deepEqual(result.items, {
    added: 1,
    removed: 1,
    moved: 1,
    reordered: 1,
    kindChanged: 1,
  });
  assert.deepEqual(compareRecordedStructure(prior, prior), {
    stages: { added: [], removed: [], changed: [] },
    items: { added: 0, removed: 0, moved: 0, reordered: 0, kindChanged: 0 },
  });
});
