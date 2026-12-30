import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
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
import {
  adminMeResponseSchema,
  analyticsConfig,
  analyticsResponseSchema,
} from '@elzero/shared';
import { adminAnalyticsRestyle, fileText } from './test-pins';

// #86e: the admin-only analytics page /admin/analytics, restyled to the 86a
// header and card language, the 86b table and note language and the 86d
// tonal Total row (there is no Figma frame for this page). Spec:
// .abdy/jobs/86e/spec.md. Behaviour does not change.
// These tests pin the new markup (header, the weeks card, the four figure
// cards with an icon head, the loading card), the long date style and the
// appended 86e CSS section, and they pin, as guard rails, the weeks filter,
// the reads, the admin check, the refusal mapping and sign-in path, the cell
// helper and every table, caption, cell, note and line of the view (the view
// and the page must equal their abdy/86d text once the allowed edits are
// undone), and the server side that decides every permission and every
// suppression. admin-analytics.test.ts (39b) keeps pinning the page, unedited.
// Contract (beyond the spec text):
// - The page is rendered whole: getPreferences() and the Supabase session
//   are stubbed, and fetch answers /v1/admin/me and /v1/admin/analytics
//   (with or without ?weeks=). The view is also rendered directly.
// - Cards are the shared `Card` (a <section class="ui-card ...">); figure
//   cards are labelled by their h2 through aria-labelledby. Icons are
//   recognised by their SVG drawing, compared with AppIcon's own render.
// - Attributes are read in any order and case-insensitively.
// - "Unchanged" code: each source is normalised (whitespace collapsed, no
//   space next to brackets, tags or separators, no trailing comma), the
//   allowed edits are undone, and the sha256 must equal the normalised
//   abdy/86d (07647d5) text. A Card's attributes may come in any order.
// Modules are loaded lazily, so a broken module fails only its own tests.

