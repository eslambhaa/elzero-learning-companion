import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import {
  badgeLabels,
  notificationMessages,
  notificationsConfig,
} from '@elzero/shared';
import { habitsText, nextUpOrder } from './habits-view';

// #38 (38b) AC1-AC26, AC28: the notifications card on the Dashboard.
// Owner defaults: Q1 the unread count comes from the list, Q2 the card shows
// 5 then "Show all (n)", Q3 no refresh (no polling, no button).
//
// Contract (beyond the spec, which names the files):
// - apps/web/app/notifications-view.ts exports notificationsText ({ en, ar })
//   and the pure helpers noticeText(item, locale) -> { title, body },
//   unreadCount(items) -> number, switchCopy(prefs, locale) (any shape that
//   holds the filled labels and descriptions) and
//   formatNoticeTime(iso, locale, timeZone | null) -> string.
// - apps/web/app/dashboard/notifications-card.tsx exports NotificationsCard
//   (named or default) with props { locale, preferences, notifications,
//   timeZone }: `preferences` and `notifications` are the results of
//   getNotificationPreferences() and getNotifications() ({ ok: true, data } or
//   { ok: false, error }), `timeZone` the saved time zone or null. It calls the
//   server actions of ./actions by their spec names.
// - apps/web/app/dashboard/actions.ts exports loadNotificationsAction,
//   setNotificationSwitchAction, markNotificationReadAction and
//   markAllNotificationsReadAction. An action error is returned as the code
//   string or as an object with an `error` code.
// - @elzero/ui Switch takes `busy?: boolean`.
// There is no DOM library in this repo, so interactive facts (focus, pending
// state, the cleared status line) are read from the source, as in
// community-friends.test.ts; Hana checks them live (AC27).
// Modules that do not exist yet are loaded lazily, so each test fails on its own.

// --- Harness -----------------------------------------------------------------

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
// The API client reads the bearer from the Supabase session (cookies); here a
// fixed session stands in for it, so the client and the actions can run with
// fetch stubbed.
const sessionValue = 'session-value-38b';
const supabaseServer = fileURLToPath(
  new URL('./supabase-server.ts', import.meta.url),
);
createRequire(import.meta.url).cache[supabaseServer] = {
  id: supabaseServer,
  filename: supabaseServer,
  loaded: true,
  exports: {
    createSupabaseServerClient: async () => ({
      auth: {
        getSession: async () => ({
          data: { session: { access_token: sessionValue } },
        }),
        getUser: async () => ({ data: { user: { id: 'u' } }, error: null }),
      },
    }),
    getSignedIn: async () => true,
    getSignedInUserId: async () => null,
  },
} as never;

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
const source = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');
const cardPath = './dashboard/notifications-card.tsx';
const viewPath = './notifications-view.ts';
const actionsPath = './dashboard/actions.ts';
function cardSource() {
  assert.ok(
    existsSync(new URL(cardPath, import.meta.url)),
    'dashboard/notifications-card.tsx exists',
  );
  return source(cardPath);
}

type Locale = 'en' | 'ar';
type Json = Record<string, unknown>;

// --- Data --------------------------------------------------------------------

const createdAt = '2026-12-10T20:30:00.000Z';
const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const weekly = {
  completedItems: 7,
  timerMinutes: 95,
  selfReport: 2,
  githubUrl: 1,
  streakCurrent: 3,
  streakLongest: 5,
};
const reminder = {
  id: uuid(1),
  kind: 'reminder.daily_goal',
  createdAt,
  read: false,
  params: {},
} as const;
const fullTrack = {
  id: uuid(2),
  kind: 'milestone.full_track',
  createdAt: '2026-12-09T08:00:00.000Z',
  read: true,
  params: { threshold: 25 },
} as const;
const badge = {
  id: uuid(3),
  kind: 'milestone.badge',
  createdAt: '2026-12-08T08:00:00.000Z',
  read: false,
  params: { badge: 'first_assignment' },
} as const;
const summary = {
  id: uuid(4),
  kind: 'weekly_summary',
  createdAt: '2026-12-07T08:00:00.000Z',
  read: true,
  params: weekly,
} as const;
const four = [reminder, fullTrack, badge, summary];
const many = (n: number, read = false) =>
  Array.from({ length: n }, (_, i) => ({
    id: uuid(100 + i),
    kind: 'milestone.full_track' as const,
    createdAt: new Date(Date.UTC(2026, 11, 10, 20 - i)).toISOString(),
    read,
    params: { threshold: 10 },
  }));
const prefs = (over: Json = {}) => ({
  reminders: false,
  milestones: true,
  weeklySummary: false,
  reminderHour: 18,
  summaryDay: 'saturday',
  ...over,
});
const ok = <T>(data: T) => ({ ok: true as const, data });
const err = (error: string) => ({ ok: false as const, error });

// --- Text helpers ------------------------------------------------------------

const decode = (s: string) =>
  s
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
// Whitespace is squashed on both sides: Intl puts narrow no-break spaces in
// times ("6 PM").
const squash = (s: string) => s.replace(/\s+/g, ' ');
const text = (html: string) => squash(decode(html.replace(/<[^>]+>/g, '')));
const has = (html: string, expected: string) =>
  text(html).includes(squash(expected));
// Arabic-Indic digits to Latin, so either digit form passes in Arabic.
const latin = (s: string) =>
  s.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));
const fill = (template: string, params: Record<string, unknown>) =>
  template.replace(/\{(\w+)\}/g, (_, k: string) => String(params[k]));
const fillAny = (template: string, value: string) =>
  template.replace(/\{\w+\}/g, value);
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
const arabic = /[\u0600-\u06FF]/;
const hour = (h: number, locale: Locale) =>
  new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en', {
    hour: 'numeric',
    timeZone: 'UTC',
  }).format(Date.UTC(2000, 0, 1, h));
const when = (iso: string, locale: Locale, timeZone: string) =>
  new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone,
  }).format(new Date(iso));

async function view() {
  const mod = await load('./notifications-view');
  for (const name of [
    'notificationsText',
    'noticeText',
    'unreadCount',
    'switchCopy',
    'formatNoticeTime',
  ])
    assert.ok(mod[name], `notifications-view exports ${name}`);
  return mod as {
    notificationsText: Record<Locale, Json>;
    noticeText: (
      item: unknown,
      locale: Locale,
    ) => { title: string; body: string };
    unreadCount: (items: unknown[]) => number;
    switchCopy: (prefs: unknown, locale: Locale) => unknown;
    formatNoticeTime: (
      iso: string,
      locale: Locale,
      timeZone: string | null,
    ) => string;
  };
}
// The notificationsText key path that holds an English string, and the
// Arabic string at that path.
async function copyKey(en: string) {
  const { notificationsText } = await view();
  const path = keysOf(notificationsText.en).find(
    (p) =>
      p
        .split('.')
        .reduce<unknown>((v, k) => (v as Json)?.[k], notificationsText.en) ===
      en,
  );
  assert.ok(path, `no notificationsText key holds "${en}"`);
  return path;
}
async function inCopy(predicate: (value: string) => boolean, what: string) {
  const { notificationsText } = await view();
  const path = keysOf(notificationsText.en).find((p) => {
    const value = p
      .split('.')
      .reduce<unknown>((v, k) => (v as Json)?.[k], notificationsText.en);
    return typeof value === 'string' && predicate(value);
  });
  assert.ok(path, what);
  return path;
}
const leaf = (path: string) => path.split('.').at(-1) as string;

