import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as React from 'react';
import {
  Fragment,
  createElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import {
  certificateMeResponseSchema,
  communityStatusSchema,
  preferencesResponseSchema,
  progressResponseSchema,
  rewardsResponseSchema,
} from '@elzero/shared';

// #183 (server-waking state for signed-in pages, starting with /profile),
// round 1. Spec: .abdy/jobs/183/spec.md. Q1 is not answered, so the default
// holds: /progress and /achievements are a follow-up and are not tested here.
// #183b covers them and a signed-in lesson page (pages-wake.test.ts).
// Contract the tests read:
//
// - apps/web/app/server-waking.tsx ('use client') exports
//   `type WakingText` (wakingTitle, wakingBody, wakingAction, gaveUpTitle,
//   gaveUpBody, gaveUpAction, loadFailedTitle, loadFailedBody: string) and
//   `ServerWaking({ pageClassName, header, text, layout, placeholders })` with
//   pageClassName: string, header: ReactNode, text: WakingText,
//   layout: { waiting?: string; alone?: string }, placeholders?: ReactNode.
//   It imports wakeApiAction from './dashboard/actions' and the helpers from
//   './api-reachability'; the #179 logic of dashboard-waking.tsx moves into it
//   verbatim (AC 1, 2).
// - apps/web/app/dashboard/dashboard-waking.tsx: a hook-free wrapper,
//   DashboardWaking({ locale }) returning <ServerWaking> with the dashboard
//   props (AC 3). Its rendered markup is byte-identical to main (AC 4).
// - apps/web/app/waking-copy.ts exports wakingText ({ en, ar }) with seven
//   keys equal to the dashboard's (AC 6).
// - profile/page.tsx returns <ServerWaking> when all six reads are
//   'unavailable', else <ProfileView retry={someFailed(four)}> (AC 8, 13).
// - profileText gains loadFailedTitle and loadFailedBody (AC 11).
// - ProfileView takes an optional `retry` (AC 12).
// Class names read: page-content, profile-page, profile-header,
// profile-private-chip, profile-card, profile-columns, dashboard-hero,
// is-muted, dashboard-waking, dashboard-pill, dashboard-pill-primary,
// dashboard-pill-outlined, dashboard-retry, dashboard-placeholder,
// dashboard-grid, dashboard-waking-alone, ui-banner, ui-tone-warning,
// ui-banner-action.
// Digests marked "main" were taken on 86f4f93 before any change. The browser
// checks (AC 19-21) belong to the screenshot harness.

// --- Harness (as dashboard-wake.test.ts) -------------------------------------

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

type Locale = 'en' | 'ar';
const locales = ['en', 'ar'] as const;
const state: { locale: Locale; signedIn: boolean } = {
  locale: 'en',
  signedIn: true,
};
const cache = createRequire(import.meta.url).cache;
const stub = (path: string, exports: Record<string, unknown>) => {
  const filename = fileURLToPath(new URL(path, import.meta.url));
  cache[filename] = { id: filename, filename, loaded: true, exports } as never;
};
stub('./supabase-server.ts', {
  createSupabaseServerClient: async () => ({
    auth: {
      getSession: async () => ({
        data: {
          session: state.signedIn
            ? { access_token: 'session-value-183' }
            : null,
        },
      }),
      getUser: async () => ({
        data: { user: state.signedIn ? { id: 'u' } : null },
        error: null,
      }),
    },
  }),
  getSignedIn: async () => state.signedIn,
  getSignedInUserId: async () => null,
});
stub('./server-preferences.ts', {
  getPreferences: async () => ({
    locale: state.locale,
    theme: 'light',
    motion: 'full',
  }),
});

type Mod = Record<string, unknown>;
// Modules that do not exist yet are loaded lazily, so each test fails alone.
const load = (path: string) => import(path) as Promise<Mod>;
async function exported<T>(path: string, name: string): Promise<T> {
  const mod = await load(path);
  assert.ok(name in mod, `${path} exports ${name}`);
  return mod[name] as T;
}
const read = (path: string) => {
  const url = new URL(path, import.meta.url);
  assert.ok(existsSync(url), `${path} exists`);
  return readFileSync(url, 'utf8');
};
const sha = (text: string | Buffer) =>
  createHash('sha256').update(text).digest('hex');

const router = {
  back: () => undefined,
  forward: () => undefined,
  refresh: () => undefined,
  push: () => undefined,
  replace: () => undefined,
  prefetch: () => undefined,
};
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
    .replace(/\s+([).,:،؛;…])/g, '$1')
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
/** React's useId output (any of its forms) replaced by ID (AC 4). */
const normaliseIds = (html: string) =>
  html.replace(
    /\b(id|aria-labelledby)="(?:_[Rr]_[^"]*_|«[^»"]*»|:[^":]*:)"/g,
    '$1="ID"',
  );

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
    `<[a-zA-Z][\\w-]*\\b[^>]*\\bclass="(?:[^"]*\\s)?${name}(?:\\s[^"]*)?"`,
    'g',
  );
const hasClass = (html: string, name: string) => classRe(name).test(html);
const allByClass = (html: string, name: string) =>
  [...html.matchAll(classRe(name))].map((m) => outer(html, m.index));
function byClass(html: string, name: string): string {
  const all = allByClass(html, name);
  assert.ok(all.length > 0, `no .${name}`);
  return all[0]!;
}
const openTag = (element: string) => element.slice(0, element.indexOf('>') + 1);
const classes = (element: string) =>
  (openTag(element).match(/\bclass="([^"]*)"/)?.[1] ?? '').split(/\s+/);
const attr = (element: string, name: string) =>
  openTag(element).match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
const h1s = (html: string) =>
  [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/g)].map((m) => textOf(m[1]!));
/** Direct children of an element (its markup), in order. */
function children(element: string): string[] {
  const inner = element.slice(
    openTag(element).length,
    element.lastIndexOf('</'),
  );
  const out: string[] = [];
  let i = 0;
  while (i < inner.length) {
    const at = inner.indexOf('<', i);
    if (at < 0) break;
    if (inner[at + 1] === '/') break;
    const child = /^<[a-zA-Z][\w-]*\b[^>]*\/>/.test(inner.slice(at))
      ? inner.slice(at).match(/^<[^>]*\/>/)![0]
      : outer(inner, at);
    out.push(child);
    i = at + child.length;
  }
  return out;
}

