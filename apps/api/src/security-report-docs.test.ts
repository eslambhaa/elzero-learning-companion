import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

// #112 112e and #42 42f. docs/security-report.md has one row per item of
// the #112 list (1 to 27) with a known status, every test file it names
// exists and holds the quoted test names, the N/A items carry reasons, and
// the report holds no key-shaped value. The full-history scan workflow runs
// only by hand and prints commit, file and rule only. docs/release-gate.md
// has the spec's rows, and each links an existing document or an issue.
const root = resolve(import.meta.dirname, '../../..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const report = read('docs/security-report.md');
const gate = read('docs/release-gate.md');

const cellsOf = (line: string) =>
  line
    .split('|')
    .slice(1, -1)
    .map((cell) => cell.trim());
const tableRows = (text: string) =>
  text
    .split('\n')
    .filter((line) => /^\| \d+ +\|/.test(line))
    .map(cellsOf);
const sectionOf = (text: string, heading: string) => {
  const start = text.search(new RegExp(`^## ${heading}\\s*$`, 'm'));
  assert.ok(start >= 0, `section "${heading}"`);
  const rest = text.slice(start + 1);
  const next = rest.search(/^## /m);
  return next < 0 ? rest : rest.slice(0, next);
};

// The report's item table: the first table whose rows have five cells.
const items = tableRows(sectionOf(report, 'Item status')).map(
  ([number, item, status, evidence, residual]) => {
    assert.ok(residual !== undefined, `item ${number} has five cells`);
    return { number: Number(number), item, status, evidence, residual };
  },
);
const statuses = new Set(['fixed', 'in place', 'partial', 'N/A', 'owner']);

test('112e: the report has one row per item, 1 to 27, with a known status', () => {
  assert.deepEqual(
    items.map((row) => row.number),
    Array.from({ length: 27 }, (_, i) => i + 1),
  );
  for (const row of items) {
    assert.ok(statuses.has(row.status), `item ${row.number}: ${row.status}`);
    assert.ok(row.item.length > 3, `item ${row.number} is named`);
    assert.ok(row.evidence.length > 20, `item ${row.number} has evidence`);
    assert.ok(row.residual.length > 3, `item ${row.number} has residual risk`);
  }
});

test('112e: N/A items are 5, 17, 18 and 19, each with a reason', () => {
  assert.deepEqual(
    items.filter((row) => row.status === 'N/A').map((row) => row.number),
    [5, 17, 18, 19],
  );
  const reasons = sectionOf(report, 'Not applicable items');
  for (const [number, topic] of [
    [5, /Supabase Auth/],
    [17, /Supabase Auth/],
    [18, /file/],
    [19, /sold|price/i],
  ] as const) {
    const line = reasons
      .split('\n')
      .find((l) => l.startsWith(`- **${number}, `));
    assert.ok(line, `reason for item ${number}`);
    assert.match(line, topic, `item ${number}`);
  }
  // Key rotation is the owner's.
  assert.equal(items.find((row) => row.number === 25)?.status, 'owner');
});

const testFile =
  /`((?:apps|packages)\/[^`\s]+\.test\.tsx?|e2e\/[^`\s]+\.spec\.ts)`/g;

test('112e: every test file the report names exists and holds the quoted names', () => {
  let files = 0;
  let names = 0;
  // Every test file named anywhere in the report exists.
  for (const [, file] of report.matchAll(testFile)) {
    assert.ok(existsSync(join(root, file!)), `${file} exists`);
    files++;
  }
  // In the item table, the quoted names after a file are in that file.
  for (const row of items) {
    const parts = row.evidence.split(testFile);
    // split with one capture group: text, file, text, file, text, ...
    for (let i = 1; i < parts.length; i += 2) {
      const file = parts[i]!;
      const after = parts[i + 1] ?? '';
      const source = read(file);
      for (const [, name] of after.matchAll(/"([^"]+)"/g)) {
        assert.ok(
          source.includes(name!),
          `item ${row.number}: ${file} holds "${name}"`,
        );
        names++;
      }
    }
  }
  assert.ok(files >= 30, `${files} test file mentions`);
  assert.ok(names >= 30, `${names} quoted test names`);
  // Every fixed or in-place item names at least one test or the CI step.
  for (const row of items.filter(
    (r) => r.status === 'fixed' || r.status === 'in place',
  )) {
    if (row.number === 22) continue; // a one-off check, said in its row
    assert.match(
      row.evidence,
      /\.test\.tsx?`|\.spec\.ts`|This report/,
      `item ${row.number} names a test`,
    );
  }
});

test('112e: the report names the zod exception, the report-only CSP, the history scan and the owner-only steps', () => {
  assert.match(report, /GHSA-mrhx-c7xc-m3w5/);
  assert.match(report, /zod 4 upgrade/);
  assert.match(report, /report-only/i);
  assert.ok(
    headingsOf(report).includes(
      'Switching the policy to enforcing (after a live check)',
    ),
  );
  const scan = sectionOf(report, 'History scan \\(item 24\\)');
  for (const phrase of [
    '.github/workflows/history-scan.yml',
    'workflow_dispatch',
    'commit, file and rule only',
    'no key to rotate',
    'gitleaks-historical.ignore',
  ])
    assert.ok(scan.includes(phrase), phrase);
  const owner = sectionOf(report, 'Owner-only steps');
  const steps = owner.match(/^\d+\. /gm) ?? [];
  assert.ok(steps.length >= 6, `${steps.length} owner steps`);
  for (const topic of [
    /rotate/,
    /Supabase Auth/,
    /branch protection/,
    /Dependabot/,
    /enforcing/,
    /Sign off/,
  ])
    assert.match(owner, topic);
  assert.match(sectionOf(report, 'Grading boundary \\(#20, #125\\)'), /#20/);
  assert.match(sectionOf(report, 'Sign-off'), /Owner sign-off/);
});

test('112e: the report holds no key-shaped value', () => {
  for (const doc of [report, gate])
    assert.doesNotMatch(
      doc,
      /eyJ[A-Za-z0-9_-]{10,}\.|sb_(?:secret|publishable)_[A-Za-z0-9]|\bsk_(?:live|test)_[A-Za-z0-9]|\b(?:AKIA|ASIA)[0-9A-Z]{16}\b|-----BEGIN [A-Z ]*PRIVATE KEY|\bgh[pousr]_[A-Za-z0-9]{20,}|postgres(?:ql)?:\/\/[^\s<`]+:[^\s<`]+@/,
    );
});

test('112e: the history scan workflow runs only by hand and never prints a value', () => {
  const yml = read('.github/workflows/history-scan.yml');
  const on = /^on:\n((?: {2}.*\n)+)/m.exec(yml)?.[1] ?? '';
  assert.equal(on.trim(), 'workflow_dispatch:');
  assert.match(yml, /^permissions:\n {2}contents: read\n(?! )/m);
  // Same release and checksum as the CI secret-scan job.
  const ci = read('.github/workflows/ci.yml');
  for (const pin of [
    /gitleaks_8\.30\.1_linux_x64\.tar\.gz/,
    /551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb/,
  ]) {
    assert.match(yml, pin);
    assert.match(ci, pin);
  }
  // Every branch, whole history, values redacted, into a file.
  assert.match(yml, /'\+refs\/heads\/\*:refs\/heads\/\*'/);
  assert.match(yml, /--log-opts='--all --full-history /);
  assert.match(yml, /--redact=100/);
  assert.match(yml, /--report-path="\$scan_dir\/report\.json"/);
  assert.match(yml, /trap 'rm -rf -- "\$scan_dir"' EXIT/);
  // The summary takes commit, file and rule only, never Secret or Match.
  assert.doesNotMatch(yml, /\.Secret\b|\.Match\b|\.Line\b/);
  assert.doesNotMatch(yml, /cat report\.json|upload-artifact/);
  assert.match(yml, /\.Commit/);
  assert.match(yml, /\.File \| gsub/);
  assert.match(yml, /\.RuleID \| gsub/);
  // The scanner's own output never reaches the log.
  assert.match(yml, /history\.git >\/dev\/null 2>&1/);
  // It reads the reviewed list and never writes to it.
  assert.doesNotMatch(
    yml,
    /[>|]\s*\S*gitleaks-historical\.ignore|--gitleaks-ignore-path/,
  );
});

test('112e: the CI audit step stays, with only the zod advisory ignored', () => {
  const ci = read('.github/workflows/ci.yml');
  assert.match(ci, /- run: pnpm audit --prod --audit-level high\n/);
  const workspace = read('pnpm-workspace.yaml');
  const ignore = /^audit:\n {2}ignore:\n((?: {4}- .*\n)+)/m.exec(workspace);
  assert.ok(ignore, 'audit.ignore list');
  assert.deepEqual(
    ignore[1]!
      .trim()
      .split('\n')
      .map((line) => line.trim()),
    ['- GHSA-mrhx-c7xc-m3w5'],
  );
});

// --- 42f ------------------------------------------------------------------

function headingsOf(text: string) {
  return [...text.matchAll(/^#{1,6} (.+)$/gm)].map((m) => m[1]!.trim());
}
// GitHub's heading anchors: lower case, punctuation dropped, spaces to dashes.
const slug = (heading: string) =>
  heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N} _-]/gu, '')
    .replace(/ /g, '-');

const gateRows = tableRows(sectionOf(gate, 'Checklist')).map(
  ([number, name, where, state, done]) => {
    assert.ok(done !== undefined, `row ${number} has five cells`);
    return { number: Number(number), name, where, state };
  },
);

test('42f: the release gate has the spec rows, in order, ending with the owner sign-off', () => {
  const expected = [
    /acceptance map has no blocking GAP/,
    /#112 security report is signed/,
    /#41 content is published and reviewed/,
    /Migrations 0035 to 0043 are applied in one `db:migrate` run, in number order/,
    /restore drill is done on staging data/,
    /uptime schedule is on/,
    /rights review is answered/,
    /beta exit criteria are met/,
    /Deploy order: the web first/,
    /CSP is switched to enforcing after a live check/,
    /repository is back to private/,
    /owner signs off/,
  ];
  assert.deepEqual(
    gateRows.map((row) => row.number),
    expected.map((_, i) => i + 1),
  );
  expected.forEach((pattern, i) => assert.match(gateRows[i]!.name, pattern));
  assert.match(sectionOf(gate, 'Sign-off'), /Owner sign-off \(name and date\)/);
});

test('42f: every row links an existing document or names an issue', () => {
  for (const row of gateRows) {
    const links = [...row.where.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]!);
    const issues = row.where.match(/#\d+/g) ?? [];
    assert.ok(
      links.length > 0 || issues.length > 0,
      `row ${row.number} links a document or an issue`,
    );
  }
  // Every link in the file resolves, anchors included.
  let count = 0;
  for (const [, target] of gate.matchAll(/\]\(([^)\s]+)\)/g)) {
    assert.doesNotMatch(target!, /^[a-z]+:/i, `${target} is a repository link`);
    const [file, anchor] = target!.split('#') as [string, string?];
    const path = join(root, 'docs', file);
    assert.ok(existsSync(path), `${target}: ${file} exists`);
    if (anchor)
      assert.ok(
        headingsOf(readFileSync(path, 'utf8')).map(slug).includes(anchor),
        `${target}: #${anchor} is a heading`,
      );
    count++;
  }
  assert.ok(count >= 11, `${count} links`);
});

test('42f: the migration row covers every migration from 0035 to the newest', () => {
  const dir = join(root, 'packages/database/migrations');
  const numbers = readdirSync(dir)
    .map((name) => /^(\d{4})_.+\.sql$/.exec(name)?.[1])
    .filter((n): n is string => n !== undefined)
    .sort();
  const newest = numbers.at(-1)!;
  const row = gateRows[3]!;
  assert.match(row.name, new RegExp(`0035 to ${newest}\\b`));
  assert.match(row.state, new RegExp(`\\b0035 to ${newest}\\b`));
  // The order rule from the final-approval log.
  assert.match(row.state, /one `?db:migrate`?|Run the Step 2 command once/);
  assert.match(row.state, /Never apply one ahead of a lower number/);
});
