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
  etaResponseSchema,
  habitsConfig,
  planResponseSchema,
  reviewQueueResponseSchema,
  studyTodayResponseSchema,
  weeklySummaryResponseSchema,
  type EtaResponse,
  type PlanResponse,
  type ReviewQueueResponse,
  type StudyTodayResponse,
  type WeeklySummaryResponse,
} from '@elzero/shared';
import { habitsText } from './habits-view';

// #84b: the planner page /planner restyled to the Figma Planner frames.
// Spec: .abdy/jobs/84b/spec.md.
// Contract (beyond the spec text):
// - planner/planner-board.tsx (server, no 'use client') exports
//   PlannerBoard({ locale, today, eta, plan, review, week, timeZone, timer }),
//   PlannerHeader({ locale }) and PlannerSignedOut({ locale }). `today`, `eta`,
//   `plan`, `review` and `week` are the api-client results ({ ok: true, data }
//   | { ok: false, error }), `timeZone` the saved zone or null and `timer` the
//   <PlannerView /> element the page passes.
// - planner/planner-copy.ts exports weeksText, minutesText, tasksText,
//   itemsText, lessonsText, daysText, durationText (locale, n),
//   planItemText(locale, tasks | undefined, minutes), calendarDateText(locale,
//   'YYYY-MM-DD') and flaggedDateText(locale, iso, timeZone | null). Each may
//   return a string or a React node (numbers in <bdi>); the tests read the
//   text with every tag removed (no space added in place of a tag).
// - planner/planner-view.tsx still exports PlannerView({ locale, initial,
//   actions }).
// Class names read: planner-page, planner-header, eyebrow, planner-eta,
// planner-eta-chip, planner-layout, planner-main, planner-side,
// planner-timer-area, planner-timer, planner-card-head, planner-timer-body,
// planner-clock, planner-controls, planner-estimate, planner-today,
// planner-plan, planner-plan-list, planner-plan-item, planner-review,
// planner-review-list, planner-review-item, planner-week, planner-week-stats,
// planner-signed-out, habits-card, dashboard-pill-*.

// --- Harness -----------------------------------------------------------------

// The .tsx files run as CommonJS under tsx with classic JSX, so provide React
// globally and resolve @elzero/ui to its built entry, as in
// achievements-view.test.ts.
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
// A fixed session stands in for the Supabase one, in case a module pulls in
// the API client; nothing here performs a request.
const sessionValue = 'session-value';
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
          data: { session: { access_token: sessionValue } },
        }),
        getUser: async () => ({ data: { user: null }, error: null }),
      },
    }),
    getSignedIn: async () => true,
    getSignedInUserId: async () => null,
  },
} as never;

type Mod = Record<string, unknown>;
// Modules that do not exist yet are loaded lazily, so each test fails alone.
const load = (path: string) => import(path) as Promise<Mod>;
async function exported<T>(path: string, name: string): Promise<T> {
  const mod = await load(path);
  assert.equal(typeof mod[name], 'function', `${path} exports ${name}`);
  return mod[name] as T;
}
const DIR = './planner/';
const BOARD = `${DIR}planner-board`;
const COPY = `${DIR}planner-copy`;
const VIEW = `${DIR}planner-view`;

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
/** Text with every tag replaced by a space (for word-level checks). */
const textOf = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\(\s+/g, '(')
    .replace(/\s+([).,:،؛;])/g, '$1')
    .trim();
/** Text with every tag removed (inline markup such as <bdi> adds no space). */
const flat = (html: string) =>
  clean(html)
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
const blockTag =
  /<\/?(?:p|h[1-6]|li|ul|ol|div|dt|dd|dl|section|header|footer|nav|main|article|aside|table|thead|tbody|tr|td|th|a|button)\b[^>]*>/g;
/** The visible lines: block elements split, inline tags removed. */
const lines = (html: string) =>
  clean(html)
    .replace(blockTag, '\n')
    .replace(/<[^>]+>/g, '')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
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
  flat(renderToStaticMarkup(createElement(Fragment, null, node as ReactNode)));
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
/** The first element carrying the whole class name `name`. */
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
/** The element labelled by the h2 with id `id`. */
function labelled(html: string, id: string): string {
  const at = html.indexOf(`aria-labelledby="${id}"`);
  assert.ok(at >= 0, `nothing is labelled by #${id}`);
  return outer(html, html.lastIndexOf('<', at));
}
const attr = (attrs: string, name: string) =>
  attrs.match(new RegExp(`\\b${name}="([^"]*)"`, 'i'))?.[1];