/** The one panel's parts: the h2, the status line and the button. */
function panelParts(panel: string) {
  const h2 = /<h2\b([^>]*)>([\s\S]*?)<\/h2>/.exec(panel);
  assert.ok(h2, 'an h2');
  const id = h2[1]!.match(/\bid="([^"]+)"/)?.[1];
  assert.ok(id, 'the h2 has an id');
  assert.equal(attr(panel, 'aria-labelledby'), id, 'labelled by its h2');
  const status = [...panel.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/g)].filter(
    (m) => /\brole="status"/.test(m[1]!),
  );
  assert.equal(status.length, 1, 'one status line');
  assert.match(status[0]![1]!, /\baria-live="polite"/);
  const buttons = [...panel.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)];
  assert.equal(buttons.length, 1, 'one button');
  const [, attrs, inner] = buttons[0]!;
  return {
    title: textOf(h2[2]!),
    body: textOf(status[0]![2]!),
    button: { attrs: attrs!, label: textOf(inner!) },
  };
}
function assertMountButton(attrs: string) {
  assert.match(attrs, /\btype="button"/);
  const cls = attrs.match(/\bclass="([^"]*)"/)?.[1]?.split(/\s+/) ?? [];
  assert.ok(cls.includes('dashboard-pill'), 'dashboard-pill');
  assert.ok(cls.includes('dashboard-pill-primary'), 'dashboard-pill-primary');
  // The first probe is in flight from mount: aria-disabled, still focusable.
  assert.match(attrs, /\baria-disabled="true"/);
  assert.match(attrs, /\baria-busy="true"/);
  assert.doesNotMatch(attrs, /\sdisabled(=|\s|$)/);
  assert.doesNotMatch(attrs, /\btabindex="-1"/);
}

// --- Copy ------------------------------------------------------------------------

// The six panel strings and the partial notice, as dashboard-wake.test.ts
// (#179 AC 8) pins them.
const waking = {
  en: {
    wakingTitle: 'Connecting to the server',
    wakingBody:
      'The server may need up to a minute to start. This page will load by itself when it is ready.',
    wakingAction: 'Try now',
    gaveUpTitle: "Can't reach the server",
    gaveUpBody: 'Check your connection, then try again.',
    gaveUpAction: 'Try again',
    partialNotice: 'Some sections could not be loaded.',
  },
  ar: {
    wakingTitle: 'جارٍ الاتصال بالخادم',
    wakingBody:
      'قد يحتاج الخادم إلى دقيقة حتى يعمل. ستُحمَّل الصفحة تلقائيًا عندما يصبح جاهزًا.',
    wakingAction: 'حاول الآن',
    gaveUpTitle: 'تعذّر الوصول إلى الخادم',
    gaveUpBody: 'تحقّق من اتصالك ثم حاول مرة أخرى.',
    gaveUpAction: 'حاول مرة أخرى',
    partialNotice: 'تعذّر تحميل بعض الأقسام.',
  },
} as const;
const retryAction = { en: 'Try again', ar: 'حاول مرة أخرى' } as const;
// AC 11, typed here from the spec.
const profileLoad = {
  en: {
    loadFailedTitle: "Your profile couldn't load",
    loadFailedBody:
      'The server answered, but your profile could not be loaded. Try again in a moment.',
  },
  ar: {
    loadFailedTitle: 'تعذّر تحميل ملفك الشخصي',
    loadFailedBody:
      'استجاب الخادم، لكن تعذّر تحميل ملفك الشخصي. حاول مرة أخرى بعد قليل.',
  },
} as const;
const panelKeys = [
  'wakingTitle',
  'wakingBody',
  'wakingAction',
  'gaveUpTitle',
  'gaveUpBody',
  'gaveUpAction',
] as const;
const wakingTextKeys = [
  ...panelKeys,
  'loadFailedTitle',
  'loadFailedBody',
] as const;
const profileHeading = {
  en: 'Profile and skill evidence',
  ar: 'الملف الشخصي وأدلة المهارات',
} as const;
type ProfileCopy = Record<Locale, Record<string, unknown>>;
const profileCopy = async () =>
  (await load('./profile/profile-copy')).profileText as ProfileCopy;
/** Every *Failed line and the session-ended line of the profile. */
async function failureLines(locale: Locale) {
  const t = (await profileCopy())[locale];
  return Object.entries(t)
    .filter(([key]) => /Failed$/.test(key) || key === 'sessionEnded')
    .map(([, value]) => value as string);
}

// --- Source parsing (AC 1) ---------------------------------------------------------

/** The `{ … }` block that opens at `start` (a `{`), braces balanced. */
function braces(source: string, start: number): string {
  assert.equal(source[start], '{', 'a { at start');
  let depth = 0;
  for (let i = start; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  assert.fail('unbalanced braces');
}
/** A type literal's top-level members, whitespace and separators removed. */
function members(block: string): string[] {
  const inner = block.slice(1, -1);
  const out: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of inner) {
    if (ch === '{' || ch === '(' || ch === '<') depth += 1;
    if (ch === '}' || ch === ')' || ch === '>') depth -= 1;
    if (depth === 0 && (ch === ';' || ch === ',' || ch === '\n')) {
      if (current.trim()) out.push(current);
      current = '';
    } else current += ch;
  }
  if (current.trim()) out.push(current);
  return out
    .map((m) =>
      m
        .replace(/\/\/[^\n]*/g, '')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\s+/g, '')
        .replace(/,/g, ';')
        .replace(/;\}/g, '}'),
    )
    .filter(Boolean)
    .sort();
}
/** The body of `type Name = {…}` or `interface Name {…}`. */
function namedType(source: string, name: string): string {
  const m = new RegExp(
    `(?:type\\s+${name}\\s*=\\s*|interface\\s+${name}\\s*)\\{`,
  ).exec(source);
  assert.ok(m, `type ${name}`);
  return braces(source, m.index + m[0].length - 1);
}
/** ServerWaking's props type, inline or named. */
function propsType(source: string): string {
  const fn = /export\s+function\s+ServerWaking\s*\(\s*\{[^}]*\}\s*:\s*/.exec(
    source,
  );
  assert.ok(fn, 'export function ServerWaking({ … }: …)');
  const after = fn.index + fn[0].length;
  if (source[after] === '{') return braces(source, after);
  const name = /^[A-Za-z_]\w*/.exec(source.slice(after))?.[0];
  assert.ok(name, 'a named props type');
  return namedType(source, name);
}

// --- Render helpers ------------------------------------------------------------------

type Waking = React.FC<Record<string, unknown>>;
const probeText = {
  wakingTitle: 'probe waking title',
  wakingBody: 'probe waking body',
  wakingAction: 'probe waking action',
  gaveUpTitle: 'probe gave-up title',
  gaveUpBody: 'probe gave-up body',
  gaveUpAction: 'probe gave-up action',
  loadFailedTitle: 'probe load-failed title',
  loadFailedBody: 'probe load-failed body',
};
const probeHeader = () =>
  createElement(
    'header',
    { className: 'probe-header' },
    createElement('h1', null, 'Probe page'),
  );
async function renderShared(props: Record<string, unknown>) {
  const ServerWaking = await exported<Waking>(
    './server-waking',
    'ServerWaking',
  );
  assert.equal(typeof ServerWaking, 'function');
  return wrap(createElement(ServerWaking, props as never));
}
async function renderDashboardWaking(locale: Locale) {
  const DashboardWaking = await exported<React.FC<{ locale: Locale }>>(
    './dashboard/dashboard-waking',
    'DashboardWaking',
  );
  return wrap(createElement(DashboardWaking, { locale }));
}
const keyOf = (node: ReactElement) => String(node.key).replace(/^\.\$/, '');
/** A placeholders prop as a list of elements (an array or a fragment). */
function placeholderList(node: unknown): ReactElement[] {
  if (isValidElement(node) && node.type === Fragment)
    return placeholderList(
      (node.props as { children?: ReactNode }).children ?? [],
    );
  return (Array.isArray(node) ? node.flat(Infinity) : [node]).filter(
    isValidElement,
  ) as ReactElement[];
}

