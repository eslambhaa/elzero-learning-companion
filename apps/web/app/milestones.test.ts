import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  MILESTONE_CONFIG,
  confettiAllowed,
  detectMilestones,
  mascotVisible,
  parseSeen,
} from './milestones.ts';

const v = MILESTONE_CONFIG.version;

test('AC3 config has thresholds 10/25/50/100 and a version', () => {
  assert.deepEqual([...MILESTONE_CONFIG.thresholds], [10, 25, 50, 100]);
  assert.ok(v);
});
test('AC3 crossing several thresholds at once reports all, ascending', () => {
  const r = detectMilestones(55, {}, v);
  assert.deepEqual(r.fresh, [10, 25, 50]);
});
test('AC3 below first threshold reports nothing', () => {
  assert.deepEqual(detectMilestones(9, {}, v).fresh, []);
});
test('AC3 once-only per version: second run with returned seen is empty', () => {
  const first = detectMilestones(100, {}, v);
  assert.deepEqual(first.fresh, [10, 25, 50, 100]);
  assert.deepEqual(detectMilestones(100, first.seen, v).fresh, []);
});
test('AC3 only new thresholds fire as progress grows', () => {
  const a = detectMilestones(30, {}, v);
  assert.deepEqual(detectMilestones(60, a.seen, v).fresh, [50]);
});
test('AC3 version change re-arms', () => {
  const a = detectMilestones(100, {}, 'v1');
  assert.deepEqual(
    detectMilestones(100, a.seen, 'v2').fresh,
    [10, 25, 50, 100],
  );
});
test('AC3 parseSeen tolerates garbage storage', () => {
  assert.deepEqual(parseSeen(null), {});
  assert.deepEqual(parseSeen('{not json'), {});
});
test('AC4 confetti only with motion on', () => {
  assert.equal(
    confettiAllowed({ prefersReduced: false, dataReducedMotion: false }),
    true,
  );
  assert.equal(
    confettiAllowed({ prefersReduced: true, dataReducedMotion: false }),
    false,
  );
  assert.equal(
    confettiAllowed({ prefersReduced: false, dataReducedMotion: true }),
    false,
  );
});
test('AC2 mascot hidden when dismissed or in focus mode', () => {
  assert.equal(mascotVisible({ dismissed: false, focusMode: false }), true);
  assert.equal(mascotVisible({ dismissed: true, focusMode: false }), false);
  assert.equal(mascotVisible({ dismissed: false, focusMode: true }), false);
});
test('AC6 no hex colors in new mascot/confetti components', () => {
  const dir = new URL('../../../packages/ui/src/', import.meta.url);
  const files = readdirSync(dir).filter((f) => /mascot|confetti/i.test(f));
  assert.ok(files.length > 0, 'mascot/confetti component files exist');
  for (const f of files) {
    assert.doesNotMatch(
      readFileSync(new URL(f, dir), 'utf8'),
      /#[0-9a-fA-F]{3,8}\b/,
      f,
    );
  }
});
