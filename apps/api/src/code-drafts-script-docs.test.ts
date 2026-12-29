import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// #125 part 125a (spec .abdy/jobs/125/spec.md §2.4, AC12, AC22): the
// "Code drafts script migration" section of docs/environments.md (last
// migration section; 0041 with every pending migration from 0035 in one
// db:migrate run, in number order; the checks; the pause and the removal),
// docs/architecture.md on JavaScript checks, and the API boundary: no API
// source runs, imports or evaluates learner code.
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
const signature =
  'code_drafts_private.save_draft(uuid, text, text, text, text, integer)';
const when = () =>
  (
    JSON.parse(read('packages/database/migrations/meta/_journal.json')) as {
      entries: { tag: string; when: number }[];
    }
  ).entries.find((e) => e.tag === '0041_code_drafts_script')?.when;

test('AC12: docs/environments.md has a "Code drafts script migration" section, the last migration section (0042 and 0043 aside)', () => {
  const headings = read('docs/environments.md')
    .split('\n')
    .filter((line) => /^#{1,6} /.test(line));
  const mine = headings.findIndex((line) =>
    /^### Code drafts script migration\s*$/.test(line),
  );
  assert.ok(mine >= 0, 'heading');
  const migrations = headings
    .map((line, i) => [line, i] as const)
    .filter(([line]) => /^### .* migration\s*$/.test(line));
  assert.ok(
    migrations.every(
      ([line, i]) =>
        i <= mine ||
        /assignment results|public sequence grants|code submissions|placement draw|placement english|placement projects/i.test(
          line,
        ),
    ),
    'the last migration section (0042 to 0047 may follow)',
  );
});

test('AC12: the section names 0041, the column, the function, the one db:migrate run from 0035 in number order and the checks', () => {
  const text = section(
    read('docs/environments.md'),
    /Code drafts script migration/,
  );
  for (const name of [
    '0041_code_drafts_script',
    '0040_placement_practical',
    'public.code_drafts',
    'script',
    signature,
    'elzero_api',
    'db:migrate',
    'MIGRATION_DATABASE_URL',
    'verify:staging',
    'has_function_privilege',
    'has_column_privilege',
  ])
    assert.ok(text.includes(name), name);
  assert.match(text, /50,?000/, 'size cap');
  assert.match(text, /from 0035 onward together, in one `db:migrate` run/);
  assert.match(text, /number order/);
  assert.match(text, /Never apply 0041 ahead of a lower-numbered migration/);
  assert.match(text, /never (run|executed|parsed)/i, 'inert text');
  assert.match(text, /unverified/i);
});

test('AC12: the section gives the pause, the way back and the full removal with the journal when', () => {
  const text = section(
    read('docs/environments.md'),
    /Code drafts script migration/,
  );
  assert.ok(
    text.includes(`revoke execute on function ${signature} from elzero_api;`),
  );
  assert.ok(
    text.includes(`grant execute on function ${signature} to elzero_api;`),
  );
  assert.ok(text.includes(`drop function ${signature};`));
  assert.ok(
    text.includes('alter table public.code_drafts drop column script;'),
  );
  const at = when();
  assert.equal(at, 1767225600000);
  assert.ok(
    text.includes(
      `delete from drizzle.__drizzle_migrations where created_at = ${at};`,
    ),
  );
});

test('AC16: docs/architecture.md describes JavaScript checks: a worker in the sandboxed frame, no network, unverified', () => {
  const text = read('docs/architecture.md');
  const at = text.search(/JavaScript (exercise|check)s? \(#125\)/);
  assert.ok(at >= 0, 'a #125 paragraph');
  const part = text.slice(at, at + 2500);
  assert.match(part, /Web Worker|worker/);
  assert.match(part, /connect-src|no network/i);
  assert.match(part, /unverified/i);
  assert.match(part, /never unlock/i);
});

// --- AC22: the API never runs learner code -------------------------------------------

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|mts|js|mjs)$/.test(name) && !/\.test\./.test(name)
      ? [path]
      : [];
  });
}

test('AC22: no apps/api source uses new Function, vm. or eval(', () => {
  const root = fileURLToPath(new URL('.', import.meta.url));
  const files = sources(root);
  assert.ok(files.length > 10);
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    for (const pattern of [
      /\bnew\s+Function\b/,
      /\bvm\./,
      /\beval\s*\(/,
      /from\s+['"](node:)?vm['"]/,
      /require\(\s*['"](node:)?vm['"]\s*\)/,
    ])
      assert.doesNotMatch(text, pattern, `${file} ${pattern}`);
  }
});
