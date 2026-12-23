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
import { habitsText } from './habits-view';
import { dashboardWake, fileText } from './test-pins';

// #179 (dashboard cold start and mobile layout), round 1. Spec:
// .abdy/jobs/179/spec.md. Contract the tests read:
//
// - apps/web/app/api-client.ts adds only `const wakeProbeTimeoutMs = 8000` and
//   `export async function probeApi(): Promise<'up' | 'down' | 'notConfigured'>`
//   (GET new URL('/health', NEXT_PUBLIC_API_URL), cache 'no-store',
//   AbortSignal.timeout(wakeProbeTimeoutMs), no authorization, no session).
//   Every other declaration is byte for byte the main one (AC 1, 2).
// - apps/web/app/api-reachability.ts (pure; no 'use client'/'use server', no
//   api-client, next/* or Supabase import) exports allUnavailable, someFailed,
//   wakeBudgetMs (90_000), maxWakeRefreshes (3), nextWakeDelay, wakeInit and
//   wakeReducer with phases checking | waiting | refreshing | gaveUp and the
//   events result (up | down | notConfigured), tick, refreshDone, retry (AC 3).
// - apps/web/app/dashboard/actions.ts adds `wakeApiAction()` (AC 4).
//
// Round 2 (review): the reducer ignores a result outside "checking" or from
// an earlier round, and an `expire` event (wakeDeadlineMs) ends a round whose
// call never settles; wakeLoadFailed names the "server answered, page did not
// load" give-up, with two more strings (loadFailedTitle, loadFailedBody).
// wakeApiAction probes only for a signed-in caller and shares one probe and
// its answer for 2 s per server instance. The busy buttons get a quiet style,
// and the given-up panel leaves the grid for a plain block.
// - apps/web/app/dashboard/page.tsx renders <DashboardWaking locale /> when all
//   nine reads are 'unavailable', otherwise <DashboardView retry={someFailed(…)}>
//   (AC 5).
// - apps/web/app/dashboard/dashboard-waking.tsx ('use client') exports
//   DashboardWaking({ locale }) (AC 6, 7).
// - apps/web/app/dashboard/retry-button.tsx ('use client'): the partial-failure
//   button (AC 9). DashboardView takes an optional `retry` prop.
// - dashboardText gains wakingTitle, wakingBody, wakingAction, gaveUpTitle,
//   gaveUpBody, gaveUpAction, partialNotice, retryAction (AC 8).
// - styles.css gains one section at EOF whose first line starts
//   "/* Dashboard refinements (#179)" (AC 11-16, 18).
// Class names read: page-content, dashboard-page, dashboard-grid,
// dashboard-hero, is-muted, dashboard-waking, dashboard-placeholder,
// dashboard-placeholder-hero, dashboard-pill, dashboard-pill-primary,
// dashboard-pill-outlined, dashboard-release, ui-banner, ui-tone-warning,
// ui-banner-action.
//
// Q1 (two columns between 720 and 1099px): the owner answered yes; the
// round-1 build adds the "AC14 (Q1)" tests at the end. The browser checks (AC 12 H, 14 H, 16 H, 17,
// 19 H, 20, 23, 24) belong to the screenshot harness.

// --- Harness -----------------------------------------------------------------

// As dashboard-view.test.ts: React global for classic JSX under tsx, and
// @elzero/ui resolved to its built entry.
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

// The Supabase server module and the cookie-backed preferences are stubbed,
// as in admin-analytics-restyle.test.ts. `supabaseCalls` counts every touch of
// the Supabase client, so the probe can be shown never to read the session.
type Locale = 'en' | 'ar';
const state: { locale: Locale; signedIn: boolean; supabaseCalls: number } = {
  locale: 'en',
  signedIn: true,
  supabaseCalls: 0,
};
const sessionValue = 'session-value-179';
const cache = createRequire(import.meta.url).cache;
const stub = (path: string, exports: Record<string, unknown>) => {
  const filename = fileURLToPath(new URL(path, import.meta.url));
  cache[filename] = { id: filename, filename, loaded: true, exports } as never;
};
stub('./supabase-server.ts', {
  createSupabaseServerClient: async () => {
    state.supabaseCalls += 1;
    return {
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
    };
  },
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
const sha = (text: string) => createHash('sha256').update(text).digest('hex');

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
/** Server components may be async: resolve them before rendering. */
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
/** Every element carrying the whole class name `name`. */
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
  [
    ...html
      .replace(/<dialog\b[\s\S]*?<\/dialog>/g, '')
      .matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/g),
  ].map((m) => textOf(m[1]!));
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
      : /^<(?:br|hr|img|input|meta|link)\b/.test(inner.slice(at))
        ? inner.slice(at).match(/^<[^>]*>/)![0]
        : outer(inner, at);
    out.push(child);
    i = at + child.length;
  }
  return out;
}

// --- Copy (AC 8) -------------------------------------------------------------

const copy = {
  en: {
    wakingTitle: 'Connecting to the server',
    wakingBody:
      'The server may need up to a minute to start. This page will load by itself when it is ready.',
    wakingAction: 'Try now',
    gaveUpTitle: "Can't reach the server",
    gaveUpBody: 'Check your connection, then try again.',
    gaveUpAction: 'Try again',
    loadFailedTitle: "The dashboard couldn't load",
    loadFailedBody:
      'The server answered, but the dashboard could not be loaded. Try again in a moment.',
    partialNotice: 'Some sections could not be loaded.',
    retryAction: 'Try again',
  },
  ar: {
    wakingTitle: 'جارٍ الاتصال بالخادم',
    wakingBody:
      'قد يحتاج الخادم إلى دقيقة حتى يعمل. ستُحمَّل الصفحة تلقائيًا عندما يصبح جاهزًا.',
    wakingAction: 'حاول الآن',
    gaveUpTitle: 'تعذّر الوصول إلى الخادم',
    gaveUpBody: 'تحقّق من اتصالك ثم حاول مرة أخرى.',
    gaveUpAction: 'حاول مرة أخرى',
    loadFailedTitle: 'تعذّر تحميل لوحة التحكم',
    loadFailedBody:
      'استجاب الخادم، لكن تعذّر تحميل لوحة التحكم. حاول مرة أخرى بعد قليل.',
    partialNotice: 'تعذّر تحميل بعض الأقسام.',
    retryAction: 'حاول مرة أخرى',
  },
} as const;

test('AC8: the new strings (eight, and two in round 2), exactly, in both languages', async () => {
  const text = await exported<Record<Locale, Record<string, string>>>(
    './dashboard/dashboard-copy',
    'dashboardText',
  );
  for (const locale of ['en', 'ar'] as const)
    for (const [key, value] of Object.entries(copy[locale]))
      assert.equal(text[locale][key], value, `${locale}.${key}`);
});

test('AC8: no existing dashboard string changes', async () => {
  const text = await exported<Record<Locale, Record<string, string>>>(
    './dashboard/dashboard-copy',
    'dashboardText',
  );
  const added = new Set(Object.keys(copy.en));
  const rest = (locale: Locale) =>
    Object.entries(text[locale]).filter(([key]) => !added.has(key));
  // Digest of the en and ar entries on main (db0af52), in source order.
  assert.equal(
    sha(JSON.stringify([rest('en'), rest('ar')])),
    dashboardWake.dashboardText,
  );
});

// --- Probe (AC 1, 2) ---------------------------------------------------------

type Call = { url: string; init: RequestInit };
const realFetch = globalThis.fetch;
const realTimeout = AbortSignal.timeout;
async function withFetch<T>(
  respond: (call: Call) => Response | Promise<Response>,
  run: () => Promise<T>,
  // null: no API URL (an explicit undefined would take the default).
  base: string | null = 'http://api.test',
): Promise<{ result: T; calls: Call[]; timeouts: number[] }> {
  const calls: Call[] = [];
  const timeouts: number[] = [];
  globalThis.fetch = ((url: string | URL, init: RequestInit = {}) => {
    const call = { url: String(url), init };
    calls.push(call);
    return respond(call);
  }) as typeof fetch;
  AbortSignal.timeout = (ms: number) => {
    timeouts.push(ms);
    return realTimeout.call(AbortSignal, ms);
  };
  const before = process.env.NEXT_PUBLIC_API_URL;
  if (base === null) delete process.env.NEXT_PUBLIC_API_URL;
  else process.env.NEXT_PUBLIC_API_URL = base;
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://supabase.test';
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'publishable-test';
  state.supabaseCalls = 0;
  try {
    return { result: await run(), calls, timeouts };
  } finally {
    globalThis.fetch = realFetch;
    AbortSignal.timeout = realTimeout;
    if (before === undefined) delete process.env.NEXT_PUBLIC_API_URL;
    else process.env.NEXT_PUBLIC_API_URL = before;
  }
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const headerNames = (init: RequestInit) =>
  [...new Headers(init.headers ?? {}).keys()].map((name) => name.toLowerCase());

test('AC1: probeApi is "notConfigured" without an API URL and fetches nothing', async () => {
  const probeApi = await exported<() => Promise<string>>(
    './api-client',
    'probeApi',
  );
  const { result, calls } = await withFetch(
    () => json(200, { status: 'ok' }),
    () => probeApi(),
    null,
  );
  assert.equal(result, 'notConfigured');
  assert.equal(calls.length, 0);
  assert.equal(state.supabaseCalls, 0);
});

test('AC1: probeApi makes one unauthenticated GET /health with no-store and an 8s timeout', async () => {
  const probeApi = await exported<() => Promise<string>>(
    './api-client',
    'probeApi',
  );
  const { result, calls, timeouts } = await withFetch(
    () => json(200, { status: 'ok' }),
    () => probeApi(),
    'http://api.test/base/',
  );
  assert.equal(result, 'up');
  assert.equal(calls.length, 1, 'exactly one fetch');
  const [call] = calls;
  assert.equal(call!.url, 'http://api.test/health');
  assert.equal(call!.init.method ?? 'GET', 'GET');
  assert.equal(call!.init.cache, 'no-store');
  assert.ok(call!.init.signal instanceof AbortSignal, 'a timeout signal');
  assert.deepEqual(timeouts, [8000]);
  assert.ok(!headerNames(call!.init).includes('authorization'), 'no bearer');
  assert.equal(call!.init.body, undefined);
  assert.equal(state.supabaseCalls, 0, 'never reads the Supabase session');
});

test('AC1: every failure is "down" and probeApi never throws', async () => {
  const probeApi = await exported<() => Promise<string>>(
    './api-client',
    'probeApi',
  );
  const cases: [string, (call: Call) => Response | Promise<Response>][] = [
    ['200 with another body', () => json(200, { status: 'starting' })],
    ['200 with an empty object', () => json(200, {})],
    ['503', () => json(503, { status: 'ok' })],
    ['500', () => json(500, { status: 'ok' })],
    ['201', () => json(201, { status: 'ok' })],
    ['401', () => json(401, { status: 'ok' })],
    [
      'unparsable body',
      () => new Response('<html>waking</html>', { status: 200 }),
    ],
    [
      'network error',
      async () => {
        throw new TypeError('fetch failed');
      },
    ],
    [
      'timeout',
      async () => {
        throw new DOMException('The operation timed out.', 'TimeoutError');
      },
    ],
    [
      'synchronous throw',
      () => {
        throw new TypeError('boom');
      },
    ],
  ];
  for (const [name, respond] of cases) {
    const { result, calls } = await withFetch(respond, () => probeApi());
    assert.equal(result, 'down', name);
    assert.equal(calls.length, 1, `${name}: one fetch`);
    assert.equal(state.supabaseCalls, 0, `${name}: no session read`);
  }
  const invalid = await withFetch(
    () => json(200, { status: 'ok' }),
    () => probeApi(),
    'not a url',
  );
  assert.equal(invalid.result, 'down', 'invalid URL');
  assert.equal(state.supabaseCalls, 0);
});

test('AC1 and AC2: the probe constant, and the read and admin timeouts stay 3000 and 10000', () => {
  const client = read('./api-client.ts');
  assert.match(client, /^const wakeProbeTimeoutMs = 8000;$/m);
  assert.match(client, /^const timeoutMs = 3000;$/m);
  assert.match(client, /^const adminWriteTimeoutMs = 10000;$/m);
  const at = client.search(/^export async function probeApi\(\)/m);
  assert.ok(at >= 0, 'export async function probeApi()');
  const body = client.slice(at, client.indexOf('\n}\n', at) + 2);
  assert.match(body, /AbortSignal\.timeout\(wakeProbeTimeoutMs\)/);
  assert.match(body, /healthResponseSchema/);
  assert.match(body, /new URL\('\/health',/);
  assert.doesNotMatch(
    body,
    /sessionToken|createSupabaseServerClient|authorization|Bearer/,
  );
  assert.doesNotMatch(body, /console\./, 'logs nothing');
});

// Top-level declarations of api-client.ts, each from its first line to the
// next declaration, with trailing blank and top-level comment lines dropped.
function declarations(source: string) {
  const lines = source.split('\n');
  const start =
    /^(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function\*?|const|let|var|type|interface|class|enum)\s+([A-Za-z_$][\w$]*)/;
  const marks: [number, string][] = [];
  lines.forEach((line, i) => {
    const m = start.exec(line);
    if (m) marks.push([i, m[1]!]);
  });
  const out = new Map<string, string>();
  marks.forEach(([i, name], k) => {
    const end = k + 1 < marks.length ? marks[k + 1]![0] : lines.length;
    const body = lines.slice(i, end);
    while (
      body.length &&
      (/^\s*$/.test(body.at(-1)!) || /^(\/\/|\/\*| \*)/.test(body.at(-1)!))
    )
      body.pop();
    let key = name;
    for (let n = 2; out.has(key); n += 1) key = `${name}#${n}`;
    out.set(key, sha(body.join('\n')));
  });
  return out;
}
function imports(source: string) {
  const pairs: string[] = [];
  for (const m of source.matchAll(
    /^import\s+(type\s+)?\{([^}]*)\}\s*from\s*'([^']+)';/gm,
  ))
    for (const name of m[2]!.split(','))
      if (name.trim())
        pairs.push(
          `${m[3]}:${m[1] ? 'type ' : ''}${name.trim().replace(/\s+/g, ' ')}`,
        );
  for (const m of source.matchAll(/^import\s+(\w+)\s+from\s*'([^']+)';/gm))
    pairs.push(`${m[2]}:default ${m[1]}`);
  return pairs.sort();
}