// --- Harness -----------------------------------------------------------------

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
const sessionValue = 'session-value-86e';
const cache = createRequire(import.meta.url).cache;
const stub = (path: string, exports: Record<string, unknown>) => {
  const filename = fileURLToPath(new URL(path, import.meta.url));
  cache[filename] = {
    id: filename,
    filename,
    loaded: true,
    exports,
  } as never;
};
stub('./supabase-server.ts', {
  createSupabaseServerClient: async () => ({
    auth: {
      getSession: async () => ({
        data: {
          session: state.signedIn ? { access_token: sessionValue } : null,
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
const load = (path: string) => import(path) as Promise<Mod>;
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
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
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
const read = (path: string) => {
  const url = new URL(path, import.meta.url);
  assert.ok(existsSync(url), `${path} exists`);
  return readFileSync(url, 'utf8');
};
const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const sha = (text: string) => createHash('sha256').update(text).digest('hex');

/** The whole element that opens at `start`, nested same-name tags included. */
function outer(html: string, start: number): string {
  const tag = html.slice(start).match(/^<([a-zA-Z][\w-]*)/)?.[1];
  assert.ok(tag, 'no element at index');
  const re = new RegExp(`<${tag}\\b[^>]*>|</${tag}>`, 'gi');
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
    'gi',
  );
function byClass(html: string, name: string): string {
  const match = classRe(name).exec(html);
  assert.ok(match, `no .${name}`);
  return outer(html, match.index);
}
const allByClass = (html: string, name: string) =>
  [...html.matchAll(classRe(name))].map((m) => outer(html, m.index));
const hasClass = (html: string, name: string) => classRe(name).test(html);
const indexOfClass = (html: string, name: string) =>
  html.search(new RegExp(classRe(name).source, 'i'));
/** The whole opening tag of an element (`html` starts with it). */
const tagOf = (element: string) => element.match(/^<[^>]*>/)?.[0] ?? '';
const tagName = (element: string) =>
  element.match(/^<([a-zA-Z][\w-]*)/)?.[1]?.toLowerCase();
const attr = (attrs: string, name: string) =>
  attrs.match(new RegExp(`\\s${escapeRe(name)}="([^"]*)"`, 'i'))?.[1];
const classesOf = (tag: string) => (attr(tag, 'class') ?? '').split(/\s+/);
const innerOf = (element: string) =>
  element.slice(tagOf(element).length, element.lastIndexOf('</'));
const links = (html: string) =>
  [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)].map((m) => ({
    attrs: m[1]!,
    href: attr(m[1]!, 'href'),
    text: textOf(m[2]!),
  }));
const buttons = (html: string) =>
  [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)].map((m) => ({
    attrs: m[1]!,
    cls: attr(m[1]!, 'class') ?? '',
    type: attr(m[1]!, 'type'),
    text: textOf(m[2]!),
  }));
const tags = (html: string, name: string) =>
  [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, 'gi'))].map((m) => m[0]);
const headings = (html: string) =>
  [...html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)].map((m) =>
    Number(m[1]),
  );
/** The h2 whose id is `id`: its opening tag and inner HTML. */
function h2ById(html: string, id: string | undefined) {
  assert.ok(id, 'an aria-labelledby id');
  const m = new RegExp(
    `<h2\\b[^>]*\\sid="${escapeRe(id)}"[^>]*>([\\s\\S]*?)</h2>`,
    'i',
  ).exec(html);
  assert.ok(m, `an h2 with id ${id}`);
  return { at: m.index, inner: m[1]!, whole: m[0] };
}
const alerts = (html: string) =>
  [...html.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/gi)]
    .filter((m) => attr(m[1]!, 'role') === 'alert')
    .map((m) => ({
      at: m.index,
      whole: m[0],
      attrs: m[1]!,
      inner: m[2]!,
      text: textOf(m[2]!),
    }));
/** The direct child nodes of `html`: elements, and text runs as text. */
function nodes(html: string) {
  const out: { kind: 'element' | 'text'; html: string }[] = [];
  let rest = html;
  while (rest) {
    if (rest.startsWith('<')) {
      const el = outer(rest, 0);
      out.push({ kind: 'element', html: el });
      rest = rest.slice(el.length);
    } else {
      const at = rest.indexOf('<');
      const text = at < 0 ? rest : rest.slice(0, at);
      if (text.trim()) out.push({ kind: 'text', html: text });
      rest = at < 0 ? '' : rest.slice(at);
    }
  }
  return out;
}
/** The direct children of `html`, as whole elements (no text allowed). */
function children(html: string) {
  return nodes(html.trim()).map((n) => {
    assert.equal(n.kind, 'element', `an element, not text: ${n.html}`);
    return n.html;
  });
}

// Icons: an SVG is matched by its drawing.
const svgs = (html: string) =>
  [...html.matchAll(/<svg\b([^>]*)>([\s\S]*?)<\/svg>/gi)].map((m) => ({
    at: m.index,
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
const allIconsHidden = (html: string) =>
  svgs(html).every((svg) => /\saria-hidden="true"/i.test(` ${svg.attrs}`));

// --- Fixtures ----------------------------------------------------------------

type Json = Record<string, unknown>;
const shown = (value: number) => ({ value, suppressed: false as const });
const hiddenCell = { value: null, suppressed: true as const };
// A 60-character stage title (English) beside its Arabic title, an Arabic
// only title, and a stage with no title (the key fallback).
const longTitle =
  'Responsive layouts with CSS Grid, Flexbox and container units'.slice(0, 60);
const titleAr = 'تخطيطات متجاوبة باستخدام الشبكة والصناديق المرنة';
const titleBetaAr = 'تنسيق الصفحات';
const versionLabel = '2026.12-r1';
const generatedAt = '2026-12-13T08:30:00.000Z';
const report = (extra: Json = {}) => ({
  eventSchemaVersion: 1,
  generatedAt,
  minCell: 5,
  inactiveDays: 14,
  activation: {
    total: {
      signedUp: shown(57),
      onboardingCompleted: hiddenCell,
      anyLearningAction: shown(16),
      activated: shown(8),
      activationRate: 0.4,
    },
    cohorts: [
      {
        weekStart: '2026-11-16',
        signedUp: shown(12),
        onboardingCompleted: hiddenCell,
        anyLearningAction: shown(0),
        activated: shown(0),
        activationRate: null,
      },
      {
        weekStart: '2026-11-23',
        signedUp: shown(20),
        onboardingCompleted: shown(15),
        anyLearningAction: shown(10),
        activated: shown(8),
        activationRate: 0.4,
      },
      {
        weekStart: '2026-12-07',
        signedUp: shown(25),
        onboardingCompleted: shown(5),
        anyLearningAction: shown(6),
        activated: null,
        activationRate: null,
      },
    ],
  },
  retention: {
    cohorts: [
      {
        weekStart: '2026-11-16',
        size: shown(12),
        weeks: [
          { offset: 1, retained: shown(6), rate: 0.5 },
          { offset: 2, retained: hiddenCell, rate: null },
          { offset: 4, retained: shown(0), rate: null },
          { offset: 8, retained: null, rate: null },
        ],
      },
      {
        weekStart: '2026-12-07',
        size: hiddenCell,
        weeks: [{ offset: 1, retained: null, rate: null }],
      },
    ],
  },
  version: { label: versionLabel },
  stages: [
    {
      key: 'stage-alpha',
      titleAr,
      titleEn: longTitle,
      reached: shown(20),
      finished: hiddenCell,
      inProgress: hiddenCell,
      dropped: hiddenCell,
      dropoutRate: null,
    },
    {
      key: 'stage-beta',
      titleAr: titleBetaAr,
      titleEn: null,
      reached: hiddenCell,
      finished: hiddenCell,
      inProgress: hiddenCell,
      dropped: hiddenCell,
      dropoutRate: null,
    },
    {
      key: 'stage-gamma',
      titleAr: null,
      titleEn: null,
      reached: shown(30),
      finished: shown(10),
      inProgress: shown(12),
      dropped: shown(8),
      dropoutRate: 0.2667,
    },
  ],
  excludedOtherVersion: hiddenCell,
  ...extra,
});
type Report = ReturnType<typeof report>;
const emptyCohorts = report({
  activation: { ...report().activation, cohorts: [] },
  retention: { cohorts: [] },
});
const noVersion = report({ version: null, stages: [] });
const noStages = report({ stages: [] });

const roles = (over: Json = {}) => ({
  roles: {
    admin: false,
    editor: false,
    publisher: false,
    reviewer: false,
    moderator: false,
    ...over,
  },
});
const admin = roles({ admin: true });
const notAdmin = roles({ editor: true, publisher: true, reviewer: true });
const eyebrow = { en: 'Admin workspace', ar: 'مساحة الإدارة' };

type AnalyticsCopy = {
  title: string;
  loading: string;
  reload: string;
  utc: string;
  weekOf: string;
  weeks: Record<string, string>;
  errors: Record<
    'rateLimited' | 'analyticsUnavailable' | 'unavailable',
    string
  >;
  cells: Record<string, string>;
  overview: Record<string, string>;
  activation: Record<string, string>;
  retention: Record<string, string>;
  stages: Record<string, string>;
};
async function copy(locale: Locale): Promise<AnalyticsCopy> {
  const { adminAnalyticsCopy } = await load('./admin/analytics-copy');
  assert.ok(adminAnalyticsCopy, 'adminAnalyticsCopy');
  return (adminAnalyticsCopy as Record<Locale, AnalyticsCopy>)[locale];
}
type ActionsCopy = {
  signIn: string;
  reload: string;
  refusal: Record<'unauthenticated' | 'forbidden' | 'unavailable', string>;
};
async function actionsCopy(locale: Locale): Promise<ActionsCopy> {
  const { adminActionsCopy } = await load('./admin/actions-copy');
  assert.ok(adminActionsCopy, 'adminActionsCopy');
  return (adminActionsCopy as Record<Locale, ActionsCopy>)[locale];
}
const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? '');
const tagOfLocale = (locale: Locale) => (locale === 'ar' ? 'ar-EG' : 'en');

// --- Fetch stub (the page reads) ---------------------------------------------

/** A body, an HTTP status, or an HTTP status with a problem code. */
type Answer = number | object | { problem: [number, string] };
type Api = {
  /** The /v1/admin/me body, or an HTTP status to fail with. */
  me: Answer;
  /** The /v1/admin/analytics body, or a status / problem. */
  analytics?: Answer;
  signedOut?: boolean;
  /** searchParams.weeks */
  weeks?: string | string[];
};
type Call = { url: string; method: string };
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const problem = (status: number, code: string) => ({
  problem: [status, code] as [number, string],
});
const answer = (value: Answer | undefined) => {
  if (value === undefined)
    return json(404, { code: 'not_found', message: 'x', requestId: 'r' });
  if (typeof value === 'number')
    return json(value, { code: 'error', message: 'x', requestId: 'r' });
  if ('problem' in value) {
    const [status, code] = (value as { problem: [number, string] }).problem;
    return json(status, { code, message: code, requestId: 'r' });
  }
  return json(200, value);
};
const realFetch = globalThis.fetch;
async function renderDefault(path: string, props: unknown = {}) {
  const mod = await load(path);
  assert.equal(typeof mod.default, 'function', `${path} default export`);
  const element = await (mod.default as (p: unknown) => Promise<ReactNode>)(
    props,
  );
  return wrap(await expand(element));
}
const pagePath = './admin/analytics/page';
const loadingPath = './admin/analytics/loading';
async function renderWith(locale: Locale, api: Api) {
  state.locale = locale;
  state.signedIn = !api.signedOut;
  const calls: Call[] = [];
  globalThis.fetch = (async (url: string | URL, init: RequestInit = {}) => {
    calls.push({
      url: String(url),
      method: (init.method ?? 'GET').toUpperCase(),
    });
    const pathname = new URL(String(url)).pathname;
    if (pathname === '/v1/admin/me') return answer(api.me);
    if (pathname === '/v1/admin/analytics') return answer(api.analytics);
    return json(404, { code: 'not_found', message: 'x', requestId: 'r' });
  }) as typeof fetch;
  process.env.NEXT_PUBLIC_API_URL = 'http://api.test';
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://supabase.test';
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'publishable-test';
  const params: Json = 'weeks' in api ? { weeks: api.weeks } : {};
  const searchParams = Object.assign(Promise.resolve(params), params);
  try {
    const html = await renderDefault(pagePath, { searchParams });
    return { html, calls };
  } finally {
    globalThis.fetch = realFetch;
    state.signedIn = true;
  }
}
const callsOf = (calls: Call[]) =>
  calls
    .map((c) => {
      const url = new URL(c.url);
      return `${c.method} ${url.pathname}${url.search}`;
    })
    .sort();
async function renderLoading(locale: Locale) {
  state.locale = locale;
  return renderDefault(loadingPath);
}

type Kind = 'ok' | 'error' | 'refusal';
type PageState = {
  name: string;
  kind: Kind;
  api: Api;
  /** The report the page shows (ok states). */
  body?: Report;
  /** The weeks the selector shows. */
  shows?: number;
};
const ok = (name: string, body: Report, weeks?: string): PageState => ({
  name,
  kind: 'ok',
  api: { me: admin, analytics: body, ...(weeks ? { weeks } : {}) },
  body,
  shows: weeks ? Number(weeks) : analyticsConfig.defaultWeeks,
});
const pageStates: PageState[] = [
  ok('ok default weeks', report()),
  ok('ok 4 weeks', report(), '4'),
  ok('ok 26 weeks', report(), '26'),
  ok('empty cohorts', emptyCohorts, '8'),
  ok('no published version', noVersion),
  ok('a version with no stages', noStages),
  {
    name: 'rate limited',
    kind: 'error',
    api: { me: admin, analytics: problem(429, 'rate_limited'), weeks: '26' },
    shows: 26,
  },
  {
    name: 'analytics unavailable',
    kind: 'error',
    api: { me: admin, analytics: problem(409, 'analytics_unavailable') },
    shows: analyticsConfig.defaultWeeks,
  },
  {
    name: 'unavailable',
    kind: 'error',
    api: { me: admin, analytics: 500 },
    shows: analyticsConfig.defaultWeeks,
  },
  {
    name: 'invalid request',
    kind: 'error',
    api: { me: admin, analytics: problem(400, 'invalid_request') },
    shows: analyticsConfig.defaultWeeks,
  },
  {
    name: 'not an admin',
    kind: 'refusal',
    api: { me: notAdmin, analytics: 403 },
  },
  { name: 'me forbidden', kind: 'refusal', api: { me: 403, analytics: 403 } },
  {
    name: 'me unauthenticated',
    kind: 'refusal',
    api: { me: 401, analytics: 401 },
  },
  {
    name: 'signed out',
    kind: 'refusal',
    api: { me: admin, analytics: report(), signedOut: true },
  },
  {
    name: 'me unavailable',
    kind: 'refusal',
    api: { me: 500, analytics: report() },
  },
  {
    name: 'analytics forbidden',
    kind: 'refusal',
    api: { me: admin, analytics: 403 },
  },
  {
    name: 'analytics unauthenticated',
    kind: 'refusal',
    api: { me: admin, analytics: 401 },
  },
];
const stateNamed = (name: string) => {
  const found = pageStates.find((s) => s.name === name);
  assert.ok(found, name);
  return found;
};
const pageOf = async (locale: Locale, s: PageState) =>
  (await renderWith(locale, s.api)).html;
const meOk = (s: PageState) => typeof s.api.me === 'object' && !s.api.signedOut;

// The view, rendered directly.
async function view(locale: Locale, props: Json = {}) {
  const loaded = (await load('./admin/analytics/analytics-view')).AnalyticsView;
  assert.equal(typeof loaded, 'function', 'AnalyticsView');
  return wrap(
    createElement(
      loaded as never,
      {
        locale,
        report: report(),
        error: null,
        weeks: 12,
        ...props,
      } as never,
    ),
  );
}
type ViewState = {
  name: string;
  render: (locale: Locale) => Promise<string>;
};
const viewStates: ViewState[] = [
  { name: 'view ok 8 weeks', render: (l) => view(l, { weeks: 8 }) },
  {
    name: 'view invalid request',
    render: (l) => view(l, { report: null, error: 'invalid_request' }),
  },
];

/** Every page state named in the spec, the view states and the loading. */
async function everyState() {
  const out: { name: string; locale: Locale; html: string; kind: string }[] =
    [];
  for (const locale of locales) {
    for (const s of pageStates)
      out.push({
        name: s.name,
        kind: 'page',
        locale,
        html: await pageOf(locale, s),
      });
    for (const v of viewStates)
      out.push({
        name: v.name,
        kind: 'view',
        locale,
        html: await v.render(locale),
      });
    out.push({
      name: 'loading',
      kind: 'loading',
      locale,
      html: await renderLoading(locale),
    });
  }
  return out;
}

test('fixtures: every me and analytics body passes the shared schemas; one stage has a 60-character title and one only its key', () => {
  for (const me of [admin, notAdmin])
    assert.ok(adminMeResponseSchema.safeParse(me).success, 'me');
  for (const body of [report(), emptyCohorts, noVersion, noStages]) {
    const result = analyticsResponseSchema.safeParse(body);
    assert.ok(result.success, JSON.stringify(result.error?.issues));
  }
  assert.equal(longTitle.length, 60);
  assert.equal(
    report().stages.filter((s) => s.titleAr === null && s.titleEn === null)
      .length,
    1,
  );
  assert.deepEqual([...analyticsConfig.retentionOffsets], [1, 2, 4, 8]);
  assert.equal(analyticsConfig.defaultWeeks, 12);
});

// --- AC 1-5: the page and view keep their reads, checks and behaviour --------

/**
 * A source normalised for comparison: whitespace collapsed, no space next to
 * a bracket, a tag bracket or a separator, no trailing comma. Prettier's
 * re-wrapping of moved lines therefore changes nothing.
 */
const norm = (text: string) =>
  text
    .replace(/\s+/g, ' ')
    .replace(/ ?([<>{}()[\],;]) ?/g, '$1')
    .replace(/,([)\]}])/g, '$1');
const permutations = (items: string[]): string[][] =>
  items.length <= 1
    ? [items]
    : items.flatMap((item, i) =>
        permutations([...items.slice(0, i), ...items.slice(i + 1)]).map(
          (rest) => [item, ...rest],
        ),
      );
/** One allowed edit: any of `now` (normalised) goes back to `then`. */
type Edit = { now: string[]; then: string; count: number; what: string };
const edit = (
  now: string | string[],
  then: string,
  count: number,
  what: string,
): Edit => ({
  now: [...new Set((Array.isArray(now) ? now : [now]).map(norm))],
  then: norm(then),
  count,
  what,
});
/** A Card whose attributes come in any order, followed by `rest`. */
const cardOpen = (attrs: string[], rest = '') =>
  permutations(attrs).map((p) => `<Card ${p.join(' ')}>${rest}`);
const head = (icon: string, h2: string) =>
  `<div className="admin-card-head"><AppIcon name="${icon}" />${h2}</div>`;
/** Undoes every edit (each must occur exactly `count` times). */
function restore(src: string, edits: Edit[], path: string) {
  let text = norm(src);
  for (const e of edits) {
    const found = e.now.reduce((n, s) => n + text.split(s).length - 1, 0);
    assert.equal(found, e.count, `${path}: ${e.what} (${found} found)`);
    for (const s of e.now) text = text.split(s).join(e.then);
  }
  return text;
}
const pageSrc = './admin/analytics/page.tsx';
const viewSrc = './admin/analytics/analytics-view.tsx';
const loadingSrc = './admin/analytics/loading.tsx';
const pageEdits: Edit[] = [
  edit("import { adminCopy } from '../copy';", '', 1, 'the ../copy import'),
  // 183d: the waking gate right after the reads, and its import.
  edit(
    "import { adminWaking } from '../admin-waking';",
    '',
    1,
    'the 183d ../admin-waking import',
  ),
  edit(
    'const waking = await adminWaking(locale, t.title, [me, result]); if (waking) return waking;',
    '',
    1,
    'the 183d waking gate',
  ),
  edit(
    [
      '<div className="admin-page admin-content">',
      '<div className="admin-content admin-page">',
    ],
    '<div className="admin-page">',
    1,
    'the admin-page admin-content root',
  ),
  edit(
    '<header className="admin-header"><div className="eyebrow"><span aria-hidden="true" />{adminCopy[locale].eyebrow}</div><h1>{t.title}</h1></header>',
    '<header><h1>{t.title}</h1></header>',
    1,
    'the header: eyebrow, h1',
  ),
];
type FigureCard = {
  kind: 'overview' | 'activation' | 'retention' | 'stages';
  icon: string;
  heading: string;
};
const figureCards: FigureCard[] = [
  { kind: 'overview', icon: 'info', heading: '{t.overview.heading}' },
  { kind: 'activation', icon: 'progress', heading: '{a.heading}' },
  { kind: 'retention', icon: 'planner', heading: '{r.heading}' },
  { kind: 'stages', icon: 'roadmap', heading: '{s.heading}' },
];
const viewEdits: Edit[] = [
  edit(
    "import { AppIcon, Button, Card } from '@elzero/ui';",
    "import { Button } from '@elzero/ui';",
    1,
    'the @elzero/ui import',
  ),
  edit("dateStyle: 'long'", "dateStyle: 'medium'", 2, 'long dates'),
  edit(
    '<Card className="admin-card admin-weeks-card"><form className="analytics-weeks admin-form" action="/admin/analytics" method="get">',
    '<form className="analytics-weeks" action="/admin/analytics" method="get">',
    1,
    'the weeks Card and the admin-form class',
  ),
  edit('</form></Card>', '</form>', 1, 'the weeks Card closes after the form'),
  ...figureCards.map((c) =>
    edit(
      cardOpen(
        [
          `className="admin-card admin-${c.kind}-card"`,
          `aria-labelledby="analytics-${c.kind}"`,
        ],
        head(c.icon, `<h2 id="analytics-${c.kind}">${c.heading}</h2>`),
      ),
      `<section className="admin-card" aria-labelledby="analytics-${c.kind}"><h2 id="analytics-${c.kind}">${c.heading}</h2>`,
      1,
      `the ${c.kind} Card and its head`,
    ),
  ),
  edit('</Card>', '</section>', 4, 'every figure Card closes'),
];
// The normalised abdy/86d (07647d5) text of each file, as sha256.
const restored: { path: string; edits: Edit[]; digest: string }[] = [
  {
    path: pageSrc,
    edits: pageEdits,
    digest: adminAnalyticsRestyle.restored.page,
  },
  {
    path: viewSrc,
    edits: viewEdits,
    digest: adminAnalyticsRestyle.restored.view,
  },
];

test('AC1/AC2/AC6/AC8/AC9/AC20: the page and the view equal their abdy/86d text once the allowed edits are undone (copy import, root, header, the weeks Card, the four Cards with their heads, long dates)', () => {
  for (const { path, edits, digest } of restored)
    assert.equal(
      sha(restore(read(path), edits, path)),
      digest,
      `${path}: only the allowed edits (weeksOf, reads, refusal, cell helper, every table, cell, note and line unchanged)`,
    );
});

test('AC1: the page keeps weeksOf, one Promise.all, the refusal expression, AdminNav current, the ActionsRefusal next path and the view props (source)', () => {
  const src = read(pageSrc);
  for (const re of [
    /function weeksOf\(value: string \| string\[\] \| undefined\): number \| null \{/,
    /return weekOptions\.find\(\(option\) => String\(option\) === value\) \?\? null;/,
    /const params = await searchParams;/,
    /const weeks = weeksOf\(params\.weeks\);/,
    /Promise\.all\(\[\s*getPreferences\(\),\s*getAdminMe\(\),\s*getAdminAnalytics\(weeks\),?\s*\]\)/,
    /const t = adminAnalyticsCopy\[locale\];/,
    /refusalOf\(me\) \?\?/,
    /result\.error === 'forbidden' \|\| result\.error === 'unauthenticated'/,
    /\{me\.ok && \(\s*<AdminNav locale=\{locale\} roles=\{me\.data\.roles\} current="analytics" \/>\s*\)\}/,
    /<ActionsRefusal\s+locale=\{locale\}\s+error=\{refusal\}\s+next="\/admin\/analytics"\s+\/>/,
    /report=\{result\.ok \? result\.data : null\}/,
    /error=\{result\.ok \? null : result\.error\}/,
    /weeks=\{weeks \?\? analyticsConfig\.defaultWeeks\}/,
    /title: adminAnalyticsCopy\[locale\]\.title/,
    /import \{ adminCopy \} from '\.\.\/copy';/,
    /\{adminCopy\[locale\]\.eyebrow\}/,
  ])
    assert.match(src, re, `${pageSrc}: ${re}`);
  assert.equal(src.match(/Promise\.all\(/g)?.length, 1, 'one Promise.all');
  assert.doesNotMatch(src, /admin-header-intro|t\.intro/, 'no intro (Q12)');
});

test('AC2: the view keeps its exports, the one cell helper, the error branch with the form before the alert, and stays a server component with five Cards', () => {
  const src = read(viewSrc);
  assert.doesNotMatch(src, /'use client'/, 'the view stays server');
  for (const re of [
    /export const weekOptions = \[4, 8, 12, 26\] as const;/,
    /export function AnalyticsView\(\{\s*locale,\s*report,\s*error,\s*weeks,?\s*\}/,
    /const readsPerMinute = 10;/,
    /const count = \(cell: Cell \| null, secondary = false\) => \{/,
    /const rate = \(value: number \| null, pending = false\) =>/,
    /if \(error \|\| !report\) \{/,
    /import \{ AppIcon, Button, Card \} from '@elzero\/ui';/,
  ])
    assert.match(src, re, `${viewSrc}: ${re}`);
  const errorBranch = src.slice(
    src.indexOf('if (error || !report) {'),
    src.indexOf('const min = number.format(report.minCell);'),
  );
  assert.ok(
    errorBranch.indexOf('{form}') >= 0 &&
      errorBranch.indexOf('{form}') < errorBranch.indexOf('role="alert"'),
    'the weeks card comes before the alert, which sits outside it',
  );
  assert.doesNotMatch(errorBranch, /<Card\b/, 'no card around the alert');
  assert.equal(src.match(/<Card\b/g)?.length, 5, 'five Cards');
  assert.equal(src.match(/<AppIcon\b/g)?.length, 4, 'four head icons');
  assert.ok(
    src.indexOf('admin-weeks-card') < src.indexOf('if (error || !report) {'),
    'the weeks Card is the form constant',
  );
});

test('AC1: generateMetadata keeps the Analytics title', async () => {
  for (const locale of locales) {
    state.locale = locale;
    const t = await copy(locale);
    const mod = (await load(pagePath)) as {
      generateMetadata: () => Promise<{ title: string }>;
    };
    assert.deepEqual(await mod.generateMetadata(), { title: t.title });
  }
});

test('AC1: the page reads /v1/admin/me and /v1/admin/analytics once each, forwards only 4, 8, 12 or 26 weeks and writes nothing', async () => {
  for (const s of pageStates) {
    if (s.api.signedOut) continue;
    const { calls } = await renderWith('en', s.api);
    const weeks = typeof s.api.weeks === 'string' ? s.api.weeks : null;
    assert.deepEqual(
      callsOf(calls),
      [
        `GET /v1/admin/analytics${weeks ? `?weeks=${weeks}` : ''}`,
        'GET /v1/admin/me',
      ],
      s.name,
    );
    for (const call of calls) assert.equal(call.method, 'GET', s.name);
  }
  for (const weeks of ['0', '27', '1.5', ' 8', ['4', '8']] as const) {
    const { calls, html } = await renderWith('en', {
      me: admin,
      analytics: report(),
      weeks: weeks as string | string[],
    });
    assert.deepEqual(
      callsOf(calls),
      ['GET /v1/admin/analytics', 'GET /v1/admin/me'],
      `${JSON.stringify(weeks)} is not forwarded`,
    );
    assert.match(
      tags(html, 'option').find((o) => /\sselected=""/.test(o)) ?? '',
      /value="12"/,
      `${JSON.stringify(weeks)} selects 12`,
    );
  }
});

// --- AC 6, 19, 35: header, refusals, errors ------------------------------------

/** The part of a page after the header and the sub-nav. */
function viewArea(html: string) {
  const inner = html.slice(tagOf(html).length, -'</div>'.length);
  let rest = inner.slice(outer(inner, 0).length);
  if (hasClass(tagOf(rest), 'admin-subnav'))
    rest = rest.slice(outer(rest, 0).length);
  return rest;
}

test('AC6/AC7: the page is div.admin-page.admin-content whose header holds the eyebrow, then one h1, nothing else, in every state', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    for (const s of pageStates) {
      const html = await pageOf(locale, s);
      const what = `${locale} ${s.name}`;
      assert.equal(tagName(html), 'div', `${what}: the root is a div`);
      const root = classesOf(tagOf(html));
      for (const cls of ['admin-page', 'admin-content'])
        assert.ok(root.includes(cls), `${what}: root .${cls}`);
      const headerTags = tags(html, 'header');
      assert.equal(headerTags.length, 1, `${what}: one header`);
      assert.deepEqual(
        classesOf(headerTags[0]!),
        ['admin-header'],
        `${what}: header.admin-header`,
      );
      assert.ok(
        tagOf(html.slice(tagOf(html).length))
          .toLowerCase()
          .startsWith('<header'),
        `${what}: the header comes first`,
      );
      const header = outer(html, html.search(/<header\b/i));
      const brow = byClass(header, 'eyebrow');
      assert.equal(tagName(brow), 'div', `${what}: div.eyebrow`);
      const dot = brow.slice(tagOf(brow).length).match(/^<span\b[^>]*>/i)?.[0];
      assert.ok(
        dot && attr(dot, 'aria-hidden') === 'true',
        `${what}: hidden dot`,
      );
      assert.equal(textOf(brow), eyebrow[locale], `${what}: eyebrow text`);
      const h1s = [...header.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)];
      assert.equal(h1s.length, 1, `${what}: one h1 in the header`);
      assert.equal(textOf(h1s[0]![1]!), t.title, `${what}: h1`);
      assert.equal(tagOf(h1s[0]![0]), '<h1>', `${what}: a plain h1`);
      assert.ok(header.indexOf(brow) < h1s[0]!.index, `${what}: eyebrow first`);
      const rest = header
        .slice(tagOf(header).length, -'</header>'.length)
        .replace(brow, '')
        .replace(h1s[0]![0], '');
      assert.equal(rest.trim(), '', `${what}: nothing else, no intro`);
    }
  }
});

test('AC6: the sub-navigation follows the header, before the content, only when /v1/admin/me succeeds, with Analytics current', async () => {
  for (const locale of locales) {
    for (const s of pageStates) {
      const html = await pageOf(locale, s);
      const what = `${locale} ${s.name}`;
      if (!meOk(s)) {
        assert.equal(hasClass(html, 'admin-subnav'), false, `${what}: nav`);
        continue;
      }
      const end = html.search(/<\/header>/i);
      const nav = indexOfClass(html, 'admin-subnav');
      assert.ok(nav > end, `${what}: sub-nav after the header`);
      const content = Math.min(
        ...[
          indexOfClass(html, 'admin-card'),
          html.search(/role="alert"/i),
        ].filter((i) => i >= 0),
      );
      assert.ok(nav < content, `${what}: sub-nav before the content`);
      if (s.api.me !== admin) continue;
      const tab = links(byClass(html, 'admin-subnav')).find(
        (l) => attr(l.attrs, 'aria-current') === 'page',
      );
      assert.equal(tab?.href, '/admin/analytics', `${what}: current tab`);
    }
  }
});

test('AC19/AC35: a non-admin, a signed-out visitor, an unavailable /v1/admin/me and a refused analytics read get one refusal with its link, and no card, form, select, table or button', async () => {
  const login = `/login?next=${encodeURIComponent('/admin/analytics')}`;
  for (const locale of locales) {
    const t = await actionsCopy(locale);
    const cases: [string, string, string | null][] = [
      ['not an admin', t.refusal.forbidden, null],
      ['me forbidden', t.refusal.forbidden, null],
      ['me unauthenticated', t.refusal.unauthenticated, login],
      ['signed out', t.refusal.unauthenticated, login],
      ['me unavailable', t.refusal.unavailable, ''],
      ['analytics forbidden', t.refusal.forbidden, null],
      ['analytics unauthenticated', t.refusal.unauthenticated, login],
    ];
    assert.equal(
      cases.length,
      pageStates.filter((s) => s.kind === 'refusal').length,
    );
    for (const [name, text, href] of cases) {
      const html = await pageOf(locale, stateNamed(name));
      const what = `${locale} ${name}`;
      const list = alerts(html);
      assert.equal(list.length, 1, `${what}: one alert`);
      assert.ok(list[0]!.text.startsWith(text), `${what}: ${text}`);
      assert.deepEqual(classesOf(`<p${list[0]!.attrs}>`), ['alert'], what);
      const alertLinks = links(list[0]!.inner);
      if (href === null) assert.equal(alertLinks.length, 0, `${what}: link`);
      else {
        assert.equal(alertLinks.length, 1, `${what}: one link`);
        assert.equal(alertLinks[0]!.href, href, `${what}: ${href}`);
      }
      assert.equal(hasClass(html, 'admin-card'), false, `${what}: card`);
      assert.doesNotMatch(
        html,
        /<section\b|<table\b|<form\b|<input\b|<select\b|<dl\b|<svg\b/i,
        `${what}: no card, form, select, table or figure`,
      );
      assert.equal(buttons(html).length, 0, `${what}: no button`);
      assert.equal(viewArea(html).trim(), list[0]!.whole, `${what}: only it`);
    }
  }
});

test('AC8/AC19: each error shows the weeks card, then one alert with the reload link after it and outside every card; no figure card, table or note', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const texts: Record<string, string> = {
      'rate limited': t.errors.rateLimited,
      'analytics unavailable': t.errors.analyticsUnavailable,
      unavailable: t.errors.unavailable,
      'invalid request': t.errors.unavailable,
    };
    for (const s of pageStates.filter((x) => x.kind === 'error')) {
      const html = await pageOf(locale, s);
      const what = `${locale} ${s.name}`;
      const parts = children(viewArea(html));
      assert.equal(parts.length, 2, `${what}: the weeks card, then the alert`);
      assert.deepEqual(
        classesOf(tagOf(parts[0]!)).sort(),
        ['admin-card', 'admin-weeks-card', 'ui-card', 'ui-card-surface'],
        `${what}: the weeks card first`,
      );
      assert.equal(tagName(parts[1]!), 'p', `${what}: then a p`);
      assert.equal(attr(tagOf(parts[1]!), 'role'), 'alert', what);
      assert.deepEqual(classesOf(tagOf(parts[1]!)), ['alert'], what);
      const list = alerts(html);
      assert.equal(list.length, 1, `${what}: one alert`);
      assert.ok(list[0]!.text.startsWith(texts[s.name]!), `${what}: text`);
      assert.deepEqual(
        links(list[0]!.inner).map((l) => [l.href, l.text]),
        [['', t.reload]],
        `${what}: the reload link`,
      );
      assert.equal(allByClass(html, 'admin-card').length, 1, `${what}: 1`);
      assert.doesNotMatch(html, /<table\b|<h2\b|<dl\b/i, `${what}: figures`);
      assert.equal(hasClass(html, 'admin-note'), false, `${what}: note`);
      assert.match(
        tags(html, 'option').find((o) => /\sselected=""/.test(o)) ?? '',
        new RegExp(`value="${s.shows}"`),
        `${what}: the selected weeks`,
      );
    }
  }
});

// --- AC 8-11: cards ------------------------------------------------------------

/** The weeks card: no head, no label, exactly the form. */
function checkWeeksCard(html: string, what: string) {
  const cards = allByClass(html, 'admin-weeks-card');
  assert.equal(cards.length, 1, `${what}: one weeks card`);
  const card = cards[0]!;
  const open = tagOf(card);
  assert.equal(tagName(card), 'section', `${what}: a section`);
  for (const cls of ['ui-card', 'admin-card', 'admin-weeks-card'])
    assert.ok(classesOf(open).includes(cls), `${what}: .${cls}`);
  assert.equal(attr(open, 'aria-labelledby'), undefined, `${what}: label`);
  assert.equal(attr(open, 'aria-label'), undefined, `${what}: aria-label`);
  assert.doesNotMatch(card, /<h\d\b|<svg\b|admin-card-head/i, `${what}: head`);
  const body = children(innerOf(card));
  assert.equal(body.length, 1, `${what}: only the form`);
  const form = body[0]!;
  assert.equal(tagName(form), 'form', `${what}: a form`);
  const formTag = tagOf(form);
  assert.deepEqual(
    classesOf(formTag).sort(),
    ['admin-form', 'analytics-weeks'],
    `${what}: form.analytics-weeks.admin-form`,
  );
  assert.equal(attr(formTag, 'action'), '/admin/analytics', what);
  assert.equal(attr(formTag, 'method'), 'get', what);
  const parts = children(innerOf(form));
  assert.equal(parts.length, 2, `${what}: the field, then the button`);
  assert.deepEqual(classesOf(tagOf(parts[0]!)), ['field'], `${what}: .field`);
  const field = children(innerOf(parts[0]!));
  assert.deepEqual(
    field.map((f) => tagName(f)),
    ['label', 'select'],
    `${what}: label, select`,
  );
  assert.equal(attr(tagOf(field[0]!), 'for'), 'analytics-weeks', what);
  assert.equal(attr(tagOf(field[1]!), 'id'), 'analytics-weeks', what);
  assert.equal(attr(tagOf(field[1]!), 'name'), 'weeks', what);
  assert.deepEqual(
    tags(field[1]!, 'option').map((o) => attr(o, 'value')),
    ['4', '8', '12', '26'],
    `${what}: the four options`,
  );
  const button = buttons(parts[1]!);
  assert.equal(button.length, 1, `${what}: one button`);
  assert.equal(button[0]!.type, 'submit', `${what}: submit`);
  assert.deepEqual(
    button[0]!.cls.split(/\s+/).sort(),
    ['ui-button', 'ui-button-filled'],
    `${what}: the filled Button`,
  );
  return card;
}

test('AC8/AC12: the weeks card is a Card with no head or label holding only form.analytics-weeks.admin-form: the labelled select, then the filled Show button; first after the sub-nav in the ok and error states', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    for (const s of pageStates.filter((x) => x.kind !== 'refusal')) {
      const html = await pageOf(locale, s);
      const what = `${locale} ${s.name}`;
      const card = checkWeeksCard(html, what);
      assert.equal(viewArea(html).indexOf(card), 0, `${what}: first`);
      assert.equal(buttons(card)[0]!.text, t.weeks.submit, `${what}: Show`);
      assert.equal(
        textOf(card.match(/<label\b[\s\S]*?<\/label>/i)![0]),
        t.weeks.label,
        `${what}: the label`,
      );
      assert.match(
        tags(card, 'option').find((o) => /\sselected=""/.test(o)) ?? '',
        new RegExp(`value="${s.shows}"`),
        `${what}: the selected weeks`,
      );
    }
  }
});