const links = (html: string) =>
  [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map((m) => ({
    href: attr(m[1]!, 'href') ?? '',
    cls: attr(m[1]!, 'class') ?? '',
    text: flat(m[2]!),
    inner: m[2]!,
  }));
const buttons = (html: string) =>
  [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map((m) => ({
    attrs: m[1]!,
    text: flat(m[2]!),
  }));
const headings = (html: string) =>
  [...html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/g)].map(
    (m) => `h${m[1]} ${flat(m[2]!)}`,
  );
/** Status badges in order: tone and text. */
const badges = (html: string) =>
  [
    ...html.matchAll(
      /<span class="ui-status-badge ui-tone-(\w+)">([\s\S]*?)<\/span>/g,
    ),
  ].map((m) => ({ tone: m[1]!, text: flat(m[2]!) }));
const banners = (html: string) =>
  (html.match(/class="ui-banner ui-tone-/g) ?? []).length;
/** <dt>/<dd> pairs of the first <dl>. */
const definitions = (html: string) => {
  const dl = html.match(/<dl\b[^>]*>([\s\S]*?)<\/dl>/)?.[1] ?? '';
  const terms = [...dl.matchAll(/<dt\b[^>]*>([\s\S]*?)<\/dt>/g)].map((m) =>
    flat(m[1]!),
  );
  const values = [...dl.matchAll(/<dd\b[^>]*>([\s\S]*?)<\/dd>/g)].map(
    (m) => m[1]!,
  );
  return terms.map((term, i) => ({
    term,
    inner: values[i] ?? '',
    text: flat(values[i] ?? ''),
  }));
};
const svgCount = (html: string) => (html.match(/<svg\b/g) ?? []).length;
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

// The session id, held apart from any name the secret scan watches.
const runId = '7b1e4c20-5d3a-4f8e-9a61-2c0d9e8f7a10';
const longAgo = '2026-01-01T00:00:00.000Z';

const todayData = (
  over: Partial<StudyTodayResponse> = {},
): StudyTodayResponse =>
  studyTodayResponseSchema.parse({
    date: '2026-12-14',
    timeZone: 'Africa/Cairo',
    minutes: 20,
    tasks: 1,
    minutesGoal: 60,
    tasksGoal: 3,
    dayFraction: 0.5,
    session: null,
    ...over,
  });
const running = () =>
  todayData({
    session: {
      id: runId,
      state: 'running',
      startedAt: longAgo,
      endedAt: null,
      accumulatedSeconds: 0,
      runningSince: longAgo,
    },
  });
const paused = () =>
  todayData({
    session: {
      id: runId,
      state: 'paused',
      startedAt: longAgo,
      endedAt: null,
      accumulatedSeconds: 1830,
      runningSince: null,
    },
  });
const noGoals = () => todayData({ minutesGoal: null, tasksGoal: null });

const etaOk = (weeksRemaining: number, pacePerWeek = 2.5): EtaResponse =>
  etaResponseSchema.parse({ status: 'ok', pacePerWeek, weeksRemaining });
const etaNone = (): EtaResponse =>
  etaResponseSchema.parse({ status: 'insufficient_data' });

// Course keys: distinctive, so any key shown as text is caught.
const courseOne = 'crs-alpha-js';
const courseTwo = 'crs-beta-css';
const courseThree = 'crs-gamma-x';
const planData = (items?: PlanResponse['items']): PlanResponse =>
  planResponseSchema.parse({
    items: items ?? [
      {
        key: courseOne,
        minutes: 60,
        tasks: 3,
        remaining: 5,
        titleAr: 'جافاسكريبت',
        titleEn: 'JavaScript',
      },
      // Arabic title only: the English page falls back to it.
      { key: courseTwo, minutes: 20, tasks: 1, titleAr: 'تنسيق الصفحات' },
      // No title, no tasks, no remaining.
      { key: courseThree, minutes: 40, titleAr: null, titleEn: null },
    ],
  });

const lessonOne = 'lsn-one-arrays';
const lessonTwo = 'lsn-two-dom';
const reviewItem = (lessonKey: string, title: string, updatedAt: string) => ({
  lessonKey,
  title,
  updatedAt,
});
const reviewData = (
  items?: ReviewQueueResponse['items'],
): ReviewQueueResponse =>
  reviewQueueResponseSchema.parse({
    items: items ?? [
      reviewItem(lessonOne, 'Arrays and loops', '2026-12-13T22:30:00Z'),
      reviewItem(lessonTwo, 'الدوال والنطاق', '2026-12-10T08:00:00Z'),
    ],
  });
const manyReviews = (n: number) =>
  reviewData(
    Array.from({ length: n }, (_, i) =>
      reviewItem(
        `lsn-item-${String.fromCharCode(97 + i)}`,
        `Lesson ${String.fromCharCode(65 + i)}`,
        '2026-12-12T10:00:00Z',
      ),
    ),
  );

const weekData = (
  over: Partial<WeeklySummaryResponse> = {},
): WeeklySummaryResponse =>
  weeklySummaryResponseSchema.parse({
    // 19 is never shown: completedItems is not a row.
    completedItems: 19,
    timerMinutes: 340,
    streak: null,
    evidence: { selfReport: 4, githubUrl: 3 },
    from: '2026-12-07T22:00:00.000Z',
    to: '2026-12-14T22:00:00.000Z',
    returning: false,
    ...over,
  });

type ActionResult = { error: string | null; today: unknown };
const calls: string[] = [];
const stubActions = {
  start: async (): Promise<ActionResult> => {
    calls.push('start');
    return { error: null, today: null };
  },
  send: async (): Promise<ActionResult> => {
    calls.push('send');
    return { error: null, today: null };
  },
  reload: async () => {
    calls.push('reload');
    return ok(todayData());
  },
};

async function renderIsland(locale: Locale, initial: Result<unknown>) {
  const View = await exported<React.FC<Record<string, unknown>>>(
    VIEW,
    'PlannerView',
  );
  return wrap(createElement(View, { locale, initial, actions: stubActions }));
}

type BoardProps = {
  locale?: Locale;
  today?: Result<StudyTodayResponse>;
  eta?: Result<EtaResponse>;
  plan?: Result<PlanResponse>;
  review?: Result<ReviewQueueResponse>;
  week?: Result<WeeklySummaryResponse>;
  timeZone?: string | null;
  timeZoneFailed?: boolean;
};
async function renderBoard(props: BoardProps = {}) {
  const Board = await exported<React.FC<Record<string, unknown>>>(
    BOARD,
    'PlannerBoard',
  );
  const View = await exported<React.FC<Record<string, unknown>>>(
    VIEW,
    'PlannerView',
  );
  const locale = props.locale ?? 'en';
  const today = props.today ?? ok(todayData());
  return wrap(
    createElement(Board, {
      locale,
      today,
      eta: ok(etaOk(3)),
      plan: ok(planData()),
      review: ok(reviewData()),
      week: ok(weekData()),
      timeZone: 'Africa/Cairo',
      timer: createElement(View, {
        locale,
        initial: today,
        actions: stubActions,
      }),
      ...props,
    }),
  );
}
async function renderHeader(locale: Locale) {
  const Header = await exported<React.FC<Record<string, unknown>>>(
    BOARD,
    'PlannerHeader',
  );
  return wrap(createElement(Header, { locale }));
}
async function renderSignedOut(locale: Locale) {
  const SignedOut = await exported<React.FC<Record<string, unknown>>>(
    BOARD,
    'PlannerSignedOut',
  );
  return wrap(createElement(SignedOut, { locale }));
}
async function helper(name: string) {
  return exported<(...args: unknown[]) => unknown>(COPY, name);
}

// Expected copy (spec text).
const t = {
  en: {
    eyebrow: 'Habits and focus time',
    h1: 'Study planner and focus timer',
    lead: 'Time is never counted just for opening this page: start a session yourself and pause it at any time.',
    loading: 'Loading your planner…',
    etaPrefix: 'Estimated finish: about ',
    etaDone: 'No required items left',
    etaNone: 'No estimate yet',
    etaFailed: 'The finish estimate could not be loaded.',
    pace: 'From your pace over the last 4 weeks: 2.5 items a week. It changes as you study and is not a deadline.',
    timer: 'Focus timer',
    today: 'Today',
    start: 'Start focus',
    pause: 'Pause',
    resume: 'Resume',
    end: 'End session',
    idle: 'No session running. Start one when you begin studying.',
    autoPause:
      'The timer pauses when this page is hidden for more than a minute. Resume it yourself when you are back.',
    estimate:
      'Study time is an estimate. It is not evidence of learning and earns no XP.',
    paused: 'Paused',
    noPlanChip: 'No plan yet',
    noPlan:
      'Set your daily minutes and tasks goals during onboarding to track them here.',
    login: 'Sign in to use the planner.',
    unavailable: 'The planner service is unavailable.',
    error: 'The planner could not be loaded.',
    retry: 'Try again',
    signIn: 'Sign in',
    plan: "Today's suggested plan",
    planNote:
      'A suggestion from your daily goals and open courses; nothing is scheduled or saved.',
    untitled: 'Untitled course',
    openCourse: 'Open course',
    defaults:
      'Where a daily goal is not saved, the plan assumes 3 tasks and about 20 min per task.',
    weekly:
      'A weekly schedule is not available yet; this plan is for today only.',
    review: 'Review later',
    openLesson: 'Open lesson',
    flagged: 'Flagged on ',
    limit: 'Showing the newest 20 flagged lessons.',
    utc: 'Dates follow UTC because no valid time zone is saved.',
    week: 'Summary of the last 7 days',
    focusRow: 'Focus time (estimate)',
    lessonsRow: 'Lessons you marked complete',
    assignmentsRow: 'Assignments you submitted (not verified)',
    honesty:
      'Nothing here is verified: focus time is an estimate and both counts are your own records.',
    signedOut: 'Sign in to use the planner.',
  },
  ar: {
    eyebrow: 'العادات ووقت التركيز',
    h1: 'مخطط المذاكرة ومؤقت التركيز',
    lead: 'لا يُحسب الوقت بمجرد فتح الصفحة: ابدأ جلسة بنفسك وأوقفها مؤقتًا متى شئت.',
    loading: 'جارٍ تحميل المخطط…',
    etaPrefix: 'الإنهاء التقديري: ',
    etaDone: 'لا عناصر مطلوبة متبقية',
    etaNone: 'لا يوجد تقدير بعد',
    etaFailed: 'تعذّر تحميل موعد الإنهاء التقديري.',
    pace: 'من وتيرتك في آخر ٤ أسابيع: ٢٫٥ من العناصر أسبوعيًا. يتغير مع مذاكرتك وليس موعدًا نهائيًا.',
    timer: 'مؤقت التركيز',
    today: 'اليوم',
    start: 'ابدأ التركيز',
    pause: 'إيقاف مؤقت',
    resume: 'استئناف',
    end: 'إنهاء الجلسة',
    idle: 'لا توجد جلسة جارية. ابدأ جلسة عندما تبدأ المذاكرة.',
    autoPause:
      'يتوقف المؤقت مؤقتًا إذا ظلت هذه الصفحة مخفية أكثر من دقيقة. استأنفه بنفسك عند عودتك.',
    estimate:
      'وقت المذاكرة تقديري، وليس دليلًا على التعلم ولا يمنح أي نقاط خبرة (XP).',
    paused: 'متوقف مؤقتًا',
    noPlanChip: 'لا توجد خطة بعد',
    noPlan: 'حدّد هدفك اليومي من الدقائق والمهام أثناء الإعداد لتتابعه هنا.',
    login: 'سجّل الدخول لاستخدام المخطط.',
    unavailable: 'خدمة المخطط غير متاحة.',
    error: 'تعذّر تحميل المخطط.',
    retry: 'إعادة المحاولة',
    signIn: 'تسجيل الدخول',
    plan: 'خطة اليوم المقترحة',
    planNote:
      'اقتراح من أهدافك اليومية والمسارات المفتوحة؛ لا يُجدوَل أو يُحفظ شيء.',
    untitled: 'مسار بلا عنوان',
    openCourse: 'افتح المسار',
    defaults:
      'حين لا يكون هدف يومي محفوظًا، تفترض الخطة ٣ مهام وحوالي ٢٠ دقيقة لكل مهمة.',
    weekly: 'جدول الأسبوع غير متاح بعد؛ هذه الخطة لليوم فقط.',
    review: 'مراجعة لاحقًا',
    openLesson: 'افتح الدرس',
    flagged: 'أُضيف للمراجعة في ',
    limit: 'يظهر هنا آخر ٢٠ من الدروس المحددة للمراجعة.',
    utc: 'التواريخ بتوقيت UTC لأنه لا توجد منطقة زمنية صالحة محفوظة.',
    week: 'ملخص آخر ٧ أيام',
    focusRow: 'وقت التركيز (تقديري)',
    lessonsRow: 'دروس أقررت بإكمالها',
    assignmentsRow: 'تكليفات أرسلتها (غير موثّقة)',
    honesty: 'لا شيء هنا موثّق: وقت التركيز تقديري، والعددان من تسجيلك أنت.',
    signedOut: 'سجّل الدخول لاستخدام المخطط.',
  },
} as const;

const titles = (box: string) =>
  [...box.matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>/g)].map((m) => ({
    inner: m[1]!,
    text: flat(m[1]!),
  }));
/** HTML with every href attribute removed (keys may only appear there). */
const withoutHrefs = (html: string) => html.replace(/\bhref="[^"]*"/g, '');

// --- AC 1, 2, 30: page, loading and boundaries --------------------------------

test('AC1: the page checks sign-in first, then reads all six results in one Promise.all and passes the timer slot', () => {
  const page = read('./planner/page.tsx');
  assert.doesNotMatch(page, /['"]use client['"]/);
  assert.match(
    page,
    /export async function generateMetadata\(\)\s*\{\s*return pageMetadata\('planner'\);?\s*\}/,
  );
  assert.match(
    page,
    /await Promise\.all\(\[\s*getPreferences\(\),\s*getSignedIn\(\),?\s*\]\)/,
  );
  const out = page.search(
    /if\s*\(\s*!\s*\w+\s*\)\s*return\s*\(?\s*<PlannerSignedOut\s+locale=\{locale\}\s*\/>/,
  );
  assert.ok(out >= 0, 'signed out renders <PlannerSignedOut locale />');
  const reads = [
    'getStudyToday',
    'getEta',
    'getPlan',
    'getReviewQueue',
    'getWeeklySummary',
    'getSavedPreferences',
  ];
  for (const name of reads) {
    const call = `${name}(`;
    assert.ok(
      page.indexOf(call) > out,
      `${call} comes after the sign-in check`,
    );
    assert.equal(page.split(call).length - 1, 1, `${call} is called once`);
  }
  const alls = [...page.matchAll(/Promise\.all\(\[([\s\S]*?)\]\)/g)].filter(
    (m) => /get(StudyToday|Eta|Plan|ReviewQueue|WeeklySummary)\(/.test(m[1]!),
  );
  assert.equal(alls.length, 1, 'one data Promise.all');
  for (const name of reads)
    assert.match(alls[0]![1]!, new RegExp(`\\b${name}\\(\\)`), name);
  const board = page.slice(page.search(/<PlannerBoard\b/));
  assert.ok(page.search(/<PlannerBoard\b/) > out, 'the board after the check');
  for (const prop of [
    'locale',
    'today',
    'eta',
    'plan',
    'review',
    'week',
    'timeZone',
    'timer',
  ])
    assert.match(board, new RegExp(`\\b${prop}=\\{`), prop);
  assert.match(
    board,
    /timeZone=\{\s*\w+\.ok\s*\?\s*\w+\.data\.timeZone\s*:\s*null\s*\}/,
  );
  assert.match(
    board,
    /timer=\{\s*<PlannerView\b[\s\S]*?actions=\{\{\s*start:\s*startTimer,\s*send:\s*sendTimerAction,\s*reload:\s*reloadToday,?\s*\}\}/,
  );
  const api = [
    ...page.matchAll(/import\s*\{([^}]*)\}\s*from\s*'[./]*api-client'/g),
  ]
    .flatMap((m) => m[1]!.split(',').map((name) => name.trim()))
    .filter(Boolean)
    .sort();
  assert.deepEqual(api, [...reads].sort());
  assert.match(
    page,
    /import\s*\{\s*reloadToday,\s*sendTimerAction,\s*startTimer\s*\}\s*from\s*'\.\/actions'/,
  );
});

test('AC2: loading renders the header without an estimate and a status line, with no animation', async () => {
  const loading = read('./planner/loading.tsx');
  assert.doesNotMatch(loading, /['"]use client['"]/);
  assert.match(loading, /planner-page/);
  assert.match(loading, /<PlannerHeader\s+locale=\{locale\}\s*\/>/);
  assert.match(loading, /<p role="status">/);
  assert.match(loading, /getPreferences\(\)/);
  assert.doesNotMatch(loading, /animat|transition|eta=|<PageContent\b/);
  const sources =
    read('./planner/loading.tsx') + read('./planner/planner-copy.ts');
  assert.ok(sources.includes(t.en.loading), 'English loading text');
  assert.ok(sources.includes(t.ar.loading), 'Arabic loading text');
  for (const locale of ['en', 'ar'] as const) {
    const html = await renderHeader(locale);
    assert.ok(!hasClass(html, 'planner-eta'), `${locale}: no estimate`);
    assert.ok(!hasClass(html, 'planner-eta-chip'), `${locale}: no chip`);
    assert.deepEqual(lines(html), [
      t[locale].eyebrow,
      t[locale].h1,
      t[locale].lead,
    ]);
  }
});

test('AC30 and AC31: no client code, fetch, writes, storage or clock in the server planner files; no new dependency', () => {
  const dir = new URL('./planner/', import.meta.url);
  const files = readdirSync(dir).filter((name) => /\.(ts|tsx)$/.test(name));
  assert.deepEqual([...files].sort(), [
    'actions.ts',
    'loading.tsx',
    'page.tsx',
    'planner-board.tsx',
    'planner-copy.ts',
    'planner-view.tsx',
  ]);
  for (const name of [
    'planner-board.tsx',
    'planner-copy.ts',
    'loading.tsx',
    'page.tsx',
  ]) {
    const source = readFileSync(new URL(name, dir), 'utf8');
    assert.doesNotMatch(source, /['"]use client['"]/, name);
    assert.doesNotMatch(source, /['"]use server['"]/, `${name}: no actions`);
    assert.doesNotMatch(source, /\bfetch\(/, name);
    assert.doesNotMatch(source, /\bmethod:/, name);
    assert.doesNotMatch(source, /localStorage|sessionStorage/, name);
    assert.doesNotMatch(source, /Date\.now\(\)/, name);
    if (name !== 'page.tsx')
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
  ]);
  assert.deepEqual(Object.keys(pkg.devDependencies).sort(), [
    '@types/react',
    '@types/react-dom',
    'tsx',
  ]);
});

// --- AC 6, 11, 30: timer behaviour is unchanged ------------------------------------

const sha = (path: string) =>
  createHash('sha256').update(read(path)).digest('hex');

test('AC6 and AC30: actions.ts, planner-timer.ts and planner-timer.test.ts are unchanged', () => {
  assert.equal(
    sha('./planner/actions.ts'),
    '358a980434e9a5cca94c8e373617d173853560888c36695aa4669ea82e1fceac',
    'planner/actions.ts',
  );
  assert.equal(
    sha('./planner-timer.ts'),
    'c2421567df90d8e17aba48050564e6f87ff8ec8968ac161398b67c73983c600c',
    'planner-timer.ts',
  );
  assert.equal(
    sha('./planner-timer.test.ts'),
    '5b67e66e192e960959a3b6ca8ed0b206b8fe50769afd0a8b00346a1cd6f19052',
    'planner-timer.test.ts',
  );
  const actions = read('./planner/actions.ts');
  const names = [
    ...actions.matchAll(/export\s+(?:async\s+)?(?:function|const)\s+(\w+)/g),
  ]
    .map((m) => m[1])
    .sort();
  assert.deepEqual(names, ['reloadToday', 'sendTimerAction', 'startTimer']);
  assert.match(actions, /idempotencyKeySchema\.safeParse\(/);
  assert.match(actions, /studySessionActionSchema\.safeParse\(/);
});

test('AC6: the island keeps every timer call, effect and string', () => {
  const view = read('./planner/planner-view.tsx');
  assert.match(view, /^'use client';/);
  for (const needle of [
    'export type PlannerActions',
    'crypto.randomUUID()',
    'refreshMs = 60_000',
    "'visibilitychange'",
    "send('hide', true)",
    'studyTimerConfig.hiddenGraceSeconds * 1000 + 1000',
    'shouldAutoPause(',
    "'auto_pause'",
    "'planner-main-control'",
    'aria-live="polite"',
    'aria-atomic="true"',
    'busyRef.current',
    'document.getElementById(mainControlId)?.focus()',
    'displaySeconds(',
    'formatClock(',
    'plannerStatus(',
    "document.visibilityState === 'visible'",
    'setInterval(() => setNowMs(Date.now()), 1000)',
  ])
    assert.ok(view.includes(needle), needle);
  assert.doesNotMatch(view, /\bfetch\(/);
  for (const locale of ['en', 'ar'] as const)
    for (const key of [
      'timer',
      'start',
      'pause',
      'resume',
      'end',
      'idle',
      'today',
      'estimate',
      'autoPause',
      'login',
      'unavailable',
      'error',
      'retry',
      'signIn',
    ] as const)
      assert.ok(view.includes(t[locale][key]), `${locale} ${key}`);
  for (const text of [
    'Focus time this session',
    'وقت التركيز في هذه الجلسة',
    'Study minutes',
    'دقائق المذاكرة',
    'Tasks completed',
    'المهام المكتملة',
    'No goal set',
    'لم تحدد هدفًا',
    'That did not work. Try again.',
    'لم تنجح العملية. حاول مرة أخرى.',
    'A session is already active in another tab or device. It is shown here now.',
    'توجد جلسة نشطة في تبويب أو جهاز آخر، وتظهر هنا الآن.',
    'Too many changes. Wait a moment and try again.',
    'تغييرات كثيرة. انتظر لحظة ثم حاول مرة أخرى.',
  ])
    assert.ok(view.includes(text), text);
  // The notice banner follows the controls inside the timer body.
  const body = view.indexOf('planner-timer-body');
  assert.ok(body >= 0, 'the timer body');
  assert.ok(view.indexOf('planner-controls', body) > body);
  assert.ok(
    view.indexOf('<Banner', body) > view.indexOf('planner-controls', body),
    'the notice comes after the controls',
  );
});

test('AC11: the island imports only icons, copy helpers and what it used before', () => {
  const view = read('./planner/planner-view.tsx');
  const from = [...view.matchAll(/^import\b[\s\S]*?from\s*'([^']+)';/gm)].map(
    (m) => m[1]!,
  );
  const allowed = new Set([
    'react',
    'next/link',
    '@elzero/ui',
    '@elzero/shared',
    '../api-client',
    '../preferences',
    '../planner-timer',
    '../roadmap/roadmap-icons',
    './planner-copy',
  ]);
  for (const source of from) assert.ok(allowed.has(source), source);
  assert.match(view, /from '\.\.\/roadmap\/roadmap-icons'/, 'the icons');
  assert.match(view, /import type \{[^}]*\} from '\.\.\/api-client'/);
  assert.doesNotMatch(view, /import \{[^}]*\} from '\.\.\/api-client'/);
  assert.doesNotMatch(view, /page-content|stage-catalog|inventory|\.json'/);
});

// --- AC 24: signed out ------------------------------------------------------------

for (const locale of ['en', 'ar'] as const)
  test(`AC24: signed out (${locale}) shows the header, the sign-in text and link, and nothing else`, async () => {
    const html = await renderSignedOut(locale);
    const page = byClass(html, 'planner-page');
    assert.match(page, /^<section\b[^>]*class="[^"]*\bpage-content\b/);
    assert.ok(hasClass(html, 'planner-header'));
    assert.ok(!hasClass(html, 'planner-eta'), 'no estimate');
    const block = byClass(html, 'planner-signed-out');
    assert.ok(lines(block).includes(t[locale].signedOut));
    const link = links(block).find((entry) => entry.text === t[locale].signIn);
    assert.ok(link, 'the sign-in link');
    assert.equal(link.href, '/login?next=%2Fplanner');
    assert.match(link.cls, /\bdashboard-pill\b/);
    assert.match(link.cls, /\bdashboard-pill-filled\b/);
    for (const name of [
      'planner-timer',
      'planner-today',
      'planner-plan',
      'planner-review',
      'planner-week',
    ])
      assert.ok(!hasClass(html, name), `no .${name}`);
    assert.doesNotMatch(html, /<button\b/);
    assert.doesNotMatch(textOf(html), /[0-9\u0660-\u0669]/, 'no digit');
    assert.deepEqual(headings(html), [`h1 ${t[locale].h1}`]);
  });

// --- AC 3, 4: header -----------------------------------------------------------------

test('AC3: the header holds the eyebrow, the h1, the lead and the estimate, in this order', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await renderBoard({ locale });
    const page = byClass(html, 'planner-page');
    assert.match(page, /^<section\b[^>]*class="[^"]*\bpage-content\b/);
    const header = byClass(html, 'planner-header');
    assert.match(header, /^<header\b/);
    const eyebrow = byClass(header, 'eyebrow');
    assert.equal(flat(eyebrow), t[locale].eyebrow);
    assert.match(eyebrow, /aria-hidden="true"/, 'the dot is hidden');
    const h1 = header.search(/<h1\b/);
    const lead = header.indexOf(t[locale].lead);
    const eta = indexOfClass(header, 'planner-eta');
    assert.ok(header.indexOf(t[locale].eyebrow) < h1, `${locale} eyebrow`);
    assert.ok(h1 >= 0 && h1 < lead, `${locale} h1 then lead`);
    assert.ok(lead >= 0 && lead < eta, `${locale} lead then estimate`);
    assert.equal(
      flat(header.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/)?.[1] ?? ''),
      t[locale].h1,
    );
    assert.match(
      header,
      new RegExp(`<p\\b[^>]*>${t[locale].lead.replace(/[.]/g, '\\.')}</p>`),
    );
    assert.ok(
      indexOfClass(html, 'planner-header') <
        indexOfClass(html, 'planner-layout'),
      'the header comes before the layout',
    );
  }
});

const etaExpected = {
  en: {
    1: 'Estimated finish: about 1 week',
    2: 'Estimated finish: about 2 weeks',
    3: 'Estimated finish: about 3 weeks',
    11: 'Estimated finish: about 11 weeks',
    100: 'Estimated finish: about 100 weeks',
  },
  ar: {
    1: 'الإنهاء التقديري: أسبوع واحد تقريبًا',
    2: 'الإنهاء التقديري: أسبوعان تقريبًا',
    3: 'الإنهاء التقديري: ٣ أسابيع تقريبًا',
    11: 'الإنهاء التقديري: ١١ أسبوعًا تقريبًا',
    100: 'الإنهاء التقديري: ١٠٠ أسبوع تقريبًا',
  },
} as const;

test('AC4: the estimate chip reads weeks with the Arabic plural forms and a calendar icon', async () => {
  for (const locale of ['en', 'ar'] as const)
    for (const weeks of [1, 2, 3, 11, 100] as const) {
      const html = await renderBoard({ locale, eta: ok(etaOk(weeks)) });
      const header = byClass(html, 'planner-header');
      const chip = byClass(header, 'planner-eta-chip');
      assert.equal(
        flat(chip),
        etaExpected[locale][weeks],
        `${locale} ${weeks}`,
      );
      assert.equal(svgCount(chip), 1, 'the calendar icon');
      assert.match(chip, /<svg\b[^>]*aria-hidden="true"/);
      if (locale === 'ar' && weeks > 2)
        assert.match(chip, /<bdi\b[^>]*>[0-9\u0660-\u0669]+<\/bdi>/, 'bdi');
    }
});

test('AC4: the pace line uses at most one decimal and the 4-week window, in the locale digits', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const eta = byClass(
      await renderBoard({ locale, eta: ok(etaOk(3, 2.5)) }),
      'planner-eta',
    );
    assert.ok(lines(eta).includes(t[locale].pace), `${locale}: ${lines(eta)}`);
  }
  const en = lines(
    byClass(await renderBoard({ eta: ok(etaOk(3, 2.25)) }), 'planner-eta'),
  ).join(' ');
  assert.ok(en.includes(': 2.3 items a week.'), en);
  const whole = lines(
    byClass(await renderBoard({ eta: ok(etaOk(3, 2)) }), 'planner-eta'),
  ).join(' ');
  assert.ok(whole.includes(': 2 items a week.'), whole);
  const ar = byClass(
    await renderBoard({ locale: 'ar', eta: ok(etaOk(3, 2.5)) }),
    'planner-eta',
  );
  assert.match(ar, /<bdi\b[^>]*>٢٫٥<\/bdi>/, 'the pace in <bdi>');
});

test('AC4: zero weeks, too little data and a failed estimate', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const done = byClass(
      await renderBoard({ locale, eta: ok(etaOk(0)) }),
      'planner-eta',
    );
    assert.equal(flat(byClass(done, 'planner-eta-chip')), t[locale].etaDone);
    assert.equal(lines(done).length, 1, `${locale}: no pace line`);
    const none = byClass(
      await renderBoard({ locale, eta: ok(etaNone()) }),
      'planner-eta',
    );
    assert.equal(flat(byClass(none, 'planner-eta-chip')), t[locale].etaNone);
    assert.ok(lines(none).includes(habitsText[locale].etaInsufficient));
    for (const error of ['failed', 'unavailable', 'unauthenticated']) {
      const html = await renderBoard({ locale, eta: failed(error) });
      const header = byClass(html, 'planner-header');
      assert.ok(!hasClass(header, 'planner-eta-chip'), `${locale} ${error}`);
      assert.ok(
        lines(header).includes(t[locale].etaFailed),
        `${locale} ${error}`,
      );
      assert.equal(banners(header), 0, 'a muted line, not a banner');
    }
  }
});

test('AC4: the estimate never shows a date', async () => {
  for (const locale of ['en', 'ar'] as const)
    for (const eta of [ok(etaOk(3)), ok(etaOk(0)), ok(etaNone())]) {
      const block = byClass(await renderBoard({ locale, eta }), 'planner-eta');
      assert.doesNotMatch(block, /<time\b/);
      assert.doesNotMatch(
        flat(block),
        /January|February|March|April|May|June|July|August|September|October|November|December|يناير|فبراير|مارس|أبريل|مايو|يونيو|يوليو|أغسطس|سبتمبر|أكتوبر|نوفمبر|ديسمبر|20\d\d|٢٠[٠-٩][٠-٩]/,
      );
    }
});

test('AC4: weeksText covers the Arabic plural forms and English', async () => {
  const weeksText = await helper('weeksText');
  assert.equal(plain(weeksText('en', 1)), '1 week');
  assert.equal(plain(weeksText('en', 4)), '4 weeks');
  const ar: Record<number, string> = {
    1: 'أسبوع واحد',
    2: 'أسبوعان',
    3: '٣ أسابيع',
    4: '٤ أسابيع',
    11: '١١ أسبوعًا',
    100: '١٠٠ أسبوع',
  };
  for (const [n, text] of Object.entries(ar))
    assert.equal(plain(weeksText('ar', Number(n))), text, `ar ${n}`);
});

// --- AC 5, 27: layout and outline -------------------------------------------------------

test('AC5 and AC27: DOM order header, main (timer area, plan), side (review, summary); headings follow it', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await renderBoard({ locale });
    const layout = byClass(html, 'planner-layout');
    assert.match(layout, /^<div\b/);
    const main = byClass(layout, 'planner-main');
    const side = byClass(layout, 'planner-side');
    assert.ok(
      indexOfClass(layout, 'planner-main') <
        indexOfClass(layout, 'planner-side'),
    );
    assert.ok(
      indexOfClass(main, 'planner-timer-area') >= 0 &&
        indexOfClass(main, 'planner-timer-area') <
          indexOfClass(main, 'planner-plan'),
      'timer area then plan',
    );
    assert.ok(
      indexOfClass(side, 'planner-review') >= 0 &&
        indexOfClass(side, 'planner-review') <
          indexOfClass(side, 'planner-week'),
      'review then summary',
    );
    assert.ok(
      !hasClass(main, 'planner-review') && !hasClass(main, 'planner-week'),
    );
    assert.ok(
      !hasClass(side, 'planner-timer') && !hasClass(side, 'planner-plan'),
    );
    const area = byClass(main, 'planner-timer-area');
    assert.ok(
      indexOfClass(area, 'planner-timer') < indexOfClass(area, 'planner-today'),
      'timer card then today card',
    );
    assert.ok(
      indexOfClass(area, 'planner-today') <
        indexOfClass(area, 'planner-estimate'),
      'today card then the estimate hint',
    );
    const outline = headings(html).filter((h) => /^h[12]/.test(h));
    assert.equal(outline.length, 6, outline.join(' | '));
    assert.equal(outline[0], `h1 ${t[locale].h1}`);
    assert.equal(outline[1], `h2 ${t[locale].timer}`);
    assert.ok(outline[2]!.startsWith(`h2 ${t[locale].today}`), outline[2]);
    assert.equal(outline[3], `h2 ${t[locale].plan}`);
    assert.equal(outline[4], `h2 ${t[locale].review}`);
    assert.equal(outline[5], `h2 ${t[locale].week}`);
    assert.equal((html.match(/<h1\b/g) ?? []).length, 1);
    assert.equal(
      (html.match(/<h3\b/g) ?? []).length,
      3 + 2,
      'an h3 per plan item and review item and no other',
    );
  }
});

test('AC27: every svg is aria-hidden in every state', async () => {
  const renders = [
    await renderBoard(),
    await renderBoard({ locale: 'ar', today: ok(running()) }),
    await renderBoard({ eta: ok(etaNone()), plan: ok(planData([])) }),
    await renderBoard({
      today: failed('unavailable'),
      eta: failed('failed'),
      plan: failed('failed'),
      review: failed('failed'),
      week: failed('failed'),
    }),
    await renderSignedOut('en'),
    await renderHeader('ar'),
  ];
  for (const html of renders)
    for (const svg of html.match(/<svg\b[^>]*>/g) ?? [])
      assert.match(svg, /aria-hidden="true"/, svg);
});

// --- AC 6-11: timer island ----------------------------------------------------------

test('AC7: the island renders no section or h1, only the timer area with timer, today and the estimate hint', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await renderIsland(locale, ok(todayData()));
    assert.match(html, /^<div class="planner-timer-area">/);
    assert.doesNotMatch(html, /<h1\b|<section\b[^>]*planner-page/);
    assert.ok(!hasClass(html, 'page-content'));
    const area = byClass(html, 'planner-timer-area');
    assert.equal(area, html, 'one root element');
    const estimate = byClass(area, 'planner-estimate');
    assert.match(estimate, /^<p class="hint planner-estimate">/);
    assert.equal(flat(estimate), t[locale].estimate);
    assert.ok(
      indexOfClass(area, 'planner-timer') < indexOfClass(area, 'planner-today'),
    );
  }
});

