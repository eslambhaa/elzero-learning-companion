import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// #126 AC26: docs/environments.md has a "Code drafts migration" section
// (what 0032 adds, the owner steps, the checks and the reverse steps),
// docs/architecture.md describes the draft sync next to the notes
// paragraph, and scripts/local/rls-smoke.mjs (pnpm test:local-rls) covers
// code_drafts: a learner cannot write it through PostgREST and reads only
// their own rows. The live run needs the local stack; this reads the source.
const read = (relative: string) =>
  readFileSync(new URL(`../../../${relative}`, import.meta.url), 'utf8');
// The text under a heading, up to the next heading of the same or a higher
// level.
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

test('AC26: docs/environments.md has a "Code drafts migration" section after the 0031 section', () => {
  const environments = read('docs/environments.md');
  const headings = environments
    .split('\n')
    .filter((line) => /^#{1,6} /.test(line));
  const previous = headings.findIndex((line) =>
    /Idempotency key retention migration/i.test(line),
  );
  const mine = headings.findIndex((line) =>
    /^### Code drafts migration\s*$/.test(line),
  );
  assert.ok(mine >= 0, 'Code drafts migration heading');
  assert.equal(mine, previous + 1, 'right after the 0031 section');
  const text = section(environments, /Code drafts migration/);
  for (const name of [
    '0032_code_drafts',
    'public.code_drafts',
    'code_drafts_private',
    'save_draft',
    'elzero_api',
    'db:migrate',
    'MIGRATION_DATABASE_URL',
    'verify:staging',
  ])
    assert.ok(text.includes(name), name);
  assert.match(text, /50,?000/, 'size cap');
  assert.match(
    text,
    /force row level security|forced RLS|relforcerowsecurity/i,
  );
  assert.match(text, /has_function_privilege/, 'function ACL check');
  assert.match(
    text,
    /has_table_privilege|has_any_column_privilege/,
    'table ACL check',
  );
  assert.ok(
    text.includes(
      'revoke execute on function code_drafts_private.save_draft(uuid, text, text, text, integer) from elzero_api;',
    ),
    'reverse: revoke execute',
  );
  // #126 round 2: db:migrate skips a recorded 0032, so turning saves back on
  // needs the owner's grant before the checks and the redeploy.
  const regrant =
    'grant execute on function code_drafts_private.save_draft(uuid, text, text, text, integer) to elzero_api;';
  const revokeAt = text.indexOf('revoke execute on function');
  const regrantAt = text.indexOf(regrant);
  // #126 round 3: the rollback stops writes first, with the draft routes
  // still up for reads; rolling the API back comes after, if at all, and the
  // stored drafts come back with the draft-capable API.
  const reverse = text.slice(text.indexOf('To reverse it'), regrantAt);
  assert.ok(reverse.length > 0, 'reverse section');
  const reverseRevoke = reverse.indexOf('revoke execute on function');
  const previousApi = reverse.indexOf('deploy the previous API');
  assert.ok(reverseRevoke >= 0, 'reverse: revoke in the reverse steps');
  assert.ok(
    previousApi > reverseRevoke,
    'reverse: revoke execute before rolling the API back',
  );
  assert.match(
    reverse.slice(0, reverseRevoke),
    /first stop account writes while this API stays up/i,
    'reverse: writes stop first, reads stay up',
  );
  assert.match(
    reverse.slice(previousApi),
    /stay stored[\s\S]*come back when the draft-capable API returns/i,
    'reverse: account drafts stay stored and come back',
  );
  assert.ok(regrantAt > revokeAt, 're-enable: grant execute after the revoke');
  assert.match(
    text.slice(regrantAt),
    /verify:staging[\s\S]*redeploy/i,
    're-enable: verify, then redeploy',
  );
  assert.match(text, /emptying both fields keeps the row/i, 'tombstone');
  const when = (
    JSON.parse(read('packages/database/migrations/meta/_journal.json')) as {
      entries: { tag: string; when: number }[];
    }
  ).entries.find((e) => e.tag === '0032_code_drafts')?.when;
  assert.ok(when, 'journal entry for 0032');
  assert.ok(
    text.includes(
      `delete from drizzle.__drizzle_migrations where created_at = ${when}`,
    ),
    'reverse: migration record',
  );
  assert.match(text, /before[^.]*deploy/i, 'apply before deploying');
});

test('AC26: docs/architecture.md describes the code draft sync next to the notes', () => {
  const architecture = read('docs/architecture.md');
  const blocks = architecture.split(/\n\s*\n/);
  const notes = blocks.findIndex((block) =>
    block.includes('elzero-note-draft:'),
  );
  assert.ok(notes >= 0, 'the notes sync paragraph');
  const drafts = blocks.findIndex((block) =>
    block.includes('elzero-code-draft:'),
  );
  assert.ok(drafts >= 0, 'a code draft sync paragraph');
  assert.ok(Math.abs(drafts - notes) <= 3, 'next to the notes paragraph');
  const text = blocks[drafts];
  assert.match(text, /conflict/i);
  assert.match(text, /keep mine/i);
  // Drafts are inert text on the server; code runs only in the sandbox.
  assert.match(text, /sandbox/i);
  for (const name of [
    'public.code_drafts',
    'save_draft',
    '/v1/assignments/:id/draft',
  ])
    assert.ok(architecture.includes(name), name);
});

test('AC26: the local RLS smoke test covers code_drafts', () => {
  const smoke = read('scripts/local/rls-smoke.mjs');
  assert.ok(smoke.includes('code_drafts'), 'names code_drafts');
  const at = smoke.indexOf('code_drafts');
  const around = smoke.slice(Math.max(0, at - 3000), at + 3000);
  for (const method of ['POST', 'PATCH', 'DELETE'])
    assert.ok(around.includes(method), `tries ${method}`);
});