/** The figure card of `c.kind` labelled by an h2 holding `title`. */
async function checkCard(
  html: string,
  c: FigureCard,
  title: string,
  what = '',
) {
  const cards = allByClass(html, `admin-${c.kind}-card`);
  assert.equal(cards.length, 1, `${what}: one .admin-${c.kind}-card`);
  const card = cards[0]!;
  const open = tagOf(card);
  assert.equal(tagName(card), 'section', `${what}: a section`);
  for (const cls of ['ui-card', 'admin-card', `admin-${c.kind}-card`])
    assert.ok(classesOf(open).includes(cls), `${what}: .${cls}`);
  assert.equal(
    attr(open, 'aria-labelledby'),
    `analytics-${c.kind}`,
    `${what}: aria-labelledby`,
  );
  const h2 = h2ById(card, `analytics-${c.kind}`);
  assert.equal(h2.inner, textOf(h2.inner), `${what}: the h2 holds only text`);
  assert.equal(textOf(h2.inner), title, `${what}: h2 "${title}"`);
  assert.equal((card.match(/<h2\b/gi) ?? []).length, 1, `${what}: one h2`);
  // The head is the card's first child: the icon, then the h2.
  const inner = card.slice(open.length);
  assert.match(inner, /^<div\b/i, `${what}: the card starts with its head`);
  const cardHead = outer(inner, 0);
  assert.deepEqual(
    classesOf(tagOf(cardHead)),
    ['admin-card-head'],
    `${what}: div.admin-card-head`,
  );
  assert.ok(cardHead.includes(h2.whole), `${what}: the h2 is in the head`);
  const icons = svgs(cardHead);
  assert.equal(icons.length, 1, `${what}: one icon in the head`);
  assert.equal(
    icons[0]!.drawing,
    await iconDrawing(c.icon),
    `${what}: ${c.icon} icon`,
  );
  assert.ok(
    icons[0]!.at < cardHead.indexOf(h2.whole),
    `${what}: icon before the h2`,
  );
  assert.ok(allIconsHidden(cardHead), `${what}: icon hidden`);
  assert.equal(
    hasClass(cardHead, 'ui-status-badge'),
    false,
    `${what}: no chip in the head`,
  );
  assert.equal(
    textOf(cardHead.replace(h2.whole, '')),
    '',
    `${what}: nothing else in the head`,
  );
  assert.equal(svgs(card).length, 1, `${what}: no other icon in the card`);
  return {
    card,
    body: inner.slice(cardHead.length, -'</section>'.length),
  };
}
const headingOf = (t: AnalyticsCopy, kind: FigureCard['kind']) =>
  kind === 'overview' ? t.overview.heading! : t[kind].heading!;
