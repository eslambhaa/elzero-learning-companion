import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import Module from 'node:module';
import { fileURLToPath } from 'node:url';
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';

// #37 (37c) AC20-AC22 (static part): the Rewards, Certificates and Rubrics
// admin pages, their tabs and the three new events on /admin/audit, in
// English and Arabic.
// Contract (beyond the spec):
// - apps/web/app/admin/actions-copy.ts exports adminActionsCopy.en / .ar,
//   with `nav` (rewards, certificates, rubrics), `rewards.errors` and
//   `certificates.errors` (one key per API problem code the page shows).
//   The other strings may sit under any key; the Arabic copy has the same
//   keys. Labels of the three audit actions sit in adminRolesCopy.actions
//   or adminActionsCopy.actions.
// - AdminNav (admin-nav.tsx) takes `current: 'rewards' | 'certificates' |
//   'rubrics'` too.
// - apps/web/app/admin/rewards/rewards-view.tsx exports RewardsView({
//   locale, config, actions, initial? }) where `config` is the GET
//   /v1/admin/rewards-config body (null when that fetch failed) and
//   `initial` an optional GET /v1/admin/xp body shown as the lookup result.
// - apps/web/app/admin/certificates/certificates-view.tsx exports
//   CertificatesView({ locale, actions, adminId, initial? }) where `initial`
//   is a certificate of the GET /v1/admin/certificates body, null for a
//   lookup that found nothing, or undefined before any lookup; `adminId` is
//   the signed-in admin (no Revoke on their own certificate).
// - apps/web/app/admin/rubrics/rubrics-view.tsx exports RubricsView({
//   locale, rubrics }) where `rubrics` is the GET /v1/admin/rubrics body or
//   null when that fetch failed.
// Modules are loaded lazily, by a computed path, so each test fails on its
// own while they are missing. Interactive facts (dialog, live region,
// server actions) are read from the source, as in admin-reviews.test.ts.
const me = '7d8e9f0a-1b2c-4d3e-8f4a-5b6c7d8e9f0a';
const learner = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const ledgerA = '6f1c2a4e-8b0d-4c3e-9a1f-2b3c4d5e6f70';
const ledgerB = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const ledgerC = '3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f';
const ledgerD = '0b1c2d3e-4f50-4617-8899-aabbccddeeff';
const versionId = '5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b';
const canonical = '0123456789abcdefghjkmnpqrstvwxyz';
const display = '0123-4567-89AB-CDEF-GHJK-MNPQ-RSTV-WXYZ';
const reasonText = 'Copied project from another learner';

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

// Test harness only, as in admin-reviews.test.ts.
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
type Json = Record<string, unknown>;
type Copy = {
  nav: Record<string, string>;
  rewards: { errors: Record<string, string> } & Json;
  certificates: { errors: Record<string, string> } & Json;
} & Json;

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
  const { adminActionsCopy } = await load('./admin/actions-copy');
  assert.ok(adminActionsCopy, 'adminActionsCopy');
  return adminActionsCopy as Record<Locale, Copy>;
}
async function rolesCopy() {
  const { adminRolesCopy } = await load('./admin/roles-copy');
  return adminRolesCopy as Record<Locale, Json>;
}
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
const at = (value: unknown, path: string) =>
  path
    .split('.')
    .reduce<unknown>(
      (v, k) => (v && typeof v === 'object' ? (v as Json)[k] : undefined),
      value,
    );
// The Arabic string at the key path of an English string of the copy.
async function arOf(en: string) {
  const t = await copy();
  const path = keysOf(t.en).find((p) => at(t.en, p) === en);
  assert.ok(path, `no copy key holds "${en}"`);
  const ar = at(t.ar, path);
  assert.equal(typeof ar, 'string', `Arabic for ${en}`);
  return ar as string;
}
// The English copy string that starts with `start` (for strings with a
// placeholder such as "Reversed on {date}").
async function enStarting(start: string) {
  const found = valuesOf((await copy()).en).find((s) => s.startsWith(start));
  assert.ok(found, `a string starting "${start}"`);
  return found;
}
const arabic = /[\u0600-\u06ff]/;
const arabicDigits = /[\u0660-\u0669]/;

const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replaceAll('&#x27;', "'")
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&')
    .replaceAll('&gt;', '>')
    .replaceAll('&lt;', '<')
    .replace(/\s+/g, ' ');
const attrsOf = (html: string, tag: string, inner: string) =>
  [...html.matchAll(new RegExp(`<${tag}(\\s[^>]*)?>([^<]*)</${tag}>`, 'g'))]
    .filter((m) => m[2] === inner)
    .map((m) => m[1] ?? '');
const isolatedId = (html: string, id: string) =>
  attrsOf(html, 'bdi', id).some(
    (a) => /dir="ltr"/.test(a) && /class="[^"]*\bmono\b/.test(a),
  );