test('AC8: the timer card head holds the icon, the h2 and the live status chip', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await renderIsland(locale, ok(todayData()));
    const box = labelled(html, 'planner-timer-title');
    assert.match(
      box,
      /^<section\b[^>]*class="[^"]*\bhabits-card\b[^"]*\bplanner-timer\b|^<section\b[^>]*class="[^"]*\bplanner-timer\b[^"]*\bhabits-card\b/,
    );
    const head = byClass(box, 'planner-card-head');
    assert.ok(svgCount(head.split('<h2')[0]!) >= 1, 'the clock icon first');
    assert.match(head, /<h2 id="planner-timer-title">/);
    assert.equal(
      flat(head.match(/<h2\b[^>]*>([\s\S]*?)<\/h2>/)?.[1] ?? ''),
      t[locale].timer,
    );
    const live = head.match(
      /<div role="status" aria-live="polite" aria-atomic="true">([\s\S]*?)<\/div>/,
    );
    assert.ok(live, 'the live region in the head');
    assert.equal(badges(live[1]!).length, 1);
    assert.ok(head.search(/<h2\b/) < head.indexOf('aria-live'), 'h2 first');
  }
});

test('AC8: idle shows the hint, the auto-pause hint and Start focus; no clock and no End', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await renderIsland(locale, ok(todayData()));
    const box = labelled(html, 'planner-timer-title');
    const body = byClass(box, 'planner-timer-body');
    assert.deepEqual(lines(body).slice(0, 3), [
      t[locale].idle,
      t[locale].autoPause,
      t[locale].start,
    ]);
    assert.ok(!hasClass(body, 'planner-clock'), 'no clock');
    assert.doesNotMatch(body, /<time\b/);
    const all = buttons(body);
    assert.equal(all.length, 1, 'only the main control');
    assert.match(all[0]!.attrs, /\bid="planner-main-control"/);
    assert.match(all[0]!.attrs, /\bui-button-filled\b/);
    assert.equal(all[0]!.text, t[locale].start, 'the accessible name');
    assert.match(all[0]!.attrs, /aria-disabled="false"/);
    assert.match(all[0]!.attrs, /aria-busy="false"/);
    assert.ok(
      indexOfClass(body, 'planner-controls') >
        body.indexOf(t[locale].autoPause),
      'controls after the hints',
    );
    assert.equal(banners(body), 0, 'no notice before an action');
  }
});

