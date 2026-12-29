import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// #124 Part A (spec .abdy/jobs/124/spec.md A19, A20, A26, A31): README.md
// names the ten routes, docs/architecture.md has the subsection "Project
// showcase and moderation (#124)", and docs/environments.md has a "Project
// showcase migration" section appended after the last migration section.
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
  'GET /v1/community/showcase',
  'GET /v1/community/showcase/mine',
  'POST /v1/community/showcase',
  'DELETE /v1/community/showcase/:id',
  'POST /v1/community/showcase/:id/report',
  'GET /v1/admin/moderation/queue',
  'POST /v1/admin/moderation/reports/:id',
  'GET /v1/admin/moderation/holds',
  'POST /v1/admin/moderation/entries/:id/restore',
  'POST /v1/admin/moderation/suspensions/lift',
];
const granted = [
  'showcase_list',
  'showcase_mine',
  'showcase_publish',
  'showcase_unpublish',
  'report_showcase_entry',
  'suspended',
  'moderation_queue',
  'moderate',
  'moderation_holds',
  'restore_entry',
  'lift_suspension',
];
const when = () =>
  (
    JSON.parse(read('packages/database/migrations/meta/_journal.json')) as {
      entries: { tag: string; when: number }[];
    }
  ).entries.find((e) => e.tag === '0039_project_showcase')?.when;

test('#124 A26 A31: docs/environments.md has a "Project showcase migration" section after every other migration section but 0040', () => {
  const headings = read('docs/environments.md')
    .split('\n')
    .filter((line) => /^#{1,6} /.test(line));
  const mine = headings.findIndex((line) =>
    /^### Project showcase migration\s*$/.test(line),
  );
  assert.ok(mine >= 0, 'heading');
  const migrations = headings
    .map((line, i) => [line, i] as const)
    .filter(([line]) => /^### .* migration\s*$/.test(line));
  assert.ok(
    migrations.every(
      ([line, i]) =>
        i <= mine ||
        /placement practical|code drafts script|assignment results|public sequence grants|code submissions|placement draw|placement english|placement projects/i.test(
          line,
        ),
    ),
    'the last migration section (0040 to 0047 may follow)',
  );
});

test('#124 A26 A31: the section names what 0039 changes, the deploy window, the owner steps, the moderator grant and the checks', () => {
  const text = section(
    read('docs/environments.md'),
    /Project showcase migration/,
  );
  for (const name of [
    '0039_project_showcase',
    'community_private.showcase_entries',
    'community_private.showcase_removals',
    'community_private.suspensions',
    'community_private.moderation_actions',
    'public.reports',
    'is_member',
    'leaderboard_for',
    'GET /v1/community',
    'db:migrate',
    'MIGRATION_DATABASE_URL',
    'verify:staging',
    '/admin/roles',
    'operator_set_role',
    'moderator',
    'elzero_api',
  ])
    assert.ok(text.includes(name), name);
  assert.match(text, /503/);
  assert.match(text, /wait[^.]*(both )?deploys?[^.]*live|live[^.]*then apply/i);
  assert.match(
    text,
    /0035 onward together, in one `db:migrate` run[^.]*number order/,
    'all pending migrations go in one run, in number order',
  );
  assert.match(
    text,
    /Never apply 0039 ahead of a lower-numbered migration/,
    'never 0039 ahead of a lower number',
  );
  assert.match(text, /showcase_holds/);
  assert.match(text, /showcase_report_items/);
  assert.match(text, /showcase_on_hold/);
  assert.match(text, /relforcerowsecurity/);
  assert.match(text, /prosecdef/);
  assert.match(text, /proconfig/);
  assert.match(text, /has_function_privilege/);
  assert.match(
    text,
    /update[^.]*delete|append-only/i,
    'the log refuses update and delete',
  );
  assert.doesNotMatch(
    text,
    /postgres(ql)?:\/\/[^<'\s]+:[^<'\s]+@/i,
    'no connection string',
  );
});

test('#124 A26 A31: the section gives the pause, the suspension clear and the full removal with the journal when', () => {
  const text = section(
    read('docs/environments.md'),
    /Project showcase migration/,
  );
  const pause = /revoke execute on function ([^;]+) from elzero_api;/.exec(
    text,
  );
  assert.ok(pause, 'a pause line');
  for (const name of granted)
    assert.match(
      pause[1],
      new RegExp(`community_private\\.${name}\\(`),
      `pause names ${name}`,
    );
  assert.ok(
    text.includes('delete from community_private.suspensions;'),
    'lift every suspension',
  );
  assert.ok(
    text.includes(
      "delete from public.reports where target_kind = 'showcase_entry'",
    ),
    'showcase reports go before the checks are restored',
  );
  assert.match(text, /reports_open_showcase/);
  const recorded = when();
  assert.equal(recorded, 1767052800000, 'journal when');
  assert.ok(
    text.includes(
      `delete from drizzle.__drizzle_migrations where created_at = ${recorded};`,
    ),
    'the migration record',
  );
  assert.match(text, /create or replace/i, 'restore the 0023 bodies');
});

test('#124 A19 A31: README.md names the ten routes and says the reporter is never shown', () => {
  const readme = read('README.md');
  for (const route of routes) assert.ok(readme.includes(route), route);
  assert.match(readme, /reporter[^.]*never|never[^.]*reporter/i);
  for (const code of [
    'community_suspended',
    'moderation_forbidden',
    'showcase_not_eligible',
    'showcase_on_hold',
  ])
    assert.ok(readme.includes(code), code);
  assert.match(
    readme,
    /DELETE \/v1\/community\/showcase\/:id` answers `204`[^;]*suspended/,
    'unpublish works while suspended',
  );
});

test('#124 A20 A31: docs/architecture.md has the #124 subsection with the tables, rules, actions and the audit-feed note', () => {
  const text = section(
    read('docs/architecture.md'),
    /Project showcase and moderation \(#124\)/,
  );
  for (const name of [
    'showcase_entries',
    'showcase_removals',
    'suspensions',
    'moderation_actions',
    'community_private',
    'is_member',
    'moderator',
    'audit_feed',
  ])
    assert.ok(text.includes(name), name);
  for (const action of [
    'dismiss',
    'hide',
    'remove',
    'suspend',
    'restore',
    'lift',
  ])
    assert.match(text, new RegExp(`\\b${action}`, 'i'), action);
  assert.match(text, /pass/i, 'the passed-project rule');
  assert.match(text, /unpublish/i);
  assert.match(text, /append-only/i);
  assert.match(
    text,
    /reporter[^.]*never|never[^.]*reporter/i,
    'the reporter is never returned',
  );
  assert.match(text, /automatic/i, 'nothing is automatic');
});
