import { test } from 'node:test';
import assert from 'node:assert/strict';
import { continueHref } from './habits-view.js';

// #82 Q1: the plan is course level, so the continue target is the course's
// stage page, never a guessed lesson.
test('AC6 and #82 Q1: the continue target is the stage page of the course', () => {
  assert.equal(continueHref('javascript'), '/roadmap/javascript');
  assert.equal(continueHref('command-line'), '/roadmap/command-line');
  assert.doesNotMatch(continueHref('javascript'), /\/learn\//);
});

test('#82 Q1: the course key is encoded as one path segment', () => {
  assert.equal(continueHref('node js'), '/roadmap/node%20js');
  assert.equal(
    continueHref('a/b?c#d'),
    `/roadmap/${encodeURIComponent('a/b?c#d')}`,
  );
  assert.equal(continueHref('a/b?c#d').split('/').length, 3);
});
