import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import Module from 'node:module';
import { fileURLToPath } from 'node:url';
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';

// #37 (37a) AC16, AC17, AC18 (static part): the admin sub-navigation,
// /admin/roles and /admin/audit, in English and Arabic.
// Contract (beyond the spec):
// - apps/web/app/admin/roles-copy.ts exports adminRolesCopy.en / .ar, with
//   `roles` (label per role), `actions` (label per audit action), `results`
//   (granted, revoked, unchanged) and `errors` (forbidden, self_change,
//   user_not_found, invalid_request, rate_limited, unavailable).
// - apps/web/app/admin/admin-nav.tsx exports AdminNav({ locale, roles,
//   current }) where `roles` is the GET /v1/admin/me roles object and
//   `current` is 'content' | 'roles' | 'audit'.
// - apps/web/app/admin/roles/roles-view.tsx exports RolesView({ locale,
//   holders, actions }) where `holders` is the GET /v1/admin/roles holders
//   list, or null when that fetch failed, and `actions.changeRole(input)` is
//   the server action.
// - apps/web/app/admin/audit/audit-view.tsx exports AuditView({ locale,
//   feed }) where `feed` is the GET /v1/admin/audit body, or null when that
//   fetch failed.
// Modules are loaded lazily, by a computed path, so each test fails on its
// own while they are missing. Interactive facts (dialog, focus, live
// validation) are read from the source, as in certificate.test.ts.
const adminId = '6f1c2a4e-8b0d-4c3e-9a1f-2b3c4d5e6f70';
const userId = '0b1c2d3e-4f50-4617-8899-aabbccddeeff';
const versionId = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const grantedAt = '2026-12-10T09:30:00.000Z';
const reasonText = 'Reviews HTML projects this term';
const cursor =
  'eyJhdCI6IjIwMjYtMTItMTBUMDk6MzA6MDAuMDAwWiIsInNyYyI6MywiaWQiOjd9';

const router = {
  back: () => undefined,
  forward: () => undefined,
  refresh: () => undefined,
  push: () => undefined,
  replace: () => undefined,
  prefetch: () => undefined,
};
// Any action name the view uses resolves to a no-op.
const actions = new Proxy(
  {},
  { get: (_target, name) => (name === 'then' ? undefined : async () => null) },
);

// Test harness only: the .tsx files run as CommonJS under tsx with classic
// JSX, so provide React globally and resolve @elzero/ui (exports has only an
// "import" condition) to its built entry.
(globalThis as { React?: unknown }).React = React;
const ui = fileURLToPath(
  new URL('../node_modules/@elzero/ui/dist/index.js', import.meta.url),
);
const loader = Module as unknown as {
  _resolveFilename: (request: string, ...rest: unknown[]) => string;
};
const resolve = loader._resolveFilename;
loader._resolveFilename = function (request, ...rest) {
  return request === '@elzero/ui' ? ui : resolve.call(this, request, ...rest);
};
const load = (path: string) => import(path) as Promise<Record<string, unknown>>;

type Locale = 'en' | 'ar';
type Roles = Record<
  'admin' | 'editor' | 'publisher' | 'reviewer' | 'moderator',
  boolean
>;
const none: Roles = {
  admin: false,
  editor: false,
  publisher: false,
  reviewer: false,
  moderator: false,
};
type Copy = {
  roles: Record<string, string>;
  actions: Record<string, string>;
  results: Record<string, string>;
  errors: Record<string, string>;
};

const wrap = (element: React.ReactElement) =>
  renderToStaticMarkup(
    createElement(
      AppRouterContext.Provider,
      { value: router as never },
      element,
    ),
  );
