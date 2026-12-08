import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  MILESTONE_CONFIG,
  confettiAllowed,
  detectMilestones,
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
// No DOM harness in the repo: these check the shipped source and CSS.
const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');
const shell = readFileSync(new URL('./shell.tsx', import.meta.url), 'utf8');

test('AC2 mascot launcher and toggle are hidden in Focus Mode', () => {
  assert.match(
    css,
    /html\[data-focus-mode\] \.mascot-launcher,\s*html\[data-focus-mode\] \.mascot-toggle\s*\{\s*display: none;/,
  );
});
test('AC6 mascot launcher and toggle are keyboard buttons with AR/EN names', () => {
  for (const cls of ['mascot-launcher', 'mascot-toggle']) {
    assert.match(
      shell,
      new RegExp(
        `<button[^>]*?type="button"[^>]*?className="ui-icon-button ${cls}"[^>]*?aria-label=\\{s\\.`,
      ),
      cls,
    );
  }
  for (const name of [
    'Study buddy',
    'Show study buddy',
    'رفيق المذاكرة',
    'إظهار رفيق المذاكرة',
  ]) {
    assert.ok(shell.includes(`'${name}'`), name);
  }
  // Dialog is the native <dialog> via ModalDialog (Esc closes, focus returns).
  assert.match(shell, /<ModalDialog[\s\S]*?className="mascot-dialog"/);
});
test('AC6 reduced motion stops mascot animation (OS setting and shell toggle)', () => {
  assert.match(
    css,
    /@media \(prefers-reduced-motion: reduce\) \{\s*\.mascot-launcher \.ui-mascot \{\s*animation: none;/,
  );
  assert.match(
    css,
    /html\[data-reduced-motion='true'\] \.mascot-launcher \.ui-mascot \{\s*animation: none;/,
  );
  assert.match(css, /html\[data-reduced-motion='true'\] \*,/);
});
test('AC5 shell motion toggle persists browser-side and sets data-reduced-motion', () => {
  assert.match(shell, /aria-pressed=\{motion === 'reduce'\}/);
  assert.match(shell, /save\('elzero-motion'/);
  const layout = readFileSync(new URL('./layout.tsx', import.meta.url), 'utf8');
  assert.match(
    layout,
    /data-reduced-motion=\{motion === 'reduce' \? 'true' : undefined\}/,
  );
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