const shape = (body: string) =>
  children(body).map((b) =>
    [tagName(b), ...classesOf(tagOf(b)).filter(Boolean)].join('.'),
  );

test('AC9/AC10: an ok page shows five cards in order, weeks, overview (info), activation (progress), retention (planner), stages (roadmap), stacked siblings, each figure card labelled by its icon head', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    for (const s of pageStates.filter((x) => x.kind === 'ok')) {
      const html = await pageOf(locale, s);
      const what = `${locale} ${s.name}`;
      const parts = children(viewArea(html));
      assert.equal(parts.length, 5, `${what}: five cards and nothing else`);
      assert.equal(parts[0], checkWeeksCard(html, what), `${what}: weeks`);
      for (const [i, c] of figureCards.entries()) {
        const { card } = await checkCard(
          html,
          c,
          headingOf(t, c.kind),
          `${what} ${c.kind}`,
        );
        assert.equal(card, parts[i + 1], `${what}: ${c.kind} in order`);
      }
      assert.ok(
        allByClass(html, 'admin-card').length >= 5,
        `${what}: five admin-card`,
      );
    }
  }
});

test('AC9/AC18: the overview card holds the six paragraphs, the legend h3 and dl.analytics-legend as plain text, no note or tile', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const html = await pageOf(locale, stateNamed('ok default weeks'));
    const { body } = await checkCard(
      html,
      figureCards[0]!,
      t.overview.heading!,
      `${locale} overview`,
    );
    assert.deepEqual(
      shape(body),
      ['p', 'p', 'p', 'p', 'p', 'p', 'h3', 'dl.analytics-legend'],
      `${locale}: the overview content`,
    );
    const parts = children(body);
    assert.equal(textOf(parts[6]!), t.overview.legend);
    assert.equal(textOf(parts[1]!), t.overview.cohorts);
    const legend = children(innerOf(parts[7]!));
    assert.equal(legend.length, 3, `${locale}: three legend entries`);
    for (const entry of legend)
      assert.match(entry, /^<div><dt>[^<]+<\/dt><dd>[^<]+<\/dd><\/div>$/);
    assert.match(parts[0]!, /<time\b/, `${locale}: generatedAt first`);
  }
});

test('AC9/AC18: the activation card holds the definition, the table, the total note tile and the onboarding line; with no cohorts the definition and the empty line', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const a = t.activation;
    const html = await pageOf(locale, stateNamed('ok default weeks'));
    const { body } = await checkCard(
      html,
      figureCards[1]!,
      a.heading!,
      `${locale} activation`,
    );
    assert.deepEqual(shape(body), [
      'p',
      'div.admin-table-wrap',
      'p.admin-note',
      'p',
    ]);
    const parts = children(body);
    assert.equal(textOf(parts[0]!), a.definition);
    assert.equal(attr(tagOf(parts[2]!), 'id'), 'analytics-total-note');
    assert.equal(textOf(parts[3]!), a.onboardingNote);
    const empty = await pageOf(locale, stateNamed('empty cohorts'));
    const e = await checkCard(empty, figureCards[1]!, a.heading!, locale);
    assert.deepEqual(shape(e.body), ['p', 'p'], `${locale}: empty`);
    const number = new Intl.NumberFormat(tagOfLocale(locale));
    assert.equal(
      textOf(children(e.body)[1]!),
      fill(a.empty!, { weeks: number.format(8) }),
    );
  }
});

test('AC9/AC18: the retention card holds the table and the week-number note tile; with no cohorts only the empty line', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const r = t.retention;
    const html = await pageOf(locale, stateNamed('ok default weeks'));
    const { body } = await checkCard(html, figureCards[2]!, r.heading!, locale);
    assert.deepEqual(shape(body), ['div.admin-table-wrap', 'p.admin-note']);
    const empty = await pageOf(locale, stateNamed('empty cohorts'));
    const e = await checkCard(empty, figureCards[2]!, r.heading!, locale);
    assert.deepEqual(shape(e.body), ['p'], `${locale}: empty`);
    const number = new Intl.NumberFormat(tagOfLocale(locale));
    assert.equal(textOf(e.body), fill(r.empty!, { weeks: number.format(8) }));
  }
});

test('AC9/AC18: the stages card holds the version line, the table and the excluded line; no version or no stages say so beside the excluded line', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const s = t.stages;
    const check = async (name: string, expected: string[]) => {
      const html = await pageOf(locale, stateNamed(name));
      const { body } = await checkCard(html, figureCards[3]!, s.heading!, name);
      assert.deepEqual(shape(body), expected, `${locale} ${name}`);
      return children(body);
    };
    const full = await check('ok default weeks', [
      'p',
      'div.admin-table-wrap',
      'p',
    ]);
    assert.equal(
      textOf(full[0]!),
      fill(s.version!, { label: versionLabel }),
      `${locale}: version line`,
    );
    assert.match(full[0]!, /<bdi dir="auto">2026\.12-r1<\/bdi>/);
    const none = await check('no published version', ['p', 'p']);
    assert.equal(textOf(none[0]!), s.noVersion);
    const empty = await check('a version with no stages', ['p', 'p', 'p']);
    assert.equal(textOf(empty[1]!), s.noStages);
    const fewer = fill(t.cells.fewer!, {
      min: new Intl.NumberFormat(tagOfLocale(locale)).format(5),
    });
    for (const parts of [full, none, empty])
      assert.equal(
        textOf(parts.at(-1)!),
        fill(s.excluded!, { cell: fewer }),
        `${locale}: the excluded line last`,
      );
  }
});

test('AC10/AC34: every section is a ui-card admin-card, none nests in another; no <section in the three route files; every AppIcon sits in a head', async () => {
  for (const { name, locale, html } of await everyState()) {
    for (const section of tags(html, 'section'))
      assert.ok(
        classesOf(section).includes('ui-card') &&
          classesOf(section).includes('admin-card'),
        `${locale} ${name}: ${section}`,
      );
    for (const m of html.matchAll(/<section\b/gi))
      assert.doesNotMatch(
        innerOf(outer(html, m.index)),
        /<section\b/i,
        `${locale} ${name}: nested section`,
      );
    for (const svg of svgs(html)) {
      const before = html.slice(0, svg.at);
      const headAt = before.lastIndexOf('class="admin-card-head"');
      assert.ok(headAt >= 0, `${locale} ${name}: an icon outside a head`);
      assert.equal(
        before.slice(headAt).match(/<\/div>/g),
        null,
        `${locale} ${name}: the icon sits in its head`,
      );
    }
  }
  for (const path of [pageSrc, viewSrc, loadingSrc])
    assert.doesNotMatch(read(path), /<section\b/, `${path}: no raw section`);
  assert.match(read(loadingSrc), /import \{ Card \} from '@elzero\/ui';/);
});

