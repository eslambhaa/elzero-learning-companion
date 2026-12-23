import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

// #40 (40a): docs/acceptance-map.md maps every acceptance criterion of the
// PRD (AC-01 to AC-28) to the tests that prove it, or to a GAP with the open
// issue that holds the missing part. This test keeps the map honest: every
// AC id of the PRD has exactly one row, every evidence file exists and holds
// the quoted test name, and every partial or GAP row names an open issue.
const root = new URL('../../../', import.meta.url);
const read = (relative: string) =>
  readFileSync(new URL(relative, root), 'utf8');
const map = read('docs/acceptance-map.md');
const prd = read('Elzero Learning Companion - PRD v1.2.md');
// Issues still open while the release is prepared (.abdy final-approval
// scope, Dec 22): a GAP may only point at one of these.
const openIssues = new Set([
  40, 41, 42, 81, 84, 112, 117, 119, 123, 124, 125, 176, 179, 183, 187,
]);

type Row = { id: string; evidence: string; status: string };
const rows: Row[] = map
  .split('\n')
  .filter((line) => /^\| AC-\d\d \|/.test(line))
  .map((line) => {
    const cells = line
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim());
    assert.equal(cells.length, 4, `four cells: ${line.slice(0, 20)}`);
    return { id: cells[0], evidence: cells[2], status: cells[3] };
  });

test('40a: every AC id of the PRD has exactly one row, in order', () => {
  const ids = [...new Set(prd.match(/AC-\d\d/g) ?? [])].sort();
  assert.equal(ids.length, 28);
  assert.deepEqual(
    rows.map((row) => row.id),
    ids,
  );
});

test('40a: every evidence file exists and holds the quoted test name', () => {
  let count = 0;
  for (const row of rows) {
    const items = row.evidence.split('<br>').map((item) => item.trim());
    assert.ok(items.length > 0 && items[0] !== '', `${row.id} has evidence`);
    for (const item of items) {
      // A unit or integration test (`.test.ts`), or, from #40 round 3, an
      // E2E journey or check of the Playwright job (`.spec.ts` under e2e/).
      const match = /^`((?:e2e\/[^`]+\.spec|[^`]+\.test)\.ts)` — "(.+)"$/.exec(
        item,
      );
      assert.ok(match, `${row.id}: "${item}" is \`file\` — "name"`);
      const [, file, name] = match;
      assert.ok(existsSync(new URL(file, root)), `${row.id}: ${file} exists`);
      assert.ok(
        read(file).includes(name),
        `${row.id}: ${file} holds "${name}"`,
      );
      count++;
    }
  }
  assert.ok(count >= 56, `${count} evidence items`);
});

test('40a: a status is covered, or partial / GAP naming an open issue', () => {
  for (const row of rows) {
    if (row.status === 'covered') continue;
    const match = /^(partial — )?GAP #(\d+): \S/.exec(row.status);
    assert.ok(match, `${row.id}: "${row.status}"`);
    assert.ok(
      openIssues.has(Number(match[2])),
      `${row.id}: #${match[2]} is an open issue`,
    );
  }
  const gaps = rows.filter((row) => row.status !== 'covered');
  assert.ok(gaps.length < rows.length / 2, 'most criteria are covered');
});

test('40 round 3: the E2E journeys back their criteria, and an e2e/ file is a spec', () => {
  const e2e = rows.filter((row) => row.evidence.includes('`e2e/'));
  for (const id of ['AC-01', 'AC-03', 'AC-12', 'AC-17', 'AC-27'])
    assert.ok(
      e2e.some((row) => row.id === id),
      `${id} names an E2E journey`,
    );
  for (const row of e2e)
    for (const [, file] of row.evidence.matchAll(/`(e2e\/[^`]+)`/g))
      assert.match(file, /^e2e\/(journeys|a11y)\/[a-z0-9-]+\.spec\.ts$/);
  // A browser journey proves its criterion only with a real test in it:
  // the not-seedable fixme journeys are never evidence.
  assert.ok(!e2e.some((row) => row.evidence.includes('not-seedable')));
});

test('40a: AC-16 points at the deletion procedure, which exists', () => {
  const row = rows.find((r) => r.id === 'AC-16');
  assert.match(row?.status ?? '', /docs\/account-deletion\.md/);
  const doc = read('docs/account-deletion.md');
  assert.match(doc, /^# Account deletion$/m);
  assert.match(doc, /Email the site owner to delete your account\./);
  assert.match(doc, /on delete cascade/);
  assert.match(doc, /on delete restrict/);
  assert.match(doc, /certificate_not_found/);
});