test('AC2: api-client.ts changes only by wakeProbeTimeoutMs, probeApi and the healthResponseSchema import', () => {
  const source = read('./api-client.ts');
  // #84c Part B widens studyRequest's method to PUT (the week plan) and
  // changes nothing else in it, so the check reads it as on main.
  const widened =
    "  init: {\n    method: 'GET' | 'POST' | 'PATCH' | 'PUT';\n    key?: string;\n    body?: object;\n  },";
  assert.equal(source.split(widened).length - 1, 1, 'studyRequest takes PUT');
  const client = source.replace(
    widened,
    "  init: { method: 'GET' | 'POST' | 'PATCH'; key?: string; body?: object },",
  );
  const decls = declarations(client);
  assert.ok(decls.has('probeApi'), 'probeApi is declared');
  assert.ok(decls.has('wakeProbeTimeoutMs'), 'wakeProbeTimeoutMs is declared');
  decls.delete('probeApi');
  decls.delete('wakeProbeTimeoutMs');
  // #81b Part B adds the lesson completion write and its two types.
  for (const name of [
    'recordLessonCompletion',
    'LessonCompletionError',
    'LessonCompletionResult',
  ]) {
    assert.ok(decls.has(name), `${name} is declared`);
    decls.delete(name);
  }
  // admin-unpublish adds removeContentVersion (withdraw or discard).
  assert.ok(decls.has('removeContentVersion'), 'removeContentVersion');
  decls.delete('removeContentVersion');
  // #84c Part B adds the planner reads and writes and their two parsers.
  // #123 Part B adds the five friend challenge calls and their path helper;
  // #124 Part B adds the showcase and moderation functions and their types;
  // issue 117 (117b) adds the placement practical calls and their types.
  for (const name of [
    'getWeek',
    'getReviewSchedule',
    'getMilestones',
    'saveWeekPlan',
    'saveReview',
    'parseWeek',
    'parseReviewItem',
    'challengePath',
    'getFriendChallenges',
    'sendFriendChallenge',
    'acceptFriendChallenge',
    'declineFriendChallenge',
    'cancelFriendChallenge',
    'showcasePageSize',
    'getShowcase',
    'getMyShowcase',
    'publishShowcase',
    'unpublishShowcase',
    'reportShowcaseEntry',
    'ModerationError',
    'ModerationResult',
    'moderationCodes',
    'moderationRequest',
    'withModerationId',
    'moderationPageSize',
    'getModerationQueue',
    'moderateReport',
    'getModerationHolds',
    'restoreEntry',
    'liftSuspension',
    'getPlacementPractical',
    'PlacementPracticalSubmitError',
    'PlacementPracticalSubmitResult',
    'submitPlacementPractical',
    'getPlacementReviews',
    'getPlacementReview',
    'claimPlacementReview',
    'releasePlacementReview',
    'finalizePlacementReview',
  ]) {
    assert.ok(decls.has(name), `${name} is declared`);
    decls.delete(name);
  }
  // 183d: contentAdminRequest gains a read and a write overload, and reads
  // answer AdminReadError (AdminResult and contentAdminRequest change too:
  // the digest below is re-taken).
  for (const name of [
    'AdminReadError',
    'contentAdminRequest#2',
    'contentAdminRequest#3',
  ]) {
    assert.ok(decls.has(name), `${name} is declared`);
    decls.delete(name);
  }
  const entries = [...decls].sort(([a], [b]) => a.localeCompare(b));
  // Every other declaration as on main (db0af52): 141 of them.
  assert.equal(entries.length, 141, 'no declaration added or removed');
  assert.equal(
    sha(JSON.stringify(entries)),
    // re-taken for #123 (friend challenges web) and #124: CommunityError and
    // communityCodes gain the challenge and showcase codes.
    dashboardWake.apiClientDeclarations,
    'every other declaration is byte for byte the main one',
  );
  const names = imports(client).filter(
    (pair) =>
      ![
        '@elzero/shared:healthResponseSchema',
        '@elzero/shared:lessonProgressResponseSchema',
        '@elzero/shared:type LessonProgressResponse',
        // #84c Part B.
        '@elzero/shared:milestonesResponseSchema',
        '@elzero/shared:reviewItemResponseSchema',
        '@elzero/shared:reviewScheduleResponseSchema',
        '@elzero/shared:weekResponseSchema',
        '@elzero/shared:type ReviewAction',
        // #123 Part B.
        '@elzero/shared:friendChallengeCreatedSchema',
        '@elzero/shared:friendChallengesResponseSchema',
        '@elzero/shared:type FriendChallengesResponse',
        // #124 Part B
        '@elzero/shared:showcaseListResponseSchema',
        '@elzero/shared:showcaseMineResponseSchema',
        '@elzero/shared:showcasePublishResponseSchema',
        '@elzero/shared:type ShowcaseListResponse',
        '@elzero/shared:type ShowcaseMineResponse',
        '@elzero/shared:moderationActionResponseSchema',
        '@elzero/shared:moderationHoldsResponseSchema',
        '@elzero/shared:moderationQueueResponseSchema',
        '@elzero/shared:type ModerationAction',
        '@elzero/shared:type ModerationHoldsResponse',
        '@elzero/shared:type ModerationQueueResponse',
        // Issue 117 (117b)
        '@elzero/shared:placementPracticalResponseSchema',
        '@elzero/shared:placementPracticalSubmitResponseSchema',
        '@elzero/shared:placementReviewDetailSchema',
        '@elzero/shared:placementReviewQueueSchema',
        '@elzero/shared:placementReviewStateResponseSchema',
        '@elzero/shared:placementReviewVerdictResponseSchema',
        '@elzero/shared:type PlacementPracticalResponse',
        '@elzero/shared:type PlacementPracticalSubmit',
        '@elzero/shared:type PlacementReviewDetail',
        '@elzero/shared:type PlacementReviewFinalize',
        '@elzero/shared:type PlacementReviewQueue',
      ].includes(pair),
  );
  assert.equal(
    sha(JSON.stringify(names)),
    dashboardWake.apiClientImports,
    'imports as on main, plus healthResponseSchema',
  );
});

// --- Pure helpers (AC 3) -------------------------------------------------------

type Phase = 'checking' | 'waiting' | 'refreshing' | 'gaveUp';
type WakeState = {
  phase: Phase;
  attempt: number;
  refreshes: number;
  refreshed: number;
  startedAt: number;
};
type Reach = {
  allUnavailable: (results: unknown[]) => boolean;
  someFailed: (results: unknown[]) => boolean;
  wakeBudgetMs: number;
  maxWakeRefreshes: number;
  nextWakeDelay: (attempt: number) => number;
  wakeInit: (now: number) => WakeState;
  wakeReducer: (state: WakeState, event: Record<string, unknown>) => WakeState;
  wakeDeadlineMs: number;
  wakeLoadFailed: (state: WakeState) => boolean;
  wakeRetryChoice: (
    state: WakeState,
    callUnsettled: boolean,
  ) => 'none' | 'retry' | 'reload';
  wakeSignedOutReload: (
    state: WakeState,
    round: number,
    reloadedRound: number | null,
  ) => boolean;
};
const REACH = './api-reachability';
async function reach(): Promise<Reach> {
  const mod = await load(REACH);
  for (const name of [
    'allUnavailable',
    'someFailed',
    'nextWakeDelay',
    'wakeInit',
    'wakeReducer',
    'wakeLoadFailed',
    'wakeRetryChoice',
    'wakeSignedOutReload',
  ])
    assert.equal(typeof mod[name], 'function', `${REACH} exports ${name}`);
  return mod as unknown as Reach;
}
const okResult = { ok: true, data: {} };
const fail = (error: string) => ({ ok: false, error });

