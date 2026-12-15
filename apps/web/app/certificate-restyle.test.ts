import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as React from 'react';
import {
  cloneElement,
  createElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';

// #85b: the certificate page /certificate and the public verification pages
// restyled to the Figma Certificate frames. Spec: .abdy/jobs/85b/spec.md.
// Behaviour does not change; these tests pin the new markup, the new copy
// keys and the new "#85b" CSS section. The 36a/36b tests
// (certificate.test.ts, certificate-print.test.ts, certificate-verify.test.ts)
// keep pinning the behaviour and stay unedited.
// Contract (beyond the spec text):
// - Every label/value row is a `.certificate-row` element whose text starts
//   with its label (label at the inline start, so first in the DOM).
// - The lock-icon privacy lines are `.certificate-privacy` elements.
// - Icons are recognised by their SVG drawing, compared with AppIcon's own
//   render of that name.
// - Pages and loading files are async server components; they render here by
//   awaiting every async component in the tree first (no DOM library).
// Modules are loaded lazily, so a broken module fails only its own tests.

// --- Harness -----------------------------------------------------------------

// The .tsx files run as CommonJS under tsx with classic JSX, so provide React
// globally and resolve @elzero/ui to its built entry, as in the other tests.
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
// A fixed session stands in for the Supabase one; null means signed out.
const sessionValue = 'session-value';
const session: { value: string | null } = { value: sessionValue };
const requireHere = createRequire(import.meta.url);
const supabaseServer = fileURLToPath(
  new URL('./supabase-server.ts', import.meta.url),
);
requireHere.cache[supabaseServer] = {
  id: supabaseServer,
  filename: supabaseServer,
  loaded: true,
  exports: {
    createSupabaseServerClient: async () => ({
      auth: {
        getSession: async () => ({
          data: {
            session: session.value ? { access_token: session.value } : null,
          },
        }),
        getUser: async () => ({ data: { user: null }, error: null }),
      },
    }),
    getSignedIn: async () => session.value !== null,
    getSignedInUserId: async () => null,
  },
} as never;
// next/headers outside a request: the locale cookie only.
const jar = new Map<string, string>();
const nextHeaders = requireHere.resolve('next/headers');
requireHere.cache[nextHeaders] = {
  id: nextHeaders,
  filename: nextHeaders,
  loaded: true,
  exports: {
    cookies: async () => ({
      get: (name: string) =>
        jar.has(name) ? { name, value: jar.get(name)! } : undefined,
      set: () => undefined,
    }),
    headers: async () => new Headers(),
  },
} as never;
const setLocale = (locale: Locale) => {
  jar.clear();
  jar.set('elzero-locale', locale);
};

type Mod = Record<string, unknown>;
const load = (path: string) => import(path) as Promise<Mod>;
async function exported<T>(path: string, name: string): Promise<T> {
  const mod = await load(path);
  assert.equal(typeof mod[name], 'function', `${path} exports ${name}`);
  return mod[name] as T;
}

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
const clean = (html: string) =>
  html
    .replace(/<!-- -->/g, '')
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
const textOf = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const wrap = (element: ReactNode) =>
  clean(
    renderToStaticMarkup(
      createElement(
        AppRouterContext.Provider,
        { value: router as never },
        element,
      ),
    ),
  );
// Awaits every async (server) component in the tree, so the result renders
// with renderToStaticMarkup. Client components are left to React.
async function expand(node: ReactNode): Promise<ReactNode> {
  if (Array.isArray(node)) return Promise.all(node.map(expand));
  if (!isValidElement(node)) return node;
  const element = node as ReactElement<{ children?: ReactNode }>;
  const type = element.type as unknown;
  if (typeof type === 'function' && type.constructor.name === 'AsyncFunction')
    return expand(
      await (type as (props: unknown) => Promise<ReactNode>)(element.props),
    );
  if (element.props && 'children' in element.props)
    return cloneElement(element, {
      children: await expand(element.props.children),
    } as never);
  return element;
}
const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');
const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The whole element that opens at `start`, nested same-name tags included. */
function outer(html: string, start: number): string {
  const tag = html.slice(start).match(/^<([a-zA-Z][\w-]*)/)?.[1];
  assert.ok(tag, 'no element at index');
  const re = new RegExp(`<${tag}\\b[^>]*>|</${tag}>`, 'g');
  re.lastIndex = start;
  let depth = 0;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    if (m[0].startsWith('</')) depth -= 1;
    else if (!m[0].endsWith('/>')) depth += 1;
    if (depth === 0) return html.slice(start, m.index + m[0].length);
  }
  return html.slice(start);
}
const classRe = (name: string) =>
  new RegExp(
    `<[a-zA-Z][\\w-]*\\b[^>]*\\bclass="(?:[^"]*\\s)?${escapeRe(name)}(?:\\s[^"]*)?"`,
    'g',
  );
function byClass(html: string, name: string): string {
  const match = classRe(name).exec(html);
  assert.ok(match, `no .${name}`);
  return outer(html, match.index);
}
const allByClass = (html: string, name: string) =>
  [...html.matchAll(classRe(name))].map((m) => outer(html, m.index));
const hasClass = (html: string, name: string) => classRe(name).test(html);
const countClass = (html: string, name: string) =>
  [...html.matchAll(classRe(name))].length;
const indexOfClass = (html: string, name: string) =>
  html.search(new RegExp(classRe(name).source));
/** The whole opening tag of the first element with class `name`, with every
 * attribute whether it comes before or after `class` (the shared `Card` writes
 * `class` first, then the rest). */
const openTag = (html: string, name: string) => {
  const match = classRe(name).exec(html);
  if (!match) return '';
  return html.slice(match.index).match(/^<[^>]*>/)?.[0] ?? '';
};
/** `html` with every element of class `name` (and its content) removed. */
function withoutClass(html: string, name: string): string {
  let out = html;
  for (let at = indexOfClass(out, name); at >= 0; at = indexOfClass(out, name))
    out = out.slice(0, at) + out.slice(at + outer(out, at).length);
  return out;
}
const attr = (attrs: string, name: string) =>
  attrs.match(new RegExp(`\\b${name}="([^"]*)"`, 'i'))?.[1];
const links = (html: string) =>
  [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map((m) => ({
    attrs: m[1]!,
    href: attr(m[1]!, 'href') ?? '',
    cls: attr(m[1]!, 'class') ?? '',
    text: textOf(m[2]!),
  }));
const withoutDialogs = (html: string) =>
  html.replace(/<dialog\b[\s\S]*?<\/dialog>/g, '');
const headings = (html: string) =>
  [...withoutDialogs(html).matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/g)].map(
    (m) => Number(m[1]),
  );
/** The text-only rows (`.certificate-row`), each as its outer HTML. */
const rows = (html: string) => allByClass(html, 'certificate-row');
const rowLabels = (html: string, labels: string[]) =>
  rows(html).map(
    (row) => labels.find((label) => textOf(row).startsWith(label)) ?? '?',
  );
function rowOf(html: string, label: string): string {
  const found = rows(html).find((row) => textOf(row).startsWith(label));
  assert.ok(found, `no .certificate-row starting with "${label}"`);
  return found;
}
const assertOrder = (html: string, parts: string[], what: string) => {
  let last = -1;
  for (const part of parts) {
    const at = html.indexOf(part, last + 1);
    assert.ok(at > last, `${what}: "${part}" after the previous part`);
    last = at;
  }
};

// Icons: an SVG is matched by its drawing, so the tests can tell `search`
// from `lock` without depending on how the view sizes it.
const svgs = (html: string) =>
  [...html.matchAll(/<svg\b([^>]*)>([\s\S]*?)<\/svg>/g)].map((m) => ({
    attrs: m[1]!,
    drawing: m[2]!.replace(/ui-icon-[\w-]+/g, 'mask'),
  }));
async function iconDrawing(name: string) {
  const { AppIcon } = (await load('@elzero/ui')) as {
    AppIcon: (props: { name: string }) => ReactElement;
  };
  const drawing = svgs(wrap(createElement(AppIcon, { name })))[0]?.drawing;
  assert.ok(drawing, `AppIcon ${name} renders an svg`);
  return drawing;
}
async function hasIcon(html: string, name: string) {
  const drawing = await iconDrawing(name);
  return svgs(html).some((svg) => svg.drawing === drawing);
}
const allIconsHidden = (html: string) =>
  svgs(html).every((svg) => /aria-hidden="true"/.test(svg.attrs));

// --- Fixtures ----------------------------------------------------------------

