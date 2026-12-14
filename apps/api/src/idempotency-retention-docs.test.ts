import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// #101 AC25: README, docs/architecture.md and docs/environments.md state
// that a stored idempotency key is honoured for 24 hours, that the server
// keeps at most the newest 100 per learner, and what an expired or evicted
// key does (lessons: the same body; assignments: a new attempt).
// docs/environments.md has a section for migration 0031 after "Audit ids
// migration" with the owner steps, the checks and the down path.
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
// The one paragraph that starts with the given text.
function paragraph(markdown: string, start: string) {
  const found = markdown
    .split(/\n\s*\n/)
    .filter((block) => block.trimStart().startsWith(start));
  assert.equal(found.length, 1, `one paragraph starting ${start}`);
  return found[0];
}
const retention = (text: string, where: string) => {
  assert.match(text, /\b24 hours\b/, `${where}: 24 hours`);
  assert.match(text, /\b100\b/, `${where}: 100 keys`);
  assert.match(text, /expired or evicted key/i, `${where}: expired key`);
};

test('AC25: README states the retention rule on both write routes', () => {
  const readme = read('README.md');
  const lessons = paragraph(readme, '`PUT /v1/lessons/:id/progress`');
  retention(lessons, 'lesson progress');
  assert.match(
    lessons,
    /expired or evicted key[^.]*same body/i,
    'lessons: an expired key returns the same body',
  );
  const submissions = paragraph(readme, '`POST /v1/submissions`');
  retention(submissions, 'submissions');
  assert.match(
    submissions,
    /expired or evicted key records a new attempt/i,
    'submissions: an expired key records a new attempt',
  );
});

test('AC25: docs/architecture.md states the rule for both recorders and no longer calls it pending', () => {
  const architecture = read('docs/architecture.md');
  assert.ok(
    !architecture.includes(
      'Retention or a cap for idempotency keys is a pending follow-up.',
    ),
    'the pending follow-up line is replaced',
  );
  assert.doesNotMatch(
    architecture,
    /idempotency keys is a pending follow-up/i,
    'retention is not pending',
  );
  for (const [start, where] of [
    [
      'Writes go only through two `security definer` functions in the unexposed `lesson_progress_private` schema',
      'lesson progress',
    ],
    [
      '`public.assignment_submissions` keeps one row per attempt',
      'submissions',
    ],
  ]) {
    const text = paragraph(architecture, start);
    assert.match(text, /\b24 (hours|h)\b/, `${where}: 24 hours`);
    assert.match(text, /\b100\b/, `${where}: 100 keys`);
  }
  // The rate-limit paragraph now points to the rule instead.
  assert.match(
    paragraph(
      architecture,
      'Write admission is limited per API process and per learner',
    ),
    /idempotency key/i,
    'limits: points to the key rule',
  );
});

test('AC25: docs/environments.md has the 0031 section after "Audit ids migration" with owner steps, checks and down path', () => {
  const environments = read('docs/environments.md');
  const headings = environments
    .split('\n')
    .filter((line) => /^#{1,6} /.test(line));
  const audit = headings.findIndex((line) => /Audit ids migration/i.test(line));
  const mine = headings.findIndex((line) =>
    /^### Idempotency key retention migration\s*$/.test(line),
  );
  assert.ok(audit >= 0, 'Audit ids migration heading');
  assert.ok(mine >= 0, 'Idempotency key retention migration heading');
  assert.equal(mine, audit + 1, 'right after Audit ids migration');
  const text = section(environments, /Idempotency key retention migration/);
  assert.ok(text.includes('0031_idempotency_key_retention'), 'migration tag');
  assert.match(text, /\b24 (hours|h)\b/, '24 hours');
  assert.match(text, /\b100\b/, '100 keys');
  assert.ok(text.includes('lesson_progress_private.idempotency_keys'));
  assert.ok(text.includes('assignment_private.idempotency_keys'));
  assert.ok(text.includes('db:migrate'), 'owner migrate step');
  assert.ok(text.includes('MIGRATION_DATABASE_URL'), 'owner connection');
  assert.match(text, /having count\(\*\) > 100/, 'cap check');
  assert.match(text, /has_function_privilege/, 'ACL check');
  const when = (
    JSON.parse(read('packages/database/migrations/meta/_journal.json')) as {
      entries: { tag: string; when: number }[];
    }
  ).entries.find((e) => e.tag === '0031_idempotency_key_retention')?.when;
  assert.ok(when, 'journal entry for 0031');
  assert.ok(
    text.includes(
      `delete from drizzle.__drizzle_migrations where created_at = ${when}`,
    ),
    'down path',
  );
  assert.match(text, /record_completion/);
  assert.match(text, /record_submission/);
  assert.match(text, /no deploy window/i, 'no deploy window');
});
