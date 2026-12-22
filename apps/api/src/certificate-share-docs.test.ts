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
  // #176 (spec2 AC8): the pause revokes view_shared only, and the full stop
  // is restored set_share first, so the combined grant line is gone.
  assert.ok(
    text.includes(`revoke execute on function ${viewShared} from elzero_api;`),
    'pause: revoke execute on view_shared only',
  );
  const grantView = `grant execute on function ${viewShared} to elzero_api;`;
  assert.ok(
    text.includes(grantView),
    'turn back on: grant execute (db:migrate does not re-grant)',
  );
  const fullStop = text.search(/Full stop/);
  assert.ok(fullStop >= 0, 'a full stop step');
  const grantSet = text.indexOf(
    `grant execute on function ${setShare} to elzero_api;`,
    fullStop,
  );
  assert.ok(grantSet >= 0, 'full stop: the lone set_share grant');
  assert.ok(
    grantSet < text.lastIndexOf(grantView),
    'set_share is granted before the last view_shared grant',
  );
  assert.match(
    text,
    /full stop[^]*?(block|stop)s?[^.]*turn(ing)?[^.]*off/i,
    'the full stop also stops turning a link off',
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

// #176 round 2 (spec2): Q1 (case 3) is settled as a bounded window with no
// migration, and Q2 (case 4) makes the view-only pause the documented pause,
// with the both-function stop kept as a separate, stronger step.

// The reversal part of the share-links section: from the first labelled
// step to the end of the section.
function reversal() {
  const text = section(
    read('docs/environments.md'),
    /Certificate share links migration/,
  );
  const pause = text.search(/Pause shared pages/);
  const restore = text.search(/Restore after a pause/);
  const full = text.search(/Full stop/);
  assert.ok(pause >= 0, 'a "Pause shared pages" step');
  assert.ok(restore >= 0, 'a "Restore after a pause" step');
  assert.ok(full >= 0, 'a "Full stop" step');
  return { text, pause, restore, full };
}
const revokeView = `revoke execute on function ${viewShared} from elzero_api;`;
const grantView = `grant execute on function ${viewShared} to elzero_api;`;
const revokeBoth = `revoke execute on function ${setShare}, ${viewShared} from elzero_api;`;
const grantSet = `grant execute on function ${setShare} to elzero_api;`;

test('#176 AC5: the reversal has three labelled steps in order: Pause shared pages, Restore after a pause, Full stop', () => {
  const { pause, restore, full } = reversal();
  assert.ok(pause < restore, 'pause before restore');
  assert.ok(restore < full, 'restore before full stop');
});

test('#176 AC5 AC8: Pause shared pages revokes view_shared only and says what learners see', () => {
  const { text, pause, restore } = reversal();
  const part = text.slice(pause, restore);
  assert.ok(part.includes(revokeView), 'the view_shared-only revoke line');
  assert.equal(part.includes(setShare), false, 'the pause leaves set_share');
  assert.match(part, /not available right now/i, 'shared pages: not available');
  assert.match(part, /\/certificate/, 'the switch on /certificate');
  assert.match(
    part,
    /turn(ing)?[^.]*off[^.]*delet/i,
    'turning it off deletes the link at once',
  );
  assert.match(
    part,
    /turned on during the pause[^.]*(dark|not (work|show|public))[^.]*restore/i,
    'a link turned on during the pause stays dark until the restore',
  );
  assert.match(
    part,
    /verification by code[^.]*untouched/i,
    'verification by code is untouched',
  );
});

test('#176 AC5 AC8: Restore after a pause grants view_shared back, keeps the db:migrate reason and the checks', () => {
  const { text, restore, full } = reversal();
  const part = text.slice(restore, full);
  assert.ok(part.includes(grantView), 'the view_shared grant line');
  assert.match(
    part,
    /db:migrate[^.]*(skips|will not|won't|does not)/i,
    'db:migrate will not re-grant',
  );
  assert.match(
    part,
    /verify:staging[^.]*checks above again/i,
    'run verify:staging and the checks above again',
  );
});

test('#176 AC5 AC8: Full stop keeps the both-function revoke, warns, and restores set_share first', () => {
  const { text, full } = reversal();
  const part = text.slice(full);
  assert.ok(part.includes(revokeBoth), 'the both-function revoke, verbatim');
  assert.match(
    text,
    /full stop[^]*?(block|stop)s?[^.]*turn(ing)?[^.]*off/i,
    'the warning: the full stop also stops turning a link off',
  );
  assert.match(
    part,
    /Sharing is not available right now/,
    'the switch answers "Sharing is not available right now"',
  );
  assert.match(
    part,
    /both at once[^.]*reopen|reopen[^.]*both at once/i,
    'restoring both at once would reopen withdrawn links',
  );
  const set = part.indexOf(grantSet);
  assert.ok(set >= 0, 'the lone set_share grant line');
  const lastView = text.lastIndexOf(grantView) - full;
  assert.ok(
    lastView > set,
    'set_share is granted before the last view_shared grant',
  );
  assert.match(
    part.slice(set, lastView),
    /gap|wait|while nothing is public|turn[^.]*off/i,
    'a gap between the two grants so learners can turn links off',
  );
});

test('#176 AC5 AC8: the delete, full-removal and schema text stay', () => {
  const { text } = reversal();
  assert.ok(text.includes('delete from public.certificate_public_links;'));
  assert.ok(
    text.includes(
      'delete from drizzle.__drizzle_migrations where created_at = 1766534400000',
    ),
  );
  assert.ok(text.includes('drop table public.certificate_public_links'));
  assert.match(text, /never drop[^.]*certificates_private/i);
  assert.doesNotMatch(text, /drop schema certificates_private/i);
});

// The share-link paragraph of docs/architecture.md, found as AC32 finds it.
function shareParagraph() {
  const block = read('docs/architecture.md')
    .split(/\n\s*\n/)
    .find((b) => b.includes('/certificates/share/') && /36c|#128/.test(b));
  assert.ok(block, 'a share link paragraph');
  return block;
}

test('#176 AC3 AC9: the share-link paragraph names certificate_share_abandoned, the 2000 ms bound and the window', () => {
  const text = shareParagraph();
  assert.ok(text.includes('certificate_share_abandoned'));
  assert.match(
    text,
    /(connection|caller)[^.]*(closed|gone|gave up)/i,
    'no write once the caller has gone',
  );
  assert.match(
    text,
    /\b2000\b|\b2 s\b/,
    'statement and lock timeout of 2000 ms',
  );
  assert.match(
    text,
    /lock[^.]*timeout|timeout[^.]*lock/i,
    'a lock timeout too',
  );
  assert.match(text, /\b3000\b|\b3 s\b/, 'below the web timeout');
  assert.match(text, /503 service_unavailable/, 'a cancelled call answers 503');
  assert.match(text, /another device|other device/i, 'the bounded window');
});

test('#176 AC4: the log categories sentence adds certificate_share_abandoned and no timeout category', () => {
  const text = shareParagraph();
  const sentence = text
    .split(/(?<=\.)\s+/)
    .find(
      (s) =>
        /\blog\b|\blogs\b/.test(s) && s.includes('certificate_share_failed'),
    );
  assert.ok(sentence, 'the sentence on log categories');
  for (const name of [
    'certificate_share_failed',
    'certificate_share_code_conflict',
    'certificate_share_view_failed',
    'certificate_share_abandoned',
  ])
    assert.ok(sentence.includes(name), name);
  assert.doesNotMatch(text, /certificate_share_timeout/, 'no new category');
});

test('#176 AC6 AC9: the paragraph says the pause never stops turning a link off, and the full stop does', () => {
  const text = shareParagraph();
  assert.match(
    text,
    /pause[^.]*never[^.]*turn(ing)?[^.]*off/i,
    'the documented pause never stops turning a link off',
  );
  assert.match(
    text,
    /public reads only|only[^.]*public reads/i,
    'the pause stops public reads only',
  );
  assert.match(
    text,
    /full stop[^.]*(block|stop)s?[^.]*both/i,
    'the full stop blocks both',
  );
  assert.match(text, /set_share[^.]*first/i, 'restored set_share first');
});