const shortId = (html: string, id: string) =>
  [...html.matchAll(/<bdi(\s[^>]*)>([^<]*)<\/bdi>/g)].some(
    (m) =>
      /dir="ltr"/.test(m[1]) &&
      /class="[^"]*\bmono\b/.test(m[1]) &&
      m[2].replace(/\u2026|\.\.\./, '').length >= 8 &&
      id.startsWith(m[2].replace(/\u2026|\.\.\./, '')),
  );
const autoDir = (html: string, inner: string) =>
  attrsOf(html, 'bdi', inner).some((a) => /dir="auto"/.test(a));
const buttons = (html: string) =>
  [...html.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)].map((m) => ({
    attrs: m[1],
    text: plain(m[2]).trim(),
  }));
const buttonsNamed = (html: string, name: string) =>
  buttons(html).filter((b) => b.text === name);
const links = (html: string) =>
  [...html.matchAll(/<a\s([^>]*)>([\s\S]*?)<\/a>/g)].map((m) => ({
    attrs: m[1],
    text: plain(m[2]).trim(),
  }));
const linkTo = (html: string, href: string) =>
  links(html).filter((a) => a.attrs.includes(`href="${href}"`));
const source = (path: string) => {
  const url = new URL(path, import.meta.url);
  return existsSync(url) ? readFileSync(url, 'utf8') : '';
};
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

// --- Fixtures ------------------------------------------------------------------------

const config = {
  version: 1,
  xp: { assignment_pass: 20, project_accepted: 60, placement_pass: 30 },
  levels: [0, 50, 120, 220, 350, 520, 740, 1000],
  challenges: [
    {
      key: 'weekly_verified_passes',
      kind: 'weekly',
      version: 1,
      xp: 25,
      target: 2,
      effectiveFrom: '2026-01-01',
    },
    {
      key: 'monthly_verified_passes',
      kind: 'monthly',
      version: 1,
      xp: 75,
      target: 6,
      effectiveFrom: '2026-01-01',
    },
  ],
};
const row = (id: string, extra: Json = {}) => ({
  id,
  entryKind: 'award',
  eventKind: 'project_accepted',
  sourceId: 'css.grid-project',
  awardVersion: 1,
  xp: 60,
  createdAt: '2026-12-01T09:00:00.000Z',
  reversesId: null,
  reversedAt: null,
  reversible: true,
  ...extra,
});
const xp = (more = false) => ({
  userId: learner,
  balance: 105,
  level: 2,
  nextLevelAt: 120,
  rows: [
    row(ledgerD, {
      entryKind: 'reversal',
      eventKind: 'assignment_pass',
      sourceId: 'html.task-1',
      xp: -20,
      reversesId: ledgerC,
      reversible: false,
      createdAt: '2026-12-05T09:00:00.000Z',
    }),
    row(ledgerC, {
      eventKind: 'assignment_pass',
      sourceId: 'html.task-1',
      xp: 20,
      reversedAt: '2026-12-05T09:00:00.000Z',
      reversible: false,
    }),
    row(ledgerB, {
      eventKind: 'challenge_verified',
      sourceId: 'weekly_verified_passes:2026-11-28',
      xp: 25,
      reversible: false,
    }),
    row(ledgerA),
  ],
  more,
});
const certificate = (extra: Json = {}) => ({
  userId: learner,
  verificationCode: canonical,
  printedName: 'Zainab Ahmed',
  status: 'active',
  issuedAt: '2026-11-20T08:00:00.000Z',
  revokedAt: null,
  contentVersionId: versionId,
  ...extra,
});
const rubrics = {
  versions: [
    {
      version: 4,
      status: 'draft',
      createdAt: '2026-12-10T08:00:00.000Z',
      total: 90,
      criteria: [
        { key: 'correctness', maxPoints: 50, position: 1 },
        { key: 'code_quality', maxPoints: 40, position: 2 },
      ],
      approval: null,
    },
    {
      version: 2,
      status: 'approved',
      createdAt: '2026-12-01T08:00:00.000Z',
      total: 100,
      criteria: [{ key: 'correctness', maxPoints: 100, position: 1 }],
      approval: {
        occurredAt: '2026-12-02T08:00:00.000Z',
        by: 'operator',
        reason: 'Rubric for the spring cohort',
      },
    },
    {
      version: 1,
      status: 'approved',
      createdAt: '2026-11-01T08:00:00.000Z',
      total: 100,
      criteria: [
        { key: 'correctness', maxPoints: 40, position: 1 },
        { key: 'structure_semantics', maxPoints: 25, position: 2 },
        { key: 'styling_responsive', maxPoints: 20, position: 3 },
        { key: 'code_quality', maxPoints: 15, position: 4 },
      ],
      approval: null,
    },
  ],
};

const nav = async (roles: Roles, current: string, locale: Locale = 'en') =>
  wrap(
    createElement(await component('./admin/admin-nav', 'AdminNav'), {
      locale,
      roles,
      current,
    } as never),
  );
const rewardsView = async (props: Json = {}, locale: Locale = 'en') =>
  wrap(
    createElement(
      await component('./admin/rewards/rewards-view', 'RewardsView'),
      { locale, config, actions, ...props } as never,
    ),
  );
