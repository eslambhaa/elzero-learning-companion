import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as React from 'react';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import type {
  ChallengeStatus,
  PlanResponse,
  ProgressResponse,
  WeeklySummaryResponse,
} from '@elzero/shared';
import { habitsText } from './habits-view';

// #82c (weekly challenge card on /dashboard) AC 1-24.
// Contract: .abdy/jobs/82c/tests.md.
//
// - api-client.ts: getChallenges = () => getRequest('challenges',
//   challengesResponseSchema), the schema imported from @elzero/shared.
// - dashboard/page.tsx: getChallenges() in the one data Promise.all, the
//   result destructured as `challenges` and passed as challenges={challenges}.
// - DashboardView takes `challenges: ApiResult<ChallengesResponse>`. The card
//   is <Card className="habits-card dashboard-challenge"
//   aria-labelledby="dashboard-challenge-title"> with CardHead (BoltIcon, h2),
//   then ul.dashboard-challenge-list > li.dashboard-challenge-item: a
//   .dashboard-challenge-head row (h3 + StatusBadge info chip), the
//   description p.hint (known keys only), a .dashboard-challenge-progress row
//   (label, <bdi dir="ltr">p / t</bdi>, StatusBadge success "Completed" when
//   completed), the ProgressBar, then the last-day p.hint. The grid gets the
//   class has-challenge if and only if the card renders.
// - dashboard-copy.ts exports challengeTitle(locale, key),
//   challengeDescription(locale, key, target) (null for unknown keys) and
//   challengeLastDay(locale, periodEnd, timeZone).
// - roadmap/roadmap-icons.tsx exports BoltIcon.

// --- Harness -----------------------------------------------------------------

// The .tsx files run as CommonJS under tsx with classic JSX, so provide React
// globally and resolve @elzero/ui (exports has only an "import" condition) to
// its built entry, as dashboard-view.test.ts does.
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
// The API client reads the bearer from the Supabase session (cookies); a fixed
// session stands in for it so getChallenges can run with fetch stubbed, as in
// notifications.test.ts.
const sessionValue = 'session-value';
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

type Mod = Record<string, unknown>;
// Modules and exports that do not exist yet are loaded lazily, so each test
// fails on its own.
const load = (path: string) => import(path) as Promise<Mod>;
async function component(path: string, name: string) {
  const mod = await load(path);
  assert.equal(typeof mod[name], 'function', `${path} exports ${name}`);
  return mod[name] as React.FC<Record<string, unknown>>;
}
async function helper(name: string) {
  const mod = await load('./dashboard/dashboard-copy');
  assert.equal(typeof mod[name], 'function', `dashboard-copy exports ${name}`);
  return mod[name] as (...args: unknown[]) => unknown;
}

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
    .replace(/\s+([).,:])/g, '$1')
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
const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');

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
function allByClass(html: string, name: string): string[] {
  return [...html.matchAll(classRe(name))].map((m) => outer(html, m.index));
}
/** The first element carrying the whole class name `name`. */
function byClass(html: string, name: string): string {
  const found = allByClass(html, name);
  assert.ok(found.length > 0, `no .${name}`);
  return found[0]!;
}
/** The card labelled by the h2 whose text is `title`. */
function card(html: string, title: string): string {
  const h2 = [...html.matchAll(/<h2\b([^>]*)>([\s\S]*?)<\/h2>/g)].find(
    (m) => textOf(m[2]!) === title,
  );
  assert.ok(h2, `no h2 "${title}"`);
  const id = h2[1]!.match(/\bid="([^"]+)"/)?.[1];
  assert.ok(id, `h2 "${title}" has no id`);
  const at = html.indexOf(`aria-labelledby="${id}"`);
  assert.ok(at >= 0, `nothing is labelled by h2 "${title}"`);
  return outer(html, html.lastIndexOf('<', at));
}
const attr = (attrs: string, name: string) =>
  attrs.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1];
const progressbars = (html: string) =>
  [...html.matchAll(/<div\b([^>]*\brole="progressbar"[^>]*)>/g)].map(
    (m) => m[1]!,
  );
const headings = (html: string, levels = '12') =>
  [
    ...html
      .replace(/<dialog\b[\s\S]*?<\/dialog>/g, '')
      .matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/g),
  ]
    .filter((m) => levels.includes(m[1]!))
    .map((m) => `h${m[1]} ${textOf(m[2]!)}`);