test('AC8: a running session shows the capped clock, Pause and End session', async () => {
  for (const zone of ['UTC', 'Pacific/Kiritimati'])
    await inZone(zone, async () => {
      for (const locale of ['en', 'ar'] as const) {
        const html = await renderIsland(locale, ok(running()));
        const body = byClass(
          labelled(html, 'planner-timer-title'),
          'planner-timer-body',
        );
        const clock = byClass(body, 'planner-clock');
        assert.match(clock, /^<p class="planner-clock">/);
        assert.match(
          clock,
          /<time dir="ltr" dateTime="PT14400S">4:00:00<\/time>/,
        );
        assert.match(clock, /<span class="visually-hidden">/);
        assert.ok(
          body.indexOf('planner-clock') < body.indexOf(t[locale].autoPause),
          'clock then the auto-pause hint',
        );
        assert.ok(
          body.indexOf(t[locale].autoPause) <
            indexOfClass(body, 'planner-controls'),
        );
        const all = buttons(body);
        assert.deepEqual(
          all.map((b) => b.text),
          [t[locale].pause, t[locale].end],
        );
        assert.match(all[0]!.attrs, /\bid="planner-main-control"/);
        assert.match(all[0]!.attrs, /\bui-button-tonal\b/);
        assert.match(all[1]!.attrs, /\bui-button-outlined\b/);
      }
    });
});

test('AC8: a paused session shows Resume and the Paused chip', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await renderIsland(locale, ok(paused()));
    const box = labelled(html, 'planner-timer-title');
    assert.deepEqual(badges(byClass(box, 'planner-card-head')), [
      { tone: 'neutral', text: t[locale].paused },
    ]);
    const all = buttons(byClass(box, 'planner-timer-body'));
    assert.deepEqual(
      all.map((b) => b.text),
      [t[locale].resume, t[locale].end],
    );
    assert.match(all[0]!.attrs, /\bui-button-filled\b/);
    assert.match(box, /<time dir="ltr" dateTime="PT1830S">0:30:30<\/time>/);
  }
});

test('AC8: no reset, preset or countdown control in any timer state', async () => {
  for (const locale of ['en', 'ar'] as const)
    for (const today of [todayData(), running(), paused(), noGoals()]) {
      const html = await renderIsland(locale, ok(today));
      assert.ok(buttons(html).length <= 2);
      assert.doesNotMatch(flat(html), /25:00|25m|Reset|إعادة ضبط/);
    }
});

