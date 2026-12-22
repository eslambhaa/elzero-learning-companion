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
  reviewItemResponseSchema,
  reviewScheduleConfig,
  reviewScheduleResponseSchema,
  streakConfig,
  studyTodayResponseSchema,
  weekPlanConfig,
  weekResponseSchema,
  weeklySummaryResponseSchema,
  type EtaResponse,
  type PlanResponse,
  type ReviewScheduleResponse,
  type StudyTodayResponse,
  type WeekResponse,
  type WeeklySummaryResponse,
} from '@elzero/shared';
import { habitsText } from './habits-view';

// #84b: the planner page /planner restyled to the Figma Planner frames.
// Spec: .abdy/jobs/84b/spec.md; #84c Part B (week plan, spaced review):
// .abdy/jobs/84c/spec.md A20 to A29.
// Contract (beyond the spec text):
// - planner/planner-board.tsx (server, no 'use client') exports
//   PlannerBoard({ locale, today, eta, plan, review, week, weekPlan,
//   timeZone, timer }); since #84c `review` is the getReviewSchedule() result
//   and `weekPlan` the getWeek() result.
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
// - #84c: planner/week-plan-form.tsx and planner/review-actions.tsx are the
//   two new client islands; planner/actions.ts adds saveWeekPlanAction and
//   saveReviewAction. planner-copy.ts adds weekdayText(locale, date, 'short'
//   | 'long'), dueText(locale, today, dueOn) returning { tone, text },
//   weekPlanValues(week) (the 7 form values in week order),
//   isoMinutes(week, values) (week order back to ISO order) and
//   weekPlanErrors(values) (one message key or null per field).
// Class names read: planner-page, planner-header, eyebrow, planner-eta,
// planner-eta-chip, planner-layout, planner-main, planner-side,
// planner-timer-area, planner-timer, planner-card-head, planner-timer-body,
// planner-clock, planner-controls, planner-estimate, planner-today,
// planner-plan, planner-plan-list, planner-plan-item, planner-review,
// planner-review-list, planner-review-item, planner-week, planner-week-stats,
// planner-signed-out, habits-card, dashboard-pill-*; #84c: planner-week-plan,
// planner-days, planner-day, planner-day-today, planner-week-plan-form,
// planner-review-due, planner-review-actions.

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
// #84c: the review list is the spaced-review schedule. "Today" is the API's
// own day; the page never reads the clock.
const reviewToday = '2026-12-14';
const reviewItem = (
  lessonKey: string,
  title: string,
  dueOn: string,
  step = 0,
  lastReviewedOn: string | null = null,
) => ({ lessonKey, title, step, dueOn, lastReviewedOn });
const reviewData = (
  items?: ReviewScheduleResponse['items'],
  today = reviewToday,
): ReviewScheduleResponse =>
  reviewScheduleResponseSchema.parse({
    configVersion: 1,
    today,
    items: items ?? [
      // Overdue by a day, after two reviews.
      reviewItem(lessonOne, 'Arrays and loops', '2026-12-13', 2, '2026-12-06'),
      // Flagged with no schedule yet: due today at step 0.
      reviewItem(lessonTwo, 'الدوال والنطاق', reviewToday),
    ],
  });
const manyReviews = (n: number) =>
  reviewData(
    Array.from({ length: n }, (_, i) =>
      reviewItem(
        `lsn-item-${String.fromCharCode(97 + i)}`,
        `Lesson ${String.fromCharCode(65 + i)}`,
        reviewToday,
      ),
    ),
  );

// The week of Sunday 13 to Saturday 19 December 2026, today Monday 14th.
// minutes are in ISO order (Monday first); days in week order (Sunday first).
// Sunday missed 15 of 60 minutes; they carry over 3 a day to today and the
// four later days with a plan above 0 (Wednesday is a rest day).
const weekPlanDay = (
  date: string,
  weekday: number,
  plannedMinutes: number | null,
  suggestedMinutes: number | null,
  focusMinutes = 0,
  completedItems = 0,
  streak: 'counted' | 'grace' | 'none' = 'none',
) => ({
  date,
  weekday,
  plannedMinutes,
  suggestedMinutes,
  focusMinutes,
  completedItems,
  streak,
});
const weekPlanData = (over: Partial<WeekResponse> = {}): WeekResponse =>
  weekResponseSchema.parse({
    configVersion: 1,
    today: '2026-12-14',
    weekStart: '2026-12-13',
    plan: 'week_plan',
    minutes: [60, 60, 0, 60, 60, 60, 60],
    dailyTasksGoal: 3,
    days: [
      weekPlanDay('2026-12-13', 7, 60, null, 45, 2, 'counted'),
      weekPlanDay('2026-12-14', 1, 60, 63, 20, 1, 'grace'),
      weekPlanDay('2026-12-15', 2, 60, 63),
      weekPlanDay('2026-12-16', 3, 0, 0),
      weekPlanDay('2026-12-17', 4, 60, 63),
      weekPlanDay('2026-12-18', 5, 60, 63),
      weekPlanDay('2026-12-19', 6, 60, 63),
    ],
    ...over,
  });
// No template: every day follows the 45-minute daily goal.
const dailyGoalWeek = () =>
  weekPlanData({
    plan: 'daily_goal',
    minutes: null,
    days: [
      weekPlanDay('2026-12-13', 7, 45, null, 45, 1, 'counted'),
      weekPlanDay('2026-12-14', 1, 45, 45),
      weekPlanDay('2026-12-15', 2, 45, 45),
      weekPlanDay('2026-12-16', 3, 45, 45),
      weekPlanDay('2026-12-17', 4, 45, 45),
      weekPlanDay('2026-12-18', 5, 45, 45),
      weekPlanDay('2026-12-19', 6, 45, 45),
    ],
  });
// No template and no goal: no day has a plan.
const noPlanWeek = () =>
  weekPlanData({
    plan: 'none',
    minutes: null,
    dailyTasksGoal: null,
    days: [
      weekPlanDay('2026-12-13', 7, null, null, 30, 3, 'counted'),
      weekPlanDay('2026-12-14', 1, null, null, 10, 0),
      weekPlanDay('2026-12-15', 2, null, null),
      weekPlanDay('2026-12-16', 3, null, null),
      weekPlanDay('2026-12-17', 4, null, null),
      weekPlanDay('2026-12-18', 5, null, null),
      weekPlanDay('2026-12-19', 6, null, null),
    ],
  });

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
  review?: Result<ReviewScheduleResponse>;
  week?: Result<WeeklySummaryResponse>;
  weekPlan?: Result<WeekResponse>;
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
      weekPlan: ok(weekPlanData()),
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
    // #84b's line; #84c removes it (A25).
    weekly:
      'A weekly schedule is not available yet; this plan is for today only.',
    review: 'Spaced review',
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
    review: 'المراجعة المتباعدة',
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