const certificatesView = async (props: Json = {}, locale: Locale = 'en') =>
  wrap(
    createElement(
      await component(
        './admin/certificates/certificates-view',
        'CertificatesView',
      ),
      { locale, actions, adminId: me, ...props } as never,
    ),
  );
const rubricsView = async (props: Json = {}, locale: Locale = 'en') =>
  wrap(
    createElement(
      await component('./admin/rubrics/rubrics-view', 'RubricsView'),
      { locale, rubrics, ...props } as never,
    ),
  );

// --- Copy -----------------------------------------------------------------------------

test('AC20: the English strings from the spec are in actions-copy', async () => {
  const en = valuesOf((await copy()).en);
  for (const s of [
    'Rewards',
    'Certificates',
    'Rubrics',
    'Rewards configuration',
    'Placeholder values, to be calibrated before launch.',
    'Changed only through a code change. Stored awards keep the version they were given under.',
    'Learner XP',
    'Reverse',
    'Revoke',
    'Active',
    'Reversal',
    'Challenge award: reversed automatically when its evidence is',
    'Showing the newest 100',
    "The badge and any challenge award that depended on it are taken back too. The pass itself and the learner's progress do not change.",
    'Visible in the audit log only. Do not write personal data.',
    'Already reversed.',
    'You cannot reverse your own XP.',
    'Valid',
    'No certificate found.',
    'This is permanent. The public verification page will show Revoked, and this learner can never be issued another certificate.',
    'Revoke permanently',
    'You cannot revoke your own certificate.',
    'Approved when the database was set up',
    'The owner approves rubric versions in the database. New reviews use the newest approved version; reviews already started keep theirs.',
    'Confirm',
    'Back',
  ])
    assert.ok(en.includes(s), s);
  for (const start of [
    'Reversed on',
    'Revoked on',
    'Approved on',
    'Cannot be approved: the total is',
  ])
    await enStarting(start);
});

test('AC20: error keys exist in both languages; Arabic has every key and is translated', async () => {
  const t = await copy();
  for (const locale of ['en', 'ar'] as const) {
    for (const key of ['rewards', 'certificates', 'rubrics'])
      assert.ok(t[locale].nav?.[key], `${locale} nav.${key}`);
    for (const error of [
      'forbidden',
      'self_change',
      'ledger_entry_not_found',
      'not_reversible',
      'user_not_found',
      'invalid_request',
      'rate_limited',
      'unavailable',
    ])
      assert.ok(
        t[locale].rewards?.errors?.[error],
        `${locale} rewards.errors.${error}`,
      );
    for (const error of [
      'forbidden',
      'self_change',
      'certificate_not_found',
      'invalid_request',
      'rate_limited',
      'unavailable',
    ])
      assert.ok(
        t[locale].certificates?.errors?.[error],
        `${locale} certificates.errors.${error}`,
      );
  }
  assert.equal(
    t.en.rewards.errors.self_change,
    'You cannot reverse your own XP.',
  );
  assert.equal(
    t.en.certificates.errors.self_change,
    'You cannot revoke your own certificate.',
  );
  assert.deepEqual(keysOf(t.ar).sort(), keysOf(t.en).sort());
  const en = valuesOf(t.en);
  for (const value of valuesOf(t.ar))
    assert.ok(
      arabic.test(value) ||
        !en.includes(value) ||
        /^[\d\s.:%()/{}\u2013\u2192+-]*$|^UTC$|^XP$|^ID$/.test(value),
      `untranslated Arabic: ${value}`,
    );
});

test('AC20/AC22: no actions string asks for or shows an email, and none has an emoji', async () => {
  const t = await copy();
  for (const value of [...valuesOf(t.en), ...valuesOf(t.ar)]) {
    assert.doesNotMatch(value, /e-?mail|@|البريد/i, value);
    assert.doesNotMatch(value, /\p{Extended_Pictographic}/u, value);
  }
});

// --- Navigation -----------------------------------------------------------------------------

test('AC20: the sub-navigation shows Rewards, Certificates and Rubrics to admins only, after Roles and Audit log', async () => {
  const t = await copy();
  const admin = await nav({ ...none, admin: true }, 'rewards');
  const hrefs = links(admin)
    .map((a) => /href="([^"]+)"/.exec(a.attrs)?.[1])
    .filter(Boolean);
  assert.deepEqual(
    hrefs.filter((h) => h !== '/admin' && h !== '/admin/reviews'),
    [
      '/admin/roles',
      '/admin/audit',
      '/admin/rewards',
      '/admin/certificates',
      '/admin/rubrics',
      '/admin/analytics',
    ],
  );
  assert.equal(linkTo(admin, '/admin/rewards')[0].text, t.en.nav.rewards);
  assert.equal(
    linkTo(admin, '/admin/certificates')[0].text,
    t.en.nav.certificates,
  );
  assert.equal(linkTo(admin, '/admin/rubrics')[0].text, t.en.nav.rubrics);
  for (const roles of [
    { ...none, editor: true, publisher: true },
    { ...none, reviewer: true },
    { ...none, moderator: true },
  ]) {
    const html = await nav(roles, 'content');
    for (const href of [
      '/admin/rewards',
      '/admin/certificates',
      '/admin/rubrics',
    ])
      assert.equal(
        linkTo(html, href).length,
        0,
        `${href} for ${JSON.stringify(roles)}`,
      );
  }
});