async function card({
  locale = 'en' as Locale,
  preferences = ok(prefs()) as unknown,
  notifications = ok({ items: four as readonly unknown[] }) as unknown,
  timeZone = 'Africa/Cairo' as string | null,
} = {}) {
  const mod = await load('./dashboard/notifications-card');
  const Card = (mod.NotificationsCard ?? mod.default) as
    React.ComponentType<Json> | undefined;
  assert.equal(typeof Card, 'function', 'NotificationsCard');
  return wrap(
    createElement(Card as React.ComponentType<Json>, {
      locale,
      preferences,
      notifications,
      timeZone,
    }),
  );
}
const switches = (html: string) =>
  [...html.matchAll(/<button[^>]*role="switch"[^>]*>/g)].map((m) => m[0]);
const attr = (tag: string, name: string) =>
  tag.match(new RegExp(`\\s${name}="([^"]*)"`, 'i'))?.[1];
const byId = (html: string, id: string) => {
  const m = html.match(
    new RegExp(
      `<(\\w+)[^>]*\\sid="${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>([\\s\\S]*?)</\\1>`,
    ),
  );
  return m ? text(m[2]) : undefined;
};
const badges = (html: string) =>
  [
    ...html.matchAll(/<span class="ui-status-badge[^"]*">([\s\S]*?)<\/span>/g),
  ].map((m) => text(m[1]).trim());