test('AC3: api-reachability.ts is a plain module with no client, server, next or Supabase import', () => {
  const source = read('./api-reachability.ts');
  assert.doesNotMatch(source, /^\s*['"]use (client|server)['"]/m);
  const from = [
    ...source.matchAll(/\bfrom\s*'([^']+)'|\bimport\(\s*'([^']+)'/g),
  ].map((m) => m[1] ?? m[2]);
  for (const spec of from)
    assert.doesNotMatch(
      spec!,
      /api-client|^next(\/|$)|supabase|server-preferences/,
      spec,
    );
  assert.doesNotMatch(source, /\bfetch\(|process\.env|Date\.now\(|setTimeout/);
});

test('AC3: allUnavailable is true only for a non-empty list of unavailable results', async () => {
  const { allUnavailable } = await reach();
  assert.equal(allUnavailable([]), false);
  assert.equal(allUnavailable([fail('unavailable')]), true);
  assert.equal(
    allUnavailable(Array.from({ length: 9 }, () => fail('unavailable'))),
    true,
  );
  assert.equal(
    allUnavailable([fail('unavailable'), fail('unavailable'), okResult]),
    false,
  );
  for (const error of ['unauthenticated', 'failed', 'invalid', 'not_found'])
    assert.equal(
      allUnavailable([fail('unavailable'), fail(error)]),
      false,
      error,
    );
  assert.equal(allUnavailable([okResult]), false);
});

test('AC3: someFailed is true for any failure other than unauthenticated', async () => {
  const { someFailed } = await reach();
  assert.equal(someFailed([]), false);
  assert.equal(someFailed([okResult, okResult]), false);
  assert.equal(someFailed([fail('unauthenticated'), okResult]), false);
  assert.equal(
    someFailed([fail('unauthenticated'), fail('unauthenticated')]),
    false,
  );
  for (const error of ['unavailable', 'failed', 'invalid', 'not_found'])
    assert.equal(
      someFailed([okResult, fail('unauthenticated'), fail(error)]),
      true,
      error,
    );
});

test('AC3: the wake budget, refresh cap and probe delays', async () => {
  const r = await reach();
  assert.equal(r.wakeBudgetMs, 90_000);
  assert.equal(r.maxWakeRefreshes, 3);
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5, 10, 100].map(r.nextWakeDelay),
    [0, 2000, 3000, 5000, 5000, 5000, 5000, 5000],
  );
});

const frozen = (value: WakeState) => Object.freeze({ ...value });
// `refreshed` (finished refreshes) defaults to every asked refresh, less the
// one still running while refreshing.
const at = (
  phase: Phase,
  attempt = 0,
  refreshes = 0,
  startedAt = 1_000,
  refreshed = phase === 'refreshing' ? Math.max(0, refreshes - 1) : refreshes,
): WakeState => ({ phase, attempt, refreshes, refreshed, startedAt });

test('AC3: wakeInit starts checking with no attempts and no refreshes', async () => {
  const { wakeInit } = await reach();
  assert.deepEqual(wakeInit(1234), {
    phase: 'checking',
    attempt: 0,
    refreshes: 0,
    refreshed: 0,
    startedAt: 1234,
  });
});

test('AC3: wakeReducer, every transition (and the input is never mutated)', async () => {
  const { wakeReducer, wakeInit } = await reach();
  const step = (s: WakeState, event: Record<string, unknown>) =>
    wakeReducer(frozen(s), event);
  const rows: [string, WakeState, Record<string, unknown>, WakeState][] = [
    // result up: refresh while refreshes < 3, else give up.
    [
      'up, 0 refreshes',
      at('checking', 2, 0),
      { type: 'result', result: 'up' },
      at('refreshing', 2, 1),
    ],
    [
      'up, 2 refreshes',
      at('checking', 4, 2),
      { type: 'result', result: 'up' },
      at('refreshing', 4, 3),
    ],
    [
      'up, 3 refreshes',
      at('checking', 5, 3),
      { type: 'result', result: 'up' },
      at('gaveUp', 5, 3),
    ],
    // result down: attempt + 1, then wait unless the next delay passes the budget.
    [
      'down, first',
      at('checking', 0, 0, 1_000),
      { type: 'result', result: 'down', now: 1_500 },
      at('waiting', 1, 0, 1_000),
    ],
    [
      'down, later',
      at('checking', 3, 1, 1_000),
      { type: 'result', result: 'down', now: 40_000 },
      at('waiting', 4, 1, 1_000),
    ],
    // Budget edge: 88_000 + nextWakeDelay(1) = 90_000 exactly is still allowed.
    [
      'down, exactly at budget',
      at('checking', 0, 0, 0),
      { type: 'result', result: 'down', now: 88_000 },
      at('waiting', 1, 0, 0),
    ],
    [
      'down, 1 ms over budget',
      at('checking', 0, 0, 0),
      { type: 'result', result: 'down', now: 88_001 },
      at('gaveUp', 1, 0, 0),
    ],
    [
      'down, exactly at budget (5s delay)',
      at('checking', 5, 0, 0),
      { type: 'result', result: 'down', now: 85_000 },
      at('waiting', 6, 0, 0),
    ],
    [
      'down, 1 ms over budget (5s delay)',
      at('checking', 5, 0, 0),
      { type: 'result', result: 'down', now: 85_001 },
      at('gaveUp', 6, 0, 0),
    ],
    // notConfigured: give up at once.
    [
      'notConfigured',
      at('checking', 0, 0),
      { type: 'result', result: 'notConfigured' },
      at('gaveUp', 0, 0),
    ],
    // tick: only waiting moves on.
    [
      'tick waiting',
      at('waiting', 2, 1),
      { type: 'tick' },
      at('checking', 2, 1),
    ],
    [
      'tick checking',
      at('checking', 2, 1),
      { type: 'tick' },
      at('checking', 2, 1),
    ],
    [
      'tick refreshing',
      at('refreshing', 2, 1),
      { type: 'tick' },
      at('refreshing', 2, 1),
    ],
    ['tick gaveUp', at('gaveUp', 2, 1), { type: 'tick' }, at('gaveUp', 2, 1)],
    // refreshDone: the page is still here after a refresh.
    [
      'refreshDone in budget',
      at('refreshing', 2, 1, 1_000),
      { type: 'refreshDone', now: 20_000 },
      at('waiting', 3, 1, 1_000),
    ],
    [
      'refreshDone, budget spent',
      at('refreshing', 2, 1, 1_000),
      { type: 'refreshDone', now: 200_000 },
      at('gaveUp', 2, 1, 1_000),
    ],
    // retry.
    [
      'retry waiting',
      at('waiting', 3, 1),
      { type: 'retry', now: 50_000 },
      at('checking', 3, 1),
    ],
    [
      'retry checking',
      at('checking', 3, 1),
      { type: 'retry', now: 50_000 },
      at('checking', 3, 1),
    ],
    [
      'retry refreshing',
      at('refreshing', 3, 1),
      { type: 'retry', now: 50_000 },
      at('refreshing', 3, 1),
    ],
  ];
  for (const [name, before, event, after] of rows) {
    const got = step(before, event);
    if (name === 'refreshDone, budget spent') {
      // Only the phase is pinned when the budget is spent after a refresh.
      assert.equal(got.phase, 'gaveUp', name);
      assert.equal(got.startedAt, before.startedAt, name);
      assert.equal(got.refreshes, before.refreshes, name);
      continue;
    }
    assert.deepEqual(got, after, name);
  }
  assert.deepEqual(
    step(at('gaveUp', 7, 3, 1_000), { type: 'retry', now: 99_000 }),
    wakeInit(99_000),
    'retry from gaveUp starts over',
  );
});

test('AC3 and AC7: a server that never answers gets at most 20 probes before the panel gives up', async () => {
  const { wakeInit, wakeReducer, nextWakeDelay, wakeBudgetMs } = await reach();
  // Instant "down" answers are the worst case for the probe count.
  let now = 0;
  let s = wakeInit(now);
  let probes = 0;
  for (let guard = 0; guard < 1000 && s.phase !== 'gaveUp'; guard += 1) {
    if (s.phase === 'checking') {
      probes += 1;
      s = wakeReducer(s, { type: 'result', result: 'down', now });
    } else if (s.phase === 'waiting') {
      now += nextWakeDelay(s.attempt);
      s = wakeReducer(s, { type: 'tick' });
    } else assert.fail(`unexpected phase ${s.phase}`);
  }
  assert.equal(s.phase, 'gaveUp');
  assert.ok(probes <= 20, `${probes} probes`);
  assert.ok(probes >= 10, `${probes} probes: it keeps trying`);
  assert.ok(now <= wakeBudgetMs, 'gives up within the budget');
  // Probes that each take the full 8s timeout give up within ~95s.
  now = 0;
  s = wakeInit(now);
  probes = 0;
  for (let guard = 0; guard < 1000 && s.phase !== 'gaveUp'; guard += 1) {
    if (s.phase === 'checking') {
      probes += 1;
      now += 8000;
      s = wakeReducer(s, { type: 'result', result: 'down', now });
    } else {
      now += nextWakeDelay(s.attempt);
      s = wakeReducer(s, { type: 'tick' });
    }
  }
  assert.equal(s.phase, 'gaveUp');
  assert.ok(now <= 95_000, `gave up at ${now}ms`);
});

test('AC3 and AC7: a server that answers "up" every time stops after three refreshes', async () => {
  const { wakeInit, wakeReducer } = await reach();
  let now = 0;
  let s = wakeInit(now);
  let refreshes = 0;
  for (let guard = 0; guard < 100 && s.phase !== 'gaveUp'; guard += 1) {
    if (s.phase === 'checking') {
      s = wakeReducer(s, { type: 'result', result: 'up' });
    } else if (s.phase === 'refreshing') {
      refreshes += 1;
      now += 1000;
      s = wakeReducer(s, { type: 'refreshDone', now });
    } else s = wakeReducer(s, { type: 'tick' });
  }
  assert.equal(s.phase, 'gaveUp');
  assert.equal(refreshes, 3);
});

test('AC3 (round 2): a result counts only while checking, and only for its own round', async () => {
  const { wakeReducer } = await reach();
  const step = (st: WakeState, event: Record<string, unknown>) =>
    wakeReducer(frozen(st), event);
  for (const phase of ['waiting', 'refreshing', 'gaveUp'] as const)
    for (const event of [
      { type: 'result', result: 'up' },
      { type: 'result', result: 'down', now: 2_000 },
      { type: 'result', result: 'notConfigured' },
    ])
      assert.deepEqual(
        step(at(phase, 2, 1), event),
        at(phase, 2, 1),
        `${phase}: ${String(event.result)} is ignored`,
      );
  // An answer for an earlier round (another startedAt) changes nothing.
  assert.deepEqual(
    step(at('checking', 0, 0, 5_000), {
      type: 'result',
      result: 'up',
      round: 1_000,
    }),
    at('checking', 0, 0, 5_000),
  );
  assert.deepEqual(
    step(at('checking', 0, 0, 5_000), {
      type: 'result',
      result: 'down',
      now: 6_000,
      round: 1_000,
    }),
    at('checking', 0, 0, 5_000),
  );
  // Its own round counts as before.
  assert.deepEqual(
    step(at('checking', 0, 0, 5_000), {
      type: 'result',
      result: 'down',
      now: 6_000,
      round: 5_000,
    }),
    at('waiting', 1, 0, 5_000),
  );
  assert.deepEqual(
    step(at('checking', 0, 0, 5_000), {
      type: 'result',
      result: 'up',
      round: 5_000,
    }),
    at('refreshing', 0, 1, 5_000),
  );
});

test('AC3 (round 2): the deadline ends its own round in any phase, and nothing else', async () => {
  const { wakeReducer, wakeDeadlineMs, wakeBudgetMs } = await reach();
  assert.equal(wakeDeadlineMs, 100_000);
  assert.ok(wakeDeadlineMs > wakeBudgetMs, 'after the budget and a last probe');
  const step = (st: WakeState, event: Record<string, unknown>) =>
    wakeReducer(frozen(st), event);
  for (const phase of ['checking', 'waiting', 'refreshing'] as const)
    assert.deepEqual(
      step(at(phase, 4, 2, 1_000), { type: 'expire', round: 1_000 }),
      { ...at(phase, 4, 2, 1_000), phase: 'gaveUp' },
      `${phase} gives up`,
    );
  assert.deepEqual(
    step(at('gaveUp', 4, 2, 1_000), { type: 'expire', round: 1_000 }),
    at('gaveUp', 4, 2, 1_000),
  );
  for (const phase of ['checking', 'waiting', 'refreshing'] as const)
    assert.deepEqual(
      step(at(phase, 0, 0, 200_000), { type: 'expire', round: 1_000 }),
      at(phase, 0, 0, 200_000),
      `${phase}: an earlier round's deadline is ignored`,
    );
});

test('AC3 and AC7 (round 2): a call that never settles still gives up, and its late answer is dropped', async () => {
  const { wakeInit, wakeReducer, wakeDeadlineMs } = await reach();
  // Round 1: the first probe never settles, so only the deadline moves it.
  const first = wakeInit(0);
  let s = wakeReducer(first, { type: 'tick' });
  assert.equal(s.phase, 'checking', 'still checking: no timer runs here');
  s = wakeReducer(s, { type: 'expire', round: first.startedAt });
  assert.equal(s.phase, 'gaveUp', `"can't reach" at ${wakeDeadlineMs}ms`);
  // Try again starts round 2; round 1's answer then arrives, late.
  s = wakeReducer(s, { type: 'retry', now: wakeDeadlineMs + 5_000 });
  assert.deepEqual(s, wakeInit(wakeDeadlineMs + 5_000));
  for (const late of [
    { type: 'result', result: 'up', round: first.startedAt },
    { type: 'result', result: 'down', now: 1, round: first.startedAt },
    { type: 'expire', round: first.startedAt },
  ])
    assert.deepEqual(wakeReducer(s, late), s, `late ${late.type} from round 1`);
  // Round 2's own probe still counts.
  s = wakeReducer(s, { type: 'result', result: 'up', round: s.startedAt });
  assert.equal(s.phase, 'refreshing');
});

test('AC3 (round 2): wakeLoadFailed is a give-up after every allowed refresh', async () => {
  const { wakeLoadFailed, maxWakeRefreshes } = await reach();
  assert.equal(wakeLoadFailed(at('gaveUp', 5, maxWakeRefreshes)), true);
  for (const refreshes of [0, 1, 2])
    assert.equal(wakeLoadFailed(at('gaveUp', 5, refreshes)), false);
  for (const phase of ['checking', 'waiting', 'refreshing'] as const)
    assert.equal(wakeLoadFailed(at(phase, 5, maxWakeRefreshes)), false);
});

test('AC3 (round 3): finished refreshes are counted apart from asked ones, also after the deadline', async () => {
  const { wakeInit, wakeReducer, wakeLoadFailed, maxWakeRefreshes } =
    await reach();
  const step = (st: WakeState, event: Record<string, unknown>) =>
    wakeReducer(frozen(st), event);
  // Two refreshes finished, the third is asked for and still running.
  let s = at('checking', 4, 2, 0, 2);
  s = step(s, { type: 'result', result: 'up', round: 0 });
  assert.deepEqual(s, at('refreshing', 4, 3, 0, 2));
  // The deadline ends the round mid-refresh: "can't reach", not "couldn't
  // load", since the third refresh has not finished.
  s = step(s, { type: 'expire', round: 0 });
  assert.equal(s.phase, 'gaveUp');
  assert.equal(s.refreshes, maxWakeRefreshes);
  assert.equal(s.refreshed, 2);
  assert.equal(wakeLoadFailed(s), false, 'a running refresh is no failure');
  // The third refresh then finishes with the page still waking.
  s = step(s, { type: 'refreshDone', now: 120_000, round: 0 });
  assert.deepEqual(s, at('gaveUp', 4, 3, 0, 3));
  assert.equal(wakeLoadFailed(s), true, 'every allowed refresh finished');
  // Nothing more to finish: a stray refreshDone changes nothing.
  assert.deepEqual(step(s, { type: 'refreshDone', now: 1, round: 0 }), s);
  // A refreshDone from another round changes nothing.
  const other = at('gaveUp', 4, 3, 0, 2);
  assert.deepEqual(
    step(other, { type: 'refreshDone', now: 1, round: 5_000 }),
    other,
  );
  // Outside refreshing and gaveUp there is no refresh to finish.
  for (const phase of ['checking', 'waiting'] as const)
    assert.deepEqual(
      step(at(phase, 1, 1, 0, 1), { type: 'refreshDone', now: 1 }),
      at(phase, 1, 1, 0, 1),
    );
  // Retry starts a round with nothing asked and nothing finished.
  assert.deepEqual(step(s, { type: 'retry', now: 200_000 }), wakeInit(200_000));
  // The normal path: three refreshes that each finish, then "up" gives up
  // with all three finished.
  let n = wakeInit(0);
  for (let guard = 0; guard < 100 && n.phase !== 'gaveUp'; guard += 1)
    n =
      n.phase === 'checking'
        ? wakeReducer(n, { type: 'result', result: 'up', round: 0 })
        : n.phase === 'refreshing'
          ? wakeReducer(n, { type: 'refreshDone', now: 1_000, round: 0 })
          : wakeReducer(n, { type: 'tick' });
  assert.equal(n.refreshes, 3);
  assert.equal(n.refreshed, 3);
  assert.equal(wakeLoadFailed(n), true);
});

test('AC3 (round 3): the button retries, waits, or reloads when a given-up round left a call unsettled', async () => {
  const { wakeRetryChoice } = await reach();
  for (const unsettled of [false, true]) {
    assert.equal(wakeRetryChoice(at('checking'), unsettled), 'none');
    assert.equal(wakeRetryChoice(at('refreshing', 0, 1), unsettled), 'none');
    assert.equal(wakeRetryChoice(at('waiting', 1), unsettled), 'retry');
  }
  assert.equal(wakeRetryChoice(at('gaveUp', 5), false), 'retry');
  assert.equal(wakeRetryChoice(at('gaveUp', 5), true), 'reload');
});

test('AC3 (round 4): a signed-out answer reloads only for the round still checking, once', async () => {
  const { wakeInit, wakeReducer, wakeSignedOutReload } = await reach();
  const s = wakeInit(0);
  assert.equal(wakeSignedOutReload(s, 0, null), true, 'the current round');
  assert.equal(wakeSignedOutReload(s, 0, 0), false, 'once per round');
  // After the deadline: the round has given up, so a late answer reloads
  // nothing.
  const expired = wakeReducer(s, { type: 'expire', round: 0 });
  assert.equal(expired.phase, 'gaveUp');
  assert.equal(
    wakeSignedOutReload(expired, 0, null),
    false,
    'after the deadline',
  );
  // Try again: an answer from the earlier round reloads nothing, the new
  // round's own answer still does.
  const next = wakeReducer(expired, { type: 'retry', now: 200_000 });
  assert.equal(wakeSignedOutReload(next, 0, null), false, 'an earlier round');
  assert.equal(wakeSignedOutReload(next, 200_000, 0), true, 'the new round');
  // Outside checking, nothing reloads.
  for (const phase of ['waiting', 'refreshing', 'gaveUp'] as const)
    assert.equal(wakeSignedOutReload(at(phase), 0, null), false, phase);
});

// --- Server action (AC 4) -------------------------------------------------------

// The action shares its probe for 2 s, so the clock is faked: each step
// moves it well past the window unless a test means to stay inside it.
const realNow = Date.now;
let clock = 1_000_000;
async function withClock<T>(run: () => Promise<T>): Promise<T> {
  Date.now = () => clock;
  try {
    return await run();
  } finally {
    Date.now = realNow;
  }
}
const later = () => {
  clock += 10_000;
};

test('AC4: wakeApiAction returns probeApi(), ignores its arguments and sends no session', async () => {
  const wake = await exported<(...args: unknown[]) => Promise<string>>(
    './dashboard/actions',
    'wakeApiAction',
  );
  await withClock(async () => {
    later();
    const up = await withFetch(
      () => json(200, { status: 'ok' }),
      () => wake('ignored', { authorization: 'x' }, 42),
    );
    assert.equal(up.result, 'up');
    assert.equal(up.calls.length, 1);
    assert.equal(up.calls[0]!.url, 'http://api.test/health');
    assert.ok(!headerNames(up.calls[0]!.init).includes('authorization'));
    assert.equal(state.supabaseCalls, 0, 'probeApi reads no session');
    later();
    const down = await withFetch(
      async () => {
        throw new TypeError('fetch failed');
      },
      () => wake(),
    );
    assert.equal(down.result, 'down');
    later();
    const none = await withFetch(
      () => json(200, { status: 'ok' }),
      () => wake(),
      null,
    );
    assert.equal(none.result, 'notConfigured');
    assert.equal(none.calls.length, 0);
  });
});

test('AC4 (round 3): signed out, the action answers "signedOut" and makes no probe', async () => {
  const wake = await exported<() => Promise<string>>(
    './dashboard/actions',
    'wakeApiAction',
  );
  await withClock(async () => {
    later();
    state.signedIn = false;
    try {
      const out = await withFetch(
        () => json(200, { status: 'ok' }),
        () => Promise.all([wake(), wake(), wake()]),
      );
      assert.deepEqual(out.result, ['signedOut', 'signedOut', 'signedOut']);
      assert.equal(out.calls.length, 0, 'no call to the API');
    } finally {
      state.signedIn = true;
    }
  });
});

test('AC4 (round 2): a burst shares one probe, its answer is kept 2 s, then a new probe goes', async () => {
  const wake = await exported<() => Promise<string>>(
    './dashboard/actions',
    'wakeApiAction',
  );
  await withClock(async () => {
    later();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((done) => {
      release = done;
    });
    const burst = await withFetch(
      async () => {
        await gate;
        return json(200, { status: 'ok' });
      },
      async () => {
        const answers = Array.from({ length: 6 }, () => wake());
        // Let every caller reach the shared probe before it answers.
        await new Promise((done) => setTimeout(done, 20));
        release();
        return Promise.all(answers);
      },
    );
    assert.deepEqual(burst.result, Array(6).fill('up'));
    assert.equal(burst.calls.length, 1, 'six callers, one call to the API');
    // Inside 2 s of that answer: no new call, the same answer.
    clock += 1_999;
    const kept = await withFetch(
      () => json(503, { status: 'ok' }),
      () => Promise.all([wake(), wake()]),
    );
    assert.deepEqual(kept.result, ['up', 'up']);
    assert.equal(kept.calls.length, 0, 'answered from the kept result');
    // From 2 s on, a new probe.
    clock += 1;
    const fresh = await withFetch(
      () => json(503, { status: 'ok' }),
      () => wake(),
    );
    assert.equal(fresh.result, 'down');
    assert.equal(fresh.calls.length, 1);
  });
});

test('AC4: the action is declared with no parameters, checks the sign-in first and probes only through the shared probe', () => {
  const actions = read('./dashboard/actions.ts');
  assert.match(actions, /^'use server';/);
  assert.match(
    actions,
    /import\s*\{[^}]*\bprobeApi\b[^}]*\}\s*from\s*'\.\.\/api-client'/,
  );
  assert.match(
    actions,
    /import\s*\{\s*getSignedIn\s*\}\s*from\s*'\.\.\/supabase-server'/,
  );
  // probeApi is called once in the file, inside the unexported shared probe.
  assert.equal((actions.match(/\bprobeApi\(\)/g) ?? []).length, 1);
  const shared = /\nfunction sharedProbe\(\)[^{]*\{([\s\S]*?)\n\}/.exec(
    actions,
  );
  assert.ok(shared, 'function sharedProbe() (not exported)');
  assert.match(shared[1]!, /\bprobeApi\(\)/);
  assert.match(actions, /^const wakeShareMs = 2000;$/m);
  // A function declaration or an async arrow, with no parameters (a return
  // type is allowed).
  const m =
    /export async function wakeApiAction\(\)(?:\s*:[^{]+)?\s*\{([\s\S]*?)\n\}/.exec(
      actions,
    ) ??
    /export const wakeApiAction = async \(\)(?:\s*:[^=]+)?\s*=>([\s\S]*?)(?:;\n|\n\})/.exec(
      actions,
    );
  assert.ok(m, 'export async function wakeApiAction() with no parameters');
  const body = m[1]!;
  assert.match(body, /getSignedIn\(\)/);
  assert.match(
    body,
    /if \(!\(await getSignedIn\(\)\)\) return 'signedOut' as const;/,
    'signed out is its own answer, not "down"',
  );
  assert.match(body, /return\s+sharedProbe\(\)/);
  assert.ok(
    body.indexOf('getSignedIn(') < body.indexOf('sharedProbe('),
    'the sign-in check comes before any probe',
  );
  assert.doesNotMatch(body, /cookies|sessionToken|getSession|Supabase|token/i);
});

// --- Page (AC 5) ---------------------------------------------------------------

async function renderPage(
  respond: (call: Call) => Response | Promise<Response>,
  locale: Locale = 'en',
  signedIn = true,
) {
  state.locale = locale;
  state.signedIn = signedIn;
  const { result, calls } = await withFetch(respond, async () => {
    const mod = await load('./dashboard/page');
    const page = mod.default as () => Promise<ReactNode>;
    return wrap(await expand(await page()));
  });
  state.signedIn = true;
  state.locale = 'en';
  return { html: result, calls };
}
const pathOf = (call: Call) => new URL(call.url).pathname;
const unreachable = async (): Promise<Response> => {
  throw new DOMException('The operation timed out.', 'TimeoutError');
};
const hasWaking = (html: string) => classRe('dashboard-waking').test(html);
const partialBanner = (html: string, locale: Locale = 'en') =>
  allByClass(html, 'ui-banner').filter((b) =>
    textOf(b).includes(copy[locale].partialNotice),
  );

test('AC5: every read unreachable renders the waking panel, not the dashboard', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const { html, calls } = await renderPage(unreachable, locale);
    assert.ok(hasWaking(html), `${locale}: the waking panel`);
    assert.ok(textOf(html).includes(copy[locale].wakingTitle));
    assert.ok(
      !textOf(html).includes(habitsText[locale].error),
      'no CardFailed text',
    );
    assert.equal(partialBanner(html, locale).length, 0, 'no retry banner');
    assert.doesNotMatch(html, /role="progressbar"|data-probe|<dialog/);
    assert.equal(calls.length, 9, 'the nine reads, once each');
    assert.equal(new Set(calls.map(pathOf)).size, 9);
    assert.ok(
      !calls.some((call) => pathOf(call) === '/health'),
      'no probe during the server render',
    );
  }
});