test('AC20: the current tab is marked for each new page, and only it', async () => {
  for (const [current, href] of [
    ['rewards', '/admin/rewards'],
    ['certificates', '/admin/certificates'],
    ['rubrics', '/admin/rubrics'],
  ]) {
    const html = await nav({ ...none, admin: true, reviewer: true }, current);
    assert.match(linkTo(html, href)[0]?.attrs ?? '', /aria-current="page"/);
    assert.equal(
      (html.match(/aria-current="page"/g) ?? []).length,
      1,
      `one current tab on ${current}`,
    );
  }
  const ar = await nav({ ...none, admin: true }, 'rubrics', 'ar');
  assert.equal(
    linkTo(ar, '/admin/rubrics')[0]?.text,
    (await copy()).ar.nav.rubrics,
  );
  assert.ok(arabic.test((await copy()).ar.nav.rubrics));
});

// --- /admin/rewards ----------------------------------------------------------------------------

test('AC20: the rewards configuration shows XP per event, levels and challenges with the notes', async () => {
  const html = await rewardsView();
  const page = plain(html);
  for (const s of [
    'Rewards configuration',
    'Placeholder values, to be calibrated before launch.',
    'Changed only through a code change. Stored awards keep the version they were given under.',
  ])
    assert.ok(page.includes(s), s);
  for (const n of ['20', '60', '30', '1,000', '740', '25', '75'])
    assert.ok(page.includes(n), `number ${n}`);
  assert.ok(page.includes('2026'), 'effective from');
  assert.ok(
    page.includes('weekly_verified_passes') || /weekly/i.test(page),
    'challenge named',
  );
  assert.ok(
    (html.match(/<table/g) ?? []).length >= 2,
    'levels and challenges tables',
  );
  assert.ok(/<th[^>]*scope="col"/.test(html), 'column headers');
});

test('AC20: the learner XP lookup has a labelled ltr User ID field and no id in a link', async () => {
  const html = await rewardsView();
  const page = plain(html);
  assert.ok(page.includes('Learner XP'));
  const input = /<input[^>]*name="userId"[^>]*>/.exec(html)?.[0] ?? '';
  assert.ok(input, 'userId input');
  assert.match(input, /dir="ltr"/);
  const id = /id="([^"]+)"/.exec(input)?.[1];
  assert.ok(id && html.includes(`for="${id}"`), 'labelled');
  assert.doesNotMatch(html, /href="[^"]*userId=/, 'no user id in a URL');
});

test('AC20: the ledger shows balance, level, signed XP, isolated ids and the four statuses', async () => {
  const html = await rewardsView({ initial: xp() });
  const page = plain(html);
  assert.ok(isolatedId(html, learner), 'learner id isolated');
  assert.ok(page.includes('105'), 'balance');
  assert.ok(page.includes('+60') || page.includes('+20'), 'signed positive XP');
  assert.ok(/[-\u2212]20/.test(page), 'signed negative XP');
  assert.ok(page.includes('Active'), 'active row');
  assert.ok(page.includes('Reversed on'), 'reversed row');
  assert.ok(page.includes('Reversal'), 'reversal row');
  assert.ok(
    page.includes(
      'Challenge award: reversed automatically when its evidence is',
    ),
    'challenge row',
  );
  assert.ok(
    [...html.matchAll(/<bdi(\s[^>]*)>([^<]*)<\/bdi>/g)].some(
      (m) => m[2] === 'css.grid-project',
    ),
    'source in a <bdi>',
  );
  assert.doesNotMatch(page, /Showing the newest 100/);
  assert.ok(
    plain(await rewardsView({ initial: xp(true) })).includes(
      'Showing the newest 100',
    ),
  );
});

test('AC20: Reverse appears only on reversible rows', async () => {
  const html = await rewardsView({ initial: xp() });
  assert.equal(buttonsNamed(html, 'Reverse').length, 1, 'one Reverse');
  const locked = await rewardsView({
    initial: {
      ...xp(),
      rows: xp().rows.map((r) => ({ ...r, reversible: false })),
    },
  });
  assert.equal(buttonsNamed(locked, 'Reverse').length, 0);
});

test('AC21: Reverse opens a modal dialog with the consequence line, a required counted reason and Confirm/Back; results are announced', () => {
  const src = sourcesIn('./admin/rewards/');
  assert.ok(src.trim().length > 0, 'rewards sources exist');
  assert.match(
    src,
    /import \{[^}]*\bModalDialog\b[^}]*\} from '@elzero\/ui'|showModal\(\)/,
    'modal dialog (focus trapped, Esc closes, focus returns)',
  );
  assert.match(
    src,
    /xpReversalBodySchema|adminReasonSchema/,
    'client check mirrors the contract',
  );
  assert.match(src, /required/);
  assert.match(src, /aria-describedby/);
  assert.match(src, /aria-live="polite"|role="status"/);
  assert.match(src, /challengesTakenBack/);
});