const buttons = (html: string) =>
  [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map((m) => ({
    attrs: m[1],
    text: text(m[2]).trim(),
  }));
const titles = (html: string) =>
  [...html.matchAll(/<h4\b([^>]*)>([\s\S]*?)<\/h4>/g)].map((m) => ({
    attrs: m[1],
    text: text(m[2]).trim(),
  }));

const headingId = (html: string, tag: string, label: string) => {
  const m = html.match(
    new RegExp(`<${tag}\\b[^>]*\\sid="([^"]+)"[^>]*>${label}</${tag}>`),
  );
  return m ? { id: m[1], tag: m[0] } : null;
};
// Calls that re-read the list: the load action itself, or a local helper
// whose body calls it.
const rereads = (src: string) => [
  'loadNotificationsAction(',
  ...[
    ...src.matchAll(
      /(?:const|function)\s+(\w+)\b[^;{]*\{[^{}]*?loadNotificationsAction\(/g,
    ),
  ].map((m) => `${m[1]}(`),
];
const rereadIn = (src: string, chunk: string) =>
  rereads(src).some((call) => chunk.includes(call));
// The card's source without its import lines.
const body = (src: string) =>
  src.replace(/^import[\s\S]*?from\s*['"][^'"]+['"];?$/gm, '');

// --- Fetch stub --------------------------------------------------------------

const realFetch = globalThis.fetch;
after(() => {
  globalThis.fetch = realFetch;
});
type Call = { url: string; init: RequestInit };
async function withFetch<T>(
  respond: (call: Call) => Response,
  run: () => Promise<T>,
): Promise<{ result: T; calls: Call[] }> {
  const calls: Call[] = [];
  globalThis.fetch = (async (url: string | URL, init: RequestInit = {}) => {
    const call = { url: String(url), init };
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
  }
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const noContent = () => new Response(null, { status: 204 });
const problem = (status: number, code: string) =>
  json(status, { code, message: code, requestId: 'r-1' });
const header = (init: RequestInit, name: string) =>
  new Headers(init.headers).get(name);
const errorIn = (result: unknown) =>
  typeof result === 'string'
    ? result
    : result && typeof result === 'object' && 'error' in result
      ? (result as { error: unknown }).error
      : null;

async function client() {
  const mod = await load('./api-client');
  for (const name of [
    'getNotificationPreferences',
    'setNotificationPreference',
    'getNotifications',
    'markNotificationRead',
    'markAllNotificationsRead',
  ])
    assert.equal(typeof mod[name], 'function', `api-client exports ${name}`);
  return mod as Record<string, (...args: unknown[]) => Promise<unknown>>;
}
async function actions() {
  const mod = await load('./dashboard/actions');
  for (const name of [
    'loadNotificationsAction',
    'setNotificationSwitchAction',
    'markNotificationReadAction',
    'markAllNotificationsReadAction',
  ])
    assert.equal(typeof mod[name], 'function', `actions exports ${name}`);
  return mod as Record<string, (...args: unknown[]) => Promise<unknown>>;
}

// --- AC1-AC2: placement and data on the Dashboard -------------------------------

// #82 moved the grid into dashboard/dashboard-view.tsx: the page builds the
// card and passes it to DashboardView, which renders it as the last grid
// item (checked by rendering in dashboard-view.test.ts, AC23-AC24).
test('AC1: the page builds the card for DashboardView, and not on the signed-out page', () => {
  const page = source('./dashboard/page.tsx');
  assert.match(
    page,
    /import \{[^}]*\bNotificationsCard\b[^}]*\} from '\.\/notifications-card'|import NotificationsCard from '\.\/notifications-card'/,
  );
  assert.match(page, /notifications=\{\s*<NotificationsCard\b/);
  assert.equal((page.match(/<NotificationsCard\b/g) ?? []).length, 1);
  // Signed-out returns before any notification call or the card.
  const signedOut = page.indexOf('if (!signedIn) return');
  assert.ok(signedOut >= 0);
  assert.ok(signedOut < page.indexOf('getNotifications('));
  assert.ok(signedOut < page.indexOf('<NotificationsCard'));
  // The Next up order replaces the B031 block order (#82 AC16).
  assert.deepEqual(nextUpOrder({ returning: true }), ['review', 'plan']);
  assert.doesNotMatch(source('./habits-view.ts'), /notification/i);
});

test('AC2: preferences, notices and saved preferences load in the existing Promise.all and reach the card', () => {
  const page = source('./dashboard/page.tsx');
  const all = [
    ...page.matchAll(
      /const \[([^\]]+)\]\s*=\s*await Promise\.all\(\[([\s\S]*?)\]\);/g,
    ),
  ].find((m) => m[2].includes('getPlan('));
  assert.ok(all, 'the data Promise.all');
  // A long destructuring is printed one name per line with a trailing comma
  // (#82c adds `challenges`), so empty entries are dropped.
  const names = all[1]
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const calls = all[2]
    .split(/,\s*(?=\w+\()/)
    .map((s) => s.trim().replace(/,$/, ''));
  assert.equal(names.length, calls.length);
  const nameOf = (fn: string) => {
    const at = calls.findIndex((c) => c.startsWith(`${fn}(`));
    assert.ok(at >= 0, `${fn}() in the data Promise.all`);
    return names[at];
  };
  for (const fn of [
    'getPlan',
    'getReviewQueue',
    'getWeeklySummary',
    'getProgress',
  ])
    nameOf(fn);
  const element = page.match(/<NotificationsCard[\s\S]*?\/>/);
  assert.ok(element, '<NotificationsCard />');
  for (const fn of [
    'getNotificationPreferences',
    'getNotifications',
    'getSavedPreferences',
  ])
    assert.match(
      element[0],
      new RegExp(`\\b${nameOf(fn)}\\b`),
      `${fn}() result reaches the card`,
    );
  assert.match(element[0], /locale=\{locale\}/);
  // One data Promise.all: no other await of a notification call.
  assert.equal((page.match(/getNotifications\(/g) ?? []).length, 1);
  assert.equal((page.match(/getNotificationPreferences\(/g) ?? []).length, 1);
});

// --- AC3: api-client -------------------------------------------------------------

test('AC3: api-client calls exactly the five 38a paths and no other notification path', () => {
  const client = source('./api-client.ts');
  const found = new Set(
    [...client.matchAll(/['"`](\/v1\/notification[^'"`]*)['"`]/g)].map((m) =>
      m[1].replace(/\$\{[^}]+\}/g, ':id'),
    ),
  );
  assert.deepEqual([...found].sort(), [
    '/v1/notification-preferences',
    '/v1/notifications',
    '/v1/notifications/:id/read',
    '/v1/notifications/read-all',
  ]);
});

test('AC3: the GETs send the bearer, no-store, and parse with the shared schemas', async () => {
  const api = await client();
  const good = await withFetch(
    () => json(200, prefs()),
    () => api.getNotificationPreferences(),
  );
  assert.equal(good.calls.length, 1);
  assert.equal(
    good.calls[0].url,
    'http://api.test/v1/notification-preferences',
  );
  assert.equal(good.calls[0].init.method ?? 'GET', 'GET');
  assert.equal(good.calls[0].init.cache, 'no-store');
  assert.equal(
    header(good.calls[0].init, 'authorization'),
    `Bearer ${sessionValue}`,
  );
  assert.deepEqual(good.result, ok(prefs()));
  const bad = await withFetch(
    () => json(200, { reminders: 'yes' }),
    () => api.getNotificationPreferences(),
  );
  assert.equal(errorIn(bad.result), 'failed');

  const list = await withFetch(
    () => json(200, { items: four }),
    () => api.getNotifications(),
  );
  assert.equal(list.calls.length, 1);
  assert.equal(list.calls[0].url, 'http://api.test/v1/notifications');
  assert.equal(list.calls[0].init.method ?? 'GET', 'GET');
  assert.equal(list.calls[0].init.cache, 'no-store');
  assert.equal(
    header(list.calls[0].init, 'authorization'),
    `Bearer ${sessionValue}`,
  );
  assert.deepEqual(list.result, ok({ items: four }));
  const badList = await withFetch(
    () => json(200, { items: [{ ...reminder, kind: 'email' }] }),
    () => api.getNotifications(),
  );
  assert.equal(errorIn(badList.result), 'failed');
});

test('AC3: the writes use PATCH and POST with the bearer and no-store; ids are path-encoded; 204 is ok', async () => {
  const api = await client();
  const patch = await withFetch(
    () => json(200, prefs({ milestones: false })),
    () => api.setNotificationPreference({ milestones: false }),
  );
  assert.equal(patch.calls.length, 1);
  assert.equal(
    patch.calls[0].url,
    'http://api.test/v1/notification-preferences',
  );
  assert.equal(patch.calls[0].init.method, 'PATCH');
  assert.equal(patch.calls[0].init.cache, 'no-store');
  assert.equal(
    header(patch.calls[0].init, 'authorization'),
    `Bearer ${sessionValue}`,
  );
  assert.equal(header(patch.calls[0].init, 'content-type'), 'application/json');
  assert.deepEqual(JSON.parse(String(patch.calls[0].init.body)), {
    milestones: false,
  });
  assert.equal(errorIn(patch.result), null);

  const one = await withFetch(noContent, () =>
    api.markNotificationRead('x/y?z'),
  );
  assert.equal(one.calls.length, 1);
  assert.equal(
    one.calls[0].url,
    'http://api.test/v1/notifications/x%2Fy%3Fz/read',
  );
  assert.equal(one.calls[0].init.method, 'POST');
  assert.equal(one.calls[0].init.cache, 'no-store');
  assert.equal(
    header(one.calls[0].init, 'authorization'),
    `Bearer ${sessionValue}`,
  );
  assert.deepEqual(one.result, ok(null));

  const all = await withFetch(noContent, () => api.markAllNotificationsRead());
  assert.equal(all.calls.length, 1);
  assert.equal(all.calls[0].url, 'http://api.test/v1/notifications/read-all');
  assert.equal(all.calls[0].init.method, 'POST');
  assert.equal(all.calls[0].init.cache, 'no-store');
  assert.equal(
    header(all.calls[0].init, 'authorization'),
    `Bearer ${sessionValue}`,
  );
  assert.deepEqual(all.result, ok(null));
});

test('AC3: problem codes map to the typed error union', async () => {
  const api = await client();
  for (const [response, expected] of [
    [() => problem(404, 'not_found'), 'not_found'],
    [() => problem(429, 'rate_limited'), 'rate_limited'],
    [() => problem(400, 'invalid_request'), 'invalid_request'],
    [() => problem(503, 'service_unavailable'), 'unavailable'],
    [() => problem(401, 'unauthenticated'), 'unauthenticated'],
    [() => problem(500, 'internal'), 'failed'],
  ] as const) {
    const { result } = await withFetch(response, () =>
      api.markNotificationRead(uuid(1)),
    );
    assert.equal(errorIn(result), expected, expected);
  }
});

// --- AC4-AC5: server actions -------------------------------------------------------

test('AC4: setNotificationSwitchAction sends exactly one switch key', async () => {
  const act = await actions();
  for (const name of ['reminders', 'milestones', 'weeklySummary'])
    for (const value of [true, false]) {
      const { result, calls } = await withFetch(
        () => json(200, prefs({ [name]: value })),
        () => act.setNotificationSwitchAction(name, value),
      );
      assert.equal(calls.length, 1, `${name} ${value}`);
      assert.equal(calls[0].url, 'http://api.test/v1/notification-preferences');
      assert.equal(calls[0].init.method, 'PATCH');
      assert.deepEqual(JSON.parse(String(calls[0].init.body)), {
        [name]: value,
      });
      assert.equal(errorIn(result), null);
    }
});

test('AC4: an unknown name, a non-boolean value or extra input returns invalid_request without a fetch', async () => {
  const act = await actions();
  const cases: unknown[][] = [
    ['bogus', true],
    ['reminderHour', true],
    ['summaryDay', true],
    ['__proto__', true],
    [{ reminders: true }, true],
    [undefined, true],
    ['reminders', 'true'],
    ['reminders', 1],
    ['reminders', null],
    ['reminders', { value: true }],
    // Extra input: anything beyond the one name and one value.
    ['reminders', true, { userId: uuid(9) }],
  ];
  for (const args of cases) {
    const { result, calls } = await withFetch(
      () => json(200, prefs()),
      () => act.setNotificationSwitchAction(...args),
    );
    assert.equal(calls.length, 0, `no fetch for ${JSON.stringify(args)}`);
    assert.equal(errorIn(result), 'invalid_request', JSON.stringify(args));
  }
});

test('AC5: markNotificationReadAction rejects a non-UUID as not_found without a fetch, and posts once for a UUID', async () => {
  const act = await actions();
  for (const id of [
    'not-a-uuid',
    '',
    123,
    null,
    undefined,
    `${uuid(1)}/x`,
    uuid(1).slice(1),
    { id: uuid(1) },
  ]) {
    const { result, calls } = await withFetch(noContent, () =>
      act.markNotificationReadAction(id),
    );
    assert.equal(calls.length, 0, `no fetch for ${String(id)}`);
    assert.equal(errorIn(result), 'not_found', String(id));
  }
  const { result, calls } = await withFetch(noContent, () =>
    act.markNotificationReadAction(uuid(7)),
  );
  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].url,
    `http://api.test/v1/notifications/${uuid(7)}/read`,
  );
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.body, undefined, 'no body on mark-read');
  assert.equal(errorIn(result), null);
});

test('AC5: the load and mark-all actions call their routes once, with nothing but the bearer', async () => {
  const act = await actions();
  const all = await withFetch(noContent, () =>
    act.markAllNotificationsReadAction(),
  );
  assert.equal(all.calls.length, 1);
  assert.equal(all.calls[0].url, 'http://api.test/v1/notifications/read-all');
  assert.equal(all.calls[0].init.method, 'POST');
  assert.equal(all.calls[0].init.body, undefined);
  assert.equal(errorIn(all.result), null);
  const listed = await withFetch(
    () => json(200, { items: four }),
    () => act.loadNotificationsAction(),
  );
  assert.equal(listed.calls.length, 1);
  assert.equal(listed.calls[0].url, 'http://api.test/v1/notifications');
  assert.ok(
    JSON.stringify(listed.result).includes(uuid(3)),
    'returns the fresh list',
  );
  const actionsSource = source(actionsPath);
  assert.match(actionsSource, /^'use server';/);
  assert.doesNotMatch(actionsSource, /userId|email|user_id/);
});

// --- AC6-AC12: switches and consent --------------------------------------------------

test('AC6: three switches in the order reminders, milestones, weekly summary, labelled and described', async () => {
  const html = await card();
  const found = switches(html);
  assert.equal(found.length, 3);
  assert.deepEqual(
    found.map((s) => attr(s, 'aria-checked')),
    ['false', 'true', 'false'],
  );
  const labels = found.map((s) =>
    byId(html, attr(s, 'aria-labelledby') ?? '-'),
  );
  assert.deepEqual(labels, [
    'Daily goal reminder',
    'Milestones and badges',
    'Weekly summary',
  ]);
  for (const s of found) {
    const described = byId(html, attr(s, 'aria-describedby') ?? '-');
    assert.ok(
      described && described.length > 20,
      'described by its description',
    );
  }
  // The settings section is labelled by its h3.
  const h3 = headingId(html, 'h3', 'Notification settings');
  assert.ok(h3, 'settings h3');
  assert.match(html, new RegExp(`<section[^>]*aria-labelledby="${h3.id}"`));
});

const consent = {
  en: 'All notifications are off until you turn them on. They appear only here on your Dashboard, not by email or push. Turning one off stops it right away and hides its notices. We keep a record of each time you turn one on or off.',
  ar: 'كل الإشعارات متوقفة حتى تشغّلها بنفسك. تظهر هنا في لوحة التحكم فقط، لا تصلك على البريد ولا كإشعارات فورية على جهازك. إيقاف أي نوع يوقفه فورًا ويخفي إشعاراته. نحتفظ بسجل لكل مرة تشغّل فيها نوعًا أو توقفه.',
};
const switchText = (locale: Locale, h: string, day: string) =>
  locale === 'en'
    ? [
        'Daily goal reminder',
        `One gentle reminder after ${h} your time, only on days you set a goal and have not met it yet.`,
        'Milestones and badges',
        'When you reach 10, 25, 50 or 100% of the Full Track or earn a new badge. Milestones you already reached are not sent.',
        'Weekly summary',
        `Every ${day}, a short count of your week. Skipped in weeks with no activity.`,
      ]
    : [
        'تذكير بهدف اليوم',
        `تذكير لطيف واحد بعد ${h} بتوقيتك، فقط في الأيام التي حددت فيها هدفًا ولم تكمله بعد.`,
        'الإنجازات والشارات',
        'عند وصولك إلى ١٠ أو ٢٥ أو ٥٠ أو ١٠٠٪ من المسار الكامل أو حصولك على شارة جديدة. لا تُرسل الإنجازات التي وصلت إليها سابقًا.',
        'الملخص الأسبوعي',
        `كل يوم ${day}، ملخص قصير بأرقام أسبوعك. لا يُرسل في الأسابيع التي بلا نشاط.`,
      ];

test('AC7: consent note, labels and descriptions match the spec in both languages, with the hour and day from the API', async () => {
  const { switchCopy } = await view();
  for (const [h, day, days] of [
    [18, 'saturday', { en: 'Saturday', ar: 'السبت' }],
    [20, 'friday', { en: 'Friday', ar: 'الجمعة' }],
  ] as const)
    for (const locale of ['en', 'ar'] as const) {
      const p = prefs({ reminderHour: h, summaryDay: day });
      const html = await card({ locale, preferences: ok(p) });
      assert.ok(has(html, consent[locale]), `${locale} consent note`);
      // The note is plain text above the switches, not hidden.
      assert.ok(
        html.indexOf(consent[locale].slice(0, 20)) <
          html.indexOf('role="switch"'),
      );
      const expected = switchText(locale, hour(h, locale), days[locale]);
      for (const piece of expected)
        assert.ok(has(html, piece), `${locale} ${h}/${day}: ${piece}`);
      const copy = squash(valuesOf(switchCopy(p, locale)).join('\n'));
      for (const piece of expected)
        assert.ok(copy.includes(squash(piece)), `switchCopy ${piece}`);
    }
});

test('AC8: a preferences error renders no switches and the matching banner', async () => {
  const failed = await card({ preferences: err('failed') });
  assert.equal(switches(failed).length, 0);
  assert.match(failed, /ui-banner ui-tone-warning/);
  assert.ok(
    has(failed, 'Notification settings could not be loaded. Try again later.'),
  );
  const unavailable = await card({ preferences: err('unavailable') });
  assert.equal(switches(unavailable).length, 0);
  assert.ok(
    text(unavailable).includes('Notifications are not available right now.'),
  );
  const ar = await card({ locale: 'ar', preferences: err('failed') });
  assert.equal(switches(ar).length, 0);
  assert.equal(text(ar).includes('could not be loaded'), false);
});

// Probe the Switch's returned element: its button's props and handler.
async function switchButton(props: Json) {
  const { Switch } = (await load('@elzero/ui')) as {
    Switch: (p: Json) => React.ReactElement;
  };
  let tree: React.ReactElement | null = null;
  const Probe = () => {
    tree = Switch(props);
    return tree;
  };
  const html = renderToStaticMarkup(createElement(Probe));
  const find = (node: unknown): Json | null => {
    if (!node || typeof node !== 'object') return null;
    if (Array.isArray(node)) {
      for (const child of node) {
        const hit = find(child);
        if (hit) return hit;
      }
      return null;
    }
    const p = (node as { props?: Json }).props;
    if (!p) return null;
    if (p.role === 'switch') return p;
    return find(p.children);
  };
  const button = find(tree);
  assert.ok(button, 'switch button');
  return { html, button };
}

test('AC9: @elzero/ui Switch busy sets aria-busy, stays enabled and ignores presses', async () => {
  const changes: boolean[] = [];
  const base = {
    checked: false,
    onChange: (next: boolean) => changes.push(next),
    label: 'Label',
    description: 'Description',
  };
  const busy = await switchButton({ ...base, busy: true });
  const tag = switches(busy.html)[0];
  assert.equal(attr(tag, 'aria-busy'), 'true');
  assert.equal(/\sdisabled(=|\s|>)/.test(tag), false, 'busy is not disabled');
  (busy.button.onClick as () => void)();
  assert.deepEqual(changes, [], 'a press while busy sends nothing');
  const idle = await switchButton(base);
  assert.equal(attr(switches(idle.html)[0], 'aria-busy'), undefined);
  (idle.button.onClick as () => void)();
  assert.deepEqual(changes, [true]);
  // disabled behaves as today.
  const off = await switchButton({ ...base, disabled: true });
  assert.match(switches(off.html)[0], /\sdisabled=""/);
  const src = readFileSync(
    new URL('../../../packages/ui/src/interactive.tsx', import.meta.url),
    'utf8',
  );
  assert.match(src, /busy\?: boolean/);
});

test('AC9: the card passes busy to each Switch, never disabled, and marks its own pending buttons aria-busy', () => {
  const src = cardSource();
  const uses = src.match(/<Switch\b[\s\S]*?\/>/g) ?? [];
  assert.ok(uses.length >= 1, '<Switch />');
  for (const use of uses) {
    assert.match(use, /\bbusy=/);
    assert.doesNotMatch(use, /\bdisabled=/);
  }
  assert.match(src, /aria-busy/, 'pending buttons are aria-busy');
  assert.match(src, /useTransition/);
});

test('AC10: a successful toggle re-reads the list and announces the on/off text', async () => {
  const on = await inCopy(
    (v) =>
      fillAny(v, 'Daily goal reminder') ===
      'Daily goal reminder on. New notices can take up to a minute to appear.',
    'on status text',
  );
  const off = await inCopy(
    (v) =>
      fillAny(v, 'Daily goal reminder') ===
      'Daily goal reminder off. Its notices no longer show here.',
    'off status text',
  );
  const src = cardSource();
  assert.match(src, /\bsetNotificationSwitchAction\(/);
  assert.ok(
    rereadIn(src, src.slice(src.indexOf('setNotificationSwitchAction('))),
  );
  for (const key of [leaf(on), leaf(off)]) assert.ok(src.includes(key), key);
  // Only one status line, and it is a plain role="status" hint.
  const html = await card();
  assert.equal((html.match(/role="status"/g) ?? []).length, 1);
  const status = html.match(/<\w+[^>]*role="status"[^>]*>/);
  assert.ok(status);
  assert.match(status[0], /class="[^"]*\bhint\b[^"]*"/, 'visible hint style');
});

test('AC11: a failed toggle keeps the saved state and shows a danger banner with the right text', async () => {
  const limited = await copyKey(
    'Too many changes in one minute. Wait a minute, then try again.',
  );
  const generic = await copyKey('Your change was not saved. Try again.');
  await copyKey('Notifications are not available right now.');
  const src = cardSource();
  assert.match(src, /tone="danger"/);
  assert.match(src, /'rate_limited'/);
  assert.ok(src.includes(leaf(limited)) && src.includes(leaf(generic)));
});

test('AC12: after a toggle the list shown is the re-read list', () => {
  const src = body(cardSource());
  // The toggle's success path stores the result of the fresh read.
  const toggle = src.slice(src.indexOf('setNotificationSwitchAction('));
  assert.ok(rereadIn(src, toggle.slice(0, 1200)), 'toggle re-reads');
  // Where the list is re-read, its result replaces the shown items.
  const load = src.indexOf('loadNotificationsAction(');
  assert.match(
    src.slice(load, load + 600),
    /set\w*(Items|List|Notices|Notifications)\w*\(/,
    'the re-read list replaces the shown items',
  );
});

// --- AC13-AC21: list, read state, count ---------------------------------------------

const expectedText = (item: (typeof four)[number], locale: Locale) => {
  const m = notificationMessages[item.kind];
  const params: Record<string, unknown> = { ...item.params };
  if (item.kind === 'milestone.badge')
    params.badge = badgeLabels.first_assignment[locale];
  return {
    title: fill(m.title[locale], params),
    body: fill(m.body[locale], params),
  };
};

test('AC13: each kind shows its localized title and body, with params filled, in both languages', async () => {
  const { noticeText } = await view();
  for (const locale of ['en', 'ar'] as const) {
    const html = await card({ locale });
    const h4s = titles(html);
    assert.equal(h4s.length, 4);
    for (const item of four) {
      const { title, body } = expectedText(item, locale);
      assert.ok(
        h4s.some((h) => latin(h.text) === squash(title)),
        `${locale} title ${title}`,
      );
      assert.ok(
        latin(text(html)).includes(squash(body)),
        `${locale} body ${body}`,
      );
      const helper = noticeText(item, locale);
      assert.equal(latin(helper.title), title);
      assert.equal(latin(helper.body), body);
    }
    assert.equal(text(html).includes('{'), false, 'no placeholder left');
  }
});

test('AC13: <time> carries the ISO createdAt and the time in the saved zone, else UTC with a UTC suffix', async () => {
  const { formatNoticeTime } = await view();
  const timeOf = (html: string) => {
    const at = html.indexOf(`dateTime="${createdAt}"`);
    assert.ok(at >= 0, '<time dateTime=ISO>');
    assert.match(html.slice(html.lastIndexOf('<', at), at), /<time\b/);
    const end = html.indexOf('</time>', at);
    return text(html.slice(html.indexOf('>', at) + 1, end + 60));
  };
  for (const locale of ['en', 'ar'] as const) {
    const cairo = await card({ locale, timeZone: 'Africa/Cairo' });
    assert.ok(
      timeOf(cairo).includes(squash(when(createdAt, locale, 'Africa/Cairo'))),
    );
    assert.equal(timeOf(cairo).includes('UTC'), false);
    assert.equal(
      formatNoticeTime(createdAt, locale, 'Africa/Cairo'),
      when(createdAt, locale, 'Africa/Cairo'),
    );
    for (const zone of [null, 'Not/AZone']) {
      const utc = await card({ locale, timeZone: zone });
      assert.ok(
        timeOf(utc).includes(squash(when(createdAt, locale, 'UTC'))),
        `${locale} ${zone}`,
      );
      assert.ok(timeOf(utc).includes('UTC'), `${locale} ${zone} suffix`);
      const formatted = formatNoticeTime(createdAt, locale, zone).trim();
      assert.ok(formatted.startsWith(when(createdAt, locale, 'UTC')));
      assert.ok(formatted.endsWith('UTC'), formatted);
    }
  }
});

test('AC14: badge notices use badgeLabels, fill {stage}, and never show an unknown id', async () => {
  const { noticeText } = await view();
  const item = (id: string) => ({ ...badge, params: { badge: id } });
  for (const locale of ['en', 'ar'] as const) {
    for (const [id, label] of [
      ['first_project', badgeLabels.first_project[locale]],
      ['placement_passed', badgeLabels.placement_passed[locale]],
      [
        'stage_complete:html',
        fill(badgeLabels.stage_complete[locale], { stage: 'html' }),
      ],
    ] as const) {
      const body = fill(notificationMessages['milestone.badge'].body[locale], {
        badge: label,
      });
      assert.equal(noticeText(item(id), locale).body, body, `${locale} ${id}`);
      const html = await card({
        locale,
        notifications: ok({ items: [item(id)] }),
      });
      assert.ok(has(html, body), `${locale} ${id} rendered`);
    }
    const unknown = noticeText(item('mystery_badge'), locale);
    assert.equal(JSON.stringify(unknown).includes('mystery_badge'), false);
    const html = await card({
      locale,
      notifications: ok({ items: [item('mystery_badge')] }),
    });
    assert.equal(html.includes('mystery_badge'), false, `${locale} raw id`);
    assert.equal(html.includes('mystery'), false);
    if (locale === 'en') {
      assert.equal(unknown.title, 'A new badge');
      assert.equal(unknown.body, 'You earned a new badge. Well done.');
      assert.ok(text(html).includes('You earned a new badge. Well done.'));
    } else {
      assert.match(unknown.title, arabic);
      assert.match(unknown.body, arabic);
    }
  }
});

test('AC15: unread notices show "New" and a "Mark as read" button named with the title; read ones show neither', async () => {
  const html = await card();
  assert.equal(badges(html).filter((b) => b === 'New').length, 2);
  const marks = buttons(html).filter((b) => b.text.startsWith('Mark as read'));
  assert.equal(marks.length, 2);
  for (const item of [reminder, badge])
    assert.ok(
      marks.some((b) =>
        b.text.includes(squash(expectedText(item, 'en').title)),
      ),
      `accessible name has ${item.kind} title`,
    );
  const allRead = await card({
    notifications: ok({ items: four.map((i) => ({ ...i, read: true })) }),
  });
  assert.equal(badges(allRead).includes('New'), false);
  assert.equal(
    buttons(allRead).some((b) => b.text.startsWith('Mark as read')),
    false,
  );
});

test('AC16: the unread badge counts read:false items, is absent at 0, and "Mark all as read" follows it', async () => {
  const { unreadCount } = await view();
  assert.equal(unreadCount(four), 2);
  assert.equal(unreadCount([]), 0);
  assert.equal(unreadCount(many(20)), 20);
  const html = await card();
  assert.ok(badges(html).includes('2 unread'));
  assert.equal(
    buttons(html).filter((b) => b.text === 'Mark all as read').length,
    1,
  );
  const none = await card({
    notifications: ok({ items: four.map((i) => ({ ...i, read: true })) }),
  });
  assert.equal(
    badges(none).some((b) => /unread/.test(b)),
    false,
  );
  assert.equal(
    buttons(none).some((b) => b.text === 'Mark all as read'),
    false,
  );
  const ar = await card({ locale: 'ar' });
  assert.ok(badges(ar).some((b) => /غير مقروء/.test(b) && /[2\u0662]/.test(b)));
});

test('AC17: the newest 5 render first, with "Show all (n)"; exactly 20 items add the latest-20 hint', async () => {
  const seven = await card({ notifications: ok({ items: many(7) }) });
  assert.equal(titles(seven).length, 5);
  assert.equal(
    buttons(seven).filter((b) => b.text === 'Show all (7)').length,
    1,
  );
  assert.equal(text(seven).includes('Showing your latest 20 notices.'), false);
  const five = await card({ notifications: ok({ items: many(5) }) });
  assert.equal(titles(five).length, 5);
  assert.equal(
    buttons(five).some((b) => b.text.startsWith('Show all')),
    false,
  );
  const twenty = await card({
    notifications: ok({ items: many(notificationsConfig.listLimit) }),
  });
  assert.equal(titles(twenty).length, 5);
  assert.ok(buttons(twenty).some((b) => b.text === 'Show all (20)'));
  assert.ok(text(twenty).includes('Showing your latest 20 notices.'));
  // Reveal is local: the handler moves focus and calls no action.
  const src = cardSource();
  assert.match(src, /\.focus\(/);
  const reveal = await copyKey('Show all ({n})').catch(() => null);
  if (reveal) assert.ok(src.includes(leaf(reveal)));
});

test('AC18: titles and the Latest heading are focus targets; mark-read announces "Marked as read."', async () => {
  const html = await card();
  for (const h of titles(html)) assert.match(h.attrs, /tabindex="-1"/);
  const latest = headingId(html, 'h3', 'Latest');
  assert.ok(latest, 'Latest h3');
  assert.match(latest.tag, /tabindex="-1"/);
  assert.match(html, new RegExp(`<ul[^>]*aria-labelledby="${latest.id}"`));
  const h2 = headingId(html, 'h2', 'Notifications');
  assert.ok(h2, 'card h2');
  assert.match(html, new RegExp(`<section[^>]*aria-labelledby="${h2.id}"`));
  const arH2 = headingId(await card({ locale: 'ar' }), 'h2', 'الإشعارات');
  assert.ok(arH2, 'Arabic card h2');
  const marked = await copyKey('Marked as read.');
  const src = cardSource();
  assert.match(src, /\bmarkNotificationReadAction\(/);
  assert.ok(src.includes(leaf(marked)));
});

test('AC19: not_found re-reads the list and says the notice is gone; other errors use a danger banner', async () => {
  const gone = await copyKey('This notice is no longer available.');
  const failed = await copyKey('Could not mark as read. Try again.');
  const src = body(cardSource());
  assert.match(src, /'not_found'/);
  assert.ok(src.includes(leaf(gone)) && src.includes(leaf(failed)));
  const mark = src.slice(src.indexOf('markNotificationReadAction('));
  assert.ok(rereadIn(src, mark.slice(0, 1200)), 'not_found re-reads the list');
});

test('AC20: mark-all announces "All notices marked as read." and errors use a danger banner', async () => {
  const all = await copyKey('All notices marked as read.');
  const src = cardSource();
  assert.match(src, /\bmarkAllNotificationsReadAction\(/);
  assert.ok(src.includes(leaf(all)));
  assert.match(src, /tone="danger"/);
  // No confirmation dialog.
  assert.doesNotMatch(src, /ModalDialog|confirm\(/);
});

test('AC21: the status line is emptied before each action', () => {
  const src = body(cardSource());
  const clear =
    /\w*(status|message|announce|notice|live|outcome)\w*\(\s*(null|''|""|undefined)?\s*\)/i;
  for (const name of [
    'setNotificationSwitchAction(',
    'markNotificationReadAction(',
    'markAllNotificationsReadAction(',
  ]) {
    const at = src.indexOf(name);
    assert.ok(at > 0, name);
    assert.match(
      src.slice(Math.max(0, at - 600), at),
      clear,
      `cleared before ${name}`,
    );
  }
});

// --- AC22-AC23: states and refresh ------------------------------------------------

test('AC22: empty, failed, 503 and 401 states', async () => {
  const off = await card({
    preferences: ok(prefs({ milestones: false })),
    notifications: ok({ items: [] }),
  });
  assert.ok(
    has(
      off,
      'Notifications are off. Turn one on below to get gentle notices here.',
    ),
  );
  const quiet = await card({ notifications: ok({ items: [] }) });
  assert.ok(
    has(
      quiet,
      'No notices yet. They appear here when there is something to tell you.',
    ),
  );
  assert.equal(text(quiet).includes('Notifications are off.'), false);
  const listFailed = await card({ notifications: err('failed') });
  assert.ok(
    text(listFailed).includes('Notices could not be loaded. Try again later.'),
  );
  assert.match(listFailed, /ui-banner ui-tone-warning/);
  assert.equal(switches(listFailed).length, 3, 'switches still work');
  for (const [p, n] of [
    [err('unavailable'), err('unavailable')],
    [ok(prefs()), err('unavailable')],
  ] as const) {
    const down = await card({ preferences: p, notifications: n });
    assert.ok(
      text(down).includes('Notifications are not available right now.'),
    );
    assert.match(down, /ui-banner ui-tone-warning/);
  }
  for (const locale of ['en', 'ar'] as const) {
    const out = await card({
      locale,
      preferences: err('unauthenticated'),
      notifications: err('unauthenticated'),
    });
    assert.ok(
      text(out).includes(habitsText[locale].signIn),
      `${locale} sign-in hint`,
    );
    assert.equal(switches(out).length, 0);
  }
});

test('AC23: no polling, no timer and no refresh button; the list is read only on load, after a toggle and after not_found', async () => {
  const src = body(cardSource());
  assert.doesNotMatch(
    src,
    /setInterval|setTimeout|router\.refresh|requestAnimationFrame/,
  );
  const { notificationsText } = await view();
  for (const value of valuesOf(notificationsText.en))
    assert.doesNotMatch(value, /\brefresh\b|\breload\b/i, value);
  // At most two re-reads: after a successful toggle and after a not_found.
  const loads = (src.match(/loadNotificationsAction\(/g) ?? []).length;
  assert.ok(
    loads >= 1 && loads <= 2,
    `loadNotificationsAction calls: ${loads}`,
  );
});

// --- AC24-AC26: language, CSS, platform ----------------------------------------------

test('AC24: notificationsText has the same keys in both languages, Arabic values in Arabic script', async () => {
  const { notificationsText } = await view();
  assert.deepEqual(
    keysOf(notificationsText.ar).sort(),
    keysOf(notificationsText.en).sort(),
  );
  for (const value of valuesOf(notificationsText.en))
    assert.ok(value.trim(), 'empty en value');
  const en = valuesOf(notificationsText.en);
  for (const value of valuesOf(notificationsText.ar)) {
    assert.ok(value.trim(), 'empty ar value');
    assert.ok(
      arabic.test(value) || (en.includes(value) && /^[A-Z]{2,6}$/.test(value)),
      `untranslated Arabic: ${value}`,
    );
  }
  for (const [day, ar] of [
    ['Saturday', 'السبت'],
    ['Friday', 'الجمعة'],
  ])
    assert.ok(
      valuesOf(notificationsText.en).includes(day) &&
        valuesOf(notificationsText.ar).includes(ar),
      `${day} in the day map`,
    );
});

test('AC24: an Arabic card shows no English copy', async () => {
  const { notificationsText } = await view();
  const shared = new Set(['UTC', 'GitHub']);
  const fragments = valuesOf(notificationsText.en)
    .flatMap((v) => v.split(/\{\w+\}/))
    .map((f) => f.trim())
    .filter((f) => /[A-Za-z]{3}/.test(f) && !shared.has(f));
  const states = [
    await card({
      locale: 'ar',
      notifications: ok({ items: [...four, ...many(18)].slice(0, 20) }),
      timeZone: null,
    }),
    await card({
      locale: 'ar',
      notifications: ok({
        items: [{ ...badge, params: { badge: 'mystery_badge' } }],
      }),
    }),
    await card({
      locale: 'ar',
      preferences: ok(prefs({ milestones: false })),
      notifications: ok({ items: [] }),
    }),
    await card({ locale: 'ar', notifications: ok({ items: [] }) }),
    await card({ locale: 'ar', notifications: err('failed') }),
    await card({
      locale: 'ar',
      preferences: err('failed'),
      notifications: err('unavailable'),
    }),
  ];
  for (const html of states) {
    const shown = text(html);
    for (const fragment of fragments)
      assert.equal(
        shown.includes(fragment),
        false,
        `English in ar: ${fragment}`,
      );
    for (const kind of Object.values(notificationMessages))
      assert.equal(shown.includes(kind.title.en), false, kind.title.en);
  }
});

test('AC25: the notifications CSS and the new files use tokens and logical properties only', () => {
  const css = source('./styles.css');
  const blocks = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(
    ([, selector]) => /\.notifications-/.test(selector),
  );
  assert.ok(blocks.length > 0, '.notifications-* rules exist');
  for (const [, selector, body] of blocks) {
    assert.doesNotMatch(body, /#[0-9a-f]{3,8}\b/i, `hex in ${selector}`);
    assert.doesNotMatch(
      body,
      /\b(rgba?|hsla?)\(/i,
      `colour literal in ${selector}`,
    );
    assert.doesNotMatch(
      body,
      /(^|[\s;])(margin|padding|border)-(left|right)\s*:|(^|[\s;])(left|right)\s*:|text-align\s*:\s*(left|right)/,
      `physical property in ${selector}`,
    );
  }
  for (const path of [cardPath, viewPath, actionsPath]) {
    assert.ok(existsSync(new URL(path, import.meta.url)), `${path} exists`);
    const src = source(path);
    assert.doesNotMatch(src, /['"`]#[0-9a-f]{3,8}['"`]/i, `hex in ${path}`);
    assert.doesNotMatch(src, /\b(rgba?|hsla?)\(/i, `colour literal in ${path}`);
    assert.doesNotMatch(src, /\bstyle=\{\{/, `inline style in ${path}`);
  }
});

test('AC26: no service worker, Notification API, push or manifest anywhere in apps/web', () => {
  cardSource();
  const root = new URL('../', import.meta.url);
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      if (['node_modules', '.next', 'dist'].includes(name)) continue;
      const path = `${dir}/${name}`;
      if (statSync(path).isDirectory()) walk(path);
      else if (
        /\.(tsx?|jsx?|mjs|json|webmanifest)$/.test(name) &&
        !/\.test\.ts$/.test(name) &&
        // React Router's own code, a string that only the closed frame of a
        // placement project runs: it calls its route list a manifest.
        name !== 'project-react-runtime.generated.ts'
      )
        files.push(path);
    }
  };
  walk(fileURLToPath(root).replace(/\/$/, ''));
  assert.ok(files.some((f) => f.endsWith('notifications-card.tsx')));
  for (const file of files) {
    assert.doesNotMatch(file, /manifest|(^|\/)sw\.js$/i, file);
    const src = readFileSync(file, 'utf8');
    assert.doesNotMatch(
      src,
      /serviceWorker|PushManager|\bNotification\(|Notification\.requestPermission|\bmanifest\b/,
      file,
    );
  }
});

// --- AC28: docs -------------------------------------------------------------------

test('AC28: README or docs/architecture.md describes the card, in-app only, off by default, the 60 s lag and the move with #85', () => {
  const docs = ['../../../README.md', '../../../docs/architecture.md']
    .map((p) => readFileSync(new URL(p, import.meta.url), 'utf8'))
    .join('\n\n');
  const paragraph = docs
    .split(/\n\s*\n/)
    .find((p) => /notifications card/i.test(p) && /#85/.test(p));
  assert.ok(paragraph, 'a paragraph on the notifications card that names #85');
  assert.match(paragraph, /\/settings/);
  assert.match(
    paragraph,
    /in-app|only on the Dashboard|no email|not by email/i,
  );
  assert.match(paragraph, /\boff\b/i);
  assert.match(paragraph, /60\s?s|60 seconds|a minute/i);
});

// --- Round 2 (review fixes): M1, M2 and the minors -------------------------------

test('M1: settleAction turns a rejected server action into unavailable and passes results through', async () => {
  const mod = await load(viewPath);
  const settleAction = mod.settleAction as
    (<T>(call: Promise<T>) => Promise<unknown>) | undefined;
  assert.equal(typeof settleAction, 'function', 'settleAction');
  for (const reason of [
    new Error('Failed to find Server Action "x"'),
    new TypeError('Failed to fetch'),
    'offline',
  ])
    assert.deepEqual(await settleAction!(Promise.reject(reason)), {
      ok: false,
      error: 'unavailable',
    });
  const saved = ok(prefs());
  assert.equal(await settleAction!(Promise.resolve(saved)), saved);
  const failed = err('rate_limited');
  assert.equal(await settleAction!(Promise.resolve(failed)), failed);
});

test('M1: every server action call and the list re-read are settled, and a thrown task is caught', () => {
  const src = body(cardSource());
  for (const name of [
    'loadNotificationsAction',
    'setNotificationSwitchAction',
    'markNotificationReadAction',
    'markAllNotificationsReadAction',
  ]) {
    const calls = src.match(new RegExp(`\\b${name}\\(`, 'g')) ?? [];
    const settled =
      src.match(new RegExp(`settleAction\\(\\s*${name}\\(`, 'g')) ?? [];
    assert.ok(calls.length > 0, name);
    assert.equal(settled.length, calls.length, `${name} is settled`);
  }
  // The transition's task never rethrows: a catch sits between its try and
  // finally, so React has nothing to send to an error boundary.
  assert.match(
    src,
    /try\s*\{\s*await\s+\w+\(\);?\s*\}\s*catch\b[\s\S]*?\}\s*finally\s*\{/,
  );
  // An idle card shows no danger banner.
  return card().then((html) =>
    assert.doesNotMatch(html, /ui-tone-danger|role="alert"/),
  );
});

test('M2: a failed action shows its one danger banner next to the control that failed', () => {
  const src = body(cardSource());
  assert.equal(
    (src.match(/tone="danger"/g) ?? []).length,
    1,
    'one danger banner in the card, shown in one place at a time',
  );
  const helper = src.match(
    /const\s+(\w+)\s*=\s*\([^)]*\)\s*=>[^;]*?tone="danger"/,
  )?.[1];
  assert.ok(helper, 'the danger banner comes from one placing helper');
  const call = (arg: string) => `${helper}(${arg})`;
  // Mark one read: inside that notice's <li>, after its button.
  const li = src.slice(src.indexOf('<li key={item.id}'));
  const liEnd = li.indexOf('</li>');
  assert.ok(liEnd > 0, 'notice <li>');
  const inLi = li.slice(0, liEnd);
  assert.ok(inLi.includes(call('`read:${item.id}`')), 'read error in its <li>');
  assert.ok(
    inLi.indexOf(call('`read:${item.id}`')) > inLi.lastIndexOf('</Button>'),
    'after the mark-read button',
  );
  // Mark all: under the header row, before the "Latest" heading.
  const head = src.indexOf('notifications-head');
  const latest = src.indexOf('id="notifications-latest"');
  const headEnd = src.indexOf('</div>', src.indexOf('{t.markAll}', head));
  const allAt = src.indexOf(call("'all'"));
  assert.ok(head > 0 && latest > head, 'header and Latest heading');
  assert.ok(
    allAt > headEnd && allAt < latest,
    'mark-all error under the header',
  );
  // A switch: inside the settings, after the switch rows.
  const settings = src.slice(
    src.lastIndexOf('<Switch'),
    src.indexOf('const settingsPart'),
  );
  assert.ok(settings.includes(`${helper}(`), 'switch error after the switches');
  assert.match(settings, /switch:/);
  // Nothing in the gap between the status line and the settings section.
  const status = src.indexOf('role="status"');
  const between = src.slice(status, src.indexOf('<section', status));
  assert.equal(between.includes(`${helper}(`), false);
  assert.equal(between.includes('tone="danger"'), false);
});

test('Round 2: a 401 asks to sign in again, mark-all has its own failure text, an ignored press says why', async () => {
  const signIn = await copyKey('Sign in again to save this change.');
  const markAll = await copyKey('Could not mark all as read. Try again.');
  const wait = await copyKey(
    'Still saving your last change. Try again in a moment.',
  );
  const { notificationsText } = await view();
  for (const key of [signIn, markAll, wait])
    assert.match(String(notificationsText.ar[leaf(key)]), arabic, key);
  const src = body(cardSource());
  const unauth = src.indexOf("'unauthenticated'");
  assert.ok(unauth > 0, 'unauthenticated is mapped');
  assert.ok(
    src.slice(unauth, unauth + 200).includes(leaf(signIn)),
    'to the sign-in text',
  );
  const all = src.indexOf('markAllNotificationsReadAction(');
  assert.ok(src.slice(all, all + 400).includes(leaf(markAll)));
  assert.ok(src.includes(leaf(wait)), 'ignored press note');
  // A busy cursor on the card's controls while an action runs.
  const css = source('./styles.css');
  assert.match(
    css,
    /\.notifications-[^{}]*(aria-busy|busy)[^{}]*\{[^{}]*cursor:\s*progress/,
  );
});

test('Round 2: the settings section is described by the consent note', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await card({ locale });
    const section = html.match(
      /<section[^>]*class="notifications-settings"[^>]*>/,
    )?.[0];
    assert.ok(section, 'settings section');
    const id = attr(section, 'aria-describedby');
    assert.ok(id, 'aria-describedby');
    assert.equal(byId(html, id)?.trim(), consent[locale]);
    // Only the section, not each switch, points at the note.
    for (const s of switches(html))
      assert.notEqual(attr(s, 'aria-describedby'), id);
  }
  const failed = await card({ preferences: err('failed') });
  const section = failed.match(/<section[^>]*notifications-settings[^>]*>/);
  assert.ok(section);
  assert.equal(attr(section[0], 'aria-describedby'), undefined);
});