test('AC5: a 503 everywhere also counts as unreachable', async () => {
  const { html } = await renderPage(() =>
    json(503, { code: 'unavailable', message: 'unavailable', requestId: 'r' }),
  );
  assert.ok(hasWaking(html));
});

test('AC5: one reachable answer keeps the dashboard and adds the retry banner', async () => {
  // Eight reads time out and the challenges read answers 500.
  const { html, calls } = await renderPage((call) =>
    pathOf(call) === '/v1/challenges'
      ? json(500, { code: 'internal', message: 'x', requestId: 'r' })
      : unreachable(),
  );
  assert.ok(!hasWaking(html), 'not the waking panel');
  assert.ok(classRe('dashboard-grid').test(html), 'the dashboard grid');
  assert.equal(partialBanner(html).length, 1, 'one retry banner');
  assert.ok(
    textOf(html).includes(habitsText.en.error),
    'per-card warnings stay',
  );
  assert.equal(calls.length, 9);
  // Every read failed with 500: still the dashboard (not "unavailable").
  const all500 = await renderPage(() =>
    json(500, { code: 'internal', message: 'x', requestId: 'r' }),
  );
  assert.ok(!hasWaking(all500.html));
  assert.equal(partialBanner(all500.html).length, 1);
});

test('AC5: all 401 keeps the sign-in hints, with no waking panel and no banner', async () => {
  const { html } = await renderPage(() =>
    json(401, { code: 'unauthenticated', message: 'x', requestId: 'r' }),
  );
  assert.ok(!hasWaking(html));
  assert.equal(partialBanner(html).length, 0);
  assert.ok(textOf(html).includes(habitsText.en.signIn), 'sign-in hints');
});