type Locale = 'en' | 'ar';
const locales = ['en', 'ar'] as const;
const sample = '0123456789abcdefghjkmnpqrstvwxyz';
const display = '0123-4567-89AB-CDEF-GHJK-MNPQ-RSTV-WXYZ';
const printedName = 'Eslam Bahaa';
const issuedAt = '2026-12-10T09:30:00.000Z';
const revokedAt = '2026-12-11T10:00:00.000Z';
const longDate = (iso: string, locale: Locale) =>
  new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en', {
    dateStyle: 'long',
    timeZone: 'UTC',
  }).format(new Date(iso));

// The spec's new keys (AC 25), word for word.
const added = {
  en: {
    signInLink: 'Sign in',
    publicShows:
      'The public verification page shows only the status, this name and the issue date.',
    publicAlways:
      'Anyone with the verification code can check this certificate. Turning the public check off is not available.',
    verifyStatus: 'Status',
  },
  ar: {
    signInLink: 'تسجيل الدخول',
    publicShows:
      'تعرض صفحة التحقق العامة الحالة وهذا الاسم وتاريخ الإصدار فقط.',
    publicAlways:
      'يمكن لأي شخص لديه رقم التحقق أن يتحقق من هذه الشهادة. إيقاف التحقق العام غير متاح.',
    verifyStatus: 'الحالة',
  },
} as const;
// Existing copy (unchanged), read from the module so both languages match.
type Copy = Record<string, string> & {
  verify: Record<string, string>;
};
async function copy(locale: Locale): Promise<Copy> {
  const { certificateText } = await load('./certificate/certificate-text');
  assert.ok(certificateText, 'certificateText');
  return (certificateText as Record<Locale, Copy>)[locale];
}
const pageTitle = { en: 'Certificate', ar: 'الشهادة' };
const verifyPageTitle = { en: 'Verify a certificate', ar: 'التحقق من شهادة' };

type Me =
  | { state: 'locked'; fullTrackPercent: number | null }
  | { state: 'eligible'; suggestedName: string | null }
  | {
      state: 'issued';
      certificate: {
        verificationCode: string;
        printedName: string;
        status: 'active' | 'revoked';
        issuedAt: string;
        revokedAt: string | null;
      };
    };
const issued = (status: 'active' | 'revoked' = 'active'): Me => ({
  state: 'issued',
  certificate: {
    verificationCode: sample,
    printedName,
    status,
    issuedAt,
    revokedAt: status === 'revoked' ? revokedAt : null,
  },
});
const locked = (fullTrackPercent: number | null = 50): Me => ({
  state: 'locked',
  fullTrackPercent,
});
const eligible: Me = { state: 'eligible', suggestedName: null };

async function render(me: Me | null, locale: Locale = 'en') {
  const View = await exported<React.FC<Record<string, unknown>>>(
    './certificate/certificate-view',
    'CertificateView',
  );
  return wrap(createElement(View, { locale, me, actions }));
}

type Result =
  | { status: 'active'; printedName: string; issuedAt: string }
  | { status: 'revoked'; revokedAt: string }
  | 'not_found'
  | 'rate_limited'
  | 'unavailable';
const activeResult: Result = { status: 'active', printedName, issuedAt };
const revokedResult: Result = { status: 'revoked', revokedAt };
const results: [string, Result][] = [
  ['active', activeResult],
  ['revoked', revokedResult],
  ['not_found', 'not_found'],
  ['rate_limited', 'rate_limited'],
  ['unavailable', 'unavailable'],
];
async function renderResult(result: Result, locale: Locale = 'en') {
  const View = await exported<React.FC<Record<string, unknown>>>(
    './certificates/verify/verify-view',
    'VerifyView',
  );
  return wrap(createElement(View, { locale, result, code: sample }));
}

// --- Fetch stub (the page reads) ---------------------------------------------

type Call = { url: string; method: string };
const realFetch = globalThis.fetch;
async function withFetch<T>(
  respond: (call: Call) => Response,
  run: () => Promise<T>,
): Promise<{ result: T; calls: Call[] }> {
  const calls: Call[] = [];
  globalThis.fetch = (async (url: string | URL, init: RequestInit = {}) => {
    const call = {
      url: String(url),
      method: (init.method ?? 'GET').toUpperCase(),
    };
    calls.push(call);
    return respond(call);
  }) as typeof fetch;
  process.env.NEXT_PUBLIC_API_URL = 'http://api.test';
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://supabase.test';
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'publishable-test';
  try {
    return { result: await run(), calls };
  } finally {
    globalThis.fetch = realFetch;
    session.value = sessionValue;
  }
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
async function renderDefault(path: string, props: unknown = {}) {
  const mod = await load(path);
  assert.equal(typeof mod.default, 'function', `${path} default export`);
  const element = await (mod.default as (p: unknown) => Promise<ReactNode>)(
    props,
  );
  return wrap(await expand(element));
}
/** /certificate as a whole page, with the API answering `me`. */
async function renderPage(locale: Locale, me: Me | null, signedIn = true) {
  setLocale(locale);
  if (!signedIn) session.value = null;
  return withFetch(
    () => (me ? json(200, me) : json(503, { code: 'unavailable' })),
    () => renderDefault('./certificate/page'),
  );
}

// --- AC 25: copy -----------------------------------------------------------------

test('AC25: the four new keys hold the spec text in both languages', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const want = added[locale];
    assert.equal(t.signInLink, want.signInLink, `${locale} signInLink`);
    assert.equal(t.publicShows, want.publicShows, `${locale} publicShows`);
    assert.equal(t.publicAlways, want.publicAlways, `${locale} publicAlways`);
    assert.equal(t.verify.status, want.verifyStatus, `${locale} verify.status`);
  }
});

test('AC25: the new strings claim nothing official, name no edition, share or XP, hold no number, and the Arabic has no English', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const values = [
      t.signInLink,
      t.publicShows,
      t.publicAlways,
      t.verify.status,
    ];
    for (const value of values) {
      assert.equal(typeof value, 'string', `${locale}: ${value}`);
      assert.doesNotMatch(
        value,
        /official|accredit|stamp|seal|certified|Elzero Web School|edition|share|sharing|\bXP\b|مشاركة|رسمي|معتمد|ختم|أكاديمية الزيرو|[0-9٠-٩۰-۹]/i,
        `${locale}: ${value}`,
      );
      if (locale === 'ar') assert.doesNotMatch(value, /[A-Za-z]/, value);
    }
  }
});

// --- AC 4: signed out ------------------------------------------------------------

test('AC4: signed out shows a tonal block with the sign-in text, one filled pill link to /login and the unofficial note, with no API call', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const { result: html, calls } = await renderPage(locale, null, false);
    assert.equal(calls.length, 0, `${locale}: no API call when signed out`);
    assert.equal(
      (html.match(/<h1\b/g) ?? []).length,
      1,
      `${locale}: one h1 (PageContent)`,
    );
    assert.ok(html.includes(pageTitle[locale]), `${locale}: page title`);
    const block = byClass(html, 'certificate-signed-out');
    assert.match(block, /^<div\b/, 'the block is a <div>');
    assert.ok(textOf(block).includes(t.signIn), `${locale}: sign-in text`);
    const signIn = links(html).filter(
      (l) => l.href === '/login?next=%2Fcertificate',
    );
    assert.equal(signIn.length, 1, `${locale}: one sign-in link`);
    assert.equal(signIn[0]!.text, added[locale].signInLink);
    assert.match(signIn[0]!.cls, /(^|\s)certificate-action(\s|$)/);
    assert.match(signIn[0]!.cls, /(^|\s)certificate-action-primary(\s|$)/);
    assert.ok(
      block.includes('href="/login?next=%2Fcertificate"'),
      'link in the block',
    );
    const note = byClass(html, 'certificate-note');
    assert.ok(
      textOf(note).includes(t.unofficial),
      `${locale}: unofficial note`,
    );
    assert.doesNotMatch(html, /<form|<input|certificate-document/);
  }
});