test('AC22: /admin/rewards renders in Arabic with Arabic labels, ar-EG digits and isolated ids', async () => {
  const html = await rewardsView({ initial: xp() }, 'ar');
  const page = plain(html);
  assert.ok(page.includes(await arOf('Rewards configuration')));
  assert.ok(page.includes(await arOf('Active')));
  assert.equal(page.includes('Rewards configuration'), false);
  assert.ok(arabicDigits.test(page), 'ar-EG digits');
  assert.ok(isolatedId(html, learner));
});

test('AC20: a failed configuration fetch shows one alert and the lookup still works', async () => {
  const html = await rewardsView({ config: null });
  assert.equal((html.match(/role="alert"/g) ?? []).length, 1);
  assert.match(html, /name="userId"/);
});

// --- /admin/certificates ----------------------------------------------------------------------

test('AC20: the certificate lookup offers User ID or verification code as a radio choice', async () => {
  const html = await certificatesView();
  const radios = [...html.matchAll(/<input[^>]*type="radio"[^>]*>/g)].map(
    (m) => m[0],
  );
  assert.equal(radios.length, 2, 'two radios');
  assert.ok(radios.every((r) => /name="[^"]+"/.test(r)));
  assert.equal(
    new Set(radios.map((r) => /name="([^"]+)"/.exec(r)?.[1])).size,
    1,
    'one group',
  );
  assert.match(html, /<fieldset/);
  assert.match(html, /<legend/);
  assert.doesNotMatch(plain(html), /No certificate found\./);
});

test('AC20: an active certificate card shows Valid, the name, the display code, dates, edition and user id, and Revoke', async () => {
  const html = await certificatesView({ initial: certificate() });
  const page = plain(html);
  assert.ok(page.includes('Valid'));
  assert.ok(autoDir(html, 'Zainab Ahmed'), 'printed name in <bdi dir="auto">');
  assert.ok(isolatedId(html, display), 'display code isolated');
  assert.ok(isolatedId(html, learner), 'user id isolated');
  assert.ok(isolatedId(html, versionId), 'edition id isolated');
  assert.ok(page.includes('2026'), 'issued date');
  assert.equal(buttonsNamed(html, 'Revoke').length, 1, 'Revoke');
});

test('AC20: a revoked certificate shows "Revoked on <date>" and no Revoke; the admin\'s own has no Revoke; none found says so', async () => {
  const revoked = plain(
    await certificatesView({
      initial: certificate({
        status: 'revoked',
        revokedAt: '2026-12-11T10:00:00.000Z',
      }),
    }),
  );
  assert.ok(revoked.includes('Revoked on'));
  assert.doesNotMatch(revoked, /\bValid\b/);
  assert.equal(
    buttonsNamed(
      await certificatesView({
        initial: certificate({
          status: 'revoked',
          revokedAt: '2026-12-11T10:00:00.000Z',
        }),
      }),
      'Revoke',
    ).length,
    0,
  );
  const own = await certificatesView({ initial: certificate({ userId: me }) });
  assert.equal(buttonsNamed(own, 'Revoke').length, 0, 'own certificate');
  assert.ok(
    plain(await certificatesView({ initial: null })).includes(
      'No certificate found.',
    ),
  );
});

test('AC21: Revoke opens a modal dialog with the permanence line, a required reason, a danger "Revoke permanently" and Back', () => {
  const src = sourcesIn('./admin/certificates/');
  assert.ok(src.trim().length > 0, 'certificates sources exist');
  assert.match(
    src,
    /import \{[^}]*\bModalDialog\b[^}]*\} from '@elzero\/ui'|showModal\(\)/,
  );
  assert.match(src, /danger/, 'danger style');
  assert.match(src, /certificateRevocationBodySchema|adminReasonSchema/);
  assert.match(src, /normalizeVerificationCode|formatVerificationCode/);
  assert.match(src, /aria-live="polite"|role="status"/);
});

test('AC22: /admin/certificates renders in Arabic with Arabic labels and isolated codes', async () => {
  const html = await certificatesView({ initial: certificate() }, 'ar');
  const page = plain(html);
  assert.ok(page.includes(await arOf('Valid')));
  assert.equal(page.includes('Valid'), false);
  assert.ok(isolatedId(html, display));
  assert.ok(arabicDigits.test(page), 'ar-EG digits');
});

// --- /admin/rubrics ---------------------------------------------------------------------------------

