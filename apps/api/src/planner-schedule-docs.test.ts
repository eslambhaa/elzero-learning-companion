import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// #84 part 84c, Part A (spec .abdy/jobs/84c/spec.md A18, A19, A30, A31):
// README.md names the five routes, docs/architecture.md has the subsection
// "Week plan, review schedule and milestone badges (#84c)", and
// docs/environments.md has a "Planner schedule migration" section after the
// last migration section. This reads the source, as code-drafts-docs.test.ts
// does.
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
const saveReview =
  'planner_private.save_review(uuid, text, integer, integer, date, date)';
const recordMilestones =
  'planner_private.record_milestones(uuid, integer[], text)';
const routes = [
  'GET /v1/habits/week',
  'PUT /v1/habits/week-plan',
  'GET /v1/habits/review-schedule',
  'POST /v1/habits/review-schedule/:lessonKey',
  'GET /v1/rewards/milestones',
];
const when = () =>
  (
    JSON.parse(read('packages/database/migrations/meta/_journal.json')) as {
      entries: { tag: string; when: number }[];
    }
  ).entries.find((e) => e.tag === '0038_planner_schedule')?.when;

test('#84c A30 A31: docs/environments.md has a "Planner schedule migration" section after the content removal one', () => {
  const headings = read('docs/environments.md')
    .split('\n')
    .filter((line) => /^#{1,6} /.test(line));
  const mine = headings.findIndex((line) =>
    /^### Planner schedule migration\s*$/.test(line),
  );
  const removal = headings.findIndex((line) =>
    /^### Content removal migration\s*$/.test(line),
  );
  assert.ok(mine >= 0, 'Planner schedule migration heading');
  assert.ok(removal >= 0 && mine > removal, 'after the 0035 section');
  const migrations = headings
    .map((line, i) => [line, i] as const)
    .filter(([line]) => /^### .* migration\s*$/.test(line));
  assert.ok(
    migrations.every(
      ([line, i]) =>
        i <= mine ||
        /showcase|placement practical|code drafts script|assignment results|public sequence grants|code submissions|placement draw|placement english|placement projects/i.test(
          line,
        ),
    ),
    'the last migration section (0039 to 0047 may follow)',
  );
});

test('#84c A30 A31: the section names 0038, its three tables and functions, the deploy window, the owner steps and the checks', () => {
  const text = section(
    read('docs/environments.md'),
    /Planner schedule migration/,
  );
  for (const name of [
    '0038_planner_schedule',
    'public.study_week_plans',
    'public.lesson_review_schedule',
    'public.learner_milestones',
    'planner_private',
    'save_review',
    'record_milestones',
    'lesson_notes_review_cleared',
    'elzero_api',
    'db:migrate',
    'MIGRATION_DATABASE_URL',
    'verify:staging',
    'git pull',
    'GET /v1/progress',
  ])
    assert.ok(text.includes(name), name);
  assert.match(text, /503/, 'the new routes answer 503 until applied');
  assert.match(
    text,
    /wait[^.]*(both )?deploys?[^.]*live|live[^.]*then apply/i,
    'merge, wait for both deploys, then apply',
  );
  assert.match(
    text,
    /0035 onward together, in one `db:migrate` run[^.]*number order/,
    'all pending migrations go in one run, in number order',
  );
  assert.match(
    text,
    /Never apply 0038 ahead of a lower-numbered migration/,
    'never 0038 ahead of a lower number',
  );
  assert.doesNotMatch(text, /apply 0038 soon/, 'no "apply soon" wording');
  assert.match(text, /relforcerowsecurity/);
  assert.match(text, /prosecdef/);
  assert.match(text, /proconfig/);
  assert.match(text, /has_function_privilege/);
  assert.match(text, /has_table_privilege/);
  assert.doesNotMatch(
    text,
    /postgres(ql)?:\/\/[^<'\s]+:[^<'\s]+@/i,
    'no connection string',
  );
});

test('#84c A30 A31: the section gives both pause lines, the restore and the full removal with the journal when', () => {
  const text = section(
    read('docs/environments.md'),
    /Planner schedule migration/,
  );
  assert.ok(
    text.includes(
      `revoke execute on function ${saveReview}, ${recordMilestones} from elzero_api;`,
    ),
    'pause: functions',
  );
  assert.ok(
    text.includes(
      'revoke insert, update, delete on public.study_week_plans from authenticated;',
    ),
    'pause: week plan writes',
  );
  assert.ok(
    text.includes(
      `grant execute on function ${saveReview}, ${recordMilestones} to elzero_api;`,
    ),
    'restore: functions',
  );
  assert.ok(
    text.includes(
      'grant insert, update, delete on public.study_week_plans to authenticated;',
    ),
    'restore: week plan writes',
  );
  assert.match(
    text,
    /db:migrate[^.]*(skips|will not|does not)/i,
    'why the grant is manual',
  );
  const recorded = when();
  assert.equal(recorded, 1766966400000, 'journal when');
  assert.ok(
    text.includes(
      `delete from drizzle.__drizzle_migrations where created_at = ${recorded};`,
    ),
    'the migration record',
  );
  for (const line of [
    'drop trigger lesson_notes_review_cleared on public.lesson_notes;',
    'drop schema planner_private cascade;',
    'drop function public.learner_milestones_guard();',
  ])
    assert.ok(text.includes(line), line);
  assert.match(text, /drop table public\.lesson_review_schedule/);
  assert.match(text, /notes|flags/i, 'what stays');
});

test('#84c A18 A31: README.md names the five routes', () => {
  const readme = read('README.md');
  for (const route of routes) assert.ok(readme.includes(route), route);
  assert.match(readme, /review_changed/);
  assert.match(readme, /review_not_flagged/);
});

test('#84c A19 A31: docs/architecture.md has the #84c subsection with the tables, RLS models, trigger, week, steps and badges', () => {
  const text = section(
    read('docs/architecture.md'),
    /Week plan, review schedule and milestone badges \(#84c\)/,
  );
  for (const name of [
    'study_week_plans',
    'lesson_review_schedule',
    'learner_milestones',
    'planner_private',
    'elzero_api',
    'lesson_notes_review_cleared',
  ])
    assert.ok(text.includes(name), name);
  for (const route of routes)
    assert.ok(text.includes(route.split(' ')[1]), route);
  assert.match(text, /Sunday/, 'the week starts on Sunday');
  assert.match(text, /carr(y|ied)[- ]over|carry/i, 'the computed carry-over');
  assert.match(text, /1, 3, 7, 14(,)? (and|then) 30/, 'the review steps');
  assert.match(text, /once/i, 'milestones recorded once');
  assert.match(text, /0 XP|no XP/i);
  assert.match(
    text,
    /longest/i,
    'the 7-day badge is derived from the longest run',
  );
  assert.match(
    text,
    /no existing (contract|route)[^.]*chang|contracts? (do|does) not change|unchanged/i,
    'no existing contract changed',
  );
  assert.match(text, /mark(s|ed)? (them )?complete/i, 'honest wording');
});