test('AC1/AC4: the page source checks sign-in before its one getCertificate() read', () => {
  const page = read('./certificate/page.tsx');
  const signedOut = page.search(/if \(!signedIn\)/);
  const reads = [...page.matchAll(/getCertificate\(/g)];
  assert.ok(signedOut >= 0, 'signed-out branch');
  assert.equal(reads.length, 1, 'one getCertificate() call');
  assert.ok(reads[0]!.index! > signedOut, 'the read comes after the branch');
  assert.match(page, /signInLink/);
  assert.match(
    page,
    /\/login\?next=%2Fcertificate|encodeURIComponent\('\/certificate'\)/,
  );
  assert.match(page, /<PageContent page="certificate">/);
  assert.match(page, /actions=\{\{ issue: issueAction \}\}/);
});

test('AC1: signed in, the page makes exactly one GET /v1/certificates/me', async () => {
  const { calls, result: html } = await renderPage('en', issued());
  assert.deepEqual(
    calls.map((c) => `${c.method} ${new URL(c.url).pathname}`),
    ['GET /v1/certificates/me'],
  );
  assert.ok(html.includes('certificate-document'), 'the issued page renders');
});

// --- AC 5, AC 21: loading --------------------------------------------------------

test('AC5: /certificate loading renders PageContent and a loading card with the status text, no spinner', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    setLocale(locale);
    const html = await renderDefault('./certificate/loading');
    assert.ok(hasClass(html, 'page-content'), `${locale}: PageContent`);
    assert.equal((html.match(/<h1\b/g) ?? []).length, 1);
    assert.ok(html.includes(pageTitle[locale]), `${locale}: page title`);
    const card = byClass(html, 'certificate-loading');
    assert.match(openTag(html, 'certificate-loading'), /^<div\b/, 'a <div>');
    assert.match(openTag(html, 'certificate-loading'), /\bcertificate-card\b/);
    assert.match(
      card,
      new RegExp(`<p role="status">${escapeRe(t.loading)}</p>`),
    );
    assert.doesNotMatch(html, /<svg|ui-progress|spinner/i);
  }
  const source = read('./certificate/loading.tsx');
  assert.match(source, /<PageContent page="certificate">/);
  assert.doesNotMatch(source, /animation|spinner|transition/i);
});

test('AC21: /certificates/verify/[code] loading renders PageContent and a verify card with the status text', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    setLocale(locale);
    const html = await renderDefault('./certificates/verify/[code]/loading');
    assert.ok(hasClass(html, 'page-content'), `${locale}: PageContent`);
    assert.ok(html.includes(verifyPageTitle[locale]), `${locale}: page title`);
    const card = byClass(html, 'certificate-verify');
    assert.match(openTag(html, 'certificate-verify'), /\bcertificate-card\b/);
    assert.match(
      card,
      new RegExp(`<p role="status">${escapeRe(t.verify.loading)}</p>`),
    );
    assert.doesNotMatch(html, /<svg|ui-progress|spinner/i);
  }
  const source = read('./certificates/verify/[code]/loading.tsx');
  assert.match(source, /<PageContent page="certificateVerify">/);
});

// --- AC 6: failed read -----------------------------------------------------------

test('AC6: a failed read shows the one warning banner, then the unofficial note, and nothing else', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const html = await render(null, locale);
    assert.equal((html.match(/ui-banner ui-tone-warning/g) ?? []).length, 1);
    assert.ok(textOf(html).includes(t.error), `${locale}: error text`);
    const banner = indexOfClass(html, 'ui-banner');
    const note = indexOfClass(html, 'certificate-note');
    assert.ok(note > banner, `${locale}: the note follows the banner`);
    assert.ok(textOf(byClass(html, 'certificate-note')).includes(t.unofficial));
    assert.doesNotMatch(html, /<form|<input|certificate-document/);
  }
});

// --- AC 7: locked ----------------------------------------------------------------

test('AC7: locked is a locked card whose h2 starts with a lock icon tile, then the percent row, the sentences, an outlined pill link to /progress and the note', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const html = await render(locked(50), locale);
    const card = byClass(html, 'certificate-locked');
    assert.match(openTag(html, 'certificate-locked'), /\bcertificate-card\b/);
    const h2 = card.match(/<h2\b[^>]*>([\s\S]*?)<\/h2>/);
    assert.ok(h2, 'locked h2');
    const tile = byClass(h2[1]!, 'certificate-icon-tile');
    assert.ok(await hasIcon(tile, 'lock'), 'lock icon in the tile');
    assert.ok(allIconsHidden(card), 'icons hidden');
    assert.ok(
      h2[1]!.indexOf('certificate-icon-tile') < h2[1]!.indexOf(t.lockedTitle),
      'the tile precedes the title',
    );
    const row = rowOf(card, t.lockedPercent);
    const percent = new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en', {
      style: 'percent',
      maximumFractionDigits: 1,
    }).format(0.5);
    assert.match(
      row,
      new RegExp(
        `<bdi\\b[^>]*>\\s*<strong>${escapeRe(percent)}</strong>\\s*</bdi>`,
      ),
      `${locale}: the percent in <bdi><strong>`,
    );
    const progress = links(card).filter((l) => l.href === '/progress');
    assert.equal(progress.length, 1, 'one link to /progress');
    assert.equal(progress[0]!.text, t.progressLink);
    assert.match(progress[0]!.cls, /(^|\s)certificate-action(\s|$)/);
    assert.doesNotMatch(
      progress[0]!.cls,
      /certificate-action-primary/,
      'outlined',
    );
    assertOrder(
      card,
      [
        t.lockedTitle,
        t.lockedPercent,
        t.coreOnly,
        t.quizzesLater,
        t.progressLink,
        t.unofficial,
      ],
      locale,
    );
    assert.doesNotMatch(card, /role="progressbar"|<progress\b|ui-progress-bar/);
  }
});

test('AC7: the locked percent keeps its value inside <bdi><strong> (rounded down) and null says not available', async () => {
  for (const [value, shown] of [
    [50, '50%'],
    [99.96, '99.9%'],
    [100 / 3, '33.3%'],
  ] as const) {
    const html = await render(locked(value));
    assert.match(
      rowOf(html, 'Your Full Track progress'),
      new RegExp(
        `<bdi\\b[^>]*>\\s*<strong>${escapeRe(shown)}</strong>\\s*</bdi>`,
      ),
      `${value} -> ${shown}`,
    );
  }
  for (const locale of locales) {
    const t = await copy(locale);
    const row = rowOf(await render(locked(null), locale), t.lockedPercent);
    assert.ok(textOf(row).includes(t.notAvailable), `${locale}: not available`);
    assert.match(row, /<bdi\b/, 'the value is isolated');
    assert.doesNotMatch(textOf(row), /NaN|null|undefined|%|٪/);
  }
});

// --- AC 8, AC 9: eligible and confirm --------------------------------------------

test('AC8: eligible is an eligible card with a check icon tile, the unchanged form, a filled submit and the note, and no document', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const html = await render(eligible, locale);
    const card = byClass(html, 'certificate-eligible');
    assert.match(openTag(html, 'certificate-eligible'), /\bcertificate-card\b/);
    const h2 = card.match(/<h2\b[^>]*>([\s\S]*?)<\/h2>/);
    assert.ok(h2, 'eligible h2');
    assert.ok(textOf(h2[1]!).includes(t.eligibleTitle));
    const tile = byClass(h2[1]!, 'certificate-icon-tile');
    assert.ok(await hasIcon(tile, 'check'), 'check icon in the tile');
    assert.ok(allIconsHidden(card), 'icons hidden');
    const form = card.match(/<form\b([^>]*)>/)?.[1] ?? '';
    // React 19 writes the attribute as `noValidate=""`; HTML attribute names
    // are case-insensitive.
    assert.match(form, /\bnovalidate=""/i);
    const input = card.match(/<input\b[^>]*>/)?.[0] ?? '';
    for (const re of [
      /\bautocomplete="name"/i,
      /\bmaxlength="80"/i,
      /dir="auto"/,
      /name="printedName"/,
      /aria-describedby="[^"]+-name-hint [^"]+-name-final"/,
    ])
      assert.match(input, re);
    const submit = card.match(
      /<button\b([^>]*\btype="submit"[^>]*)>([\s\S]*?)<\/button>/,
    );
    assert.ok(submit, 'submit button');
    assert.match(submit[1]!, /\bui-button-filled\b/);
    assert.equal(textOf(submit[2]!), t.issue);
    assertOrder(
      card,
      [t.eligibleTitle, t.eligibleBody, '<form', t.unofficial],
      locale,
    );
    assert.doesNotMatch(html, /certificate-document|certificate-layout/);
  }
});

test('AC9: the confirm dialog keeps its title, description ids, autofocus on Back, busy state and the isolated name', () => {
  const view = read('./certificate/certificate-view.tsx');
  assert.match(view, /<ModalDialog[\s\S]*?title=\{t\.confirmTitle\}/);
  assert.match(view, /className="certificate-modal"/);
  assert.match(
    view,
    /describedBy=\{`\$\{id\}-confirm-name \$\{id\}-confirm-final`\}/,
  );
  assert.match(view, /data-autofocus/);
  assert.match(view, /aria-busy=\{pending \|\| undefined\}/);
  assert.match(view, /<bdi dir="auto">\{confirmName\}<\/bdi>/);
  assert.match(view, /if \(!pending\) setConfirmName\(null\)/);
});

