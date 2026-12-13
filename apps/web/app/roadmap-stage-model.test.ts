import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import tokens from '../../../docs/design/design-tokens.json';
import {
  filterCounts,
  filterStages,
  orderStages,
  resolveStageParam,
  skillToken,
  stageDescription,
  type StageSummary,
} from './roadmap/stage-model';

// #80 AC 2, 4, 5, 14, 23 (pure, client-safe helpers). stage-model.ts must
// not import the inventory: the client views import it.

const summary = (classification: StageSummary['classification']) =>
  ({
    classification,
    lessonCount: classification === 'unknown' ? null : 1,
    assignmentCount: classification === 'unknown' ? null : 1,
  }) satisfies StageSummary;
const stages = [
  { key: 'html', position: 1 },
  { key: 'mystery', position: 2 },
  { key: 'command-line', position: 4 },
  { key: 'reactjs', position: 5 },
  { key: 'jest', position: 6 },
  { key: 'css', position: 3 },
];
const summaries: Record<string, StageSummary> = {
  html: summary('main'),
  css: summary('main'),
  reactjs: summary('main'),
  'command-line': summary('extra'),
  jest: summary('extra'),
};

test('AC4: orderStages puts Main, then Extra, then unclassified, each by position, with ordinals', () => {
  const ordered = orderStages(stages, summaries);
  assert.deepEqual(
    ordered.map((entry) => [entry.key, entry.ordinal, entry.classification]),
    [
      ['html', 1, 'main'],
      ['css', 2, 'main'],
      ['reactjs', 3, 'main'],
      ['command-line', 4, 'extra'],
      ['jest', 5, 'extra'],
      ['mystery', 6, 'unknown'],
    ],
  );
  // The input is left as it is.
  assert.equal(stages[1]!.key, 'mystery');
});

test('AC2: filterStages keeps unclassified stages under every filter and keeps ordinals', () => {
  const ordered = orderStages(stages, summaries);
  const pick = (filter: 'all' | 'main' | 'extra') =>
    filterStages(ordered, filter).map((entry) => [entry.key, entry.ordinal]);
  assert.equal(pick('all').length, 6);
  assert.deepEqual(pick('main'), [
    ['html', 1],
    ['css', 2],
    ['reactjs', 3],
    ['mystery', 6],
  ]);
  assert.deepEqual(pick('extra'), [
    ['command-line', 4],
    ['jest', 5],
    ['mystery', 6],
  ]);
});

test('AC2: filterCounts counts unclassified stages only in All', () => {
  assert.deepEqual(filterCounts(orderStages(stages, summaries)), {
    all: 6,
    main: 3,
    extra: 2,
  });
  assert.deepEqual(filterCounts(orderStages(stages, {})), {
    all: 6,
    main: 0,
    extra: 0,
  });
});

test('AC14: resolveStageParam matches the exact decoded key, else null', () => {
  const list = [
    { key: 'html', position: 1 },
    { key: 'command-line', position: 2 },
  ];
  assert.equal(resolveStageParam(list, 'html'), list[0]);
  assert.equal(resolveStageParam(list, 'command-line'), list[1]);
  assert.equal(resolveStageParam(list, 'command%2Dline'), list[1]);
  for (const bad of ['HTML', 'html ', '', 'css', '%E0%A4%A', '%', 'html%2F..'])
    assert.equal(resolveStageParam(list, bad), null, bad);
  assert.equal(resolveStageParam([], 'html'), null);
});

test('Q2: stage descriptions exist in AR and EN for the eight courses only', () => {
  const courses = [
    'html',
    'css',
    'javascript',
    'reactjs',
    'command-line',
    'jest',
    'typescript',
    'sass',
  ];
  for (const key of courses)
    for (const locale of ['en', 'ar'] as const) {
      const text = stageDescription(key, locale);
      assert.ok(text && text.trim().length > 0, `${key} ${locale}`);
      assert.doesNotMatch(text, /IC\(|%/);
    }
  assert.notEqual(
    stageDescription('html', 'en'),
    stageDescription('html', 'ar'),
  );
  assert.equal(stageDescription('mystery', 'en'), null);
  assert.equal(stageDescription('mystery', 'ar'), null);
});

test('AC5: skillToken maps stage keys to the design-token skill keys', () => {
  assert.equal(skillToken('html'), 'html');
  assert.equal(skillToken('css'), 'css');
  assert.equal(skillToken('javascript'), 'javascript');
  assert.equal(skillToken('reactjs'), 'react');
  assert.equal(skillToken('command-line'), 'cli');
  assert.equal(skillToken('jest'), 'jest');
  assert.equal(skillToken('typescript'), 'typescript');
  assert.equal(skillToken('sass'), 'sass');
  assert.equal(skillToken('mystery'), null);
});

test('AC23: styles.css defines --skill-* light and dark values from design-tokens.json', () => {
  const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');
  const dark = css.indexOf("html[data-theme='dark'] {");
  assert.ok(dark > 0);
  const light = css.slice(0, dark);
  const darkBlock = css.slice(dark, css.indexOf('}', dark));
  const skills = tokens.color.skills as Record<
    string,
    { light: string; dark: string }
  >;
  assert.equal(Object.keys(skills).length, 8);
  for (const [name, value] of Object.entries(skills)) {
    assert.ok(
      light.includes(`--skill-${name}: ${value.light};`),
      `light --skill-${name}`,
    );
    assert.ok(
      darkBlock.includes(`--skill-${name}: ${value.dark};`),
      `dark --skill-${name}`,
    );
  }
});

test('AC27: the client-safe model never imports the inventory or the catalog', () => {
  const source = readFileSync(
    new URL('./roadmap/stage-model.ts', import.meta.url),
    'utf8',
  );
  assert.doesNotMatch(source, /inventory|stage-catalog|first-lesson|\.json/);
});