const banners = (html: string) =>
  (html.match(/class="ui-banner ui-tone-/g) ?? []).length;
/** The `class` value of the .dashboard-grid element. */
const gridClass = (html: string) =>
  byClass(html, 'dashboard-grid').match(/^<[^>]*\bclass="([^"]*)"/)![1]!;

// --- Fixtures ----------------------------------------------------------------

const ok = <T>(data: T) => ({ ok: true as const, data });
const failed = (error: string) => ({ ok: false as const, error });

const weekly = (extra: Partial<ChallengeStatus> = {}): ChallengeStatus => ({
  key: 'weekly_verified_passes',
  kind: 'weekly',
  version: 1,
  xp: 25,
  periodStart: '2026-12-12',
  periodEnd: '2026-12-19',
  progress: 1,
  target: 2,
  completed: false,
  ...extra,
});
const monthly = (extra: Partial<ChallengeStatus> = {}): ChallengeStatus => ({
  key: 'monthly_verified_passes',
  kind: 'monthly',
  version: 1,
  xp: 75,
  periodStart: '2026-12-01',
  periodEnd: '2027-01-01',
  progress: 4,
  target: 6,
  completed: false,
  ...extra,
});
const list = (...challenges: ChallengeStatus[]) => ok({ challenges });

const planData = (): PlanResponse => ({
  items: [
    {
      key: 'javascript',
      minutes: 45,
      tasks: 3,
      remaining: 12,
      titleEn: 'JavaScript',
      titleAr: 'جافاسكريبت',
    },
    { key: 'css', minutes: 30, tasks: 2, titleEn: 'CSS', titleAr: null },
  ],
});
const weekData = (): WeeklySummaryResponse => ({
  completedItems: 5,
  timerMinutes: 120,
  streak: { current: 4, longest: 6 },
  evidence: { selfReport: 2, githubUrl: 1 },
  from: '2026-12-07T00:00:00.000Z',
  to: '2026-12-14T00:00:00.000Z',
  returning: false,
});
const breakdown = (completed: number, required: number, percent: number) => ({
  completed,
  required,
  percent,
  lessons: { completed, required },
  assignments: { completed: 0, required: 0 },
  quizzes: { completed: 0, required: 0 },
});
const progressData = (): ProgressResponse => ({
  version: { label: '2026.1' },
  completion: { core: breakdown(30, 120, 25), full: breakdown(40, 200, 20) },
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
const notices = createElement(
  'section',
  { 'aria-labelledby': 'probe-notices', 'data-probe': 'notifications' },
  createElement('h2', { id: 'probe-notices' }, 'Notifications'),
);

type Props = Record<string, unknown>;
const baseProps = (): Props => ({
  locale: 'en',
  plan: ok(planData()),
  review: ok({ items: [] }),
  week: ok(weekData()),
  progress: ok(progressData()),
  today: ok({
    date: '2026-12-14',
    timeZone: 'Asia/Tokyo',
    minutes: 20,
    tasks: 1,
    minutesGoal: 60,
    tasksGoal: 2,
    dayFraction: 0.5,
    session: null,
  }),
  timeZone: 'Asia/Tokyo',
  hero: { stageKnown: true, firstLessonKey: 'javascript.lesson-001' },
  notifications: notices,
  challenges: list(weekly()),
});
async function render(extra: Props = {}) {
  const View = await component('./dashboard/dashboard-view', 'DashboardView');
  return wrap(createElement(View, { ...baseProps(), ...extra } as never));
}
const TITLE = { en: 'Weekly challenge', ar: 'تحدي الأسبوع' };
/** The challenge card (the element with the whole class dashboard-challenge). */
const challengeCard = (html: string) => byClass(html, 'dashboard-challenge');
const items = (html: string) =>
  allByClass(challengeCard(html), 'dashboard-challenge-item');
const RULE = {
  en: 'Browser checks and lessons you mark complete do not count.',
  ar: 'فحوص المتصفح والدروس التي تعلّمها مكتملة لا تُحتسب.',
};

// --- AC1: the client -----------------------------------------------------------

test('AC1: getChallenges is getRequest with the shared strict schema, and apps/web defines no challenge schema', async () => {
  const source = read('./api-client.ts');
  const line = source.match(
    /export const getChallenges\s*=\s*\(\)\s*=>\s*([\s\S]*?);/,
  );
  assert.ok(line, 'export const getChallenges = () => …;');
  assert.equal(
    line[1]!.replace(/\s+/g, ''),
    "getRequest('challenges',challengesResponseSchema)",
  );
  const shared = [
    ...source.matchAll(/import\s*\{([^}]*)\}\s*from\s*'@elzero\/shared'/g),
  ].flatMap((m) => m[1]!.split(',').map((name) => name.trim()));
  assert.ok(
    shared.includes('challengesResponseSchema'),
    'challengesResponseSchema imported from @elzero/shared',
  );
  const app = fileURLToPath(new URL('./', import.meta.url));
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = `${dir}/${name}`;
      if (name === 'node_modules' || name.startsWith('.')) return [];
      if (statSync(path).isDirectory()) return walk(path);
      return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
    });
  for (const path of walk(app.replace(/\/$/, '')))
    assert.doesNotMatch(
      readFileSync(path, 'utf8'),
      /\b(?:const|let|var|function)\s+\w*[cC]hallenges?\w*Schema\b/,
      `${path} defines no challenge schema`,
    );
  const mod = await load('./api-client');
  assert.equal(typeof mod.getChallenges, 'function', 'getChallenges exported');
});

type Call = { url: string; init: RequestInit };
const realFetch = globalThis.fetch;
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

test('AC1: getChallenges sends one bearer GET to /v1/challenges and maps every outcome', async () => {
  const mod = await load('./api-client');
  assert.equal(typeof mod.getChallenges, 'function', 'getChallenges exported');
  const get = mod.getChallenges as () => Promise<unknown>;
  const body = { challenges: [weekly(), monthly()] };
  const { result, calls } = await withFetch(() => json(200, body), get);
  assert.deepEqual(result, { ok: true, data: body });
  assert.equal(calls.length, 1);
  const [{ url, init }] = calls as [Call];
  assert.equal(url, 'http://api.test/v1/challenges');
  assert.ok(
    init.method === undefined || init.method === 'GET',
    'GET only (no method)',
  );
  assert.equal(init.body, undefined, 'no body');
  assert.equal(
    new Headers(init.headers).get('authorization'),
    `Bearer ${sessionValue}`,
  );
  assert.equal(init.cache, 'no-store');
  assert.ok(init.signal, 'a timeout signal');
  const cases: [Response | 'throw', string][] = [
    [json(401, { code: 'unauthenticated' }), 'unauthenticated'],
    [json(503, { code: 'service_unavailable' }), 'unavailable'],
    [json(400, { code: 'invalid_request' }), 'invalid'],
    [json(500, { code: 'internal_error' }), 'failed'],
    // The schema is strict: an extra field fails the parse.
    [json(200, { challenges: [{ ...weekly(), extra: 1 }] }), 'failed'],
    [json(200, { challenges: [{ ...weekly(), kind: 'daily' }] }), 'failed'],
    ['throw', 'unavailable'],
  ];
  for (const [response, error] of cases) {
    const { result: out } = await withFetch(() => {
      if (response === 'throw') throw new TypeError('network');
      return response;
    }, get);
    assert.deepEqual(out, { ok: false, error }, error);
  }
  const { result: noBase, calls: none } = await withFetch(
    () => json(200, body),
    async () => {
      delete process.env.NEXT_PUBLIC_API_URL;
      return get();
    },
  );
  assert.deepEqual(noBase, { ok: false, error: 'unavailable' });
  assert.equal(none.length, 0, 'no request without NEXT_PUBLIC_API_URL');
});

