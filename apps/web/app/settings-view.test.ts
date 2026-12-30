import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as React from 'react';
import {
  createElement,
  Fragment,
  type ReactElement,
  type ReactNode,
} from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import {
  communityStatusSchema,
  notificationPreferencesResponseSchema,
  preferencesResponseSchema,
  releaseHistoryResponseSchema,
  type CommunityStatus,
  type NotificationPreferencesResponse,
  type PreferencesResponse,
  type ReleaseHistory,
} from '@elzero/shared';
import { habitsText } from './habits-view';
import { notificationsText, switchCopy } from './notifications-view';
import { fileText } from './test-pins';

// #85a: the settings page /settings. Spec: .abdy/jobs/85/spec.md.
// Contract (beyond the spec text, which names the files):
// - settings/settings-board.tsx (server) exports SettingsView({ locale,
//   theme, motion, saved, notifications, community, releases, timeZones,
//   actions: { display, study, notify } }), SettingsHeader({ locale }) and
//   SettingsSignedOut({ locale }). `saved`, `notifications`, `community` and
//   `releases` are the api-client results ({ ok: true, data } | { ok: false,
//   error }); `motion` is 'reduce' | 'system'.
// - settings/settings-copy.ts exports settingsText ({ en, ar }, each with
//   `title`), publishedDateText(locale, iso, timeZone | null),
//   studyPatch(saved, form) and saveErrorText(locale, kind). `form` holds the
//   raw field values as strings: { timeZone, dailyMinutesGoal,
//   dailyTasksGoal } ('' when empty); studyPatch returns the patch object.
//   publishedDateText and saveErrorText may return a string or a node; the
//   tests read their text.
// - settings/actions.ts exports saveDisplayAction(field, value) and
//   saveStudyAction(patch); both return { ok: true, ... } or { ok: false,
//   error } with the api-preferences error kinds.
// - Every labelled row of the display and content cards (language, theme,
//   version, community, export, deletion) is a `.settings-row` element.
// - The h1 is styled through `.settings-header h1` or `.settings-title`; the
//   time zone select through `#settings-time-zone`, `.settings-time-zone` or a
//   `.settings-… select` selector.
// There is no DOM library here, so interactive facts (pending state, refresh,
// the device writes, focus) are read from the island sources; Hana checks
// them live (AC 33).

// --- Harness -----------------------------------------------------------------

// The .tsx files run as CommonJS under tsx with classic JSX, so provide React
// globally and resolve @elzero/ui to its built entry, as in the 84a/84b tests.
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
// A fixed session stands in for the Supabase one; `session.value = null`
// means signed out.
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
// next/headers outside a request: a cookie jar that records writes.
type CookieWrite = { name: string; value: string; options: unknown };
const jar = new Map<string, string>();
const cookieWrites: CookieWrite[] = [];
const nextHeaders = requireHere.resolve('next/headers');
requireHere.cache[nextHeaders] = {
  id: nextHeaders,
  filename: nextHeaders,
  loaded: true,
  exports: {
    cookies: async () => ({
      get: (name: string) =>
        jar.has(name) ? { name, value: jar.get(name)! } : undefined,
      set: (name: string, value: string, options?: unknown) => {
        cookieWrites.push({ name, value, options });
        jar.set(name, value);
      },
    }),
    headers: async () => new Headers(),
  },
} as never;
const resetCookies = (locale: Locale = 'en') => {
  jar.clear();
  cookieWrites.length = 0;
  jar.set('elzero-locale', locale);
};

type Mod = Record<string, unknown>;
// Modules that do not exist yet are loaded lazily, so each test fails alone.
const load = (path: string) => import(path) as Promise<Mod>;
async function exported<T>(path: string, name: string): Promise<T> {
  const mod = await load(path);
  assert.equal(typeof mod[name], 'function', `${path} exports ${name}`);
  return mod[name] as T;
}
const DIR = './settings/';
const BOARD = `${DIR}settings-board`;
const COPY = `${DIR}settings-copy`;
const ACTIONS = `${DIR}actions`;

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
    .replace(/\(\s+/g, '(')
    .replace(/\s+([).,:،؛;…])/g, '$1')
    .trim();
const wrap = (element: ReactElement) =>
  clean(
    renderToStaticMarkup(
      createElement(
        AppRouterContext.Provider,
        { value: router as never },
        element,
      ),
    ),
  );
/** The text of a string or React node returned by a copy helper. */
const plain = (node: unknown) =>
  textOf(
    clean(
      renderToStaticMarkup(createElement(Fragment, null, node as ReactNode)),
    ),
  );
const markup = (node: unknown) =>
  clean(renderToStaticMarkup(createElement(Fragment, null, node as ReactNode)));
const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');
const readOr = (path: string) => {
  try {
    return read(path);
  } catch {
    return '';
  }
};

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
function byClass(html: string, name: string): string {
  const match = classRe(name).exec(html);
  assert.ok(match, `no .${name}`);
  return outer(html, match.index);
}
const allByClass = (html: string, name: string) =>
  [...html.matchAll(classRe(name))].map((m) => outer(html, m.index));
const hasClass = (html: string, name: string) => classRe(name).test(html);
const indexOfClass = (html: string, name: string) =>
  html.search(new RegExp(classRe(name).source));
/** The card labelled by the h2 whose text is `title`. */
function card(html: string, title: string): string {
  const h2 = [
    ...withoutDialogs(html).matchAll(/<h2\b([^>]*)>([\s\S]*?)<\/h2>/g),
  ].find((m) => textOf(m[2]!) === title);
  assert.ok(h2, `no h2 "${title}"`);
  const id = h2[1]!.match(/\bid="([^"]+)"/)?.[1];
  assert.ok(id, `h2 "${title}" has no id`);
  const at = html.indexOf(`aria-labelledby="${id}"`);
  assert.ok(at >= 0, `nothing is labelled by h2 "${title}"`);
  return outer(html, html.lastIndexOf('<', at));
}
/** The reused release dialog has its own h2; it is closed on render. */
const withoutDialogs = (html: string) =>
  html.replace(/<dialog\b[\s\S]*?<\/dialog>/g, '');
const attr = (attrs: string, name: string) =>
  attrs.match(new RegExp(`\\b${name}="([^"]*)"`, 'i'))?.[1];
const links = (html: string) =>
  [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map((m) => ({
    attrs: m[1]!,
    href: attr(m[1]!, 'href') ?? '',
    text: textOf(m[2]!),
  }));
const headings = (html: string) =>
  [...withoutDialogs(html).matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/g)].map(
    (m) => `h${m[1]} ${textOf(m[2]!)}`,
  );
const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Every role="switch": its checked state and the text of its label. */
const switches = (html: string) =>
  [...html.matchAll(/<button\b([^>]*\brole="switch"[^>]*)>/g)].map((m) => {
    const labelId = attr(m[1]!, 'aria-labelledby') ?? '';
    const label = html.match(
      new RegExp(
        `<[a-z]+\\b[^>]*\\bid="${escapeRe(labelId)}"[^>]*>([\\s\\S]*?)</`,
      ),
    )?.[1];
    return {
      attrs: m[1]!,
      checked: attr(m[1]!, 'aria-checked'),
      label: textOf(label ?? ''),
    };
  });
/** The first .settings-row whose text holds `label`. */
function row(html: string, label: string): string {
  const found = allByClass(html, 'settings-row').find((r) =>
    textOf(r).includes(label),
  );
  assert.ok(found, `no .settings-row with "${label}"`);
  return found;
}
const options = (html: string) =>
  [...html.matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/g)].map((m) => ({
    value: attr(m[1]!, 'value'),
    selected: /\bselected=""/.test(m[1]!),
    text: m[2]!,
  }));
const inputs = (html: string) =>
  [...html.matchAll(/<input\b([^>]*?)\/?>/g)].map((m) => m[1]!);
/** The text of the <label for="id">. */
const labelFor = (html: string, id: string) =>
  textOf(
    html.match(
      new RegExp(
        `<label\\b[^>]*\\bfor="${escapeRe(id)}"[^>]*>([\\s\\S]*?)</label>`,
      ),
    )?.[1] ?? '',
  );
