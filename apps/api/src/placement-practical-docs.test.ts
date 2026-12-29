import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// #117 Part 117a and #119 Part 119a (spec .abdy/jobs/117/spec2.md §4.4, §4.5,
// AC19): README.md names the seven routes, docs/architecture.md states the v1
// streak rule for placement and lessons and that the practical part is
// reviewed by people, and docs/environments.md has a "Placement practical
// migration" section after every other migration section.
const read = (relative: string) =>
  readFileSync(new URL(`../../../${relative}`, import.meta.url), 'utf8');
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
const routes = [
  'GET /v1/placement/attempts/:id/practical',
  'POST /v1/placement/attempts/:id/practical',
  'GET /v1/placement-reviews',
  'POST /v1/placement-reviews/:attemptId/claim',
  'POST /v1/placement-reviews/:attemptId/release',
  'GET /v1/placement-reviews/:attemptId',
  'POST /v1/placement-reviews/:attemptId/finalize',
];
const functions = [
  'practical_questions',
  'submit_practical',
  'practical_queue',
  'claim_practical',
  'release_practical',
  'practical_detail',
  'finalize_practical',
];
const when = () =>
  (
    JSON.parse(read('packages/database/migrations/meta/_journal.json')) as {
      entries: { tag: string; when: number }[];
    }
  ).entries.find((e) => e.tag === '0040_placement_practical')?.when;

test('AC26: docs/environments.md has a "Placement practical migration" section after every other migration section (0041, 0042 and 0043 aside)', () => {
  const headings = read('docs/environments.md')
    .split('\n')
    .filter((line) => /^#{1,6} /.test(line));
  const mine = headings.findIndex((line) =>
    /^### Placement practical migration\s*$/.test(line),
  );
  assert.ok(mine >= 0, 'heading');
  const migrations = headings
    .map((line, i) => [line, i] as const)
    .filter(([line]) => /^### .* migration\s*$/.test(line));
  assert.ok(
    migrations.every(
      ([line, i]) =>
        i <= mine ||
        /code drafts script|assignment results|public sequence grants|code submissions|placement draw|placement english|placement projects/i.test(
          line,
        ),
    ),
    'the last migration section (0041 to 0047 may follow)',
  );
});

test('AC26: the section names 0040, its tables and functions, the one db:migrate run from 0035 in number order, the owner steps and the checks', () => {
  const text = section(
    read('docs/environments.md'),
    /Placement practical migration/,
  );
  for (const name of [
    '0040_placement_practical',
    'public.placement_practical_answers',
    'public.placement_practical_reviews',
    'placement_attempts_private.practical_audit',
    'record_result',
    'manual_review_private.reviewers',
    'elzero_api',
    'db:migrate',
    'MIGRATION_DATABASE_URL',
    'verify:staging',
    ...functions,
  ])
    assert.ok(text.includes(name), name);
  assert.match(
    text,
    /all pending migrations from 0035 onward[^.]*together[^.]*one `db:migrate` run[^.]*number order/i,
    'all pending migrations 0035 onward in one run, in number order',
  );
  assert.match(
    text,
    /Never apply 0040 ahead of a lower-numbered migration/,
    'never 0040 ahead of a lower number',
  );
  assert.match(text, /503/);
  assert.match(text, /relforcerowsecurity/);
  assert.match(text, /prosecdef/);
  assert.match(text, /proconfig/);
  assert.match(text, /has_function_privilege/);
  assert.match(
    text,
    /practical part is not available yet/i,
    'until content exists',
  );
  assert.doesNotMatch(
    text,
    /postgres(ql)?:\/\/[^<'\s]+:[^<'\s]+@/i,
    'no connection string',
  );
});

test('AC26: the section gives the pause and the full removal with the journal when', () => {
  const text = section(
    read('docs/environments.md'),
    /Placement practical migration/,
  );
  const pause = /revoke execute on function ([^;]+) from elzero_api;/.exec(
    text,
  );
  assert.ok(pause, 'a pause line');
  for (const name of functions)
    assert.match(
      pause[1],
      new RegExp(`placement_attempts_private\\.${name}\\(`),
      `pause names ${name}`,
    );
  const recorded = when();
  assert.equal(recorded, 1767139200000, 'journal when');
  assert.ok(
    text.includes(
      `delete from drizzle.__drizzle_migrations where created_at = ${recorded};`,
    ),
    'the migration record',
  );
  assert.match(text, /drop table/i);
});

test('AC19: docs/architecture.md states the v1 streak rule: placement passes count as assessment, lessons never count', () => {
  const streak = section(read('docs/architecture.md'), /^### Daily streak/);
  assert.match(streak, /placement pass[^.]*`?kind assessment`?/i);
  assert.match(streak, /attempt id/i);
  assert.match(
    streak,
    /practical (answers were |part was )?submitted|submitted the practical/i,
  );
  assert.match(streak, /best-effort/i);
  assert.match(
    streak,
    /lessons? never count[^.]*v1|v1[^.]*lessons? never count/i,
  );
  assert.match(streak, /self-report/i);
  assert.match(streak, /#119[^.]*not planned/i);
  assert.doesNotMatch(
    streak,
    /Placement results \(#117\) and verified lesson completions \(#119\) are still waiting/,
    'the old waiting line is gone',
  );
});

test('AC19: docs/architecture.md says the practical part is reviewed by people, never run and never auto-graded', () => {
  const text = section(
    read('docs/architecture.md'),
    /Placement practical review \(#117\)/,
  );
  for (const name of [
    'placement_practical_answers',
    'placement_practical_reviews',
    'practical_audit',
    'record_result',
    'manual_review',
    'placement_pass',
  ])
    assert.ok(text.includes(name), name);
  assert.match(text, /never (run|executed)/i);
  assert.match(text, /never auto-graded|not auto-graded|no automatic grading/i);
  assert.match(text, /met|not met/i);
  assert.match(text, /round\(100/);
  assert.match(text, /72/);
});

test('AC15: README.md names the seven routes and the 409 codes', () => {
  const readme = read('README.md');
  for (const route of routes) assert.ok(readme.includes(route), route);
  for (const name of ['practical_not_open', 'practical_unavailable'])
    assert.ok(readme.includes(name), name);
});