// --- AC2-AC3: page wiring ------------------------------------------------------

test('AC2: the page adds getChallenges() to the one data Promise.all and passes challenges to DashboardView', () => {
  const page = read('./dashboard/page.tsx');
  assert.match(
    page,
    /import\s*\{[^}]*\bgetChallenges\b[^}]*\}\s*from\s*'\.\.\/api-client'/,
  );
  assert.equal((page.match(/\bgetChallenges\(/g) ?? []).length, 1);
  const all = [
    ...page.matchAll(
      /const \[([^\]]+)\]\s*=\s*await Promise\.all\(\[([\s\S]*?)\]\);/g,
    ),
  ].find((m) => m[2]!.includes('getPlan('));
  assert.ok(all, 'the data Promise.all');
  const names = all[1]!
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const calls = all[2]!
    .split(/,\s*(?=\w+\()/)
    .map((s) => s.trim().replace(/,$/, ''));
  assert.equal(names.length, calls.length);
  const at = calls.findIndex((call) => call === 'getChallenges()');
  assert.ok(at >= 0, 'getChallenges() in the data Promise.all');
  assert.equal(names[at], 'challenges', 'destructured as challenges');
  const signedOut = page.search(/if \(!signedIn\)/);
  assert.ok(signedOut >= 0 && signedOut < page.indexOf('getChallenges('));
  const after = page.slice(signedOut);
  assert.equal(
    (after.match(/\bawait\b/g) ?? []).length,
    1,
    'one await after the signed-in check: no second request or waterfall',
  );
  assert.equal((after.match(/Promise\.all\(/g) ?? []).length, 1);
  const view = page.slice(page.indexOf('<DashboardView'));
  assert.match(view, /\bchallenges=\{challenges\}/);
  assert.match(view, /\btimeZone=\{/);
});

test('AC3: the signed-out view and the loading state do not know about challenges', async () => {
  assert.doesNotMatch(read('./dashboard/loading.tsx'), /challenge/i);
  const Out = await component(
    './dashboard/dashboard-view',
    'DashboardSignedOut',
  );
  for (const locale of ['en', 'ar'] as const) {
    const html = wrap(createElement(Out, { locale } as never));
    assert.doesNotMatch(html, /dashboard-challenge|has-challenge/);
    assert.doesNotMatch(textOf(html), new RegExp(TITLE[locale], 'i'));
  }
});

// --- AC4-AC6: which card renders ------------------------------------------------

test('AC5: no weekly challenge renders nothing and leaves the 82a grid as it was', async () => {
  for (const locale of ['en', 'ar'] as const)
    for (const challenges of [list(), list(monthly())]) {
      const html = await render({ locale, challenges });
      const where = `${locale} ${challenges.data.challenges.length}`;
      assert.doesNotMatch(html, /dashboard-challenge|has-challenge/, where);
      assert.doesNotMatch(textOf(html), new RegExp(TITLE[locale], 'i'), where);
      const text = textOf(html).split(habitsText[locale].timerNote).join(' ');
      assert.doesNotMatch(text, /\bXP\b|\+75/, where);
      assert.equal(gridClass(html), 'dashboard-grid', where);
      assert.equal(
        headings(html).length,
        7,
        `${where}: h1, hero and the five 82a cards`,
      );
    }
});

test('AC6 and AC14: a failed request shows the card head with the sign-in hint or one warning banner, nothing else', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const t = habitsText[locale];
    const out = await render({
      locale,
      challenges: failed('unauthenticated'),
    });
    const box = card(out, TITLE[locale]);
    assert.match(gridClass(out), /\bhas-challenge\b/, `${locale} grid class`);
    assert.ok(textOf(box).includes(t.signIn), `${locale} sign-in hint`);
    assert.equal(banners(box), 0, `${locale} no banner when signed out`);
    for (const error of ['unavailable', 'invalid', 'failed']) {
      const html = await render({ locale, challenges: failed(error) });
      const down = card(html, TITLE[locale]);
      const where = `${locale} ${error}`;
      assert.match(gridClass(html), /\bhas-challenge\b/, where);
      assert.equal(banners(down), 1, `${where}: one banner`);
      assert.match(down, /class="ui-banner ui-tone-warning/, where);
      assert.ok(textOf(down).includes(t.error), where);
      assert.doesNotMatch(textOf(down), new RegExp(t.signIn), where);
    }
    for (const error of ['unauthenticated', 'unavailable', 'failed']) {
      const html = await render({ locale, challenges: failed(error) });
      const down = card(html, TITLE[locale]);
      const where = `${locale} ${error}`;
      assert.match(down, /class="(?:[^"]*\s)?dashboard-challenge(?:\s|")/);
      assert.equal(progressbars(down).length, 0, `${where}: no bar`);
      assert.doesNotMatch(down, /ui-status-badge/, `${where}: no chip`);
      assert.doesNotMatch(textOf(down), /[0-9٠-٩]|XP/, `${where}: no figures`);
      assert.doesNotMatch(
        textOf(down),
        /Last day|آخر يوم/,
        `${where}: no date`,
      );
      assert.equal(
        allByClass(down, 'dashboard-challenge-item').length,
        0,
        where,
      );
      // Every other card still renders.
      byClass(html, 'dashboard-hero');
      const titles =
        locale === 'en'
          ? ['Daily goal', 'Track progress: Core and Full', 'Next up']
          : ['هدفك اليومي', 'تقدّم المسار: الأساسي والكامل', 'التالي في خطتك'];
      for (const title of [...titles, 'Notifications']) card(html, title);
      assert.ok(html.includes('habits-weekly-title'), `${where}: weekly card`);
    }
  }
});