// --- AC 1: the shared component ----------------------------------------------------

test('AC1: server-waking.tsx is a client module exporting ServerWaking and the WakingText type of exactly eight strings', async () => {
  const source = read('./server-waking.tsx');
  assert.match(source, /^'use client';/);
  assert.match(source, /export\s+function\s+ServerWaking\b/);
  assert.match(
    source,
    /export\s+(?:type\s+WakingText\s*=|interface\s+WakingText\b)/,
  );
  assert.deepEqual(
    members(namedType(source, 'WakingText')),
    wakingTextKeys.map((key) => `${key}:string`).sort(),
  );
  const ServerWaking = await exported<unknown>(
    './server-waking',
    'ServerWaking',
  );
  assert.equal(typeof ServerWaking, 'function');
});

test('AC1: the props are exactly the five serialisable ones, with no function-valued prop', () => {
  const source = read('./server-waking.tsx');
  const props = propsType(source);
  assert.deepEqual(
    members(props),
    [
      'pageClassName:string',
      'header:ReactNode',
      'text:WakingText',
      'layout:{waiting?:string;alone?:string}',
      'placeholders?:ReactNode',
    ].sort(),
  );
  assert.doesNotMatch(props, /=>|\(/, 'no function type in the props');
});

test('AC1: it imports the action from ./dashboard/actions and the helpers from ./api-reachability, and holds no dashboard-specific piece', () => {
  const source = read('./server-waking.tsx');
  assert.match(
    source,
    /import\s*\{[^}]*\bwakeApiAction\b[^}]*\}\s*from\s*'\.\/dashboard\/actions'/,
  );
  for (const name of [
    'nextWakeDelay',
    'wakeDeadlineMs',
    'wakeInit',
    'wakeLoadFailed',
    'wakeReducer',
    'wakeRetryChoice',
    'wakeSignedOutReload',
  ])
    assert.match(
      source,
      new RegExp(
        `import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from\\s*'\\./api-reachability'`,
      ),
      name,
    );
  assert.match(source, /\bconst t = text;/, 'copy is read through t');
  for (const key of wakingTextKeys)
    assert.match(source, new RegExp(`\\bt\\.${key}\\b`), `t.${key}`);
  assert.match(
    source,
    /className=\{gaveUp \? layout\.alone : layout\.waiting\}/,
  );
  assert.match(source, /className=\{pageClassName\}/);
  assert.match(source, /className="dashboard-hero is-muted dashboard-waking"/);
  assert.match(source, /className="dashboard-pill dashboard-pill-primary"/);
  assert.doesNotMatch(
    source,
    /dashboardText|DashboardHeader|dashboard-copy|dashboard-header|dashboard-grid|dashboard-waking-alone|dashboard-page|dashboard-placeholder|profile/,
    'page-specific pieces come in as props',
  );
});