const svgCount = (html: string) => (html.match(/<svg\b/g) ?? []).length;
const banners = (html: string) =>
  (html.match(/class="ui-banner ui-tone-/g) ?? []).length;
/** Run with process.env.TZ set, then restore it. */
async function inZone<T>(zone: string, run: () => T | Promise<T>) {
  const before = process.env.TZ;
  process.env.TZ = zone;
  try {
    return await run();
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
}

// --- Fixtures ----------------------------------------------------------------

type Locale = 'en' | 'ar';
type Result<T> = { ok: true; data: T } | { ok: false; error: string };
const ok = <T>(data: T) => ({ ok: true as const, data });
const failed = (error: string) => ({ ok: false as const, error });

// Release ids, held apart from any name the secret scan watches.
const releaseNow = '8a1c4f20-3b5d-4e6f-9a7b-1c2d3e4f5a01';
const releaseBefore = '8a1c4f20-3b5d-4e6f-9a7b-1c2d3e4f5a02';
const releaseCursor = '8a1c4f20-3b5d-4e6f-9a7b-1c2d3e4f5a03';
const releaseLabel = 'Front-End spring release';
const alias = 'quiet-falcon';

const savedData = (over: Partial<PreferencesResponse> = {}) =>
  preferencesResponseSchema.parse({
    locale: 'en',
    theme: 'light',
    timeZone: 'Africa/Cairo',
    dailyMinutesGoal: 45,
    dailyTasksGoal: 3,
    onboardingCompletedAt: '2026-11-01T08:00:00.000Z',
    ...over,
  });
const notifyData = (over: Partial<NotificationPreferencesResponse> = {}) =>
  notificationPreferencesResponseSchema.parse({
    reminders: true,
    milestones: false,
    weeklySummary: true,
    reminderHour: 18,
    summaryDay: 'sunday',
    ...over,
  });
const joined = (): CommunityStatus =>
  communityStatusSchema.parse({ joined: true, alias });
const notJoined = (): CommunityStatus =>
  communityStatusSchema.parse({ joined: false, invitation_eligible: true });
const releasesData = (current = true): ReleaseHistory =>
  releaseHistoryResponseSchema.parse({
    current: current
      ? {
          id: releaseNow,
          label: releaseLabel,
          publishedAt: '2026-12-13T22:30:00Z',
        }
      : null,
    prior: current
      ? [
          {
            id: releaseBefore,
            label: 'Front-End autumn release',
            publishedAt: '2026-10-01T09:00:00Z',
          },
        ]
      : [],
    nextCursor: current ? releaseCursor : null,
  });
const zones = [
  'Africa/Cairo',
  'America/New_York',
  'Asia/Riyadh',
  'Europe/London',
];

type Props = {
  locale?: Locale;
  theme?: 'light' | 'dark';
  motion?: 'reduce' | 'system';
  saved?: Result<PreferencesResponse>;
  notifications?: Result<NotificationPreferencesResponse>;
  community?: Result<CommunityStatus>;
  releases?: Result<ReleaseHistory>;
  timeZones?: string[];
};
const stubActions = {
  display: async () => ({ ok: true }),
  study: async () => ({ ok: true, data: savedData() }),
  notify: async () => ({ ok: true, data: notifyData() }),
};
async function render(props: Props = {}) {
  const View = await exported<React.FC<Record<string, unknown>>>(
    BOARD,
    'SettingsView',
  );
  return wrap(
    createElement(View, {
      locale: 'en',
      theme: 'light',
      motion: 'system',
      saved: ok(savedData()),
      notifications: ok(notifyData()),
      community: ok(joined()),
      releases: ok(releasesData()),
      timeZones: zones,
      actions: stubActions,
      ...props,
    }),
  );
}
async function renderSignedOut(locale: Locale) {
  const SignedOut = await exported<React.FC<Record<string, unknown>>>(
    BOARD,
    'SettingsSignedOut',
  );
  return wrap(createElement(SignedOut, { locale }));
}
async function renderHeader(locale: Locale) {
  const Header = await exported<React.FC<Record<string, unknown>>>(
    BOARD,
    'SettingsHeader',
  );
  return wrap(createElement(Header, { locale }));
}
async function renderLoading(locale: Locale) {
  resetCookies(locale);
  const mod = await load(`${DIR}loading`);
  assert.equal(typeof mod.default, 'function', 'loading.tsx default export');
  const element = await (mod.default as () => Promise<ReactElement>)();
  return wrap(element);
}

// Expected copy (spec text).
const t = {
  en: {
    eyebrow: 'Preferences and privacy',
    h1: 'Settings',
    lead: 'Your settings are private and are never shown to other learners.',
    loading: 'Loading your settings…',
    display: 'Display and accessibility',
    content: 'Content and privacy',
    study: 'Study preferences',
    notify: 'In-app notifications',
    language: 'Language and direction',
    accountDevice: 'Saved to your account and this device.',
    switchTo: 'Switch to',
    other: 'العربية',
    otherLang: 'ar',
    theme: 'Theme',
    toDark: 'Dark theme',
    toLight: 'Light theme',
    motion: 'Reduce motion',
    motionHint:
      'On this device only. When off, your system setting is followed.',
    buddy: 'Show the study buddy',
    buddyHint: 'On this device only.',
    buddyBlocked: 'This choice could not be saved on this device.',
    version: 'Published content version',
    publishedUtc: 'Published on December 13, 2026',
    publishedCairo: 'Published on December 14, 2026',
    noVersion: 'No version has been published yet.',
    versionFailed: 'The content version could not be loaded.',
    noSwitching: 'Choosing or switching versions is not available yet.',
    history: 'Release history',
    community: 'Community visibility',
    listed: `You appear on the leaderboard as ${alias}.`,
    notListed:
      'You are not listed in the community. Nobody sees you unless you join.',
    communityFailed: 'Community status could not be loaded.',
    manage: 'Manage visibility',
    exportLabel: 'Export your data',
    // #40 40f (AC-16): export is built; deletion is an owner step.
    exportText: 'Download a copy of your data as a file.',
    exportButton: 'Download my data',
    deleteLabel: 'Delete your account',
    deleteText: 'Email the site owner to delete your account.',
    privacy:
      'This page never shows your email or name, and your settings are never shared with other learners.',
    zone: 'Time zone',
    notSet: 'Not set',
    zoneHint: 'Used for your day and your dates. Without it, UTC is used.',
    minutes: 'Daily minutes goal',
    minutesHint: 'From 5 to 480 minutes',
    tasks: 'Daily tasks goal',
    tasksHint: 'From 1 to 20 tasks',
    notSetNow: 'Not set now.',
    save: 'Save',
    noChanges: 'No changes to save.',
    studySaved: 'Study preferences saved.',
    dashboardOnly:
      'Notices appear on the dashboard only and are never emailed.',
    signedOut: 'Sign in to manage your settings.',
    signIn: 'Sign in',
    topBar:
      'You can change the language and theme from the top bar without an account.',
    errors: {
      invalid: 'Some values are not valid.',
      unauthenticated: 'Your session has ended. Sign in again.',
      unavailable: 'Saving is not available right now. Try again later.',
      failed: 'Could not save. Try again.',
    },
  },
  ar: {
    eyebrow: 'التفضيلات والخصوصية',
    h1: 'الإعدادات',
    lead: 'إعداداتك خاصة بك ولا تظهر لأي متعلم آخر.',
    loading: 'جارٍ تحميل الإعدادات…',
    display: 'العرض وسهولة الاستخدام',
    content: 'المحتوى والخصوصية',
    study: 'تفضيلات المذاكرة',
    notify: 'الإشعارات داخل التطبيق',
    language: 'اللغة والاتجاه',
    accountDevice: 'يُحفظ في حسابك وعلى هذا الجهاز.',
    switchTo: 'التبديل إلى',
    other: 'English',
    otherLang: 'en',
    theme: 'المظهر',
    toDark: 'الوضع الداكن',
    toLight: 'الوضع الفاتح',
    motion: 'تقليل الحركة',
    motionHint: 'على هذا الجهاز فقط. عند الإيقاف يُتّبع إعداد نظامك.',
    buddy: 'إظهار رفيق المذاكرة',
    buddyHint: 'على هذا الجهاز فقط.',
    buddyBlocked: 'تعذّر حفظ هذا الاختيار على هذا الجهاز.',
    version: 'نسخة المحتوى المنشورة',
    publishedUtc: 'نُشرت في ١٣ ديسمبر ٢٠٢٦',
    publishedCairo: 'نُشرت في ١٤ ديسمبر ٢٠٢٦',
    noVersion: 'لم تُنشر أي نسخة بعد.',
    versionFailed: 'تعذّر تحميل نسخة المحتوى.',
    noSwitching: 'اختيار نسخة أو الانتقال بين النسخ غير متاح بعد.',
    history: 'سجل الإصدارات',
    community: 'الظهور في المجتمع',
    listed: `تظهر في لوحة الترتيب باسمك المستعار ${alias}.`,
    notListed: 'لا تظهر في المجتمع. لا يراك أحد ما لم تنضم بنفسك.',
    communityFailed: 'تعذّر تحميل حالة المجتمع.',
    manage: 'إدارة الظهور',
    exportLabel: 'تصدير بياناتك',
    exportText: 'نزّل نسخة من بياناتك في ملف.',
    exportButton: 'تنزيل بياناتي',
    deleteLabel: 'حذف الحساب',
    deleteText: 'راسل صاحب الموقع لحذف حسابك.',
    privacy:
      'لا تعرض هذه الصفحة بريدك الإلكتروني أو اسمك، ولا ترسل إعداداتك إلى أي متعلم آخر.',
    zone: 'المنطقة الزمنية',
    notSet: 'غير محددة',
    zoneHint: 'تُستخدم لتحديد يومك وتواريخك. بدونها تُستخدم UTC.',
    minutes: 'هدف الدقائق اليومي',
    minutesHint: 'من ٥ إلى ٤٨٠ دقيقة',
    tasks: 'هدف المهام اليومي',
    tasksHint: 'من ١ إلى ٢٠ مهمة',
    notSetNow: 'غير محدد الآن.',
    save: 'حفظ',
    noChanges: 'لا تغييرات لحفظها.',
    studySaved: 'حُفظت تفضيلات المذاكرة.',
    dashboardOnly: 'تظهر الإشعارات في لوحة التحكم فقط، ولا تُرسل بالبريد.',
    signedOut: 'سجّل الدخول لإدارة إعداداتك.',
    signIn: 'تسجيل الدخول',
    topBar: 'يمكنك تغيير اللغة والمظهر من الشريط العلوي دون حساب.',
    errors: {
      invalid: 'بعض القيم غير صالحة.',
      unauthenticated: 'انتهت جلستك. سجّل الدخول مرة أخرى.',
      unavailable: 'الحفظ غير متاح الآن. حاول لاحقًا.',
      failed: 'تعذّر الحفظ. حاول مرة أخرى.',
    },
  },
} as const;
const locales = ['en', 'ar'] as const;
const loginNext = '/login?next=%2Fsettings';

// --- Fetch stub ----------------------------------------------------------------

type Call = { url: string; method: string; body: unknown };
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
      body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body,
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
const problem = (status: number, code: string) =>
  json(status, { code, message: code, requestId: 'req-1' });
/** Answers every read the page makes, by path. */
const pageApi = (call: Call) => {
  const path = new URL(call.url).pathname;
  if (path === '/v1/me/preferences') return json(200, savedData());
  if (path === '/v1/notification-preferences') return json(200, notifyData());
  if (path === '/v1/community') return json(200, joined());
  if (path === '/v1/tracks/front-end/releases')
    return json(200, releasesData());
  return problem(404, 'not_found');
};

// --- AC 1: page ------------------------------------------------------------------

test('AC1: the page source checks sign-in first, then makes the four reads in one Promise.all and wires the three actions', () => {
  const page = read('./settings/page.tsx');
  assert.doesNotMatch(page, /^\s*['"]use client['"]/m);
  assert.match(
    page,
    /export async function generateMetadata\b[\s\S]*settingsText\[[^\]]+\]\.title[\s\S]*\| Elzero Learning Companion/,
  );
  assert.match(
    page,
    /await Promise\.all\(\[\s*getPreferences\(\),\s*getSignedIn\(\),?\s*\]\)/,
  );
  const out = page.search(
    /if \(!\w+\)\s*return\s*\(?\s*<SettingsSignedOut\s+locale=\{locale\}\s*\/>/,
  );
  assert.ok(out >= 0, 'signed out renders SettingsSignedOut');
  const reads = page.match(
    /await Promise\.all\(\[\s*getSavedPreferences\(\),\s*getNotificationPreferences\(\),\s*getCommunity\(\),\s*getReleaseHistory\(null\),?\s*\]\)/,
  );
  assert.ok(reads, 'one Promise.all with the four reads in order');
  assert.ok(page.indexOf(reads[0]) > out, 'the reads come after the check');
  for (const call of [
    'getSavedPreferences(',
    'getNotificationPreferences(',
    'getCommunity(',
    'getReleaseHistory(',
  ])
    assert.equal(page.split(call).length - 1, 1, `${call} once`);
  assert.equal(
    (page.match(/Promise\.all\(/g) ?? []).length,
    2,
    'no waterfall: two Promise.all and nothing else awaited in sequence',
  );
  assert.match(page, /<SettingsView\b/);
  assert.match(page, /timeZones=\{Intl\.supportedValuesOf\('timeZone'\)\}/);
  assert.match(page, /display:\s*saveDisplayAction\b/);
  assert.match(page, /study:\s*saveStudyAction\b/);
  assert.match(page, /notify:\s*setNotificationSwitchAction\b/);
  assert.match(
    page,
    /import\s*\{[^}]*\bsaveDisplayAction\b[^}]*\}\s*from\s*'\.\/actions'/,
  );
  assert.match(
    page,
    /import\s*\{[^}]*\bsetNotificationSwitchAction\b[^}]*\}\s*from\s*'\.\.\/dashboard\/actions'/,
  );
  for (const prop of [
    'locale',
    'theme',
    'motion',
    'saved',
    'notifications',
    'community',
    'releases',
  ])
    assert.match(page, new RegExp(`\\b${prop}=\\{`), `prop ${prop}`);
});

test('AC1: generateMetadata names the page from settingsText in both languages', async () => {
  const generateMetadata = await exported<() => Promise<{ title: string }>>(
    `${DIR}page`,
    'generateMetadata',
  );
  for (const locale of locales) {
    resetCookies(locale);
    const meta = await generateMetadata();
    assert.equal(meta.title, `${t[locale].h1} | Elzero Learning Companion`);
  }
  const settingsText = (await load(COPY)).settingsText as Record<
    Locale,
    { title: string }
  >;
  assert.equal(settingsText.en.title, 'Settings');
  assert.equal(settingsText.ar.title, 'الإعدادات');
});

test('AC1 and AC20: signed out, the page renders the signed-out block and makes no API call', async () => {
  const mod = await load(`${DIR}page`);
  assert.equal(typeof mod.default, 'function', 'page default export');
  const Page = mod.default as () => Promise<ReactElement>;
  for (const locale of locales) {
    resetCookies(locale);
    const { result, calls } = await withFetch(pageApi, async () => {
      session.value = null;
      return wrap(await Page());
    });
    assert.equal(calls.length, 0, `${locale}: no request when signed out`);
    assert.ok(textOf(result).includes(t[locale].signedOut));
    assert.ok(!hasClass(result, 'settings-card'));
  }
});

test('AC1: signed in, the page makes exactly the four GET reads and renders all four cards', async () => {
  const mod = await load(`${DIR}page`);
  const Page = mod.default as () => Promise<ReactElement>;
  resetCookies('en');
  const { result, calls } = await withFetch(pageApi, async () =>
    wrap(await Page()),
  );
  assert.deepEqual(
    calls.map((c) => `${c.method} ${new URL(c.url).pathname}`).sort(),
    [
      'GET /v1/community',
      'GET /v1/me/preferences',
      'GET /v1/notification-preferences',
      'GET /v1/tracks/front-end/releases',
    ],
  );
  assert.equal(
    new URL(calls.find((c) => c.url.includes('releases'))!.url).search,
    '',
  );
  for (const title of [t.en.display, t.en.content, t.en.study, t.en.notify])
    card(result, title);
  // The real zone list reaches the select.
  const select = options(card(result, t.en.study));
  assert.ok(select.length >= 100, 'Intl.supportedValuesOf list');
  assert.ok(select.some((o) => o.value === 'Africa/Cairo' && o.selected));
});

// --- AC 2: loading ------------------------------------------------------------------

test('AC2: loading.tsx shows the header and a status line, with no animation', async () => {
  const source = read('./settings/loading.tsx');
  assert.match(source, /<SettingsHeader\s+locale=\{locale\}\s*\/>/);
  assert.match(source, /<p role="status">/);
  assert.doesNotMatch(source, /spinner|animate|animation|skeleton/i);
  for (const locale of locales) {
    const html = await renderLoading(locale);
    const section = byClass(html, 'settings-page');
    assert.match(section, /^<section\b[^>]*class="[^"]*\bpage-content\b/);
    assert.deepEqual(headings(html), [`h1 ${t[locale].h1}`]);
    const status = html.match(/<p role="status">([\s\S]*?)<\/p>/)?.[1];
    assert.equal(textOf(status ?? ''), t[locale].loading, locale);
    assert.ok(!hasClass(html, 'settings-card'));
  }
});

// --- AC 3, 9: shell and milestones ---------------------------------------------------

test('AC3: the shell links the Settings nav item to /settings; it is no longer "Soon"', () => {
  const shell = read('./shell.tsx');
  assert.match(
    shell,
    /navEntry\(\s*\{\s*icon:\s*'settings',\s*href:\s*'\/settings'\s*\},\s*s\.settings\s*\)/,
  );
  assert.doesNotMatch(shell, /navEntry\(\s*\{\s*icon:\s*'settings'\s*\}\s*,/);
});

test('AC9: milestones exports mascotChangeEvent and the shell listens for it and for storage', async () => {
  const milestones = await load('./milestones');
  assert.equal(milestones.mascotChangeEvent, 'elzero-mascot-change');
  assert.equal(milestones.mascotStorageKey, 'elzero-mascot-hidden');
  const shell = read('./shell.tsx');
  assert.match(
    shell,
    /import\s*\{[^}]*\bmascotChangeEvent\b[^}]*\}\s*from\s*'\.\/milestones'/,
  );
  assert.match(shell, /addEventListener\(\s*mascotChangeEvent\b/);
  assert.match(shell, /removeEventListener\(\s*mascotChangeEvent\b/);
  assert.match(shell, /addEventListener\(\s*'storage'/);
  assert.match(shell, /removeEventListener\(\s*'storage'/);
});

// --- AC 4, 5, 25: header, layout and outline ------------------------------------------

test('AC4: the header holds the eyebrow with a hidden dot, the h1 and the lead (AR, EN)', async () => {
  for (const locale of locales)
    for (const html of [await render({ locale }), await renderHeader(locale)]) {
      const header = byClass(html, 'settings-header');
      assert.match(header, /^<header\b/);
      const eyebrow = byClass(header, 'eyebrow');
      assert.equal(textOf(eyebrow), t[locale].eyebrow);
      assert.match(eyebrow, /aria-hidden="true"/, 'the dot is hidden');
      assert.equal(
        textOf(header.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/)?.[1] ?? ''),
        t[locale].h1,
      );
      const lead = [...header.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/g)].map((m) =>
        textOf(m[1]!),
      );
      assert.ok(lead.includes(t[locale].lead), `${locale}: lead`);
      assert.ok(
        textOf(header).indexOf(t[locale].eyebrow) <
          textOf(header).indexOf(t[locale].h1),
      );
    }
  const html = await render();
  const section = byClass(html, 'settings-page');
  assert.match(section, /^<section\b[^>]*class="[^"]*\bpage-content\b/);
});

test('AC5: the grid follows the header and holds display, content, study, notifications in DOM order', async () => {
  for (const locale of locales) {
    const html = await render({ locale });
    const grid = byClass(html, 'settings-grid');
    assert.ok(
      indexOfClass(html, 'settings-header') <
        indexOfClass(html, 'settings-grid'),
    );
    const order = [
      'settings-display',
      'settings-content',
      'settings-study',
      'settings-notifications',
    ].map((name) => indexOfClass(grid, name));
    assert.ok(
      order.every((i) => i >= 0),
      `${locale}: all four cards`,
    );
    assert.deepEqual(
      [...order].sort((a, b) => a - b),
      order,
      'DOM order',
    );
    assert.equal(allByClass(grid, 'settings-card').length, 4);
  }
});

test('AC25: one h1, one h2 per card in DOM order, every svg hidden, every field labelled, no positive tabindex', async () => {
  const states: Props[] = [
    {},
    { saved: failed('failed') },
    { notifications: failed('unavailable') },
    { community: failed('unavailable'), releases: failed('unavailable') },
  ];
  for (const locale of locales)
    for (const state of states) {
      const html = await render({ locale, ...state });
      assert.deepEqual(headings(html), [
        `h1 ${t[locale].h1}`,
        `h2 ${t[locale].display}`,
        `h2 ${t[locale].content}`,
        `h2 ${t[locale].study}`,
        `h2 ${t[locale].notify}`,
      ]);
      for (const svg of html.match(/<svg\b[^>]*>/g) ?? [])
        assert.match(svg, /aria-hidden="true"/, `${locale}: ${svg}`);
      for (const field of [
        ...inputs(html).filter((f) => attr(f, 'type') !== 'hidden'),
        ...[...html.matchAll(/<select\b([^>]*)>/g)].map((m) => m[1]!),
      ]) {
        const id = attr(field, 'id');
        assert.ok(id, `${locale}: field without id`);
        assert.ok(
          html.includes(`for="${id}"`),
          `${locale}: no <label for="${id}">`,
        );
      }
      for (const tab of html.matchAll(/tabindex="(-?\d+)"/gi))
        assert.ok(Number(tab[1]) <= 0, 'no positive tabindex');
    }
});

// --- AC 6-9: display card -------------------------------------------------------------

test('AC6: the display card has its head and four rows in order; the language button names the other language', async () => {
  for (const locale of locales) {
    const html = await render({ locale });
    const box = card(html, t[locale].display);
    assert.match(
      box,
      /^<section\b[^>]*class="[^"]*\bsettings-card\b[^"]*\bsettings-display\b/,
    );
    assert.match(box, /aria-labelledby="settings-display-title"/);
    assert.match(box, /<h2 id="settings-display-title">/);
    assert.ok(svgCount(box.slice(0, box.indexOf('</h2>'))) >= 1, 'head icon');
    const text = textOf(box);
    const at = [
      t[locale].language,
      t[locale].theme,
      t[locale].motion,
      t[locale].buddy,
    ].map((label) => text.indexOf(label));
    assert.ok(
      at.every((i) => i >= 0),
      `${locale}: four row labels`,
    );
    assert.deepEqual(
      [...at].sort((a, b) => a - b),
      at,
      'row order',
    );
    const language = row(box, t[locale].language);
    assert.ok(textOf(language).includes(t[locale].accountDevice));
    const button = language.match(/<button\b[^>]*>([\s\S]*?)<\/button>/);
    assert.ok(button, `${locale}: language button`);
    assert.match(button[0], /class="[^"]*\bui-button\b/);
    assert.equal(
      textOf(button[1]!),
      `${t[locale].switchTo} ${t[locale].other}`,
    );
    assert.match(
      button[1]!,
      new RegExp(
        `<span lang="${t[locale].otherLang}">${t[locale].other}</span>`,
      ),
    );
    assert.ok(
      textOf(row(box, t[locale].theme)).includes(t[locale].accountDevice),
    );
  }
});