// --- AC 13-18: tables ----------------------------------------------------------

type Table = {
  table: string;
  caption: string;
  heads: string[];
  rows: { header: string; cells: string[]; labels: (string | undefined)[] }[];
  foot: string;
};
function tablesOf(html: string): Table[] {
  return [...html.matchAll(/<table\b/gi)].map((m) => {
    const table = outer(html, m.index);
    assert.deepEqual(
      classesOf(tagOf(table)),
      ['admin-table', 'analytics-table'],
      'table.admin-table.analytics-table',
    );
    const before = html.slice(0, m.index);
    assert.match(
      before.slice(before.lastIndexOf('<')),
      /^<div class="admin-table-wrap">$/,
      'the table is the wrapper’s only child',
    );
    const caption =
      /^<table\b[^>]*><caption class="visually-hidden">([\s\S]*?)<\/caption>/i.exec(
        table,
      );
    assert.ok(caption, 'a visually-hidden caption first');
    const thead = outer(table, table.search(/<thead\b/i));
    const heads = [...thead.matchAll(/<th\b([^>]*)>([\s\S]*?)<\/th>/gi)].map(
      (h) => {
        assert.equal(attr(h[1]!, 'scope'), 'col', 'th scope=col');
        return textOf(h[2]!);
      },
    );
    const tbody = outer(table, table.search(/<tbody\b/i));
    const rows = [...tbody.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(
      (r) => {
        const th = /^<th\b([^>]*)>([\s\S]*?)<\/th>/i.exec(r[1]!);
        assert.ok(th, 'each body row starts with its row header');
        assert.equal(attr(th[1]!, 'scope'), 'row', 'th scope=row');
        const tds = [...r[1]!.matchAll(/<td\b[^>]*>/gi)].map((td) =>
          outer(r[1]!, td.index),
        );
        return {
          header: th[2]!,
          cells: tds,
          labels: tds.map((td) => attr(tagOf(td), 'data-label')),
        };
      },
    );
    const footAt = table.search(/<tfoot\b/i);
    return {
      table,
      caption: textOf(caption[1]!),
      heads,
      rows,
      foot: footAt < 0 ? '' : outer(table, footAt),
    };
  });
}

test('AC13/AC17: every table keeps its wrapper, classes, visually-hidden caption, th scope=col, column order, row headers and a data-label equal to its column on every cell', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const number = new Intl.NumberFormat(tagOfLocale(locale));
    const a = t.activation;
    const r = t.retention;
    const s = t.stages;
    const html = await pageOf(locale, stateNamed('ok default weeks'));
    const list = tablesOf(html);
    assert.equal(list.length, 3, `${locale}: three tables`);
    const [activation, retention, stages] = list as [Table, Table, Table];
    const check = (table: Table, caption: string, heads: string[]) => {
      assert.equal(table.caption, caption, `${locale}: caption ${caption}`);
      assert.deepEqual(table.heads, heads, `${locale}: ${caption} columns`);
      for (const row of table.rows)
        assert.deepEqual(
          row.labels,
          heads.slice(1),
          `${locale}: ${caption} labels`,
        );
    };
    check(activation, a.caption!, [
      a.week!,
      a.signedUp!,
      a.anyAction!,
      a.activated!,
      a.rate!,
      a.onboarding!,
    ]);
    const offsets = analyticsConfig.retentionOffsets.map((o) =>
      fill(r.offset!, { n: number.format(o) }),
    );
    check(retention, r.caption!, [r.week!, r.size!, ...offsets]);
    const dropped = fill(s.dropped!, { days: number.format(14) });
    check(stages, s.caption!, [
      s.stage!,
      s.reached!,
      s.finished!,
      s.inProgress!,
      dropped,
      s.rate!,
    ]);
    assert.equal(activation.rows.length, 3);
    assert.equal(retention.rows.length, 2);
    assert.equal(stages.rows.length, 3);
    const [before, after] = t.weekOf.split('{date}');
    for (const [table, starts] of [
      [activation, ['2026-11-16', '2026-11-23', '2026-12-07']],
      [retention, ['2026-11-16', '2026-12-07']],
    ] as const)
      table.rows.forEach((row, i) => {
        assert.match(
          row.header,
          new RegExp(
            `^${escapeRe(before!)}<time dateTime="${starts[i]}"><bdi>[^<]+</bdi></time>${escapeRe(after!)}$`,
            'i',
          ),
          `${locale}: week row header ${starts[i]}`,
        );
      });
    assert.deepEqual(
      stages.rows.map((row) => row.header),
      [
        `<bdi dir="auto">${locale === 'ar' ? titleAr : longTitle}</bdi>`,
        `<bdi dir="auto">${titleBetaAr}</bdi>`,
        '<bdi dir="ltr" class="mono">stage-gamma</bdi>',
      ],
      `${locale}: stage row headers`,
    );
    assert.equal(
      attr(tagOf(activation.table), 'aria-describedby'),
      'analytics-total-note',
    );
    assert.equal(attr(tagOf(retention.table), 'aria-describedby'), undefined);
    assert.equal(retention.foot, '', 'no retention footer');
    assert.equal(stages.foot, '', 'no stages footer');
  }
});

test('AC13/AC15: the activation Total row keeps "Total of shown weeks" and the response total, each value labelled, never summed', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const a = t.activation;
    const tag = tagOfLocale(locale);
    const number = new Intl.NumberFormat(tag);
    const percent = new Intl.NumberFormat(tag, {
      style: 'percent',
      maximumFractionDigits: 1,
    });
    const html = await pageOf(locale, stateNamed('ok default weeks'));
    const foot = tablesOf(html)[0]!.foot;
    const m =
      /^<tfoot><tr><th scope="row">([^<]+)<\/th>((?:<td\b[^>]*>[^<]*<\/td>){5})<\/tr><\/tfoot>$/.exec(
        foot,
      );
    assert.ok(m, `${locale}: the Total row shape: ${foot}`);
    assert.equal(m[1], a.total, `${locale}: Total of shown weeks`);
    const cells = [...m[2]!.matchAll(/<td\b([^>]*)>([^<]*)<\/td>/g)];
    assert.deepEqual(
      cells.map((c) => attr(c[1]!, 'data-label')),
      [a.signedUp, a.anyAction, a.activated, a.rate, a.onboarding],
      `${locale}: total labels`,
    );
    assert.deepEqual(
      cells.map((c) => c[2]),
      [
        number.format(57),
        number.format(16),
        number.format(8),
        percent.format(0.4),
        t.cells.hidden,
      ],
      `${locale}: the response total`,
    );
  }
});

test('AC16: in every rendered state every td[data-label] holds exactly one in-flow child (one text run or one span.analytics-pair)', async () => {
  let cells = 0;
  for (const { name, locale, html } of await everyState())
    for (const m of html.matchAll(/<td\b[^>]*\sdata-label="[^"]*"[^>]*>/gi)) {
      const td = outer(html, m.index);
      const inner = innerOf(td);
      const inFlow = nodes(inner);
      assert.equal(
        inFlow.length,
        1,
        `${locale} ${name}: one in-flow child in ${td.slice(0, 160)}`,
      );
      assert.equal(inner, inner.trim(), `${locale} ${name}: no extra space`);
      if (inFlow[0]!.kind === 'element') {
        assert.deepEqual(
          classesOf(tagOf(inFlow[0]!.html)),
          ['analytics-pair'],
          `${locale} ${name}: span.analytics-pair`,
        );
        assert.match(
          inFlow[0]!.html,
          /^<span class="analytics-pair"><span>[^<]+<\/span><span>[^<]+<\/span><\/span>$/,
          `${locale} ${name}: the count, then the rate`,
        );
      }
      cells += 1;
    }
  assert.ok(cells > 100, `cells checked: ${cells}`);
});

// --- AC 20, 21: dates and numbers ---------------------------------------------

test('AC20/AC21: the view formats dates with ar-EG or en, a long UTC date (generatedAt with a short time); no medium date, no signDisplay; numbers and percent unchanged', () => {
  const src = read(viewSrc);
  assert.equal(src.match(/dateStyle: 'long'/g)?.length, 2, 'two long dates');
  assert.doesNotMatch(src, /dateStyle: 'medium'/, 'no medium date');
  assert.equal(src.match(/timeStyle: 'short'/g)?.length, 1, 'one time');
  assert.equal(src.match(/timeZone: 'UTC'/g)?.length, 2, 'UTC');
  assert.match(src, /const tag = locale === 'ar' \? 'ar-EG' : 'en';/);
  assert.match(src, /const number = new Intl\.NumberFormat\(tag\);/);
  assert.match(
    src,
    /new Intl\.NumberFormat\(tag, \{\s*style: 'percent',\s*maximumFractionDigits: 1,?\s*\}\)/,
  );
  for (const path of [pageSrc, viewSrc, loadingSrc])
    assert.doesNotMatch(read(path), /signDisplay/, path);
  for (const path of [pageSrc, loadingSrc])
    assert.doesNotMatch(read(path), /dateStyle|timeStyle/, path);
});

test('AC20: every rendered week start is the long UTC date and generatedAt the long date with a short time and UTC (Arabic-Indic digits, no U+200F)', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const tag = tagOfLocale(locale);
    const date = new Intl.DateTimeFormat(tag, {
      dateStyle: 'long',
      timeZone: 'UTC',
    });
    const time = new Intl.DateTimeFormat(tag, {
      dateStyle: 'long',
      timeStyle: 'short',
      timeZone: 'UTC',
    });
    let count = 0;
    for (const s of pageStates.filter((x) => x.kind === 'ok')) {
      const html = await pageOf(locale, s);
      for (const m of html.matchAll(/<time\b([^>]*)>([\s\S]*?)<\/time>/gi)) {
        const value = attr(m[1]!, 'datetime');
        assert.ok(value, 'dateTime');
        const inner = m[2]!;
        if (value === generatedAt)
          assert.equal(
            inner,
            `<bdi>${time.format(new Date(value))} ${t.utc}</bdi>`,
            `${locale} ${s.name}: generatedAt`,
          );
        else {
          assert.match(value, /^\d{4}-\d{2}-\d{2}$/, 'a week start');
          assert.equal(
            inner,
            `<bdi>${date.format(new Date(`${value}T00:00:00Z`))}</bdi>`,
            `${locale} ${s.name}: ${value}`,
          );
        }
        const shown = textOf(inner);
        if (locale === 'ar') {
          assert.match(shown, /[٠-٩]/, 'Arabic-Indic digits');
          assert.doesNotMatch(shown, /[0-9]/, 'no Western digits');
        }
        assert.doesNotMatch(shown, /\u200F/, 'no U+200F');
        count += 1;
      }
    }
    assert.ok(count >= 20, `${locale}: dates rendered (${count})`);
    const html = await pageOf(locale, stateNamed('ok default weeks'));
    const text = textOf(html);
    if (locale === 'ar') {
      assert.ok(text.includes('١٦ نوفمبر ٢٠٢٦'), 'the measured week start');
      assert.ok(
        text.includes('١٣ ديسمبر ٢٠٢٦ في ٨:٣٠ ص'),
        'the measured generatedAt',
      );
    } else {
      assert.ok(text.includes('November 16, 2026'));
      assert.ok(text.includes('December 13, 2026 at 8:30 AM UTC'));
    }
    for (const caption of tablesOf(html)
      .slice(0, 2)
      .map((x) => x.caption))
      assert.match(caption, /UTC/, `${locale}: the (UTC) caption stays`);
  }
});