test('AC10: no goals show the No plan yet chip and the noPlan text', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await renderIsland(locale, ok(noGoals()));
    const box = labelled(html, 'planner-timer-title');
    assert.deepEqual(badges(byClass(box, 'planner-card-head')), [
      { tone: 'neutral', text: t[locale].noPlanChip },
    ]);
    const today = labelled(html, 'planner-today-title');
    assert.ok(lines(today).includes(t[locale].noPlan));
  }
});

test('AC10: the today card: icon, h2, the date from its own parts, and the goals in <bdi> with locale digits', async () => {
  for (const zone of ['UTC', 'Pacific/Kiritimati', 'America/Los_Angeles'])
    await inZone(zone, async () => {
      for (const locale of ['en', 'ar'] as const) {
        const html = await renderIsland(locale, ok(todayData()));
        const box = labelled(html, 'planner-today-title');
        assert.match(
          box,
          /^<section\b[^>]*class="[^"]*\bhabits-card\b[^"]*\bplanner-today\b|^<section\b[^>]*class="[^"]*\bplanner-today\b[^"]*\bhabits-card\b/,
        );
        assert.ok(svgCount(box.split('<h2')[0]!) >= 1, 'the target icon');
        assert.ok(
          flat(box.match(/<h2\b[^>]*>([\s\S]*?)<\/h2>/)?.[1] ?? '').startsWith(
            t[locale].today,
          ),
        );
        const time = box.match(
          /<time class="hint" dateTime="2026-12-14">([\s\S]*?)<\/time>/,
        );
        assert.ok(time, `${zone} ${locale}: the date`);
        if (locale === 'en') assert.equal(flat(time[1]!), 'December 14, 2026');
        else {
          assert.ok(flat(time[1]!).includes('ديسمبر'));
          assert.ok(flat(time[1]!).includes('١٤'), flat(time[1]!));
          assert.ok(flat(time[1]!).includes('٢٠٢٦'));
        }
      }
    });
  const ar = labelled(
    await renderIsland('ar', ok(todayData())),
    'planner-today-title',
  );
  assert.match(ar, /<bdi>٢٠<\/bdi>/);
  assert.match(ar, /<bdi>٦٠<\/bdi>/);
  assert.match(ar, /<bdi>١<\/bdi>/);
  assert.match(ar, /<bdi>٣<\/bdi>/);
  assert.equal((ar.match(/role="progressbar"/g) ?? []).length, 2);
  assert.match(ar, /aria-label="دقائق المذاكرة"/);
  assert.match(ar, /aria-label="المهام المكتملة"/);
  assert.match(ar, /aria-valuenow="33"/, '20 of 60');
  const en = labelled(
    await renderIsland('en', ok(todayData())),
    'planner-today-title',
  );
  assert.match(en, /<bdi>20<\/bdi> of <bdi>60<\/bdi>/);
  assert.match(en, /<bdi>1<\/bdi> of <bdi>3<\/bdi>/);
});

test('AC9: each failure shows its text inside the timer card, the sign-in link or Retry, and no today card', async () => {
  const cases = [
    ['unauthenticated', 'login'],
    ['unavailable', 'unavailable'],
    ['failed', 'error'],
  ] as const;
  for (const locale of ['en', 'ar'] as const)
    for (const [error, key] of cases) {
      const html = await renderIsland(locale, failed(error));
      assert.match(html, /^<div class="planner-timer-area">/);
      assert.doesNotMatch(html, /<h1\b/);
      const box = labelled(html, 'planner-timer-title');
      assert.ok(hasClass(box, 'planner-timer'));
      assert.match(box, /<p role="status">/);
      assert.ok(lines(box).includes(t[locale][key]), `${locale} ${error}`);
      assert.equal(badges(box).length, 0, 'no status chip');
      assert.ok(!hasClass(box, 'planner-clock'));
      assert.ok(!hasClass(html, 'planner-today'), 'no today card');
      assert.ok(!hasClass(html, 'planner-estimate'), 'no estimate hint');
      if (error === 'unauthenticated') {
        const link = links(box).find((l) => l.text === t[locale].signIn);
        assert.ok(link, 'the sign-in link');
        assert.equal(link.href, '/login');
        assert.match(link.cls, /\bui-button\b/);
        assert.match(link.cls, /\bui-button-filled\b/);
        assert.equal(buttons(box).length, 0);
      } else {
        const all = buttons(box);
        assert.equal(all.length, 1);
        assert.equal(all[0]!.text, t[locale].retry);
        assert.match(all[0]!.attrs, /\bui-button-outlined\b/);
        assert.match(all[0]!.attrs, /aria-disabled="false"/);
        assert.match(all[0]!.attrs, /aria-busy="false"/);
      }
    }
});

// --- AC 12-16: plan ------------------------------------------------------------------

const planBox = (html: string) => labelled(html, 'planner-plan-title');

test('AC12: the plan card head, the roadmap pill and the suggestion line', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const box = planBox(await renderBoard({ locale }));
    assert.match(
      box,
      /^<section\b[^>]*class="[^"]*\bhabits-card\b[^"]*\bplanner-plan\b/,
    );
    const head = byClass(box, 'habits-card-head');
    assert.match(head, /<h2 id="planner-plan-title">/);
    assert.equal(
      flat(head.match(/<h2\b[^>]*>([\s\S]*?)<\/h2>/)?.[1] ?? ''),
      t[locale].plan,
    );
    assert.ok(svgCount(head.split('<h2')[0]!) >= 1, 'the book icon');
    const pill = links(head).find(
      (l) => l.text === habitsText[locale].goToRoadmap,
    );
    assert.ok(pill, 'the roadmap pill');
    assert.equal(pill.href, '/roadmap');
    assert.match(pill.cls, /\bdashboard-pill\b/);
    assert.match(pill.cls, /\bdashboard-pill-outlined\b/);
    assert.ok(lines(box).includes(t[locale].planNote));
  }
});

test('AC13: items in API order with <bdi> titles, the Arabic fallback, "Untitled course" and no key text', async () => {
  const en = planBox(await renderBoard());
  const list = byClass(en, 'planner-plan-list');
  assert.match(list, /^<ul\b/);
  const items = allByClass(list, 'planner-plan-item');
  assert.equal(items.length, 3);
  for (const item of items) assert.match(item, /^<li\b/);
  assert.deepEqual(
    titles(en).map((h) => h.text),
    ['JavaScript', 'تنسيق الصفحات', t.en.untitled],
  );
  for (const h of titles(en).slice(0, 2)) assert.match(h.inner, /^<bdi\b/);
  const ar = planBox(await renderBoard({ locale: 'ar' }));
  assert.deepEqual(
    titles(ar).map((h) => h.text),
    ['جافاسكريبت', 'تنسيق الصفحات', t.ar.untitled],
  );
  for (const html of [en, ar])
    for (const key of [courseOne, courseTwo, courseThree])
      assert.ok(!withoutHrefs(html).includes(key), `${key} as text`);
});

test('AC13: each item has its tasks and minutes line, the remaining line and an Open course link', async () => {
  const expected = {
    en: [
      ['3 tasks, about 60 min', 'Left in this course: 5 items'],
      ['1 task, about 20 min'],
      ['About 40 min'],
    ],
    ar: [
      ['٣ مهام، حوالي ٦٠ دقيقة', 'المتبقي في هذا المسار: ٥ عناصر'],
      ['مهمة واحدة، حوالي ٢٠ دقيقة'],
      ['حوالي ٤٠ دقيقة'],
    ],
  } as const;
  const named = {
    en: ['JavaScript', 'تنسيق الصفحات', t.en.untitled],
    ar: ['جافاسكريبت', 'تنسيق الصفحات', t.ar.untitled],
  };
  for (const locale of ['en', 'ar'] as const) {
    const box = planBox(await renderBoard({ locale }));
    const items = allByClass(box, 'planner-plan-item');
    items.forEach((item, i) => {
      const [title, ...rest] = lines(item);
      assert.equal(title, named[locale][i]);
      const link = links(item);
      assert.equal(link.length, 1);
      assert.equal(
        link[0]!.text,
        `${t[locale].openCourse}: ${named[locale][i]}`,
      );
      assert.match(link[0]!.inner, /<span class="visually-hidden">/);
      assert.match(link[0]!.cls, /\bdashboard-pill-outlined\b/);
      assert.equal(
        link[0]!.href,
        `/roadmap/${[courseOne, courseTwo, courseThree][i]}`,
      );
      assert.deepEqual(
        rest.filter((line) => !line.startsWith(t[locale].openCourse)),
        expected[locale][i],
        `${locale} item ${i}`,
      );
    });
    if (locale === 'ar') {
      assert.match(items[0]!, /<bdi>٣<\/bdi>/);
      assert.match(items[0]!, /<bdi>٦٠<\/bdi>/);
      assert.doesNotMatch(textOf(box), /[0-9]/, 'no Latin digit in Arabic');
    }
  }
});

test('AC13: tasks, minutes and items helpers cover the Arabic plural forms and English', async () => {
  const tasksText = await helper('tasksText');
  const minutesText = await helper('minutesText');
  const itemsText = await helper('itemsText');
  const planItemText = await helper('planItemText');
  assert.equal(plain(tasksText('en', 1)), '1 task');
  assert.equal(plain(tasksText('en', 3)), '3 tasks');
  assert.equal(plain(minutesText('en', 1)), '1 min');
  assert.equal(plain(minutesText('en', 20)), '20 min');
  assert.equal(plain(itemsText('en', 1)), '1 item');
  assert.equal(plain(itemsText('en', 5)), '5 items');
  const ar = {
    tasks: { 1: 'مهمة واحدة', 2: 'مهمتان', 3: '٣ مهام', 11: '١١ مهمة' },
    minutes: {
      1: 'دقيقة واحدة',
      2: 'دقيقتان',
      3: '٣ دقائق',
      20: '٢٠ دقيقة',
      100: '١٠٠ دقيقة',
    },
    items: {
      1: 'عنصر واحد',
      2: 'عنصران',
      3: '٣ عناصر',
      11: '١١ عنصرًا',
      100: '١٠٠ عنصر',
    },
  };
  for (const [n, text] of Object.entries(ar.tasks))
    assert.equal(plain(tasksText('ar', Number(n))), text, `tasks ${n}`);
  for (const [n, text] of Object.entries(ar.minutes))
    assert.equal(plain(minutesText('ar', Number(n))), text, `minutes ${n}`);
  for (const [n, text] of Object.entries(ar.items))
    assert.equal(plain(itemsText('ar', Number(n))), text, `items ${n}`);
  assert.equal(plain(planItemText('en', 3, 60)), '3 tasks, about 60 min');
  assert.equal(plain(planItemText('en', 1, 20)), '1 task, about 20 min');
  assert.equal(plain(planItemText('en', undefined, 40)), 'About 40 min');
  assert.equal(plain(planItemText('ar', 3, 60)), '٣ مهام، حوالي ٦٠ دقيقة');
  assert.equal(plain(planItemText('ar', 2, 2)), 'مهمتان، حوالي دقيقتان');
  assert.equal(plain(planItemText('ar', 11, 100)), '١١ مهمة، حوالي ١٠٠ دقيقة');
  assert.equal(plain(planItemText('ar', undefined, 40)), 'حوالي ٤٠ دقيقة');
});