async function component(path: string, name: string) {
  const loaded = (await load(path))[name];
  assert.equal(typeof loaded, 'function', name);
  return loaded as never;
}
async function copy() {
  const { adminRolesCopy } = await load('./admin/roles-copy');
  assert.ok(adminRolesCopy, 'adminRolesCopy');
  return adminRolesCopy as Record<Locale, Copy>;
}
const nav = async (roles: Roles, current: string, locale: Locale = 'en') =>
  wrap(
    createElement(await component('./admin/admin-nav', 'AdminNav'), {
      locale,
      roles,
      current,
    } as never),
  );
type Holder = { userId: string; role: string; grantedAt: string | null };
const holderList: Holder[] = [
  { userId: adminId, role: 'admin', grantedAt },
  { userId, role: 'editor', grantedAt: null },
  { userId, role: 'moderator', grantedAt },
];
const roles = async (holders: Holder[] | null, locale: Locale = 'en') =>
  wrap(
    createElement(await component('./admin/roles/roles-view', 'RolesView'), {
      locale,
      holders,
      actions,
    } as never),
  );
type Feed = { events: Record<string, unknown>[]; nextCursor: string | null };
const userEvent = {
  // #115: event ids are `${src}-${uuid}`.
  id: '3-00000000-0000-4000-8000-000000000007',
  occurredAt: grantedAt,
  action: 'role.grant',
  actor: { kind: 'user', userId: adminId },
  targetUserId: userId,
  role: 'moderator',
  contentVersionId: null,
  reason: reasonText,
};
const ownerEvent = {
  id: '3-00000000-0000-4000-8000-000000000001',
  occurredAt: '2026-12-01T08:00:00.000Z',
  action: 'role.grant',
  actor: { kind: 'operator' },
  targetUserId: adminId,
  role: 'admin',
  contentVersionId: null,
  reason: null,
};
const contentEvent = {
  id: '2-00000000-0000-4000-8000-000000000004',
  occurredAt: '2026-12-05T12:00:00.000Z',
  action: 'content.publish',
  actor: { kind: 'user', userId },
  targetUserId: null,
  role: null,
  contentVersionId: versionId,
  reason: null,
};
const audit = async (feed: Feed | null, locale: Locale = 'en') =>
  wrap(
    createElement(await component('./admin/audit/audit-view', 'AuditView'), {
      locale,
      feed,
    } as never),
  );

const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replaceAll('&#x27;', "'")
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&')
    .replaceAll('&gt;', '>')
    .replace(/\s+/g, ' ');
// Attributes of the element whose text is exactly `inner`.
const attrsOf = (html: string, tag: string, inner: string) =>
  [...html.matchAll(new RegExp(`<${tag}(\\s[^>]*)?>([^<]*)</${tag}>`, 'g'))]
    .filter((m) => m[2] === inner)
    .map((m) => m[1] ?? '');
const isolatedId = (html: string, id: string) =>
  attrsOf(html, 'bdi', id).some(
    (a) => /dir="ltr"/.test(a) && /class="[^"]*\bmono\b/.test(a),
  );
const source = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');
const sourcesIn = (dir: string): string => {
  const root = new URL(dir, import.meta.url);
  if (!existsSync(root)) return '';
  return readdirSync(root)
    .map((name) => {
      const path = `${dir}${name}`;
      if (statSync(new URL(path, import.meta.url)).isDirectory())
        return sourcesIn(`${path}/`);
      return /\.tsx?$/.test(name) ? source(path) : '';
    })
    .join('\n');
};
const newSources = () =>
  ['./admin/admin-nav.tsx', './admin/roles-copy.ts']
    .filter((p) => existsSync(new URL(p, import.meta.url)))
    .map(source)
    .join('\n') +
  sourcesIn('./admin/roles/') +
  sourcesIn('./admin/audit/');
const keysOf = (value: unknown, prefix = ''): string[] =>
  value && typeof value === 'object'
    ? Object.entries(value).flatMap(([k, v]) => keysOf(v, `${prefix}${k}.`))
    : [prefix.slice(0, -1)];
