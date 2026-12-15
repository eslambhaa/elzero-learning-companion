import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// #128 (36c) AC32: docs/environments.md has a "Certificate share links
// migration" section (what 0033 adds, the owner steps, the checks and the
// reversal of spec §3.5), docs/architecture.md describes the share link in
// the certificate section, README.md names the two routes, and
// scripts/local/rls-smoke.mjs (pnpm test:local-rls) covers
// certificate_public_links. The live run needs the local stack (Hana); this
// reads the source, as code-drafts-docs.test.ts does.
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
const setShare = 'certificates_private.set_share(uuid, boolean, text)';
const viewShared = 'certificates_private.view_shared(text)';

test('AC32: docs/environments.md has a "Certificate share links migration" section right after the 0032 section', () => {
  const environments = read('docs/environments.md');
  const headings = environments
    .split('\n')
    .filter((line) => /^#{1,6} /.test(line));
  const previous = headings.findIndex((line) =>
    /^### Code drafts migration\s*$/.test(line),
  );
  const mine = headings.findIndex((line) =>
    /^### Certificate share links migration\s*$/.test(line),
  );
  assert.ok(mine >= 0, 'Certificate share links migration heading');
  assert.equal(mine, previous + 1, 'right after the 0032 section');
});

test('AC32: the section names what 0033 adds, the owner steps and the checks', () => {
  const text = section(
    read('docs/environments.md'),
    /Certificate share links migration/,
  );
  for (const name of [
    '0033_certificate_public_links',
    'public.certificate_public_links',
    'certificate_public_links_guard',
    'set_share',
    'view_shared',
    'elzero_api',
    'db:migrate',
    'MIGRATION_DATABASE_URL',
    '5432',
    'verify:staging',
    'pnpm install --frozen-lockfile',
  ])
    assert.ok(text.includes(name), name);
  assert.match(text, /before[^.]*deploy/i, 'apply before deploying');
  // Round 2 (review): the old web rejects the new `share` field in /me, so
  // the web goes out first.
  assert.match(text, /web[^.]*then[^.]*API/i, 'deploy the web, then the API');
  assert.doesNotMatch(
    text,
    /Deploy the API, then the web/i,
    'not the API first',
  );
  assert.match(text, /relrowsecurity/);
  assert.match(text, /relforcerowsecurity/);
  assert.match(text, /has_table_privilege/, 'table ACL check');
  assert.match(text, /has_any_column_privilege/, 'column ACL check');
  assert.match(text, /has_function_privilege/, 'function ACL check');
  assert.match(text, /prosecdef/);
  assert.match(text, /proconfig/);
  // The 0024 grants survive: elzero_api still executes issue and verify.
  assert.ok(
    text.includes('certificates_private.issue(uuid, text, text)'),
    'issue still executable',
  );
  assert.ok(
    text.includes('certificates_private.verify(text)'),
    'verify still executable',
  );
  assert.match(
    text,
    /This link does not work/,
    'the live check turns the link off and sees the not-found text',
  );
  // Never paste the connection string.
  assert.doesNotMatch(text, /postgres(ql)?:\/\/[^<'\s]+:[^<'\s]+@/i);
});

test('AC32: the section gives the reversal of spec §3.5 and keeps certificates_private', () => {
  const text = section(
    read('docs/environments.md'),
    /Certificate share links migration/,
  );
  assert.ok(
    text.includes(
      `revoke execute on function ${setShare}, ${viewShared} from elzero_api;`,
    ),
    'stop: revoke execute on both functions',
  );
  assert.ok(
    text.includes(
      `grant execute on function ${setShare}, ${viewShared} to elzero_api;`,
    ),
    'turn back on: grant execute (db:migrate does not re-grant)',
  );
  assert.ok(
    text.includes('delete from public.certificate_public_links;'),
    'turn every link off at once',
  );
  const when = (
    JSON.parse(read('packages/database/migrations/meta/_journal.json')) as {
      entries: { tag: string; when: number }[];
    }
  ).entries.find((e) => e.tag === '0033_certificate_public_links')?.when;
  assert.equal(when, 1766534400000, 'journal entry for 0033');
  assert.ok(
    text.includes(
      `delete from drizzle.__drizzle_migrations where created_at = ${when}`,
    ),
    'full removal: migration record',
  );
  assert.ok(text.includes('drop table public.certificate_public_links'));
  assert.match(
    text,
    /never drop[^.]*certificates_private/i,
    'never drop the schema',
  );
  assert.doesNotMatch(
    text,
    /drop schema certificates_private/i,
    'no schema drop step',
  );
});

test('AC32: docs/architecture.md describes the share link in the certificate section', () => {
  const architecture = read('docs/architecture.md');
  assert.equal(
    architecture.includes('The share link (36c) is separate.'),
    false,
    'the placeholder sentence is replaced',
  );
  const blocks = architecture.split(/\n\s*\n/);
  const text = blocks.find(
    (block) => block.includes('/certificates/share/') && /36c|#128/.test(block),
  );
  assert.ok(text, 'a share link paragraph');
  for (const name of [
    'PUT /v1/certificates/me/share',
    'GET /v1/certificates/share/:code',
    'certificate_public_links',
  ])
    assert.ok(architecture.includes(name), name);
  assert.match(text, /24/, '24-character share code');
  assert.match(text, /off by default/i);
  assert.match(text, /new (share )?code|new link/i, 'new code on re-enable');
  assert.match(text, /verif/i, 'verify by code always works');
  assert.match(text, /revoked/i);
  assert.match(text, /noindex/i);
  assert.match(text, /no-referrer/i);
  assert.match(text, /\b10\b/, '10 writes per minute');
  assert.match(text, /\b120\b/, '120 shared views per minute');
  assert.match(text, /\b20\b/, '20 per visitor, shared with verify');
  assert.match(text, /cascade|account deletion|deleting the account/i);
});

test('AC32: README.md names the two share routes', () => {
  const readme = read('README.md');
  assert.ok(readme.includes('PUT /v1/certificates/me/share'));
  assert.ok(readme.includes('GET /v1/certificates/share/:code'));
});

test('AC32: the local RLS smoke test covers certificate_public_links', () => {
  const smoke = read('scripts/local/rls-smoke.mjs');
  // Round 3 (review): scope every assertion to the share check itself, so
  // the header comment or another check cannot satisfy them.
  const start = smoke.indexOf('async function checkCertificateShareLinks(');
  assert.ok(start >= 0, 'checkCertificateShareLinks exists');
  const next = smoke.indexOf('\nasync function ', start + 1);
  const check = smoke.slice(start, next < 0 ? undefined : next);
  assert.ok(
    check.includes('certificate_public_links'),
    'names certificate_public_links',
  );
  for (const method of ["'POST'", "'PATCH'", "'DELETE'"])
    assert.ok(check.includes(method), `tries ${method}`);
  assert.ok(
    check.includes('set_share'),
    'the two-connection enable/revoke case',
  );
  assert.match(
    smoke,
    /await checkCertificateShareLinks\(owner\)/,
    'the runner calls the share check',
  );
});