test('AC1: rendered, the tree is the page section, the header, a busy div with the waiting class, the panel, then the placeholders', async () => {
  const html = await renderShared({
    pageClassName: 'page-content probe-page',
    header: probeHeader(),
    text: probeText,
    layout: { waiting: 'probe-grid', alone: 'probe-alone' },
    placeholders: [1, 2].map((n) =>
      createElement('div', {
        key: n,
        className: 'probe-placeholder',
        'aria-hidden': 'true',
      }),
    ),
  });
  const page = byClass(html, 'probe-page');
  assert.ok(html.startsWith(page), 'the section is the root');
  assert.ok(page.startsWith('<section'), 'a section');
  assert.deepEqual(classes(page), ['page-content', 'probe-page']);
  const parts = children(page);
  assert.equal(parts.length, 2, 'the header, then the div');
  assert.ok(parts[0]!.startsWith('<header class="probe-header">'));
  const div = parts[1]!;
  assert.ok(div.startsWith('<div'), 'a div');
  assert.deepEqual(classes(div), ['probe-grid'], 'the waiting class');
  assert.equal(attr(div, 'aria-busy'), 'true');
  const items = children(div);
  assert.equal(items.length, 3, 'the panel and the two placeholders');
  const panel = items[0]!;
  assert.ok(panel.startsWith('<section'));
  assert.deepEqual(classes(panel), [
    'dashboard-hero',
    'is-muted',
    'dashboard-waking',
  ]);
  const { title, body, button } = panelParts(panel);
  assert.equal(title, probeText.wakingTitle);
  assert.equal(body, probeText.wakingBody);
  assert.equal(button.label, probeText.wakingAction);
  assertMountButton(button.attrs);
  for (const item of items.slice(1))
    assert.equal(
      item,
      '<div class="probe-placeholder" aria-hidden="true"></div>',
    );
  for (const key of [
    'gaveUpTitle',
    'gaveUpBody',
    'gaveUpAction',
    'loadFailedTitle',
    'loadFailedBody',
  ] as const)
    assert.ok(!textOf(html).includes(probeText[key]), `no ${key} at mount`);
  assert.deepEqual(h1s(html), ['Probe page'], 'the header is the only h1');
  assert.doesNotMatch(html, /role="alert"|role="progressbar"|<dialog|style="/);
});

test('AC1: with layout {} and no placeholders, the busy div has no class attribute and holds the panel alone', async () => {
  const html = await renderShared({
    pageClassName: 'page-content probe-page',
    header: probeHeader(),
    text: probeText,
    layout: {},
  });
  const div = children(byClass(html, 'probe-page'))[1]!;
  assert.match(openTag(div), /^<div aria-busy="true">$/, 'no class attribute');
  const items = children(div);
  assert.equal(items.length, 1, 'the panel alone');
  assert.ok(classes(items[0]!).includes('dashboard-waking'));
});

// --- AC 2: the #179 guards, moved verbatim -------------------------------------------

/** From `const router = useRouter();` to the `busy` line, comment lines dropped. */
function logic(source: string): string {
  const from = source.indexOf('  const router = useRouter();');
  const end = "  const busy = phase === 'checking' || phase === 'refreshing';";
  const to = source.indexOf(end);
  assert.ok(from >= 0 && to > from, 'the logic block');
  return source
    .slice(from, to + end.length)
    .split('\n')
    .filter((line) => !/^\s*\/\//.test(line))
    .map((line) => line.trimEnd())
    .join('\n');
}

test('AC2: the #179 logic moves into server-waking.tsx verbatim (code; comment lines may change)', () => {
  const source = read('./server-waking.tsx');
  // dashboard/dashboard-waking.tsx on main (86f4f93), same slice.
  assert.equal(
    sha(logic(source)),
    'fb41e94c598d0ffe72893357a4fb1e0db1335497ddb5f609ee8d69e9d3f5a37a',
    'refs, effects, deadline, round guard, unsettled calls and the signed-out reload are unchanged',
  );
  assert.match(
    source,
    /^const startState = \(\): WakeState => wakeInit\(Date\.now\(\)\);$/m,
  );
});

test('AC2: two cleared timers, two reloads, and no interval, focus move, disabled, fetch or storage', () => {
  const source = read('./server-waking.tsx');
  assert.equal((source.match(/clearTimeout\(/g) ?? []).length, 2);
  assert.equal((source.match(/window\.location\.reload\(\)/g) ?? []).length, 2);
  assert.doesNotMatch(source, /setInterval\(/);
  assert.doesNotMatch(source, /\.focus\(|autoFocus|tabIndex=\{?-1/);
  assert.doesNotMatch(source, /(?<![-\w])disabled=/);
  assert.match(source, /aria-disabled/);
  assert.doesNotMatch(source, /\bfetch\(|api-client|probeApi/);
  assert.doesNotMatch(source, /console\.|localStorage|sessionStorage/);
});

// --- AC 3: the dashboard wrapper ----------------------------------------------------------

test('AC3: dashboard-waking.tsx is a server wrapper with no directive and no hook', () => {
  const source = read('./dashboard/dashboard-waking.tsx');
  assert.doesNotMatch(source, /['"]use (client|server)['"]/);
  assert.doesNotMatch(source, /\buse[A-Z]\w*\(/, 'no hook');
  assert.doesNotMatch(source, /from\s*'react'/, 'nothing from react but JSX');
  assert.match(
    source,
    /import\s*\{\s*ServerWaking\s*\}\s*from\s*'\.\.\/server-waking'/,
  );
  assert.match(
    source,
    /export\s+function\s+DashboardWaking\(\s*\{\s*locale\s*\}/,
  );
  assert.equal((source.match(/<ServerWaking\b/g) ?? []).length, 1);
});

test('AC3: DashboardWaking({ locale }) returns <ServerWaking> with the dashboard props', async () => {
  const DashboardWaking = await exported<
    (props: { locale: Locale }) => ReactElement
  >('./dashboard/dashboard-waking', 'DashboardWaking');
  const ServerWaking = await exported<unknown>(
    './server-waking',
    'ServerWaking',
  );
  const DashboardHeader = await exported<unknown>(
    './dashboard/dashboard-header',
    'DashboardHeader',
  );
  const dashboardText = await exported<Record<Locale, Record<string, string>>>(
    './dashboard/dashboard-copy',
    'dashboardText',
  );
  for (const locale of locales) {
    const element = DashboardWaking({ locale });
    assert.ok(isValidElement(element), `${locale}: an element`);
    assert.equal(element.type, ServerWaking, 'a ServerWaking element');
    const props = element.props as Record<string, unknown>;
    assert.deepEqual(Object.keys(props).sort(), [
      'header',
      'layout',
      'pageClassName',
      'placeholders',
      'text',
    ]);
    assert.equal(props.pageClassName, 'page-content dashboard-page');
    assert.deepEqual(props.layout, {
      waiting: 'dashboard-grid',
      alone: 'dashboard-waking-alone',
    });
    assert.deepEqual(
      props.text,
      Object.fromEntries(
        wakingTextKeys.map((key) => [key, dashboardText[locale][key]]),
      ),
      'exactly the eight keys, from dashboardText',
    );
    const header = props.header as ReactElement;
    assert.ok(isValidElement(header));
    assert.equal(header.type, DashboardHeader);
    assert.deepEqual(header.props, { locale });
    const list = placeholderList(props.placeholders);
    assert.equal(list.length, 5, 'five placeholders');
    assert.deepEqual(list.map(keyOf), ['1', '2', '3', '4', '5']);
    for (const item of list) {
      assert.equal(item.type, 'div');
      assert.deepEqual(item.props, {
        className: 'dashboard-placeholder',
        'aria-hidden': 'true',
      });
    }
  }
});

// --- AC 4: markup identity ------------------------------------------------------------------

test('AC4: <DashboardWaking> renders byte for byte as on main, in both languages (ids normalised)', async () => {
  // Rendered on main (86f4f93) with this harness before any change.
  const main = {
    en: 'b7ece81b16fba3a1e54324afcd8481f1f31daa68d92da0a9b7530ae8dd1ca744',
    ar: '303c5cf3b440a719a46e5acf8843de8fddbfe3c6bdae2e9f5d60356d28cf0c6a',
  };
  for (const locale of locales) {
    const html = await renderDashboardWaking(locale);
    assert.match(html, /aria-labelledby="ID"|aria-labelledby="[^"]+"/);
    assert.equal(sha(normaliseIds(html)), main[locale], locale);
  }
});

// --- AC 5, 14, 17, 18: unchanged files ----------------------------------------------------

// Digests on main (86f4f93), raw bytes.
const unchanged: [string, string][] = [
  [
    './dashboard/actions.ts',
    'bcbd8eba490f02566a60ed3c7bf3f8577abf1a8abe7b63fb03400349c8b5452b',
  ],
  [
    './dashboard/retry-button.tsx',
    'dc2bdf6db234565ed876502655380b59b6d6980285811ee87883f5b965a33e9b',
  ],
  [
    './dashboard/dashboard-copy.ts',
    '3937ff4e3847a6ad33ce6443044de0f60ded03b7d71270e6253e4f99123e2fd0',
  ],
  [
    './dashboard/dashboard-view.tsx',
    '96714f06f734adef24ea3c793d724068bddc0801793ccd1611e9627812db7213',
  ],
  [
    './dashboard/dashboard-header.tsx',
    '5e66cf7a704adb909b1dc8f6c50f19bc79dae8f0298b71924dcb862799a3ba9b',
  ],
  [
    './dashboard/page.tsx',
    '2223d463afa37034d66873c5ed0b8c5ea8e05cd39a6d16d936ffe429282b30ac',
  ],
  [
    './dashboard/loading.tsx',
    '95d796341915c03f8e1bc7875879c4a09738f21ce903a180caf46ca020ee970b',
  ],
  [
    './api-reachability.ts',
    '360f40e73ffbdb3122f67413b8330fe1bf23923177678609d97adba98e325e1f',
  ],
  [
    './api-client.ts',
    // re-taken for admin-unpublish and #123 web, then for #84c (planner web) and #124
    'c1f67283d9cd00cca201435ac9786380a74ede03e96cc9b20d75e9b7171c2080',
  ],
  [
    './track-cards.tsx',
    '190f622b25589d9ec1a134e83e3c1f19fec6054f4d6e7e9fb841af47d9280947',
  ],
  [
    './styles.css',
    // re-taken for #123 (friend challenges web), then for #84c (planner web) and #124
    '9b9c53b830c7ef4c4fe7a6899705f2af19e6598a72c766effa26bf3ee6e7d036',
  ],
  [
    './layout.tsx',
    '038e8fafa98f3d5d594e0675727c0383c2f8a3feef504b46acb39f6f946dbd07',
  ],
  [
    './shell.tsx',
    'b634963a35aa13f4d68cb9286c3ba4912a1a96b1f94b7cee368924ce4e51b46a',
  ],
];

test('AC5 and AC17: the reused modules, the dashboard page and the stylesheet are byte-identical to main', () => {
  for (const [path, digest] of unchanged)
    assert.equal(
      sha(readFileSync(new URL(path, import.meta.url))),
      digest,
      `${path} is unchanged`,
    );
});

test('AC14: the profile folder still holds the four files, and loading.tsx is unchanged', () => {
  assert.deepEqual(readdirSync(new URL('./profile/', import.meta.url)).sort(), [
    'loading.tsx',
    'page.tsx',
    'profile-copy.ts',
    'profile-view.tsx',
  ]);
  assert.equal(
    sha(readFileSync(new URL('./profile/loading.tsx', import.meta.url))),
    'dc30da77c4c521d4ba65c1f4592351c0010286366afdd97c5e480bb0dc0b4c67',
  );
});

test('AC17: no inline style in the new or changed files', () => {
  for (const path of [
    './server-waking.tsx',
    './waking-copy.ts',
    './dashboard/dashboard-waking.tsx',
    './profile/page.tsx',
    './profile/profile-view.tsx',
  ])
    assert.doesNotMatch(read(path), /\bstyle=/, path);
});

/**
 * The files git tracks under a folder, relative to it, in the order a sorted
 * walk visits them (folder by folder), or null outside a git checkout.
 * Untracked local files (a .env, .DS_Store) never count.
 */
function trackedFiles(root: string): string[] | null {
  let out: string;
  try {
    out = execFileSync('git', ['ls-files', '-z', '--', '.'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return null;
  }
  const order = (a: string, b: string) => {
    const x = a.split('/');
    const y = b.split('/');
    for (let i = 0; i < Math.min(x.length, y.length); i++)
      if (x[i] !== y[i]) return x[i]! < y[i]! ? -1 : 1;
    return x.length - y.length;
  };
  return out
    .split('\0')
    .filter(Boolean)
    .filter((rel) => {
      const full = `${root}/${rel}`;
      return existsSync(full) && statSync(full).isFile();
    })
    .sort(order);
}
/** Every tracked file under a folder, sorted by relative path, names and bytes. */
function treeDigest(path: string): string {
  const root = fileURLToPath(new URL(path, import.meta.url)).replace(/\/$/, '');
  const hash = createHash('sha256');
  const add = (rel: string) => {
    hash.update(`${rel}\n`);
    hash.update(readFileSync(`${root}/${rel}`));
  };
  const tracked = trackedFiles(root);
  if (tracked) {
    for (const rel of tracked) add(rel);
    return hash.digest('hex');
  }
  const walk = (dir: string, rel: string) => {
    for (const name of readdirSync(dir).sort()) {
      if (name === '.DS_Store') continue;
      const full = `${dir}/${name}`;
      if (statSync(full).isDirectory()) walk(full, `${rel}${name}/`);
      else add(`${rel}${name}`);
    }
  };
  walk(root, '');
  return hash.digest('hex');
}
// Whole trees on main (86f4f93). profile-view.test.ts AC34 covers
// achievements/, settings/, community/, certificate/ and progress/.
// ./learn/ changed in #183b, through learn/[lesson]/page.tsx and
// learn/[lesson]/lesson-view.tsx only (pinned there file by file).
const unchangedTrees: [string, string][] = [
  [
    './planner/',
    // re-taken for #84c (planner web: week plan and spaced review)
    'fcdb7c49ad5a1f275230c2f2f0126a68807ec048777d51e00f4d8ba3819fef2c',
  ],
  [
    './learn/',
    // re-taken for assignments-live (#41)
    '16da04d18d7e640537c7b8cd85e20ba8bcd3cbde4b1e0ef214b86c47f8aa0f0c',
  ],
  [
    './admin/',
    // re-taken for admin-unpublish and assignments-live (#41)
    // re-taken for #124 (/admin/moderation, committed tree; round 3 double-click guard)
    '55ae9d6677da5118441ee613c7d15ef11232dca0012b08814fc77babd39140cc',
  ],
  [
    './onboarding/',
    '5b36f5e48a510d0254fe703d4a5c5835f309ccc3d2d35fcd31f3c102f2f57f26',
  ],
];

test('AC18: the other neighbouring page folders are unchanged', () => {
  for (const [path, digest] of unchangedTrees)
    assert.equal(treeDigest(path), digest, `${path} is unchanged`);
});

// --- AC 6: shared copy ------------------------------------------------------------------------

test('AC6: waking-copy.ts is a plain module that imports only the Locale type', () => {
  const source = read('./waking-copy.ts');
  assert.doesNotMatch(source, /['"]use (client|server)['"]/);
  const imports = [...source.matchAll(/^import\b[^;]*;/gm)].map((m) => m[0]);
  assert.deepEqual(
    imports.map((line) => line.replace(/\s+/g, ' ')),
    ["import type { Locale } from './preferences';"],
  );
  assert.doesNotMatch(source, /require\(|import\(/);
  assert.match(source, /export const wakingText\b/);
});

test('AC6: wakingText holds exactly the seven keys, each equal to the dashboard string, with no digit', async () => {
  const wakingText = await exported<Record<Locale, Record<string, string>>>(
    './waking-copy',
    'wakingText',
  );
  const dashboardText = await exported<Record<Locale, Record<string, string>>>(
    './dashboard/dashboard-copy',
    'dashboardText',
  );
  assert.deepEqual(Object.keys(wakingText).sort(), ['ar', 'en']);
  const keys = Object.keys(waking.en).sort();
  for (const locale of locales) {
    assert.deepEqual(Object.keys(wakingText[locale]).sort(), keys, locale);
    for (const key of keys) {
      assert.equal(
        wakingText[locale][key],
        dashboardText[locale][key],
        `${locale}.${key} === dashboardText`,
      );
      assert.equal(
        wakingText[locale][key],
        waking[locale][key as keyof (typeof waking)['en']],
      );
      assert.doesNotMatch(wakingText[locale][key]!, /[0-9٠-٩]/);
    }
  }
});

// --- Page runner (AC 8, 9, 13) -------------------------------------------------------------

type Call = { url: string; method: string };
const realFetch = globalThis.fetch;
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const pathOf = (call: Call) => new URL(call.url).pathname;
const timeout = async (): Promise<Response> => {
  throw new DOMException('The operation timed out.', 'TimeoutError');
};
const error = (status: number) =>
  json(status, { code: 'x', message: 'x', requestId: 'r' });

const fixtures: Record<string, () => unknown> = {
  '/v1/rewards': () =>
    rewardsResponseSchema.parse({
      configVersion: 1,
      balance: 400,
      level: 5,
      nextLevelAt: 520,
      badges: [],
      ledger: [],
    }),
  '/v1/progress': () =>
    progressResponseSchema.parse({
      version: { label: 'Front-End spring release' },
      completion: {
        core: null,
        full: {
          completed: 3,
          required: 10,
          percent: 30,
          lessons: { completed: 2, required: 6 },
          assignments: { completed: 1, required: 3 },
          quizzes: { completed: 0, required: 1 },
        },
      },
      weighted: {
        weightSource: 'default',
        core: null,
        full: { completedWeight: 3, requiredWeight: 10, percent: 30 },
      },
      stageUnlock: {
        total: 4,
        unlocked: 2,
        percent: 50,
        states: { completed: 1, available: 1, locked: 2, unknown: 0 },
      },
      evidence: {
        bySource: { selfReport: 12, githubUrl: 3 },
        byVerification: { unverified: 13, verified: 2 },
      },
      unclassifiedStageCount: 0,
    }),
  '/v1/community': () =>
    communityStatusSchema.parse({ joined: true, alias: 'quiet-falcon' }),
  '/v1/certificates/me': () =>
    certificateMeResponseSchema.parse({
      state: 'locked',
      fullTrackPercent: 42,
    }),
  '/v1/me/preferences': () =>
    preferencesResponseSchema.parse({
      locale: 'en',
      theme: 'light',
      timeZone: 'Africa/Cairo',
      dailyMinutesGoal: 45,
      dailyTasksGoal: 3,
      onboardingCompletedAt: '2026-11-01T08:00:00.000Z',
    }),
  '/v1/admin/me': () => ({
    roles: {
      admin: false,
      editor: false,
      publisher: false,
      reviewer: false,
      moderator: false,
    },
  }),
};
const readPaths = Object.keys(fixtures);
/** Every read answers 200 with its fixture, except the ones overridden. */
const answering =
  (over: Record<string, (call: Call) => Response | Promise<Response>> = {}) =>
  (call: Call) => {
    const path = pathOf(call);
    if (over[path]) return over[path]!(call);
    if (fixtures[path]) return json(200, fixtures[path]!());
    return error(404);
  };

async function runPage(
  respond: (call: Call) => Response | Promise<Response>,
  locale: Locale = 'en',
  { signedIn = true, base = 'http://api.test' as string | null } = {},
) {
  const calls: Call[] = [];
  globalThis.fetch = ((url: string | URL, init: RequestInit = {}) => {
    const call = {
      url: String(url),
      method: (init.method ?? 'GET').toUpperCase(),
    };
    calls.push(call);
    return respond(call);
  }) as typeof fetch;
  const before = process.env.NEXT_PUBLIC_API_URL;
  if (base === null) delete process.env.NEXT_PUBLIC_API_URL;
  else process.env.NEXT_PUBLIC_API_URL = base;
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://supabase.test';
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'publishable-test';
  state.locale = locale;
  state.signedIn = signedIn;
  try {
    const mod = await load('./profile/page');
    const Page = mod.default as () => Promise<ReactElement>;
    const element = await Page();
    return { element, html: wrap(element), calls };
  } finally {
    globalThis.fetch = realFetch;
    if (before === undefined) delete process.env.NEXT_PUBLIC_API_URL;
    else process.env.NEXT_PUBLIC_API_URL = before;
    state.locale = 'en';
    state.signedIn = true;
  }
}
const hasWaking = (html: string) => hasClass(html, 'dashboard-waking');
const partialBanners = (html: string, locale: Locale) =>
  allByClass(html, 'ui-banner').filter((b) =>
    textOf(b).includes(waking[locale].partialNotice),
  );

// --- AC 8: the page --------------------------------------------------------------------------

test('AC8: the page source keeps two Promise.all and the six reads, and checks allUnavailable over all six before ProfileView', () => {
  const page = read('./profile/page.tsx');
  assert.doesNotMatch(page, /['"]use (client|server)['"]/);
  assert.doesNotMatch(page, /<button\b|Date\.now\(\)/);
  assert.equal((page.match(/Promise\.all\(/g) ?? []).length, 2);
  for (const name of [
    'getRewards',
    'getProgress',
    'getCommunity',
    'getCertificate',
    'getSavedPreferences',
    'getAdminMe',
  ])
    assert.equal(page.split(`${name}(`).length - 1, 1, `${name}( once`);
  assert.match(
    page,
    /import\s*\{[^}]*\ballUnavailable\b[^}]*\}\s*from\s*'\.\.\/api-reachability'/,
  );
  assert.match(
    page,
    /import\s*\{[^}]*\bsomeFailed\b[^}]*\}\s*from\s*'\.\.\/api-reachability'/,
  );
  assert.match(
    page,
    /import\s*\{\s*ServerWaking\s*\}\s*from\s*'\.\.\/server-waking'/,
  );
  assert.match(
    page,
    /import\s*\{\s*wakingText\s*\}\s*from\s*'\.\.\/waking-copy'/,
  );
  const gate =
    /allUnavailable\(\[\s*rewards,\s*progress,\s*community,\s*certificate,\s*saved,\s*admin,?\s*\]\)/.exec(
      page,
    );
  assert.ok(gate, 'allUnavailable over all six');
  const panelAt = page.indexOf('<ServerWaking');
  const viewAt = page.indexOf('<ProfileView');
  assert.ok(gate.index < panelAt && panelAt < viewAt, 'gate, panel, then view');
  assert.match(
    page,
    /\bretry=\{\s*someFailed\(\[\s*rewards,\s*progress,\s*community,\s*certificate,?\s*\]\)\s*\}/,
    'the banner counts the four visible reads only',
  );
  assert.match(page, /pageClassName="page-content profile-page"/);
  assert.match(page, /header=\{<ProfileHeader locale=\{locale\} \/>\}/);
  assert.match(page, /layout=\{\{\s*\}\}/);
  assert.doesNotMatch(page, /placeholders=/);
  assert.doesNotMatch(page, /probeApi|wakeApiAction|\/health/, 'no probe');
});

test('AC8: all six unavailable, the page returns <ServerWaking> with the profile props, not ProfileView', async () => {
  const ServerWaking = await exported<unknown>(
    './server-waking',
    'ServerWaking',
  );
  const ProfileHeader = await exported<unknown>(
    './profile/profile-view',
    'ProfileHeader',
  );
  for (const locale of locales) {
    const { element } = await runPage(timeout, locale);
    assert.equal(element.type, ServerWaking, `${locale}: ServerWaking`);
    const props = element.props as Record<string, unknown>;
    assert.deepEqual(Object.keys(props).sort(), [
      'header',
      'layout',
      'pageClassName',
      'text',
    ]);
    assert.equal(props.pageClassName, 'page-content profile-page');
    assert.deepEqual(props.layout, {});
    const header = props.header as ReactElement;
    assert.ok(isValidElement(header));
    assert.equal(header.type, ProfileHeader);
    assert.deepEqual(header.props, { locale });
    assert.deepEqual(props.text, {
      ...Object.fromEntries(panelKeys.map((key) => [key, waking[locale][key]])),
      ...profileLoad[locale],
    });
  }
});

// --- AC 9: the profile waking markup ------------------------------------------------------------

test('AC9: the profile waking markup is the profile section, its header, and one busy div with no class holding the panel', async () => {
  const profileText = await profileCopy();
  for (const locale of locales) {
    const { html } = await runPage(timeout, locale);
    const page = byClass(html, 'profile-page');
    assert.ok(html.startsWith(page), `${locale}: the section is the root`);
    assert.ok(page.startsWith('<section'));
    assert.deepEqual(classes(page), ['page-content', 'profile-page']);
    const parts = children(page);
    assert.equal(parts.length, 2, 'the header, then one div');
    const [header, div] = parts as [string, string];
    assert.ok(header.startsWith('<header class="profile-header">'));
    assert.ok(hasClass(header, 'profile-private-chip'), 'the private chip');
    assert.deepEqual(h1s(html), [profileHeading[locale]], 'the only h1');
    assert.match(openTag(div), /^<div aria-busy="true">$/, 'no class');
    const items = children(div);
    assert.equal(items.length, 1, 'the panel alone, no placeholder');
    const panel = items[0]!;
    assert.ok(panel.startsWith('<section'));
    assert.deepEqual(classes(panel), [
      'dashboard-hero',
      'is-muted',
      'dashboard-waking',
    ]);
    const { title, body, button } = panelParts(panel);
    assert.equal(title, waking[locale].wakingTitle);
    assert.equal(body, waking[locale].wakingBody);
    assert.equal(button.label, waking[locale].wakingAction);
    assertMountButton(button.attrs);
    assert.ok(panel.indexOf('<h2') < panel.indexOf('<button'));
    for (const name of [
      'profile-card',
      'ui-banner',
      'dashboard-placeholder',
      'profile-columns',
    ])
      assert.ok(!hasClass(html, name), `${locale}: no .${name}`);
    const text = textOf(html);
    for (const line of await failureLines(locale))
      assert.ok(!text.includes(line), `${locale}: no "${line}"`);
    assert.ok(
      !text.includes(profileText[locale].sessionEnded as string),
      'no session-ended line',
    );
    assert.doesNotMatch(html, /role="alert"|progressbar|<dialog/);
  }
});

// --- AC 10: the signed-in gate ------------------------------------------------------------------

function sources(dir: string, rel = ''): [string, string][] {
  const out: [string, string][] = [];
  for (const name of readdirSync(dir).sort()) {
    const full = `${dir}/${name}`;
    if (statSync(full).isDirectory())
      out.push(...sources(full, `${rel}${name}/`));
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name))
      out.push([`${rel}${name}`, readFileSync(full, 'utf8')]);
  }
  return out;
}
const renders = (source: string, name: string) =>
  new RegExp(`<${name}\\b|createElement\\(\\s*${name}\\b`).test(source);

test('AC10: ServerWaking and DashboardWaking render only behind a page sign-in gate', () => {
  const all = sources(
    fileURLToPath(new URL('.', import.meta.url)).replace(/\/$/, ''),
  );
  assert.deepEqual(
    all.filter(([, s]) => renders(s, 'ServerWaking')).map(([p]) => p),
    [
      'achievements/page.tsx',
      'dashboard/dashboard-waking.tsx',
      'learn/[lesson]/lesson-view.tsx',
      'profile/page.tsx',
      'progress/page.tsx',
    ],
  );
  assert.deepEqual(
    all.filter(([, s]) => renders(s, 'DashboardWaking')).map(([p]) => p),
    ['dashboard/page.tsx'],
  );
  for (const [path, name] of [
    ['./dashboard/page.tsx', 'DashboardWaking'],
    ['./profile/page.tsx', 'ServerWaking'],
  ] as const) {
    const page = read(path);
    const gate = page.search(/if \(!signedIn\) return\b/);
    assert.ok(gate >= 0, `${path}: the signed-out return`);
    assert.ok(
      page.indexOf(`<${name}`) > gate,
      `${path}: <${name}> after the gate`,
    );
  }
});

// --- AC 11: profile copy -------------------------------------------------------------------------

test('AC11: profileText gains loadFailedTitle and loadFailedBody, exactly, in both languages', async () => {
  const profileText = await profileCopy();
  for (const locale of locales)
    for (const [key, value] of Object.entries(profileLoad[locale]))
      assert.equal(profileText[locale][key], value, `${locale}.${key}`);
});

test('AC11: no other profile string changes', async () => {
  const profileText = await profileCopy();
  const added = new Set(Object.keys(profileLoad.en));
  // Functions are compared by what they render for a fixed argument.
  const value = (v: unknown) =>
    typeof v === 'function'
      ? `fn:${renderToStaticMarkup(createElement(Fragment, null, (v as (n: string) => ReactNode)('N')))}`
      : v;
  const rest = (locale: Locale) =>
    Object.entries(profileText[locale])
      .filter(([key]) => !added.has(key))
      .map(([key, v]) => [key, value(v)]);
  // The en and ar entries on main (86f4f93), in source order.
  assert.equal(
    sha(JSON.stringify([rest('en'), rest('ar')])),
    '1caf7df589924a53b8ceb81064f4db11bf3a8f81d1d9ba96ae7870e9a3c53fc2',
  );
});

// --- AC 12: the partial banner -------------------------------------------------------------------

async function renderView(extra: Record<string, unknown> = {}) {
  const View = await exported<React.FC<Record<string, unknown>>>(
    './profile/profile-view',
    'ProfileView',
  );
  return wrap(
    createElement(View, {
      locale: 'en',
      rewards: { ok: true, data: fixtures['/v1/rewards']!() },
      progress: { ok: true, data: fixtures['/v1/progress']!() },
      community: { ok: true, data: fixtures['/v1/community']!() },
      certificate: { ok: true, data: fixtures['/v1/certificates/me']!() },
      timeZone: null,
      ...extra,
    }),
  );
}

test('AC12: retry shows one warning banner with "Try again" in div.dashboard-retry, between the header and the columns', async () => {
  for (const locale of locales) {
    const html = await renderView({ locale, retry: true });
    const parts = children(byClass(html, 'profile-page'));
    assert.equal(parts.length, 3, `${locale}: header, retry, columns`);
    assert.ok(parts[0]!.startsWith('<header class="profile-header">'));
    assert.match(parts[1]!, /^<div class="dashboard-retry">/);
    assert.ok(classes(parts[2]!).includes('profile-columns'));
    const inside = children(parts[1]!);
    assert.equal(inside.length, 1, 'the banner alone');
    const banner = inside[0]!;
    assert.ok(classes(banner).includes('ui-banner'));
    assert.ok(classes(banner).includes('ui-tone-warning'), 'tone warning');
    assert.equal(partialBanners(html, locale).length, 1, 'one banner');
    assert.ok(textOf(banner).includes(waking[locale].partialNotice));
    const action = byClass(banner, 'ui-banner-action');
    const button = /<button\b([^>]*)>([\s\S]*?)<\/button>/.exec(action);
    assert.ok(button, 'a button as the banner action');
    assert.match(button[1]!, /\btype="button"/);
    const cls = button[1]!.match(/\bclass="([^"]*)"/)?.[1]?.split(/\s+/) ?? [];
    assert.ok(cls.includes('dashboard-pill'));
    assert.ok(cls.includes('dashboard-pill-outlined'));
    assert.equal(textOf(button[2]!), retryAction[locale]);
    assert.doesNotMatch(button[1]!, /\baria-busy="true"/);
    assert.equal(h1s(html).length, 1);
  }
});

test('AC12: without retry or with retry false the render is the plain one; with retry, only the banner is added', async () => {
  const failed = { ok: false, error: 'unavailable' };
  const ended = { ok: false, error: 'unauthenticated' };
  for (const locale of locales) {
    for (const cards of [
      {},
      { rewards: failed, certificate: failed },
      { progress: ended, community: failed },
    ]) {
      const plain = await renderView({ locale, ...cards });
      assert.equal(await renderView({ locale, ...cards, retry: false }), plain);
      assert.ok(!hasClass(plain, 'dashboard-retry'));
      assert.equal(partialBanners(plain, locale).length, 0);
      const html = await renderView({ locale, ...cards, retry: true });
      const added = allByClass(html, 'dashboard-retry');
      assert.equal(added.length, 1, `${locale}: one retry block`);
      assert.equal(
        html.replace(added[0]!, ''),
        plain,
        'card lines and session-ended lines unchanged',
      );
    }
  }
});

test('AC12: ProfileView takes an optional retry and imports RetryButton, Banner and wakingText', () => {
  const view = read('./profile/profile-view.tsx');
  assert.match(view, /\bretry\?:\s*boolean/);
  assert.match(
    view,
    /import\s*\{\s*RetryButton\s*\}\s*from\s*'\.\.\/dashboard\/retry-button'/,
  );
  assert.match(
    view,
    /import\s*\{[^}]*\bBanner\b[^}]*\}\s*from\s*'@elzero\/ui'/,
  );
  assert.match(
    view,
    /import\s*\{\s*wakingText\s*\}\s*from\s*'\.\.\/waking-copy'/,
  );
  assert.match(view, /wakingText\[locale\]\.partialNotice/);
  // The banner's JSX, exactly: profile-view.test.ts AC34 exempts this one
  // `action={…}` literal in profile-view.tsx and nothing else.
  assert.match(
    view,
    /<Banner tone="warning" action=\{<RetryButton locale=\{locale\} \/>\}>/,
  );
});

// --- AC 13: the page, end to end ---------------------------------------------------------------

test('AC13: all six reads time out: the waking panel, six fetches and no /health', async () => {
  for (const locale of locales) {
    const { html, calls } = await runPage(timeout, locale);
    assert.ok(hasWaking(html), `${locale}: waking`);
    assert.ok(textOf(html).includes(waking[locale].wakingTitle));
    assert.equal(calls.length, 6, 'the six reads, once each');
    assert.deepEqual(calls.map(pathOf).sort(), [...readPaths].sort());
    assert.ok(calls.every((c) => c.method === 'GET'));
    assert.ok(!calls.some((c) => pathOf(c) === '/health'), 'no probe');
  }
});

test('AC13: a 503 on all six also shows the waking panel', async () => {
  for (const locale of locales) {
    const { html } = await runPage(() => error(503), locale);
    assert.ok(hasWaking(html), locale);
    assert.ok(!hasClass(html, 'profile-card'));
  }
});

test('AC13: no API URL: the waking panel, with no fetch', async () => {
  for (const locale of locales) {
    const { html, calls } = await runPage(answering(), locale, { base: null });
    assert.ok(hasWaking(html), locale);
    assert.equal(calls.length, 0);
  }
});

test('AC13: /v1/rewards fails and the rest succeed: the profile cards, one partial banner and the rewards lines', async () => {
  const profileText = await profileCopy();
  for (const locale of locales) {
    const { html } = await runPage(
      answering({ '/v1/rewards': () => error(500) }),
      locale,
    );
    assert.ok(!hasWaking(html), `${locale}: not waking`);
    assert.ok(hasClass(html, 'profile-card'), 'the cards');
    assert.equal(partialBanners(html, locale).length, 1, 'one banner');
    assert.ok(
      textOf(html).includes(profileText[locale].rewardsFailed as string),
      'the rewards line shows',
    );
  }
});

test('AC13: all six return 401: the session-ended lines, no banner and no waking', async () => {
  const profileText = await profileCopy();
  for (const locale of locales) {
    const { html } = await runPage(() => error(401), locale);
    assert.ok(!hasWaking(html), locale);
    assert.equal(partialBanners(html, locale).length, 0);
    assert.ok(!hasClass(html, 'dashboard-retry'));
    assert.ok(
      textOf(html).includes(profileText[locale].sessionEnded as string),
    );
  }
});

test('AC13: only the saved preferences fail: no banner', async () => {
  for (const locale of locales)
    for (const fail of [() => error(503), timeout]) {
      const { html } = await runPage(
        answering({ '/v1/me/preferences': fail }),
        locale,
      );
      assert.ok(!hasWaking(html));
      assert.ok(hasClass(html, 'profile-card'));
      assert.equal(partialBanners(html, locale).length, 0, locale);
      assert.ok(!hasClass(html, 'dashboard-retry'));
    }
});

test('AC13: only the admin roles fail: no banner and no admin card', async () => {
  for (const locale of locales)
    for (const fail of [() => error(503), timeout]) {
      const { html } = await runPage(
        answering({ '/v1/admin/me': fail }),
        locale,
      );
      assert.ok(!hasWaking(html));
      assert.ok(hasClass(html, 'profile-card'));
      assert.equal(partialBanners(html, locale).length, 0, locale);
      assert.ok(!hasClass(html, 'dashboard-retry'));
      assert.doesNotMatch(html, /profile-admin-title|href="\/admin/);
    }
});

test('AC13: the admin roles answer but the other five time out: the profile with a banner, not the waking panel', async () => {
  for (const locale of locales) {
    const respond = (call: Call) =>
      pathOf(call) === '/v1/admin/me'
        ? json(200, {
            roles: {
              admin: true,
              editor: false,
              publisher: false,
              reviewer: false,
              moderator: false,
            },
          })
        : timeout();
    const { html, calls } = await runPage(respond, locale);
    assert.equal(calls.length, 6);
    assert.ok(!hasWaking(html), `${locale}: not waking`);
    assert.ok(hasClass(html, 'profile-columns'), 'the profile');
    assert.equal(partialBanners(html, locale).length, 1, 'one banner');
    assert.match(html, /profile-admin-title/, 'the admin card shows');
  }
});

test('AC13: signed out: the signed-out view and no fetch', async () => {
  for (const locale of locales) {
    const { html, calls } = await runPage(timeout, locale, {
      signedIn: false,
    });
    assert.equal(calls.length, 0, locale);
    assert.ok(hasClass(html, 'profile-signed-out'));
    assert.ok(!hasWaking(html));
  }
});