// --- AC 10-13: issued, active ----------------------------------------------------

test('AC10: issued active is the layout: the document, then a side <div> holding the summary card and then the download card', async () => {
  for (const locale of locales) {
    const html = await render(issued(), locale);
    const layout = byClass(html, 'certificate-layout');
    assert.equal(countClass(html, 'certificate-side'), 1, 'one side wrapper');
    const side = openTag(html, 'certificate-side');
    assert.match(side, /^<div\b/, 'the side wrapper is a <div>');
    assert.doesNotMatch(side, /\bui-card\b|\bcertificate-card\b/, 'not a card');
    const documentAt = indexOfClass(layout, 'certificate-document');
    const sideAt = indexOfClass(layout, 'certificate-side');
    assert.ok(documentAt >= 0 && sideAt > documentAt, 'document first');
    const wrapper = byClass(html, 'certificate-side');
    const summaryAt = indexOfClass(wrapper, 'certificate-summary');
    const downloadAt = indexOfClass(wrapper, 'certificate-download');
    assert.ok(summaryAt > 0, 'summary card in the side wrapper');
    assert.ok(downloadAt > summaryAt, 'download card after the summary card');
    for (const name of ['certificate-summary', 'certificate-download'])
      assert.match(openTag(wrapper, name), /\bcertificate-card\b/, name);
    // The download card is a sibling of the summary card, not inside it.
    assert.equal(
      hasClass(byClass(wrapper, 'certificate-summary'), 'certificate-download'),
      false,
    );
  }
});

test('AC11: the summary card has a search-icon focusable h2, then the rows Status, Name, Issue date and Verification code in that order', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const html = await render(issued(), locale);
    const summary = byClass(html, 'certificate-summary');
    const h2 = summary.match(/<h2\b([^>]*)>([\s\S]*?)<\/h2>/);
    assert.ok(h2, 'summary h2');
    assert.match(h2[1]!, /\btabindex="-1"/i);
    const id = attr(h2[1]!, 'id');
    assert.ok(id, 'h2 id');
    assert.equal(
      attr(openTag(html, 'certificate-summary'), 'aria-labelledby'),
      id,
    );
    assert.equal(textOf(h2[2]!), t.issuedTitle);
    assert.ok(await hasIcon(h2[2]!, 'search'), 'search icon in the head');
    assert.ok(allIconsHidden(summary), 'icons hidden');
    const labels = [t.status, t.name, t.issuedOn, t.codeLabel];
    assert.deepEqual(rowLabels(summary, labels), labels, `${locale}: rows`);
    const status = rowOf(summary, t.status);
    const badge = byClass(status, 'ui-status-badge');
    assert.match(openTag(status, 'ui-status-badge'), /\bui-tone-success\b/);
    assert.ok(await hasIcon(badge, 'check'), 'check icon in the chip');
    assert.equal(textOf(badge), t.valid);
    assert.match(
      rowOf(summary, t.name),
      new RegExp(`<bdi dir="auto">${printedName}</bdi>`),
    );
    assert.ok(
      textOf(rowOf(summary, t.issuedOn)).includes(longDate(issuedAt, locale)),
    );
    const code = rowOf(summary, t.codeLabel);
    assert.match(
      code,
      new RegExp(`<bdi dir="ltr" class="mono">${display}</bdi>`),
    );
    assert.match(code, new RegExp(`aria-label="${escapeRe(t.copyLabel)}"`));
  }
});

test('AC11: after the rows come a divider, the lock-icon publicShows line, the outlined verify link, the note and the deletion line', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const summary = byClass(
      await render(issued(), locale),
      'certificate-summary',
    );
    assert.equal(countClass(summary, 'certificate-divider'), 1, 'one divider');
    const privacy = byClass(summary, 'certificate-privacy');
    assert.ok(
      textOf(privacy).includes(added[locale].publicShows),
      'publicShows',
    );
    assert.ok(await hasIcon(privacy, 'lock'), 'lock icon');
    const verify = links(summary).filter(
      (l) => l.href === `/certificates/verify/${sample}`,
    );
    assert.equal(verify.length, 1, 'one verify link');
    assert.equal(verify[0]!.text, t.openVerify);
    assert.match(verify[0]!.cls, /(^|\s)certificate-action(\s|$)/);
    assert.doesNotMatch(
      verify[0]!.cls,
      /certificate-action-primary/,
      'outlined',
    );
    const lastRow = summary.lastIndexOf('certificate-row');
    const divider = summary.indexOf('certificate-divider');
    assert.ok(divider > lastRow, 'the divider follows the rows');
    assertOrder(
      summary.slice(divider),
      [added[locale].publicShows, t.openVerify, t.unofficial, t.deletion],
      locale,
    );
    // The polite copy region stays in the summary card.
    assert.match(summary, /aria-live="polite"/);
  }
});

test('AC12/AC13: the download card has the h3, one full filled Download button described by its hint, the unsupported region and the publicAlways line, and no switch or sharing', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const html = await render(issued(), locale);
    const card = byClass(html, 'certificate-download');
    const h3 = card.match(/<h3\b([^>]*)>([\s\S]*?)<\/h3>/);
    assert.ok(h3, 'download h3');
    assert.match(h3[1]!, /class="certificate-download-title"/);
    assert.equal(textOf(h3[2]!), t.downloadTitle);
    const id = attr(h3[1]!, 'id');
    assert.ok(id, 'the h3 has an id');
    assert.equal(
      attr(openTag(html, 'certificate-download'), 'aria-labelledby'),
      id,
    );
    const buttons = [
      ...card.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g),
    ];
    assert.equal(buttons.length, 1, 'one button');
    const [, attrs, inner] = buttons[0]!;
    assert.equal(textOf(inner!), t.download);
    assert.match(attrs!, /type="button"/);
    assert.match(attrs!, /\bui-button-filled\b/);
    const hint = attr(attrs!, 'aria-describedby') ?? '';
    assert.ok(
      new RegExp(
        `id="${escapeRe(hint.split(' ')[0]!)}"[^>]*>${escapeRe(t.downloadHint)}<`,
      ).test(card),
      'described by the hint',
    );
    assert.match(card, /aria-live="polite"/);
    assertOrder(card, [t.download, added[locale].publicAlways], locale);
    assert.equal(textOf(html).split(added[locale].publicAlways).length - 1, 1);
    assert.doesNotMatch(html, /role="switch"|type="checkbox"/);
    assert.doesNotMatch(textOf(html), /\bshar(e|ing)\b|مشاركة/i);
    // No icon in the download head (no download icon in @elzero/ui).
    assert.doesNotMatch(h3[2]!, /<svg/);
  }
});

// --- AC 15: revoked --------------------------------------------------------------

test('AC15: revoked renders only the summary card, with a danger chip, the revocation sentence and downloadRevoked before the facts rows', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const html = await render(issued('revoked'), locale);
    for (const name of [
      'certificate-layout',
      'certificate-document',
      'certificate-side',
      'certificate-download',
    ])
      assert.equal(hasClass(html, name), false, `${locale}: no .${name}`);
    const summary = byClass(html, 'certificate-summary');
    assert.match(openTag(html, 'certificate-summary'), /\bcertificate-card\b/);
    const labels = [t.status, t.name, t.issuedOn, t.codeLabel];
    assert.deepEqual(rowLabels(summary, labels), labels);
    const status = rowOf(summary, t.status);
    const badge = byClass(status, 'ui-status-badge');
    assert.match(openTag(status, 'ui-status-badge'), /\bui-tone-danger\b/);
    assert.ok(await hasIcon(badge, 'warn'), 'warn icon in the chip');
    assert.equal(textOf(badge), t.revoked);
    const sentence = t.revokedOn.replace('{date}', longDate(revokedAt, locale));
    const statusEnd = summary.indexOf(status) + status.length;
    const sentenceAt = summary.indexOf(sentence);
    const revokedAt2 = summary.indexOf(t.downloadRevoked);
    const nameAt = summary.indexOf(rowOf(summary, t.name));
    assert.ok(sentenceAt > statusEnd, 'sentence under the status row');
    assert.ok(revokedAt2 > sentenceAt, 'downloadRevoked after the sentence');
    assert.ok(nameAt > revokedAt2, 'facts rows after downloadRevoked');
    const privacy = byClass(summary, 'certificate-privacy');
    assert.ok(textOf(privacy).includes(added[locale].publicShows));
    assert.ok(await hasIcon(privacy, 'lock'));
    assert.equal(countClass(summary, 'certificate-divider'), 1);
    assertOrder(
      summary.slice(summary.indexOf('certificate-divider')),
      [added[locale].publicShows, t.openVerify, t.unofficial, t.deletion],
      locale,
    );
    assert.equal(textOf(html).includes(added[locale].publicAlways), false);
    assert.doesNotMatch(html, /<button\b[^>]*>[^<]*(Download|تنزيل)/);
  }
});

