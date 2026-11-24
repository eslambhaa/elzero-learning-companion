import { test } from 'node:test';
import assert from 'node:assert/strict';
import { continueHref, habitsText } from './habits-view.js';

test('AC6: the course-level continue target opens the roadmap, not a guessed lesson', () => {
  assert.equal(continueHref(), '/roadmap');
  assert.doesNotMatch(continueHref(), /lesson/);
});

test('AC6/AC8: the continue label says it opens the roadmap in both languages', () => {
  assert.match(habitsText.en.continueCta, /roadmap/i);
  assert.match(habitsText.ar.continueCta, /خارطة التعلم/);
});