test('AC6: the theme button names the other theme with a hidden icon', async () => {
  for (const locale of locales)
    for (const [theme, label] of [
      ['light', t[locale].toDark],
      ['dark', t[locale].toLight],
    ] as const) {
      const box = card(await render({ locale, theme }), t[locale].display);
      const button = row(box, t[locale].theme).match(
        /<button\b[^>]*>([\s\S]*?)<\/button>/,
      );
      assert.ok(button, `${locale} ${theme}: theme button`);
      assert.equal(textOf(button[1]!), label, `${locale} ${theme}`);
      assert.match(button[1]!, /<svg\b[^>]*aria-hidden="true"/);
    }
});

test('AC6: the reduced-motion switch follows the cookie; the study buddy has no switch before mount', async () => {
  for (const locale of locales)
    for (const motion of ['reduce', 'system'] as const) {
      const box = card(await render({ locale, motion }), t[locale].display);
      const all = switches(box);
      assert.equal(
        all.length,
        1,
        `${locale}: only the motion switch on the server`,
      );
      assert.equal(all[0]!.label, t[locale].motion);
      assert.equal(all[0]!.checked, motion === 'reduce' ? 'true' : 'false');
      assert.ok(textOf(box).includes(t[locale].motionHint));
      assert.ok(textOf(box).includes(t[locale].buddy));
      assert.ok(textOf(box).includes(t[locale].buddyHint));
      assert.ok(!textOf(box).includes(t[locale].buddyBlocked));
    }
});