test('AC20: rubrics show one card per version, newest first, with criteria labels, totals and approval lines', async () => {
  const html = await rubricsView();
  const page = plain(html);
  const { adminReviewsCopy } = await load('./admin/reviews-copy');
  const labels = (adminReviewsCopy as Record<Locale, { criteria: Json }>).en
    .criteria;
  assert.ok(
    page.includes(String(labels.correctness)),
    'criterion label reused',
  );
  assert.ok(page.includes(String(labels.styling_responsive)));
  assert.ok(
    page.includes(
      'The owner approves rubric versions in the database. New reviews use the newest approved version; reviews already started keep theirs.',
    ),
  );
  assert.ok(page.includes('Approved when the database was set up'), 'v1');
  assert.ok(page.includes('Approved on'), 'v2 approval');
  assert.ok(page.includes('Rubric for the spring cohort'), 'approval reason');
  assert.ok(autoDir(html, 'Rubric for the spring cohort'), 'reason isolated');
  assert.ok(
    page.includes('Cannot be approved: the total is 90'),
    'draft note with its total',
  );
  const first = page.search(/Cannot be approved/);
  const v1Line = page.indexOf('Approved when the database was set up');
  assert.ok(first < v1Line, 'newest first');
  assert.doesNotMatch(page, /postgres|operator_name/);
  const owner = plain(
    await rubricsView({
      rubrics: { versions: [rubrics.versions[1]] },
    }),
  );
  assert.doesNotMatch(owner, /Cannot be approved/);
  assert.equal(buttons(html).length, 0, 'read-only');
});

test('AC20: a failed rubric fetch shows one alert; Arabic renders with Arabic labels', async () => {
  const failed = await rubricsView({ rubrics: null });
  assert.equal((failed.match(/role="alert"/g) ?? []).length, 1);
  const ar = plain(await rubricsView({}, 'ar'));
  assert.ok(ar.includes(await arOf('Approved when the database was set up')));
  assert.ok(arabicDigits.test(ar));
});

// --- /admin/audit -------------------------------------------------------------------------------------

const base = {
  role: null,
  contentVersionId: null,
  reviewId: null,
  xpLedgerId: null,
  xpDelta: null,
  rubricVersion: null,
};
const events = [
  {
    ...base,
    // #115: event ids are `${src}-${uuid}`.
    id: '3-00000000-0000-4000-8000-000000000009',
    occurredAt: '2026-12-12T10:00:09.000Z',
    action: 'xp.reverse',
    actor: { kind: 'user', userId: me },
    targetUserId: learner,
    reason: reasonText,
    xpLedgerId: ledgerA,
    xpDelta: -60,
  },
  {
    ...base,
    id: '3-00000000-0000-4000-8000-000000000008',
    occurredAt: '2026-12-12T10:00:08.000Z',
    action: 'certificate.revoke',
    actor: { kind: 'operator' },
    targetUserId: learner,
    reason: 'Fraud confirmed',
  },
  {
    ...base,
    id: '3-00000000-0000-4000-8000-000000000007',
    occurredAt: '2026-12-12T10:00:07.000Z',
    action: 'rubric.approve',
    actor: { kind: 'operator' },
    targetUserId: null,
    reason: null,
    rubricVersion: 2,
  },
];
const auditView = async (locale: Locale = 'en') =>
  wrap(
    createElement(await component('./admin/audit/audit-view', 'AuditView'), {
      locale,
      feed: { events, nextCursor: null },
    } as never),
  );
async function actionLabel(locale: Locale, action: string) {
  for (const t of [await rolesCopy(), (await copy()) as Record<Locale, Json>]) {
    const label = (at(t[locale], 'actions') as Json | undefined)?.[action];
    if (typeof label === 'string') return label;
  }
  assert.fail(`no ${locale} label for ${action}`);
}

test('AC20: the audit view labels the three actions and shows their details', async () => {
  const html = await auditView();
  const page = plain(html);
  for (const action of ['xp.reverse', 'certificate.revoke', 'rubric.approve'])
    assert.ok(page.includes(await actionLabel('en', action)), action);
  assert.doesNotMatch(
    page,
    /\b(xp\.reverse|certificate\.revoke|rubric\.approve)\b/,
  );
  assert.ok(/[-\u2212]60/.test(page), 'signed XP');
  assert.ok(shortId(html, ledgerA), 'ledger short id');
  assert.ok(page.includes('Certificate of'), 'certificate detail');
  assert.ok(isolatedId(html, learner), 'target isolated');
  assert.ok(page.includes('Rubric version 2'), 'rubric detail');
  assert.ok(autoDir(html, reasonText), 'reason isolated');
  assert.doesNotMatch(html, /postgres|operator_name|certificateId/);
});

test('AC22: the audit view shows the new events in Arabic', async () => {
  const page = plain(await auditView('ar'));
  for (const action of ['xp.reverse', 'certificate.revoke', 'rubric.approve']) {
    const label = await actionLabel('ar', action);
    assert.ok(arabic.test(label), `ar ${action}`);
    assert.ok(page.includes(label), action);
  }
  assert.equal(page.includes('Rubric version 2'), false);
});

// --- Pages, actions and API client ---------------------------------------------------------------