test('AC5: a failed saved-preferences read alone shows no banner', async () => {
  const { html } = await renderPage((call) =>
    pathOf(call) === '/v1/me/preferences'
      ? unreachable()
      : json(401, { code: 'unauthenticated', message: 'x', requestId: 'r' }),
  );
  assert.ok(!hasWaking(html));
  assert.equal(partialBanner(html).length, 0);
});

test('AC5: signed out is unchanged and reads nothing', async () => {
  const { html, calls } = await renderPage(unreachable, 'en', false);
  assert.equal(calls.length, 0);
  assert.ok(!hasWaking(html));
  assert.ok(textOf(html).includes(habitsText.en.signIn));
  assert.equal(partialBanner(html).length, 0);
});

test('AC5: page.tsx wires allUnavailable over nine reads and someFailed over eight', () => {
  const page = read('./dashboard/page.tsx');
  assert.match(
    page,
    /import\s*\{[^}]*\ballUnavailable\b[^}]*\bsomeFailed\b[^}]*\}\s*from\s*'\.\.\/api-reachability'|import\s*\{[^}]*\bsomeFailed\b[^}]*\ballUnavailable\b[^}]*\}\s*from\s*'\.\.\/api-reachability'/,
  );
  assert.match(
    page,
    /import\s*\{\s*DashboardWaking\s*\}\s*from\s*'\.\/dashboard-waking'/,
  );
  assert.doesNotMatch(page, /probeApi|wakeApiAction/, 'no probe on the server');
  const names = (call: string) =>
    new RegExp(`${call}\\(\\s*\\[([^\\]]*)\\]`)
      .exec(page)?.[1]
      ?.split(',')
      .map((name) => name.trim())
      .filter(Boolean)
      .sort();
  assert.deepEqual(names('allUnavailable'), [
    'challenges',
    'noticePrefs',
    'notices',
    'plan',
    'progress',
    'review',
    'saved',
    'today',
    'week',
  ]);
  assert.deepEqual(names('someFailed'), [
    'challenges',
    'noticePrefs',
    'notices',
    'plan',
    'progress',
    'review',
    'today',
    'week',
  ]);
  assert.match(page, /<DashboardWaking\s+locale=\{locale\}\s*\/>/);
  assert.match(page, /<DashboardView\b[\s\S]*\bretry=\{/);
  assert.equal(
    (page.match(/await Promise\.all\(/g) ?? []).length,
    2,
    'preferences + signed in, then the nine reads: no second round',
  );
  assert.doesNotMatch(
    page,
    /export\s+const\s+(maxDuration|runtime|dynamic|revalidate)\b/,
    'AC25: no route segment config',
  );
});

// --- Waking panel (AC 6, 7) -------------------------------------------------------

async function renderWaking(locale: Locale) {
  const Waking = await exported<React.FC<{ locale: Locale }>>(
    './dashboard/dashboard-waking',
    'DashboardWaking',
  );
  assert.equal(typeof Waking, 'function');
  return wrap(createElement(Waking, { locale }));
}

test('AC6: the server markup is the page section, the header and a busy grid', async () => {
  const html = await renderWaking('en');
  const page = byClass(html, 'dashboard-page');
  assert.ok(page.startsWith('<section'), 'a section');
  assert.ok(classes(page).includes('page-content'));
  assert.deepEqual(h1s(html), ['Welcome — ready for your next step?']);
  assert.ok(page.indexOf('<h1') < page.indexOf('dashboard-grid'));
  const grid = byClass(html, 'dashboard-grid');
  assert.ok(grid.startsWith('<div'));
  assert.equal(attr(grid, 'aria-busy'), 'true');
  const ar = await renderWaking('ar');
  assert.deepEqual(h1s(ar), ['أهلًا بك — جاهز لخطوتك التالية؟']);
});