test('AC6: other failed requests never hide the challenge card', async () => {
  const html = await render({
    plan: failed('unavailable'),
    review: failed('unavailable'),
    week: failed('unavailable'),
    progress: failed('unavailable'),
    today: failed('unavailable'),
    hero: { stageKnown: false, firstLessonKey: null },
  });
  const box = card(html, TITLE.en);
  assert.equal(items(html).length, 1);
  assert.match(box, /<bdi dir="ltr">1 \/ 2<\/bdi>/);
  assert.equal(banners(box), 0);
  assert.match(gridClass(html), /\bhas-challenge\b/);
});

// --- AC7-AC10: card content --------------------------------------------------

test('AC7 and AC8: the card head, one item, and the item parts in DOM order (en)', async () => {
  const html = await render();
  const box = challengeCard(html);
  assert.match(
    box,
    /^<section\b[^>]*\baria-labelledby="dashboard-challenge-title"/,
  );
  assert.match(box, /^<[^>]*\bclass="[^"]*\bhabits-card\b/, 'habits-card');
  assert.equal(card(html, TITLE.en), box, 'labelled by its own h2');
  const h2 = box.match(/<h2\b[^>]*\bid="dashboard-challenge-title"[^>]*>/);
  assert.ok(h2, 'h2#dashboard-challenge-title');
  const head = byClass(box, 'habits-card-head');
  assert.match(
    head,
    /<svg\b[^>]*aria-hidden="true"[\s\S]*<h2\b/,
    'icon before the h2',
  );
  assert.doesNotMatch(box, /<a\b|<button\b|<form\b/, 'no link or button');
  const ul = byClass(box, 'dashboard-challenge-list');
  assert.match(ul, /^<ul\b/);
  const [item, ...rest] = items(html);
  assert.equal(rest.length, 0, 'one item');
  assert.match(item!, /^<li\b/);
  const row = byClass(item!, 'dashboard-challenge-head');
  const h3 = row.match(/<h3\b[^>]*>([\s\S]*?)<\/h3>/);
  assert.ok(h3, 'h3 in the head row');
  assert.equal(textOf(h3[1]!), 'Verified passes');
  const chip = row.match(
    /<span class="ui-status-badge ui-tone-info">([\s\S]*?)<\/span>/,
  );
  assert.ok(chip, 'an info StatusBadge in the head row');
  assert.ok(row.indexOf('<h3') < chip.index!, 'chip after the title');
  assert.equal(textOf(chip[1]!), '+25 XP after verification only');
  assert.match(chip[1]!, /<bdi dir="ltr">\+25 XP<\/bdi>/);
  const progress = byClass(item!, 'dashboard-challenge-progress');
  assert.match(
    textOf(progress),
    /^Verified progress 1 \/ 2$/,
    'label then numbers',
  );
  assert.match(progress, /<bdi dir="ltr">1 \/ 2<\/bdi>/);
  assert.doesNotMatch(progress, /ui-status-badge/, 'not completed');
  const bars = progressbars(item!);
  assert.equal(bars.length, 1);
  assert.equal(attr(bars[0]!, 'aria-label'), 'Verified progress: 1 of 2');
  assert.equal(attr(bars[0]!, 'aria-valuenow'), '50');
  const hints = [...item!.matchAll(/<p class="hint">([\s\S]*?)<\/p>/g)].map(
    (m) => textOf(m[1]!),
  );
  assert.deepEqual(hints, [
    `Get 2 verified passes this week. ${RULE.en}`,
    'Last day: Friday, December 18',
  ]);
  const order = [
    'dashboard-challenge-head',
    'Get 2 verified passes',
    'dashboard-challenge-progress',
    'role="progressbar"',
    'Last day:',
  ].map((part) => item!.indexOf(part));
  assert.ok(
    order.every((at) => at >= 0),
    `every part present ${String(order)}`,
  );
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
    'DOM order',
  );
});

test('AC7 to AC11: the Arabic card with the chip, label, bar name and last day', async () => {
  const html = await render({ locale: 'ar' });
  const box = card(html, TITLE.ar);
  const [item] = items(html);
  assert.ok(item);
  assert.equal(
    textOf(item.match(/<h3\b[^>]*>([\s\S]*?)<\/h3>/)![1]!),
    'النجاحات الموثّقة',
  );
  const chip = item.match(
    /<span class="ui-status-badge ui-tone-info">([\s\S]*?)<\/span>/,
  );
  assert.ok(chip);
  assert.equal(textOf(chip[1]!), '+25 XP بعد التحقق فقط');
  assert.match(chip[1]!, /<bdi dir="ltr">\+25 XP<\/bdi>/);
  const progress = byClass(item, 'dashboard-challenge-progress');
  assert.match(textOf(progress), /^التقدم الموثّق 1 \/ 2$/);
  assert.match(progress, /<bdi dir="ltr">1 \/ 2<\/bdi>/);
  const [bar] = progressbars(item);
  assert.ok(bar);
  assert.equal(attr(bar, 'aria-label'), 'التقدم الموثّق: 1 من 2');
  assert.equal(attr(bar, 'aria-valuenow'), '50');
  const text = textOf(box);
  assert.ok(
    text.includes(`حقّق نجاحين موثّقين هذا الأسبوع. ${RULE.ar}`),
    'description',
  );
  const last = [...item.matchAll(/<p class="hint">([\s\S]*?)<\/p>/g)]
    .map((m) => textOf(m[1]!))
    .find((line) => line.startsWith('آخر يوم:'));
  assert.ok(last, 'آخر يوم: line');
  assert.match(last, /الجمعة/);
  assert.match(last, /ديسمبر/);
  assert.doesNotMatch(last, /UTC/);
});