const valuesOf = (value: unknown): string[] =>
  value && typeof value === 'object'
    ? Object.values(value).flatMap(valuesOf)
    : typeof value === 'string'
      ? [value]
      : [];
const arabic = /[\u0600-\u06ff]/;

// --- Copy ----------------------------------------------------------------------

test('AC16: the English strings from the spec are in roles-copy', async () => {
  const en = valuesOf((await copy()).en);
  for (const s of [
    'Admins are managed by the owner.',
    'Role granted.',
    'Role revoked.',
    'You cannot change your own roles.',
    'Visible in the audit log. Do not write personal data.',
    'Owner (database)',
    'Show older',
    'Audit log',
    'Roles',
    'Change a role',
    'Grant',
    'Revoke',
    'Confirm',
    'Back',
  ])
    assert.ok(en.includes(s), s);
  assert.ok(
    en.some((s) => s.includes('Supabase Auth') && s.includes('Users')),
    'User ID hint names Supabase Auth → Users',
  );
  for (const label of ['User ID', 'Reason'])
    assert.ok(
      en.some((s) => s.startsWith(label)),
      `${label} label`,
    );
  assert.ok(
    en.some((s) => /^not recorded$/i.test(s)),
    'granted date "not recorded"',
  );
  assert.ok(
    en.some((s) => s.startsWith('Nothing changed')),
    'unchanged result',
  );
});

test('AC16: role, action, result and error keys exist in both languages; Arabic has every key and is translated', async () => {
  const t = await copy();
  for (const locale of ['en', 'ar'] as const) {
    for (const role of [
      'admin',
      'editor',
      'publisher',
      'reviewer',
      'moderator',
    ])
      assert.ok(t[locale].roles?.[role], `${locale} roles.${role}`);
    for (const action of [
      'role.grant',
      'role.revoke',
      'content.import',
      'content.review',
      'content.publish',
    ])
      assert.ok(t[locale].actions?.[action], `${locale} actions.${action}`);
    for (const result of ['granted', 'revoked', 'unchanged'])
      assert.ok(t[locale].results?.[result], `${locale} results.${result}`);
    for (const error of [
      'forbidden',
      'self_change',
      'user_not_found',
      'invalid_request',
      'rate_limited',
      'unavailable',
    ])
      assert.ok(t[locale].errors?.[error], `${locale} errors.${error}`);
  }
  assert.deepEqual(keysOf(t.ar).sort(), keysOf(t.en).sort());
  const en = valuesOf(t.en);
  for (const value of valuesOf(t.ar))
    assert.ok(
      arabic.test(value) ||
        !en.includes(value) ||
        /^[\d\s.:%()–→-]*$|^UTC$|^Supabase/.test(value),
      `untranslated Arabic: ${value}`,
    );
});

test('AC15/AC16: no admin string asks for or shows an email', async () => {
  const t = await copy();
  for (const value of [...valuesOf(t.en), ...valuesOf(t.ar)])
    assert.doesNotMatch(value, /@/, value);
});

// --- Sub-navigation ------------------------------------------------------------------

const links = (html: string) =>
  [...html.matchAll(/<a\s([^>]*)>/g)].map((m) => m[1]);
const linkTo = (html: string, href: string) =>
  links(html).filter((a) => a.includes(`href="${href}"`));

test('AC16: the sub-navigation shows Content to editors or publishers and Roles and Audit log to admins', async () => {
  const editor = await nav({ ...none, editor: true }, 'content');
  assert.equal(linkTo(editor, '/admin').length, 1, 'content tab');
  assert.equal(linkTo(editor, '/admin/roles').length, 0);
  assert.equal(linkTo(editor, '/admin/audit').length, 0);
  const publisher = await nav({ ...none, publisher: true }, 'content');
  assert.equal(linkTo(publisher, '/admin').length, 1);
  const admin = await nav({ ...none, admin: true }, 'roles');
  assert.equal(
    linkTo(admin, '/admin').length,
    0,
    'no content tab for admin only',
  );
  assert.equal(linkTo(admin, '/admin/roles').length, 1);
  assert.equal(linkTo(admin, '/admin/audit').length, 1);
  const page = plain(admin);
  assert.ok(page.includes('Roles') && page.includes('Audit log'));
  const reviewer = await nav(
    { ...none, reviewer: true, moderator: true },
    'content',
  );
  for (const href of ['/admin', '/admin/roles', '/admin/audit'])
    assert.equal(linkTo(reviewer, href).length, 0, `reviewer ${href}`);
});

