import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// #39 (39a) AC1 (docs part) and AC18: the event schema the backlog asks for
// is documented. docs/architecture.md has a "Product analytics" section with
// the catalog, the forbidden sources, the metric rules, the safeguards and
// the route; README lists the route; docs/environments.md gives the
// verification steps and down-path of 0029_analytics.
const read = (relative: string) =>
  readFileSync(new URL(`../../../${relative}`, import.meta.url), 'utf8');
// The text of the section under a heading, up to the next heading of the
// same or a higher level.
function section(markdown: string, title: RegExp) {
  const lines = markdown.split('\n');
  const start = lines.findIndex(
    (line) => /^#{1,6} /.test(line) && title.test(line),
  );
  assert.ok(start >= 0, `heading ${title}`);
  const level = /^#+/.exec(lines[start])?.[0].length ?? 1;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => {
    const match = /^(#+) /.exec(line);
    return match !== null && match[1].length <= level;
  });
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
}

const events = [
  'account_created',
  'onboarding_completed',
  'lesson_completed',
  'assignment_submitted',
  'placement_started',
  'placement_submitted',
  'study_session_started',
  'stage_finished_outcome',
];

test('AC18: docs/architecture.md documents product analytics', () => {
  const text = section(read('docs/architecture.md'), /Product analytics/i);
  for (const event of events) assert.ok(text.includes(event), event);
  for (const source of [
    'lesson_notes',
    'attempt_answers',
    'github_url',
    'theory_score',
    'printed_name',
    'payload',
    'auth.users',
    'segments',
    'time_zone',
  ])
    assert.ok(text.includes(source), `forbidden source ${source}`);
  assert.ok(text.includes('/v1/admin/analytics'), 'route');
  assert.ok(text.includes('analytics_private'), 'schema');
  assert.match(text, /\b5\b/, 'minimum cell size');
  assert.match(text, /\b14\b/, 'inactive days');
  assert.match(text, /\b168\b|\b7 days\b/, 'activation window');
  assert.match(text, /staff/i, 'staff exclusion');
  assert.match(text, /admin/i, 'admin only');
  assert.match(text, /no (new )?table|nothing (is )?stored/i, 'nothing stored');
  assert.match(text, /compar/i, 'the comparison limit');
});

test('AC18: README lists the analytics route', () => {
  assert.ok(read('README.md').includes('/v1/admin/analytics'));
});

test('AC1: docs/environments.md gives the 0029 checks and down-path', () => {
  const text = read('docs/environments.md');
  assert.ok(text.includes('0029_analytics'), '0029_analytics named');
  const at = text.indexOf('0029_analytics');
  const near = text.slice(Math.max(0, at - 2000), at + 3000);
  assert.match(near, /analytics_private/, 'schema named');
  assert.match(near, /drop/i, 'down-path');
});