test('AC10: the description follows the Arabic plural forms and the English singular', async () => {
  const ar: [number, string][] = [
    [1, 'حقّق نجاحًا موثّقًا واحدًا هذا الأسبوع.'],
    [2, 'حقّق نجاحين موثّقين هذا الأسبوع.'],
    [3, 'حقّق 3 نجاحات موثّقة هذا الأسبوع.'],
    [10, 'حقّق 10 نجاحات موثّقة هذا الأسبوع.'],
    [11, 'حقّق 11 نجاحًا موثّقًا هذا الأسبوع.'],
    [99, 'حقّق 99 نجاحًا موثّقًا هذا الأسبوع.'],
    [100, 'حقّق 100 نجاح موثّق هذا الأسبوع.'],
  ];
  for (const [target, lead] of ar) {
    const text = textOf(
      challengeCard(
        await render({
          locale: 'ar',
          challenges: list(weekly({ target, progress: 0 })),
        }),
      ),
    );
    assert.ok(text.includes(`${lead} ${RULE.ar}`), `ar ${target}: ${text}`);
  }
  const en: [number, string][] = [
    [1, 'Get 1 verified pass this week.'],
    [2, 'Get 2 verified passes this week.'],
    [5, 'Get 5 verified passes this week.'],
  ];
  for (const [target, lead] of en) {
    const text = textOf(
      challengeCard(
        await render({ challenges: list(weekly({ target, progress: 0 })) }),
      ),
    );
    assert.ok(text.includes(`${lead} ${RULE.en}`), `en ${target}: ${text}`);
  }
  const describe = await helper('challengeDescription');
  assert.equal(
    describe('en', 'weekly_verified_passes', 2),
    `Get 2 verified passes this week. ${RULE.en}`,
  );
  assert.equal(describe('en', 'weekly_unknown_thing', 2), null);
  assert.equal(describe('ar', 'weekly_unknown_thing', 2), null);
  const title = await helper('challengeTitle');
  assert.equal(title('en', 'weekly_verified_passes'), 'Verified passes');
  assert.equal(title('ar', 'weekly_verified_passes'), 'النجاحات الموثّقة');
  assert.equal(title('en', 'weekly_unknown_thing'), "This week's challenge");
  assert.equal(title('ar', 'weekly_unknown_thing'), 'تحدٍّ هذا الأسبوع');
});

test('AC8 and Q4: progress above the target shows the real numbers, a full bar and Completed', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await render({
      locale,
      challenges: list(weekly({ progress: 3, target: 2, completed: true })),
    });
    const [item] = items(html);
    assert.ok(item);
    const progress = byClass(item, 'dashboard-challenge-progress');
    assert.match(progress, /<bdi dir="ltr">3 \/ 2<\/bdi>/, locale);
    const badge = progress.match(
      /<span class="ui-status-badge ui-tone-success">([\s\S]*?)<\/span>/,
    );
    assert.ok(badge, `${locale} completed badge in the progress row`);
    assert.equal(textOf(badge[1]!), locale === 'en' ? 'Completed' : 'مكتمل');
    assert.ok(
      progress.indexOf('3 / 2') < badge.index!,
      `${locale} badge after the numbers`,
    );
    const [bar] = progressbars(item);
    assert.equal(attr(bar!, 'aria-valuenow'), '100', locale);
    assert.equal(
      attr(bar!, 'aria-label'),
      locale === 'en' ? 'Verified progress: 3 of 2' : 'التقدم الموثّق: 3 من 2',
    );
  }
});

test('AC8: Completed follows the completed field only; zero progress is an empty bar', async () => {
  for (const locale of ['en', 'ar'] as const)
    for (const state of [
      { progress: 1, completed: false },
      { progress: 2, completed: false },
      { progress: 0, completed: false },
    ]) {
      const html = await render({
        locale,
        challenges: list(weekly({ ...state, target: 2 })),
      });
      const box = challengeCard(html);
      const where = `${locale} ${state.progress}`;
      assert.doesNotMatch(
        textOf(byClass(box, 'dashboard-challenge-progress')),
        /Completed|مكتمل/,
        where,
      );
      assert.doesNotMatch(box, /ui-tone-success/, where);
      assert.match(
        box,
        new RegExp(`<bdi dir="ltr">${state.progress} / 2</bdi>`),
        where,
      );
      assert.equal(
        attr(progressbars(box)[0]!, 'aria-valuenow'),
        String(state.progress * 50),
        where,
      );
    }
  const done = challengeCard(
    await render({
      challenges: list(weekly({ progress: 2, target: 2, completed: true })),
    }),
  );
  assert.match(textOf(done), /Completed/);
  const third = challengeCard(
    await render({
      challenges: list(weekly({ progress: 1, target: 3 })),
    }),
  );
  assert.equal(attr(progressbars(third)[0]!, 'aria-valuenow'), '33');
});

test('AC9: an unknown key gets the generic title, no description, and the key is never shown', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await render({
      locale,
      challenges: list(weekly({ key: 'weekly_mystery_quest' })),
    });
    const [item] = items(html);
    assert.ok(item);
    assert.equal(
      textOf(item.match(/<h3\b[^>]*>([\s\S]*?)<\/h3>/)![1]!),
      locale === 'en' ? "This week's challenge" : 'تحدٍّ هذا الأسبوع',
    );
    const hints = [...item.matchAll(/<p class="hint">([\s\S]*?)<\/p>/g)];
    assert.equal(hints.length, 1, `${locale}: only the last-day line`);
    assert.match(textOf(hints[0]![1]!), /^(Last day|آخر يوم):/);
    assert.doesNotMatch(textOf(html), /weekly_mystery_quest|mystery/, locale);
    assert.doesNotMatch(textOf(item), /Get \d|حقّق/, locale);
    // The known key is never shown as text either.
    assert.doesNotMatch(
      textOf(challengeCard(await render({ locale }))),
      /weekly_verified_passes|_/,
      locale,
    );
  }
});

