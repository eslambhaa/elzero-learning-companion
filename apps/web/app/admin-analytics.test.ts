import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { analyticsConfig, analyticsResponseSchema } from '@elzero/shared';

// #39 (39b) AC1-AC26: the admin analytics page /admin/analytics, in English
// and Arabic. Owner defaults: Q5 (a count from 1 to 4 reads "fewer than 5"),
// Q7 (plain accessible tables in the admin style, no chart library).
//
// Contract (beyond the spec, which names the files):
// - apps/web/app/admin/analytics-copy.ts exports adminAnalyticsCopy.en / .ar
//   with identical keys. The strings may sit under any key; tests find an
//   English string by value and read the Arabic at the same key path.
// - apps/web/app/admin/analytics/analytics-view.tsx exports AnalyticsView({
//   locale, report, error, weeks }): `report` is the GET /v1/admin/analytics
//   body or null, `error` an AnalyticsError or null, `weeks` the number the
//   selector shows (4, 8, 12 or 26). It renders the weeks form first, then
//   either one alert (error) or the overview and the three sections. The
//   page renders ActionsRefusal itself for a refusal, never the view.
// - apps/web/app/admin/analytics/page.tsx default-exports the async page
//   ({ searchParams }) and exports generateMetadata(). It is rendered here
//   with getPreferences() and the Supabase session stubbed and fetch stubbed,
//   so the weeks forwarding and the refusals are read from the real page.
// - getAdminAnalytics returns { ok: true, data } or { ok: false, error }.
// Modules are loaded lazily, so each test fails on its own while missing.

// --- Harness -------------------------------------------------------------------