test('AC20: the three pages are wired to the API client, the nav and server actions', () => {
  const rewardsPage = source('./admin/rewards/page.tsx');
  assert.match(rewardsPage, /getAdminMe\(/);
  assert.match(rewardsPage, /getRewardsConfig\(/);
  assert.match(rewardsPage, /<AdminNav/);
  assert.match(rewardsPage, /<RewardsView/);
  const certificatesPage = source('./admin/certificates/page.tsx');
  assert.match(certificatesPage, /getAdminMe\(/);
  assert.match(certificatesPage, /<AdminNav/);
  assert.match(certificatesPage, /<CertificatesView/);
  const rubricsPage = source('./admin/rubrics/page.tsx');
  assert.match(rubricsPage, /getAdminMe\(/);
  assert.match(rubricsPage, /getRubricVersions\(/);
  assert.match(rubricsPage, /<AdminNav/);
  assert.match(rubricsPage, /<RubricsView/);
  const rewards = sourcesIn('./admin/rewards/');
  assert.match(rewards, /'use server';/);
  assert.match(rewards, /getLearnerXp\(/);
  assert.match(rewards, /reverseXp\(/);
  const certificates = sourcesIn('./admin/certificates/');
  assert.match(certificates, /'use server';/);
  assert.match(certificates, /getCertificateForAdmin\(/);
  assert.match(certificates, /revokeCertificate\(/);
  for (const dir of ['rewards', 'certificates', 'rubrics'])
    assert.ok(
      existsSync(new URL(`./admin/${dir}/loading.tsx`, import.meta.url)),
      `${dir} loading state`,
    );
});

test('AC20: the API client has the six admin action functions on their routes', () => {
  const client = source('./api-client.ts');
  for (const name of [
    'getRewardsConfig',
    'getLearnerXp',
    'reverseXp',
    'getCertificateForAdmin',
    'revokeCertificate',
    'getRubricVersions',
  ])
    assert.match(
      client,
      new RegExp(`export (const|async function|function) ${name}\\b`),
      name,
    );
  for (const path of [
    '/v1/admin/rewards-config',
    '/v1/admin/xp',
    '/v1/admin/xp-reversals',
    '/v1/admin/certificates',
    '/v1/admin/certificate-revocations',
    '/v1/admin/rubrics',
  ])
    assert.ok(client.includes(path), path);
});

test('AC22: the new sources never log, show emails, use hex colours, physical properties or raw HTML', () => {
  const src =
    source('./admin/actions-copy.ts') +
    sourcesIn('./admin/rewards/') +
    sourcesIn('./admin/certificates/') +
    sourcesIn('./admin/rubrics/');
  assert.ok(src.trim().length > 0, 'sources exist');
  assert.doesNotMatch(src, /console\.(log|info|warn|error|debug)/);
  assert.doesNotMatch(src, /type="email"|type: 'email'|\.email\b/);
  assert.doesNotMatch(src, /#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})\b/i);
  assert.doesNotMatch(
    src,
    /\b(marginLeft|marginRight|paddingLeft|paddingRight|textAlign: ?'(left|right)'|left:|right:)/,
  );
  assert.doesNotMatch(src, /dangerouslySetInnerHTML/);
});

// --- Round 2: lookups announce and move focus (Karim, 37c round 2) ----------------------

// The status region of a view: always rendered, polite, focusable.
const statusRegion = (html: string) =>
  /<p[^>]*role="status"[^>]*>([^<]*)<\/p>/.exec(html);

test('AC20/AC21: every lookup ends in an announced result and moves focus once it is rendered', () => {
  for (const [path, fn, found] of [
    ['./admin/certificates/certificates-view.tsx', 'function find(', 'card'],
    ['./admin/rewards/rewards-view.tsx', 'function lookup(', 'ledger'],
  ] as const) {
    const src = source(path);
    // Focus follows a counter in an effect, so it lands on what the lookup
    // rendered, never on the Find / Show XP button it disabled.
    assert.match(src, /setLookups\(\(n\) => n \+ 1\)/, path);
    assert.match(src, /\}, \[lookups\]\);/, path);
    assert.match(src, /resultRef\.current/, path);
    const body = src.slice(src.indexOf(fn), src.indexOf('function open'));
    assert.ok(body.length > 0, `${path} ${fn}`);
    // Every branch settles: the found result, the status region (nothing
    // found, no XP yet, or an error) or the field with its error.
    assert.match(body, new RegExp(`settleLookup\\('${found}'\\)`), path);
    assert.match(body, /settleLookup\('status'\)/, path);
    assert.match(body, /settleLookup\('field'\)/, path);
    assert.doesNotMatch(
      body,
      /Ref\.current\?\.focus\(\)/,
      `${path}: no focus before the result is rendered`,
    );
    // Each result is written to the status region.
    assert.ok(
      (body.match(/setMessage\(\{/g) ?? []).length >= 3,
      `${path}: found, empty or none, and errors are announced`,
    );
  }
  const certificates = source('./admin/certificates/certificates-view.tsx');
  assert.match(certificates, /text: k\.none \}/);
  assert.match(certificates, /text: k\.found \}/);
  const rewards = source('./admin/rewards/rewards-view.tsx');
  assert.match(rewards, /text: l\.empty \}/);
  assert.match(rewards, /text: l\.found \}/);
});

test('AC20: a certificate lookup that finds nothing says so in the polite status region; a found card heading takes focus', async () => {
  const none = await certificatesView({ initial: null });
  const region = statusRegion(none);
  assert.ok(region, 'status region');
  assert.match(region[0], /aria-live="polite"/);
  assert.match(region[0], /tabindex="-1"/);
  assert.equal(region[1], 'No certificate found.');
  assert.equal(
    (plain(none).match(/No certificate found\./g) ?? []).length,
    1,
    'said once',
  );
  const found = await certificatesView({ initial: certificate() });
  assert.match(found, /<h2[^>]*tabindex="-1"[^>]*>Certificate<\/h2>/);
  assert.equal(
    statusRegion(found)?.[1],
    '',
    'nothing announced before a lookup',
  );
  const ar = await certificatesView({ initial: null }, 'ar');
  assert.equal(statusRegion(ar)?.[1], await arOf('No certificate found.'));
});

test('AC20: a ledger with no XP says so in the polite status region; the ledger heading takes focus', async () => {
  const t = await copy();
  const empty = await rewardsView({
    initial: { ...xp(), balance: 0, rows: [] },
  });
  const region = statusRegion(empty);
  assert.ok(region, 'status region');
  assert.match(region[0], /aria-live="polite"/);
  assert.equal(region[1], at(t.en, 'rewards.lookup.empty'));
  const full = await rewardsView({ initial: xp() });
  assert.match(
    full,
    new RegExp(
      `<h3[^>]*tabindex="-1"[^>]*>${at(t.en, 'rewards.lookup.ledgerTitle')}</h3>`,
    ),
  );
  assert.equal(statusRegion(full)?.[1], '');
});

test('AC20: the result region is never display:none', () => {
  const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');
  for (const block of css.matchAll(/([^{}]*\.admin-result[^{}]*)\{([^}]*)\}/g))
    assert.doesNotMatch(block[2], /display:\s*none|visibility:\s*hidden/);
});

test('AC20/AC22: XP amounts take their unit from the copy; Arabic shows no Latin XP', async () => {
  const t = await copy();
  assert.equal(at(t.en, 'xpUnit'), 'XP');
  const html = plain(await rewardsView({ initial: xp() }, 'ar'));
  const unit = String(at(t.ar, 'xpUnit'));
  assert.ok(html.includes(unit), 'Arabic unit');
  assert.doesNotMatch(html, /\d XP\b|[٠-٩] XP\b/);
  for (const path of [
    './admin/rewards/rewards-view.tsx',
    './admin/audit/audit-view.tsx',
  ])
    assert.doesNotMatch(source(path), /<\/bdi> XP|\} XP|\)\} XP/, path);
  const audit = plain(await auditView('ar'));
  const roles = await rolesCopy();
  assert.ok(audit.includes(String(at(roles.ar, 'auditPage.xpUnit'))));
});

test('AC21: a repeat reversal that still took challenge awards back says so; the reverse dialog says it is final', async () => {
  const src = source('./admin/rewards/rewards-view.tsx');
  const confirm = src.slice(
    src.indexOf('function confirm('),
    src.indexOf('const closeDialog'),
  );
  assert.match(confirm, /r\.results\.unchanged/);
  assert.ok(
    confirm.indexOf('challengesTakenBack') <
      confirm.indexOf('r.results.unchanged'),
    'the count is read for both outcomes',
  );
  const t = await copy();
  assert.equal(
    at(t.en, 'rewards.dialog.final'),
    'A reversal cannot be undone.',
  );
  assert.match(src, /\{d\.consequence\} \{d\.final\}/);
});

test('AC20: a lookup refusal names the user ID only; each Reverse is described by its event and time; an empty action cell says None', async () => {
  const src = source('./admin/rewards/rewards-view.tsx');
  const body = src.slice(
    src.indexOf('function lookup('),
    src.indexOf('function openReverse('),
  );
  assert.match(
    body,
    /result\.error === 'invalid_request'[\s\S]*?setUserError\(form\.userInvalid\)/,
  );
  const html = await rewardsView({ initial: xp() });
  const reverse = buttons(html).find((b) => b.text === 'Reverse');
  assert.ok(reverse, 'a Reverse button');
  const ids =
    /aria-describedby="([^"]+)"/.exec(reverse.attrs)?.[1].split(' ') ?? [];
  assert.equal(ids.length, 2, 'event and time');
  for (const idref of ids) assert.ok(html.includes(`id="${idref}"`), idref);
  assert.ok(plain(html).includes('None'), 'visually hidden None');
});

test('AC22: Arabic card button and reversal status are distinct words', async () => {
  const t = await copy();
  assert.notEqual(
    at(t.ar, 'rewards.lookup.reversal'),
    at(t.ar, 'rewards.lookup.reverse'),
  );
  assert.notEqual(at(t.ar, 'certificates.card.revoke'), 'إلغاء');
});