test('AC6: the first grid item is the muted hero panel labelled by its h2, with a polite status and "Try now"', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await renderWaking(locale);
    const items = children(byClass(html, 'dashboard-grid'));
    const panel = items[0]!;
    assert.ok(panel.startsWith('<section'), `${locale}: a section first`);
    for (const name of ['dashboard-hero', 'is-muted', 'dashboard-waking'])
      assert.ok(classes(panel).includes(name), `${locale}: .${name}`);
    const h2 = /<h2\b([^>]*)>([\s\S]*?)<\/h2>/.exec(panel);
    assert.ok(h2, 'an h2');
    assert.equal(textOf(h2[2]!), copy[locale].wakingTitle);
    const id = h2[1]!.match(/\bid="([^"]+)"/)?.[1];
    assert.ok(id, 'the h2 has an id');
    assert.equal(attr(panel, 'aria-labelledby'), id);
    const status = [...panel.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/g)].filter(
      (m) => /\brole="status"/.test(m[1]!),
    );
    assert.equal(status.length, 1, 'one status line');
    assert.match(status[0]![1]!, /\baria-live="polite"/);
    assert.equal(textOf(status[0]![2]!), copy[locale].wakingBody);
    const buttons = [
      ...panel.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g),
    ];
    assert.equal(buttons.length, 1, 'one button');
    const [, attrs, inner] = buttons[0]!;
    assert.match(attrs!, /\btype="button"/);
    const cls = attrs!.match(/\bclass="([^"]*)"/)?.[1]?.split(/\s+/) ?? [];
    assert.ok(cls.includes('dashboard-pill'), 'dashboard-pill');
    assert.ok(cls.includes('dashboard-pill-primary'), 'dashboard-pill-primary');
    assert.equal(textOf(inner!), copy[locale].wakingAction);
    // AC 7: the first probe is in flight from mount, so "Try now" is
    // aria-disabled but stays focusable.
    assert.match(attrs!, /\baria-disabled="true"/);
    assert.doesNotMatch(attrs!, /\sdisabled(=|\s|$)/);
    assert.doesNotMatch(attrs!, /\btabindex="-1"/);
  }
});

test('AC6: exactly five hidden placeholders follow the panel, and no per-card error shows', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await renderWaking(locale);
    const items = children(byClass(html, 'dashboard-grid'));
    assert.equal(items.length, 6, 'panel + 5');
    for (const item of items.slice(1)) {
      assert.ok(item.startsWith('<div'), 'a div');
      assert.ok(classes(item).includes('dashboard-placeholder'));
      assert.ok(!classes(item).includes('dashboard-placeholder-hero'));
      assert.equal(attr(item, 'aria-hidden'), 'true');
      assert.equal(textOf(item), '', 'placeholders hold no text');
    }
    assert.equal(allByClass(html, 'dashboard-placeholder').length, 5);
    assert.ok(!classRe('ui-banner').test(html), 'no Banner');
    const text = textOf(html);
    assert.ok(!text.includes(habitsText[locale].error));
    assert.ok(!text.includes(habitsText[locale].signIn));
    assert.doesNotMatch(html, /role="alert"|role="progressbar"|<dialog/);
  }
});