// Test harness only, as in admin-actions.test.ts and notifications.test.ts.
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
type Json = Record<string, unknown>;
const state: { locale: Locale; signedIn: boolean } = {
  locale: 'en',
  signedIn: true,
};
// A fixed session and fixed preferences stand in for the cookies.
const sessionValue = 'session-value-39b';
const cache = createRequire(import.meta.url).cache;
const stub = (path: string, exports: Json) => {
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

const load = (path: string) => import(path) as Promise<Record<string, unknown>>;
const router = {
  back: () => undefined,
  forward: () => undefined,
  refresh: () => undefined,
  push: () => undefined,
  replace: () => undefined,
  prefetch: () => undefined,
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
const repo = (path: string) => source(`../../../${path}`);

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
async function copy() {
  const { adminAnalyticsCopy } = await load('./admin/analytics-copy');
  assert.ok(adminAnalyticsCopy, 'adminAnalyticsCopy');
  return adminAnalyticsCopy as Record<Locale, Json>;
}
// The Arabic string at the key path of an English string of the copy.
async function arOf(en: string) {
  const t = await copy();
  const path = keysOf(t.en).find((p) => at(t.en, p) === en);
  assert.ok(path, `no copy key holds "${en}"`);
  const ar = at(t.ar, path);
  assert.equal(typeof ar, 'string', `Arabic for ${en}`);
  return ar as string;
}
async function enStarting(start: string) {
  const found = valuesOf((await copy()).en).find((s) => s.startsWith(start));
  assert.ok(found, `a copy string starting "${start}"`);
  return found;
}
const arabic = /[\u0600-\u06ff]/;
const arabicDigits = /[\u0660-\u0669]/;
const uuidShape =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replaceAll('&#x27;', "'")
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&')
    .replaceAll('&gt;', '>')
    .replaceAll('&lt;', '<')
    .replace(/\s+/g, ' ');
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const links = (html: string) =>
  [...html.matchAll(/<a\s([^>]*)>([\s\S]*?)<\/a>/g)].map((m) => ({
    attrs: m[1],
    text: plain(m[2]).trim(),
  }));
const linkTo = (html: string, href: string) =>
  links(html).filter((a) => a.attrs.includes(`href="${href}"`));
const attrsOf = (html: string, tag: string, inner: string) =>
  [...html.matchAll(new RegExp(`<${tag}(\\s[^>]*)?>([^<]*)</${tag}>`, 'g'))]
    .filter((m) => m[2] === inner)
    .map((m) => m[1] ?? '');
const alerts = (html: string) =>
  [...html.matchAll(/<p([^>]*role="alert"[^>]*)>([\s\S]*?)<\/p>/g)].map(
    (m) => ({ attrs: m[1], html: m[2], text: plain(m[2]).trim() }),
  );
const tables = (html: string) =>
  [...html.matchAll(/<table[\s\S]*?<\/table>/g)].map((m) => m[0]);
type Cell = { tag: string; attrs: string; text: string };
const rows = (html: string): Cell[][] =>
  [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((m) =>
    [...m[1].matchAll(/<(th|td)(\s[^>]*)?>([\s\S]*?)<\/\1>/g)].map((c) => ({
      tag: c[1],
      attrs: c[2] ?? '',
      text: plain(c[3]).trim(),
    })),
  );
const part = (table: string, tag: 'thead' | 'tbody' | 'tfoot') =>
  new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`).exec(table)?.[1] ?? '';
const colHeaders = (table: string) =>
  [...table.matchAll(/<th(\s[^>]*)?>([\s\S]*?)<\/th>/g)]
    .filter((m) => /scope="col"/.test(m[1] ?? ''))
    .map((m) => plain(m[2]).trim());
// The data cells of the body row whose header holds <time dateTime=date>.
const rowAt = (table: string, date: string) => {
  const found = [
    ...part(table, 'tbody').matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g),
  ].find((m) => m[1].includes(`dateTime="${date}"`));
  assert.ok(found, `a row for ${date}`);
  return rows(found[0])[0].filter((c) => c.tag === 'td');
};
// The data cells of the body row whose header text is `name`.
const rowNamed = (table: string, name: string) => {
  const found = rows(part(table, 'tbody')).find(
    (r) => r[0]?.tag === 'th' && r[0].text === name,
  );
  assert.ok(found, `a row named ${name}`);
  return found.filter((c) => c.tag === 'td');
};
const texts = (cells: Cell[]) => cells.map((c) => c.text);
// The inner HTML of the <section aria-labelledby> whose h2 reads `heading`.
const sectionNamed = (html: string, heading: string) => {
  const found = [
    ...html.matchAll(/<section([^>]*)>([\s\S]*?)<\/section>/g),
  ].find((m) => {
    const id = /aria-labelledby="([^"]+)"/.exec(m[1])?.[1];
    if (!id) return false;
    const h2 = new RegExp(
      `<h2[^>]*\\bid="${escape(id)}"[^>]*>([\\s\\S]*?)</h2>`,
    ).exec(m[2]);
    return h2 !== null && plain(h2[1]).trim() === heading;
  });
  assert.ok(found, `a <section aria-labelledby> headed "${heading}"`);
  return found[2];
};
const tableIn = (section: string) => {
  const [table] = tables(section);
  assert.ok(table, 'a table in the section');
  return table;
};

const numberIn = (locale: Locale) =>
  new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en');
const n = (value: number, locale: Locale = 'en') =>
  numberIn(locale).format(value);
const pct = (value: number, locale: Locale = 'en') =>
  new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en', {
    style: 'percent',
    maximumFractionDigits: 1,
  }).format(value);
const label = {
  en: {
    fewer: 'fewer than 5',
    hidden: 'hidden',
    pending: 'Pending',
    notShown: 'not shown',
  },
  ar: {
    fewer: `\u0623\u0642\u0644 \u0645\u0646 ${n(5, 'ar')}`,
    hidden: '\u0645\u062e\u0641\u064a',
    pending: '\u0644\u0645 \u064a\u0643\u062a\u0645\u0644 \u0628\u0639\u062f',
    notShown: '\u063a\u064a\u0631 \u0645\u0639\u0631\u0648\u0636',
  },
};
const arText = {
  title: '\u0627\u0644\u062a\u062d\u0644\u064a\u0644\u0627\u062a',
  show: '\u0627\u0639\u0631\u0636',
  activation: '\u0627\u0644\u062a\u0641\u0639\u064a\u0644',
  retention: '\u0627\u0644\u0627\u0633\u062a\u0645\u0631\u0627\u0631',
  stages:
    '\u0627\u0644\u062a\u0633\u0631\u0628 \u0645\u0646 \u0627\u0644\u0645\u0631\u0627\u062d\u0644',
  total:
    '\u0645\u062c\u0645\u0648\u0639 \u0627\u0644\u0623\u0633\u0627\u0628\u064a\u0639 \u0627\u0644\u0645\u0639\u0631\u0648\u0636\u0629',
  fewerTemplate: '\u0623\u0642\u0644 \u0645\u0646 {min}',
};

// --- Fixture: every kind of cell ---------------------------------------------------

const shown = (value: number) => ({ value, suppressed: false as const });
const hidden = { value: null, suppressed: true as const };
const titleAlpha = 'HTML Basics';
const titleAlphaAr = '\u0623\u0633\u0627\u0633\u064a\u0627\u062a HTML';
const titleBetaAr =
  '\u062a\u0646\u0633\u064a\u0642 \u0627\u0644\u0635\u0641\u062d\u0627\u062a';
const versionLabel = '2026.12-r1';
const generatedAt = '2026-12-13T08:30:00.000Z';
const report = (extra: Json = {}) => ({
  eventSchemaVersion: 1,
  generatedAt,
  minCell: 5,
  inactiveDays: 14,
  activation: {
    // The suppressed total onboardingCompleted is schema-valid but not what
    // 39a would return beside shown cohort cells (it would sum them): it is
    // here only to check that a suppressed total cell reads "hidden".
    total: {
      signedUp: shown(57),
      onboardingCompleted: hidden,
      anyLearningAction: shown(16),
      activated: shown(8),
      activationRate: 0.4,
    },
    cohorts: [
      {
        weekStart: '2026-11-16',
        signedUp: shown(12),
        onboardingCompleted: hidden,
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
          { offset: 2, retained: hidden, rate: null },
          { offset: 4, retained: shown(0), rate: null },
          { offset: 8, retained: null, rate: null },
        ],
      },
      {
        weekStart: '2026-12-07',
        size: hidden,
        weeks: [{ offset: 1, retained: null, rate: null }],
      },
    ],
  },
  version: { label: versionLabel },
  stages: [
    {
      key: 'stage-alpha',
      titleAr: titleAlphaAr,
      titleEn: titleAlpha,
      reached: shown(20),
      finished: hidden,
      inProgress: hidden,
      dropped: hidden,
      dropoutRate: null,
    },
    {
      key: 'stage-beta',
      titleAr: titleBetaAr,
      titleEn: null,
      reached: hidden,
      finished: hidden,
      inProgress: hidden,
      dropped: hidden,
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
  excludedOtherVersion: hidden,
  ...extra,
});
const withActivation = (activation: Json) =>
  report({ activation: { ...report().activation, ...activation } });

const view = async (props: Json = {}, locale: Locale = 'en') =>
  wrap(
    createElement(
      await component('./admin/analytics/analytics-view', 'AnalyticsView'),
      {
        locale,
        report: report(),
        error: null,
        weeks: 12,
        ...props,
      } as never,
    ),
  );

// --- Fetch stub ----------------------------------------------------------------------

const realFetch = globalThis.fetch;
const realTimeout = AbortSignal.timeout;
after(() => {
  globalThis.fetch = realFetch;
  AbortSignal.timeout = realTimeout;
});
type Call = { url: URL; init: RequestInit };
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const problem = (status: number, code: string) =>
  json(status, { code, message: code, requestId: 'r-39b' });
const roles = (extra: Json = {}) => ({
  roles: {
    admin: true,
    editor: false,
    publisher: false,
    reviewer: false,
    moderator: false,
    ...extra,
  },
});
async function withFetch<T>(
  respond: (call: Call) => Response | Promise<Response>,
  run: () => Promise<T>,
  env: { api?: boolean } = {},
): Promise<{ result: T; calls: Call[]; timeouts: number[] }> {
  const calls: Call[] = [];
  const timeouts: number[] = [];
  globalThis.fetch = (async (url: string | URL, init: RequestInit = {}) => {
    const call = { url: new URL(String(url)), init };
    calls.push(call);
    return respond(call);
  }) as typeof fetch;
  AbortSignal.timeout = (ms: number) => {
    timeouts.push(ms);
    return realTimeout.call(AbortSignal, ms);
  };
  if (env.api === false) delete process.env.NEXT_PUBLIC_API_URL;
  else process.env.NEXT_PUBLIC_API_URL = 'http://api.test';
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://supabase.test';
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'publishable-test';
  try {
    return { result: await run(), calls, timeouts };
  } finally {
    globalThis.fetch = realFetch;
    AbortSignal.timeout = realTimeout;
  }
}
const analyticsCalls = (calls: Call[]) =>
  calls.filter((c) => c.url.pathname === '/v1/admin/analytics');

async function getAdminAnalytics() {
  const mod = await load('./api-client');
  assert.equal(
    typeof mod.getAdminAnalytics,
    'function',
    'api-client exports getAdminAnalytics',
  );
  return mod.getAdminAnalytics as (weeks: number | null) => Promise<unknown>;
}

// The page rendered for a request, with the API answering per path.
type PageOptions = {
  weeks?: unknown;
  me?: () => Response;
  analytics?: () => Response;
  locale?: Locale;
  signedIn?: boolean;
};
async function renderPage(options: PageOptions = {}) {
  const page = (await load('./admin/analytics/page')).default;
  assert.equal(typeof page, 'function', 'page.tsx default export');
  state.locale = options.locale ?? 'en';
  state.signedIn = options.signedIn ?? true;
  const params: Json = 'weeks' in options ? { weeks: options.weeks } : {};
  // Works whether the page awaits searchParams (Next 15) or reads it.
  const searchParams = Object.assign(Promise.resolve(params), params);
  try {
    const { result, calls } = await withFetch(
      ({ url }) =>
        url.pathname === '/v1/admin/me'
          ? (options.me ?? (() => json(200, roles())))()
          : url.pathname === '/v1/admin/analytics'
            ? (options.analytics ?? (() => json(200, report())))()
            : problem(404, 'not_found'),
      async () =>
        wrap(
          (await (page as (p: Json) => Promise<React.ReactElement>)({
            searchParams,
          })) as React.ReactElement,
        ),
    );
    return { html: result, calls };
  } finally {
    state.locale = 'en';
    state.signedIn = true;
  }
}
const selectedWeeks = (html: string) =>
  /<option[^>]*value="(\d+)"[^>]*selected=""/.exec(html)?.[1] ??
  /<option[^>]*selected=""[^>]*value="(\d+)"/.exec(html)?.[1];

// --- AC24 guard: the fixture is a valid 39a response ----------------------------------

test('guard: the fixture is a valid analytics response (39a schema)', () => {
  for (const body of [
    report(),
    report({ inactiveDays: 21 }),
    withActivation({ cohorts: [] }),
    report({ version: null, stages: [] }),
  ])
    assert.equal(analyticsResponseSchema.safeParse(body).success, true);
  assert.deepEqual([...analyticsConfig.retentionOffsets], [1, 2, 4, 8]);
});

// --- AC1: api-client getAdminAnalytics -----------------------------------------------

test('AC1: the client exports getAdminAnalytics and the AnalyticsError / AnalyticsResult types', () => {
  const client = source('./api-client.ts');
  assert.match(
    client,
    /export (const|async function|function) getAdminAnalytics\b/,
  );
  const union = /export type AnalyticsError\s*=([^;]+);/.exec(client)?.[1];
  assert.ok(union, 'export type AnalyticsError');
  for (const code of [
    'unauthenticated',
    'forbidden',
    'invalid_request',
    'rate_limited',
    'analytics_unavailable',
    'unavailable',
  ])
    assert.ok(union.includes(`'${code}'`), code);
  assert.match(client, /export type AnalyticsResult\b/);
});

test('AC1: GET /v1/admin/analytics with the bearer, no-store and the 10 s timeout; ?weeks only when set', async () => {
  const get = await getAdminAnalytics();
  const none = await withFetch(
    () => json(200, report()),
    () => get(null),
  );
  assert.equal(none.calls.length, 1);
  const [call] = none.calls;
  assert.equal(call.url.pathname, '/v1/admin/analytics');
  assert.equal(call.url.search, '');
  assert.equal((call.init.method ?? 'GET').toUpperCase(), 'GET');
  assert.equal(
    new Headers(call.init.headers).get('authorization'),
    `Bearer ${sessionValue}`,
  );
  assert.equal(call.init.cache, 'no-store');
  assert.ok(call.init.signal instanceof AbortSignal, 'a timeout signal');
  assert.ok(none.timeouts.includes(10000), 'AbortSignal.timeout(10000)');
  assert.deepEqual(none.result, { ok: true, data: report() });
  const eight = await withFetch(
    () => json(200, report()),
    () => get(8),
  );
  assert.equal(eight.calls[0].url.pathname, '/v1/admin/analytics');
  assert.equal(eight.calls[0].url.search, '?weeks=8');
});

test('AC1: each status and problem code maps to its AnalyticsError', async () => {
  const get = await getAdminAnalytics();
  const cases: [string, () => Response, string][] = [
    ['401', () => problem(401, 'unauthenticated'), 'unauthenticated'],
    ['403', () => problem(403, 'forbidden'), 'forbidden'],
    ['400', () => problem(400, 'invalid_request'), 'invalid_request'],
    ['429', () => problem(429, 'rate_limited'), 'rate_limited'],
    [
      '503 analytics_unavailable',
      () => problem(503, 'analytics_unavailable'),
      'analytics_unavailable',
    ],
    [
      '503 service_unavailable',
      () => problem(503, 'service_unavailable'),
      'unavailable',
    ],
    ['500', () => problem(500, 'internal_error'), 'unavailable'],
    [
      '500 without a body',
      () => new Response(null, { status: 500 }),
      'unavailable',
    ],
    [
      'a body that fails the schema',
      () => json(200, { ...report(), minCell: 1 }),
      'unavailable',
    ],
    [
      'a body that is not JSON',
      () => new Response('<html>', { status: 200 }),
      'unavailable',
    ],
  ];
  for (const [name, respond, error] of cases) {
    const { result } = await withFetch(respond, () => get(12));
    assert.deepEqual(result, { ok: false, error }, name);
  }
});

test('AC1: a network error, a timeout, a missing API URL or a missing session map to unavailable / unauthenticated', async () => {
  const get = await getAdminAnalytics();
  const rejected = await withFetch(
    () => Promise.reject(new TypeError('fetch failed')),
    () => get(null),
  );
  assert.deepEqual(rejected.result, { ok: false, error: 'unavailable' });
  const timedOut = await withFetch(
    () =>
      Promise.reject(
        new DOMException('The operation timed out.', 'TimeoutError'),
      ),
    () => get(null),
  );
  assert.deepEqual(timedOut.result, { ok: false, error: 'unavailable' });
  const noApi = await withFetch(
    () => json(200, report()),
    () => get(null),
    { api: false },
  );
  assert.deepEqual(noApi.result, { ok: false, error: 'unavailable' });
  assert.equal(noApi.calls.length, 0);
  state.signedIn = false;
  try {
    const signedOut = await withFetch(
      () => json(200, report()),
      () => get(null),
    );
    assert.deepEqual(signedOut.result, {
      ok: false,
      error: 'unauthenticated',
    });
    assert.equal(signedOut.calls.length, 0);
  } finally {
    state.signedIn = true;
  }
});

test('AC1: the token and the body are never logged or returned in an error', async () => {
  const get = await getAdminAnalytics();
  const logged: unknown[] = [];
  const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;
  const real = methods.map((m) => console[m]);
  for (const m of methods)
    console[m] = (...args: unknown[]) => logged.push(args);
  try {
    for (const respond of [
      () => problem(429, 'rate_limited'),
      () => json(200, { ...report(), minCell: 1 }),
      () => Promise.reject(new TypeError('fetch failed')),
    ]) {
      const { result } = await withFetch(respond, () => get(8));
      const text = JSON.stringify(result);
      assert.ok(!text.includes(sessionValue), 'no token in the result');
      assert.ok(!text.includes('generatedAt'), 'no body in the result');
    }
  } finally {
    methods.forEach((m, i) => (console[m] = real[i]));
  }
  assert.equal(logged.length, 0, 'nothing logged');
});

// --- AC2, AC4, AC5, AC7: the page --------------------------------------------------------

test('AC2: generateMetadata titles the page Analytics / Arabic', async () => {
  const mod = await load('./admin/analytics/page');
  assert.equal(typeof mod.generateMetadata, 'function', 'generateMetadata');
  const meta = mod.generateMetadata as () => Promise<{ title: string }>;
  state.locale = 'en';
  assert.equal((await meta()).title, 'Analytics');
  state.locale = 'ar';
  try {
    assert.equal((await meta()).title, arText.title);
  } finally {
    state.locale = 'en';
  }
});

test('AC2/AC22: an admin sees admin-page, the h1, the nav with Analytics current, then the weeks form, then the tables', async () => {
  const { html } = await renderPage({ weeks: '8' });
  assert.match(html, /class="[^"]*\badmin-page\b/);
  assert.equal(attrsOf(html, 'h1', 'Analytics').length, 1, 'h1 Analytics');
  assert.match(
    linkTo(html, '/admin/analytics')[0]?.attrs ?? '',
    /aria-current="page"/,
  );
  const navAt = html.indexOf('<nav');
  const formAt = html.indexOf('<form');
  const tableAt = html.indexOf('<table');
  assert.ok(navAt >= 0 && formAt > navAt, 'nav before the weeks form');
  assert.ok(tableAt > formAt, 'weeks form before the figures');
  assert.ok(html.indexOf('<h1') < html.indexOf('<h2'), 'h1 before h2');
  const { html: ar } = await renderPage({ locale: 'ar' });
  assert.equal(attrsOf(ar, 'h1', arText.title).length, 1, 'Arabic h1');
});

test('AC7: only 4, 8, 12 and 26 are forwarded and selected', async () => {
  for (const weeks of ['4', '8', '12', '26']) {
    const { html, calls } = await renderPage({ weeks });
    const [call] = analyticsCalls(calls);
    assert.ok(call, `the analytics call for ${weeks}`);
    assert.equal(call.url.search, `?weeks=${weeks}`);
    assert.equal(selectedWeeks(html), weeks, `selected ${weeks}`);
  }
});

test('AC7: a missing, repeated or other value is never forwarded, selects 12 and is not an error page', async () => {
  for (const weeks of [
    undefined,
    ['8', '4'],
    '0',
    '27',
    '1.5',
    'abc',
    '',
    '08',
    ' 8',
    '-4',
  ]) {
    const options: PageOptions = weeks === undefined ? {} : { weeks };
    const { html, calls } = await renderPage(options);
    const [call] = analyticsCalls(calls);
    assert.ok(call, `the analytics call for ${JSON.stringify(weeks)}`);
    assert.equal(
      call.url.search,
      '',
      `nothing forwarded for ${JSON.stringify(weeks)}`,
    );
    assert.equal(
      selectedWeeks(html),
      '12',
      `12 selected for ${JSON.stringify(weeks)}`,
    );
    assert.equal(alerts(html).length, 0, 'no error');
    assert.ok(tables(html).length > 0, 'the figures');
  }
});

test('AC4: a visitor who is not signed in sees the sign-in line back to /admin/analytics and no figures', async () => {
  const { html } = await renderPage({ signedIn: false });
  const [alert, ...more] = alerts(html);
  assert.ok(alert, 'one alert');
  assert.equal(more.length, 0);
  assert.equal(
    linkTo(alert.html, '/login?next=%2Fadmin%2Fanalytics').length,
    1,
    'sign-in link',
  );
  assert.equal(tables(html).length, 0);
  assert.doesNotMatch(html, /<form|<select/);
});

test('AC4: a signed-in non-admin sees "Only admins can use this page." in both languages and no figures', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const { html } = await renderPage({
      locale,
      me: () =>
        json(200, roles({ admin: false, editor: true, reviewer: true })),
      analytics: () => problem(403, 'forbidden'),
    });
    const [alert] = alerts(html);
    assert.ok(alert, `alert ${locale}`);
    if (locale === 'en')
      assert.equal(alert.text, 'Only admins can use this page.');
    else assert.ok(arabic.test(alert.text), 'Arabic refusal');
    assert.equal(tables(html).length, 0);
    assert.doesNotMatch(html, /<form|<select/);
    assert.equal(linkTo(html, '/admin/analytics').length, 0, 'no tab');
  }
});

test('AC4: when /v1/admin/me is unavailable the page shows the unavailable line with a reload link and no figures', async () => {
  const { html } = await renderPage({
    me: () => problem(500, 'internal_error'),
  });
  const [alert] = alerts(html);
  assert.ok(alert, 'alert');
  assert.match(alert.html, /<a\s[^>]*href=""/, 'reload link');
  assert.equal(tables(html).length, 0);
  assert.doesNotMatch(html, /<form|<select/);
});

test('AC5: admin by /v1/admin/me but analytics forbidden or unauthenticated shows the refusal and no figures', async () => {
  const forbidden = await renderPage({
    analytics: () => problem(403, 'forbidden'),
  });
  assert.equal(
    alerts(forbidden.html)[0]?.text,
    'Only admins can use this page.',
  );
  assert.equal(tables(forbidden.html).length, 0);
  assert.doesNotMatch(forbidden.html, /<select/);
  const signedOut = await renderPage({
    analytics: () => problem(401, 'unauthenticated'),
  });
  const [alert] = alerts(signedOut.html);
  assert.ok(alert);
  assert.equal(
    linkTo(alert.html, '/login?next=%2Fadmin%2Fanalytics').length,
    1,
  );
  assert.equal(tables(signedOut.html).length, 0);
});

test('AC4: ActionsPath includes /admin/analytics and the page uses refusalOf and ActionsRefusal', () => {
  assert.match(source('./admin/actions-refusal.tsx'), /'\/admin\/analytics'/);
  const page = source('./admin/analytics/page.tsx');
  assert.match(page, /refusalOf\(/);
  assert.match(page, /<ActionsRefusal/);
  assert.match(page, /getAdminAnalytics\(/);
  assert.match(page, /<AdminNav[\s\S]*?current="analytics"/);
});

test('AC9: a rate limit at page level keeps the nav and the weeks form and shows one alert', async () => {
  const { html } = await renderPage({
    weeks: '26',
    analytics: () => problem(429, 'rate_limited'),
  });
  const list = alerts(html);
  assert.equal(list.length, 1);
  assert.equal(
    list[0].text.startsWith(
      'This page was loaded too many times. Wait a minute, then reload.',
    ),
    true,
  );
  assert.ok(html.includes('<nav'), 'nav');
  assert.match(html, /<select[^>]*name="weeks"/);
  assert.equal(selectedWeeks(html), '26');
  assert.equal(tables(html).length, 0);
});

// --- AC3: navigation ----------------------------------------------------------------------

const none = {
  admin: false,
  editor: false,
  publisher: false,
  reviewer: false,
  moderator: false,
};
const nav = async (r: Json, current: string, locale: Locale = 'en') =>
  wrap(
    createElement(await component('./admin/admin-nav', 'AdminNav'), {
      locale,
      roles: r,
      current,
    } as never),
  );

test('AC3: admins get Analytics after Rubrics; other roles do not', async () => {
  const admin = await nav(
    { ...none, admin: true, reviewer: true },
    'analytics',
  );
  const hrefs = links(admin)
    .map((a) => /href="([^"]+)"/.exec(a.attrs)?.[1])
    .filter(Boolean);
  const rubrics = hrefs.indexOf('/admin/rubrics');
  assert.ok(rubrics >= 0);
  assert.equal(hrefs[rubrics + 1], '/admin/analytics', 'right after Rubrics');
  assert.equal(linkTo(admin, '/admin/analytics')[0].text, 'Analytics');
  for (const r of [
    { ...none, editor: true, publisher: true },
    { ...none, reviewer: true },
    { ...none, moderator: true },
  ])
    assert.equal(
      linkTo(await nav(r, 'content'), '/admin/analytics').length,
      0,
      JSON.stringify(r),
    );
});

test('AC3: only the current tab carries aria-current; Arabic label', async () => {
  const html = await nav({ ...none, admin: true }, 'analytics');
  assert.match(
    linkTo(html, '/admin/analytics')[0]?.attrs ?? '',
    /aria-current="page"/,
  );
  assert.equal((html.match(/aria-current="page"/g) ?? []).length, 1);
  const rubrics = await nav({ ...none, admin: true }, 'rubrics');
  assert.doesNotMatch(
    linkTo(rubrics, '/admin/analytics')[0]?.attrs ?? 'missing',
    /aria-current|missing/,
  );
  const ar = await nav({ ...none, admin: true }, 'analytics', 'ar');
  assert.equal(linkTo(ar, '/admin/analytics')[0]?.text, arText.title);
});

// --- AC6: the weeks form ------------------------------------------------------------------

test('AC6: a GET form to /admin/analytics with a labelled weeks select (4, 8, 12, 26) and a Show button', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await view({ weeks: 8 }, locale);
    const form = /<form([^>]*)>([\s\S]*?)<\/form>/.exec(html);
    assert.ok(form, 'a form');
    assert.match(form[1], /action="\/admin\/analytics"/);
    assert.match(form[1], /method="get"/i);
    const select = /<select([^>]*)>([\s\S]*?)<\/select>/.exec(form[2]);
    assert.ok(select, 'a select');
    assert.match(select[1], /name="weeks"/);
    assert.deepEqual(
      [...select[2].matchAll(/<option[^>]*value="([^"]*)"/g)].map((m) => m[1]),
      ['4', '8', '12', '26'],
    );
    assert.equal(selectedWeeks(html), '8');
    const id = /\bid="([^"]+)"/.exec(select[1])?.[1];
    const labelled =
      (id !== undefined &&
        new RegExp(
          `<label[^>]*\\bfor="${escape(id)}"[^>]*>([\\s\\S]*?)</label>`,
        ).exec(form[2])) ||
      /<label[^>]*>([\s\S]*?<select[\s\S]*?)<\/label>/.exec(form[2]);
    assert.ok(labelled, 'a visible label tied to the select');
    const labelText = plain(
      labelled[1].replace(/<select[\s\S]*?<\/select>/, ''),
    ).trim();
    assert.ok(labelText.length > 0, 'label text');
    if (locale === 'ar') assert.ok(arabic.test(labelText), 'Arabic label');
    const button = /<button([^>]*)>([\s\S]*?)<\/button>/.exec(form[2]);
    assert.ok(button, 'a button');
    assert.match(button[1], /type="submit"/);
    assert.match(button[1], /class="[^"]*\bui-button\b/, '@elzero/ui Button');
    assert.equal(
      plain(button[2]).trim(),
      locale === 'en' ? 'Show' : arText.show,
    );
    const options = plain(select[2]);
    if (locale === 'ar') assert.ok(arabic.test(options), 'Arabic option text');
    else assert.match(options, /12/);
  }
});

// CSS rules (selector, body); @media blocks are flattened.
const cssRules = () =>
  [...source('./styles.css').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    selector: m[1].trim(),
    body: m[2],
  }));

test('AC6/AC21: the analytics styles size and outline the form controls and stack row headers on narrow screens', () => {
  const rules = cssRules().filter((r) => /analytics/.test(r.selector));
  assert.ok(rules.length > 0, 'an analytics block in styles.css');
  assert.ok(
    rules.some((r) => /min-block-size:\s*2\.75rem/.test(r.body)),
    'controls at least 2.75rem tall',
  );
  assert.ok(
    rules.some(
      (r) => /:focus-visible/.test(r.selector) && /var\(--focus\)/.test(r.body),
    ),
    'a visible var(--focus) outline',
  );
  const css = source('./styles.css');
  const narrow = css.slice(css.indexOf('@media (max-width: 719px)'));
  assert.match(narrow, /tbody th\[scope=['"]row['"]\]/, 'stacked row header');
});

test('AC19/AC20: the analytics CSS uses logical properties and existing variables only', () => {
  const rules = cssRules().filter((r) => /analytics/.test(r.selector));
  assert.ok(rules.length > 0, 'an analytics block in styles.css');
  for (const r of rules) {
    assert.doesNotMatch(
      r.body,
      /(^|[\s;])(left|right|margin-left|margin-right|padding-left|padding-right|border-left|border-right|text-align:\s*(left|right))\b/,
      r.selector,
    );
    assert.doesNotMatch(
      r.body,
      /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i,
      r.selector,
    );
  }
});

// --- AC8: loading ----------------------------------------------------------------------------

test('AC8: loading.tsx renders one status line, "Loading analytics..." / Arabic', async () => {
  const mod = await load('./admin/analytics/loading');
  const loading = mod.default as () => Promise<React.ReactElement>;
  assert.equal(typeof loading, 'function', 'loading default export');
  for (const locale of ['en', 'ar'] as const) {
    state.locale = locale;
    try {
      const html = wrap(await loading());
      const status = [
        ...html.matchAll(/<p[^>]*role="status"[^>]*>([^<]*)<\/p>/g),
      ];
      assert.equal(status.length, 1);
      if (locale === 'en')
        assert.equal(status[0][1], 'Loading analytics\u2026');
      else assert.ok(arabic.test(status[0][1]));
    } finally {
      state.locale = 'en';
    }
  }
});

// --- AC9, AC10: errors and empty states --------------------------------------------------------

test('AC9: each error shows one alert with a reload link, no tables, and keeps the weeks form', async () => {
  const unavailable = 'Analytics is unavailable right now. Try again later.';
  const expected: [string, (text: string) => boolean][] = [
    [
      'rate_limited',
      (t) =>
        t.startsWith(
          'This page was loaded too many times. Wait a minute, then reload.',
        ),
    ],
    [
      'analytics_unavailable',
      (t) => /published content/i.test(t) && !t.startsWith(unavailable),
    ],
    ['unavailable', (t) => t.startsWith(unavailable)],
    ['invalid_request', (t) => t.startsWith(unavailable)],
  ];
  for (const [error, check] of expected) {
    for (const locale of ['en', 'ar'] as const) {
      const html = await view({ report: null, error }, locale);
      const list = alerts(html);
      assert.equal(list.length, 1, `${error} ${locale}: one alert`);
      assert.match(list[0].attrs, /class="[^"]*\balert\b/);
      assert.match(list[0].html, /<a\s[^>]*href=/, `${error}: reload link`);
      assert.equal(tables(html).length, 0, `${error}: no tables`);
      assert.match(html, /<select[^>]*name="weeks"/, `${error}: weeks form`);
      assert.ok(
        html.indexOf('<form') < html.indexOf('<a '),
        'form before the reload link',
      );
      if (locale === 'en')
        assert.ok(check(list[0].text), `${error}: ${list[0].text}`);
      else assert.ok(arabic.test(list[0].text), `${error}: Arabic`);
    }
  }
});

test('AC10: empty cohorts read "No learners signed up in the last {weeks} complete weeks." with no table', async () => {
  const empty = report({
    activation: { ...report().activation, cohorts: [] },
    retention: { cohorts: [] },
  });
  const html = await view({ report: empty, weeks: 8 });
  for (const heading of ['Activation', 'Retention']) {
    const section = sectionNamed(html, heading);
    assert.ok(
      plain(section).includes(
        'No learners signed up in the last 8 complete weeks.',
      ),
      heading,
    );
    assert.equal(tables(section).length, 0, `${heading}: no empty table`);
  }
  const template = await arOf(
    await enStarting('No learners signed up in the last'),
  );
  assert.ok(arabic.test(template));
  const ar = await view({ report: empty, weeks: 8 }, 'ar');
  for (const heading of [arText.activation, arText.retention]) {
    const text = plain(sectionNamed(ar, heading));
    for (const piece of template
      .split(/\{\w+\}/)
      .map((s) => s.trim())
      .filter(Boolean))
      assert.ok(text.includes(piece), `${heading}: ${piece}`);
    assert.ok(text.includes(n(8, 'ar')) || text.includes('8'), 'the weeks');
    assert.equal(tables(sectionNamed(ar, heading)).length, 0);
  }
});

test('AC10: no published version, or a version with no stages, says so with no stage table', async () => {
  const noVersion = await view({
    report: report({ version: null, stages: [] }),
  });
  const section = sectionNamed(noVersion, 'Stage dropout');
  assert.ok(
    plain(section).includes(
      'No content version is published, so there are no stage figures.',
    ),
  );
  assert.equal(tables(section).length, 0);
  assert.ok(
    plain(section).includes(
      'Learners counted only on another content version (not included above): fewer than 5',
    ),
    'the excluded line is shown without a published version too',
  );
  const noStages = await view({ report: report({ stages: [] }) });
  const second = sectionNamed(noStages, 'Stage dropout');
  assert.ok(plain(second).includes('The published version has no stages.'));
  assert.equal(tables(second).length, 0);
  for (const en of [
    'No content version is published, so there are no stage figures.',
    'The published version has no stages.',
  ])
    assert.ok(arabic.test(await arOf(en)), en);
  const ar = await view(
    { report: report({ version: null, stages: [] }) },
    'ar',
  );
  assert.ok(
    plain(sectionNamed(ar, arText.stages)).includes(
      await arOf(
        'No content version is published, so there are no stage figures.',
      ),
    ),
  );
});

// --- AC11: overview ------------------------------------------------------------------------------

test('AC11: the overview states generatedAt in UTC, the cohort rule, staff, on-load computing, fewer than 5 and a legend', async () => {
  const html = await view();
  assert.match(html, new RegExp(`<time[^>]*dateTime="${escape(generatedAt)}"`));
  assert.ok(
    (html.match(/class="[^"]*\badmin-card\b/g) ?? []).length >= 4,
    'overview + 3 cards',
  );
  const intro = html.slice(0, html.indexOf('<table'));
  const text = plain(intro);
  assert.match(text, /UTC/);
  assert.match(text, /Monday/);
  assert.match(text, /staff/i);
  assert.match(text, /\b10\b/);
  assert.match(text, /fewer than 5/);
  for (const word of ['Pending', 'hidden', 'not shown'])
    assert.ok(text.includes(word), `legend: ${word}`);
  const ar = plain((await view({}, 'ar')).split('<table')[0]);
  for (const word of [label.ar.pending, label.ar.hidden, label.ar.notShown])
    assert.ok(ar.includes(word), `Arabic legend: ${word}`);
  assert.ok(ar.includes(label.ar.fewer), 'Arabic fewer than 5');
});

test('AC11/AC15: inactiveDays comes from the response, never a constant', async () => {
  const html = await view({ report: report({ inactiveDays: 21 }) });
  const text = plain(html);
  assert.match(text, /\b21\b/);
  assert.doesNotMatch(text, /\b14\b/);
  const stages = tableIn(sectionNamed(html, 'Stage dropout'));
  assert.ok(
    colHeaders(stages).some((h) =>
      h.startsWith('Dropped (no activity in 21 days)'),
    ),
  );
});

// --- AC12, AC13: activation -----------------------------------------------------------------------

const activationColumns = [
  'Signed up',
  'Any learning action',
  'Activated within 7 days',
  'Activation rate',
  'Onboarding completed',
];

test('AC12: the activation table: h2, visually hidden caption, columns, row headers, API order, data-label', async () => {
  const html = await view();
  const section = sectionNamed(html, 'Activation');
  const table = tableIn(section);
  assert.match(table, /^<table[^>]*class="[^"]*\badmin-table\b/);
  const caption = /<caption([^>]*)>([\s\S]*?)<\/caption>/.exec(table);
  assert.ok(caption, 'caption');
  assert.match(caption[1], /class="[^"]*\bvisually-hidden\b/);
  assert.ok(
    plain(caption[2]).includes('Activation by signup week (UTC), oldest first'),
  );
  const headers = colHeaders(table).slice(-5);
  activationColumns.forEach((name, i) =>
    assert.ok(headers[i]?.startsWith(name), `column ${i + 1}: ${name}`),
  );
  assert.match(
    plain(section),
    /not a step/i,
    'onboarding is beside the funnel',
  );
  const body = rows(part(table, 'tbody'));
  assert.equal(body.length, 3);
  for (const r of body) {
    assert.equal(r[0].tag, 'th');
    assert.match(r[0].attrs, /scope="row"/);
    assert.ok(r[0].text.startsWith('Week of '), `row header: ${r[0].text}`);
    const tds = r.filter((c) => c.tag === 'td');
    assert.equal(tds.length, 5);
    tds.forEach((td, i) => {
      const dataLabel = /data-label="([^"]*)"/.exec(td.attrs)?.[1] ?? '';
      assert.ok(
        dataLabel.startsWith(activationColumns[i]),
        `data-label ${dataLabel}`,
      );
    });
  }
  assert.deepEqual(
    [...part(table, 'tbody').matchAll(/<time[^>]*dateTime="([^"]+)"/g)].map(
      (m) => m[1],
    ),
    ['2026-11-16', '2026-11-23', '2026-12-07'],
  );
});

test('AC13: the total row reads "Total of shown weeks", shows activation.total, and a note outside the table explains it', async () => {
  const html = await view();
  const section = sectionNamed(html, 'Activation');
  const table = tableIn(section);
  const foot = rows(part(table, 'tfoot'));
  assert.equal(foot.length, 1, 'one tfoot row');
  assert.equal(foot[0][0].tag, 'th');
  assert.match(foot[0][0].attrs, /scope="row"/);
  assert.equal(foot[0][0].text, 'Total of shown weeks');
  assert.deepEqual(texts(foot[0].filter((c) => c.tag === 'td')), [
    n(57),
    n(16),
    n(8),
    pct(0.4),
    label.en.hidden,
  ]);
  assert.match(table, /^<table[^>]*aria-describedby="analytics-total-note"/);
  assert.match(
    section.slice(section.indexOf('</table>')),
    /<p[^>]*\bid="analytics-total-note"/,
    'the note under the table describes it',
  );
  const note = plain(section.slice(section.indexOf('</table>')));
  assert.match(note, /fewer than 5/i);
  assert.match(note, /hidden/i);
  assert.match(note, /pending/i);
  assert.match(note, /7 days/i);
  const ar = await view({}, 'ar');
  const arFoot = rows(
    part(tableIn(sectionNamed(ar, arText.activation)), 'tfoot'),
  );
  assert.equal(arFoot[0][0].text, arText.total);
  assert.equal(arFoot[0][5].text, label.ar.hidden);
});

test('AC13: a pending total reads Pending for the count and the rate; the page never sums cohorts', async () => {
  const pending = withActivation({
    total: {
      signedUp: shown(57),
      onboardingCompleted: shown(20),
      anyLearningAction: shown(16),
      activated: null,
      activationRate: null,
    },
  });
  const html = await view({ report: pending });
  const foot = rows(
    part(tableIn(sectionNamed(html, 'Activation')), 'tfoot'),
  )[0];
  assert.deepEqual(texts(foot.filter((c) => c.tag === 'td')), [
    n(57),
    n(16),
    label.en.pending,
    label.en.pending,
    n(20),
  ]);
});

// --- AC14: retention ------------------------------------------------------------------------------

test('AC14: the retention table: h2, caption, Cohort size and one column per offset, data-label', async () => {
  const html = await view();
  const section = sectionNamed(html, 'Retention');
  const table = tableIn(section);
  assert.match(table, /^<table[^>]*class="[^"]*\badmin-table\b/);
  const caption = /<caption([^>]*)>([\s\S]*?)<\/caption>/.exec(table);
  assert.ok(caption && plain(caption[2]).trim().length > 0, 'caption');
  assert.match(caption[1], /class="[^"]*\bvisually-hidden\b/);
  const headers = colHeaders(table).slice(-5);
  assert.ok(headers[0].startsWith('Cohort size'));
  assert.deepEqual(
    headers.slice(1),
    analyticsConfig.retentionOffsets.map((o) => `Week ${o}`),
  );
  assert.ok(
    plain(section).includes(
      'Week 1 is days 7 to 13 after the learner\u2019s own signup, week 4 is days 28 to 34',
    ),
    '"week n" means days 7n to 7n+6',
  );
  for (const r of rows(part(table, 'tbody'))) {
    assert.equal(r[0].tag, 'th');
    assert.match(r[0].attrs, /scope="row"/);
    for (const td of r.filter((c) => c.tag === 'td'))
      assert.match(td.attrs, /data-label="[^"]+"/);
  }
  const ar = tableIn(sectionNamed(await view({}, 'ar'), arText.retention));
  for (const h of colHeaders(ar).slice(-4))
    assert.match(
      h,
      /^\u0627\u0644\u0623\u0633\u0628\u0648\u0639 [1-8\u0661-\u0668]$/,
    );
});

// --- AC15: stages -----------------------------------------------------------------------------------

test('AC15: the stages table: version label, titles with fallbacks, columns, excluded line', async () => {
  const html = await view();
  const section = sectionNamed(html, 'Stage dropout');
  assert.ok(plain(section).includes(`Published version: ${versionLabel}`));
  assert.ok(
    attrsOf(section, 'bdi', versionLabel).some((a) => /dir="auto"/.test(a)),
    'version label in <bdi dir="auto">',
  );
  const table = tableIn(section);
  assert.match(table, /^<table[^>]*class="[^"]*\badmin-table\b/);
  const caption = /<caption([^>]*)>([\s\S]*?)<\/caption>/.exec(table);
  assert.ok(caption && plain(caption[2]).trim().length > 0, 'caption');
  assert.match(caption[1], /class="[^"]*\bvisually-hidden\b/);
  const headers = colHeaders(table).slice(-5);
  [
    'Reached',
    'Finished',
    'In progress',
    'Dropped (no activity in 14 days)',
    'Dropout rate',
  ].forEach((name, i) => assert.ok(headers[i]?.startsWith(name), name));
  const body = rows(part(table, 'tbody'));
  assert.deepEqual(
    body.map((r) => r[0].text),
    [titleAlpha, titleBetaAr, 'stage-gamma'],
    'API order; English title, else Arabic, else the key',
  );
  for (const r of body) assert.match(r[0].attrs, /scope="row"/);
  assert.ok(
    attrsOf(table, 'bdi', titleBetaAr).some((a) => /dir="auto"/.test(a)),
  );
  assert.ok(
    attrsOf(table, 'bdi', 'stage-gamma').some(
      (a) => /dir="ltr"/.test(a) && /class="[^"]*\bmono\b/.test(a),
    ),
    'key as <bdi dir="ltr" class="mono">',
  );
  assert.ok(
    plain(section).includes(
      'Learners counted only on another content version (not included above): fewer than 5',
    ),
  );
  const ar = tableIn(sectionNamed(await view({}, 'ar'), arText.stages));
  assert.deepEqual(
    rows(part(ar, 'tbody')).map((r) => r[0].text),
    [titleAlphaAr, titleBetaAr, 'stage-gamma'],
  );
});

// --- AC16, AC17: cell rules -------------------------------------------------------------------------

test('AC16: activation cells: 0, 12, primary suppressed, a null rate, pending count and rate (English)', async () => {
  const table = tableIn(sectionNamed(await view(), 'Activation'));
  const e = label.en;
  assert.deepEqual(texts(rowAt(table, '2026-11-16')), [
    n(12),
    n(0),
    n(0),
    e.notShown,
    e.fewer,
  ]);
  assert.deepEqual(texts(rowAt(table, '2026-11-23')), [
    n(20),
    n(10),
    n(8),
    pct(0.4),
    n(15),
  ]);
  assert.deepEqual(texts(rowAt(table, '2026-12-07')), [
    n(25),
    n(6),
    e.pending,
    e.pending,
    n(5),
  ]);
});

test('AC16: activation cells in Arabic use ar-EG digits and the Arabic fewer than 5, Pending and not shown', async () => {
  const table = tableIn(sectionNamed(await view({}, 'ar'), arText.activation));
  const a = label.ar;
  assert.deepEqual(texts(rowAt(table, '2026-11-16')), [
    n(12, 'ar'),
    n(0, 'ar'),
    n(0, 'ar'),
    a.notShown,
    a.fewer,
  ]);
  assert.ok(arabicDigits.test(a.fewer));
  assert.deepEqual(texts(rowAt(table, '2026-11-23')), [
    n(20, 'ar'),
    n(10, 'ar'),
    n(8, 'ar'),
    pct(0.4, 'ar'),
    n(15, 'ar'),
  ]);
  assert.deepEqual(texts(rowAt(table, '2026-12-07')).slice(2, 4), [
    a.pending,
    a.pending,
  ]);
});

test('AC16/AC14: retention cells: count then rate, suppressed, 0, pending once, a missing offset', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const heading = locale === 'en' ? 'Retention' : arText.retention;
    const table = tableIn(sectionNamed(await view({}, locale), heading));
    const l = label[locale];
    assert.deepEqual(texts(rowAt(table, '2026-11-16')), [
      n(12, locale),
      `${n(6, locale)} ${pct(0.5, locale)}`,
      `${l.fewer} ${l.notShown}`,
      `${n(0, locale)} ${l.notShown}`,
      l.pending,
    ]);
    assert.deepEqual(texts(rowAt(table, '2026-12-07')), [
      l.fewer,
      l.pending,
      l.notShown,
      l.notShown,
      l.notShown,
    ]);
  }
});

test('AC16: stage parts suppressed beside a shown reached read hidden; a suppressed reached makes them fewer than 5', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const heading = locale === 'en' ? 'Stage dropout' : arText.stages;
    const table = tableIn(sectionNamed(await view({}, locale), heading));
    const l = label[locale];
    const alpha = locale === 'en' ? titleAlpha : titleAlphaAr;
    assert.deepEqual(texts(rowNamed(table, alpha)), [
      n(20, locale),
      l.hidden,
      l.hidden,
      l.hidden,
      l.notShown,
    ]);
    assert.deepEqual(texts(rowNamed(table, titleBetaAr)), [
      l.fewer,
      l.fewer,
      l.fewer,
      l.fewer,
      l.notShown,
    ]);
    assert.deepEqual(texts(rowNamed(table, 'stage-gamma')), [
      n(30, locale),
      n(10, locale),
      n(12, locale),
      n(8, locale),
      pct(0.2667, locale),
    ]);
  }
});

test('AC17: every label is visible words: no title-only or aria-hidden meaning in the tables, no tabindex', async () => {
  const html = await view();
  for (const table of tables(html)) {
    assert.doesNotMatch(table, /\stitle="/);
    assert.doesNotMatch(table, /aria-hidden/);
    assert.doesNotMatch(table, /tabindex/i);
    for (const td of rows(table)
      .flat()
      .filter((c) => c.tag === 'td'))
      assert.ok(td.text.length > 0, 'no empty cell');
  }
});

// --- AC18: copy ------------------------------------------------------------------------------------

test('AC18: the spec strings are in analytics-copy with their Arabic', async () => {
  const en = valuesOf((await copy()).en);
  for (const s of [
    'Analytics',
    'Show',
    'Activation',
    'Retention',
    'Stage dropout',
    'Total of shown weeks',
    'fewer than {min}',
    'hidden',
    'Pending',
    'not shown',
    'This page was loaded too many times. Wait a minute, then reload.',
    'Analytics is unavailable right now. Try again later.',
    'No content version is published, so there are no stage figures.',
    'The published version has no stages.',
    'Loading analytics\u2026',
    'Activation by signup week (UTC), oldest first',
    'Signed up',
    'Any learning action',
    'Activated within 7 days',
    'Activation rate',
    'Cohort size',
    'Reached',
    'Finished',
    'In progress',
    'Dropout rate',
  ])
    assert.ok(en.includes(s), `en: ${s}`);
  const pairs: [string, string][] = [
    ['Analytics', arText.title],
    ['Show', arText.show],
    ['Activation', arText.activation],
    ['Retention', arText.retention],
    ['Stage dropout', arText.stages],
    ['Total of shown weeks', arText.total],
    ['fewer than {min}', arText.fewerTemplate],
    ['hidden', label.ar.hidden],
    ['Pending', label.ar.pending],
    ['not shown', label.ar.notShown],
  ];
  for (const [e, a] of pairs) assert.equal(await arOf(e), a, e);
});

test('AC18: English and Arabic have identical keys; every Arabic string is in Arabic script', async () => {
  const t = await copy();
  assert.deepEqual(keysOf(t.ar).sort(), keysOf(t.en).sort());
  for (const value of valuesOf(t.ar))
    assert.ok(
      arabic.test(value) ||
        /^[\d\s.:%()/\u2013+-]*$|^UTC$/.test(value.replace(/\{\w+\}/g, '')),
      `Arabic: ${value}`,
    );
});

test('AC18: the view and the page hold no literal text: every string comes from the copy', () => {
  const src =
    source('./admin/analytics/analytics-view.tsx') +
    source('./admin/analytics/page.tsx');
  assert.ok(src.length > 0, 'sources exist');
  assert.doesNotMatch(src, arabic, 'no Arabic literal');
  assert.doesNotMatch(
    src,
    />\s*[A-Za-z][A-Za-z ,.'-]{2,}\s*<\//,
    'no English JSX text',
  );
  assert.match(src, /adminAnalyticsCopy/);
});

// --- AC19, AC20, AC23: sources and privacy -------------------------------------------------------------

test('AC19/AC20/AC23: the new sources log nothing, use no hex colour, no physical property, no client code or storage', () => {
  const src =
    source('./admin/analytics-copy.ts') + sourcesIn('./admin/analytics/');
  assert.ok(
    src.includes('adminAnalyticsCopy') && src.includes('AnalyticsView'),
    'sources exist',
  );
  assert.doesNotMatch(src, /console\./);
  assert.doesNotMatch(src, /#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})\b/i);
  assert.doesNotMatch(src, /\brgba?\(|\bhsla?\(/);
  assert.doesNotMatch(
    src,
    /\b(marginLeft|marginRight|paddingLeft|paddingRight|textAlign: ?'(left|right)'|left:|right:)/,
  );
  assert.doesNotMatch(src, /'use client'|"use client"/);
  assert.doesNotMatch(
    src,
    /localStorage|sessionStorage|document\.cookie|cookies\(\)\.set/,
  );
  assert.doesNotMatch(src, /dangerouslySetInnerHTML/);
});

test('AC23: the rendered page shows no UUID, no request id and no stage key except the fallback title', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await view({}, locale);
    assert.doesNotMatch(html, uuidShape);
    assert.doesNotMatch(html, /r-39b|requestId|eventSchemaVersion/);
    assert.doesNotMatch(html, /stage-alpha|stage-beta/);
    assert.equal((html.match(/stage-gamma/g) ?? []).length, 1);
    assert.doesNotMatch(html, /console\./);
  }
  const { html } = await renderPage({ weeks: '8' });
  assert.doesNotMatch(html, uuidShape);
});

test('AC22: sections are labelled by their h2; no h1 in the view; the form comes before the figures', async () => {
  const html = await view();
  assert.doesNotMatch(html, /<h1/);
  for (const heading of ['Activation', 'Retention', 'Stage dropout'])
    sectionNamed(html, heading);
  assert.ok(html.indexOf('<form') < html.indexOf('<table'));
  for (const table of tables(html)) assert.match(table, /<caption/);
});

// --- AC24, AC26: dependencies and docs ---------------------------------------------------------------

test('guard AC24: the web app has no new dependency and no chart library', () => {
  const pkg = JSON.parse(source('../package.json')) as {
    dependencies: Json;
    devDependencies: Json;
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

test('AC26: the docs name /admin/analytics', () => {
  const architecture = repo('docs/architecture.md');
  assert.doesNotMatch(architecture, /The admin page is the separate 39b slice/);
  assert.match(architecture, /\/admin\/analytics/);
  const deploy = repo('docs/deploy.md');
  const tenSeconds = deploy
    .split('\n')
    .find((line) => line.includes('adminWriteTimeoutMs'));
  assert.ok(tenSeconds, 'the 10-second line');
  assert.match(tenSeconds, /analytics/i);
  assert.match(repo('README.md'), /\/admin\/analytics/);
  assert.match(repo('docs/environments.md'), /\/admin\/analytics/);
});