test('AC7-AC9: the display island source: actions.display, refresh, busy state, the two device writes and the change event', () => {
  const source = read('./settings/settings-display.tsx');
  assert.match(source, /^['"]use client['"]/);
  assert.match(source, /\.display\(|\bdisplay\(/);
  assert.match(source, /router\.refresh\(\)/);
  assert.match(source, /useRouter\b/);
  assert.match(source, /aria-busy/);
  assert.match(source, /aria-disabled/);
  assert.match(source, /elzero-motion=/);
  assert.match(source, /Path=\/; Max-Age=31536000; SameSite=Lax/);
  assert.match(source, /'reduce'/);
  assert.match(source, /'system'/);
  assert.match(source, /mascotStorageKey/);
  assert.match(source, /localStorage\.setItem\(\s*mascotStorageKey/);
  assert.match(source, /localStorage\.removeItem\(\s*mascotStorageKey/);
  assert.match(source, /\btry\s*\{[\s\S]*localStorage[\s\S]*\}\s*catch\b/);
  assert.match(
    source,
    /window\.dispatchEvent\(\s*new Event\(\s*mascotChangeEvent\s*\)\s*\)/,
  );
  assert.match(source, /role="alert"/);
  assert.match(source, /saveErrorText\(/);
  assert.match(
    source,
    /useEffect\(/,
    'the study buddy reads storage after mount',
  );
  assert.doesNotMatch(source, /\bfetch\(/);
  assert.doesNotMatch(source, /completeOnboarding/);
  const copy = readOr('./settings/settings-copy.ts') + source;
  for (const locale of locales)
    assert.ok(
      copy.includes(t[locale].buddyBlocked),
      `${locale}: blocked storage line`,
    );
});

// --- AC 7: saveDisplayAction --------------------------------------------------------

const cookieOptionsOk = (options: unknown) => {
  const o = options as Record<string, unknown>;
  assert.equal(o.path, '/');
  assert.equal(o.maxAge, 31536000);
  assert.equal(String(o.sameSite).toLowerCase(), 'lax');
  assert.ok(!o.httpOnly, 'the shell reads the cookie');
};

test('AC7: saveDisplayAction sends one PATCH with only the field, then sets its cookie', async () => {
  const save = await exported<(f: unknown, v: unknown) => Promise<unknown>>(
    ACTIONS,
    'saveDisplayAction',
  );
  for (const [field, value, cookie] of [
    ['locale', 'ar', 'elzero-locale'],
    ['locale', 'en', 'elzero-locale'],
    ['theme', 'dark', 'elzero-theme'],
    ['theme', 'light', 'elzero-theme'],
  ] as const) {
    resetCookies();
    cookieWrites.length = 0;
    const { result, calls } = await withFetch(
      () => json(200, savedData({ [field]: value })),
      () => save(field, value),
    );
    assert.deepEqual(result, { ok: true }, `${field}=${value}`);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.method, 'PATCH');
    assert.equal(new URL(calls[0]!.url).pathname, '/v1/me/preferences');
    assert.deepEqual(calls[0]!.body, { [field]: value });
    assert.equal(cookieWrites.length, 1, 'one cookie');
    assert.equal(cookieWrites[0]!.name, cookie);
    assert.equal(cookieWrites[0]!.value, value);
    cookieOptionsOk(cookieWrites[0]!.options);
  }
});

test('AC7: saveDisplayAction sets no cookie when the API refuses', async () => {
  const save = await exported<(f: unknown, v: unknown) => Promise<unknown>>(
    ACTIONS,
    'saveDisplayAction',
  );
  for (const [response, error] of [
    [problem(503, 'service_unavailable'), 'unavailable'],
    [problem(401, 'unauthenticated'), 'unauthenticated'],
    [problem(400, 'invalid_request'), 'invalid'],
    [problem(500, 'internal_error'), 'failed'],
  ] as const) {
    resetCookies();
    const { result, calls } = await withFetch(
      () => response.clone(),
      () => save('locale', 'ar'),
    );
    assert.deepEqual(result, { ok: false, error });
    assert.equal(calls.length, 1);
    assert.equal(cookieWrites.length, 0, `${error}: no cookie`);
  }
});

test('AC7: saveDisplayAction refuses anything but locale or theme with a valid value, with no call', async () => {
  const save = await exported<(...args: unknown[]) => Promise<unknown>>(
    ACTIONS,
    'saveDisplayAction',
  );
  const bad: unknown[][] = [
    ['locale', 'fr'],
    ['theme', 'blue'],
    ['locale', null],
    ['theme', true],
    ['completeOnboarding', true],
    ['timeZone', 'Africa/Cairo'],
    ['dailyMinutesGoal', 30],
    ['__proto__', 'ar'],
    [{ locale: 'ar', theme: 'dark' }],
    [{ locale: 'ar' }, 'ar'],
    ['locale'],
    [null, null],
    [42, 'ar'],
  ];
  for (const args of bad) {
    resetCookies();
    const { result, calls } = await withFetch(
      () => json(200, savedData()),
      () => save(...args),
    );
    assert.deepEqual(
      result,
      { ok: false, error: 'invalid' },
      JSON.stringify(args),
    );
    assert.equal(calls.length, 0, `${JSON.stringify(args)}: no call`);
    assert.equal(cookieWrites.length, 0);
  }
});

// --- AC 10-15: content and privacy card ------------------------------------------------

test('AC10 and AC11: the version row shows the label in <bdi>, the published date in the saved zone and the dialog', async () => {
  for (const locale of locales)
    for (const [timeZone, expected] of [
      [null, t[locale].publishedUtc],
      ['Africa/Cairo', t[locale].publishedCairo],
    ] as const)
      for (const process of [
        'UTC',
        'Pacific/Kiritimati',
        'America/Los_Angeles',
      ])
        await inZone(process, async () => {
          const html = await render({
            locale,
            saved: ok(savedData({ timeZone })),
          });
          const box = card(html, t[locale].content);
          assert.match(
            box,
            /^<section\b[^>]*class="[^"]*\bsettings-card\b[^"]*\bsettings-content\b/,
          );
          assert.match(box, /<h2 id="settings-content-title">/);
          const version = row(box, t[locale].version);
          assert.match(
            version,
            new RegExp(`<bdi\\b[^>]*>${releaseLabel}</bdi>`),
          );
          assert.ok(
            textOf(version).includes(expected),
            `${locale} ${timeZone} in ${process}: ${textOf(version)}`,
          );
          assert.match(version, /<time\b[^>]*dateTime="2026-12-13T22:30:00Z"/i);
          assert.ok(
            textOf(box).includes(t[locale].history),
            'the dialog button',
          );
          assert.match(box, /<dialog\b/);
          assert.ok(textOf(box).includes(t[locale].noSwitching));
        });
});

test('AC11: no published version, or a failed read, shows its line, no dialog, and the not-available line', async () => {
  for (const locale of locales)
    for (const [releases, line] of [
      [ok(releasesData(false)), t[locale].noVersion],
      [failed('unavailable'), t[locale].versionFailed],
      [failed('unauthenticated'), t[locale].versionFailed],
    ] as const) {
      const box = card(await render({ locale, releases }), t[locale].content);
      const text = textOf(box);
      assert.ok(text.includes(line), `${locale}: ${line}`);
      assert.ok(!text.includes(t[locale].history), 'no dialog button');
      assert.doesNotMatch(box, /<dialog\b/);
      assert.ok(text.includes(t[locale].noSwitching));
      assert.ok(!text.includes(releaseLabel));
    }
});

test('AC11: publishedDateText formats day, month and year in the given zone, independent of TZ', async () => {
  const publishedDateText = await exported<
    (l: Locale, iso: string, zone: string | null) => unknown
  >(COPY, 'publishedDateText');
  for (const process of ['UTC', 'Pacific/Kiritimati', 'America/Los_Angeles'])
    await inZone(process, () => {
      assert.equal(
        plain(publishedDateText('en', '2026-12-13T22:30:00Z', null)),
        'December 13, 2026',
      );
      assert.equal(
        plain(publishedDateText('en', '2026-12-13T22:30:00Z', 'Africa/Cairo')),
        'December 14, 2026',
      );
      assert.equal(
        plain(publishedDateText('ar', '2026-12-13T22:30:00Z', null)),
        '١٣ ديسمبر ٢٠٢٦',
      );
      assert.equal(
        plain(publishedDateText('ar', '2026-12-13T22:30:00Z', 'Africa/Cairo')),
        '١٤ ديسمبر ٢٠٢٦',
      );
      assert.equal(
        plain(publishedDateText('en', '2026-12-13T22:30:00Z', 'Not/AZone')),
        'December 13, 2026',
        'an unknown zone falls back to UTC',
      );
    });
});

test('AC12: the community row shows the alias in <bdi>, the not-joined or failed line, and always the /community link', async () => {
  for (const locale of locales)
    for (const [community, line] of [
      [ok(joined()), t[locale].listed],
      [ok(notJoined()), t[locale].notListed],
      [failed('unavailable'), t[locale].communityFailed],
      [failed('unauthenticated'), t[locale].communityFailed],
    ] as const) {
      const box = card(await render({ locale, community }), t[locale].content);
      const visibility = row(box, t[locale].community);
      assert.ok(textOf(visibility).includes(line), `${locale}: ${line}`);
      const manage = links(visibility).filter((l) => l.href === '/community');
      assert.equal(manage.length, 1, `${locale}: one /community link`);
      assert.equal(manage[0]!.text, t[locale].manage);
      assert.match(
        manage[0]!.attrs,
        /class="[^"]*\bui-button\b|class="[^"]*pill/,
      );
      assert.doesNotMatch(visibility, /<button\b/, 'no withdraw button');
      if (community.ok && community.data.joined)
        assert.match(visibility, new RegExp(`<bdi\\b[^>]*>${alias}</bdi>`));
      else assert.ok(!visibility.includes(alias));
      assert.doesNotMatch(
        textOf(box),
        /eligib|invitation|invited|50\s?%|٥٠|مؤهل|دعوة/i,
        'nothing about eligibility or the gate',
      );
    }
  const ar = card(await render({ locale: 'ar' }), t.ar.content);
  assert.match(
    row(ar, t.ar.community),
    new RegExp(`<bdi dir="ltr">${alias}</bdi>`),
  );
});

test('AC12: a divider separates the version row from the data rows', async () => {
  const box = card(await render(), t.en.content);
  const divider = indexOfClass(box, 'settings-divider');
  assert.ok(divider >= 0, 'a .settings-divider');
  assert.ok(box.indexOf(t.en.version) < divider);
  assert.ok(divider < box.indexOf(t.en.community));
});

test('AC13 and AC14 (#40 40f): the export row holds one download button; the deletion row is text only, with no control, link, file or danger colour', async () => {
  for (const locale of locales)
    for (const state of [
      {},
      { community: failed('unavailable') },
      { releases: failed('unavailable') },
    ] as Props[]) {
      const box = card(await render({ locale, ...state }), t[locale].content);
      const text = textOf(box);
      assert.ok(
        text.indexOf(t[locale].community) <
          text.indexOf(t[locale].exportLabel) &&
          text.indexOf(t[locale].exportLabel) <
            text.indexOf(t[locale].deleteLabel),
        'community, export, deletion',
      );
      const exportRow = row(box, t[locale].exportLabel);
      assert.ok(textOf(exportRow).includes(t[locale].exportText), locale);
      const buttons = [
        ...exportRow.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g),
      ];
      assert.equal(buttons.length, 1, `${locale}: one button`);
      assert.equal(textOf(buttons[0]![1]!), t[locale].exportButton);
      assert.match(buttons[0]![0]!, /type="button"/);
      assert.match(exportRow, /role="status"/);
      assert.doesNotMatch(exportRow, /<(a|dialog|form|input)\b/, 'export');
      assert.doesNotMatch(exportRow, /\bdownload=|href=/, 'export');
      assert.doesNotMatch(exportRow, /danger|ui-tone-|error/, 'export');
      const deleteRow = row(box, t[locale].deleteLabel);
      assert.ok(textOf(deleteRow).includes(t[locale].deleteText), locale);
      assert.doesNotMatch(
        deleteRow,
        /<(button|a|dialog|form|input)\b/,
        'delete',
      );
      assert.doesNotMatch(
        deleteRow,
        /\bdownload\b|href=|role="button"/,
        'delete',
      );
      assert.doesNotMatch(deleteRow, /danger|ui-tone-|error/, 'delete');
      assert.doesNotMatch(
        textOf(deleteRow),
        /@|\d/,
        'no address or period yet',
      );
    }
});

test('AC15: the privacy line closes the content card', async () => {
  for (const locale of locales) {
    const box = card(await render({ locale }), t[locale].content);
    const text = textOf(box);
    assert.ok(text.includes(t[locale].privacy), locale);
    assert.ok(
      text.indexOf(t[locale].deleteText) < text.indexOf(t[locale].privacy),
    );
  }
});

// --- AC 16-18: study card -------------------------------------------------------------

test('AC16 and AC17: the study form shows the saved zone and goals with labels, bounds and hints', async () => {
  for (const locale of locales) {
    const box = card(await render({ locale }), t[locale].study);
    assert.match(
      box,
      /^<section\b[^>]*class="[^"]*\bsettings-card\b[^"]*\bsettings-study\b/,
    );
    assert.match(box, /<h2 id="settings-study-title">/);
    assert.ok(svgCount(box.slice(0, box.indexOf('</h2>'))) >= 1, 'head icon');
    assert.match(box, /<form\b/);
    const select = box.match(/<select\b([^>]*)>/);
    assert.ok(select, 'a select');
    assert.equal(attr(select[1]!, 'id'), 'settings-time-zone');
    assert.equal(attr(select[1]!, 'dir'), 'ltr');
    assert.equal(labelFor(box, 'settings-time-zone'), t[locale].zone);
    const list = options(box);
    assert.deepEqual(
      list.map((o) => o.value),
      zones,
      'every zone, no "Not set" while a zone is saved',
    );
    for (const o of list) assert.equal(o.text, o.value, 'the plain IANA name');
    assert.deepEqual(
      list.filter((o) => o.selected).map((o) => o.value),
      ['Africa/Cairo'],
    );
    const text = textOf(box);
    assert.ok(text.includes(t[locale].zoneHint));
    const fields = inputs(box);
    const minutes = fields.find((f) => attr(f, 'min') === '5');
    const tasks = fields.find((f) => attr(f, 'min') === '1');
    assert.ok(minutes && tasks, 'two goal inputs');
    for (const [field, max, value, label] of [
      [minutes, '480', '45', t[locale].minutes],
      [tasks, '20', '3', t[locale].tasks],
    ] as const) {
      assert.equal(attr(field, 'type'), 'number');
      assert.equal(
        attr(field, 'inputMode') ?? attr(field, 'inputmode'),
        'numeric',
      );
      assert.equal(attr(field, 'max'), max);
      assert.equal(attr(field, 'step'), '1');
      assert.equal(attr(field, 'value'), value);
      const id = attr(field, 'id');
      assert.ok(id);
      assert.equal(labelFor(box, id), label);
    }
    assert.ok(
      text.includes(t[locale].minutesHint),
      `${locale}: ${t[locale].minutesHint}`,
    );
    assert.ok(
      text.includes(t[locale].tasksHint),
      `${locale}: ${t[locale].tasksHint}`,
    );
    assert.ok(!text.includes(t[locale].notSetNow));
    const submit = box.match(
      /<button\b([^>]*\btype="submit"[^>]*)>([\s\S]*?)<\/button>/,
    );
    assert.ok(submit, 'a submit button');
    assert.equal(textOf(submit[2]!), t[locale].save);
    assert.match(submit[1]!, /ui-button-filled/);
    assert.match(box, /role="status"|aria-live="polite"/);
    if (locale === 'ar') {
      for (const n of ['٥', '٤٨٠', '١', '٢٠'])
        assert.match(
          box,
          new RegExp(`<bdi\\b[^>]*>${n}</bdi>`),
          `<bdi>${n}</bdi>`,
        );
    }
  }
});

test('AC17: with nothing saved, "Not set" is the first, selected option and the goal fields are empty', async () => {
  for (const locale of locales) {
    const box = card(
      await render({
        locale,
        saved: ok(
          savedData({
            timeZone: null,
            dailyMinutesGoal: null,
            dailyTasksGoal: null,
          }),
        ),
      }),
      t[locale].study,
    );
    const list = options(box);
    assert.equal(list[0]!.value, '');
    assert.equal(textOf(list[0]!.text), t[locale].notSet);
    assert.ok(list[0]!.selected);
    assert.equal(list.filter((o) => o.selected).length, 1);
    assert.deepEqual(
      list.slice(1).map((o) => o.value),
      zones,
    );
    for (const field of inputs(box).filter((f) => attr(f, 'type') === 'number'))
      assert.ok(!attr(field, 'value'), 'empty goal field');
    assert.equal(
      textOf(box).split(t[locale].notSetNow).length - 1,
      2,
      `${locale}: "${t[locale].notSetNow}" under each empty goal`,
    );
  }
});

test('AC17 and AC26: the zone options carry no bidi or offset text', async () => {
  const box = card(
    await render({
      locale: 'ar',
      timeZones: Intl.supportedValuesOf('timeZone'),
    }),
    t.ar.study,
  );
  const list = options(box);
  assert.ok(list.length > 100);
  for (const o of list) {
    assert.doesNotMatch(
      o.text,
      /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/,
    );
    assert.doesNotMatch(o.text, /GMT|UTC[+-]|\(/);
  }
});

test('AC16: a failed preferences read shows CardFailed and no form, so nothing can be overwritten', async () => {
  for (const locale of locales)
    for (const error of ['unauthenticated', 'unavailable', 'failed']) {
      const box = card(
        await render({ locale, saved: failed(error) }),
        t[locale].study,
      );
      assert.doesNotMatch(box, /<(form|select|input)\b/, `${locale} ${error}`);
      assert.doesNotMatch(box, /type="submit"/);
      if (error === 'unauthenticated')
        assert.ok(textOf(box).includes(habitsText[locale].signIn));
      else assert.equal(banners(box), 1, `${locale} ${error}: one banner`);
    }
});

test('AC18: studyPatch sends only changed fields and never an empty goal', async () => {
  const studyPatch = await exported<
    (saved: unknown, form: unknown) => Record<string, unknown>
  >(COPY, 'studyPatch');
  const saved = {
    timeZone: 'Africa/Cairo',
    dailyMinutesGoal: 45,
    dailyTasksGoal: 3,
  };
  const form = (over: Record<string, string> = {}) => ({
    timeZone: 'Africa/Cairo',
    dailyMinutesGoal: '45',
    dailyTasksGoal: '3',
    ...over,
  });
  assert.deepEqual(studyPatch(saved, form()), {});
  assert.deepEqual(studyPatch(saved, form({ timeZone: 'Asia/Riyadh' })), {
    timeZone: 'Asia/Riyadh',
  });
  assert.deepEqual(studyPatch(saved, form({ dailyMinutesGoal: '60' })), {
    dailyMinutesGoal: 60,
  });
  assert.deepEqual(
    studyPatch(saved, form({ dailyTasksGoal: '5', dailyMinutesGoal: '30' })),
    { dailyMinutesGoal: 30, dailyTasksGoal: 5 },
  );
  assert.deepEqual(
    studyPatch(saved, form({ dailyMinutesGoal: '', dailyTasksGoal: '' })),
    {},
    'an emptied goal is not sent (the API cannot clear it)',
  );
  const none = { timeZone: null, dailyMinutesGoal: null, dailyTasksGoal: null };
  assert.deepEqual(
    studyPatch(none, {
      timeZone: '',
      dailyMinutesGoal: '',
      dailyTasksGoal: '',
    }),
    {},
  );
  assert.deepEqual(
    studyPatch(none, {
      timeZone: 'Africa/Cairo',
      dailyMinutesGoal: '20',
      dailyTasksGoal: '',
    }),
    { timeZone: 'Africa/Cairo', dailyMinutesGoal: 20 },
  );
  for (const patch of [
    studyPatch(
      saved,
      form({ timeZone: 'Asia/Riyadh', dailyMinutesGoal: '60' }),
    ),
    studyPatch(none, {
      timeZone: 'Africa/Cairo',
      dailyMinutesGoal: '20',
      dailyTasksGoal: '2',
    }),
  ])
    assert.ok(!('completeOnboarding' in patch));
});

test('AC18: saveStudyAction sends only time zone and goals, and returns the saved values', async () => {
  const save = await exported<(patch: unknown) => Promise<unknown>>(
    ACTIONS,
    'saveStudyAction',
  );
  for (const patch of [
    { timeZone: 'Asia/Riyadh' },
    { dailyMinutesGoal: 5 },
    { dailyMinutesGoal: 480 },
    { dailyTasksGoal: 1 },
    { dailyTasksGoal: 20 },
    { timeZone: 'Europe/London', dailyMinutesGoal: 60, dailyTasksGoal: 4 },
  ]) {
    resetCookies();
    const answer = savedData(patch);
    const { result, calls } = await withFetch(
      () => json(200, answer),
      () => save(patch),
    );
    assert.equal(calls.length, 1, JSON.stringify(patch));
    assert.equal(calls[0]!.method, 'PATCH');
    assert.equal(new URL(calls[0]!.url).pathname, '/v1/me/preferences');
    assert.deepEqual(calls[0]!.body, patch);
    const outcome = result as { ok: boolean; data?: unknown };
    assert.equal(outcome.ok, true);
    assert.deepEqual(outcome.data, answer, 'the returned values');
  }
  const { result } = await withFetch(
    () => problem(503, 'service_unavailable'),
    () => save({ dailyTasksGoal: 2 }),
  );
  assert.deepEqual(result, { ok: false, error: 'unavailable' });
});

test('AC18: saveStudyAction refuses unknown keys, completeOnboarding and out-of-range values with no call', async () => {
  const save = await exported<(...args: unknown[]) => Promise<unknown>>(
    ACTIONS,
    'saveStudyAction',
  );
  const bad: unknown[][] = [
    [{ completeOnboarding: true }],
    [{ timeZone: 'Africa/Cairo', completeOnboarding: true }],
    [{ locale: 'ar' }],
    [{ theme: 'dark', dailyTasksGoal: 2 }],
    [{ dailyMinutesGoal: 4 }],
    [{ dailyMinutesGoal: 481 }],
    [{ dailyMinutesGoal: 30.5 }],
    [{ dailyMinutesGoal: '30' }],
    [{ dailyTasksGoal: 0 }],
    [{ dailyTasksGoal: 21 }],
    [{ timeZone: 'Mars/Olympus' }],
    [{ timeZone: '+02:00' }],
    [{ timeZone: null }],
    [{ dailyTasksGoal: null }],
    [{}],
    [null],
    ['timeZone'],
    [[{ timeZone: 'Africa/Cairo' }]],
  ];
  for (const args of bad) {
    resetCookies();
    const { result, calls } = await withFetch(
      () => json(200, savedData()),
      () => save(...args),
    );
    assert.deepEqual(
      result,
      { ok: false, error: 'invalid' },
      JSON.stringify(args),
    );
    assert.equal(calls.length, 0, `${JSON.stringify(args)}: no call`);
  }
});

test('AC18: the study island diffs before saving, validates bounds before the call and adopts the returned values', () => {
  const source = read('./settings/settings-study.tsx');
  assert.match(source, /^['"]use client['"]/);
  assert.match(source, /studyPatch\(/);
  assert.match(source, /\.study\(|\bstudy\(/);
  assert.match(source, /aria-invalid/);
  assert.match(source, /aria-describedby/);
  assert.match(source, /goalBounds/);
  assert.match(source, /role="alert"/);
  assert.match(source, /saveErrorText\(/);
  assert.doesNotMatch(source, /completeOnboarding/);
  assert.doesNotMatch(source, /\bfetch\(|localStorage|document\.cookie/);
  const copy = readOr('./settings/settings-copy.ts') + source;
  for (const locale of locales) {
    assert.ok(
      copy.includes(t[locale].noChanges),
      `${locale}: no-changes status`,
    );
    assert.ok(copy.includes(t[locale].studySaved), `${locale}: saved status`);
  }
});

// --- AC 19: notifications card ----------------------------------------------------------

test('AC19: the notifications card shows the consent note and the three switches in order, as saved', async () => {
  for (const locale of locales)
    for (const prefs of [
      notifyData(),
      notifyData({ reminders: false, milestones: true, weeklySummary: false }),
    ]) {
      const box = card(
        await render({ locale, notifications: ok(prefs) }),
        t[locale].notify,
      );
      assert.match(
        box,
        /^<section\b[^>]*class="[^"]*\bsettings-card\b[^"]*\bsettings-notifications\b/,
      );
      assert.match(box, /<h2 id="settings-notifications-title">/);
      assert.ok(svgCount(box.slice(0, box.indexOf('</h2>'))) >= 1, 'head icon');
      const copy = switchCopy(prefs, locale);
      const text = textOf(box);
      assert.ok(text.includes(textOf(copy.consent)), `${locale}: consent`);
      const all = switches(box);
      assert.deepEqual(
        all.map((s) => s.label),
        copy.switches.map((s) => s.label),
      );
      assert.deepEqual(
        all.map((s) => s.checked),
        copy.switches.map((s) => String(prefs[s.name])),
      );
      for (const s of copy.switches)
        assert.ok(text.includes(textOf(s.description)));
      assert.ok(
        text.includes(t[locale].dashboardOnly),
        `${locale}: dashboard only`,
      );
    }
});

test('AC19: a failed notifications read shows the dashboard sentence and no switch', async () => {
  for (const locale of locales)
    for (const error of ['failed', 'unavailable']) {
      const box = card(
        await render({ locale, notifications: failed(error) }),
        t[locale].notify,
      );
      const text = textOf(box);
      assert.ok(
        text.includes(notificationsText[locale].settingsFailed) ||
          (error === 'unavailable' &&
            text.includes(notificationsText[locale].unavailable)),
        `${locale} ${error}`,
      );
      assert.equal(switches(box).length, 0);
    }
});

test('AC19: the notifications island saves through actions.notify, pessimistically, with busy and per-row errors', () => {
  const source = read('./settings/settings-notifications.tsx');
  assert.match(source, /^['"]use client['"]/);
  assert.match(source, /\.notify\(|\bnotify\(/);
  assert.match(source, /switchCopy\(/);
  assert.match(source, /\bbusy=/);
  assert.match(source, /notificationsText/);
  assert.match(source, /\.switchOn\b/);
  assert.match(source, /\.switchOff\b/);
  assert.match(source, /\.unavailable\b/);
  assert.match(source, /\.notSaved\b/);
  assert.match(source, /role="alert"/);
  assert.match(source, /role="status"|aria-live="polite"/);
  assert.doesNotMatch(source, /\bfetch\(|localStorage|document\.cookie/);
});

// --- AC 20: signed out -------------------------------------------------------------------

test('AC20: signed out shows the header, the sign-in link back to /settings and the top-bar note, and nothing else', async () => {
  for (const locale of locales) {
    const html = await renderSignedOut(locale);
    const section = byClass(html, 'settings-page');
    assert.match(section, /^<section\b[^>]*class="[^"]*\bpage-content\b/);
    assert.ok(hasClass(html, 'settings-header'));
    assert.deepEqual(headings(html), [`h1 ${t[locale].h1}`]);
    const block = byClass(html, 'settings-signed-out');
    const text = textOf(block);
    assert.ok(text.includes(t[locale].signedOut));
    assert.ok(text.includes(t[locale].topBar));
    const signIn = links(block);
    assert.equal(signIn.length, 1);
    assert.equal(signIn[0]!.href, loginNext);
    assert.equal(signIn[0]!.text, t[locale].signIn);
    assert.match(signIn[0]!.attrs, /ui-button-filled|pill-filled/);
    assert.ok(!hasClass(html, 'settings-card'));
    assert.doesNotMatch(html, /<(form|select|input|button)\b|role="switch"/);
  }
});

// --- AC 21, 22: per-card failures and save errors -----------------------------------------

test('AC21: each read failing alone leaves the other cards rendered with their data', async () => {
  const cases: [string, Props][] = [
    ['preferences', { saved: failed('unavailable') }],
    ['notifications', { notifications: failed('unavailable') }],
    ['community', { community: failed('unavailable') }],
    ['releases', { releases: failed('unavailable') }],
  ];
  for (const locale of locales)
    for (const [which, state] of cases) {
      const html = await render({ locale, ...state });
      const display = card(html, t[locale].display);
      assert.equal(switches(display).length, 1, `${which}: display card`);
      const content = textOf(card(html, t[locale].content));
      assert.equal(
        content.includes(releaseLabel),
        which !== 'releases',
        `${which}: version`,
      );
      assert.equal(
        content.includes(alias),
        which !== 'community',
        `${which}: alias`,
      );
      assert.ok(content.includes(t[locale].exportText));
      const study = card(html, t[locale].study);
      assert.equal(
        /<form\b/.test(study),
        which !== 'preferences',
        `${which}: form`,
      );
      const notify = card(html, t[locale].notify);
      assert.equal(
        switches(notify).length,
        which === 'notifications' ? 0 : 3,
        `${which}: switches`,
      );
      assert.ok(
        !/ui-spinner|aria-busy="true"/.test(html),
        'nothing left pending',
      );
    }
});

test('AC22: saveErrorText maps each kind to one sentence in both languages', async () => {
  const saveErrorText = await exported<(l: Locale, kind: string) => unknown>(
    COPY,
    'saveErrorText',
  );
  for (const locale of locales)
    for (const kind of [
      'invalid',
      'unauthenticated',
      'unavailable',
      'failed',
    ] as const) {
      const text = plain(saveErrorText(locale, kind));
      assert.ok(
        text.startsWith(t[locale].errors[kind]),
        `${locale} ${kind}: ${text}`,
      );
      for (const other of ['invalid', 'unavailable', 'failed'] as const)
        if (other !== kind)
          assert.ok(
            !text.includes(t[locale].errors[other]),
            `${kind} vs ${other}`,
          );
    }
});

test('AC22: the session-ended error links to /login?next=%2Fsettings; errors render in role="alert"', async () => {
  const saveErrorText = await exported<(l: Locale, kind: string) => unknown>(
    COPY,
    'saveErrorText',
  );
  const sources = ['settings-display.tsx', 'settings-study.tsx'].map((name) =>
    read(`./settings/${name}`),
  );
  const helperLinks = markup(saveErrorText('en', 'unauthenticated')).includes(
    `href="${loginNext}"`,
  );
  const copySource = readOr('./settings/settings-copy.ts');
  const namesHref = (source: string) =>
    source.includes(loginNext) ||
    /encodeURIComponent\(\s*'\/settings'\s*\)/.test(source);
  for (const source of sources) {
    assert.match(source, /role="alert"/);
    assert.ok(
      helperLinks || namesHref(source) || namesHref(copySource),
      'the sign-in link for an ended session',
    );
  }
  for (const source of sources) {
    assert.match(source, /catch\b/, 'a thrown action becomes the failed text');
    assert.doesNotMatch(source, /toast/i);
  }
});

// --- AC 23, 24: stylesheet ------------------------------------------------------------------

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
          selectors: prelude
            .split(',')
            .map((selector) =>
              selector.trim().replace(/\s+/g, ' ').replace(/"/g, "'"),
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
const stylesheet = read('./styles.css');
const rules = parseCss(stylesheet);
function valueWhere(match: RegExp, prop: string, width: number) {
  let found: string | undefined;
  for (const rule of rules)
    if (rule.selectors.some((s) => match.test(s)) && applies(rule.media, width))
      for (const [name, val] of rule.decls) if (name === prop) found = val;
  return found;
}
const value = (selector: string, prop: string, width: number) =>
  valueWhere(new RegExp(`^${escapeRe(selector)}$`), prop, width);
const settingsRules = rules.filter((rule) =>
  rule.selectors.some((selector) => /\.settings-/.test(selector)),
);
const squash = (text: string | undefined) => text?.replace(/\s+/g, '');
const sectionMark = /\/\*[^*]*Settings \(#85a\)/;

test('AC24: one "Settings (#85a)" section at the end, after Planner (#84b), with no settings rule before it', () => {
  assert.match(stylesheet, sectionMark);
  const at = stylesheet.search(sectionMark);
  assert.ok(
    at > stylesheet.search(/\/\*[^*]*Planner \(#84b\)/),
    'after the 84b section',
  );
  for (const rule of parseCss(stylesheet.slice(0, at)))
    assert.ok(
      !rule.selectors.some((s) => /\.settings-/.test(s)),
      `${rule.selectors.join(', ')} is before the section`,
    );
  assert.ok(settingsRules.length > 5, 'settings rules found');
});

test('AC24: settings rules use tokens, logical properties and scale radii; no order, motion or new token; opacity only when busy', () => {
  assert.ok(settingsRules.length > 0, 'settings rules found');
  for (const rule of settingsRules)
    for (const [prop, val] of rule.decls) {
      const where = `${rule.selectors.join(', ')} { ${prop}: ${val} }`;
      assert.doesNotMatch(
        val!,
        /#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?|hwb|lab|lch|oklch)\(/,
        where,
      );
      if (/color|background|border|outline|fill|stroke|shadow/.test(prop!))
        assert.doesNotMatch(
          val!,
          /\b(white|black|red|gray|grey|blue|green|purple|violet|amber|orange|yellow)\b/,
          where,
        );
      assert.doesNotMatch(prop!, /^--/, `${where}: no new tokens`);
      assert.doesNotMatch(
        prop!,
        /^(?:(?:margin|padding|border|inset|scroll-margin|scroll-padding)-(?:left|right|top|bottom)\b|(?:left|right|top|bottom)$|(?:min-|max-)?(?:width|height)$|border-(?:top|bottom)-(?:left|right)-radius$)/,
        where,
      );
      assert.doesNotMatch(prop!, /^(transition|animation)/, where);
      assert.notEqual(prop, 'order', where);
      if (prop === 'flex-direction') assert.doesNotMatch(val!, /reverse/);
      if (/^(text-align|float|clear)$/.test(prop!))
        assert.doesNotMatch(val!, /\b(left|right)\b/, where);
      if (prop === 'border-radius')
        for (const part of val!.split(/[\s/]+/))
          assert.ok(
            ['0', '50%', '8px', '12px', '16px', '28px', '9999px'].includes(
              part,
            ),
            where,
          );
      if (prop === 'outline' || prop === 'outline-style')
        assert.doesNotMatch(val!, /^(none|0)$/, where);
      if (prop === 'opacity')
        assert.ok(
          rule.selectors.every(
            (s) => s === ".settings-page [aria-disabled='true']",
          ) && val === '0.75',
          `${where}: opacity only on the busy rule`,
        );
    }
  const busy = rules.filter((rule) =>
    rule.selectors.includes(".settings-page [aria-disabled='true']"),
  );
  const decls = Object.fromEntries(busy.flatMap((r) => r.decls));
  assert.equal(decls.cursor, 'progress');
  assert.equal(decls.opacity, '0.75');
  // No existing rule is extended with a settings selector.
  for (const rule of settingsRules)
    assert.ok(
      rule.selectors.every((s) => /\.settings-/.test(s)),
      `${rule.selectors.join(', ')}: settings selectors only`,
    );
});

test('AC5: two equal columns from 1100px, one column below; gap 1.25rem, items at the start', () => {
  for (const width of [1100, 1440])
    assert.equal(
      squash(value('.settings-grid', 'grid-template-columns', width)),
      'repeat(2,minmax(0,1fr))',
      `${width}px`,
    );
  for (const width of [320, 720, 1099])
    assert.doesNotMatch(
      squash(value('.settings-grid', 'grid-template-columns', width)) ?? '',
      /repeat\(2|1fr\S*1fr/,
      `${width}px is one column`,
    );
  assert.equal(value('.settings-grid', 'display', 1440), 'grid');
  assert.equal(
    value('.settings-grid', 'gap', 1440) ??
      value('.settings-grid', 'column-gap', 1440),
    '1.25rem',
  );
  assert.equal(value('.settings-grid', 'align-items', 1440), 'start');
});

test('AC23: the h1 is ~2rem from 720px and ~1.5rem below, and wraps anywhere', () => {
  const h1 = /^\.settings-header h1$|^\.settings-title$/;
  for (const width of [720, 1440]) {
    const size = valueWhere(h1, 'font-size', width);
    assert.ok(
      size && px(size) >= 30 && px(size) <= 34,
      `h1 ${size} at ${width}`,
    );
  }
  for (const width of [320, 719]) {
    const size = valueWhere(h1, 'font-size', width);
    assert.ok(
      size && px(size) >= 22 && px(size) <= 26,
      `h1 ${size} at ${width}`,
    );
  }
  assert.equal(valueWhere(h1, 'overflow-wrap', 320), 'anywhere');
});

test('AC23: the time zone select is full width up to 24rem; controls are at least 44px tall at 920px and below', () => {
  const select =
    /^#settings-time-zone$|^\.settings-time-zone$|^\.settings-[\w-]+ select$/;
  assert.equal(valueWhere(select, 'inline-size', 1440), '100%');
  assert.equal(valueWhere(select, 'max-inline-size', 1440), '24rem');
  for (const width of [920, 320]) {
    const tall = settingsRules
      .filter((rule) => applies(rule.media, width))
      .filter((rule) =>
        rule.decls.some(
          ([prop, val]) =>
            prop === 'min-block-size' && /px|rem$/.test(val!) && px(val!) >= 44,
        ),
      )
      .flatMap((rule) => rule.selectors);
    assert.ok(
      tall.some((s) => /ui-button|pill|\ba\b/.test(s)),
      `${width}px: buttons and pill links ≥ 44px (${tall.join(' | ')})`,
    );
    assert.ok(
      tall.some((s) => /\binput\b|\bselect\b/.test(s)),
      `${width}px: inputs and select ≥ 44px`,
    );
  }
});

// --- AC 26, 27: text bans -----------------------------------------------------------------

const bidi = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/;
const hidden = /[\u200B-\u200D\u2060\uFEFF]/;
const glyphs = /[\u2B07\u2713\u24D8\u2715]|\p{Extended_Pictographic}/u;
const bannedText = [
  'WCAG',
  'AC-26',
  'F41',
  'Mascot',
  'Confetti',
  'v1.2',
  'v1.3',
  'Diff',
  'فحص التحديث',
  'JSON',
  '\u2B07',
  'Delete Account Permanently',
  'حذف الحساب نهائيًا',
  'طلب الحذف',
  'Persists across sessions',
  'يحفظ بين الجلسات',
  '1,240',
  '9 Days',
  '9 أيام',
  '@',
];

test('AC26 and AC27: no banned text, email, id, template text, glyph or bidi mark in any state', async () => {
  const states: Props[] = [
    {},
    { theme: 'dark', motion: 'reduce' },
    { community: ok(notJoined()), releases: ok(releasesData(false)) },
    {
      saved: ok(
        savedData({
          timeZone: null,
          dailyMinutesGoal: null,
          dailyTasksGoal: null,
        }),
      ),
    },
    { saved: failed('unauthenticated') },
    { saved: failed('failed') },
    { notifications: failed('unavailable') },
    { community: failed('unavailable') },
    { releases: failed('unavailable') },
  ];
  for (const locale of locales) {
    const renders = [
      ...(await Promise.all(
        states.map((state) => render({ locale, ...state })),
      )),
      await renderSignedOut(locale),
      await renderHeader(locale),
      await renderLoading(locale),
    ];
    for (const html of renders) {
      const text = textOf(html);
      for (const banned of bannedText)
        assert.ok(!text.includes(banned), `${locale}: "${banned}"`);
      assert.doesNotMatch(text, /[\w.+-]+@[\w-]+\.\w+/, 'no email');
      for (const id of [releaseNow, releaseBefore, releaseCursor])
        assert.ok(!html.includes(id), `${locale}: release id`);
      assert.ok(!html.includes('2026-11-01T08:00'), 'no onboarding time');
      assert.doesNotMatch(
        text,
        /\b(export|deletion|delete)\w* (was|has been|is) (requested|pending|started|done)/i,
      );
      assert.doesNotMatch(
        html,
        /IC\(|\{n\}|\{date\}|\{label\}|\{alias\}|\{hour\}|\{day\}/,
      );
      assert.doesNotMatch(html, glyphs, `${locale}: glyph or emoji`);
      assert.doesNotMatch(html, bidi, `${locale}: bidi mark`);
      assert.doesNotMatch(html, hidden, `${locale}: hidden character`);
    }
  }
});

test('AC26: the settings sources hold no bidi or hidden mark, dateStyle, signDisplay or zone literal', () => {
  const dir = new URL('./settings/', import.meta.url);
  const names = readdirSync(dir).filter((n) => /\.(ts|tsx)$/.test(n));
  assert.ok(names.length >= 7, 'the settings files');
  for (const name of names) {
    const source = readFileSync(new URL(name, dir), 'utf8');
    assert.doesNotMatch(source, bidi, `${name}: bidi mark`);
    assert.doesNotMatch(source, hidden, `${name}: hidden`);
    assert.doesNotMatch(source, /dateStyle|signDisplay/, name);
    assert.doesNotMatch(
      source,
      /Africa\/|Europe\/|America\/|Asia\//,
      `${name}: zone literal`,
    );
  }
  const copy = read('./settings/settings-copy.ts');
  assert.match(copy, /Intl\.NumberFormat\(/);
  assert.match(copy, /resolveTimeZone\(/);
});

// --- AC 28, 29: boundaries and docs -----------------------------------------------------------

test('AC28: the settings folder holds the eight files; server files never touch the client, the network or the clock', () => {
  const dir = new URL('./settings/', import.meta.url);
  assert.deepEqual(readdirSync(dir).sort(), [
    'actions.ts',
    'loading.tsx',
    'page.tsx',
    'settings-board.tsx',
    'settings-copy.ts',
    'settings-display.tsx',
    'settings-notifications.tsx',
    'settings-study.tsx',
  ]);
  for (const name of [
    'page.tsx',
    'loading.tsx',
    'settings-copy.ts',
    'settings-board.tsx',
  ]) {
    const source = read(`./settings/${name}`);
    assert.doesNotMatch(source, /['"]use client['"]/, name);
    assert.doesNotMatch(source, /['"]use server['"]/, name);
    assert.doesNotMatch(
      source,
      /\bfetch\(|localStorage|document\.cookie|Date\.now\(\)/,
      name,
    );
  }
  for (const name of [
    'settings-display.tsx',
    'settings-study.tsx',
    'settings-notifications.tsx',
  ])
    assert.match(read(`./settings/${name}`), /^['"]use client['"]/, name);
  for (const name of [
    'settings-study.tsx',
    'settings-notifications.tsx',
    'settings-board.tsx',
  ])
    assert.doesNotMatch(
      read(`./settings/${name}`),
      /localStorage|document\.cookie/,
      name,
    );
  const actions = read('./settings/actions.ts');
  assert.match(actions, /^['"]use server['"]/);
  assert.match(
    actions,
    /import\s*\{[^}]*\bsavePreferences\b[^}]*\}\s*from\s*'\.\.\/api-client'/,
  );
  assert.match(actions, /preferencesPatchSchema\.safeParse\(/);
  assert.doesNotMatch(actions, /completeOnboarding:\s*true|\bfetch\(/);
  // Only page.tsx and actions.ts import api-client values; no local Zod schema.
  for (const name of readdirSync(dir)) {
    const source = read(`./settings/${name}`);
    assert.doesNotMatch(
      source,
      /from\s*'zod'|\bz\.object\(/,
      `${name}: no local schema`,
    );
    if (!['page.tsx', 'actions.ts'].includes(name))
      assert.doesNotMatch(
        source,
        /import\s*\{[^}]*\}\s*from\s*'[./]*api-client'/,
        `${name} imports no api-client value`,
      );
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

const sha = (path: string) =>
  createHash('sha256').update(read(path)).digest('hex');

// Hashes of the modules 85a only imports, taken on abdy/84b (c7cf37c).
const unchangedHashes: [string, string][] = [
  [
    './api-client.ts',
    // re-taken for admin-unpublish and #123 web, then for #84c (planner web) and #124
    fileText['./api-client.ts'],
  ],
  ['./api-preferences.ts', fileText['./api-preferences.ts']],
  ['./content.ts', fileText['./content.ts']],
  ['./notifications-view.ts', fileText['./notifications-view.ts']],
  ['./dashboard/actions.ts', fileText['./dashboard/actions.ts']],
  [
    './dashboard/release-history.tsx',
    fileText['./dashboard/release-history.tsx'],
  ],
  [
    './dashboard/notifications-card.tsx',
    fileText['./dashboard/notifications-card.tsx'],
  ],
  ['./onboarding/actions.ts', fileText['./onboarding/actions.ts']],
];

test('AC28: the reused modules stay unchanged (imports only)', () => {
  for (const [path, hash] of unchangedHashes)
    assert.equal(sha(path), hash, `${path} is unchanged`);
});

test('AC29: docs/architecture.md places the switches on /settings (#85a) and says what /settings saves', () => {
  const docs = read('../../../docs/architecture.md');
  const paragraphs = docs.split(/\n\s*\n/);
  const notify = paragraphs.find(
    (p) => /notifications card/i.test(p) && /#85/.test(p),
  );
  assert.ok(notify, 'the notifications paragraph');
  assert.match(notify, /#85a/);
  assert.match(notify, /\/settings/);
  assert.match(notify, /Dashboard/);
  assert.match(notify, /owner/i);
  const prefs = paragraphs.find(
    (p) => /\/settings/.test(p) && /completeOnboarding/.test(p),
  );
  assert.ok(prefs, 'a sentence on /settings and completeOnboarding');
  assert.match(prefs, /\/v1\/me\/preferences/);
  assert.match(prefs, /reduced motion/i);
  assert.match(prefs, /study buddy/i);
  assert.match(prefs, /device/i);
});