test('AC21: one <bdi> per week row header, generatedAt, version label and stage title or key; no other; counts and rates are single ar-EG / en runs', async () => {
  for (const locale of locales) {
    const tag = tagOfLocale(locale);
    const percent = new Intl.NumberFormat(tag, {
      style: 'percent',
      maximumFractionDigits: 1,
    });
    for (const s of pageStates.filter((x) => x.kind === 'ok')) {
      const html = await pageOf(locale, s);
      const body = s.body!;
      const expected =
        body.activation.cohorts.length +
        body.retention.cohorts.length +
        1 +
        (body.version ? 1 : 0) +
        body.stages.length;
      assert.equal(
        tags(html, 'bdi').length,
        expected,
        `${locale} ${s.name}: <bdi> count`,
      );
    }
    const html = await pageOf(locale, stateNamed('ok default weeks'));
    const kinds = tags(html, 'bdi').map((b) => b.replace(/\s+/g, ' '));
    assert.equal(kinds.filter((k) => k === '<bdi>').length, 6, 'plain bdi');
    assert.equal(
      kinds.filter((k) => k === '<bdi dir="auto">').length,
      3,
      'version and two titles',
    );
    assert.equal(
      kinds.filter((k) => k === '<bdi dir="ltr" class="mono">').length,
      1,
      'the key fallback',
    );
    const stages = tablesOf(html)[2]!;
    const gamma = stages.rows[2]!.cells.map((c) => innerOf(c));
    assert.equal(gamma.at(-1), percent.format(0.2667), `${locale}: dropout`);
    if (locale === 'ar') {
      assert.equal(gamma[0], '٣٠', 'ar-EG count');
      assert.doesNotMatch(
        tablesOf(html)
          .map((x) => textOf(x.rows.map((r) => r.cells.join('')).join('')))
          .join(' '),
        /[0-9]/,
        'no Western digits in Arabic cells',
      );
    }
  }
});

// --- AC 3: loading ------------------------------------------------------------

test('AC3: loading renders the admin-content wrapper with one loading card holding the status line, no h2, label, icon or spinner', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const html = await renderLoading(locale);
    const what = `${locale} loading`;
    assert.equal(tagName(html), 'div', what);
    assert.deepEqual(
      classesOf(tagOf(html)).sort(),
      ['admin-content', 'admin-page'],
      `${what}: root`,
    );
    const inner = html.slice(tagOf(html).length, -'</div>'.length);
    assert.match(inner, /^<section\b/i, `${what}: one card inside the root`);
    const card = outer(inner, 0);
    assert.equal(card, inner, `${what}: only the card`);
    for (const cls of ['ui-card', 'admin-card', 'admin-loading'])
      assert.ok(classesOf(tagOf(card)).includes(cls), `${what}: .${cls}`);
    assert.equal(attr(tagOf(card), 'aria-labelledby'), undefined, what);
    assert.equal(attr(tagOf(card), 'aria-label'), undefined, what);
    const body = card.slice(tagOf(card).length, -'</section>'.length);
    const p = /^<p\b([^>]*)>([^<]*)<\/p>$/i.exec(body);
    assert.ok(p, `${what}: one status paragraph`);
    assert.equal(attr(p[1]!, 'role'), 'status', `${what}: role=status`);
    assert.equal(p[2], t.loading, `${what}: loading text`);
    assert.equal(html.match(/role="status"/g)?.length, 1, `${what}: one`);
    assert.doesNotMatch(html, /<h\d\b|<svg\b|<label\b/i, `${what}: no heading`);
  }
  const src = read(loadingSrc);
  assert.match(src, /await getPreferences\(\)/);
  assert.match(src, /adminAnalyticsCopy\[locale\]\.loading/);
  assert.doesNotMatch(src, /animation|spinner|skeleton/i);
});

// --- AC 32, 34, 35: every state ------------------------------------------------