test('AC14: the defaults line shows only when today is ok and a goal is not saved', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const has = async (today: Result<StudyTodayResponse>) =>
      lines(planBox(await renderBoard({ locale, today }))).includes(
        t[locale].defaults,
      );
    assert.equal(await has(ok(todayData())), false, `${locale}: both set`);
    assert.equal(await has(ok(noGoals())), true, `${locale}: none set`);
    // Round 2: with one goal missing, only that goal's default is named
    // (see the AC14 follow-up test below).
    assert.equal(
      await has(ok(todayData({ minutesGoal: null }))),
      false,
      `${locale}: minutes not set`,
    );
    assert.equal(
      await has(ok(todayData({ tasksGoal: null }))),
      false,
      `${locale}: tasks not set`,
    );
    for (const error of ['failed', 'unauthenticated', 'unavailable'])
      assert.equal(await has(failed(error)), false, `${locale}: ${error}`);
  }
  const ar = planBox(await renderBoard({ locale: 'ar', today: ok(noGoals()) }));
  assert.match(ar, /<bdi>٣<\/bdi>/);
  assert.match(ar, /<bdi>٢٠<\/bdi>/);
  assert.equal(habitsConfig.planDefaultItems, 3);
  assert.equal(habitsConfig.planDefaultItemMinutes, 20);
});

test('AC14 follow-up: with one goal missing, the line names only the default in use', async () => {
  const only = {
    en: {
      tasks: 'Your daily tasks goal is not saved, so the plan assumes 3 tasks.',
      minutes:
        'Your daily minutes goal is not saved, so the plan assumes about 20 min per task.',
    },
    ar: {
      tasks: 'هدف المهام اليومي غير محفوظ، لذا تفترض الخطة ٣ مهام.',
      minutes:
        'هدف الدقائق اليومي غير محفوظ، لذا تفترض الخطة حوالي ٢٠ دقيقة لكل مهمة.',
    },
  };
  for (const locale of ['en', 'ar'] as const) {
    const of = async (today: Result<StudyTodayResponse>) =>
      lines(planBox(await renderBoard({ locale, today })));
    const tasks = await of(ok(todayData({ tasksGoal: null })));
    assert.ok(tasks.includes(only[locale].tasks), `${locale}: tasks line`);
    assert.ok(!tasks.includes(only[locale].minutes), `${locale}: no minutes`);
    assert.ok(!tasks.includes(t[locale].defaults), `${locale}: not both`);
    const minutes = await of(ok(todayData({ minutesGoal: null })));
    assert.ok(minutes.includes(only[locale].minutes), `${locale}: minutes`);
    assert.ok(!minutes.includes(only[locale].tasks), `${locale}: no tasks`);
    assert.ok(!minutes.includes(t[locale].defaults), `${locale}: not both`);
    const both = await of(ok(noGoals()));
    assert.ok(both.includes(t[locale].defaults), `${locale}: both line`);
    assert.ok(!both.includes(only[locale].tasks), `${locale}: one line only`);
    assert.ok(!both.includes(only[locale].minutes), `${locale}: one line only`);
    const set = await of(ok(todayData()));
    for (const line of [only[locale].tasks, only[locale].minutes])
      assert.ok(!set.includes(line), `${locale}: both goals set`);
  }
  const ar = planBox(
    await renderBoard({
      locale: 'ar',
      today: ok(todayData({ tasksGoal: null })),
    }),
  );
  assert.match(ar, /<bdi>٣<\/bdi>/);
});

test('AC15 and AC16: empty, failed, and the weekly-schedule line last in every state', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const states: Result<PlanResponse>[] = [
      ok(planData()),
      ok(planData([])),
      failed('failed'),
      failed('unavailable'),
      failed('unauthenticated'),
    ];
    for (const plan of states) {
      const box = planBox(
        await renderBoard({ locale, plan, today: ok(noGoals()) }),
      );
      const all = lines(box);
      assert.equal(all.at(-1), t[locale].weekly, `${locale} last line`);
      assert.doesNotMatch(box, /<button\b/);
      if (!plan.ok) {
        assert.ok(!hasClass(box, 'planner-plan-list'));
        assert.ok(!all.includes(t[locale].defaults), 'no defaults line');
        if (plan.error === 'unauthenticated') {
          assert.equal(banners(box), 0);
          assert.ok(all.includes(habitsText[locale].signIn));
        } else {
          assert.equal(banners(box), 1);
          assert.ok(textOf(box).includes(habitsText[locale].error));
        }
      }
    }
    const empty = planBox(
      await renderBoard({ locale, plan: ok(planData([])) }),
    );
    assert.ok(!hasClass(empty, 'planner-plan-list'));
    assert.match(
      empty,
      new RegExp(
        `<p class="hint">${habitsText[locale].planEmpty.replace(/[.]/g, '\\.')}</p>`,
      ),
    );
    assert.equal((empty.match(/<h3\b/g) ?? []).length, 0);
  }
});

// --- AC 17-20: review ---------------------------------------------------------------

const reviewBox = (html: string) => labelled(html, 'planner-review-title');

test('AC17: the review card head with the icon, the title and a neutral count chip', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const box = reviewBox(await renderBoard({ locale }));
    assert.match(
      box,
      /^<section\b[^>]*class="[^"]*\bhabits-card\b[^"]*\bplanner-review\b/,
    );
    const head = byClass(box, 'habits-card-head');
    assert.match(head, /<h2 id="planner-review-title">/);
    assert.equal(
      flat(head.match(/<h2\b[^>]*>([\s\S]*?)<\/h2>/)?.[1] ?? ''),
      habitsText[locale].reviewTitle,
    );
    assert.ok(svgCount(head.split('<h2')[0]!) >= 1, 'the refresh icon');
    assert.deepEqual(badges(head), [
      { tone: 'neutral', text: locale === 'en' ? '2 lessons' : 'درسان' },
    ]);
  }
});

test('AC17: lessonsText and the chip cover the Arabic plural forms and English', async () => {
  const lessonsText = await helper('lessonsText');
  assert.equal(plain(lessonsText('en', 1)), '1 lesson');
  assert.equal(plain(lessonsText('en', 3)), '3 lessons');
  const ar: Record<number, string> = {
    1: 'درس واحد',
    2: 'درسان',
    3: '٣ دروس',
    11: '١١ درسًا',
    100: '١٠٠ درس',
  };
  for (const [n, text] of Object.entries(ar))
    assert.equal(plain(lessonsText('ar', Number(n))), text, `ar ${n}`);
  for (const n of [1, 2, 3, 11]) {
    const head = byClass(
      reviewBox(
        await renderBoard({ locale: 'ar', review: ok(manyReviews(n)) }),
      ),
      'habits-card-head',
    );
    assert.deepEqual(badges(head), [{ tone: 'neutral', text: ar[n]! }]);
    const enHead = byClass(
      reviewBox(await renderBoard({ review: ok(manyReviews(n)) })),
      'habits-card-head',
    );
    assert.deepEqual(badges(enHead), [
      { tone: 'neutral', text: n === 1 ? '1 lesson' : `${n} lessons` },
    ]);
  }
});

test('AC18: items in API order: <bdi> title, the flag date, an Open lesson link; no key, due label or course chip', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const box = reviewBox(await renderBoard({ locale }));
    const list = byClass(box, 'planner-review-list');
    assert.match(list, /^<ul\b/);
    const items = allByClass(list, 'planner-review-item');
    assert.equal(items.length, 2);
    assert.deepEqual(
      titles(box).map((h) => h.text),
      ['Arrays and loops', 'الدوال والنطاق'],
    );
    for (const h of titles(box)) assert.match(h.inner, /^<bdi\b/);
    items.forEach((item, i) => {
      assert.match(item, /^<li\b/);
      const link = links(item);
      assert.equal(link.length, 1);
      assert.equal(link[0]!.href, `/learn/${[lessonOne, lessonTwo][i]}`);
      assert.equal(
        link[0]!.text,
        `${t[locale].openLesson}: ${['Arrays and loops', 'الدوال والنطاق'][i]}`,
      );
      assert.match(link[0]!.inner, /<span class="visually-hidden">/);
      assert.match(link[0]!.cls, /\bdashboard-pill-outlined\b/);
      assert.equal(badges(item).length, 0, 'no course chip or due label');
      assert.doesNotMatch(item, /<button\b/);
    });
    for (const key of [lessonOne, lessonTwo])
      assert.ok(!withoutHrefs(box).includes(key), `${key} as text`);
  }
});

test('AC18 and AC19: the flag date follows the saved zone, else UTC with a note, whatever process.env.TZ is', async () => {
  for (const zone of ['UTC', 'Asia/Tokyo', 'America/Los_Angeles'])
    await inZone(zone, async () => {
      for (const locale of ['en', 'ar'] as const) {
        const cairo = allByClass(
          reviewBox(await renderBoard({ locale })),
          'planner-review-item',
        )[0]!;
        const time = cairo.match(
          /<time\b[^>]*dateTime="2026-12-13T22:30:00Z"[^>]*>([\s\S]*?)<\/time>/,
        );
        assert.ok(time, `${zone} ${locale}: the <time>`);
        const line = lines(cairo).find((l) => l.startsWith(t[locale].flagged));
        assert.equal(
          line,
          locale === 'en'
            ? 'Flagged on December 14, 2026'
            : 'أُضيف للمراجعة في ١٤ ديسمبر ٢٠٢٦',
          `${zone} ${locale} Cairo`,
        );
        const cairoBox = reviewBox(await renderBoard({ locale }));
        assert.ok(!lines(cairoBox).includes(t[locale].utc), 'no UTC note');
        for (const timeZone of [null, 'Not/AZone']) {
          const box = reviewBox(await renderBoard({ locale, timeZone }));
          const first = allByClass(box, 'planner-review-item')[0]!;
          assert.equal(
            lines(first).find((l) => l.startsWith(t[locale].flagged)),
            locale === 'en'
              ? 'Flagged on December 13, 2026'
              : 'أُضيف للمراجعة في ١٣ ديسمبر ٢٠٢٦',
            `${zone} ${locale} ${timeZone}`,
          );
          assert.ok(lines(box).includes(t[locale].utc), 'the UTC note');
        }
      }
    });
  const flaggedDateText = await helper('flaggedDateText');
  assert.equal(
    plain(flaggedDateText('en', '2026-12-13T22:30:00Z', 'Africa/Cairo')),
    'December 14, 2026',
  );
  assert.equal(
    plain(flaggedDateText('en', '2026-12-13T22:30:00Z', null)),
    'December 13, 2026',
  );
  const calendarDateText = await helper('calendarDateText');
  await inZone('Pacific/Kiritimati', () =>
    assert.equal(
      plain(calendarDateText('en', '2026-12-14')),
      'December 14, 2026',
    ),
  );
  await inZone('America/Los_Angeles', () =>
    assert.equal(
      plain(calendarDateText('en', '2026-12-14')),
      'December 14, 2026',
    ),
  );
});