// #84c Part B copy (spec A22 to A26).
const w = {
  en: {
    title: "This week's plan",
    edit: 'Edit week plan',
    today: 'Today',
    counted: 'Counted for your streak',
    grace: 'Counted with the 12-hour grace',
    note: 'Focus minutes are a timer estimate; done items include ones you marked yourself.',
    dailyGoal: 'Every day follows your daily goal.',
    none: 'Set the minutes for each day with Edit week plan, or save a daily minutes goal.',
    noPlanDay: 'No plan',
    save: 'Save',
    useDaily: 'Use my daily goal',
    cancel: 'Cancel',
    fieldError: 'Enter a whole number from 0 to 480 in steps of 5.',
    overdue: 'Overdue',
    dueToday: 'Due today',
    tomorrow: 'Tomorrow',
    markReviewed: 'Mark reviewed',
    changeDate: 'Change date',
    newDate: 'New review date',
    changed: 'This item changed on another device; showing the latest.',
    gone: 'This lesson is no longer in your review list.',
    steps: 'Review gaps grow step by step: 1, 3, 7, 14, then every 30 days.',
    reviewStep1: 'Review 1',
    reviewStep2: 'Review 2',
    reviewStep10: 'Review 10',
    failed: 'That did not work. Try again.',
    rateLimited: 'Too many changes. Wait a moment and try again.',
    unavailable: 'The planner service is unavailable.',
  },
  ar: {
    title: 'خطة الأسبوع',
    edit: 'تعديل خطة الأسبوع',
    today: 'اليوم',
    counted: 'يوم محتسب في السلسلة',
    grace: 'محتسب بمهلة ١٢ ساعة',
    note: 'دقائق التركيز تقدير من المؤقت، والمهام المكتملة تشمل ما علّمته بنفسك.',
    dailyGoal: 'كل الأيام تتبع هدفك اليومي.',
    none: 'حدّد دقائق كل يوم من تعديل خطة الأسبوع، أو احفظ هدفًا يوميًا للدقائق.',
    noPlanDay: 'لا خطة',
    save: 'حفظ',
    useDaily: 'استخدم هدفي اليومي',
    cancel: 'إلغاء',
    fieldError: 'أدخل عددًا صحيحًا من ٠ إلى ٤٨٠ بخطوات من ٥.',
    overdue: 'متأخرة',
    dueToday: 'اليوم',
    tomorrow: 'غدًا',
    markReviewed: 'تمت المراجعة',
    changeDate: 'تغيير الموعد',
    newDate: 'موعد المراجعة الجديد',
    changed: 'تغيّر هذا العنصر من جهاز آخر؛ تم عرض الأحدث.',
    gone: 'لم يعد هذا الدرس في قائمة المراجعة.',
    steps: 'تتباعد المراجعات خطوة بخطوة: ١ و٣ و٧ و١٤ ثم كل ٣٠ يومًا.',
    reviewStep1: 'المراجعة ١',
    reviewStep2: 'المراجعة ٢',
    reviewStep10: 'المراجعة ١٠',
    failed: 'لم تنجح العملية. حاول مرة أخرى.',
    rateLimited: 'تغييرات كثيرة. انتظر لحظة ثم حاول مرة أخرى.',
    unavailable: 'خدمة المخطط غير متاحة.',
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

test('AC1 and A21: the page checks sign-in first, then reads all seven results in one Promise.all and passes the timer slot', () => {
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
  // #84c (A21): the review list comes from the schedule, plus the week.
  const reads = [
    'getStudyToday',
    'getEta',
    'getPlan',
    'getReviewSchedule',
    'getWeeklySummary',
    'getSavedPreferences',
    'getWeek',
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
    (m) =>
      /get(StudyToday|Eta|Plan|ReviewSchedule|ReviewQueue|WeeklySummary|Week)\(/.test(
        m[1]!,
      ),
  );
  assert.equal(alls.length, 1, 'one data Promise.all');
  for (const name of reads)
    assert.match(alls[0]![1]!, new RegExp(`\\b${name}\\(\\)`), name);
  // In this order (A21).
  assert.deepEqual(
    [...alls[0]![1]!.matchAll(/\b(get\w+)\(\)/g)].map((m) => m[1]),
    reads,
  );
  assert.doesNotMatch(page, /getReviewQueue/, 'the dashboard keeps it');
  const board = page.slice(page.search(/<PlannerBoard\b/));
  assert.ok(page.search(/<PlannerBoard\b/) > out, 'the board after the check');
  for (const prop of [
    'locale',
    'today',
    'eta',
    'plan',
    'review',
    'week',
    'weekPlan',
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
  // #84c adds the two client islands (A24, A26).
  assert.deepEqual([...files].sort(), [
    'actions.ts',
    'loading.tsx',
    'page.tsx',
    'planner-board.tsx',
    'planner-copy.ts',
    'planner-view.tsx',
    'review-actions.tsx',
    'week-plan-form.tsx',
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
  // #84c islands: client code that writes only through the server actions.
  for (const name of ['week-plan-form.tsx', 'review-actions.tsx']) {
    const source = readFileSync(new URL(name, dir), 'utf8');
    assert.match(source, /^'use client';/, name);
    assert.doesNotMatch(source, /\bfetch\(/, name);
    assert.doesNotMatch(source, /\bmethod:/, name);
    assert.doesNotMatch(source, /localStorage|sessionStorage/, name);
    assert.doesNotMatch(source, /Date\.now\(\)|new Date\(\)/, name);
    assert.doesNotMatch(
      source,
      /import\s*\{[^}]*\}\s*from\s*'[./]*api-client'/,
      `${name} imports no api-client value`,
    );
    assert.match(source, /from '\.\/actions'/, `${name}: the server actions`);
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

/** The timer actions of actions.ts: from their comment to reloadToday's end. */
const timerActions = (source: string) => {
  const start = source.indexOf('// The timer controls call these');
  const last = source.indexOf('export async function reloadToday()');
  assert.ok(start >= 0 && last > start, 'the timer actions');
  return source.slice(start, source.indexOf('\n}\n', last) + 3);
};

test('AC6 and AC30: the timer actions, planner-timer.ts and planner-timer.test.ts are unchanged', () => {
  // #84c adds two actions to actions.ts (A24, A26), so the whole-file pin
  // (358a9804…, #84b) became a pin of the timer block, taken on release
  // 61f1608 before the change; the block must stay byte-identical.
  assert.equal(
    createHash('sha256')
      .update(timerActions(read('./planner/actions.ts')))
      .digest('hex'),
    'd0160827c3234ffd9f10e1a244ae9d554d994cfd8d6e5ebd916b384a0d4a8568',
    'planner/actions.ts timer block',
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
  assert.deepEqual(names, [
    'reloadToday',
    'saveReviewAction',
    'saveWeekPlanAction',
    'sendTimerAction',
    'startTimer',
  ]);
  assert.match(actions, /^'use server';/);
  assert.match(actions, /idempotencyKeySchema\.safeParse\(/);
  assert.match(actions, /studySessionActionSchema\.safeParse\(/);
  assert.match(actions, /weekPlanPutSchema\.safeParse\(/);
  assert.match(actions, /reviewActionSchema\.safeParse\(/);
  assert.match(actions, /contentKeySchema\.safeParse\(/);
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

test('AC5, AC27 and A22: DOM order header, main (timer area, week plan, plan), side (review, summary); headings follow it', async () => {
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
          indexOfClass(main, 'planner-week-plan') &&
        indexOfClass(main, 'planner-week-plan') <
          indexOfClass(main, 'planner-plan'),
      'timer area, then the week plan (A22), then plan',
    );
    assert.ok(!hasClass(side, 'planner-week-plan'), 'the week plan is main');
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
    assert.equal(outline.length, 7, outline.join(' | '));
    assert.equal(outline[0], `h1 ${t[locale].h1}`);
    assert.equal(outline[1], `h2 ${t[locale].timer}`);
    assert.ok(outline[2]!.startsWith(`h2 ${t[locale].today}`), outline[2]);
    assert.equal(outline[3], `h2 ${w[locale].title}`);
    assert.equal(outline[4], `h2 ${t[locale].plan}`);
    assert.equal(outline[5], `h2 ${t[locale].review}`);
    assert.equal(outline[6], `h2 ${t[locale].week}`);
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
      weekPlan: failed('failed'),
    }),
    await renderBoard({ locale: 'ar', weekPlan: ok(noPlanWeek()) }),
    await renderBoard({ weekPlan: ok(dailyGoalWeek()) }),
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

test('AC15, AC16 and A25: empty and failed; the weekly-schedule line is gone, so the card ends with its own last line', async () => {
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
      // #84c (A25): the weekly line is removed in every state.
      assert.ok(!all.includes(t[locale].weekly), `${locale}: no weekly line`);
      assert.equal(
        all.at(-1),
        !plan.ok
          ? plan.error === 'unauthenticated'
            ? habitsText[locale].signIn
            : habitsText[locale].error
          : t[locale].defaults,
        `${locale}: the card's own last line`,
      );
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
    // #84c (A26): "Spaced review"; the dashboard keeps habitsText's title.
    assert.equal(
      flat(head.match(/<h2\b[^>]*>([\s\S]*?)<\/h2>/)?.[1] ?? ''),
      t[locale].review,
    );
    assert.notEqual(t[locale].review, habitsText[locale].reviewTitle);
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

test('AC18 and A26: items in API order: <bdi> title, the due label, the review step, an Open lesson link and the two actions; no key or course chip', async () => {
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
      // One due label and no course chip (D8).
      assert.deepEqual(
        badges(item),
        [
          [{ tone: 'warning', text: w[locale].overdue }],
          [{ tone: 'info', text: w[locale].dueToday }],
        ][i],
      );
      assert.ok(!lines(item).some((l) => l.startsWith(t[locale].flagged)));
      const actions = buttons(item);
      assert.deepEqual(
        actions.map((b) => b.text),
        [
          `${w[locale].markReviewed}: ${['Arrays and loops', 'الدوال والنطاق'][i]}`,
          `${w[locale].changeDate}: ${['Arrays and loops', 'الدوال والنطاق'][i]}`,
          w[locale].save,
        ],
      );
    });
    // "Review {step}" only after a first review.
    assert.ok(lines(items[0]!).includes(w[locale].reviewStep2));
    assert.ok(
      !lines(items[1]!).some((l) => /^(Review|المراجعة) /.test(l)),
      'step 0 has no step line',
    );
    for (const key of [lessonOne, lessonTwo])
      assert.ok(!withoutHrefs(box).includes(key), `${key} as text`);
  }
});

test('A26: the due label reads dueOn against the API today: overdue, today, tomorrow and in n days with the Arabic forms', async () => {
  const at = (dueOn: string) =>
    reviewData([reviewItem(lessonOne, 'Arrays and loops', dueOn)]);
  const cases: [string, string, string, string][] = [
    ['2026-12-01', 'warning', 'Overdue', 'متأخرة'],
    ['2026-12-13', 'warning', 'Overdue', 'متأخرة'],
    ['2026-12-14', 'info', 'Due today', 'اليوم'],
    ['2026-12-15', 'neutral', 'Tomorrow', 'غدًا'],
    ['2026-12-16', 'neutral', 'In 2 days', 'بعد يومين'],
    ['2026-12-17', 'neutral', 'In 3 days', 'بعد ٣ أيام'],
    ['2026-12-25', 'neutral', 'In 11 days', 'بعد ١١ يومًا'],
    // Across a month and a year.
    ['2027-01-13', 'neutral', 'In 30 days', 'بعد ٣٠ يومًا'],
    ['2027-03-14', 'neutral', 'In 90 days', 'بعد ٩٠ يومًا'],
  ];
  for (const zone of ['UTC', 'Pacific/Kiritimati', 'America/Los_Angeles'])
    await inZone(zone, async () => {
      for (const [dueOn, tone, en, ar] of cases) {
        const enBox = reviewBox(await renderBoard({ review: ok(at(dueOn)) }));
        assert.deepEqual(
          badges(byClass(enBox, 'planner-review-item')),
          [{ tone, text: en }],
          `${zone} en ${dueOn}`,
        );
        const arBox = reviewBox(
          await renderBoard({ locale: 'ar', review: ok(at(dueOn)) }),
        );
        assert.deepEqual(
          badges(byClass(arBox, 'planner-review-item')),
          [{ tone, text: ar }],
          `${zone} ar ${dueOn}`,
        );
      }
    });
  const dueText = await helper('dueText');
  for (const [dueOn, tone, en, ar] of cases) {
    const enDue = dueText('en', '2026-12-14', dueOn) as {
      tone: string;
      text: unknown;
    };
    assert.equal(enDue.tone, tone);
    assert.equal(plain(enDue.text), en);
    const arDue = dueText('ar', '2026-12-14', dueOn) as {
      tone: string;
      text: unknown;
    };
    assert.equal(plain(arDue.text), ar);
  }
  // The API's today decides, not the item's own dates.
  const later = reviewBox(
    await renderBoard({
      review: ok(
        reviewData(
          [reviewItem(lessonOne, 'Arrays and loops', '2026-12-14')],
          '2026-12-15',
        ),
      ),
    }),
  );
  assert.deepEqual(badges(byClass(later, 'planner-review-item')), [
    { tone: 'warning', text: 'Overdue' },
  ]);
});

test('A26: the review step line, the steps line from the config, and the helpers keep the calendar dates', async () => {
  assert.deepEqual(reviewScheduleConfig.intervalsDays, [1, 3, 7, 14, 30]);
  for (const locale of ['en', 'ar'] as const) {
    const box = reviewBox(await renderBoard({ locale }));
    assert.ok(lines(box).includes(w[locale].steps), `${locale} steps line`);
    const steps = reviewBox(
      await renderBoard({
        locale,
        review: ok(
          reviewData([
            reviewItem(lessonOne, 'Arrays and loops', '2026-12-20', 1),
            reviewItem(lessonTwo, 'DOM', '2026-12-20', 10),
          ]),
        ),
      }),
    );
    const [one, ten] = allByClass(steps, 'planner-review-item');
    assert.ok(lines(one!).includes(w[locale].reviewStep1), `${locale} 1`);
    assert.ok(lines(ten!).includes(w[locale].reviewStep10), `${locale} 10`);
    const empty = reviewBox(
      await renderBoard({ locale, review: ok(reviewData([])) }),
    );
    assert.ok(!lines(empty).includes(w[locale].steps), 'not when empty');
  }
  // The helpers the copy tests pin still read calendar dates from their parts.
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

test('AC19 and A26: the UTC note follows the saved zone whatever process.env.TZ is; the due label never moves with it', async () => {
  for (const zone of ['UTC', 'Asia/Tokyo', 'America/Los_Angeles'])
    await inZone(zone, async () => {
      for (const locale of ['en', 'ar'] as const) {
        const cairoBox = reviewBox(await renderBoard({ locale }));
        assert.ok(!lines(cairoBox).includes(t[locale].utc), 'no UTC note');
        const first = allByClass(cairoBox, 'planner-review-item')[0]!;
        assert.deepEqual(badges(first), [
          { tone: 'warning', text: w[locale].overdue },
        ]);
        for (const timeZone of [null, 'Not/AZone']) {
          const box = reviewBox(await renderBoard({ locale, timeZone }));
          assert.deepEqual(
            badges(allByClass(box, 'planner-review-item')[0]!),
            [{ tone: 'warning', text: w[locale].overdue }],
            `${zone} ${locale} ${timeZone}`,
          );
          assert.ok(lines(box).includes(t[locale].utc), 'the UTC note');
        }
      }
    });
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
      assert.deepEqual(
        badges(first),
        [{ tone: 'warning', text: w[locale].overdue }],
        `${locale} ${timeZone}: the due label from the API's dates`,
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
      assert.doesNotMatch(box, /<button\b/, 'no review action');
      assert.ok(!lines(box).includes(w[locale].steps), 'no steps line');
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
    // #84c (A23): a week-plan day may say it counted for the streak, which
    // is server-checked (streak_days); "Streak" stays banned everywhere else.
    for (const status of [w[locale].counted, w[locale].grace])
      text = text.split(status).join('');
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

test('AC31 and A22: each of today, eta, plan, review, week and the week plan failed alone leaves the other five rendered', async () => {
  const parts = {
    today: (html: string) => hasClass(html, 'planner-today'),
    eta: (html: string) => hasClass(html, 'planner-eta-chip'),
    plan: (html: string) => hasClass(html, 'planner-plan-list'),
    review: (html: string) => hasClass(html, 'planner-review-list'),
    week: (html: string) => hasClass(html, 'planner-week-stats'),
    weekPlan: (html: string) => hasClass(html, 'planner-days'),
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
        'planner-week-plan-title',
      ])
        assert.ok(html.includes(`aria-labelledby="${id}"`), `${broken}: ${id}`);
      assert.equal(
        banners(html),
        ['plan', 'review', 'week', 'weekPlan'].includes(broken) ? 1 : 0,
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
  'F29',
  'F30',
  'PRD',
  'Quick Review',
  'مراجعة سريعة',
  'In 2 days',
  'بعد يومين',
  'Last Week',
  'الأسبوع الماضي',
  'Verified Tasks',
  'Mar 14',
  '2027',
  '1,240',
  '9 Days',
];
// #84c (A29): weekday names now come from Intl at run time, so the rendered
// text may hold them ("Tomorrow" and "Spaced" are spec text too); no source
// may spell one out.
const weekdayLiterals =
  /\b(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat)(?:day|urday|nesday|sday|rsday)?\b|(?:الأحد|الإثنين|الاثنين|الثلاثاء|الأربعاء|الخميس|الجمعة|السبت)(?![\u0621-\u064A])/;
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
  'week_plan',
  'daily_goal',
  'plannedMinutes',
  'suggestedMinutes',
  'focusMinutes',
  'lastReviewedOn',
  'configVersion',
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
    // #84c: every week plan kind and failure, and the due labels (none at
    // +2 days, whose text stays banned as a Figma sample).
    { weekPlan: ok(dailyGoalWeek()) },
    { weekPlan: ok(noPlanWeek()) },
    { weekPlan: failed('failed') },
    { weekPlan: failed('unauthenticated') },
    {
      review: ok(
        reviewData([
          reviewItem(lessonOne, 'Arrays and loops', '2026-12-15', 1),
          reviewItem(lessonTwo, 'DOM', '2026-12-17', 3, '2026-12-10'),
          reviewItem('lsn-three-x', 'CSS', '2027-03-14', 10, '2026-12-14'),
        ]),
      ),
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
      assert.doesNotMatch(text, /#\s?\d/, `${locale}: # followed by a digit`);
      assert.ok(
        !text.split(t[locale].estimate).join('').includes('XP'),
        `${locale}: XP only in the timer's estimate hint`,
      );
      for (const raw of rawKeys)
        assert.ok(!withoutHrefs(html).includes(raw), `${locale}: raw ${raw}`);
      assert.doesNotMatch(
        html,
        /IC\(|\{(?:n|w|window|pace|tasks|minutes|items|days|hours|date|title|weeks|remaining|h|m|focus|planned|d|step)\}/,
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
  // A29: no weekday literal in the copy or the board.
  for (const name of ['planner-copy.ts', 'planner-board.tsx'])
    assert.doesNotMatch(read(`./planner/${name}`), weekdayLiterals, name);
  const copy = read('./planner/planner-copy.ts');
  assert.match(copy, /new Intl\.PluralRules\('ar'\)/);
  assert.match(copy, /maximumFractionDigits:\s*1/);
  assert.match(copy, /resolveTimeZone\(/);
});

// --- AC 25, 26: stylesheet ------------------------------------------------------------

// A rule inside @container keeps its query apart from the viewport's, so
// a viewport width never matches it (see containerValue).
type Rule = {
  media: string | null;
  container: string | null;
  selectors: string[];
  decls: string[][];
};
function parseCss(source: string): Rule[] {
  const css = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules: Rule[] = [];
  const walk = (
    text: string,
    media: string | null,
    container: string | null = null,
  ) => {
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
        walk(body, media ? `${media} and ${query}` : query, container);
      } else if (prelude.startsWith('@container')) {
        const query = prelude.slice(10).trim();
        walk(body, media, container ? `${container} and ${query}` : query);
      } else if (!prelude.startsWith('@')) {
        rules.push({
          media,
          container,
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
/**
 * The value of `prop` from the last rule whose selector matches `match`, at
 * a viewport `width` and, for rules inside @container, a container width
 * (without one, no container rule applies).
 */
function valueWhere(
  match: RegExp,
  prop: string,
  width: number,
  containerWidth?: number,
) {
  let found: string | undefined;
  for (const rule of rules)
    if (
      rule.selectors.some((s) => match.test(s)) &&
      applies(rule.media, width) &&
      (rule.container === null ||
        (containerWidth !== undefined &&
          applies(rule.container, containerWidth)))
    )
      for (const [name, val] of rule.decls) if (name === prop) found = val;
  return found;
}
const exact = (selector: string) =>
  new RegExp(`^${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
const value = (selector: string, prop: string, width: number) =>
  valueWhere(exact(selector), prop, width);
/** As value, inside a container `containerWidth` wide (any viewport). */
const containerValue = (
  selector: string,
  prop: string,
  containerWidth: number,
) => valueWhere(exact(selector), prop, 1440, containerWidth);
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

// --- #84c Part B: week plan, spaced review (spec .abdy/jobs/84c A20 to A29) ---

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
  const before = process.env.NEXT_PUBLIC_API_URL;
  process.env.NEXT_PUBLIC_API_URL = 'http://api.test';
  try {
    return { result: await run(), calls };
  } finally {
    globalThis.fetch = realFetch;
    if (before === undefined) delete process.env.NEXT_PUBLIC_API_URL;
    else process.env.NEXT_PUBLIC_API_URL = before;
  }
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const problem = (status: number, code: string) =>
  json(status, { code, message: code, requestId: 'req-1' });
const reviewedItem = () =>
  reviewItemResponseSchema.parse({
    today: '2026-12-14',
    item: {
      lessonKey: lessonOne,
      step: 3,
      dueOn: '2026-12-21',
      lastReviewedOn: '2026-12-14',
    },
  });

test('A20: getWeek and getReviewSchedule are getRequest lines with the shared schemas; the writes use the study helper; no local schema', () => {
  const client = read('./api-client.ts');
  assert.match(
    client,
    /export const getWeek = \(\) =>\s*getRequest\('habits\/week', weekResponseSchema\);/,
  );
  assert.match(
    client,
    /export const getReviewSchedule = \(\) =>\s*getRequest\('habits\/review-schedule', reviewScheduleResponseSchema\);/,
  );
  assert.match(
    client,
    /export const getMilestones = \(\) =>\s*getRequest\('rewards\/milestones', milestonesResponseSchema\);/,
  );
  // getReviewQueue stays for the dashboard.
  assert.match(client, /export const getReviewQueue = \(\) =>/);
  for (const name of ['saveWeekPlan', 'saveReview']) {
    const at = client.search(
      new RegExp(`export (?:function|const) ${name}\\b`),
    );
    assert.ok(at >= 0, `${name} is exported`);
    const body = client.slice(at, client.indexOf('\n}\n', at) + 2);
    assert.match(body, /\bstudyRequest\(/, `${name} uses studyRequest`);
  }
  assert.doesNotMatch(
    client,
    /\b\w*(?:[Ww]eek|[Rr]eview[Ss]chedule|[Mm]ilestone)\w*Schema\s*=\s*z\./,
    'no local schema',
  );
  const imports = client.match(
    /^import \{([\s\S]*?)\} from '@elzero\/shared';/m,
  )?.[1];
  for (const name of [
    'weekResponseSchema',
    'reviewScheduleResponseSchema',
    'reviewItemResponseSchema',
    'milestonesResponseSchema',
  ])
    assert.match(imports ?? '', new RegExp(`\\b${name}\\b`), name);
});

for (const [name, path, body] of [
  ['getWeek', 'habits/week', () => weekPlanData()],
  ['getReviewSchedule', 'habits/review-schedule', () => reviewData()],
] as const)
  test(`A20: ${name} GETs /v1/${path} with only the bearer and maps every outcome`, async () => {
    const get = await exported<() => Promise<unknown>>('./api-client', name);
    const { result, calls } = await withFetch(
      () => json(200, body()),
      () => get(),
    );
    assert.deepEqual(result, { ok: true, data: body() });
    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.url, `http://api.test/v1/${path}`);
    assert.equal((calls[0]!.init.method ?? 'GET').toUpperCase(), 'GET');
    assert.equal(calls[0]!.init.body, undefined);
    const headers = new Headers(calls[0]!.init.headers);
    assert.equal(headers.get('authorization'), `Bearer ${sessionValue}`);
    for (const [response, error] of [
      [problem(401, 'unauthenticated'), 'unauthenticated'],
      [problem(503, 'service_unavailable'), 'unavailable'],
      [problem(500, 'internal_error'), 'failed'],
      [json(200, { ...body(), extra: 1 }), 'failed'],
    ] as const) {
      const { result: outcome } = await withFetch(
        () => response.clone(),
        () => get(),
      );
      assert.deepEqual(outcome, { ok: false, error }, error);
    }
  });

test('A20: saveWeekPlan PUTs the minutes and saveReview POSTs the action, with conflict, notFound and rateLimited kinds', async () => {
  const saveWeekPlan = await exported<(m: unknown) => Promise<unknown>>(
    './api-client',
    'saveWeekPlan',
  );
  const saveReview = await exported<
    (key: string, action: unknown) => Promise<unknown>
  >('./api-client', 'saveReview');
  const minutes = [30, 30, 0, 30, 30, 60, 60];
  const put = await withFetch(
    () => json(200, weekPlanData()),
    () => saveWeekPlan(minutes),
  );
  assert.deepEqual(put.result, { ok: true, data: weekPlanData() });
  assert.equal(put.calls.length, 1);
  assert.equal(put.calls[0]!.url, 'http://api.test/v1/habits/week-plan');
  assert.equal(put.calls[0]!.init.method, 'PUT');
  assert.deepEqual(JSON.parse(String(put.calls[0]!.init.body)), { minutes });
  const headers = new Headers(put.calls[0]!.init.headers);
  assert.equal(headers.get('authorization'), `Bearer ${sessionValue}`);
  assert.equal(headers.get('content-type'), 'application/json');
  const reset = await withFetch(
    () => json(200, weekPlanData({ plan: 'daily_goal' })),
    () => saveWeekPlan(null),
  );
  assert.deepEqual(JSON.parse(String(reset.calls[0]!.init.body)), {
    minutes: null,
  });
  const post = await withFetch(
    () => json(200, reviewedItem()),
    () => saveReview(lessonOne, { action: 'reviewed', step: 2 }),
  );
  assert.deepEqual(post.result, { ok: true, data: reviewedItem() });
  assert.equal(
    post.calls[0]!.url,
    `http://api.test/v1/habits/review-schedule/${lessonOne}`,
  );
  assert.equal(post.calls[0]!.init.method, 'POST');
  assert.deepEqual(JSON.parse(String(post.calls[0]!.init.body)), {
    action: 'reviewed',
    step: 2,
  });
  for (const [response, error] of [
    [problem(409, 'review_changed'), 'conflict'],
    [problem(404, 'review_not_flagged'), 'notFound'],
    [problem(429, 'rate_limited'), 'rateLimited'],
    [problem(400, 'invalid_request'), 'invalid'],
    [problem(401, 'unauthenticated'), 'unauthenticated'],
    [problem(503, 'service_unavailable'), 'unavailable'],
    [problem(500, 'internal_error'), 'failed'],
    [json(200, { today: '2026-12-14' }), 'failed'],
  ] as const) {
    const review = await withFetch(
      () => response.clone(),
      () =>
        saveReview(lessonOne, {
          action: 'reschedule',
          step: 1,
          dueOn: '2026-12-20',
        }),
    );
    assert.deepEqual(review.result, { ok: false, error }, `review ${error}`);
    const week = await withFetch(
      () => response.clone(),
      () => saveWeekPlan(minutes),
    );
    if (error !== 'failed' || response.status !== 200)
      assert.deepEqual(week.result, { ok: false, error }, `week ${error}`);
  }
});

test('A24 and A26: the server actions check their input before any request and return only the error kind', async () => {
  const mod = await load('./planner/actions');
  const saveWeekPlanAction = mod.saveWeekPlanAction as (
    m: unknown,
  ) => Promise<{ error: string | null }>;
  const saveReviewAction = mod.saveReviewAction as (
    key: unknown,
    action: unknown,
  ) => Promise<{ error: string | null }>;
  assert.equal(typeof saveWeekPlanAction, 'function');
  assert.equal(typeof saveReviewAction, 'function');
  const minutes = [60, 60, 0, 60, 60, 60, 60];
  const ok200 = await withFetch(
    () => json(200, weekPlanData()),
    () => saveWeekPlanAction(minutes),
  );
  assert.deepEqual(ok200.result, { error: null });
  assert.deepEqual(JSON.parse(String(ok200.calls[0]!.init.body)), { minutes });
  const toDaily = await withFetch(
    () => json(200, dailyGoalWeek()),
    () => saveWeekPlanAction(null),
  );
  assert.deepEqual(toDaily.result, { error: null });
  for (const bad of [
    [60, 60],
    [60, 60, 0, 60, 60, 60, 61],
    [60, 60, 0, 60, 60, 60, 485],
    [60, 60, -5, 60, 60, 60, 60],
    ['60', 60, 0, 60, 60, 60, 60],
    undefined,
  ]) {
    const { result, calls } = await withFetch(
      () => json(200, weekPlanData()),
      () => saveWeekPlanAction(bad),
    );
    assert.deepEqual(result, { error: 'invalid' }, JSON.stringify(bad));
    assert.equal(calls.length, 0, 'no request');
  }
  const limited = await withFetch(
    () => problem(429, 'rate_limited'),
    () => saveWeekPlanAction(minutes),
  );
  assert.deepEqual(limited.result, { error: 'rateLimited' });
  const reviewed = await withFetch(
    () => json(200, reviewedItem()),
    () => saveReviewAction(lessonOne, { action: 'reviewed', step: 2 }),
  );
  assert.deepEqual(reviewed.result, { error: null });
  for (const [response, error] of [
    [problem(409, 'review_changed'), 'conflict'],
    [problem(404, 'review_not_flagged'), 'notFound'],
  ] as const) {
    const { result } = await withFetch(
      () => response,
      () =>
        saveReviewAction(lessonOne, {
          action: 'reschedule',
          step: 0,
          dueOn: '2026-12-20',
        }),
    );
    assert.deepEqual(result, { error });
  }
  for (const [key, action] of [
    ['../escape', { action: 'reviewed', step: 0 }],
    ['Lsn-Upper', { action: 'reviewed', step: 0 }],
    [lessonOne, { action: 'reschedule', step: 0 }],
    [lessonOne, { action: 'reviewed', step: 11 }],
    [lessonOne, { action: 'reviewed', step: 0, userId: 'someone' }],
    [lessonOne, { action: 'remove' }],
    [7, { action: 'reviewed', step: 0 }],
  ] as const) {
    const { result, calls } = await withFetch(
      () => json(200, reviewedItem()),
      () => saveReviewAction(key, action),
    );
    assert.deepEqual(result, { error: 'invalid' }, JSON.stringify(action));
    assert.equal(calls.length, 0, 'no request');
  }
});

const weekPlanBox = (html: string) => labelled(html, 'planner-week-plan-title');
const dayTiles = (html: string) =>
  allByClass(byClass(weekPlanBox(html), 'planner-days'), 'planner-day');

test('A22: the week card head holds the calendar icon, the h2 and the Edit week plan toggle', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const box = weekPlanBox(await renderBoard({ locale }));
    assert.match(
      box,
      /^<section\b[^>]*class="[^"]*\bhabits-card\b[^"]*\bplanner-week-plan\b/,
    );
    const head = byClass(box, 'habits-card-head');
    assert.match(head, /<h2 id="planner-week-plan-title">/);
    assert.equal(
      flat(head.match(/<h2\b[^>]*>([\s\S]*?)<\/h2>/)?.[1] ?? ''),
      w[locale].title,
    );
    assert.ok(svgCount(head.split('<h2')[0]!) >= 1, 'the calendar icon');
    const toggle = buttons(head);
    assert.equal(toggle.length, 1, 'the toggle at the inline end');
    assert.equal(toggle[0]!.text, w[locale].edit);
    assert.match(toggle[0]!.attrs, /aria-expanded="false"/);
    assert.match(toggle[0]!.attrs, /aria-controls="planner-week-plan-form"/);
    assert.ok(head.indexOf('<h2') < head.indexOf('<button'));
    assert.ok(!textOf(box).includes('Rebalance'), 'never "Rebalance"');
  }
});

test('A22 and A23: seven tiles in API order, Sunday first, with Intl weekday names and the day in <bdi>', async () => {
  for (const zone of ['UTC', 'Pacific/Kiritimati', 'America/Los_Angeles'])
    await inZone(zone, async () => {
      for (const locale of ['en', 'ar'] as const) {
        const html = await renderBoard({ locale });
        const list = byClass(weekPlanBox(html), 'planner-days');
        assert.match(list, /^<ol\b/);
        const tiles = dayTiles(html);
        assert.equal(tiles.length, 7);
        for (const tile of tiles) assert.match(tile, /^<li\b/);
        const names = tiles.map((tile) => lines(tile)[0]);
        assert.deepEqual(
          names,
          locale === 'en'
            ? [
                'Sun 13',
                'Mon 14',
                'Tue 15',
                'Wed 16',
                'Thu 17',
                'Fri 18',
                'Sat 19',
              ]
            : [
                'الأحد ١٣',
                'الاثنين ١٤',
                'الثلاثاء ١٥',
                'الأربعاء ١٦',
                'الخميس ١٧',
                'الجمعة ١٨',
                'السبت ١٩',
              ],
          `${zone} ${locale}`,
        );
        for (const tile of tiles)
          assert.match(
            tile,
            locale === 'en' ? /<bdi>1\d<\/bdi>/ : /<bdi>١[٣-٩]<\/bdi>/,
          );
      }
    });
  const weekdayText = await helper('weekdayText');
  assert.equal(plain(weekdayText('en', '2026-12-13', 'long')), 'Sunday');
  assert.equal(plain(weekdayText('en', '2026-12-19', 'short')), 'Sat');
  assert.equal(plain(weekdayText('ar', '2026-12-14', 'long')), 'الاثنين');
  const copy = read('./planner/planner-copy.ts');
  assert.match(copy, /weekday:\s*(?:'short'|style|length|form)/);
  assert.match(copy, /timeZone:\s*'UTC'/);
});

test('A23: today, past and future tiles: minutes, carry-over, done items and the streak status, in both languages', async () => {
  const expected = {
    en: [
      ['Sun 13', '45/60 min', '2 done', w.en.counted],
      [
        'Mon 14',
        w.en.today,
        '20/63 min',
        'Includes 3 min carried over',
        '1 done',
        w.en.grace,
      ],
      ['Tue 15', 'Planned: 63 min', 'Includes 3 min carried over'],
      ['Wed 16', 'Planned: 0 min'],
      ['Thu 17', 'Planned: 63 min', 'Includes 3 min carried over'],
      ['Fri 18', 'Planned: 63 min', 'Includes 3 min carried over'],
      ['Sat 19', 'Planned: 63 min', 'Includes 3 min carried over'],
    ],
    ar: [
      ['الأحد ١٣', '٤٥/٦٠ د', 'مهمتان مكتملتان', w.ar.counted],
      [
        'الاثنين ١٤',
        w.ar.today,
        '٢٠/٦٣ د',
        'يشمل ٣ د مرحَّلة',
        'مهمة واحدة مكتملة',
        w.ar.grace,
      ],
      ['الثلاثاء ١٥', 'المخطط: ٦٣ د', 'يشمل ٣ د مرحَّلة'],
      ['الأربعاء ١٦', 'المخطط: ٠ د'],
      ['الخميس ١٧', 'المخطط: ٦٣ د', 'يشمل ٣ د مرحَّلة'],
      ['الجمعة ١٨', 'المخطط: ٦٣ د', 'يشمل ٣ د مرحَّلة'],
      ['السبت ١٩', 'المخطط: ٦٣ د', 'يشمل ٣ د مرحَّلة'],
    ],
  };
  for (const locale of ['en', 'ar'] as const) {
    const tiles = dayTiles(await renderBoard({ locale }));
    tiles.forEach((tile, i) =>
      assert.deepEqual(lines(tile), expected[locale][i], `${locale} ${i}`),
    );
    // Today: aria-current, the today class and visible text.
    assert.match(tiles[1]!, /^<li\b[^>]*aria-current="date"/);
    assert.ok(hasClass(tiles[1]!, 'planner-day-today'));
    for (const i of [0, 2, 3, 4, 5, 6]) {
      assert.doesNotMatch(tiles[i]!, /^<li\b[^>]*aria-current/);
      assert.ok(!hasClass(tiles[i]!, 'planner-day-today'));
    }
    // The counted check is an icon plus hidden text; grace is visible text.
    assert.match(
      tiles[0]!,
      new RegExp(`<span class="visually-hidden">${w[locale].counted}</span>`),
    );
    assert.ok(svgCount(tiles[0]!) >= 1, 'the check icon');
    assert.ok(svgCount(tiles[1]!) >= 1, 'the clock icon');
    assert.doesNotMatch(
      tiles[1]!,
      new RegExp(`visually-hidden">${w[locale].grace}`),
    );
    for (const i of [2, 3, 4, 5, 6]) assert.equal(svgCount(tiles[i]!), 0);
    // Numbers sit in <bdi>.
    assert.match(
      tiles[1]!,
      locale === 'en' ? /<bdi>20\/63<\/bdi>/ : /<bdi>٢٠\/٦٣<\/bdi>/,
    );
  }
  assert.equal(streakConfig.graceHours, 12);
});

test('A23: the notes under the list: the honesty line always, the daily-goal line, and one prompt instead of minute lines with no plan', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const plan = weekPlanBox(await renderBoard({ locale }));
    const after = (box: string) => lines(box.slice(box.indexOf('</ol>')));
    assert.deepEqual(after(plan).slice(0, 1), [w[locale].note]);
    assert.ok(!lines(plan).includes(w[locale].dailyGoal));
    assert.ok(!lines(plan).includes(w[locale].none));
    const daily = weekPlanBox(
      await renderBoard({ locale, weekPlan: ok(dailyGoalWeek()) }),
    );
    assert.ok(after(daily).includes(w[locale].note));
    assert.ok(after(daily).includes(w[locale].dailyGoal));
    assert.deepEqual(
      dayTiles(await renderBoard({ locale, weekPlan: ok(dailyGoalWeek()) }))
        .slice(2, 3)
        .map((tile) => lines(tile)[1]),
      [locale === 'en' ? 'Planned: 45 min' : 'المخطط: ٤٥ د'],
    );
    const noneHtml = await renderBoard({ locale, weekPlan: ok(noPlanWeek()) });
    const none = weekPlanBox(noneHtml);
    assert.ok(after(none).includes(w[locale].note));
    assert.equal(
      lines(none).filter((l) => l === w[locale].none).length,
      1,
      'one prompt',
    );
    const tiles = dayTiles(noneHtml);
    for (const tile of tiles)
      assert.ok(
        !lines(tile).some((l) =>
          /min|Planned|No plan|د$|المخطط|لا خطة/.test(l),
        ),
        `${locale}: no minute line with no plan`,
      );
    assert.deepEqual(lines(tiles[0]!), [
      locale === 'en' ? 'Sun 13' : 'الأحد ١٣',
      locale === 'en' ? '3 done' : '٣ مهام مكتملة',
      w[locale].counted,
    ]);
  }
});

test('A23: a null plan shows No plan and focus alone; no carry line when the suggestion is not above the plan', async () => {
  const mixed = weekPlanData({
    days: [
      weekPlanDay('2026-12-13', 7, null, null, 15, 0),
      weekPlanDay('2026-12-14', 1, null, null, 5, 0),
      weekPlanDay('2026-12-15', 2, null, null),
      weekPlanDay('2026-12-16', 3, 30, 30),
      weekPlanDay('2026-12-17', 4, 30, 30),
      weekPlanDay('2026-12-18', 5, 30, 30),
      weekPlanDay('2026-12-19', 6, 30, 30),
    ],
  });
  for (const locale of ['en', 'ar'] as const) {
    const tiles = dayTiles(await renderBoard({ locale, weekPlan: ok(mixed) }));
    assert.equal(lines(tiles[0]!)[1], locale === 'en' ? '15 min' : '١٥ د');
    assert.equal(lines(tiles[1]!)[2], locale === 'en' ? '5 min' : '٥ د');
    assert.equal(lines(tiles[2]!)[1], w[locale].noPlanDay);
    for (const tile of tiles.slice(3))
      assert.ok(
        !lines(tile).some((l) => /carried|مرحَّلة/.test(l)),
        'no carry line',
      );
  }
});

test('A23: doneText covers the Arabic plural forms and English', async () => {
  const doneText = await helper('doneText');
  const ar: Record<number, string> = {
    0: '٠ مهمة مكتملة',
    1: 'مهمة واحدة مكتملة',
    2: 'مهمتان مكتملتان',
    3: '٣ مهام مكتملة',
    11: '١١ مهمة مكتملة',
    100: '١٠٠ مهمة مكتملة',
  };
  for (const [n, text] of Object.entries(ar))
    assert.equal(plain(doneText('ar', Number(n))), text, `ar ${n}`);
  assert.equal(plain(doneText('en', 0)), '0 done');
  assert.equal(plain(doneText('en', 1)), '1 done');
  assert.equal(plain(doneText('en', 12)), '12 done');
});

test('A22 and A31: a failed week shows CardFailed with no tiles, toggle or form', async () => {
  for (const locale of ['en', 'ar'] as const)
    for (const error of ['failed', 'unavailable', 'unauthenticated']) {
      const html = await renderBoard({ locale, weekPlan: failed(error) });
      const box = weekPlanBox(html);
      assert.ok(!hasClass(box, 'planner-days'));
      assert.doesNotMatch(box, /<button\b|<form\b|<input\b/);
      assert.ok(!html.includes('planner-week-plan-form'));
      assert.match(box, /<h2 id="planner-week-plan-title">/);
      if (error === 'unauthenticated') {
        assert.equal(banners(box), 0);
        assert.ok(lines(box).includes(habitsText[locale].signIn));
      } else {
        assert.equal(banners(box), 1);
        assert.ok(textOf(box).includes(habitsText[locale].error));
      }
    }
});

test('A24: the closed form: seven labelled number fields in week order, prefilled, and its buttons', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const box = weekPlanBox(await renderBoard({ locale }));
    const form = byClass(box, 'planner-week-plan-form');
    assert.match(form, /^<form\b[^>]*\bid="planner-week-plan-form"/);
    assert.match(form, /^<form\b[^>]*\bhidden=""/, 'closed at first');
    const inputs = [...form.matchAll(/<input\b([^>]*)>/g)].map((m) => m[1]!);
    assert.equal(inputs.length, 7);
    const labelText = [
      ...form.matchAll(/<label\b[^>]*for="([^"]+)"[^>]*>([\s\S]*?)<\/label>/g),
    ].map((m) => ({ for: m[1]!, text: flat(m[2]!) }));
    assert.deepEqual(
      labelText.map((l) => l.text),
      locale === 'en'
        ? [
            'Sunday',
            'Monday',
            'Tuesday',
            'Wednesday',
            'Thursday',
            'Friday',
            'Saturday',
          ]
        : [
            'الأحد',
            'الاثنين',
            'الثلاثاء',
            'الأربعاء',
            'الخميس',
            'الجمعة',
            'السبت',
          ],
    );
    inputs.forEach((input, i) => {
      assert.equal(attr(input, 'type'), 'number');
      assert.equal(attr(input, 'inputMode'), 'numeric');
      assert.equal(attr(input, 'min'), '0');
      assert.equal(attr(input, 'max'), String(weekPlanConfig.maxDayMinutes));
      assert.equal(attr(input, 'step'), String(weekPlanConfig.minuteStep));
      assert.equal(attr(input, 'id'), labelText[i]!.for);
      // Week order Sunday first, from the ISO-ordered minutes.
      assert.equal(
        attr(input, 'value'),
        ['60', '60', '60', '0', '60', '60', '60'][i],
      );
    });
    assert.deepEqual(
      buttons(form).map((b) => b.text),
      [w[locale].save, w[locale].useDaily, w[locale].cancel],
    );
    assert.match(buttons(form)[0]!.attrs, /type="submit"/);
    for (const b of buttons(form).slice(1))
      assert.match(b.attrs, /type="button"/);
    // Without a week plan there is nothing to reset.
    for (const week of [dailyGoalWeek(), noPlanWeek()]) {
      const other = byClass(
        weekPlanBox(await renderBoard({ locale, weekPlan: ok(week) })),
        'planner-week-plan-form',
      );
      assert.deepEqual(
        buttons(other).map((b) => b.text),
        [w[locale].save, w[locale].cancel],
      );
    }
  }
  const daily = byClass(
    await renderBoard({ weekPlan: ok(dailyGoalWeek()) }),
    'planner-week-plan-form',
  );
  assert.deepEqual(
    [...daily.matchAll(/<input\b([^>]*)>/g)].map((m) => attr(m[1]!, 'value')),
    ['45', '45', '45', '45', '45', '45', '45'],
  );
  const none = byClass(
    await renderBoard({ weekPlan: ok(noPlanWeek()) }),
    'planner-week-plan-form',
  );
  assert.deepEqual(
    [...none.matchAll(/<input\b([^>]*)>/g)].map((m) => attr(m[1]!, 'value')),
    ['', '', '', '', '', '', ''],
  );
});

test('A24: the form helpers: values in week order, back to ISO order, and per-field checks that match weekPlanPutSchema', async () => {
  const weekPlanValues = await helper('weekPlanValues');
  const isoMinutes = await helper('isoMinutes');
  const weekPlanErrors = await helper('weekPlanErrors');
  assert.deepEqual(weekPlanValues(weekPlanData()), [
    '60',
    '60',
    '60',
    '0',
    '60',
    '60',
    '60',
  ]);
  assert.deepEqual(
    weekPlanValues(weekPlanData({ minutes: [5, 10, 15, 20, 25, 30, 35] })),
    ['35', '5', '10', '15', '20', '25', '30'],
  );
  assert.deepEqual(weekPlanValues(dailyGoalWeek()), Array(7).fill('45'));
  assert.deepEqual(weekPlanValues(noPlanWeek()), Array(7).fill(''));
  // A daily goal off the 5-minute step (any whole number from 5 to 480) is
  // rounded to the nearest step within 0..480, so Save works untouched.
  const goalWeek = (goal: number) =>
    weekPlanData({
      plan: 'daily_goal',
      minutes: null,
      days: dailyGoalWeek().days.map((day) => ({
        ...day,
        plannedMinutes: goal,
      })),
    });
  const goal42 = weekPlanValues(goalWeek(42));
  assert.deepEqual(goal42, Array(7).fill('40'));
  assert.deepEqual(weekPlanErrors(goal42), Array(7).fill(null));
  assert.deepEqual(weekPlanValues(goalWeek(43)), Array(7).fill('45'));
  assert.deepEqual(weekPlanValues(goalWeek(477)), Array(7).fill('475'));
  assert.deepEqual(weekPlanValues(goalWeek(479)), Array(7).fill('480'));
  for (let goal = 5; goal <= 480; goal++)
    assert.deepEqual(
      weekPlanErrors(weekPlanValues(goalWeek(goal))),
      Array(7).fill(null),
      `a ${goal}-minute goal prefills valid values`,
    );
  // Saved week minutes are kept exactly.
  assert.deepEqual(
    weekPlanValues(weekPlanData({ minutes: [480, 0, 5, 0, 0, 0, 0] })),
    ['0', '480', '0', '5', '0', '0', '0'],
  );
  // Week order Sunday..Saturday back to ISO Monday..Sunday; empty is 0.
  assert.deepEqual(
    isoMinutes(weekPlanData(), ['10', '20', '30', '', '50', '60', '70']),
    [20, 30, 0, 50, 60, 70, 10],
  );
  assert.deepEqual(
    weekPlanErrors(['0', '480', '', ' 15 ', '5', '60', '475']),
    Array(7).fill(null),
  );
  assert.deepEqual(
    weekPlanErrors(['-5', '485', '7', '2.5', 'abc', '60', '1e2']),
    ['invalid', 'invalid', 'invalid', 'invalid', 'invalid', null, 'invalid'],
  );
});

test('A24: the island toggles with aria-expanded, saves only on submit, refreshes and returns focus, and keeps the values on an error', () => {
  const form = read('./planner/week-plan-form.tsx');
  for (const needle of [
    'aria-expanded={open}',
    'aria-controls={formId}',
    'saveWeekPlanAction(',
    'router.refresh()',
    'toggleRef.current?.focus()',
    'onSubmit=',
    'weekPlanErrors(',
    'isoMinutes(',
    'aria-invalid',
    'aria-describedby',
    '<Banner',
    'saveWeekPlanAction(null)',
  ])
    assert.ok(form.includes(needle), needle);
  assert.match(form, /from 'next\/navigation'/);
  assert.match(form, /useRouter\(\)/);
  // No autosave: nothing calls the action from a change handler or effect.
  assert.doesNotMatch(form, /onChange=\{[^}]*saveWeekPlanAction/);
  assert.doesNotMatch(form, /useEffect\([\s\S]*?saveWeekPlanAction/);
  // The values are kept on an error: only success closes the form.
  const success = form.indexOf('router.refresh()');
  assert.ok(success >= 0);
  assert.match(form, /writeErrorText\(|rateLimited|unavailable/);
});

test('A26: each review item has the two actions; the date panel is closed, limited to today .. today + 90 and labelled', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const box = reviewBox(await renderBoard({ locale }));
    const items = allByClass(box, 'planner-review-item');
    items.forEach((item, i) => {
      const actions = byClass(item, 'planner-review-actions');
      const [mark, change, save] = buttons(actions);
      assert.ok(mark && change && save);
      assert.match(change.attrs, /aria-expanded="false"/);
      const controls = attr(change.attrs, 'aria-controls');
      assert.ok(controls, 'aria-controls');
      const panel = actions.match(
        new RegExp(`<div\\b[^>]*id="${controls}"[^>]*>`),
      )?.[0];
      assert.ok(panel, 'the controlled panel');
      assert.match(panel, /hidden=""/);
      const input = actions.match(/<input\b([^>]*)>/)?.[1] ?? '';
      assert.equal(attr(input, 'type'), 'date');
      assert.equal(attr(input, 'min'), '2026-12-14');
      assert.equal(attr(input, 'max'), '2027-03-14');
      // Overdue items start at today; others at their own date.
      assert.equal(attr(input, 'value'), '2026-12-14');
      const id = attr(input, 'id');
      assert.ok(id);
      assert.match(
        actions,
        new RegExp(
          `<label\\b[^>]*for="${id}"[^>]*>${w[locale].newDate}</label>`,
        ),
      );
      assert.ok(!actions.includes(lessonOne) && !actions.includes(lessonTwo));
      assert.equal(i < 2, true);
    });
    assert.equal(
      reviewScheduleConfig.rescheduleMaxDays,
      90,
      'today + 90 is 2027-03-14',
    );
  }
  const later = byClass(
    reviewBox(
      await renderBoard({
        review: ok(
          reviewData([
            reviewItem(lessonOne, 'Arrays and loops', '2026-12-20', 1),
          ]),
        ),
      }),
    ),
    'planner-review-actions',
  );
  assert.equal(
    attr(later.match(/<input\b([^>]*)>/)![1]!, 'value'),
    '2026-12-20',
  );
});

test('A26: the review island posts the item step, disables while pending, refreshes, and shows the 409 and 404 notices', () => {
  const island = read('./planner/review-actions.tsx');
  for (const needle of [
    'saveReviewAction(',
    "action: 'reviewed'",
    "action: 'reschedule'",
    'router.refresh()',
    'disabled={pending}',
    'aria-expanded={open}',
    "'conflict'",
    "'notFound'",
    '<Banner',
    'type="date"',
  ])
    assert.ok(island.includes(needle), needle);
  assert.match(island, /useTransition\(|useState\(/);
  for (const locale of ['en', 'ar'] as const) {
    const copy = read('./planner/planner-copy.ts');
    assert.ok(copy.includes(w[locale].changed), `${locale} 409 text`);
    assert.ok(copy.includes(w[locale].gone), `${locale} 404 text`);
  }
});

test('A26: what each review result does; a 404 notice goes to the card, since the item leaves the list', async () => {
  const reviewOutcome = await helper('reviewOutcome');
  for (const action of ['reviewed', 'reschedule'] as const) {
    assert.deepEqual(reviewOutcome(null, action), {
      cardGone: false,
      refresh: true,
      closePanel: true,
      focusToggle: action === 'reschedule',
    });
    assert.deepEqual(reviewOutcome('notFound', action), {
      cardGone: true,
      refresh: true,
      closePanel: false,
      focusToggle: false,
    });
    assert.deepEqual(reviewOutcome('conflict', action), {
      cardGone: false,
      refresh: true,
      closePanel: false,
      focusToggle: false,
    });
    for (const error of ['failed', 'rateLimited', 'unavailable'])
      assert.deepEqual(reviewOutcome(error, action), {
        cardGone: false,
        refresh: false,
        closePanel: false,
        focusToggle: false,
      });
  }
  // The island follows the outcome: the card's setter takes the 404 notice
  // (with the lesson's title) and the item keeps none of its own.
  const island = read('./planner/review-actions.tsx');
  assert.match(island, /reviewOutcome\(result\.error, action\.action\)/);
  assert.match(island, /if \(toCard\) setGone\(\{ title \}\);/);
  assert.match(island, /setNotice\(toCard \? null : result\.error\);/);
  assert.match(island, /if \(outcome\.refresh\) router\.refresh\(\);/);
  assert.match(island, /setGone\?\.\(null\);[\s\S]*saveReviewAction\(/);
});

test('A26: the card keeps one status region after its list, in every state, and shows the 404 notice there with the title', async () => {
  const mod = await load(`${DIR}review-actions`);
  const GoneNoticeLine = mod.GoneNoticeLine as React.FC<
    Record<string, unknown>
  >;
  assert.equal(typeof GoneNoticeLine, 'function');
  for (const locale of ['en', 'ar'] as const) {
    const states = [
      ok(reviewData()),
      ok(reviewData([reviewItem(lessonOne, 'Arrays and loops', '2026-12-13')])),
      ok(reviewData([])),
      failed('failed'),
    ];
    for (const review of states) {
      const box = reviewBox(await renderBoard({ locale, review }));
      const regions = allByClass(box, 'planner-review-status');
      assert.equal(regions.length, 1, `${locale}: one card-level region`);
      const region = regions[0]!;
      assert.match(
        region,
        /^<div class="planner-review-status" role="status">/,
      );
      // Empty until a 404, so nothing is read out on load.
      assert.equal(flat(region), '');
      // Outside every item, so a refresh that removes the item keeps it.
      for (const item of allByClass(box, 'planner-review-item'))
        assert.ok(!hasClass(item, 'planner-review-status'));
      if (review.ok && review.data.items.length > 0)
        assert.ok(
          box.indexOf('planner-review-status') >
            box.indexOf('planner-review-list'),
          'after the list',
        );
    }
    const line = wrap(
      createElement(GoneNoticeLine, { locale, title: 'Arrays and loops' }),
    );
    assert.equal(
      line,
      `<p class="hint"><bdi>Arrays and loops</bdi>: ${w[locale].gone}</p>`,
    );
  }
  // The board wraps the whole card body, list, empty and failed alike.
  const board = read('./planner/planner-board.tsx');
  assert.match(
    board,
    /<ReviewNotices locale=\{locale\}>\s*\{!review\.ok \? \(/,
  );
  // While empty the region is out of the card's grid (no extra gap) but
  // stays mounted, so the notice is announced when it appears.
  assert.equal(
    value('.planner-review-status:empty', 'position', 320),
    'absolute',
  );
  assert.equal(value('.planner-review-status', 'display', 320), undefined);
});

test('A26: after a new date is saved, focus goes back to the "Change date" toggle once it is enabled again', async () => {
  const island = read('./planner/review-actions.tsx');
  const toggle = island.match(
    /<button\s+ref=\{toggleRef\}[\s\S]*?aria-controls=\{panelId\}/,
  );
  assert.ok(toggle, 'the toggle carries the ref');
  // The toggle is disabled while the request runs ...
  assert.match(toggle[0], /disabled=\{pending\}/);
  // ... so the action only asks for focus, and an effect on pending moves it.
  assert.match(
    island,
    /if \(outcome\.focusToggle\) focusAfter\.current = true;/,
  );
  assert.match(
    island,
    /React\.useEffect\(\(\) => \{\s*focusWhenIdle\(pending, focusAfter, toggleRef\.current\);\s*\}, \[pending\]\);/,
  );
  const transition = island.slice(
    island.indexOf('startTransition(async'),
    island.indexOf('const hiddenTitle'),
  );
  assert.doesNotMatch(
    transition,
    /\.focus\(\)/,
    'no focus inside the transition',
  );

  // focusWhenIdle against a button that is disabled exactly while pending,
  // whose focus() does nothing when disabled, as in the browser.
  const focusWhenIdle = (await helper('focusWhenIdle')) as (
    pending: boolean,
    wanted: { current: boolean },
    target: { focus: () => void } | null,
  ) => boolean;
  const button = (pending: boolean) => {
    const state = { disabled: pending, focused: false };
    return {
      state,
      focus() {
        if (!state.disabled) state.focused = true;
      },
    };
  };
  const wanted = { current: false };
  // A save starts: pending; the action then asks for focus.
  const during = button(true);
  assert.equal(focusWhenIdle(true, wanted, during), false);
  wanted.current = true;
  assert.equal(focusWhenIdle(true, wanted, during), false, 'not while pending');
  assert.equal(during.state.focused, false);
  assert.equal(wanted.current, true, 'still wanted');
  // The transition ends: pending is false, the toggle is enabled, focus moves.
  const after = button(false);
  assert.equal(focusWhenIdle(false, wanted, after), true);
  assert.equal(after.state.focused, true, 'the enabled toggle has focus');
  assert.equal(wanted.current, false, 'once per save');
  // A later render with pending false does not take focus again.
  const later = button(false);
  assert.equal(focusWhenIdle(false, wanted, later), false);
  assert.equal(later.state.focused, false);
  // Marking reviewed, or an error, never asks for focus (reviewOutcome).
  const reviewOutcome = (await helper('reviewOutcome')) as (
    error: string | null,
    action: string,
  ) => { focusToggle: boolean };
  assert.equal(reviewOutcome(null, 'reschedule').focusToggle, true);
  assert.equal(reviewOutcome(null, 'reviewed').focusToggle, false);
  assert.equal(reviewOutcome('conflict', 'reschedule').focusToggle, false);
});

test('A25: the weekly key is gone from both languages of the copy', () => {
  const copy = read('./planner/planner-copy.ts');
  assert.doesNotMatch(copy, /^\s*weekly:/m);
  for (const locale of ['en', 'ar'] as const)
    assert.ok(!copy.includes(t[locale].weekly), `${locale} weekly text`);
});

test('A24 and A26: the write errors keep the timer texts; the review notices name what happened', async () => {
  const writeErrorText = await helper('writeErrorText');
  const reviewNoticeText = await helper('reviewNoticeText');
  for (const locale of ['en', 'ar'] as const) {
    assert.equal(
      plain(writeErrorText(locale, 'rateLimited')),
      w[locale].rateLimited,
    );
    assert.equal(
      plain(writeErrorText(locale, 'unavailable')),
      w[locale].unavailable,
    );
    for (const error of ['failed', 'invalid', 'unauthenticated'])
      assert.equal(plain(writeErrorText(locale, error)), w[locale].failed);
    assert.equal(
      plain(reviewNoticeText(locale, 'conflict')),
      w[locale].changed,
    );
    assert.equal(plain(reviewNoticeText(locale, 'notFound')), w[locale].gone);
    assert.equal(plain(reviewNoticeText(locale, 'failed')), w[locale].failed);
  }
  const view = read('./planner/planner-view.tsx');
  for (const text of [
    w.en.failed,
    w.en.rateLimited,
    w.ar.failed,
    w.ar.rateLimited,
  ])
    assert.ok(view.includes(text), 'the same texts as the timer');
});

/**
 * The week plan card's content box at a viewport width, worked out from the
 * stylesheet: the shell (the canvas frame's margin and border, the canvas
 * padding and, from 921px, the sidebar and the canvas's scrollbar gutter),
 * main's min(100% - 2rem, 72rem), the planner layout's side column from
 * 1100px and the card's padding and border.
 */
function weekCardWidth(viewport: number, expanded: boolean) {
  const lead = (text: string | undefined) => {
    const length = (text ?? '').split(' ')[0]!;
    return px(length);
  };
  const phone = viewport <= 920;
  const frameBorder = lead(value('.academy-canvas-frame', 'border', viewport));
  const frameMargin = phone
    ? 2 * px(value('.academy-canvas-frame', 'margin', viewport)!.split(' ')[1]!)
    : px(value('.academy-canvas-frame', 'margin-inline-end', viewport)!);
  const canvasPadding = px(value('.academy-canvas', 'padding', viewport)!);
  // On phones the canvas does not scroll (overflow visible), so no gutter.
  assert.equal(
    value('.academy-canvas', 'overflow', viewport),
    phone ? 'visible' : undefined,
  );
  if (!phone)
    assert.equal(value('.academy-canvas', 'overflow-y', viewport), 'auto');
  assert.equal(
    value('.academy-canvas', 'scrollbar-gutter', viewport),
    'stable',
  );
  const gutter = phone
    ? 0
    : px(value('.academy-canvas::-webkit-scrollbar', 'width', viewport)!);
  // From 921px the sidebar sits beside the canvas; below it is a drawer.
  const sidebar = phone
    ? 0
    : px(
        value(
          expanded ? '.is-expanded .academy-sidebar' : '.academy-sidebar',
          'width',
          viewport,
        )!,
      );
  const canvas =
    viewport -
    sidebar -
    frameMargin -
    2 * frameBorder -
    2 * canvasPadding -
    gutter;
  const mainWidth = /^min\(100% - ([\d.]+rem), ([\d.]+rem)\)$/.exec(
    value('main', 'width', viewport) ?? '',
  );
  assert.ok(mainWidth, 'main is min(100% - 2rem, 72rem)');
  const main = Math.min(canvas - px(mainWidth[1]!), px(mainWidth[2]!));
  const columns = squash(
    value('.planner-layout', 'grid-template-columns', viewport),
  );
  let column = main;
  if (columns !== 'minmax(0,1fr)') {
    const side = /^minmax\(0,1fr\)minmax\(0,([\d.]+rem)\)$/.exec(columns ?? '');
    assert.ok(side, `planner layout ${columns}`);
    column =
      main - px(value('.planner-layout', 'gap', viewport)!) - px(side[1]!);
  }
  const padding = px(value('.planner-page .habits-card', 'padding', viewport)!);
  const border = lead(value('.planner-page .habits-card', 'border', viewport));
  return column - 2 * padding - 2 * border;
}
const gridColumns = (template: string | undefined) => {
  const text = squash(template);
  if (text === 'minmax(0,1fr)') return 1;
  const repeat = /^repeat\((\d+),minmax\(0,1fr\)\)$/.exec(text ?? '');
  assert.ok(repeat, `columns ${text}`);
  return Number(repeat[1]);
};

test('A22 and A28: the days grid follows the card: 1 column on phones, 4 on tablets, 2 or 4 in the two-column desktop layout, tiles at least about 119px; the tiles wrap and today uses the accent surface', () => {
  // The card is the container, so the tiles follow the card's width, not the
  // viewport's: in the two-column desktop layout the card is narrower.
  assert.equal(
    value('.planner-week-plan', 'container-type', 320),
    'inline-size',
  );
  // The card's content box at real viewports and sidebar states.
  const cases: [number, boolean, number, number][] = [
    // viewport, sidebar expanded, card content width, columns
    [320, false, 200, 1],
    [390, false, 270, 1],
    [400, false, 280, 2],
    [720, false, 600, 4],
    [768, false, 648, 4],
    [839, false, 719, 4],
    [1024, false, 832, 4],
    [1024, true, 664, 4],
    [1100, false, 448, 2],
    [1100, true, 280, 2],
    [1280, false, 628, 4],
    [1280, true, 460, 2],
    [1440, false, 646, 4],
    [1440, true, 620, 4],
    [1920, false, 646, 4],
    [1920, true, 646, 4],
  ];
  const gap = px(value('.planner-days', 'gap', 320)!);
  for (const [viewport, expanded, card, columns] of cases) {
    const where = `${viewport}px, sidebar ${expanded ? 'expanded' : 'collapsed'}`;
    const width = weekCardWidth(viewport, expanded);
    assert.equal(width, card, `${where}: card content width`);
    const count = gridColumns(
      valueWhere(
        exact('.planner-days'),
        'grid-template-columns',
        viewport,
        width,
      ),
    );
    assert.equal(count, columns, `${where}: columns`);
    if (count > 1) {
      const tile = (width - (count - 1) * gap) / count;
      assert.ok(tile >= 119, `${where}: ${tile.toFixed(1)}px tiles`);
    }
  }
  // The thresholds themselves: 2 columns from a 17.5rem card, 4 from 32rem.
  for (const [width, columns] of [
    [279, 1],
    [280, 2],
    [511, 2],
    [512, 4],
  ] as const)
    assert.equal(
      gridColumns(
        containerValue('.planner-days', 'grid-template-columns', width),
      ),
      columns,
      `${width}px card`,
    );
  // No viewport query sets the columns any more.
  for (const width of [320, 720, 1440])
    assert.equal(
      squash(value('.planner-days', 'grid-template-columns', width)),
      'minmax(0,1fr)',
      `${width}px viewport alone`,
    );
  assert.equal(value('.planner-days', 'display', 320), 'grid');
  assert.equal(value('.planner-days', 'list-style', 320), 'none');
  assert.equal(value('.planner-day', 'min-inline-size', 320), '0');
  assert.equal(value('.planner-day', 'overflow-wrap', 320), 'anywhere');
  assert.equal(
    value('.planner-day-today', 'background', 320),
    'var(--accent-soft)',
  );
  assert.match(
    value('.planner-day-today', 'border-color', 320) ?? '',
    /var\(--accent\)/,
  );
  // The form fields are 44px tall at 920px and below, like the buttons.
  assert.ok(
    plannerRules.some(
      (rule) =>
        applies(rule.media, 920) &&
        rule.selectors.some((s) =>
          /planner-week-plan-form input|planner-review-actions input/.test(s),
        ) &&
        rule.decls.some(([p, v]) => p === 'min-block-size' && px(v!) >= 44),
    ),
    'fields at 920px',
  );
  assert.ok(
    plannerRules.some(
      (rule) =>
        rule.selectors.some((s) =>
          /\.planner-page input:focus-visible/.test(s),
        ) &&
        rule.decls.some(
          ([p, v]) => p === 'outline' && /^3px solid var\(--focus\)$/.test(v!),
        ),
    ),
    'the 3px focus ring on the fields',
  );
});

// WCAG relative luminance and contrast of two #rrggbb colours.
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrastOf = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

// A small cascade for one element: its tag, classes and attributes, inside
// its ancestors (outermost first). It handles compound selectors of a tag,
// classes, attributes and :root joined by descendant or child combinators;
// any other selector (pseudo-classes, sibling combinators) does not match.
type El = { tag: string; classes: string[]; attrs?: Record<string, string> };
const compoundPart =
  /^(\*|[a-z][a-z0-9-]*)?((?:\.[\w-]+|\[[\w-]+(?:=(?:'[^']*'|[\w-]+))?\]|:root)*)$/;
function parseCompound(text: string) {
  const match = compoundPart.exec(text);
  if (!match) return null;
  const tag = match[1] && match[1] !== '*' ? match[1] : null;
  const parts = [
    ...match[2]!.matchAll(
      /\.([\w-]+)|\[([\w-]+)(?:=(?:'([^']*)'|([\w-]+)))?\]|(:root)/g,
    ),
  ];
  return {
    tag,
    classes: parts.filter((p) => p[1]).map((p) => p[1]!),
    attrs: parts
      .filter((p) => p[2])
      .map((p) => [p[2]!, p[3] ?? p[4] ?? null] as const),
    root: parts.some((p) => p[5]),
  };
}
function parseSelector(selector: string) {
  const tokens = selector
    .replace(/\s*>\s*/g, ' > ')
    .trim()
    .split(/\s+/);
  const steps: {
    compound: NonNullable<ReturnType<typeof parseCompound>>;
    child: boolean;
  }[] = [];
  let child = false;
  for (const token of tokens) {
    if (token === '>') {
      child = true;
      continue;
    }
    const compound = parseCompound(token);
    if (!compound) return null;
    steps.push({ compound, child });
    child = false;
  }
  return steps;
}
const matchesCompound = (
  compound: NonNullable<ReturnType<typeof parseCompound>>,
  el: El,
  isRoot: boolean,
) =>
  (compound.tag === null || compound.tag === el.tag) &&
  (!compound.root || isRoot) &&
  compound.classes.every((c) => el.classes.includes(c)) &&
  compound.attrs.every(
    ([name, val]) =>
      el.attrs?.[name] !== undefined &&
      (val === null || el.attrs[name] === val),
  );
function matchesSelector(selector: string, chain: El[]) {
  const steps = parseSelector(selector);
  if (!steps) return false;
  const at = (step: number, index: number): boolean => {
    if (!matchesCompound(steps[step]!.compound, chain[index]!, index === 0))
      return false;
    if (step === 0) return true;
    if (steps[step]!.child) return index > 0 && at(step - 1, index - 1);
    for (let up = index - 1; up >= 0; up -= 1)
      if (at(step - 1, up)) return true;
    return false;
  };
  return at(steps.length - 1, chain.length - 1);
}
const specificity = (selector: string) => {
  const steps = parseSelector(selector)!;
  let classes = 0;
  let tags = 0;
  for (const { compound } of steps) {
    classes +=
      compound.classes.length + compound.attrs.length + (compound.root ? 1 : 0);
    if (compound.tag) tags += 1;
  }
  return classes * 100 + tags;
};
/**
 * The value of `prop` that applies to the last element of `chain` at a
 * viewport `width`: among the rules that match it, the highest specificity
 * wins and, at equal specificity, the later rule; nothing matching means the
 * parent's value (colour inherits). Rules inside @container are left out (an
 * assertion in the test checks they set no colour).
 */
function cascaded(
  chain: El[],
  prop: string,
  width: number,
): string | undefined {
  let best: { weight: number; order: number; value: string } | undefined;
  rules.forEach((rule, order) => {
    if (rule.container !== null || !applies(rule.media, width)) return;
    const matching = rule.selectors.filter((s) => matchesSelector(s, chain));
    if (matching.length === 0) return;
    const weight = Math.max(...matching.map(specificity));
    for (const [name, val] of rule.decls) {
      if (name !== prop) continue;
      const important = /!important$/.test(val!);
      const w = weight + (important ? 1e6 : 0);
      if (
        !best ||
        w > best.weight ||
        (w === best.weight && order >= best.order)
      )
        best = { weight: w, order, value: val!.replace(/\s*!important$/, '') };
    }
  });
  if (best) return best.value;
  return chain.length > 1
    ? cascaded(chain.slice(0, -1), prop, width)
    : undefined;
}
// Today's tile in the planner page, as the board renders it in the shell.
const todayTile = (theme: 'light' | 'dark'): El[] => [
  { tag: 'html', classes: [], attrs: { lang: 'en', 'data-theme': theme } },
  { tag: 'body', classes: [] },
  { tag: 'div', classes: ['academy-shell'] },
  { tag: 'div', classes: ['academy-body'] },
  { tag: 'div', classes: ['academy-canvas-frame'] },
  { tag: 'div', classes: ['academy-canvas'] },
  { tag: 'main', classes: [], attrs: { id: 'main', tabindex: '-1' } },
  { tag: 'section', classes: ['page-content', 'planner-page'] },
  { tag: 'div', classes: ['planner-layout'] },
  { tag: 'div', classes: ['planner-main'] },
  {
    tag: 'section',
    classes: [
      'ui-card',
      'ui-card-outlined',
      'habits-card',
      'planner-week-plan',
    ],
  },
  { tag: 'ol', classes: ['planner-days'] },
  {
    tag: 'li',
    classes: ['planner-day', 'planner-day-today'],
    attrs: { 'aria-current': 'date' },
  },
];

test('A28: the cascade helper picks the winner by specificity, then source order', () => {
  // Checked against the rules it has to rank on today's tile.
  assert.equal(specificity('.planner-day p'), 101);
  assert.equal(specificity('.planner-day-today p'), 101);
  assert.equal(specificity('.planner-day .planner-day-name'), 200);
  assert.equal(specificity(':root'), 100);
  assert.equal(specificity("html[data-theme='dark']"), 101);
  const p: El = { tag: 'p', classes: ['planner-day-done'] };
  const chain = [...todayTile('dark'), p];
  assert.ok(matchesSelector('.planner-day p', chain));
  assert.ok(matchesSelector('.planner-day-today p', chain));
  assert.ok(matchesSelector('.planner-days > .planner-day p', chain));
  assert.ok(!matchesSelector('.planner-days > p', chain));
  assert.ok(!matchesSelector('.planner-day:hover p', chain));
  assert.ok(!matchesSelector('.planner-day + .planner-day p', chain));
  // Every selector of a rule that styles a tile is one the helper reads.
  for (const rule of rules)
    for (const selector of rule.selectors)
      if (/\.planner-day\b|\.planner-day-/.test(selector))
        assert.ok(
          parseSelector(selector) !== null ||
            /:(?:hover|focus|active)/.test(selector),
          `readable selector ${selector}`,
        );
  // No @container rule sets a colour (cascaded leaves them out).
  for (const rule of rules)
    if (rule.container !== null)
      for (const [name] of rule.decls)
        assert.doesNotMatch(
          name!,
          /color|background/,
          rule.selectors.join(', '),
        );
});

test("A28: the text on today's tile is at least 4.5:1 on the accent surface in both themes", () => {
  const themes = {
    light: ':root',
    dark: "html[data-theme='dark']",
  } as const;
  const token = (theme: keyof typeof themes, ref: string | undefined) => {
    const name = /^var\((--[\w-]+)\)$/.exec(ref ?? '')?.[1];
    assert.ok(name, `a token, not ${ref}`);
    const hex = value(themes[theme], name, 1440);
    assert.match(hex ?? '', /^#[0-9a-f]{6}$/i, `${theme} ${name}`);
    return hex!;
  };
  // Each <p> the board can put on today's tile (planner-board.tsx DayTile).
  const board = read('./planner/planner-board.tsx');
  const texts = [
    'planner-day-name',
    'planner-day-minutes',
    'planner-day-carry',
    'planner-day-done',
    'planner-day-streak',
  ];
  for (const name of texts)
    assert.match(board, new RegExp(`<p className="${name}">`), name);
  for (const theme of ['light', 'dark'] as const)
    for (const width of [320, 720, 1440]) {
      const tile = todayTile(theme);
      const background = cascaded(tile, 'background', width);
      assert.equal(background, 'var(--accent-soft)', `${theme} ${width}px`);
      for (const name of texts) {
        const where = `${theme} ${width}px .${name}`;
        const color = cascaded(
          [...tile, { tag: 'p', classes: [name] }],
          'color',
          width,
        );
        // The rule's cascade, not its selector alone: --text wins.
        assert.equal(color, 'var(--text)', where);
        const ratio = contrastOf(token(theme, color), token(theme, background));
        assert.ok(ratio >= 4.5, `${where}: ${ratio.toFixed(2)}:1`);
      }
    }
  // The reason for the rule: --muted on --accent-soft is below 4.5:1 in the
  // dark theme, and on any other day's tile the secondary lines stay muted.
  assert.ok(
    contrastOf(
      token('dark', 'var(--muted)'),
      token('dark', 'var(--accent-soft)'),
    ) < 4.5,
    'the reason for the rule',
  );
  const otherDay = todayTile('dark').slice(0, -1);
  otherDay.push({ tag: 'li', classes: ['planner-day'] });
  assert.equal(
    cascaded(
      [...otherDay, { tag: 'p', classes: ['planner-day-done'] }],
      'color',
      1440,
    ),
    'var(--muted)',
  );
  assert.equal(
    cascaded(
      [...otherDay, { tag: 'p', classes: ['planner-day-name'] }],
      'color',
      1440,
    ),
    'var(--text)',
  );
});