const hidden = /[\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/u;

test('AC32: no bidi or invisible character in the rendered pages, in any state, except the U+061C right after the percent sign at the end of an Arabic rate value in a cell', async () => {
  let allowed = 0;
  for (const { name, locale, html } of await everyState()) {
    const cleaned = html.replace(
      /(<td\b[^>]*>(?:<span class="analytics-pair"><span>[^<]+<\/span><span>)?[٠-٩٫]+٪)\u061C(?=(?:<\/span><\/span>)?<\/td>)/g,
      (_, value: string) => {
        allowed += 1;
        return value;
      },
    );
    const at = [...cleaned].findIndex((ch) => hidden.test(ch));
    assert.equal(at, -1, `${locale} ${name}: hidden character at ${at}`);
  }
  assert.ok(allowed > 0, 'the Arabic rate values were seen');
});

test('AC34: one h1 on a page, one h2 per figure card and none elsewhere, the legend h3 in the overview, no skipped level, every icon hidden, no tabindex', async () => {
  for (const { name, locale, html, kind } of await everyState()) {
    const what = `${locale} ${name}`;
    const levels = headings(html);
    if (kind === 'page')
      assert.equal(levels.filter((l) => l === 1).length, 1, `${what}: one h1`);
    levels.forEach((level, i) => {
      const previous = i === 0 ? (kind === 'page' ? 0 : 1) : levels[i - 1]!;
      assert.ok(level <= previous + 1, `${what}: h${level} after h${previous}`);
    });
    const cards = allByClass(html, 'admin-card');
    for (const card of cards) {
      const heads =
        hasClass(tagOf(card), 'admin-loading') ||
        hasClass(tagOf(card), 'admin-weeks-card')
          ? 0
          : 1;
      assert.equal(
        (card.match(/<h2\b/gi) ?? []).length,
        heads,
        `${what}: h2 per card`,
      );
    }
    assert.equal(
      levels.filter((l) => l === 2).length,
      cards.filter(
        (c) =>
          !hasClass(tagOf(c), 'admin-loading') &&
          !hasClass(tagOf(c), 'admin-weeks-card'),
      ).length,
      `${what}: no h2 outside a figure card`,
    );
    const h3s = [...html.matchAll(/<h3\b/gi)].map((m) => m.index);
    if (h3s.length) {
      const overview = byClass(html, 'admin-overview-card');
      const start = html.indexOf(overview);
      assert.equal(h3s.length, 1, `${what}: one h3`);
      assert.ok(
        h3s[0]! > start && h3s[0]! < start + overview.length,
        `${what}: the h3 is in the overview`,
      );
    }
    assert.ok(allIconsHidden(html), `${what}: icons hidden`);
    assert.doesNotMatch(html, /\stabindex=/i, `${what}: no tabindex`);
  }
});

test('AC34: focus order is the sub-nav, the select, Show; nothing in the figures is focusable; inside tables no title, aria-hidden, tabindex or empty cell', async () => {
  for (const locale of locales)
    for (const s of pageStates.filter((x) => x.kind === 'ok')) {
      const html = await pageOf(locale, s);
      const what = `${locale} ${s.name}`;
      const focusable = [
        ...html.matchAll(/<(a|button|select|input|textarea|summary)\b/gi),
      ].map((m) => ({ tag: m[1]!.toLowerCase(), at: m.index }));
      const nav = byClass(html, 'admin-subnav');
      const navEnd = html.indexOf(nav) + nav.length;
      const after = focusable.filter((f) => f.at >= navEnd);
      assert.deepEqual(
        after.map((f) => f.tag),
        ['select', 'button'],
        `${what}: the select, then Show, then nothing`,
      );
      for (const table of tablesOf(html)) {
        assert.doesNotMatch(
          table.table,
          /\stitle="|aria-hidden|tabindex/i,
          what,
        );
        assert.doesNotMatch(
          table.table,
          /<td\b[^>]*><\/td>/i,
          `${what}: empty`,
        );
      }
    }
});

const banned = [
  'PRD',
  '§',
  'Role-Gated',
  'Privileged',
  'Role: Publisher & Reviewer',
  'editor_01',
  'SUB-',
  'XP-901',
  'SLA',
  'Auto Check',
  '✓',
  '↺',
  '9 Days',
  '1,240',
  'r-39b',
  'requestId',
  'eventSchemaVersion',
];
const uuidShape =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

test('AC35: no state renders the Figma prototype text, a UUID, a request id or a stage key other than the one key fallback; no chart or export', async () => {
  for (const { name, locale, html } of await everyState()) {
    const what = `${locale} ${name}`;
    const text = textOf(html);
    for (const word of banned)
      assert.equal(text.includes(word), false, `${what}: "${word}"`);
    assert.doesNotMatch(html, uuidShape, `${what}: a UUID`);
    assert.doesNotMatch(html, /stage-alpha|stage-beta/, `${what}: a key`);
    assert.ok(
      (html.match(/stage-gamma/g) ?? []).length <= 1,
      `${what}: the key fallback once`,
    );
    assert.doesNotMatch(html, /<canvas\b|<img\b|download=/i, `${what}: chart`);
    assert.equal(
      svgs(html).length,
      allByClass(html, 'admin-card-head').length,
      `${what}: only head icons`,
    );
  }
});

// --- AC 4, 31, 36, 37: boundaries and server-side gating -----------------------

const thisTest = './admin-analytics-restyle.test.ts';
const changedSources = [pageSrc, viewSrc, loadingSrc, thisTest];

test('AC32: no bidi or invisible character in the three changed sources, this test or the 86e CSS section', () => {
  for (const path of changedSources) {
    const at = [...read(path)].findIndex((ch) => hidden.test(ch));
    assert.equal(at, -1, `${path}: hidden character at code point ${at}`);
  }
  const at = [...section86e().text].findIndex((ch) => hidden.test(ch));
  assert.equal(at, -1, `86e section: hidden character at code point ${at}`);
});

// sha256 on abdy/86d (07647d5) of the files 86e keeps unedited.
const unchanged: Record<string, string> = {
  './admin/analytics-copy.ts': fileText['./admin/analytics-copy.ts'],
  './admin/actions-copy.ts': fileText['./admin/actions-copy.ts'],
  './admin/actions-refusal.tsx': fileText['./admin/actions-refusal.tsx'],
  // re-taken for #124
  './admin/admin-nav.tsx': fileText['./admin/admin-nav.tsx'],
  // re-taken for admin-unpublish
  './admin/copy.ts': fileText['./admin/copy.ts'],
  // re-taken for admin-unpublish and #123 web, then for #84c (planner web) and #124
  './api-client.ts': fileText['./api-client.ts'],
  './supabase-server.ts': fileText['./supabase-server.ts'],
  './server-preferences.ts': fileText['./server-preferences.ts'],
  './shell.tsx': fileText['./shell.tsx'],
};
// The server side that decides every permission and every suppression.
const server: Record<string, string> = {
  '../middleware.ts': fileText['../middleware.ts'],
  '../../api/src/analytics.ts': fileText['../../api/src/analytics.ts'],
  '../../../packages/database/src/analytics.ts':
    fileText['../../../packages/database/src/analytics.ts'],
  '../../../packages/shared/src/analytics.ts':
    fileText['../../../packages/shared/src/analytics.ts'],
};

test('AC4/AC31: the analytics, actions and admin copy, the refusal, the sub-navigation, the API client, the Supabase and preferences helpers and the shell are unchanged', () => {
  for (const [path, digest] of Object.entries(unchanged))
    assert.equal(sha(read(path)), digest, path);
});

test('AC4/AC35: server-side gating and suppression are unchanged: middleware, the analytics API route, the database functions and the shared schema', () => {
  for (const [path, digest] of Object.entries(server))
    assert.equal(sha(read(path)), digest, path);
});

test('AC36: admin-restyle.test.ts no longer pins the three analytics route files and still pins the analytics and actions copy', () => {
  const src = read('./admin-restyle.test.ts');
  const start = src.indexOf('const otherAdmin: Record<string, string> = {');
  assert.ok(start >= 0, 'the otherAdmin map');
  const block = src.slice(start, src.indexOf('\n};', start));
  for (const path of [
    './admin/analytics/analytics-view.tsx',
    './admin/analytics/loading.tsx',
    './admin/analytics/page.tsx',
  ])
    assert.equal(block.includes(`'${path}'`), false, `${path} unpinned`);
  for (const path of ['./admin/analytics-copy.ts', './admin/actions-copy.ts']) {
    // The pin lives in test-pins.ts: admin-restyle maps the path to the
    // shared fileText entry, which is the digest this test pins too.
    assert.match(
      block,
      new RegExp(`'${escapeRe(path)}':\\s*fileText\\['${escapeRe(path)}'\\]`),
      `${path} still pinned`,
    );
    assert.equal(
      fileText[path as keyof typeof fileText],
      unchanged[path],
      `${path} pinned at this test's digest`,
    );
  }
});

test('AC36: section85b(), section85c(), section86() and section86b() stop at the 86e header; section86c() and section86d() are left as they were', () => {
  const bound =
    '  const end = all.indexOf(header86e, start);\n  const text = end < 0 ? all.slice(start) : all.slice(start, end);\n';
  for (const [path, fn] of [
    ['./certificate-restyle.test.ts', 'section85b'],
    ['./community-restyle.test.ts', 'section85c'],
    ['./admin-restyle.test.ts', 'section86'],
    ['./admin-reviews-restyle.test.ts', 'section86b'],
  ] as const) {
    const src = read(path);
    assert.equal(
      src.match(
        /const header86e = '\/\* Analytics restyle \(86e of #86\),';\n/g,
      )?.length,
      1,
      `${path}: the 86e header constant`,
    );
    const at = src.indexOf(`function ${fn}() {`);
    assert.ok(at >= 0, `${path}: ${fn}()`);
    const body = src.slice(at, src.indexOf('\n}\n', at));
    assert.ok(body.includes(bound), `${path}: ${fn}() stops at the 86e header`);
    assert.equal(
      src.split('  const text = all.slice(start);\n').length,
      1,
      `${path}: no unbounded section`,
    );
    assert.ok(
      header86e.startsWith(src.match(/const header86e = '([^']*)'/)![1]!),
      `${path}: the constant is the start of the 86e header`,
    );
  }
  const roles = read('./admin-roles-restyle.test.ts');
  assert.doesNotMatch(roles, /header86e|86e of #86/, '86c test unedited');
  assert.match(
    roles,
    /const end = all\.indexOf\(header86d, start\);/,
    'section86c() still stops at the 86d header',
  );
  const rewards = read('./admin-rewards-restyle.test.ts');
  assert.ok(
    rewards.includes(
      'const later = /\\n\\/\\*[^\\n]*\\(86e of #86\\)/.exec(all.slice(start));',
    ),
    'section86d() still stops at a (86e of #86) header',
  );
});

test('AC37: the changed sources log nothing, fetch nothing, use no storage, inline style, raw HTML, client code, hex colour or physical side, and import only the allowed modules; no dependency is added', () => {
  const allowed: Record<string, string[]> = {
    [pageSrc]: [
      '../../api-client',
      '../../server-preferences',
      '../actions-refusal',
      // 183d: the waking panel on a cold start.
      '../admin-waking',
      '../admin-nav',
      '../analytics-copy',
      '../copy',
      './analytics-view',
    ],
    [viewSrc]: [
      '../../api-client',
      '../../preferences',
      '../actions-copy',
      '../analytics-copy',
    ],
    [loadingSrc]: ['../../server-preferences', '../analytics-copy'],
  };
  const packages = ['@elzero/ui', '@elzero/shared', 'react'];
  for (const [path, relative] of Object.entries(allowed)) {
    const src = read(path);
    assert.doesNotMatch(
      src,
      /console\.|localStorage|sessionStorage|\bfetch\(|style=\{|dangerouslySetInnerHTML|'use client'/,
      path,
    );
    assert.doesNotMatch(src, /#[0-9a-f]{3,8}\b/i, `${path}: no hex colour`);
    assert.doesNotMatch(
      src,
      /(?<![\w-])(left|right|marginLeft|marginRight)\s*:/,
      `${path}: no physical side`,
    );
    for (const m of src.matchAll(/from '([^']+)'/g))
      assert.ok([...packages, ...relative].includes(m[1]!), `${path}: ${m[1]}`);
  }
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
    'sucrase',
  ]);
  assert.deepEqual(Object.keys(pkg.devDependencies).sort(), [
    '@types/react',
    '@types/react-dom',
    'react-router',
    'tsx',
  ]);
});

// --- AC 7, 11-19, 22-30: styles.css ---------------------------------------------

const header86e =
  '/* Analytics restyle (86e of #86), from the 86a, 86b, 86c and 86d admin card and table language.';
const header86d =
  '/* Rewards, certificates and rubrics restyle (86d of #86), from the 86a, 86b and 86c admin card and table language.';
const header86c =
  '/* Roles and audit restyle (86c of #86), from the 86a and 86b admin card and table language.';
const header86b =
  '/* Grading queue restyle (86b of #86), from the Figma Admin review queue table.';
const header86a =
  '/* Admin workspace restyle (86a of #86), from the Figma Admin frames.';
const header85c =
  '/* Community restyle (85c of #85), from the Figma Community frames.';
const header85b = '/* Certificate and verification restyle (#85b)';
const css = () => read('./styles.css');
const withoutComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '');
/** From the 86e header to the end of the file. */
function section86e() {
  const all = css();
  const start = all.indexOf(header86e);
  assert.ok(start >= 0, `styles.css has a section "${header86e}"`);
  assert.equal(all.indexOf(header86e, start + 1), -1, 'only one 86e section');
  // The 86e section stops at the certificate share link (#128) header.
  const end = all.indexOf('\n/* Certificate share link (#128, 36c)', start);
  const text = end < 0 ? all.slice(start) : all.slice(start, end + 1);
  return { all, start, text, rules: withoutComments(text) };
}
type Rule = { selectors: string[]; body: string; at: string };
function parse(text: string, at = ''): Rule[] {
  const out: Rule[] = [];
  let i = 0;
  while (i < text.length) {
    const open = text.indexOf('{', i);
    if (open < 0) break;
    const ruleHead = text.slice(i, open).trim();
    let depth = 0;
    let j = open;
    for (; j < text.length; j += 1) {
      if (text[j] === '{') depth += 1;
      else if (text[j] === '}' && (depth -= 1) === 0) break;
    }
    const inner = text.slice(open + 1, j);
    if (ruleHead.startsWith('@')) out.push(...parse(inner, ruleHead));
    else
      out.push({
        // Quotes are read as single quotes, spaces collapsed.
        selectors: ruleHead
          .split(',')
          .map((s) => s.trim().replace(/\s+/g, ' ').replace(/"/g, "'")),
        body: inner,
        at,
      });
    i = j + 1;
  }
  return out;
}
type Decl = { at: string; selectors: string[]; prop: string; value: string };
const normValue = (value: string) =>
  value
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/"/g, "'")
    .replace(/\s*,\s*/g, ', ');
const declsOf = (rules: Rule[]): Decl[] =>
  rules.flatMap((r) =>
    [...r.body.matchAll(/([a-z-]+)\s*:\s*([^;]+)/g)].map((m) => ({
      at: r.at,
      selectors: r.selectors,
      prop: m[1]!,
      value: normValue(m[2]!),
    })),
  );
const selMatch = (selectors: string[], sel: RegExp) =>
  selectors.some((s) => sel.test(s));
const base = (at: string) => at === '';
/** The last value of `prop` for a selector matching `sel` (file order). */
const last = (
  decls: Decl[],
  sel: RegExp,
  prop: string,
  when: (at: string) => boolean = base,
) =>
  decls
    .filter((d) => when(d.at) && selMatch(d.selectors, sel) && d.prop === prop)
    .at(-1)?.value;
const fileRules = () => parse(withoutComments(css()));
const fileDecls = () => declsOf(fileRules());
const newClasses86e = [
  'admin-weeks-card',
  'admin-overview-card',
  'admin-activation-card',
  'admin-retention-card',
  'admin-stages-card',
];

test('AC22: one 86e section, after the 85b, 85c, 86a, 86b, 86c and 86d sections and last, with the exact header line and no "(#" + digit', () => {
  const { all, start, text } = section86e();
  for (const earlier of [
    header85b,
    header85c,
    header86a,
    header86b,
    header86c,
    header86d,
  ])
    assert.ok(
      all.indexOf(earlier) >= 0 && all.indexOf(earlier) < start,
      `${earlier} comes first`,
    );
  assert.equal(
    all.slice(start, all.indexOf('\n', start)),
    header86e,
    'the header line is exactly the 86e header',
  );
  assert.equal(all[start - 1], '\n', 'the header starts a line');
  assert.doesNotMatch(text, /\(#\d/, 'no "(#" and a digit in the section');
  // section86d() of admin-rewards-restyle.test.ts stops right here.
  const from86d = all.slice(all.indexOf(header86d));
  const later = /\n\/\*[^\n]*\(86e of #86\)/.exec(from86d);
  assert.ok(later, 'section86d() finds a (86e of #86) header line');
  assert.equal(
    all.indexOf(header86d) + later.index + 1,
    start,
    'and that line is the 86e header',
  );
  // The 85b, 85c, 86a, 86b, 86c and 86d "last section" checks still hold.
  const after85b = all.slice(all.indexOf(header85b) + header85b.length);
  assert.equal(
    /\n\/\* [^\n]*\(#(?!85b\b|128\b|83c\b|179\b)\d+/.exec(after85b),
    null,
  );
  for (const earlier of [header85c, header86a, header86b, header86c, header86d])
    assert.equal(
      /\n\/\* [^\n]*\(#(?!128\b|83c\b|179\b)\d+/.exec(
        all.slice(all.indexOf(earlier)),
      ),
      null,
    );
});

test('AC22: styles.css before the 86e section is byte for byte the abdy/86d file (append only)', () => {
  const { all, start } = section86e();
  // sha256 of styles.css on abdy/86d (07647d5), trailing whitespace trimmed.
  assert.equal(
    sha(all.slice(0, start).trimEnd()),
    adminAnalyticsRestyle.stylesBefore86e,
  );
});

test('AC11/AC22: the 86e section styles every new card class, and only it does', () => {
  const { all, start, rules } = section86e();
  const before = withoutComments(all.slice(0, start));
  for (const name of newClasses86e) {
    assert.match(rules, new RegExp(`\\.${escapeRe(name)}(?![\\w-])`), name);
    assert.doesNotMatch(
      before,
      new RegExp(`\\.${escapeRe(name)}(?![\\w-])`),
      `${name} is styled only in the 86e section`,
    );
  }
});

test('AC23-AC25: the 86e section uses logical properties, :root tokens, scale radii and no order, motion, opacity, outline, custom property, white-space, print rule or other query', () => {
  const { all, text: raw, rules: text } = section86e();
  const physical =
    /(?:^|[;{\s])(margin-(?:left|right|top|bottom)|padding-(?:left|right|top|bottom)|border-(?:left|right|top|bottom)(?:-[a-z]+)?|left|right|top|bottom|(?:min-|max-)?(?:width|height))\s*:/;
  for (const rule of parse(text))
    for (const line of rule.body.split('\n'))
      assert.doesNotMatch(line, physical, line.trim());
  assert.doesNotMatch(text, /float:\s*(left|right)|text-align:\s*(left|right)/);
  assert.doesNotMatch(text, /#[0-9a-f]{3,8}\b/i, 'no hex colour');
  assert.doesNotMatch(
    text,
    /\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix)\(/i,
  );
  const named =
    /\b(white|black|red|green|blue|yellow|orange|purple|pink|gray|grey|silver|navy|teal|maroon|olive|lime|aqua|fuchsia|brown|gold|beige|ivory|azure|coral|crimson|indigo|khaki|lavender|magenta|cyan|tan|violet|transparent|currentcolor)\b/i;
  for (const rule of parse(text))
    for (const m of rule.body.matchAll(/([a-z-]+)\s*:\s*([^;]+)/g)) {
      if (/color|background|border|fill|stroke|shadow/.test(m[1]!))
        assert.doesNotMatch(
          m[2]!.replace(/var\(--[\w-]+\)/g, ''),
          named,
          `${m[1]}: ${m[2]}`,
        );
      if (/^border(-[a-z]+)*-radius$/.test(m[1]!))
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
            `radius ${part} in ${rule.selectors}`,
          );
    }
  assert.doesNotMatch(text, /(^|[;{\s])order\s*:/, 'no order');
  assert.doesNotMatch(
    raw,
    /transition|animation|@keyframes|white-space/,
    'no motion or white-space, even in a comment',
  );
  assert.doesNotMatch(text, /(^|[;{\s])opacity\s*:/, 'no opacity');
  assert.doesNotMatch(text, /(^|[;{\s])outline(-[a-z]+)?\s*:/, 'no outline');
  assert.doesNotMatch(text, /(^|[;{\s])--[\w-]+\s*:/, 'no custom property');
  assert.doesNotMatch(text, /@media print|@page|@supports|@container/);
  const queries = [...text.matchAll(/@media[^{]*/g)].map((m) => m[0].trim());
  assert.deepEqual(queries, ['@media (max-width: 44.9375rem)'], 'one query');
  assert.doesNotMatch(raw, /719px/);
  const root = /(?:^|\n):root\s*\{([^}]*)\}/.exec(all)?.[1] ?? '';
  const used = new Set(
    [...text.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1]!),
  );
  assert.ok(used.size > 0, 'uses theme variables');
  for (const name of used)
    assert.match(root, new RegExp(`${name}\\s*:`), `${name} is in :root`);
});

// The compounds of a selector, combinators dropped.
const compounds = (selector: string) =>
  selector
    .replace(/\s*[>+~]\s*/g, ' ')
    .trim()
    .split(' ');
test('AC7/AC13/AC18/AC19/AC26: every 86e selector is under .admin-content and names neither the header, the tables, the notes, the alerts, the buttons, the analytics rules nor another page', () => {
  const anywhere =
    /analytics|achievements-|habits-|friend|certificate-|community-|dialog|ui-modal|admin-modal|admin-dialog|admin-facts|admin-note|admin-field-error|\.admin-table(?![\w-])|admin-table-wrap|\.admin-audit|eyebrow|admin-header|admin-subnav|admin-badge|admin-card-head|admin-back|admin-result|alert|ui-button|admin-link-button|:focus-visible|\[aria-invalid/;
  const lastExact = (part: string) =>
    part === '.admin-card' ||
    part === 'h1' ||
    /^input(\[|:|$)/.test(part) ||
    part === 'select' ||
    part === 'textarea' ||
    /^(\.admin-content)?\.admin-page(\.admin-content)?$/.test(part) ||
    part === '.admin-header' ||
    part === '.admin-header-roles' ||
    part === '.admin-back';
  for (const rule of parse(section86e().rules))
    for (const selector of rule.selectors) {
      assert.match(selector, /(^|\s)\.admin-content\b/, `${selector} scoped`);
      assert.doesNotMatch(selector, anywhere, selector);
      const parts = compounds(selector);
      assert.equal(lastExact(parts.at(-1)!), false, `${selector}: last part`);
      assert.equal(
        parts.at(-2) === '.admin-card' && /^(p|h2|h3)$/.test(parts.at(-1)!),
        false,
        `${selector}: a card paragraph or heading`,
      );
    }
});

// The rules of AC 30, in order: [media, selectors, declarations].
type Expected = [string, string[], Record<string, string>];
const narrow = '@media (max-width: 44.9375rem)';
const tableCards = [
  'admin-activation-card',
  'admin-retention-card',
  'admin-stages-card',
];
const expectedRules: Expected[] = [
  [
    '',
    newClasses86e.map((c) => `.admin-content .${c}`),
    { 'min-inline-size': '0' },
  ],
  [
    '',
    ['.admin-content .admin-weeks-card .admin-form button'],
    { 'min-block-size': '2.75rem' },
  ],
  [
    '',
    tableCards.map((c) => `.admin-content .${c} tbody th`),
    {
      background: 'var(--surface)',
      color: 'var(--text)',
      'font-size': '0.875rem',
      'font-weight': '600',
    },
  ],
  [
    '',
    tableCards.map((c) => `.admin-content .${c} tbody tr:last-child th`),
    { 'border-block-end': '0' },
  ],
  [
    '',
    ['.admin-content .admin-activation-card tfoot tr'],
    {
      'border-block-start': '1px solid var(--border)',
      'border-block-end': '0',
      background: 'var(--surface-container-low)',
    },
  ],
  [
    '',
    [
      '.admin-content .admin-activation-card tfoot th',
      '.admin-content .admin-activation-card tfoot td',
    ],
    {
      'border-block-end': '0',
      background: 'var(--surface-container-low)',
      color: 'var(--text)',
      'font-size': '0.875rem',
      'font-weight': '700',
    },
  ],
  [
    narrow,
    ['.admin-content .admin-activation-card tfoot th'],
    { 'padding-inline': '0' },
  ],
];
// `0` and `none` are the same border.
const sameBorder = (prop: string, value: string) =>
  /^border/.test(prop) && value === 'none' ? '0' : value;

test('AC12/AC14/AC15/AC30: the 86e section holds exactly rules A-G: card min-inline-size, a 2.75rem Show, plain row headers, no last row header border, the tonal activation Total row and its narrow padding', () => {
  const actual = parse(section86e().rules).map((rule) => {
    const decls: Record<string, string> = {};
    for (const m of rule.body.matchAll(/([a-z-]+)\s*:\s*([^;]+)/g)) {
      assert.equal(
        decls[m[1]!],
        undefined,
        `${rule.selectors}: ${m[1]} declared once`,
      );
      decls[m[1]!] = sameBorder(m[1]!, normValue(m[2]!));
    }
    return {
      at: rule.at.replace(/\s+/g, ' ').trim(),
      selectors: [...rule.selectors].sort(),
      decls,
    };
  });
  assert.deepEqual(
    actual,
    expectedRules.map(([at, selectors, decls]) => ({
      at,
      selectors: [...selectors].sort(),
      decls,
    })),
  );
});

/** [ids, classes/attributes/pseudo-classes, elements] of one selector. */
function specificity(selector: string): [number, number, number] {
  const s = selector
    .replace(/::[\w-]+/g, ' ')
    .replace(/:not\(([^)]*)\)/g, ' $1');
  const ids = (s.match(/#[\w-]+/g) ?? []).length;
  const classes =
    (s.match(/\.[\w-]+/g) ?? []).length +
    (s.match(/\[[^\]]*\]/g) ?? []).length +
    (s.match(/:[\w-]+/g) ?? []).length;
  const elements = (
    s.replace(/\[[^\]]*\]/g, '').match(/(?:^|[\s>+~])[a-z][\w-]*/gi) ?? []
  ).length;
  return [ids, classes, elements];
}
const atLeast = (a: number[], b: number[]) => {
  for (let i = 0; i < 3; i += 1) if (a[i] !== b[i]) return a[i]! > b[i]!;
  return true;
};
const above = (a: number[], b: number[]) =>
  atLeast(a, b) && a.join() !== b.join();

test('AC14/AC15/AC29: rule B outranks the 86a pill rule; rules C, E-G outrank the 86b th / td rules and tie the 39b row header rule, which they follow; rule D outranks the 86b border', () => {
  const { all, start } = section86e();
  assert.deepEqual(
    specificity('.admin-content .admin-weeks-card .admin-form button'),
    [0, 3, 1],
  );
  assert.ok(
    above(
      specificity('.admin-content .admin-weeks-card .admin-form button'),
      specificity('.admin-content .admin-form .ui-button'),
    ),
    'B > .admin-content .admin-form .ui-button',
  );
  const cells = [
    ...tableCards.map((c) => `.admin-content .${c} tbody th`),
    '.admin-content .admin-activation-card tfoot th',
    '.admin-content .admin-activation-card tfoot td',
  ];
  for (const s of cells) {
    assert.deepEqual(specificity(s), [0, 2, 2], s);
    for (const theirs of [
      '.admin-content .admin-table th',
      '.admin-content .admin-table td',
    ])
      assert.ok(above(specificity(s), specificity(theirs)), `${s} > ${theirs}`);
  }
  assert.deepEqual(
    specificity(".analytics-table tbody th[scope='row']"),
    [0, 2, 2],
  );
  const rowRule = withoutComments(all).indexOf(
    ".analytics-table tbody th[scope='row']",
  );
  assert.ok(
    rowRule >= 0 && rowRule < withoutComments(all.slice(0, start)).length,
  );
  for (const c of tableCards)
    assert.deepEqual(
      specificity(`.admin-content .${c} tbody tr:last-child th`),
      [0, 3, 3],
    );
  // Every earlier table cell rule (outside a 719px query) that sets one of
  // rules C, E or F's properties to another value is outranked or tied.
  const mine = [...expectedRules[2]![1], ...expectedRules[5]![1]];
  const props = { ...expectedRules[2]![2], ...expectedRules[5]![2] };
  const earlier = declsOf(parse(withoutComments(all.slice(0, start)))).filter(
    (d) =>
      d.prop in props &&
      !/719px/.test(d.at) &&
      d.selectors.some((s) =>
        /(admin|analytics)-table\b.*\s(th|td)(\[[^\]]*\])?$/.test(s),
      ),
  );
  assert.ok(earlier.length > 0, 'the 86b th rule sets these properties');
  for (const d of earlier)
    for (const s of d.selectors.filter((x) =>
      /(admin|analytics)-table\b.*\s(th|td)(\[[^\]]*\])?$/.test(x),
    ))
      for (const m of mine.filter(
        (x) =>
          x.endsWith(s.match(/(th|td)/g)!.at(-1)!) &&
          (!/tbody/.test(s) || /tbody/.test(x)) &&
          (!/tfoot/.test(s) || /tfoot/.test(x)),
      ))
        assert.ok(
          atLeast(specificity(m), specificity(s)),
          `${m} wins over ${s} (${d.prop})`,
        );
  // Rule G outranks the 86b narrow padding of every table header cell.
  assert.ok(
    above(
      specificity('.admin-content .admin-activation-card tfoot th'),
      specificity('.admin-content .admin-table th'),
    ),
  );
});

test('AC28: the analytics rules stay: logical and hex-free, none added, 2.75rem controls, a var(--focus) ring, and the first 719px query is the 39b block with the stacked row header', () => {
  const all = css();
  const { start } = section86e();
  const rules = fileRules().filter((r) => selMatch(r.selectors, /analytics/));
  assert.ok(rules.length > 0, 'the 39b analytics rules');
  for (const r of rules) {
    assert.doesNotMatch(
      r.body,
      /(^|[\s;])(left|right|margin-left|margin-right|padding-left|padding-right|border-left|border-right|text-align:\s*(left|right))\b/,
      r.selectors.join(),
    );
    assert.doesNotMatch(r.body, /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
  }
  assert.ok(
    rules.some((r) => /min-block-size:\s*2\.75rem/.test(r.body)),
    'controls at least 2.75rem tall',
  );
  assert.ok(
    rules.some(
      (r) =>
        selMatch(r.selectors, /:focus-visible/) &&
        /var\(--focus\)/.test(r.body),
    ),
    'a var(--focus) ring',
  );
  const first719 = all.indexOf('@media (max-width: 719px)');
  assert.ok(first719 > 0 && first719 < start);
  assert.ok(
    first719 > all.indexOf('/* Product analytics (#39, part 39b)'),
    'the first 719px query follows the 39b rules',
  );
  assert.match(all.slice(first719), /tbody th\[scope=['"]row['"]\]/);
  assert.doesNotMatch(section86e().rules, /analytics/);
});

test('AC7/AC11/AC12/AC13/AC17-AC19: the inherited looks stay: the 86a header, card and head, the field and pill, the focus ring, the 86b table, the note tile, the danger alert and the flex weeks row', () => {
  const d = fileDecls();
  const all = withoutComments(css());
  const has = (selector: string) =>
    fileRules().some((r) => r.selectors.includes(selector));
  for (const selector of [
    '.admin-content .admin-card',
    '.admin-card-head',
    '.admin-card-head > svg',
    '.admin-card-head > h2',
    '.admin-content .admin-form .field select',
    '.admin-content .admin-form .ui-button',
    '.admin-content .admin-table-wrap',
    '.admin-content .admin-table th',
    '.admin-content .admin-table td',
    '.admin-content .admin-note',
    ".admin-content .alert[role='alert']",
    '.admin-loading',
  ])
    assert.ok(has(selector), `the inherited rule ${selector}`);
  assert.equal(
    last(d, /^\.admin-content \.admin-card$/, 'border-radius'),
    '16px',
  );
  assert.equal(
    last(d, /^\.admin-content \.admin-form \.field select$/, 'border-radius'),
    '12px',
  );
  assert.equal(
    last(d, /^\.admin-content \.admin-form \.field select$/, 'border'),
    '1px solid var(--outline)',
  );
  assert.equal(
    last(d, /^\.admin-content \.admin-form \.field select$/, 'min-block-size'),
    '2.75rem',
  );
  assert.equal(
    last(d, /^\.admin-content select:focus-visible$/, 'outline'),
    '3px solid var(--focus)',
  );
  assert.equal(
    last(d, /^\.admin-content button:focus-visible$/, 'outline'),
    '3px solid var(--focus)',
  );
  assert.equal(
    last(d, /^\.admin-content \.admin-table-wrap$/, 'border-radius'),
    '12px',
  );
  assert.equal(
    last(d, /^\.admin-content \.admin-table th$/, 'background'),
    'var(--surface-container)',
  );
  assert.equal(
    last(d, /^\.admin-content \.alert\[role='alert'\]$/, 'background'),
    'var(--danger-soft)',
  );
  // The flex weeks row follows the grid admin form at equal specificity.
  assert.equal(last(d, /^\.analytics-weeks$/, 'display'), 'flex');
  assert.ok(
    all.indexOf('.analytics-weeks {') >
      all.indexOf('.admin-form,\n.admin-form fieldset {'),
    '.analytics-weeks follows .admin-form',
  );
  assert.equal(
    last(d, /^\.analytics-weeks \.field$/, 'max-inline-size'),
    '22rem',
  );
  // The 86e section declares nothing for the header, the eyebrow, the alert
  // or the note (AC 7, 18, 19).
  assert.doesNotMatch(
    section86e().rules,
    /admin-header|eyebrow|alert|admin-note|h1/,
  );
});