test('AC19 follow-up: a saved UTC or GMT zone shows no "not saved" note; a failed read never claims it is unsaved', async () => {
  const unread = {
    en: 'Dates follow UTC because your time zone could not be read.',
    ar: 'التواريخ بتوقيت UTC لأنه تعذّرت قراءة منطقتك الزمنية.',
  };
  for (const locale of ['en', 'ar'] as const) {
    for (const timeZone of ['UTC', 'Etc/UTC', 'GMT']) {
      const box = reviewBox(await renderBoard({ locale, timeZone }));
      assert.ok(!lines(box).includes(t[locale].utc), `${locale} ${timeZone}`);
      assert.ok(!lines(box).includes(unread[locale]), `${locale} ${timeZone}`);
      const first = allByClass(box, 'planner-review-item')[0]!;
      assert.equal(
        lines(first).find((l) => l.startsWith(t[locale].flagged)),
        locale === 'en'
          ? 'Flagged on December 13, 2026'
          : 'أُضيف للمراجعة في ١٣ ديسمبر ٢٠٢٦',
        `${locale} ${timeZone}: the date in UTC`,
      );
    }
    const failedRead = reviewBox(
      await renderBoard({ locale, timeZone: null, timeZoneFailed: true }),
    );
    assert.ok(!lines(failedRead).includes(t[locale].utc), `${locale}: unread`);
    assert.ok(
      !textOf(failedRead).includes(
        locale === 'en' ? 'no valid time zone is saved' : 'محفوظة',
      ),
      `${locale}: never "not saved"`,
    );
    assert.ok(lines(failedRead).includes(unread[locale]), `${locale}: unread`);
    const failedEmpty = reviewBox(
      await renderBoard({
        locale,
        review: ok(reviewData([])),
        timeZone: null,
        timeZoneFailed: true,
      }),
    );
    assert.ok(!lines(failedEmpty).includes(unread[locale]), 'empty: no note');
    const missing = reviewBox(
      await renderBoard({ locale, timeZone: null, timeZoneFailed: false }),
    );
    assert.ok(lines(missing).includes(t[locale].utc), `${locale}: missing`);
  }
  const page = read('./planner/page.tsx');
  assert.match(page, /timeZoneFailed=\{\s*!\s*\w+\.ok\s*\}/);
});

test('N3 follow-up: the planner formatters are built once per locale and zone', async () => {
  const copy = read('./planner/planner-copy.ts');
  assert.match(copy, /new Map<string, Intl\.NumberFormat>\(\)/);
  assert.match(copy, /new Map<string, Intl\.DateTimeFormat>\(\)/);
  const formatNumber = await helper('formatNumber');
  const flaggedDateText = await helper('flaggedDateText');
  const calendarDateText = await helper('calendarDateText');
  const formatPace = await helper('formatPace');
  for (let i = 0; i < 2; i += 1) {
    assert.equal(formatNumber('ar', 20), '٢٠');
    assert.equal(formatNumber('en', 1240), '1,240');
    assert.equal(formatPace('ar', 2.5), '٢٫٥');
    assert.equal(formatPace('en', 2.25), '2.3');
    assert.equal(
      plain(flaggedDateText('en', '2026-12-13T22:30:00Z', 'Africa/Cairo')),
      'December 14, 2026',
    );
    assert.equal(
      plain(flaggedDateText('en', '2026-12-13T22:30:00Z', 'africa/cairo')),
      'December 14, 2026',
    );
    assert.equal(
      plain(flaggedDateText('en', '2026-12-13T22:30:00Z', null)),
      'December 13, 2026',
    );
    assert.equal(plain(calendarDateText('ar', '2026-12-14')), '١٤ ديسمبر ٢٠٢٦');
  }
});

test('AC19: the limit note shows at exactly 20 items, not at 19', async () => {
  assert.equal(habitsConfig.reviewQueueLimit, 20);
  for (const locale of ['en', 'ar'] as const) {
    const full = reviewBox(
      await renderBoard({ locale, review: ok(manyReviews(20)) }),
    );
    assert.ok(lines(full).includes(t[locale].limit), `${locale} at 20`);
    assert.equal(allByClass(full, 'planner-review-item').length, 20);
    if (locale === 'ar') assert.match(full, /<bdi>٢٠<\/bdi>/);
    const short = reviewBox(
      await renderBoard({ locale, review: ok(manyReviews(19)) }),
    );
    assert.ok(
      !lines(short).some((l) => l === t[locale].limit || /newest|آخر/.test(l)),
      `${locale} at 19`,
    );
  }
});

test('AC20: empty shows reviewEmpty; failed shows CardFailed with no count, list or notes', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const empty = reviewBox(
      await renderBoard({ locale, review: ok(reviewData([])), timeZone: null }),
    );
    assert.ok(lines(empty).includes(habitsText[locale].reviewEmpty));
    assert.equal(badges(empty).length, 0, 'no count chip');
    assert.ok(!hasClass(empty, 'planner-review-list'));
    for (const error of ['failed', 'unavailable', 'unauthenticated']) {
      const box = reviewBox(
        await renderBoard({ locale, review: failed(error), timeZone: null }),
      );
      assert.equal(badges(box).length, 0, 'no count chip');
      assert.ok(!hasClass(box, 'planner-review-list'));
      assert.ok(!lines(box).includes(t[locale].utc), 'no UTC note');
      assert.equal((box.match(/<h3\b/g) ?? []).length, 0);
      if (error === 'unauthenticated') {
        assert.equal(banners(box), 0);
        assert.ok(lines(box).includes(habitsText[locale].signIn));
      } else {
        assert.equal(banners(box), 1);
        assert.ok(textOf(box).includes(habitsText[locale].error));
      }
    }
  }
});

// --- AC 21-23: summary --------------------------------------------------------------

const weekBox = (html: string) => labelled(html, 'planner-week-title');

test('AC21: the summary card head reads the last 7 days', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const box = weekBox(await renderBoard({ locale }));
    assert.match(
      box,
      /^<section\b[^>]*class="[^"]*\bhabits-card\b[^"]*\bplanner-week\b/,
    );
    const head = byClass(box, 'habits-card-head');
    assert.match(head, /<h2 id="planner-week-title">/);
    assert.equal(
      flat(head.match(/<h2\b[^>]*>([\s\S]*?)<\/h2>/)?.[1] ?? ''),
      t[locale].week,
    );
    assert.ok(svgCount(head.split('<h2')[0]!) >= 1, 'the chart icon');
  }
  const daysText = await helper('daysText');
  assert.equal(plain(daysText('en', 7)), '7 days');
  assert.equal(plain(daysText('ar', 7)), '٧ أيام');
  assert.equal(habitsConfig.weeklySummaryDays, 7);
});

test('AC22: the rows in order with bold <bdi> values, and the honesty line', async () => {
  const expected = {
    en: [
      [t.en.focusRow, '5 h 40 min'],
      [t.en.lessonsRow, '4'],
      [t.en.assignmentsRow, '3'],
    ],
    ar: [
      [t.ar.focusRow, '٥ ساعات و٤٠ دقيقة'],
      [t.ar.lessonsRow, '٤'],
      [t.ar.assignmentsRow, '٣'],
    ],
  };
  for (const locale of ['en', 'ar'] as const) {
    const box = weekBox(await renderBoard({ locale }));
    const stats = byClass(box, 'planner-week-stats');
    assert.match(stats, /^<dl\b/);
    const rows = [...stats.matchAll(/<div\b[^>]*>([\s\S]*?)<\/div>/g)];
    assert.equal(rows.length, 3, 'a <div> per row');
    for (const row of rows) assert.match(row[1]!, /^<dt\b[\s\S]*<\/dt><dd\b/);
    const defs = definitions(box);
    assert.deepEqual(
      defs.map((d) => [d.term, d.text]),
      expected[locale],
    );
    for (const d of defs) assert.match(d.inner, /<bdi\b/);
    assert.ok(lines(box).includes(t[locale].honesty));
    assert.ok(
      box.indexOf(t[locale].honesty) > box.indexOf('</dl>'),
      'the honesty line after the rows',
    );
    assert.ok(!flat(box).includes(locale === 'en' ? '19' : '١٩'), 'no total');
  }
});

test('AC22: a row only for each evidence key present', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const terms = async (evidence: Record<string, number>) =>
      definitions(
        weekBox(
          await renderBoard({ locale, week: ok(weekData({ evidence })) }),
        ),
      ).map((d) => d.term);
    assert.deepEqual(await terms({}), [t[locale].focusRow]);
    assert.deepEqual(await terms({ selfReport: 2 }), [
      t[locale].focusRow,
      t[locale].lessonsRow,
    ]);
    assert.deepEqual(await terms({ githubUrl: 0 }), [
      t[locale].focusRow,
      t[locale].assignmentsRow,
    ]);
    assert.deepEqual(await terms({ selfReport: 0, githubUrl: 0, other: 5 }), [
      t[locale].focusRow,
      t[locale].lessonsRow,
      t[locale].assignmentsRow,
    ]);
  }
});

test('AC22: durationText for 0, 1, 2, 45, 60, 125 and 340 minutes', async () => {
  const durationText = await helper('durationText');
  const en: Record<number, string> = {
    0: '0 min',
    1: '1 min',
    2: '2 min',
    45: '45 min',
    60: '1 h',
    125: '2 h 5 min',
    340: '5 h 40 min',
  };
  const ar: Record<number, string> = {
    1: 'دقيقة واحدة',
    2: 'دقيقتان',
    45: '٤٥ دقيقة',
    60: 'ساعة واحدة',
    125: 'ساعتان و٥ دقائق',
    340: '٥ ساعات و٤٠ دقيقة',
  };
  for (const [n, text] of Object.entries(en))
    assert.equal(plain(durationText('en', Number(n))), text, `en ${n}`);
  for (const [n, text] of Object.entries(ar))
    assert.equal(plain(durationText('ar', Number(n))), text, `ar ${n}`);
  const zero = plain(durationText('ar', 0));
  assert.ok(zero.includes('٠') && zero.includes('دقيق'), `ar 0: ${zero}`);
  assert.doesNotMatch(zero, /[0-9]/);
  for (const minutes of [0, 60, 125]) {
    const box = weekBox(
      await renderBoard({ week: ok(weekData({ timerMinutes: minutes })) }),
    );
    assert.equal(definitions(box)[0]!.text, en[minutes]);
  }
});

test('AC22 and AC23: "verified" appears only as "not verified" and in the honesty line; failed shows CardFailed', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await renderBoard({ locale });
    let text = lines(html).join('\n');
    text = text.split(t[locale].honesty).join('');
    if (locale === 'en') {
      text = text.split('not verified').join('');
      assert.doesNotMatch(text, /verif/i);
    } else {
      text = text.split('غير موثّقة').join('');
      assert.doesNotMatch(text, /موثّق|موثق/);
    }
    assert.doesNotMatch(text, /passed|اجتياز|Streak|سلسلة/i);
    for (const error of ['failed', 'unavailable', 'unauthenticated']) {
      const box = weekBox(await renderBoard({ locale, week: failed(error) }));
      assert.doesNotMatch(box, /<dl\b/);
      assert.ok(!lines(box).includes(t[locale].honesty));
      if (error === 'unauthenticated') {
        assert.equal(banners(box), 0);
        assert.ok(lines(box).includes(habitsText[locale].signIn));
      } else {
        assert.equal(banners(box), 1);
        assert.ok(textOf(box).includes(habitsText[locale].error));
      }
    }
  }
});

// --- Per-card failure -------------------------------------------------------------