test('AC16: the active tab has aria-current="page" and only it', async () => {
  const all = { ...none, admin: true, editor: true };
  for (const [current, href] of [
    ['content', '/admin'],
    ['roles', '/admin/roles'],
    ['audit', '/admin/audit'],
  ]) {
    const html = await nav(all, current);
    const marked = links(html).filter((a) => /aria-current="page"/.test(a));
    assert.equal(marked.length, 1, current);
    assert.ok(marked[0].includes(`href="${href}"`), current);
  }
  assert.match(await nav(all, 'roles'), /<nav[\s>]/, 'a nav landmark');
});

test('AC16: the sub-navigation shows role badges for the held roles, in Arabic too', async () => {
  const t = await copy();
  const roles = { ...none, admin: true, reviewer: true };
  const page = plain(await nav(roles, 'roles'));
  assert.ok(page.includes(t.en.roles.admin), 'admin badge');
  assert.ok(page.includes(t.en.roles.reviewer), 'reviewer badge');
  assert.equal(
    page.includes(t.en.roles.publisher),
    false,
    'no publisher badge',
  );
  const ar = plain(await nav(roles, 'roles', 'ar'));
  assert.ok(ar.includes(t.ar.roles.admin));
  assert.equal(ar.includes('Audit log'), false);
});

// --- /admin/roles ---------------------------------------------------------------------

test('AC16: the holders table shows isolated ids, role labels, dates or "not recorded", and Revoke for grantable roles only', async () => {
  const t = await copy();
  const html = await roles(holderList);
  const page = plain(html);
  assert.match(html, /<table[\s>]/);
  assert.ok(
    isolatedId(html, adminId),
    'admin id in <bdi dir="ltr" class="mono">',
  );
  assert.ok(
    isolatedId(html, userId),
    'user id in <bdi dir="ltr" class="mono">',
  );
  for (const role of ['admin', 'editor', 'moderator'])
    assert.ok(page.includes(t.en.roles[role]), role);
  assert.match(page, /not recorded/i, 'editor has no recorded date');
  assert.ok(page.includes('2026'), 'a granted date');
  assert.ok(page.includes('Admins are managed by the owner.'));
  // One Revoke per grantable row (editor, moderator) and none for the admin
  // row; the form's Revoke radio is not a button.
  const revokeButtons = [
    ...html.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g),
  ].filter((m) => plain(m[1]).includes('Revoke'));
  assert.equal(revokeButtons.length, 2, 'Revoke buttons');
  assert.doesNotMatch(html, /@/, 'no email');
});

