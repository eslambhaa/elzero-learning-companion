import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialRoadmapState, roadmapReducer } from './roadmap-state.ts';

test('switching presentation preserves the selected filter', () => {
  const filtered = roadmapReducer(initialRoadmapState, {
    type: 'filter',
    value: 'extra',
  });
  const graph = roadmapReducer(filtered, { type: 'view', value: 'graph' });
  assert.deepEqual(graph, { view: 'graph', filter: 'extra' });
  assert.deepEqual(
    roadmapReducer(graph, { type: 'view', value: 'list' }),
    filtered,
  );
});