test('AC31: each of today, eta, plan, review and week failed alone leaves the other four rendered', async () => {
  const parts = {
    today: (html: string) => hasClass(html, 'planner-today'),
    eta: (html: string) => hasClass(html, 'planner-eta-chip'),
    plan: (html: string) => hasClass(html, 'planner-plan-list'),
    review: (html: string) => hasClass(html, 'planner-review-list'),
    week: (html: string) => hasClass(html, 'planner-week-stats'),
  };
  for (const locale of ['en', 'ar'] as const)
    for (const broken of Object.keys(parts) as (keyof typeof parts)[]) {
      const html = await renderBoard({ locale, [broken]: failed('failed') });
      for (const [name, present] of Object.entries(parts))
        assert.equal(
          present(html),
          name !== broken,
          `${locale}: ${broken} failed, ${name}`,
        );
      for (const id of [
        'planner-timer-title',
        'planner-plan-title',
        'planner-review-title',
        'planner-week-title',
      ])
        assert.ok(html.includes(`aria-labelledby="${id}"`), `${broken}: ${id}`);
      assert.equal(
        banners(html),
        ['plan', 'review', 'week'].includes(broken) ? 1 : 0,
        `${locale}: ${broken} banners`,
      );
    }
});

// --- AC 28, 29: honesty and text bans ---------------------------------------------------

const bidi = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/;
const hidden = /[\u200B-\u200D\u2060\uFEFF]/;
const glyphs =
  /[\u2713\u25B6\u25CB\u2715\u26A1]|\u{1F525}|\p{Extended_Pictographic}/u;
const bannedText = [
  '25:00',
  '25m',
  'Reset',
  'إعادة ضبط',
  'Rebalance',
  'إعادة توزيع',
  'Schedule (Flexible)',
  'Grace',
  'سماح',
  'Spaced',
  'F29',
  'F30',
  'PRD',
  'Quick Review',
  'مراجعة سريعة',
  'Tomorrow',
  'In 2 days',
  'بعد يومين',
  'Last Week',
  'الأسبوع الماضي',
  'Verified Tasks',
  'Mar 14',
  '2027',
  '1,240',
  '9 Days',
  'الأحد',
  'الإثنين',
  'الثلاثاء',
  'الأربعاء',
  'الخميس',
  'الجمعة',
  'السبت',
];
const weekdays = /\b(Sun|Mon|Tue|Wed|Thu|Fri|Sat)\b/;
const rawKeys = [
  courseOne,
  courseTwo,
  courseThree,
  lessonOne,
  lessonTwo,
  runId,
  'selfReport',
  'githubUrl',
  'insufficient_data',
  'completedItems',
  'timerMinutes',
];

test('AC28 and AC29: no banned text, key, template text, glyph or bidi mark in any state', async () => {
  const states: BoardProps[] = [
    {},
    { today: ok(running()) },
    { today: ok(paused()), eta: ok(etaOk(0)) },
    {
      today: ok(noGoals()),
      eta: ok(etaNone()),
      plan: ok(planData([])),
      review: ok(reviewData([])),
      week: ok(weekData({ evidence: {}, timerMinutes: 0 })),
    },
    { review: ok(manyReviews(20)), timeZone: null },
    { today: failed('unauthenticated') },
    { today: failed('unavailable'), eta: failed('failed') },
    {
      plan: failed('failed'),
      review: failed('unavailable'),
      week: failed('unauthenticated'),
    },
  ];
  for (const locale of ['en', 'ar'] as const) {
    const renders = [
      ...(await Promise.all(
        states.map((state) => renderBoard({ locale, ...state })),
      )),
      await renderSignedOut(locale),
      await renderHeader(locale),
    ];
    for (const html of renders) {
      const text = textOf(html);
      for (const banned of bannedText)
        assert.ok(!text.includes(banned), `${locale}: "${banned}"`);
      assert.doesNotMatch(text, weekdays, `${locale}: weekday name`);
      assert.doesNotMatch(text, /#\s?\d/, `${locale}: # followed by a digit`);
      assert.ok(
        !text.split(t[locale].estimate).join('').includes('XP'),
        `${locale}: XP only in the timer's estimate hint`,
      );
      for (const raw of rawKeys)
        assert.ok(!withoutHrefs(html).includes(raw), `${locale}: raw ${raw}`);
      assert.doesNotMatch(
        html,
        /IC\(|\{(?:n|w|window|pace|tasks|minutes|items|days|hours|date|title|weeks|remaining|h|m)\}/,
        `${locale}: template text`,
      );
      assert.doesNotMatch(html, glyphs, `${locale}: glyph or emoji`);
      assert.doesNotMatch(html, bidi, `${locale}: bidi mark`);
      assert.doesNotMatch(html, hidden, `${locale}: hidden character`);
      assert.doesNotMatch(html, /\u061C/, `${locale}: U+061C`);
      assert.doesNotMatch(html, /\u200F/, `${locale}: U+200F`);
      if (locale === 'ar')
        assert.doesNotMatch(
          textOf(
            html.replace(/<time\b[^>]*\bdir="ltr"[^>]*>[\s\S]*?<\/time>/g, ''),
          ),
          /[0-9]/,
          'Arabic digits outside the clock',
        );
    }
  }
});

test('AC28: the planner sources hold no bidi or hidden mark, no zone literal, no dateStyle or signDisplay', () => {
  const dir = new URL('./planner/', import.meta.url);
  for (const name of readdirSync(dir).filter((n) => /\.(ts|tsx)$/.test(n))) {
    const source = readFileSync(new URL(name, dir), 'utf8');
    assert.doesNotMatch(source, bidi, `${name}: bidi mark`);
    assert.doesNotMatch(source, hidden, `${name}: hidden character`);
    assert.doesNotMatch(source, /signDisplay|dateStyle/, name);
    assert.doesNotMatch(source, /Africa\/|Asia\/|America\//, name);
  }
  const copy = read('./planner/planner-copy.ts');
  assert.match(copy, /new Intl\.PluralRules\('ar'\)/);
  assert.match(copy, /maximumFractionDigits:\s*1/);
  assert.match(copy, /resolveTimeZone\(/);
});

// --- AC 25, 26: stylesheet ------------------------------------------------------------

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
/** The value of `prop` from the last rule whose selector matches `match`. */
function valueWhere(match: RegExp, prop: string, width: number) {
  let found: string | undefined;
  for (const rule of rules)
    if (rule.selectors.some((s) => match.test(s)) && applies(rule.media, width))
      for (const [name, val] of rule.decls) if (name === prop) found = val;
  return found;
}
const value = (selector: string, prop: string, width: number) =>
  valueWhere(
    new RegExp(`^${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`),
    prop,
    width,
  );
const plannerRules = rules.filter((rule) =>
  rule.selectors.some((selector) => /\.planner-/.test(selector)),
);
const squash = (text: string | undefined) => text?.replace(/\s+/g, '');
const sectionMark = /\/\*[^*]*Planner \(#84b\)/;
const busy = ".planner-page .ui-button[aria-disabled='true']";

test('AC26: one "Planner (#84b)" section at the end; the old planner rules are gone', () => {
  assert.match(stylesheet, sectionMark);
  const at = stylesheet.search(sectionMark);
  const achievements = stylesheet.search(/\/\*[^*]*Achievements \(#84a\)/);
  assert.ok(at > achievements, 'after the achievements section');
  for (const rule of parseCss(stylesheet.slice(0, at)))
    assert.ok(
      !rule.selectors.some((s) => /\.planner-/.test(s)),
      `${rule.selectors.join(', ')} is before the section`,
    );
  assert.ok(
    !rules.some((rule) =>
      rule.selectors.some((s) => /\.planner-grid\b/.test(s)),
    ),
    'no .planner-grid rule',
  );
  assert.equal(value(busy, 'opacity', 1440), '0.75');
  assert.equal(value(busy, 'cursor', 1440), 'progress');
  assert.equal(
    value('.planner-page a.ui-button', 'text-decoration', 1440),
    'none',
  );
});

test('AC26: the section uses tokens, logical properties and scale radii only; no order, motion or other opacity', () => {
  assert.ok(plannerRules.length > 8, 'planner rules found');
  for (const rule of plannerRules)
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
      if (prop === 'opacity')
        assert.deepEqual(
          rule.selectors,
          [busy],
          `${where}: only the busy rule`,
        );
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
    }
});

test('AC5: two columns from 1100px with the side at 27.5rem; one column below', () => {
  for (const width of [1100, 1440])
    assert.equal(
      squash(value('.planner-layout', 'grid-template-columns', width)),
      'minmax(0,1fr)minmax(0,27.5rem)',
      `${width}px`,
    );
  assert.equal(value('.planner-layout', 'display', 1440), 'grid');
  assert.equal(
    value('.planner-layout', 'gap', 1440) ??
      value('.planner-layout', 'column-gap', 1440),
    '1.25rem',
  );
  assert.equal(value('.planner-layout', 'align-items', 1440), 'start');
  for (const width of [320, 720, 1099])
    assert.doesNotMatch(
      value('.planner-layout', 'grid-template-columns', width) ?? '',
      /27\.5rem/,
      `${width}px is one column`,
    );
  for (const name of ['.planner-main', '.planner-side'])
    for (const width of [320, 1440]) {
      assert.equal(value(name, 'display', width), 'grid', `${name} ${width}`);
      assert.equal(
        value(name, 'gap', width) ?? value(name, 'row-gap', width),
        '1.25rem',
        `${name} ${width}`,
      );
    }
});

test('AC25: the h1 and the clock scale at 720px; the clock is accent, bold, tabular and monospace', () => {
  const h1 = /\.planner-header h1$|\.planner-title$/;
  assert.equal(valueWhere(h1, 'overflow-wrap', 320), 'anywhere');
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
  const clock = /\.planner-clock$/;
  for (const width of [720, 1440]) {
    const size = valueWhere(clock, 'font-size', width);
    assert.ok(
      size && px(size) >= 52 && px(size) <= 60,
      `clock ${size} at ${width}`,
    );
  }
  for (const width of [320, 719]) {
    const size = valueWhere(clock, 'font-size', width);
    assert.ok(
      size && px(size) >= 36 && px(size) <= 44,
      `clock ${size} at ${width}`,
    );
  }
  assert.equal(valueWhere(clock, 'color', 1440), 'var(--accent)');
  assert.equal(valueWhere(clock, 'font-weight', 1440), '700');
  assert.equal(valueWhere(clock, 'font-variant-numeric', 1440), 'tabular-nums');
  assert.match(valueWhere(clock, 'font-family', 1440) ?? '', /ui-monospace/);
  assert.equal(valueWhere(clock, 'direction', 1440), undefined, 'not on the p');
});

test('AC25: buttons in the planner are at least 44px tall at 920px and below', () => {
  const tall = (width: number) =>
    plannerRules.some(
      (rule) =>
        applies(rule.media, width) &&
        rule.selectors.some((s) => /\.ui-button(?!\[)/.test(s)) &&
        rule.decls.some(
          ([prop, val]) =>
            prop === 'min-block-size' &&
            /^[\d.]+(px|rem)$/.test(val!) &&
            px(val!) >= 44,
        ),
    );
  assert.ok(tall(920), 'at 920px');
  assert.ok(tall(320), 'at 320px');
});