test('AC4: only weekly challenges render, in API order', async () => {
  const html = await render({
    challenges: list(
      weekly({ key: 'weekly_mystery_quest', xp: 10, progress: 0, target: 1 }),
      monthly(),
      weekly(),
    ),
  });
  const found = items(html);
  assert.equal(found.length, 2, 'two weekly items');
  assert.deepEqual(
    found.map((item) => textOf(item.match(/<h3\b[^>]*>([\s\S]*?)<\/h3>/)![1]!)),
    ["This week's challenge", 'Verified passes'],
  );
  const text = textOf(challengeCard(html));
  assert.match(text, /\+10 XP after verification only/);
  assert.match(text, /\+25 XP after verification only/);
  assert.doesNotMatch(text, /\+75|4 \/ 6|monthly|month/i, 'no monthly item');
  assert.equal(progressbars(challengeCard(html)).length, 2);
  assert.deepEqual(headings(challengeCard(html), '23'), [
    'h2 Weekly challenge',
    "h3 This week's challenge",
    'h3 Verified passes',
  ]);
});

// --- AC11: the last day ----------------------------------------------------------

test('AC11: challengeLastDay is periodEnd minus one day as a UTC calendar date', async () => {
  const lastDay = await helper('challengeLastDay');
  const en = String(lastDay('en', '2026-12-19', 'Africa/Cairo'));
  assert.match(en, /^Last day: /);
  assert.match(en, /Friday/);
  assert.match(en, /December 18\b/);
  assert.doesNotMatch(en, /UTC/);
  const newYear = String(lastDay('en', '2027-01-02', 'Africa/Cairo'));
  assert.match(newYear, /Friday/);
  assert.match(newYear, /January 1\b/);
  const ar = String(lastDay('ar', '2026-12-19', 'Africa/Cairo'));
  assert.match(ar, /^آخر يوم: /);
  assert.match(ar, /الجمعة/);
  assert.match(ar, /ديسمبر/);
  assert.doesNotMatch(ar, /UTC/);
  // A month boundary: 2027-03-01 is exclusive, so the last day is Feb 28.
  assert.match(String(lastDay('en', '2027-03-01', 'Africa/Cairo')), /Feb/);
  const source = read('./dashboard/dashboard-copy.ts');
  assert.doesNotMatch(source, /Date\.now\(/, 'pure: no Date.now()');
  assert.doesNotMatch(source, /^\s*['"]use client['"]/);
});

test('AC11: the UTC note appears only when the saved zone is missing or invalid', async () => {
  const lastDay = await helper('challengeLastDay');
  for (const zone of [null, 'Not/AZone']) {
    assert.match(String(lastDay('en', '2026-12-19', zone)), /\(UTC\)$/);
    assert.match(String(lastDay('ar', '2026-12-19', zone)), /\(بتوقيت UTC\)$/);
  }
  for (const zone of ['Africa/Cairo', 'America/Los_Angeles', 'Asia/Tokyo'])
    assert.doesNotMatch(String(lastDay('en', '2026-12-19', zone)), /UTC/);
  const html = await render({ timeZone: null });
  assert.ok(
    textOf(challengeCard(html)).includes('Last day: Friday, December 18 (UTC)'),
  );
  const bad = await render({ locale: 'ar', timeZone: 'Not/AZone' });
  assert.match(textOf(challengeCard(bad)), /\(بتوقيت UTC\)/);
  const cairo = await render({ timeZone: 'Africa/Cairo' });
  assert.doesNotMatch(textOf(challengeCard(cairo)), /UTC/);
});

test('AC11: the last day does not depend on the process time zone', async () => {
  const lastDay = await helper('challengeLastDay');
  const before = process.env.TZ;
  try {
    for (const zone of ['America/Los_Angeles', 'Pacific/Kiritimati', 'UTC']) {
      process.env.TZ = zone;
      assert.match(
        String(lastDay('en', '2026-12-19', 'Africa/Cairo')),
        /Friday, December 18\b/,
        zone,
      );
      assert.match(
        String(lastDay('en', '2027-01-02', 'Africa/Cairo')),
        /Friday, January 1\b/,
        zone,
      );
      const html = await render();
      assert.ok(
        textOf(challengeCard(html)).includes('Last day: Friday, December 18'),
        zone,
      );
    }
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
});

// --- AC12, AC18, AC19: honest wording and a11y -----------------------------------

test('AC12 and AC19: no earned XP, week number, topic, placement, glyphs, emoji or template text in any state', async () => {
  const states: Props[] = [
    {},
    { challenges: list(weekly({ progress: 2, completed: true })) },
    { challenges: list(weekly({ progress: 5, target: 2, completed: true })) },
    { challenges: list(weekly({ key: 'weekly_mystery_quest' })) },
    { challenges: list(weekly({ target: 1, progress: 0 })) },
    { challenges: failed('unauthenticated') },
    { challenges: failed('unavailable') },
  ];
  for (const locale of ['en', 'ar'])
    for (const state of states) {
      const box = challengeCard(await render({ locale, ...state }));
      const text = textOf(box);
      const where = `${locale} ${JSON.stringify(state).slice(0, 80)}`;
      assert.doesNotMatch(
        text,
        /\b(earned|earn|awarded|credited|added|given|gained|won)\b|you got|placement|level|streak|total/i,
        where,
      );
      assert.doesNotMatch(text, /\bDOM\b/, where);
      assert.doesNotMatch(
        text,
        /حصلت|كسبت|ربحت|أُضيفت|أضيفت|تحديد المستوى|المستوى|سلسلة/,
        where,
      );
      assert.doesNotMatch(text, /#/, `${where}: no week number`);
      assert.equal(
        (text.match(/\bXP\b/g) ?? []).length,
        allByClass(box, 'dashboard-challenge-item').length,
        `${where}: XP only in each chip`,
      );
      assert.doesNotMatch(text, /[✓✔→←⌘✕⚡]|\p{Extended_Pictographic}/u, where);
      assert.doesNotMatch(text, /IC\(|\{\w+\}/, where);
      for (const svg of box.match(/<svg\b[^>]*>/g) ?? [])
        assert.match(svg, /aria-hidden="true"/, where);
      assert.doesNotMatch(
        box,
        /<svg\b[^>]*>(?:(?!<\/svg>)[\s\S])*<(title|text)\b/,
        where,
      );
      assert.doesNotMatch(box, /<a\b|<button\b|<form\b|<input\b/, where);
    }
});

test('AC13, AC14 and AC18: the card sits after the progress card, with one h2 and an h3 per item in the outline', async () => {
  const html = await render();
  assert.match(gridClass(html), /\bhas-challenge\b/);
  assert.deepEqual(headings(html), [
    'h1 Welcome — ready for your next step?',
    'h2 JavaScript',
    'h2 Daily goal',
    'h2 Track progress: Core and Full',
    'h2 Weekly challenge',
    'h2 Next up',
    'h2 This week',
    'h2 Notifications',
  ]);
  const grid = byClass(html, 'dashboard-grid');
  const at = (part: string) => grid.indexOf(part);
  assert.ok(at('dashboard-progress-title') >= 0);
  assert.ok(
    at('dashboard-progress-title') < at('dashboard-challenge-title') &&
      at('dashboard-challenge-title') < at('habits-weekly-title') &&
      at('habits-weekly-title') < at('data-probe="notifications"'),
    'progress, challenge, next up/weekly, notifications',
  );
  const ar = headings(await render({ locale: 'ar' }));
  assert.deepEqual(ar.slice(3, 6), [
    'h2 تقدّم المسار: الأساسي والكامل',
    'h2 تحدي الأسبوع',
    'h2 التالي في خطتك',
  ]);
  const both = headings(html, '123');
  const h2 = both.indexOf('h2 Weekly challenge');
  assert.equal(both[h2 + 1], 'h3 Verified passes', 'the item h3 under the h2');
});

// --- AC14-AC17: stylesheet ---------------------------------------------------------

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
const styles = read('./styles.css');
const rules = parseCss(styles);
/** The cascaded value of `prop` for exactly `selector` at a viewport width. */
function value(selector: string, prop: string, width: number) {
  let found: string | undefined;
  for (const rule of rules)
    if (rule.selectors.includes(selector) && applies(rule.media, width))
      for (const [name, val] of rule.decls) if (name === prop) found = val;
  return found;
}
const areas = (text: string | undefined) =>
  text?.replace(/"/g, "'").replace(/\s+/g, ' ');
const challengeRules = rules.filter((rule) =>
  rule.selectors.some((selector) => /challenge/.test(selector)),
);
/** Rules with a selector matching `pattern` that declare prop: value. */
const declares = (pattern: RegExp, prop: string, val: string, width = 1440) =>
  challengeRules.some(
    (rule) =>
      applies(rule.media, width) &&
      rule.selectors.some((selector) => pattern.test(selector)) &&
      rule.decls.some(([name, v]) => name === prop && v === val),
  );

test('AC14: has-challenge areas put the card beside progress from 1100px; the plain grid is unchanged', () => {
  for (const width of [1100, 1440])
    assert.equal(
      areas(
        value('.dashboard-grid.has-challenge', 'grid-template-areas', width),
      ),
      "'hero goal' 'progress challenge' 'next weekly' 'next notifications'",
      `${width}px`,
    );
  assert.equal(
    areas(value('.dashboard-grid', 'grid-template-areas', 1440)),
    "'hero goal' 'progress weekly' 'next notifications'",
  );
  assert.equal(
    value(
      '.dashboard-grid.has-challenge > .dashboard-challenge',
      'grid-area',
      1440,
    ),
    'challenge',
  );
  assert.equal(
    value('.dashboard-grid.has-challenge', 'grid-template-areas', 1099),
    undefined,
    'one column in DOM order below 1100px',
  );
  assert.equal(
    value(
      '.dashboard-grid.has-challenge > .dashboard-challenge',
      'grid-area',
      1099,
    ),
    undefined,
  );
  assert.doesNotMatch(
    value('.dashboard-grid', 'grid-template-columns', 1099) ?? '',
    /27\.5rem/,
  );
  for (const selector of ['.dashboard-grid.has-challenge'])
    for (const rule of rules.filter((r) => r.selectors.includes(selector)))
      assert.ok(
        rule.media && /min-width:\s*1100px/.test(rule.media),
        `${selector} only inside the 1100px block`,
      );
});

test('AC15 and AC16: a thin bar, stacked items with a divider, wrapping flex rows and weight-650 labels', () => {
  assert.ok(
    declares(
      /\.dashboard-challenge\b.*\.ui-progress-bar$/,
      'block-size',
      '0.375rem',
    ),
    'a thin bar',
  );
  assert.ok(
    declares(/\.dashboard-challenge-list$/, 'gap', '0.75rem'),
    'items stacked with a 0.75rem gap',
  );
  const divider = challengeRules.some(
    (rule) =>
      rule.selectors.some((s) =>
        /dashboard-challenge-item\s*(?:\+|~)|dashboard-challenge-item:not\(:first-child\)|dashboard-challenge-item:nth-child/.test(
          s,
        ),
      ) &&
      rule.decls.some(
        ([prop, val]) =>
          prop === 'border-block-start' && val === '1px solid var(--border)',
      ) &&
      rule.decls.some(
        ([prop, val]) => prop === 'padding-block-start' && val === '0.75rem',
      ),
  );
  assert.ok(divider, 'a divider from the second item on');
  for (const row of [
    'dashboard-challenge-head',
    'dashboard-challenge-progress',
  ]) {
    const end = new RegExp(`\\.${row}$`);
    for (const [prop, val] of [
      ['display', 'flex'],
      ['justify-content', 'space-between'],
      ['align-items', 'center'],
      ['flex-wrap', 'wrap'],
      ['gap', '0.5rem'],
    ] as const) {
      assert.ok(declares(end, prop, val), `.${row} { ${prop}: ${val} }`);
      assert.ok(declares(end, prop, val, 320), `.${row} at 320px`);
    }
  }
  assert.ok(declares(/dashboard-challenge.*\bh3\b/, 'font-weight', '650'));
  assert.ok(declares(/dashboard-challenge.*\bh3\b/, 'margin', '0'));
  assert.ok(declares(/dashboard-challenge.*\bh3\b/, 'font-size', '1rem'));
  assert.ok(
    declares(/dashboard-challenge-progress/, 'font-weight', '650'),
    'progress label weight 650',
  );
  assert.ok(
    declares(/dashboard-challenge-progress/, 'font-size', '0.875rem'),
    'progress label 0.875rem',
  );
  assert.ok(
    declares(/dashboard-challenge/, 'overflow-wrap', 'anywhere', 320),
    'titles and the description wrap',
  );
});

test('AC17: challenge CSS sits in the Dashboard section with logical properties, tokens and scale radii only', () => {
  assert.ok(challengeRules.length >= 6, 'challenge rules found');
  const start = styles.indexOf('/* Dashboard (#82');
  const end = styles.indexOf('/* Progress (#82b)');
  assert.ok(start >= 0 && end > start, 'the Dashboard (#82) section');
  for (const m of styles.matchAll(/dashboard-challenge|has-challenge/g))
    assert.ok(
      m.index > start && m.index < end,
      `challenge CSS at ${m.index} is inside the Dashboard (#82) section`,
    );
  for (const rule of challengeRules)
    for (const [prop, val] of rule.decls) {
      const where = `${rule.selectors.join(', ')} { ${prop}: ${val} }`;
      assert.doesNotMatch(
        val!,
        /#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?|hwb|lab|lch|oklch|color-mix)\(/,
        where,
      );
      assert.doesNotMatch(val!, /purple|violet|--purple/i, where);
      if (/color|background|border|outline|fill|stroke/.test(prop!))
        assert.doesNotMatch(
          val!,
          /\b(white|black|red|gray|grey|blue|green)\b/,
          where,
        );
      assert.doesNotMatch(prop!, /^--/, `${where}: no new tokens`);
      assert.doesNotMatch(
        prop!,
        /^(?:(?:margin|padding|border|inset|scroll-margin|scroll-padding)-(?:left|right|top|bottom)\b|(?:left|right|top|bottom)$|(?:min-|max-)?(?:width|height)$|border-(?:top|bottom)-(?:left|right)-radius$)/,
        where,
      );
      if (/^(text-align|float|clear)$/.test(prop!))
        assert.doesNotMatch(val!, /\b(left|right)\b/, where);
      assert.notEqual(prop, 'order', where);
      assert.doesNotMatch(prop!, /^(transition|animation)/, where);
      if (prop === 'border-radius')
        for (const part of val!.split(/[\s/]+/))
          assert.ok(
            ['0', '50%', '8px', '12px', '16px', '28px', '9999px'].includes(
              part,
            ),
            where,
          );
    }
});

// --- AC20-AC22: icon, read-only, boundaries -------------------------------------

test('AC20: BoltIcon is a soft-rounded, hidden roadmap icon, used in the card head', async () => {
  const Bolt = await component('./roadmap/roadmap-icons', 'BoltIcon');
  const svg = wrap(createElement(Bolt));
  assert.match(svg, /^<svg\b/);
  const open = svg.match(/^<svg\b[^>]*>/)![0];
  for (const part of [
    'aria-hidden="true"',
    'stroke="currentColor"',
    'fill="none"',
    'stroke-linecap="round"',
    'stroke-linejoin="round"',
    'class="roadmap-icon"',
  ])
    assert.ok(open.includes(part), part);
  assert.doesNotMatch(svg, /<title\b|<text\b/);
  assert.match(svg, /<path\b/);
  const icons = read('./roadmap/roadmap-icons.tsx');
  assert.doesNotMatch(icons, /from\s+['"][^'"]*prototype/);
  const view = read('./dashboard/dashboard-view.tsx');
  assert.match(
    view,
    /import\s*\{[^}]*\bBoltIcon\b[^}]*\}\s*from\s*'\.\.\/roadmap\/roadmap-icons'/,
  );
  assert.match(view, /icon=\{<BoltIcon \/>\}/);
  assert.doesNotMatch(view, /from\s+['"][^'"]*prototype/);
});

test('AC21 and AC22: read-only and server-only: no write, no fetch, no client module', () => {
  for (const path of [
    './dashboard/dashboard-view.tsx',
    './dashboard/page.tsx',
    './dashboard/dashboard-copy.ts',
  ]) {
    const source = read(path);
    assert.doesNotMatch(source, /^\s*['"]use client['"]/, path);
    assert.doesNotMatch(
      source,
      /startStudySession|updateStudySession|saveLessonProgress|evaluateAndAward|method:\s*'(PUT|POST|PATCH|DELETE)'|\bfetch\(/,
      path,
    );
  }
  const view = read('./dashboard/dashboard-view.tsx');
  assert.match(view, /'dashboard-challenge-title'|"dashboard-challenge-title"/);
  assert.match(view, /habits-card dashboard-challenge/);
  assert.match(view, /\bCardFailed\b/);
  assert.match(view, /\bresolveTimeZone\b|\bchallengeLastDay\b/);
});