// --- AC 16, AC 17: the verify form page ------------------------------------------

test('AC16: the verify form page is a verify card labelled by its search-icon h2, with the form, a divider, the lock privacy line and the note', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    setLocale(locale);
    const html = await renderDefault('./certificates/verify/page');
    assert.equal((html.match(/<h1\b/g) ?? []).length, 1);
    assert.ok(html.includes(verifyPageTitle[locale]));
    const tag = openTag(html, 'certificate-verify');
    assert.match(tag, /\bcertificate-card\b/);
    assert.match(tag, /aria-labelledby="certificate-verify-form-title"/);
    assert.doesNotMatch(tag, /aria-label=/);
    const card = byClass(html, 'certificate-verify');
    const h2 = card.match(
      /<h2 id="certificate-verify-form-title"[^>]*>([\s\S]*?)<\/h2>/,
    );
    assert.ok(h2, 'h2 #certificate-verify-form-title');
    assert.equal(textOf(h2[1]!), t.verify.title);
    assert.ok(await hasIcon(h2[1]!, 'search'), 'search icon');
    assert.ok(allIconsHidden(html), 'icons hidden');
    const privacy = byClass(card, 'certificate-privacy');
    assert.ok(textOf(privacy).includes(t.verify.privacy));
    assert.ok(await hasIcon(privacy, 'lock'), 'lock icon');
    assertOrder(
      card,
      [
        'certificate-verify-form-title',
        '<form',
        'certificate-divider',
        'certificate-privacy',
        t.unofficial,
      ],
      locale,
    );
    assert.equal(countClass(card, 'certificate-divider'), 1);
  }
  const source = read('./certificates/verify/page.tsx');
  assert.doesNotMatch(source, /aria-label=\{t\.verify\.title\}/);
  assert.match(source, /aria-labelledby="certificate-verify-form-title"/);
  assert.match(source, /<PageContent page="certificateVerify">/);
  assert.match(source, /referrer: 'no-referrer'/);
  assert.match(source, /index: false/);
  assert.doesNotMatch(source, /getSignedIn|getCertificate|verifyCertificate\(/);
});

test('AC17: the verify form keeps its field contract; the submit is a filled button', async () => {
  const form = read('./certificates/verify/verify-form.tsx');
  for (const re of [
    /key=\{state\?\.attempt \?\? 0\}/,
    /ref=\{input\}/,
    /defaultValue=\{state\?\.value \?\? ''\}/,
    /dir="ltr"/,
    /autoCapitalize="characters"/,
    /maxLength=\{64\}/,
    /aria-invalid=\{invalid \|\| undefined\}/,
    /aria-describedby=\{invalid \? `\$\{id\}-hint \$\{id\}-error` : `\$\{id\}-hint`\}/,
    /useEffect\(\(\) => \{\s*if \(state\?\.error === 'invalid'\) input\.current\?\.focus\(\);\s*\}, \[state\?\.error, state\?\.attempt\]\)/,
  ])
    assert.match(form, re);
  setLocale('en');
  const html = await renderDefault('./certificates/verify/page');
  const input = html.match(/<input\b[^>]*name="code"[^>]*>/)?.[0] ?? '';
  assert.match(input, /class="[^"]*\bmono\b/);
  const submit = html.match(/<button\b([^>]*\btype="submit"[^>]*)>/)?.[1] ?? '';
  assert.match(submit, /\bui-button-filled\b/);
  // The input's full-width rule lives in the #85b section (AC 22).
  const rules = parse(section85b().rules);
  assert.ok(
    rules.some(
      (r) =>
        r.selectors.some((s) =>
          /certificate-(verify|form)[^,]*input|input[^,]*\.mono/.test(s),
        ) && /max-inline-size:\s*28rem/.test(r.body),
    ),
    'verify input: max-inline-size 28rem',
  );
});

// --- AC 18-20: the verify result -------------------------------------------------

test('AC18: every result is a verify card labelled by the result h2, which starts with a search icon', async () => {
  for (const locale of locales)
    for (const [name, result] of results) {
      const t = await copy(locale);
      const html = await renderResult(result, locale);
      const tag = openTag(html, 'certificate-verify');
      assert.match(tag, /\bcertificate-card\b/, name);
      assert.match(tag, /aria-labelledby="certificate-verify-result"/, name);
      const h2 = html.match(
        /<h2 id="certificate-verify-result"[^>]*>([\s\S]*?)<\/h2>/,
      );
      assert.ok(h2, `${name}: result h2`);
      assert.equal(textOf(h2[1]!), t.verify.resultTitle);
      assert.ok(await hasIcon(h2[1]!, 'search'), `${name}: search icon`);
      assert.ok(h2[1]!.indexOf('<svg') < h2[1]!.indexOf(t.verify.resultTitle));
      assert.ok(allIconsHidden(html), `${name}: icons hidden`);
    }
});

test('AC19: active shows exactly the rows Status (success chip), Name and Issue date, then issuedBy', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const html = await renderResult(activeResult, locale);
    const labels = [
      added[locale].verifyStatus,
      t.verify.name,
      t.verify.issuedOn,
    ];
    assert.deepEqual(rowLabels(html, labels), labels, locale);
    const status = rowOf(html, added[locale].verifyStatus);
    const badge = byClass(status, 'ui-status-badge');
    assert.match(openTag(status, 'ui-status-badge'), /\bui-tone-success\b/);
    assert.ok(await hasIcon(badge, 'check'));
    assert.equal(textOf(badge), t.verify.valid);
    assert.match(
      rowOf(html, t.verify.name),
      new RegExp(`<bdi dir="auto">${printedName}</bdi>`),
    );
    assert.ok(
      textOf(rowOf(html, t.verify.issuedOn)).includes(
        longDate(issuedAt, locale),
      ),
    );
    assertOrder(html, [t.verify.issuedOn, t.verify.issuedBy], locale);
  }
});

test('AC19: revoked shows only the Status row (danger chip) and the revocation sentence, never a name', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const html = await renderResult(revokedResult, locale);
    const labels = [
      added[locale].verifyStatus,
      t.verify.name,
      t.verify.issuedOn,
    ];
    assert.deepEqual(rowLabels(html, labels), [added[locale].verifyStatus]);
    const status = rowOf(html, added[locale].verifyStatus);
    const badge = byClass(status, 'ui-status-badge');
    assert.match(openTag(status, 'ui-status-badge'), /\bui-tone-danger\b/);
    assert.ok(await hasIcon(badge, 'warn'));
    assert.equal(textOf(badge), t.verify.revoked);
    const sentence = t.verify.revokedOn.replace(
      '{date}',
      longDate(revokedAt, locale),
    );
    assert.ok(
      html.indexOf(sentence) > html.indexOf(status),
      'sentence after the row',
    );
    // The required, unchanged privacy line names "name" in its sentence (AR
    // "والاسم"), so the label is looked for outside `.certificate-privacy`.
    const privacy = byClass(html, 'certificate-privacy');
    assert.ok(textOf(privacy).includes(t.verify.privacy), 'privacy line');
    assert.equal(
      textOf(withoutClass(html, 'certificate-privacy')).includes(t.verify.name),
      false,
      'no name label',
    );
    assert.equal(html.includes(printedName), false);
  }
});

test('AC19/AC20: not found, limited and unavailable show no row or chip; every result ends with a divider, the lock privacy line, the note and an outlined "another" link', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    for (const [name, result] of results) {
      const html = await renderResult(result, locale);
      if (typeof result === 'string') {
        assert.equal(
          hasClass(html, 'certificate-row'),
          false,
          `${name}: no row`,
        );
        assert.equal(
          hasClass(html, 'ui-status-badge'),
          false,
          `${name}: no chip`,
        );
      }
      assert.equal(
        countClass(html, 'certificate-divider'),
        1,
        `${name}: divider`,
      );
      const privacy = byClass(html, 'certificate-privacy');
      assert.ok(textOf(privacy).includes(t.verify.privacy), `${name}: privacy`);
      assert.ok(await hasIcon(privacy, 'lock'), `${name}: lock icon`);
      const another = links(html).filter(
        (l) => l.href === '/certificates/verify',
      );
      assert.equal(another.length, 1, `${name}: one "another" link`);
      assert.equal(another[0]!.text, t.verify.another);
      assert.match(another[0]!.cls, /(^|\s)certificate-action(\s|$)/);
      assert.doesNotMatch(another[0]!.cls, /certificate-action-primary/);
      assertOrder(
        html,
        ['certificate-divider', 'certificate-privacy', t.unofficial],
        `${locale} ${name}`,
      );
    }
  }
});