test('AC16/AC17: the change form has a labelled ltr User ID, four grantable roles, Grant/Revoke radios and a required reason with hints', async () => {
  const html = await roles(holderList);
  const page = plain(html);
  const labelled = (id: string, text: string) =>
    [...html.matchAll(/<label([^>]*)>([\s\S]*?)<\/label>/g)].some(
      (m) => m[1].includes(`for="${id}"`) && plain(m[2]).includes(text),
    );
  const inputs = html.match(/<input[^>]*>/g) ?? [];
  const userInput = inputs.find(
    (i) => /dir="ltr"/.test(i) && !/type="(radio|hidden|checkbox)"/.test(i),
  );
  assert.ok(userInput, 'User ID input with dir="ltr"');
  const userInputId = userInput.match(/id="([^"]+)"/)?.[1];
  assert.ok(userInputId && labelled(userInputId, 'User ID'), 'User ID label');
  assert.match(userInput, /aria-describedby="[^"]+"/, 'hint linked');
  assert.doesNotMatch(userInput, /type="email"/);
  assert.ok(page.includes('Supabase Auth'), 'User ID hint');

  const select = html.match(/<select[^>]*>[\s\S]*?<\/select>/)?.[0];
  assert.ok(select, 'role select');
  const options = [...select.matchAll(/<option[^>]*value="([^"]*)"/g)]
    .map((m) => m[1])
    .filter(Boolean);
  assert.deepEqual(options.sort(), [
    'editor',
    'moderator',
    'publisher',
    'reviewer',
  ]);

  const radios = inputs.filter((i) => /type="radio"/.test(i));
  assert.equal(radios.length, 2, 'Grant and Revoke radios');

  const textarea = html.match(/<textarea[^>]*>/)?.[0];
  assert.ok(textarea, 'reason textarea');
  assert.match(textarea, /required/);
  // maxLength counts UTF-16 units: two per code point, so 500 code points
  // always fit and the counter and the schema decide.
  assert.match(textarea, /maxlength="1000"/i);
  assert.match(textarea, /dir="auto"/);
  assert.match(textarea, /aria-describedby="[^"]+"/);
  const textareaId = textarea.match(/id="([^"]+)"/)?.[1];
  assert.ok(textareaId && labelled(textareaId, 'Reason'), 'Reason label');
  assert.ok(
    page.includes('Visible in the audit log. Do not write personal data.'),
  );
  assert.match(html, /aria-live="polite"|role="status"/, 'polite live region');
  assert.doesNotMatch(html, /<input[^>]*name="[^"]*email/i);
});

test('AC16: a failed holders fetch shows one error and no table or form data', async () => {
  const html = await roles(null);
  assert.match(html, /role="alert"|ui-tone-warning|ui-tone-danger/);
  assert.doesNotMatch(html, /<table[\s>]/);
});

test('AC18: /admin/roles renders in Arabic with isolated ids and Arabic labels', async () => {
  const t = await copy();
  const html = await roles(holderList, 'ar');
  const page = plain(html);
  assert.ok(isolatedId(html, userId));
  assert.ok(page.includes(t.ar.roles.editor));
  assert.equal(page.includes('Admins are managed by the owner.'), false);
  assert.equal(page.includes('Change a role'), false);
  assert.ok(arabic.test(page));
  assert.ok(page.includes('٢٠٢٦'), 'ar-EG digits in the granted date');
});

test('AC16/AC17: the confirm step is a modal dialog with the summary, Confirm and Back; errors are announced and linked', () => {
  const src = sourcesIn('./admin/roles/');
  assert.ok(src.trim().length > 0, 'roles sources exist');
  assert.match(
    src,
    /import \{[^}]*\bModalDialog\b[^}]*\} from '@elzero\/ui'|showModal\(\)/,
    'modal dialog (focus trapped, Esc closes, focus returns)',
  );
  assert.match(src, /aria-describedby/);
  assert.match(src, /aria-invalid/);
  assert.match(src, /role="alert"|aria-live/);
  // Client validation mirrors the shared contracts.
  assert.match(src, /adminReasonSchema|roleChangeBodySchema/);
  // Results and errors come from the copy, keyed by the API outcome.
  assert.match(src, /results\.|results\[/);
  assert.match(src, /errors\.|errors\[/);
});