test('AC7: the panel drives probes through the reducer, a timer and router.refresh in a transition', () => {
  // #183: the logic moved to the shared ./server-waking.tsx.
  const source = read('./server-waking.tsx');
  assert.match(source, /^'use client';/);
  assert.match(
    source,
    /import\s*\{[^}]*\bwakeApiAction\b[^}]*\}\s*from\s*'\.\/dashboard\/actions'/,
  );
  for (const name of ['wakeInit', 'wakeReducer', 'nextWakeDelay'])
    assert.match(
      source,
      new RegExp(
        `import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from\\s*'\\./api-reachability'`,
      ),
      name,
    );
  assert.match(source, /\buseReducer\(\s*wakeReducer\b/);
  assert.match(source, /\buseRouter\(\)/);
  assert.match(source, /from\s*'next\/navigation'/);
  assert.match(source, /startTransition\(/);
  assert.match(source, /\.refresh\(\)/);
  assert.match(source, /type:\s*'refreshDone'/);
  assert.match(source, /type:\s*'tick'/);
  assert.match(source, /type:\s*'retry'/);
  assert.match(source, /type:\s*'result'/);
  assert.match(source, /setTimeout\(/);
  assert.match(source, /clearTimeout\(/, 'timers are cleared');
  assert.doesNotMatch(source, /setInterval\(/, 'no free-running timer');
  assert.match(source, /aria-disabled/);
  assert.match(source, /aria-busy/);
  for (const key of [
    'wakingTitle',
    'wakingBody',
    'wakingAction',
    'gaveUpTitle',
    'gaveUpBody',
    'gaveUpAction',
  ])
    assert.match(source, new RegExp(`\\bt\\.${key}\\b`), key);
  // #183: the dashboard wrapper passes the same keys from dashboardText.
  const wrapper = read('./dashboard/dashboard-waking.tsx');
  assert.match(wrapper, /\bdashboardText\b/);
  for (const key of [
    'wakingTitle',
    'wakingBody',
    'wakingAction',
    'gaveUpTitle',
    'gaveUpBody',
    'gaveUpAction',
    'loadFailedTitle',
    'loadFailedBody',
  ])
    assert.match(
      wrapper,
      new RegExp(`\\b${key}:\\s*(?:t|dashboardText\\[locale\\])\\.${key}\\b`),
      `wrapper ${key}`,
    );
  assert.doesNotMatch(
    source,
    /\.focus\(|autoFocus|tabIndex=\{?-1/,
    'no focus moves',
  );
  assert.doesNotMatch(
    source,
    /\bfetch\(|api-client|probeApi/,
    'only the action',
  );
  assert.doesNotMatch(
    source,
    /(?<![-\w])disabled=/,
    'never disabled, only aria-disabled',
  );
  assert.doesNotMatch(source, /console\.|localStorage|sessionStorage/);
});

test('AC7 (round 2): a deadline of its own per round, answers tagged with their round, honest give-up copy', () => {
  const source = read('./server-waking.tsx');
  for (const name of ['wakeDeadlineMs', 'wakeLoadFailed'])
    assert.match(
      source,
      new RegExp(
        `import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from\\s*'\\./api-reachability'`,
      ),
      name,
    );
  // The deadline timer runs from the round's start, outside "waiting" too,
  // and is cleared when the round changes or the panel unmounts.
  assert.match(source, /type:\s*'expire',\s*round:\s*startedAt/);
  assert.match(source, /startedAt \+ wakeDeadlineMs - Date\.now\(\)/);
  assert.match(source, /\[gaveUp, startedAt\]/);
  assert.equal(
    (source.match(/clearTimeout\(/g) ?? []).length,
    2,
    'both timers are cleared',
  );
  // Each answer carries its round; one probe per round in flight.
  assert.match(
    source,
    /type:\s*'result',\s*result,\s*now:\s*Date\.now\(\),\s*round/,
  );
  assert.match(source, /type:\s*'result',\s*result,\s*round/);
  assert.match(source, /probing\.current === startedAt\) return/);
  for (const key of ['loadFailedTitle', 'loadFailedBody'])
    assert.match(source, new RegExp(`\\bt\\.${key}\\b`), key);
  // Busy: aria-disabled and aria-busy together, the label unchanged.
  assert.match(
    source,
    /aria-disabled=\{busy \? 'true' : undefined\}\s*aria-busy=\{busy \? 'true' : undefined\}/,
  );
  // Given up, the same element leaves the grid for a plain block.
  assert.match(
    source,
    /className=\{gaveUp \? layout\.alone : layout\.waiting\}/,
  );
  assert.match(
    read('./dashboard/dashboard-waking.tsx'),
    /waiting: 'dashboard-grid', alone: 'dashboard-waking-alone'/,
  );
});

test('AC7 (round 3): finished refreshes are recorded in any phase; Try again reloads past a stuck call; signed out reloads once per round', () => {
  const source = read('./server-waking.tsx');
  assert.match(
    source,
    /import\s*\{[^}]*\bwakeRetryChoice\b[^}]*\}\s*from\s*'\.\/api-reachability'/,
  );
  // The refresh's end carries its round and is not limited to "refreshing".
  assert.match(
    source,
    /type:\s*'refreshDone',\s*now:\s*Date\.now\(\),\s*round/,
  );
  assert.match(source, /refreshRound\.current = startedAt;/);
  const done =
    /\n {2}useEffect\(\(\) => \{\n {4}const round = refreshRound\.current;([\s\S]*?)\n {2}\}, \[phase, refreshPending\]\);/.exec(
      source,
    );
  assert.ok(done, 'the refresh-completion effect reads its round first');
  assert.doesNotMatch(done[1]!, /phase !== 'refreshing'/);
  // Every action call is counted until it settles.
  assert.match(source, /unsettled\.current \+= 1;\s*wakeApiAction\(\)/);
  assert.match(source, /\.then\(\(answer\) => \{\s*unsettled\.current -= 1;/);
  // The button asks wakeRetryChoice, with a pending call or refresh counted.
  assert.match(
    source,
    /unsettled\.current > 0 \|\| refreshRound\.current !== null/,
  );
  assert.match(source, /wakeRetryChoice\(state, callUnsettled\)/);
  assert.match(
    source,
    /if \(choice === 'reload'\) window\.location\.reload\(\);\s*else if \(choice === 'retry'\)\s*dispatch\(\{ type: 'retry', now: Date\.now\(\) \}\);/,
  );
  // Signed out: one reload per round, then "down"; never a reload loop.
  // Round 4: the reload asks wakeSignedOutReload with the state as last
  // rendered, so a late answer from an ended round reloads nothing.
  assert.match(
    source,
    /import\s*\{[^}]*\bwakeSignedOutReload\b[^}]*\}\s*from\s*'\.\/api-reachability'/,
  );
  assert.match(
    source,
    /const latest = useRef\(state\);\s*useEffect\(\(\) => \{\s*latest\.current = state;\s*\}, \[state\]\);/,
  );
  assert.match(
    source,
    /if \(result === 'signedOut'\) \{\s*if \(\s*wakeSignedOutReload\(latest\.current, round, signedOutReload\.current\)\s*\) \{\s*signedOutReload\.current = round;\s*window\.location\.reload\(\);\s*return;\s*\}\s*result = 'down';\s*\}/,
  );
  assert.equal(
    (source.match(/window\.location\.reload\(\)/g) ?? []).length,
    2,
    'two reloads: Try again past a stuck call, and signed out',
  );
  // The reload for signed out comes after the mount and round checks.
  const then = source.indexOf('.then((answer) =>');
  assert.ok(
    source.indexOf('if (!mounted.current) return;', then) <
      source.indexOf("if (result === 'signedOut')", then),
  );
});

// --- Partial failure (AC 9) -------------------------------------------------------

const ok = <T>(data: T) => ({ ok: true as const, data });
const progressFixture = () => ({
  version: { label: '2026.1' },
  completion: {
    core: {
      completed: 30,
      required: 120,
      percent: 25,
      lessons: { completed: 30, required: 120 },
      assignments: { completed: 0, required: 0 },
      quizzes: { completed: 0, required: 0 },
    },
    full: {
      completed: 40,
      required: 200,
      percent: 20,
      lessons: { completed: 40, required: 200 },
      assignments: { completed: 0, required: 0 },
      quizzes: { completed: 0, required: 0 },
    },
  },
  weighted: {
    weightSource: 'default',
    core: { completedWeight: 30, requiredWeight: 120, percent: 25 },
    full: { completedWeight: 40, requiredWeight: 200, percent: 20 },
  },
  stageUnlock: {
    total: 8,
    unlocked: 2,
    percent: 25,
    states: { completed: 1, available: 1, locked: 6, unknown: 0 },
  },
  evidence: {
    bySource: { selfReport: 3, githubUrl: 1 },
    byVerification: { unverified: 4, verified: 0 },
  },
  unclassifiedStageCount: 0,
});
const viewProps = (extra: Record<string, unknown> = {}) => ({
  locale: 'en',
  plan: ok({
    items: [
      {
        key: 'javascript',
        minutes: 45,
        tasks: 3,
        titleEn: 'JavaScript',
        titleAr: null,
      },
    ],
  }),
  review: ok({ items: [] }),
  week: ok({
    completedItems: 5,
    timerMinutes: 120,
    streak: { current: 4, longest: 6 },
    evidence: { selfReport: 2, githubUrl: 1 },
    from: '2026-12-07T00:00:00.000Z',
    to: '2026-12-14T00:00:00.000Z',
    returning: false,
  }),
  progress: ok(progressFixture()),
  today: ok({
    date: '2026-12-14',
    timeZone: 'Africa/Cairo',
    minutes: 20,
    tasks: 1,
    minutesGoal: 60,
    tasksGoal: 2,
    dayFraction: 0.5,
    session: null,
  }),
  timeZone: 'Africa/Cairo',
  hero: { stageKnown: true, firstLessonKey: 'javascript.lesson-001' },
  notifications: createElement(
    'section',
    { 'aria-labelledby': 'probe-notices' },
    createElement('h2', { id: 'probe-notices' }, 'Notifications'),
  ),
  challenges: ok({ challenges: [] }),
  ...extra,
});
async function renderView(extra: Record<string, unknown> = {}) {
  const View = await exported<React.FC<Record<string, unknown>>>(
    './dashboard/dashboard-view',
    'DashboardView',
  );
  return wrap(createElement(View, viewProps(extra)));
}

test('AC9: retry shows one warning Banner between the header and the release banner', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await renderView({ locale, retry: true });
    const banners = partialBanner(html, locale);
    assert.equal(banners.length, 1, `${locale}: one partial banner`);
    const banner = banners[0]!;
    assert.ok(classes(banner).includes('ui-tone-warning'), 'tone warning');
    const where = html.indexOf(banner);
    assert.ok(html.indexOf('</header>') < where, 'after the header');
    assert.ok(
      where < html.search(classRe('dashboard-release')),
      'before the release banner',
    );
    assert.ok(
      where < html.search(classRe('dashboard-grid')),
      'outside the grid',
    );
    const action = byClass(banner, 'ui-banner-action');
    const button = /<button\b([^>]*)>([\s\S]*?)<\/button>/.exec(action);
    assert.ok(button, 'a button as the banner action');
    assert.match(button[1]!, /\btype="button"/);
    const cls = button[1]!.match(/\bclass="([^"]*)"/)?.[1]?.split(/\s+/) ?? [];
    assert.ok(cls.includes('dashboard-pill'));
    assert.ok(cls.includes('dashboard-pill-outlined'));
    assert.equal(textOf(button[2]!), copy[locale].retryAction);
    assert.doesNotMatch(
      button[1]!,
      /\baria-busy="true"/,
      'not busy until pressed',
    );
  }
});

test('AC9: no banner without retry (default false), and per-card failures are unchanged', async () => {
  for (const extra of [{}, { retry: false }]) {
    const html = await renderView(extra);
    assert.equal(partialBanner(html).length, 0);
    assert.ok(!textOf(html).includes(copy.en.partialNotice));
  }
  const failed = { ok: false as const, error: 'failed' };
  const html = await renderView({
    retry: true,
    week: failed,
    progress: failed,
  });
  assert.equal(partialBanner(html).length, 1);
  assert.ok(
    textOf(html).includes(habitsText.en.error),
    'CardFailed still shows',
  );
});

test('AC9: the retry button refreshes the router in a transition and is busy while pending', () => {
  const source = read('./dashboard/retry-button.tsx');
  assert.match(source, /^'use client';/);
  assert.match(source, /\buseRouter\(\)/);
  assert.match(source, /from\s*'next\/navigation'/);
  assert.match(source, /\buseTransition\(\)|startTransition\(/);
  assert.match(source, /\.refresh\(\)/);
  assert.match(source, /aria-busy/);
  assert.match(source, /aria-disabled=\{pending \? 'true' : undefined\}/);
  assert.match(source, /dashboard-pill dashboard-pill-outlined/);
  assert.match(source, /\bretryAction\b/);
  assert.doesNotMatch(source, /\bfetch\(|api-client|\.focus\(|console\./);
  const view = read('./dashboard/dashboard-view.tsx');
  assert.match(view, /from\s*'\.\/retry-button'/);
  assert.match(view, /\bretry\?:\s*boolean/);
  assert.match(view, /\bpartialNotice\b/);
  assert.equal(
    sha(read('./track-cards.tsx')),
    fileText['./track-cards.tsx'],
    'track-cards.tsx is not edited',
  );
});

// --- No writes and one h1 (AC 10) --------------------------------------------------

test('AC10: the new modules make no write call', () => {
  for (const path of [
    './dashboard/dashboard-waking.tsx',
    './dashboard/retry-button.tsx',
    './api-reachability.ts',
    './dashboard/page.tsx',
    './server-waking.tsx',
    './waking-copy.ts',
    './profile/page.tsx',
  ])
    assert.doesNotMatch(
      read(path),
      /startStudySession|updateStudySession|saveLessonProgress|setNotification|markNotification|markAllNotifications|method:\s*'(PUT|POST|PATCH|DELETE)'/,
      path,
    );
});

// --- Loading and viewport (AC 18, 19) ---------------------------------------------

test('AC18: loading keeps the header and status line, with six hidden placeholders, hero first', async () => {
  for (const locale of ['en', 'ar'] as const) {
    state.locale = locale;
    const mod = await load('./dashboard/loading');
    const html = wrap(
      await expand(await (mod.default as () => Promise<ReactNode>)()),
    );
    state.locale = 'en';
    assert.equal(h1s(html).length, 1, 'the dashboard header');
    assert.match(
      html,
      new RegExp(`role="status"[^>]*>${habitsText[locale].loading}<`),
    );
    const grid = byClass(html, 'dashboard-grid');
    const items = children(grid);
    assert.equal(items.length, 6, 'six placeholders');
    items.forEach((item, i) => {
      assert.ok(classes(item).includes('dashboard-placeholder'), `item ${i}`);
      assert.equal(
        classes(item).includes('dashboard-placeholder-hero'),
        i === 0,
        `only the first is the hero placeholder (${i})`,
      );
      assert.ok(
        attr(item, 'aria-hidden') === 'true' ||
          attr(grid, 'aria-hidden') === 'true',
        `item ${i} is hidden`,
      );
    });
    assert.doesNotMatch(textOf(html), /challenge|التحدي/i);
  }
  assert.doesNotMatch(read('./dashboard/loading.tsx'), /challenge/i);
});

test('AC19: layout.tsx exports no viewport (Next keeps its default meta)', () => {
  const layout = read('./layout.tsx');
  assert.doesNotMatch(layout, /\bviewport\b|generateViewport/);
});

// --- Stylesheet (AC 11-16, 18) ------------------------------------------------------

const header179 = '/* Dashboard refinements (#179)';
const header85d =
  '/* Private profile (85d of #85), from the Figma Profile frames.';
type Rule = { media: string | null; selectors: string[]; decls: string[][] };
function parseCss(source: string): Rule[] {
  const css = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules: Rule[] = [];
  const walk = (text: string, media: string | null) => {
    let i = 0;
    while (i < text.length) {
      const open = text.indexOf('{', i);
      if (open < 0) break;
      const prelude = text.slice(i, open).trim();
      let depth = 1;
      let j = open + 1;
      while (j < text.length && depth > 0) {
        if (text[j] === '{') depth += 1;
        else if (text[j] === '}') depth -= 1;
        j += 1;
      }
      const body = text.slice(open + 1, j - 1);
      if (prelude.startsWith('@media')) {
        const query = prelude.slice(6).trim();
        walk(body, media ? `${media} and ${query}` : query);
      } else if (!prelude.startsWith('@')) {
        rules.push({
          media,
          selectors: prelude.split(',').map((selector) =>
            selector
              .trim()
              .replace(/\s+/g, ' ')
              .replace(/"/g, "'")
              .replace(/\(\s*>\s*/g, '(> ')
              .replace(/\s*\)/g, ')'),
          ),
          decls: body
            .split(';')
            .map((decl) => decl.trim())
            .filter(Boolean)
            .map((decl) => {
              const colon = decl.indexOf(':');
              return [
                decl.slice(0, colon).trim(),
                decl
                  .slice(colon + 1)
                  .trim()
                  .replace(/\s+/g, ' '),
              ];
            }),
        });
      }
      i = j;
    }
  };
  walk(css, null);
  return rules;
}
const px = (length: string) => {
  const match = length.match(/^([\d.]+)(px|rem|em)$/);
  assert.ok(match, `unreadable length ${length}`);
  return Number(match[1]) * (match[2] === 'px' ? 1 : 16);
};
// Width queries only: hover, pointer and any other feature evaluate false.
const applies = (media: string | null, width: number) => {
  if (!media) return true;
  const features = [...media.matchAll(/\(([^)]+)\)/g)].map((m) => m[1]!);
  const types = media.replace(/\([^)]*\)/g, ' ').replace(/\band\b/g, ' ');
  if (/\b(print|not|only)\b/.test(types)) return false;
  return features.every((feature) => {
    const [name, size] = feature.split(':').map((part) => part.trim());
    if (name === 'min-width') return width >= px(size!);
    if (name === 'max-width') return width <= px(size!);
    return false;
  });
};
function cascade(rules: Rule[]) {
  return (selector: string, prop: string, width: number) => {
    let found: string | undefined;
    for (const rule of rules)
      if (rule.selectors.includes(selector) && applies(rule.media, width))
        for (const [name, val] of rule.decls) if (name === prop) found = val;
    return found;
  };
}
function sheet() {
  const all = read('./styles.css');
  const start = all.indexOf(`\n${header179}`);
  assert.ok(start >= 0, `styles.css has a line starting "${header179}"`);
  assert.equal(all.indexOf(header179, start + 2), -1, 'only one #179 section');
  const section = all.slice(start + 1);
  const before = all.slice(0, start + 1);
  return {
    all,
    start,
    section,
    sectionRules: parseCss(section),
    mainValue: cascade(parseCss(before)),
    value: cascade(parseCss(all)),
  };
}
const squash = (text: string | undefined) => text?.replace(/\s+/g, '');
const canvasMain = '.academy-canvas main:has(> .dashboard-page)';

test('AC11: one #179 section appended at the end, after 85d; everything before it is the main file', () => {
  const { all, start, section } = sheet();
  assert.ok(
    all.indexOf(header85d) >= 0 && all.indexOf(header85d) < start,
    'after the 85d section',
  );
  assert.equal(
    /\n\/\* [^\n]*\(#\d/.exec(section.slice(header179.length)),
    null,
    'no numbered section header after it',
  );
  // sha256 of styles.css on main (db0af52), trailing whitespace trimmed.
  assert.equal(
    sha(all.slice(0, start).trimEnd()),
    dashboardWake.stylesBeforeAppend,
    'only added lines, at EOF',
  );
});

// The 81b lesson completion rules follow the #179 section at the end of the
// file, so this section ends at their header.
const header81b = '/* Lesson completion, part 81b:';

test('AC11, AC15 and AC18: section selectors stay on the dashboard, logical sides only, no motion', () => {
  const { section } = sheet();
  const end = section.indexOf(`\n${header81b}`);
  const sectionRules = parseCss(end < 0 ? section : section.slice(0, end));
  assert.ok(sectionRules.length > 0, 'the section has rules');
  for (const rule of sectionRules)
    for (const selector of rule.selectors) {
      assert.ok(
        selector.startsWith('.page-content.dashboard-page') ||
          selector.startsWith('.dashboard-') ||
          selector.startsWith(canvasMain) ||
          selector.startsWith('.search-kbd'),
        `selector ${selector}`,
      );
      assert.doesNotMatch(
        selector,
        /\.profile-|\b(progress|planner|settings|roadmap|stage|achievements|assessment|placement|assignment)-page\b/,
      );
    }
  for (const rule of sectionRules)
    for (const [prop, val] of rule.decls) {
      const where = `${rule.selectors.join(', ')} { ${prop}: ${val} }`;
      assert.doesNotMatch(
        prop!,
        /^(?:(?:margin|padding|border|inset)-(?:left|right)\b|left$|right$)/,
        where,
      );
      if (/^(text-align|float|clear)$/.test(prop!))
        assert.doesNotMatch(val!, /\b(left|right)\b/, where);
      assert.doesNotMatch(
        prop!,
        /^(animation|transition)/,
        `${where}: no motion`,
      );
      assert.doesNotMatch(prop!, /^--/, `${where}: no new tokens`);
      assert.doesNotMatch(val!, /#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?)\(/, where);
    }
});

test('AC12: the 704px cap is lifted on the dashboard page only', () => {
  const { value, mainValue } = sheet();
  for (const width of [320, 412, 720, 980, 1100, 1440])
    assert.equal(
      value('.page-content.dashboard-page', 'max-inline-size', width),
      'none',
      `${width}px`,
    );
  // Every other page keeps .page-content as it is.
  assert.equal(
    value('.page-content', 'max-width', 980),
    mainValue('.page-content', 'max-width', 980),
  );
  assert.equal(
    value('.page-content', 'max-inline-size', 980),
    mainValue('.page-content', 'max-inline-size', 980),
  );
});

test('AC14: below 720px and from 1100px the grid is unchanged; 720-1099 adds no areas, order or challenge rule', () => {
  const { value, mainValue, sectionRules } = sheet();
  const props = [
    'grid-template-columns',
    'grid-template-areas',
    'gap',
    'align-items',
  ];
  for (const width of [320, 360, 412, 600, 719, 1100, 1280, 1440])
    for (const prop of props)
      for (const selector of [
        '.dashboard-grid',
        '.dashboard-grid.has-challenge',
      ])
        assert.equal(
          squash(value(selector, prop, width)),
          squash(mainValue(selector, prop, width)),
          `${selector} ${prop} at ${width}px`,
        );
  for (const width of [320, 600, 719])
    assert.doesNotMatch(
      squash(value('.dashboard-grid', 'grid-template-columns', width)) ?? '',
      /repeat\(2|\)minmax/,
      `one column at ${width}px`,
    );
  for (const rule of sectionRules) {
    const where = `${rule.media ?? ''} ${rule.selectors.join(', ')}`;
    const midRange = [720, 800, 980, 1099].some((w) => applies(rule.media, w));
    const wide = [1100, 1440].some((w) => applies(rule.media, w));
    for (const [prop] of rule.decls) {
      assert.notEqual(prop, 'order', where);
      if (midRange) assert.notEqual(prop, 'grid-template-areas', where);
      if (wide && rule.selectors.some((s) => s.startsWith('.dashboard-grid')))
        assert.doesNotMatch(
          prop!,
          /^grid-(area|column|row|template)/,
          `${where}: the 1100px layout is unchanged`,
        );
    }
    if (midRange)
      for (const selector of rule.selectors)
        assert.doesNotMatch(selector, /has-challenge/, where);
  }
});

test('AC15: a touch device never shows the Ctrl K hint; no other shell rule', () => {
  const { sectionRules } = sheet();
  const kbd = sectionRules.filter((rule) =>
    rule.selectors.some((s) => s.includes('.search-kbd')),
  );
  assert.equal(kbd.length, 1, 'one .search-kbd rule');
  const [rule] = kbd;
  assert.deepEqual(rule!.selectors, ['.search-kbd']);
  assert.match(rule!.media ?? '', /\(\s*hover:\s*none\s*\)/);
  assert.match(rule!.media ?? '', /\(\s*pointer:\s*coarse\s*\)/);
  assert.doesNotMatch(rule!.media ?? '', /width/);
  assert.deepEqual(rule!.decls, [['display', 'none']]);
});

test('AC16: the dashboard main gets 1.5rem/2rem block padding on phones and 2rem/2.5rem from 720px', () => {
  const { value } = sheet();
  for (const width of [320, 360, 412, 600, 719])
    assert.equal(
      value(canvasMain, 'padding-block', width),
      '1.5rem 2rem',
      `${width}px`,
    );
  for (const width of [720, 980, 1100, 1440])
    assert.equal(
      value(canvasMain, 'padding-block', width),
      '2rem 2.5rem',
      `${width}px`,
    );
});

test('AC16: up to 600px the dashboard main is full width; wider it keeps the shared width', () => {
  const { value } = sheet();
  // The existing AC25 test (dashboard-view.test.ts) rejects physical `width`
  // in dashboard rules, so the full width is written as inline-size.
  for (const width of [320, 412, 600])
    assert.equal(
      value(canvasMain, 'inline-size', width) ??
        value(canvasMain, 'width', width),
      '100%',
      `${width}px`,
    );
  for (const width of [601, 720, 1440]) {
    assert.equal(
      value(canvasMain, 'inline-size', width),
      undefined,
      `${width}px`,
    );
    assert.equal(value(canvasMain, 'width', width), undefined, `${width}px`);
  }
  for (const width of [320, 600]) {
    const margin = value(canvasMain, 'margin-inline', width);
    assert.ok(
      margin === undefined || margin === '0',
      `no inline margin at ${width}px`,
    );
  }
});

test('AC16: at 420px and below the cards and hero use tighter padding; wider they are unchanged', () => {
  const { value, mainValue } = sheet();
  for (const width of [320, 360, 390, 420]) {
    assert.equal(
      value('.dashboard-grid > .habits-card', 'padding', width),
      '1rem',
      `${width}px`,
    );
    assert.equal(
      value('.dashboard-hero', 'padding', width),
      '1.25rem',
      `${width}px`,
    );
  }
  for (const width of [421, 600, 1440]) {
    assert.equal(
      value('.dashboard-grid > .habits-card', 'padding', width),
      mainValue('.dashboard-grid > .habits-card', 'padding', width),
      `${width}px`,
    );
    assert.equal(
      value('.dashboard-hero', 'padding', width),
      mainValue('.dashboard-hero', 'padding', width),
      `${width}px`,
    );
  }
});

// --- Q1: two columns between 720 and 1099px (owner: yes) ----------------------

test('AC14 (Q1): two equal columns from 720 to 1099px, the hero and a lone last card across both', () => {
  const { value, mainValue } = sheet();
  const spans = [
    '.dashboard-grid > .dashboard-hero',
    '.dashboard-grid > .dashboard-placeholder-hero',
    '.dashboard-grid > :last-child:nth-child(even)',
  ];
  for (const width of [720, 800, 980, 1099]) {
    assert.equal(
      squash(value('.dashboard-grid', 'grid-template-columns', width)),
      'repeat(2,minmax(0,1fr))',
      `two columns at ${width}px`,
    );
    assert.equal(
      value('.dashboard-grid', 'align-items', width),
      'stretch',
      `paired cards align at ${width}px`,
    );
    for (const selector of spans)
      assert.equal(
        squash(value(selector, 'grid-column', width)),
        '1/-1',
        `${selector} at ${width}px`,
      );
    // The challenge variant adds nothing of its own in this range.
    assert.equal(
      value('.dashboard-grid.has-challenge', 'grid-template-columns', width),
      mainValue(
        '.dashboard-grid.has-challenge',
        'grid-template-columns',
        width,
      ),
    );
  }
  // Outside the range the spans do not apply.
  for (const width of [320, 719, 1100, 1440])
    for (const selector of spans)
      assert.equal(
        value(selector, 'grid-column', width),
        undefined,
        `${selector} at ${width}px`,
      );
});

test('AC14 (Q1): the grids hold the counts the spans are written for', async () => {
  // The hero takes the first row and the rest pair up, so a grid with an even
  // number of children leaves its last card alone (and it spans both).
  const count = (html: string) => children(byClass(html, 'dashboard-grid'));
  const plain = count(await renderView());
  assert.equal(plain.length, 6, 'dashboard without the challenge');
  assert.ok(plain.at(-1)!.includes('probe-notices'), 'notifications last');
  const withChallenge = count(
    await renderView({
      challenges: ok({
        challenges: [
          {
            key: 'weekly_verified_passes',
            kind: 'weekly',
            version: 1,
            xp: 25,
            periodStart: '2026-12-12',
            periodEnd: '2026-12-19',
            progress: 1,
            target: 2,
            completed: false,
          },
        ],
      }),
    }),
  );
  assert.equal(withChallenge.length, 7, 'with the challenge: pairs only');
  assert.equal(count(await renderWaking('en')).length, 6, 'waking');
});

// --- Round 2: busy buttons and the given-up panel -------------------------------

test('AC11 (round 2): busy buttons turn to a quiet outline with no hover; the given-up panel is a plain block', () => {
  const { value } = sheet();
  const waking =
    ".dashboard-hero.dashboard-waking .dashboard-pill[aria-busy='true']";
  const retry = ".dashboard-retry .dashboard-pill[aria-busy='true']";
  for (const width of [360, 800, 1440]) {
    for (const selector of [waking, `${waking}:hover`]) {
      assert.equal(
        value(selector, 'background', width),
        'transparent',
        selector,
      );
      assert.equal(value(selector, 'color', width), 'var(--text)', selector);
      assert.equal(value(selector, 'border-color', width), 'var(--outline)');
      assert.equal(value(selector, 'cursor', width), 'progress');
    }
    for (const selector of [retry, `${retry}:hover`]) {
      assert.equal(
        value(selector, 'background', width),
        'transparent',
        selector,
      );
      assert.equal(value(selector, 'color', width), 'var(--text)', selector);
      assert.equal(value(selector, 'cursor', width), 'progress');
    }
    assert.equal(
      value('.dashboard-waking-alone', 'margin-block-start', width),
      '1.25rem',
    );
    for (const prop of [
      'display',
      'grid-template-columns',
      'grid-template-areas',
    ])
      assert.equal(
        value('.dashboard-waking-alone', prop, width),
        undefined,
        prop,
      );
    assert.equal(
      value('.dashboard-waking p', 'max-inline-size', width),
      '40rem',
    );
  }
});