test('AC20: the retry link after a limit or an outage is a filled pill to the same code', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    for (const result of ['rate_limited', 'unavailable'] as const) {
      const html = await renderResult(result, locale);
      const retry = links(html).filter(
        (l) => l.href === `/certificates/verify/${sample}`,
      );
      assert.equal(retry.length, 1, result);
      assert.equal(retry[0]!.text, t.verify.retry);
      assert.match(retry[0]!.cls, /(^|\s)certificate-action(\s|$)/);
      assert.match(retry[0]!.cls, /(^|\s)certificate-action-primary(\s|$)/);
    }
  }
});

// --- AC 29: public privacy (regression guard) -------------------------------------

test('AC29: the public result shows no code, id, email, XP, percent or edition, and links only to /certificates/verify or the same code', async () => {
  const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
  for (const locale of locales)
    for (const [name, result] of results) {
      const html = await renderResult(result, locale);
      for (const link of links(html))
        assert.ok(
          ['/certificates/verify', `/certificates/verify/${sample}`].includes(
            link.href,
          ),
          `${name}: ${link.href}`,
        );
      const body = html.replaceAll(`href="/certificates/verify/${sample}"`, '');
      assert.equal(body.includes(sample), false, `${name}: no code`);
      assert.equal(
        body.toUpperCase().includes(display),
        false,
        `${name}: no display code`,
      );
      const page = textOf(body);
      assert.doesNotMatch(
        page,
        /@|\bXP\b|%|٪|edition|\bv1\.|\bID\b/i,
        `${locale} ${name}`,
      );
      assert.doesNotMatch(body, uuid, name);
    }
  const view = read('./certificates/verify/verify-view.tsx');
  assert.match(
    view,
    // #128 (36c) adds the optional kind and retryHref props.
    /export function VerifyView\(\{\s*locale,\s*result,\s*code,\s*kind = 'verify',\s*retryHref,\s*\}/,
  );
  const page = read('./certificates/verify/[code]/page.tsx');
  assert.match(
    page,
    /<VerifyView locale=\{locale\} result=\{result\} code=\{code \?\? undefined\} \/>/,
  );
});

// --- AC 30, AC 31, AC 28: every state ---------------------------------------------

type State = { name: string; locale: Locale; html: string; document?: boolean };
async function everyState(): Promise<State[]> {
  const states: State[] = [];
  for (const locale of locales) {
    const add = (name: string, html: string, document = false) =>
      states.push({ name, locale, html, document });
    add('signed out', (await renderPage(locale, null, false)).result);
    add('failed', await render(null, locale));
    add('locked', await render(locked(50), locale));
    add('locked null', await render(locked(null), locale));
    add('eligible', await render(eligible, locale));
    add('issued', await render(issued(), locale), true);
    add('revoked', await render(issued('revoked'), locale));
    setLocale(locale);
    add('verify form', await renderDefault('./certificates/verify/page'));
    for (const [name, result] of results)
      add(`verify ${name}`, await renderResult(result, locale));
  }
  return states;
}

test('AC30: every state shows the unofficial sentence of its locale; the Arabic page shows the English one only inside the document', async () => {
  for (const { name, locale, html } of await everyState()) {
    const t = await copy(locale);
    const en = (await copy('en')).unofficial;
    assert.ok(textOf(html).includes(t.unofficial), `${locale} ${name}`);
    if (locale === 'ar') {
      const outside = html.replace(
        /<article[^>]*certificate-document[\s\S]*?<\/article>/,
        '',
      );
      assert.equal(textOf(outside).includes(en), false, `ar ${name}`);
    }
  }
});

test('AC31: no state renders the Figma prototype text', async () => {
  const banned = [
    'Internal Certificate',
    'Public Verifier',
    'PRD',
    '§22.3',
    'AC-23',
    'Edition',
    'v1.2',
    'ELC-',
    'Optional Sharing',
    'Enable Public Verify',
    'Revocable',
    'Display Name',
    'Locked (Core Only)',
    'Full Track Preview',
    'simulated',
    'IC(',
    'ⓘ',
    '✓',
    '1,240',
    '9 Days',
    'الشهادة الداخلية',
    'الإصدار v',
    'مشاركة',
    'تفعيل رابط',
    'الاسم المعروض',
    'محاكاة',
  ];
  for (const { name, locale, html } of await everyState())
    for (const word of banned)
      assert.equal(html.includes(word), false, `${locale} ${name}: ${word}`);
});

test('AC28: one h1 per page, no skipped heading level, h3 only for Download, every icon hidden, no positive tabindex', async () => {
  for (const { name, locale, html } of await everyState()) {
    const levels = headings(html);
    for (let i = 1; i < levels.length; i += 1)
      assert.ok(
        levels[i]! <= levels[i - 1]! + 1,
        `${locale} ${name}: ${levels}`,
      );
    assert.ok(levels.filter((l) => l === 1).length <= 1, `${locale} ${name}`);
    const h3 = [
      ...withoutDialogs(html).matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>/g),
    ];
    for (const m of h3)
      assert.equal(textOf(m[1]!), (await copy(locale)).downloadTitle, name);
    assert.ok(allIconsHidden(html), `${locale} ${name}: icons hidden`);
    assert.doesNotMatch(html, /\btabindex="[1-9]/i, `${locale} ${name}`);
  }
  // The full issued page: h1, document h2, summary h2, download h3.
  const { result: page } = await renderPage('en', issued());
  assert.deepEqual(headings(page), [1, 2, 2, 3]);
});

// --- AC 26: bidi, dates, isolation ------------------------------------------------

const changedSources = [
  './certificate/page.tsx',
  './certificate/loading.tsx',
  './certificate/certificate-view.tsx',
  './certificate/certificate-text.ts',
  './certificate/certificate-document.tsx',
  './certificates/verify/page.tsx',
  './certificates/verify/verify-form.tsx',
  './certificates/verify/verify-view.tsx',
  './certificates/verify/[code]/loading.tsx',
  './certificates/verify/[code]/page.tsx',
  './styles.css',
  './certificate-restyle.test.ts',
];

test('AC26: no bidi or invisible character in the certificate sources, styles.css or this test', () => {
  const hidden = /[\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/u;
  for (const path of changedSources) {
    const at = [...read(path)].findIndex((ch) => hidden.test(ch));
    assert.equal(at, -1, `${path}: hidden character at code point ${at}`);
  }
});

test('AC26: dates stay long and UTC, no signDisplay, names and codes stay isolated', () => {
  for (const path of [
    './certificate/certificate-view.tsx',
    './certificates/verify/verify-view.tsx',
  ]) {
    const src = read(path);
    assert.match(src, /dateStyle: 'long',\s*timeZone: 'UTC'/, path);
    assert.doesNotMatch(src, /'medium'|signDisplay/, path);
    assert.match(src, /<bdi dir="auto">/, path);
  }
  assert.match(
    read('./certificate/certificate-view.tsx'),
    /<bdi dir="ltr" className="mono">\s*\{display\}\s*<\/bdi>/,
  );
});

// --- AC 1, AC 32, AC 33: behaviour and boundaries ---------------------------------

test('AC1: the view keeps its props, copy, download and verify address logic', () => {
  const view = read('./certificate/certificate-view.tsx');
  assert.match(
    view,
    /export function CertificateView\(\{\s*locale,\s*me,\s*actions,\s*\}/,
  );
  assert.match(view, /await navigator\.clipboard\.writeText\(display\);/);
  assert.match(view, /const result = printCertificate\(window\);/);
  assert.match(view, /certificateVerifyAddress\(window\.location\.origin\)/);
  assert.match(view, /messages\.current\?\.focus\(\)/);
  assert.match(
    view,
    /className="certificate-messages" ref=\{messages\} tabIndex=\{-1\}/,
  );
});

const sha = (text: string) => createHash('sha256').update(text).digest('hex');
// Digests of files AC 1 and AC 32 keep unedited, as on abdy/85 (b926117).
const unchanged: Record<string, string> = {
  './certificate/print.ts':
    'e69847fbe9d7c0274d928d6eff4801d7cffd4bf4ac0a9480b1f67f71c7944f7f',
  // #128 (36c) adds setShareAction; round 5 makes it name the shown
  // certificate and link.
  './certificate/actions.ts':
    '69bfaa1cd1c24b2953f51909614cfae60a73a8b9272d090da92834b3a1b094b4',
  './certificates/verify/actions.ts':
    'f382f46b8771cb975d5afbc900a3921e79d001237fe98ef936568c354b69023e',
  './certificates/verify/verify-limit.ts':
    '318cbeec13bebe9c8c6f8c13e7606503bc1b539461bcf9bd9d7ae5b552d6d928',
  // #128 (36c) adds the certificateShare page key.
  './content.ts':
    '8950b6dd696c31c172e303e9fb14814669f2c7b94f7c9483988909ea94f945c0',
  './page-content.tsx':
    'd32f1ae20873a0e5fd46d3e710dfa4ce9ea09a2d8060c6fc16a16225ca20be67',
};

test('AC32: print.ts, both actions.ts, verify-limit.ts, content.ts and page-content.tsx are unchanged', () => {
  for (const [path, digest] of Object.entries(unchanged))
    assert.equal(sha(read(path)), digest, path);
});

test('AC32: the module exports stay, api-client has no new certificate function, and no dependency is added', async () => {
  const print = await load('./certificate/print');
  assert.deepEqual(
    Object.keys(print)
      .filter((k) => k !== 'default')
      .sort(),
    ['certificateVerifyAddress', 'printCertificate'],
  );
  assert.equal(
    typeof (await load('./certificate/actions')).issueAction,
    'function',
  );
  assert.equal(
    typeof (await load('./certificates/verify/actions')).verifyFormAction,
    'function',
  );
  const limit = await load('./certificates/verify/verify-limit');
  for (const name of [
    'VERIFY_PAGE_CHECKS_PER_WINDOW',
    'VERIFY_PAGE_WINDOW_MS',
    'VERIFY_PAGE_MAX_KEYS',
    'createVerifyLimit',
    'verifyClientKey',
    'verifyPageLimit',
  ])
    assert.ok(name in limit, name);
  const client = read('./api-client.ts');
  assert.deepEqual(
    [
      ...client.matchAll(
        /^export (?:const|async function|function) (\w*[Cc]ertificate\w*)/gm,
      ),
    ]
      .map((m) => m[1])
      .sort(),
    [
      'getCertificate',
      'getCertificateForAdmin',
      'issueCertificate',
      'revokeCertificate',
      // #128 (36c): the share link switch and the public share lookup.
      'setCertificateShare',
      'verifyCertificate',
      'viewSharedCertificate',
    ],
  );
  const pkg = JSON.parse(read('../package.json')) as {
    dependencies: Record<string, string>;
    devDependencies: Record<string, string>;
  };
  assert.deepEqual(Object.keys(pkg.dependencies).sort(), [
    '@elzero/shared',
    '@elzero/ui',
    '@supabase/ssr',
    '@supabase/supabase-js',
    'next',
    'react',
    'react-dom',
  ]);
  assert.deepEqual(Object.keys(pkg.devDependencies).sort(), [
    '@types/react',
    '@types/react-dom',
    'tsx',
  ]);
});

test('AC32: the changed sources log nothing, fetch nothing new, use no storage and import only the allowed modules', () => {
  for (const path of changedSources.filter(
    (p) => /\.tsx?$/.test(p) && !p.includes('restyle'),
  )) {
    const src = read(path);
    assert.doesNotMatch(
      src,
      /console\.|localStorage|sessionStorage|\bfetch\(/,
      path,
    );
    for (const m of src.matchAll(/from '([^']+)'/g))
      assert.match(
        m[1]!,
        /^(@elzero\/(ui|shared)|react|next\/(navigation|headers)|\.{1,2}\/.*)$/,
        `${path}: ${m[1]}`,
      );
  }
});

// --- AC 22-24, AC 27: styles.css --------------------------------------------------

const header85b = '/* Certificate and verification restyle (#85b)';
const header86e = '/* Analytics restyle (86e of #86),';
const header127 = '/* Certificate document and print (#127, 36b)';
const header36 = '/* Unofficial Full Track certificate (#36, 36a)';
const css = () => read('./styles.css');
const withoutComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '');
function section85b() {
  const all = css();
  const start = all.indexOf(header85b);
  assert.ok(start >= 0, `styles.css has a section "${header85b}"`);
  assert.equal(all.indexOf(header85b, start + 1), -1, 'only one #85b section');
  const end = all.indexOf(header86e, start);
  const text = end < 0 ? all.slice(start) : all.slice(start, end);
  return { all, start, text, rules: withoutComments(text) };
}
const sectionBetween = (from: string, to: string) => {
  const all = css();
  const start = all.indexOf(from);
  const end = all.indexOf(to, start + 1);
  assert.ok(start >= 0 && end > start, `${from} … ${to}`);
  return withoutComments(all.slice(start, end));
};
// The #127 section ends at the next section header naming another issue, as
// certificate-print.test.ts reads it.
const section127 = () => {
  const all = css();
  const start = all.indexOf(header127);
  assert.ok(start >= 0, header127);
  const after = all.slice(start + header127.length);
  const next = /\n\/\* [^\n]*\(#(?!127\b)\d+/.exec(after);
  const end = next ? start + header127.length + next.index : all.length;
  return withoutComments(all.slice(start, end));
};
type Rule = { selectors: string[]; body: string; at: string };
function parse(text: string, at = ''): Rule[] {
  const out: Rule[] = [];
  let i = 0;
  while (i < text.length) {
    const open = text.indexOf('{', i);
    if (open < 0) break;
    const head = text.slice(i, open).trim();
    let depth = 0;
    let j = open;
    for (; j < text.length; j += 1) {
      if (text[j] === '{') depth += 1;
      else if (text[j] === '}' && (depth -= 1) === 0) break;
    }
    const inner = text.slice(open + 1, j);
    if (head.startsWith('@')) out.push(...parse(inner, head));
    else
      out.push({
        selectors: head.split(',').map((s) => s.trim().replace(/\s+/g, ' ')),
        body: inner,
        at,
      });
    i = j + 1;
  }
  return out;
}
const value = (body: string, prop: string) =>
  new RegExp(`(?:^|[;{\\s])${escapeRe(prop)}\\s*:\\s*([^;]+)`)
    .exec(body)?.[1]
    ?.trim();
/** The merged declarations of every rule that has exactly `selector`. */
const bodyOf = (rules: Rule[], selector: string) =>
  rules
    .filter((r) => r.at === '' && r.selectors.includes(selector))
    .map((r) => r.body)
    .join(';');
const px = (length: string | undefined) => {
  const m = /^([\d.]+)(rem|px)$/.exec(length ?? '');
  return m ? Number(m[1]) * (m[2] === 'rem' ? 16 : 1) : 0;
};

test('AC22: one #85b section, last in styles.css, holding the new classes and none of the #127-owned selectors', () => {
  const { text, rules } = section85b();
  const next = /\n\/\* [^\n]*\(#(?!85b\b)\d+/.exec(
    text.slice(header85b.length),
  );
  assert.equal(next, null, 'the #85b section is the last section');
  for (const needle of [
    '.certificate-layout',
    '.certificate-document',
    '.certificate-side',
    '.certificate-attribution',
    '@media print',
    '@page',
  ])
    assert.equal(rules.includes(needle), false, `${needle} not in #85b`);
  for (const name of [
    '.certificate-signed-out',
    '.certificate-row',
    '.certificate-divider',
    '.certificate-icon-tile',
    '.certificate-action',
    '.certificate-action-primary',
    '.certificate-privacy',
    '.certificate-summary',
    '.certificate-verify',
  ])
    assert.match(rules, new RegExp(`${escapeRe(name)}(?![\\w-])`), name);
  // The new classes are styled only here.
  const before = withoutComments(css().slice(0, css().indexOf(header85b)));
  for (const name of [
    '.certificate-row',
    '.certificate-divider',
    '.certificate-icon-tile',
    '.certificate-action',
    '.certificate-privacy',
    '.certificate-signed-out',
  ])
    assert.doesNotMatch(
      before,
      new RegExp(`${escapeRe(name)}(?![\\w-])`),
      name,
    );
});

test('AC22: in the #127 section the side column is a grid of cards and the download card has a full-width button and no top divider', () => {
  const rules = parse(section127());
  const side = bodyOf(rules, '.certificate-layout .certificate-side');
  assert.equal(value(side, 'display'), 'grid');
  assert.equal(value(side, 'gap'), '1rem');
  const download = bodyOf(rules, '.certificate-download');
  assert.equal(value(download, 'border-block-start'), undefined, 'no divider');
  assert.ok(
    rules.some(
      (r) =>
        r.selectors.some((s) =>
          /\.certificate-download\b[^,]*\.ui-button/.test(s),
        ) && value(r.body, 'inline-size') === '100%',
    ),
    'the Download button stretches',
  );
});

test('AC14: the document brand stacks the 4.5rem mark over the uppercase green product name; the name has a rule under it', () => {
  const rules = parse(section127());
  const brand = bodyOf(rules, '.certificate-document-brand');
  assert.equal(value(brand, 'flex-direction'), 'column');
  const mark = bodyOf(rules, '.certificate-document .brand-mark');
  assert.equal(value(mark, 'inline-size'), '4.5rem');
  assert.equal(value(mark, 'block-size'), '4.5rem');
  assert.equal(value(mark, 'background'), 'var(--accent)');
  assert.match(
    value(mark, 'box-shadow') ?? '',
    /0 0 0 0\.5rem var\(--accent-soft\)/,
  );
  assert.equal(value(mark, 'font-size'), '1.5rem');
  const product = rules.find(
    (r) =>
      r.at === '' &&
      r.selectors.some((s) => s.startsWith('.certificate-document-brand ')) &&
      /text-transform:\s*uppercase/.test(r.body),
  );
  assert.ok(product, 'a product-name rule under .certificate-document-brand');
  assert.equal(value(product.body, 'letter-spacing'), '0.1em');
  assert.equal(value(product.body, 'color'), 'var(--success)');
  assert.equal(value(product.body, 'font-weight'), '800');
  assert.equal(value(product.body, 'font-size'), '0.8rem');
  const name = bodyOf(rules, '.certificate-document-name');
  assert.equal(value(name, 'border-block-end'), '2px solid var(--border)');
  assert.equal(value(name, 'overflow-wrap'), 'anywhere');
});

test('AC23: cards, tonal cards, rows and pill actions follow the Figma card language', () => {
  const rules = parse(section85b().rules);
  const card = bodyOf(rules, '.certificate-card');
  assert.ok(
    ['1rem', '16px'].includes(value(card, 'border-radius') ?? ''),
    'radius 1rem',
  );
  assert.equal(value(card, 'border'), '1px solid var(--border)');
  assert.equal(value(card, 'background'), 'var(--surface)');
  assert.equal(value(card, 'padding'), 'clamp(1rem, 3vw, 1.4rem)');
  const tonal = (re: RegExp) =>
    rules.some(
      (r) =>
        r.selectors.some((s) => re.test(s)) &&
        value(r.body, 'background') === 'var(--surface-container-low)',
    );
  assert.ok(tonal(/certificate-summary/), 'summary card is tonal');
  assert.ok(tonal(/certificate-verify/), 'verify result card is tonal');
  const row = bodyOf(rules, '.certificate-row');
  assert.equal(value(row, 'display'), 'flex');
  assert.equal(value(row, 'flex-wrap'), 'wrap');
  assert.equal(value(row, 'justify-content'), 'space-between');
  const divider = rules.find((r) =>
    r.selectors.includes('.certificate-divider'),
  );
  assert.ok(
    divider && /var\(--border\)/.test(divider.body),
    'divider uses --border',
  );
  const action = bodyOf(rules, '.certificate-action');
  assert.equal(value(action, 'border-radius'), '9999px');
  assert.equal(value(action, 'border'), '1px solid var(--outline)');
  assert.ok(px(value(action, 'min-block-size')) >= 44, 'pill >= 44px');
  const primary = rules
    .filter((r) =>
      r.selectors.some((s) => /\.certificate-action-primary$/.test(s)),
    )
    .map((r) => r.body)
    .join(';');
  assert.equal(value(primary, 'background'), 'var(--accent)');
  assert.equal(value(primary, 'color'), 'var(--surface)');
  const tile = bodyOf(rules, '.certificate-icon-tile');
  assert.equal(value(tile, 'inline-size'), '3rem');
  assert.equal(value(tile, 'block-size'), '3rem');
  assert.equal(value(tile, 'background'), 'var(--accent-soft)');
  const signedOut = bodyOf(rules, '.certificate-signed-out');
  assert.match(
    value(signedOut, 'background') ?? '',
    /^var\(--[\w-]+\)$/,
    'tonal block',
  );
});

test('AC27: buttons, pill links and the verify input are at least 44px tall, and long codes wrap', () => {
  const rules = parse(section85b().rules);
  const tall = (re: RegExp) =>
    rules.some(
      (r) =>
        (r.at === '' || /max-width/.test(r.at)) &&
        r.selectors.some((s) => re.test(s)) &&
        px(value(r.body, 'min-block-size')) >= 44,
    );
  assert.ok(
    tall(/^\.certificate-[\w-]+[^,]*\.ui-button/),
    'certificate buttons',
  );
  assert.ok(tall(/\.certificate-action/), 'pill links');
  assert.ok(
    tall(/certificate-(verify|form)[^,]*input|input[^,]*\.mono/),
    'verify input',
  );
  assert.match(section85b().rules, /overflow-wrap:\s*anywhere/, 'codes wrap');
  assert.doesNotMatch(
    section85b().rules,
    /outline:\s*(none|0)\b/,
    'focus ring kept',
  );
});

test('AC24: the #85b section uses logical properties, :root tokens, scale radii and no order, motion, opacity or new token', () => {
  const { all, rules: text } = section85b();
  const physical =
    /(?:^|[;{\s])(margin-(?:left|right|top|bottom)|padding-(?:left|right|top|bottom)|border-(?:left|right|top|bottom)(?:-[a-z]+)?|left|right|top|bottom|(?:min-|max-)?(?:width|height))\s*:/;
  for (const line of text.split('\n'))
    assert.doesNotMatch(line, physical, line.trim());
  assert.doesNotMatch(text, /float:\s*(left|right)|text-align:\s*(left|right)/);
  assert.doesNotMatch(text, /#[0-9a-f]{3,8}\b/i, 'no hex colour');
  assert.doesNotMatch(
    text,
    /\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix)\(/i,
  );
  const named =
    /\b(white|black|red|green|blue|yellow|orange|purple|pink|gray|grey|silver|navy|teal|maroon|olive|lime|aqua|fuchsia|brown|gold|beige|ivory|azure|coral|crimson|indigo|khaki|lavender|magenta|cyan|tan|violet)\b/i;
  const rules = parse(text);
  for (const rule of rules)
    for (const m of rule.body.matchAll(/([a-z-]+)\s*:\s*([^;]+)/g)) {
      if (/color|background|border|outline|fill|stroke|shadow/.test(m[1]!))
        assert.doesNotMatch(m[2]!, named, `${m[1]}: ${m[2]}`);
      if (m[1] === 'border-radius')
        for (const part of m[2]!.trim().split(/\s+/))
          assert.ok(
            [
              '0',
              '50%',
              '8px',
              '12px',
              '16px',
              '28px',
              '9999px',
              '0.5rem',
              '0.75rem',
              '1rem',
              '1.75rem',
            ].includes(part),
            `radius ${part}`,
          );
      if (m[1] === 'opacity')
        assert.ok(
          rule.selectors.every((s) =>
            /:disabled|\[disabled\]|\[aria-disabled/.test(s),
          ),
          `opacity only on disabled controls: ${rule.selectors}`,
        );
    }
  assert.doesNotMatch(text, /(^|[;{\s])order\s*:/, 'no order');
  assert.doesNotMatch(text, /transition|animation|@keyframes/, 'no motion');
  assert.doesNotMatch(text, /(^|[;{\s])--[\w-]+\s*:/, 'no new token');
  const root = /(?:^|\n):root\s*\{([^}]*)\}/.exec(all)?.[1] ?? '';
  const used = new Set(
    [...text.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1]!),
  );
  assert.ok(used.size > 0, 'uses theme variables');
  for (const name of used)
    assert.match(root, new RegExp(`${name}\\s*:`), `${name} is in :root`);
  // The #36 section keeps the same rules wherever it is adjusted.
  const old = sectionBetween(header36, header127);
  for (const line of old.split('\n'))
    assert.doesNotMatch(line, physical, `#36: ${line.trim()}`);
  assert.doesNotMatch(old, /#[0-9a-f]{3,8}\b|transition|animation/i);
});