test('AC16: /admin/roles is wired to the API client and a server action', () => {
  const page = source('./admin/roles/page.tsx');
  assert.match(page, /getAdminMe\(/);
  assert.match(page, /getRoleHolders\(/);
  assert.match(page, /<AdminNav/);
  assert.match(page, /<RolesView/);
  const actionsSource = sourcesIn('./admin/roles/');
  assert.match(actionsSource, /'use server';/);
  assert.match(actionsSource, /changeRole\(/);
});

// --- /admin/audit -------------------------------------------------------------------------

test('AC16: the audit view lists events newest first with labels, UTC times, actors, targets, versions and reasons', async () => {
  const t = await copy();
  const feed: Feed = {
    events: [userEvent, contentEvent, ownerEvent],
    nextCursor: null,
  };
  const html = await audit(feed);
  const page = plain(html);
  assert.ok(page.includes(t.en.actions['role.grant']), 'grant label');
  assert.ok(page.includes(t.en.actions['content.publish']), 'publish label');
  assert.ok(page.includes('UTC'), 'times are labelled UTC');
  assert.ok(page.includes('2026'));
  assert.ok(isolatedId(html, adminId), 'actor id isolated');
  assert.ok(isolatedId(html, userId), 'target id isolated');
  assert.ok(isolatedId(html, versionId), 'content version isolated');
  assert.ok(page.includes('Owner (database)'), 'operator actor');
  assert.ok(
    attrsOf(html, 'bdi', reasonText).some((a) => /dir="auto"/.test(a)),
    'reason in <bdi dir="auto">',
  );
  assert.ok(page.includes(t.en.roles.moderator));
  // Order as given (the API sends newest first).
  const at = (id: string) => html.indexOf(id);
  assert.ok(at(reasonText) < at(versionId), 'newest first');
  assert.ok(
    page.lastIndexOf('Owner (database)') > page.indexOf(reasonText),
    'oldest last',
  );
  assert.doesNotMatch(page, /Show older/);
  assert.doesNotMatch(html, /@|postgres|operator_name/);
});

test('AC16: "Show older" links to the next cursor', async () => {
  const html = await audit({ events: [userEvent], nextCursor: cursor });
  const older = links(html).find((a) => a.includes(`cursor=${cursor}`));
  assert.ok(older, 'link with the cursor');
  assert.match(older, /href="\/admin\/audit\?cursor=/);
  assert.match(plain(html), /Show older/);
});

test('AC16: the audit view has empty and error states', async () => {
  const empty = plain(await audit({ events: [], nextCursor: null }));
  assert.match(empty, /\bno\b.*\b(events|entries|changes|activity)\b/i);
  assert.doesNotMatch(empty, /Show older/);
  const failed = await audit(null);
  assert.match(failed, /role="alert"|ui-tone-warning|ui-tone-danger/);
  assert.doesNotMatch(failed, /<table[\s>]/);
});

test('AC18: the audit view renders in Arabic with ar-EG digits and isolated ids', async () => {
  const t = await copy();
  const html = await audit(
    { events: [userEvent, ownerEvent], nextCursor: cursor },
    'ar',
  );
  const page = plain(html);
  assert.ok(page.includes(t.ar.actions['role.grant']));
  assert.ok(page.includes('٢٠٢٦'), 'ar-EG digits');
  assert.ok(isolatedId(html, userId));
  assert.equal(page.includes('Owner (database)'), false);
  assert.equal(page.includes('Show older'), false);
  assert.ok(arabic.test(page));
});

test('AC16: /admin/audit is wired to the API client with the cursor and has a loading state', () => {
  const page = source('./admin/audit/page.tsx');
  assert.match(page, /getAdminMe\(/);
  assert.match(page, /getAuditFeed\(/);
  assert.match(page, /cursor/);
  assert.match(page, /<AdminNav/);
  assert.match(page, /<AuditView/);
  assert.ok(
    existsSync(new URL('./admin/audit/loading.tsx', import.meta.url)) ||
      /<Suspense/.test(page),
    'loading state',
  );
});

// --- Wiring shared by every admin page -------------------------------------------------------

test('AC16: the content page shows the sub-navigation too', () => {
  assert.match(source('./admin/page.tsx'), /<AdminNav/);
});

test('AC16: the API client has the four admin role functions on the four routes', () => {
  const client = source('./api-client.ts');
  for (const name of [
    'getAdminMe',
    'getRoleHolders',
    'changeRole',
    'getAuditFeed',
  ])
    assert.match(
      client,
      new RegExp(`export (const|async function|function) ${name}\\b`),
      name,
    );
  for (const path of [
    '/v1/admin/me',
    '/v1/admin/roles',
    '/v1/admin/role-changes',
    '/v1/admin/audit',
  ])
    assert.ok(client.includes(path), path);
});

test('AC15/AC18: the new admin sources never log, show emails or use hex colours', () => {
  const src = newSources();
  assert.ok(src.trim().length > 0, 'sources exist');
  assert.doesNotMatch(src, /console\.(log|info|warn|error|debug)/);
  assert.doesNotMatch(src, /type="email"|type: 'email'|\.email\b/);
  assert.doesNotMatch(src, /#(?:[0-9a-f]{6}|[0-9a-f]{8})\b/i);
  // Logical properties only in inline styles.
  assert.doesNotMatch(
    src,
    /\b(marginLeft|marginRight|paddingLeft|paddingRight|textAlign: ?'(left|right)'|left:|right:)/,
  );
});

// --- Round 2: focus, live region and form details ---------------------------------------

test('AC17: the result live region is always rendered and focusable, and CSS never hides it', async () => {
  const html = await roles(holderList);
  const region = html.match(/<p[^>]*role="status"[^>]*>/)?.[0];
  assert.ok(region, 'role="status" region rendered with no result yet');
  assert.match(region, /aria-live="polite"/);
  assert.match(region, /tabindex="-1"/i);
  const css = source('./styles.css');
  assert.doesNotMatch(
    css,
    /\.admin-result:empty\s*\{[^}]*display:\s*none/,
    'an empty region stays in the accessibility tree',
  );
  assert.doesNotMatch(
    css,
    /\.admin-result[^{]*\{[^}]*(display:\s*none|visibility:\s*hidden)/,
  );
});

test('AC17: after Confirm focus moves to the result; retryable errors keep the dialog and its reason', () => {
  const src = source('./admin/roles/roles-view.tsx');
  // The result paragraph is focused once the dialog has closed.
  assert.match(src, /ref=\{resultRef\}/);
  assert.match(src, /resultRef\.current\?\.focus\(\)/);
  // rate_limited and unavailable stay in the dialog, announced and focused.
  assert.match(src, /error === 'rate_limited' \|\| error === 'unavailable'/);
  assert.match(src, /ref=\{dialogErrorRef\}[\s\S]*?role="alert"/);
  assert.match(src, /dialogErrorRef\.current\?\.focus\(\)/);
  // An invalid row reason moves focus to its textarea.
  assert.match(src, /rowReasonRef\.current\?\.focus\(\)/);
  // user_not_found and self_change from the form mark the User ID field.
  assert.match(src, /\['user_not_found', 'self_change'\]/);
  assert.match(src, /userError \? t\.errors\[userError\]/);
});

test('AC16/AC17: the reason is marked required, one line, and both reason fields count like the schema', async () => {
  const t = await copy();
  const rolesPage = (t.en as unknown as { rolesPage: Record<string, string> })
    .rolesPage;
  assert.match(rolesPage.reasonLabel, /required/);
  const ar = (t.ar as unknown as { rolesPage: Record<string, string> })
    .rolesPage;
  assert.ok(ar.reasonLabel.includes('مطلوب'));
  const page = plain(await roles(holderList));
  assert.ok(page.includes(rolesPage.reasonOneLine), 'one-line hint');
  assert.ok(page.includes('Characters remaining: 500'));
  const src = source('./admin/roles/roles-view.tsx');
  assert.match(
    src,
    /normalize\('NFC'\)\.trim\(\)/,
    'counted after NFC and trim',
  );
  assert.match(src, /event\.key === 'Enter'/, 'Enter adds no line break');
  assert.equal(
    (src.match(/onKeyDown=\{oneLine\}/g) ?? []).length,
    2,
    'both reason fields',
  );
  assert.equal(
    (src.match(/<ReasonCounter/g) ?? []).length,
    2,
    'the row Revoke dialog has a counter too',
  );
});

test('AC16: the holders table has an accessible name', async () => {
  const t = await copy();
  const html = await roles(holderList);
  const caption = html.match(/<caption[^>]*>([^<]*)<\/caption>/)?.[1];
  assert.equal(
    caption,
    (t.en as unknown as { rolesPage: { holdersTitle: string } }).rolesPage
      .holdersTitle,
  );
});

test('AC16: role badges are a labelled list, one item per role', async () => {
  const html = await nav({ ...none, admin: true, editor: true }, 'roles');
  const list = html.match(/<ul[^>]*class="admin-badges"[^>]*>([\s\S]*?)<\/ul>/);
  assert.ok(list, 'badges list');
  assert.match(list[0], /aria-label="Your roles"/);
  assert.equal((list[1].match(/<li/g) ?? []).length, 2);
});

test('AC16: unavailable states offer a reload; the audit page uses its own copy and handles an expired cursor', async () => {
  const t = (await copy()) as unknown as Record<
    Locale,
    {
      reload: string;
      errors: Record<string, string>;
      auditPage: Record<string, string>;
    }
  >;
  const rolesFailed = plain(await roles(null));
  assert.ok(rolesFailed.includes(t.en.reload), 'roles reload link');
  const auditFailed = await audit(null);
  assert.ok(plain(auditFailed).includes(t.en.auditPage.unavailable));
  assert.ok(plain(auditFailed).includes(t.en.reload));
  assert.equal(plain(auditFailed).includes('Roles are unavailable'), false);
  const expired = await wrap(
    createElement(await component('./admin/audit/audit-view', 'AuditView'), {
      locale: 'en',
      feed: null,
      older: true,
      expired: true,
    } as never),
  );
  assert.ok(plain(expired).includes(t.en.auditPage.expired));
  assert.equal(linkTo(expired, '/admin/audit').length, 1, 'back to newest');
  const refusal = await component('./admin/admin-nav', 'AdminRefusal');
  const signIn = plain(
    wrap(
      createElement(refusal, {
        locale: 'en',
        error: 'unauthenticated',
        next: '/admin/audit',
      } as never),
    ),
  );
  assert.ok(signIn.includes(t.en.auditPage.signInNeeded));
  assert.equal(signIn.includes('manage roles'), false);
  const down = wrap(
    createElement(refusal, {
      locale: 'ar',
      error: 'unavailable',
      next: '/admin/audit',
    } as never),
  );
  assert.ok(plain(down).includes(t.ar.auditPage.unavailable));
  assert.ok(plain(down).includes(t.ar.reload));
  const page = source('./admin/audit/page.tsx');
  assert.match(page, /error === 'invalid_request'/);
});

test('AC16: the roles and audit pages fetch their data with the roles, and a role change waits 10 s', () => {
  for (const [path, fetcher] of [
    ['./admin/roles/page.tsx', 'getRoleHolders()'],
    ['./admin/audit/page.tsx', 'getAuditFeed(cursor)'],
  ]) {
    const page = source(path);
    const all = page.match(/Promise\.all\(\[[\s\S]*?\]\)/)?.[0] ?? '';
    assert.ok(all.includes('getAdminMe()'), `${path} me`);
    assert.ok(all.includes(fetcher), `${path} data in parallel`);
  }
  const client = source('./api-client.ts');
  assert.match(client, /const adminWriteTimeoutMs = 10000;/);
  assert.match(
    client,
    /body \? adminWriteTimeoutMs : timeoutMs/,
    'the role POST uses the admin write timeout',
  );
});
