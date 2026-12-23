import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

// #42 42a-42e: the owner's operations kit. Each document exists, has the
// sections the spec asks for, lists what only the owner can do, and stays on
// free tiers. The uptime workflow ships with manual runs only, reads its
// URLs from repository variables and names no host; the beta report
// template asks for no personal data.
const root = resolve(import.meta.dirname, '../../..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const headings = (text: string) =>
  [...text.matchAll(/^#{2,3} (.+)$/gm)].map((m) => m[1]!.trim());
const section = (text: string, heading: string) => {
  const start = text.search(new RegExp(`^#{2,3} ${heading}\\s*$`, 'm'));
  assert.ok(start >= 0, `section "${heading}"`);
  const rest = text.slice(start + 1);
  const next = rest.search(/^#{2} /m);
  return next < 0 ? rest : rest.slice(0, next);
};

// --- 42a ------------------------------------------------------------------

test('42a: docs/rights-review.md inventories what comes from Elzero and lists the owner questions', () => {
  const doc = read('docs/rights-review.md');
  for (const heading of [
    'What the app shows from Elzero Web School',
    'What the repository stores',
    'Where the name Elzero appears',
    'Certificate wording',
    'YouTube embeds',
    'Course icons',
    'What the app says about itself',
    'Open questions for the owner',
  ])
    assert.ok(headings(doc).includes(heading), heading);
  // What the repository keeps (the picks for 42a, from #9).
  const stores = section(doc, 'What the repository stores');
  for (const phrase of [
    'course titles',
    'links',
    'official YouTube',
    'Elzero Web School',
    'independent',
    'not affiliated',
  ])
    assert.match(stores, new RegExp(phrase, 'i'), phrase);
  const questions = section(doc, 'Open questions for the owner');
  const numbered = questions.match(/^\d+\. /gm) ?? [];
  assert.ok(numbered.length >= 6, `${numbered.length} questions`);
  for (const topic of [
    /name/i,
    /icon/i,
    /YouTube/,
    /certificate/i,
    /permission/i,
  ])
    assert.match(questions, topic);
  // The legal calls are the owner's.
  assert.match(doc, /owner/i);
  assert.match(doc, /lawyer/i);
  // The certificate sentences are quoted exactly.
  assert.ok(
    doc.includes(
      'Unofficial completion certificate, not issued by Elzero Web School.',
    ),
  );
  assert.ok(
    doc.includes('شهادة إكمال غير رسمية، وليست صادرة من أكاديمية الزيرو'),
  );
  assert.match(doc, /official-claims\.test\.ts/);
});

// --- 42b ------------------------------------------------------------------

test('42b: docs/backup-restore.md has RPO/RTO targets, every drill step and the owner-only steps', () => {
  const doc = read('docs/backup-restore.md');
  for (const heading of [
    'Targets',
    'What a backup holds',
    'Make a backup',
    'Run the restore drill',
    'Practice drill on synthetic data',
    'What the drill checks',
    'Owner-only steps',
  ])
    assert.ok(headings(doc).includes(heading), heading);
  assert.match(doc, /\bRPO\b/);
  assert.match(doc, /\bRTO\b/);
  for (const step of [
    'pnpm local:migrate',
    'pnpm local:api-role',
    'pnpm local:seed',
    'node scripts/ops/backup.mjs',
    'node scripts/ops/restore-drill.mjs',
    'pnpm test:local-rls',
    'ELZERO_BACKUP_DATABASE_URL',
    '--reset-local',
  ])
    assert.ok(doc.includes(step), step);
  // Supabase free has no downloadable backups; paying is the owner's call.
  assert.match(doc, /free plan/i);
  assert.match(doc, /PITR|point-in-time/i);
  // The connection string is typed into the shell only.
  assert.match(doc, /never stored|not stored/i);
  assert.doesNotMatch(
    doc,
    /postgres(?:ql)?:\/\/[^<\s`]*:[^<\s`]*@(?!127\.0\.0\.1|localhost)/,
  );
});

test('42b: the scripts exist and are documented as local-only for the drill', () => {
  for (const name of [
    'backup.mjs',
    'restore-drill.mjs',
    'lib.mjs',
    'uptime-check.mjs',
  ])
    assert.ok(existsSync(join(root, 'scripts/ops', name)), name);
  const drill = read('scripts/ops/restore-drill.mjs');
  assert.match(drill, /LOCAL|local only|local-only/i);
});

// --- 42c ------------------------------------------------------------------

test('42c: .github/workflows/uptime.yml runs on workflow_dispatch only and reads URLs from repository variables', () => {
  const yml = read('.github/workflows/uptime.yml');
  const code = yml
    .split('\n')
    .filter((line) => !/^\s*#/.test(line))
    .join('\n');
  const on = code.match(/^on:\n((?: {2}.*\n)+)/m);
  assert.ok(on, 'an on: block');
  assert.deepEqual(
    [...on[1]!.matchAll(/^ {2}([a-z_]+):/gm)].map((m) => m[1]),
    ['workflow_dispatch'],
    'manual runs only',
  );
  assert.doesNotMatch(
    code,
    /\bschedule:|\bcron:/,
    'no schedule until the owner turns it on',
  );
  assert.doesNotMatch(code, /^\s+(?:push|pull_request\w*):/m);
  // Least privilege: read the code, write issues.
  const permissions = code.match(/^permissions:\n((?: {2}.*\n)+)/m);
  assert.ok(permissions);
  assert.deepEqual(
    permissions[1]!
      .trim()
      .split('\n')
      .map((l) => l.trim())
      .sort(),
    ['contents: read', 'issues: write'],
  );
  assert.match(code, /\$\{\{ vars\.UPTIME_API_URL \}\}/);
  assert.match(code, /\$\{\{ vars\.UPTIME_WEB_URL \}\}/);
  assert.doesNotMatch(code, /secrets\./, 'no secret: the URLs are variables');
  assert.doesNotMatch(code, /https?:\/\//, 'no host in the workflow');
  assert.match(code, /node scripts\/ops\/uptime-check\.mjs/);
  assert.match(code, /persist-credentials: false/);
  // One issue, opened or updated, never on a dry run.
  assert.match(code, /dry_run:/);
  assert.match(code, /type: boolean/);
  assert.match(code, /gh issue list/);
  assert.match(code, /gh issue comment/);
  assert.match(code, /gh issue create/);
  assert.match(code, /Uptime check failing/);
  assert.match(
    code,
    /if: .*steps\.check\.outputs\.failed == 'true'.*!inputs\.dry_run/,
  );
  assert.match(code, /GH_TOKEN: \$\{\{ github\.token \}\}/);
  assert.match(code, /timeout-minutes: \d+/);
  // This job holds an issues: write token, so every action is pinned to a
  // full commit SHA (a tag can be moved), with its release tag in a comment.
  const uses = [...code.matchAll(/^\s*(?:-\s+)?uses:\s*(.*)$/gm)].map((m) =>
    m[1]!.trim(),
  );
  assert.ok(uses.length >= 2, 'checkout and setup-node');
  for (const action of uses)
    assert.match(
      action,
      /^[\w.-]+\/[\w.-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/,
      `${action} is pinned to a commit SHA`,
    );
  // Tabs break YAML.
  assert.doesNotMatch(yml, /\t/);
});

test('42c: docs/monitoring.md explains the free limits, the endpoints, each alert and the owner steps', () => {
  const doc = read('docs/monitoring.md');
  for (const heading of [
    'What is checked',
    'Free-tier limits',
    'What each alert means',
    'Turn on the schedule',
    'Owner-only steps',
  ])
    assert.ok(headings(doc).includes(heading), heading);
  for (const fact of [
    '/health/db',
    '750',
    '500 MB',
    'UPTIME_API_URL',
    'UPTIME_WEB_URL',
    'workflow_dispatch',
    'Hobby',
    'rate_limited',
    'unavailable',
  ])
    assert.ok(doc.includes(fact), fact);
  assert.match(doc, /paused? after (?:a week|7 days|seven days)/i);
  assert.match(doc, /instance hours/i);
});

test('42c: README and the architecture notes name /health/db as the second public route', () => {
  assert.match(read('README.md'), /\/health\/db/);
  assert.match(read('docs/architecture.md'), /`\/health\/db`/);
});

// --- 42d ------------------------------------------------------------------

test('42d: docs/cost-guard.md has a checklist row per provider and stays on free tiers', () => {
  const doc = read('docs/cost-guard.md');
  for (const provider of ['Vercel', 'Render', 'Supabase', 'GitHub'])
    assert.match(doc, new RegExp(`^\\| ${provider}\\b`, 'm'), provider);
  assert.match(doc, /free/i);
  assert.match(doc, /\bcard\b/i);
  assert.match(doc, /Spend Cap/);
  assert.match(doc, /\[ \]/, 'a checklist');
  assert.ok(headings(doc).includes('Owner checklist'));
});

// --- 42e ------------------------------------------------------------------

test('42e: docs/beta.md says who, what to test, how to report and when the beta ends', () => {
  const doc = read('docs/beta.md');
  for (const heading of [
    'Who',
    'What to test',
    'How to report',
    'Exit criteria',
    'Owner-only steps',
  ])
    assert.ok(headings(doc).includes(heading), heading);
  assert.match(doc, /beta-report\.md/);
  assert.match(doc, /invite list/i);
  assert.match(doc, /Beta label/i, 'the in-app label is the owner’s call');
});

test('42e: the beta issue template asks for no personal data', () => {
  const template = read('.github/ISSUE_TEMPLATE/beta-report.md');
  const front = template.match(/^---\n([\s\S]*?)\n---\n/);
  assert.ok(front, 'front matter');
  assert.match(front[1]!, /^name: /m);
  assert.match(front[1]!, /^about: /m);
  assert.match(front[1]!, /^title: /m);
  const body = template.slice(front[0].length);
  // The fields it asks for.
  const fields = [...body.matchAll(/^#{2,3} (.+)$/gm)].map((m) => m[1]!);
  assert.ok(fields.length >= 4, fields.join(', '));
  for (const field of fields)
    assert.doesNotMatch(
      field,
      /\b(?:e-?mail|phone|name|address|account|user ?id|password|token|login|location|age|birth\w*)\b/i,
      field,
    );
  // It tells testers what to leave out.
  assert.match(body, /do not|don’t|don't/i);
  for (const word of ['email', 'password', 'token'])
    assert.match(body, new RegExp(word, 'i'), word);
  assert.doesNotMatch(template, /assignees:\s*\S/);
});
