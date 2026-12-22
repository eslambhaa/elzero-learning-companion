import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Module from 'node:module';
import { fileURLToPath } from 'node:url';
import * as React from 'react';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import {
  communityConfig,
  type PlanResponse,
  type ProgressResponse,
  type ReviewQueueResponse,
  type StudyTodayResponse,
  type WeeklySummaryResponse,
} from '@elzero/shared';
import { habitsText } from './habits-view';
import { plannerStatus } from './planner-timer';

// #82a (dashboard) AC 1-28, 30-32. Contract: .abdy/jobs/82/tests.md.
//
// apps/web/app/dashboard/dashboard-view.tsx (server module, no 'use client')
// exports:
// - DashboardView({ locale, plan, review, week, progress, today, timeZone,
//   hero, notifications }): plan/review/week/progress are the getPlan(),
//   getReviewQueue(), getWeeklySummary() and getProgress() results, today the
//   getStudyToday() result, timeZone the saved time zone or null, hero
//   { stageKnown, firstLessonKey } resolved on the server for plan items[0]
//   (stageKnown: stageSummary knows the key; firstLessonKey: firstLessonKey()
//   or null), and notifications the <NotificationsCard /> element built by the
//   page. It renders ReleaseHistoryDialog and MilestoneCelebration itself.
// - DashboardSignedOut({ locale }).
// Class names the tests read: dashboard-page (the page section),
// dashboard-grid (the card grid) and dashboard-hero (the hero section, in
// every state). Each card other than the hero is an element with
// aria-labelledby pointing at its h2. Text checks use the #80 normalisation.

// --- Harness -----------------------------------------------------------------

// The .tsx files run as CommonJS under tsx with classic JSX, so provide React
// globally and resolve @elzero/ui (exports has only an "import" condition) to
// its built entry, as notifications.test.ts does.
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

type Mod = Record<string, unknown>;
// Modules that do not exist yet are loaded lazily, so each test fails on its own.
const load = (path: string) => import(path) as Promise<Mod>;
async function component(path: string, name: string) {
  const mod = await load(path);
  assert.equal(typeof mod[name], 'function', `${path} exports ${name}`);
  return mod[name] as React.FC<Record<string, unknown>>;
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
    .replace(/\s*–\s*/g, '–')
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
/** The first element carrying the whole class name `name`. */
function byClass(html: string, name: string): string {
  const match = new RegExp(
    `<[a-zA-Z][\\w-]*\\b[^>]*\\bclass="(?:[^"]*\\s)?${name}(?:\\s[^"]*)?"`,
  ).exec(html);
  assert.ok(match, `no .${name}`);
  return outer(html, match.index);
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
const links = (html: string) =>
  [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map((m) => ({
    href: m[1]!.match(/href="([^"]*)"/)?.[1] ?? '',
    inner: m[2]!,
    text: textOf(m[2]!),
  }));
const linkTo = (html: string, text: string) =>
  links(html).find((entry) => entry.text === text);
const attr = (attrs: string, name: string) =>
  attrs.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1];
const progressbars = (html: string) =>
  [...html.matchAll(/<div\b([^>]*\brole="progressbar"[^>]*)>/g)].map((m) => ({
    at: m.index,
    attrs: m[1]!,
    ring: /\bui-progress-ring\b/.test(m[1]!),
  }));
const rows = (html: string) =>
  [...html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((m) => m[1]!);
const headings = (html: string) =>
  [
    ...html
      .replace(/<dialog\b[\s\S]*?<\/dialog>/g, '')
      .matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/g),
  ]
    .filter((m) => m[1] === '1' || m[1] === '2')
    .map((m) => `h${m[1]} ${textOf(m[2]!)}`);
// The release history dialog is unchanged by #82 and out of these checks.
const withoutDialog = (html: string) =>
  html.replace(/<dialog\b[\s\S]*?<\/dialog>/g, '');

// --- Fixtures ----------------------------------------------------------------

const ok = <T>(data: T) => ({ ok: true as const, data });
const failed = (error: string) => ({ ok: false as const, error });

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
    { key: 'reactjs', minutes: 20, tasks: 1, titleEn: 'React', titleAr: null },
  ],
});
const reviewData = (): ReviewQueueResponse => ({
  items: [
    {
      lessonKey: 'html.lesson-01',
      title: 'Review A',
      updatedAt: '2026-03-01T20:30:00.000Z',
    },
    {
      lessonKey: 'html.lesson-02',
      title: 'Review B',
      updatedAt: '2026-02-20T10:00:00.000Z',
    },
    {
      lessonKey: 'css.lesson-03',
      title: 'Review C',
      updatedAt: '2026-02-10T10:00:00.000Z',
    },
    {
      lessonKey: 'css.lesson-04',
      title: 'Review D',
      updatedAt: '2026-02-01T10:00:00.000Z',
    },
  ],
});
const weekData = (
  extra: Partial<WeeklySummaryResponse> = {},
): WeeklySummaryResponse => ({
  completedItems: 5,
  timerMinutes: 120,
  streak: { current: 4, longest: 6 },
  evidence: { selfReport: 2, githubUrl: 1 },
  from: '2026-12-07T00:00:00.000Z',
  to: '2026-12-14T00:00:00.000Z',
  returning: false,
  ...extra,
});
type Breakdown = NonNullable<ProgressResponse['completion']['core']>;
const breakdown = (
  completed: number,
  required: number,
  percent: number | null,
): Breakdown => ({
  completed,
  required,
  percent,
  lessons: { completed, required },
  assignments: { completed: 0, required: 0 },
  quizzes: { completed: 0, required: 0 },
});
const progressData = (
  extra: {
    core?: Breakdown | null;
    full?: Breakdown;
    version?: { label: string } | null;
    unclassified?: number;
  } = {},
): ProgressResponse => ({
  version: 'version' in extra ? extra.version! : { label: '2026.1' },
  completion: {
    core: 'core' in extra ? extra.core! : breakdown(30, 120, 25),
    full: extra.full ?? breakdown(40, 200, 20),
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
  unclassifiedStageCount: extra.unclassified ?? 0,
});
const todayData = (
  extra: Partial<StudyTodayResponse> = {},
): StudyTodayResponse => ({
  date: '2026-12-14',
  timeZone: 'Africa/Cairo',
  minutes: 20,
  tasks: 1,
  minutesGoal: 60,
  tasksGoal: 2,
  dayFraction: 0.5,
  session: null,
  ...extra,
});
const pausedSession = {
  id: '00000000-0000-4000-8000-000000000001',
  state: 'paused' as const,
  startedAt: '2026-12-14T08:00:00.000Z',
  endedAt: null,
  accumulatedSeconds: 600,
  runningSince: null,
};
const notices = createElement(
  'section',
  { 'aria-labelledby': 'probe-notices', 'data-probe': 'notifications' },
  createElement('h2', { id: 'probe-notices' }, 'Notifications'),
);

type Props = Record<string, unknown>;
const baseProps = (): Props => ({
  locale: 'en',
  plan: ok(planData()),
  review: ok(reviewData()),
  week: ok(weekData()),
  progress: ok(progressData()),
  today: ok(todayData()),
  timeZone: 'Asia/Tokyo',
  hero: { stageKnown: true, firstLessonKey: 'javascript.lesson-001' },
  notifications: notices,
  // #82c: no weekly challenge, so every 82a assertion holds for the hidden card.
  challenges: ok({ challenges: [] }),
});
async function render(extra: Props = {}) {
  const View = await component('./dashboard/dashboard-view', 'DashboardView');
  return wrap(createElement(View, { ...baseProps(), ...extra } as never));
}
const hero = (html: string) => byClass(html, 'dashboard-hero');
const GOAL = 'Daily goal';
const PROGRESS = 'Track progress: Core and Full';
const NEXT = 'Next up';

// --- AC1-AC3: header and release banner ------------------------------------

test('AC1: own header with the eyebrow and a greeting h1; no name, no tablist', async () => {
  const html = await render();
  assert.match(
    html,
    /<section\b[^>]*\bclass="(?=[^"]*\bpage-content\b)(?=[^"]*\bdashboard-page\b)[^"]*"/,
  );
  const h1s = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/g)];
  assert.equal(h1s.length, 1, 'one h1');
  assert.equal(textOf(h1s[0]![1]!), 'Welcome — ready for your next step?');
  const eyebrow = html.indexOf('Daily learning hub');
  assert.ok(eyebrow >= 0 && eyebrow < h1s[0]!.index, 'eyebrow before the h1');
  assert.doesNotMatch(html, /role="tab(list)?"/);
  assert.doesNotMatch(textOf(html), /Eslam|إسلام|Overview|نظرة عامة/);
});

test('AC1 and Q2: the returning greeting in both languages', async () => {
  const back = await render({ week: ok(weekData({ returning: true })) });
  assert.match(textOf(back), /Welcome back — ready for your next step\?/);
  const arNew = textOf(await render({ locale: 'ar' }));
  assert.match(arNew, /لوحة التحكم اليومية/);
  assert.match(arNew, /أهلًا بك — جاهز لخطوتك التالية؟/);
  const arBack = textOf(
    await render({ locale: 'ar', week: ok(weekData({ returning: true })) }),
  );
  assert.match(arBack, /أهلًا بعودتك — جاهز لخطوتك التالية؟/);
  // A failed weekly summary is not a returning learner.
  const noWeek = textOf(await render({ week: failed('unavailable') }));
  assert.match(noWeek, /Welcome — ready/);
  assert.doesNotMatch(noWeek, /Welcome back —/);
});

test('AC2: the release banner sits under the header with the label in <bdi> and the history trigger', async () => {
  const html = await render();
  const text = textOf(withoutDialog(html));
  assert.match(
    text,
    /Current content release: 2026\.1\. Viewing history does not change your progress\./,
  );
  assert.match(html, /Current content release: <bdi\b[^>]*>2026\.1<\/bdi>/);
  const banner = html.indexOf('Current content release');
  const trigger = html.search(/<button\b[^>]*>Release history<\/button>/);
  assert.ok(trigger > banner, 'history trigger in the banner');
  assert.ok(banner > html.search(/<h1\b/), 'banner after the header');
  assert.ok(
    trigger < html.search(/class="[^"]*\bdashboard-hero\b/),
    'banner before the hero',
  );
  assert.match(html, /<dialog\b/, 'the history dialog is kept');
  assert.doesNotMatch(text, /→|update available|decide|v1\.\d/i);
  const ar = await render({ locale: 'ar' });
  assert.match(textOf(ar), /إصدار المحتوى الحالي: 2026\.1\./);
  assert.match(textOf(ar), /عرض السجل لا يغيّر تقدمك\./);
  assert.match(ar, /<bdi\b[^>]*>2026\.1<\/bdi>/);
});

test('AC2: banner text with no published release and with a progress error', async () => {
  const none = textOf(
    await render({ progress: ok(progressData({ version: null })) }),
  );
  assert.match(none, /There is no published release yet\./);
  assert.doesNotMatch(none, /Current content release/);
  const err = textOf(await render({ progress: failed('unavailable') }));
  assert.match(err, /Content release history/);
  assert.doesNotMatch(
    err,
    /Current content release|There is no published release/,
  );
  const arNone = textOf(
    await render({
      locale: 'ar',
      progress: ok(progressData({ version: null })),
    }),
  );
  assert.match(arNone, /لا يوجد إصدار منشور حاليًا\./);
  assert.match(
    textOf(await render({ locale: 'ar', progress: failed('failed') })),
    /سجل إصدارات المحتوى/,
  );
});

test('AC3: the view keeps MilestoneCelebration with the same props', () => {
  const source = read('./dashboard/dashboard-view.tsx');
  const element = source.match(/<MilestoneCelebration\b[\s\S]*?\/>/);
  assert.ok(element, '<MilestoneCelebration />');
  for (const prop of ['percent', 'curriculum', 'locale'])
    assert.match(element[0], new RegExp(`\\b${prop}=\\{`), prop);
  assert.match(element[0], /completion\.full\.percent/);
  assert.match(source, /<ReleaseHistoryDialog\b/);
});

// --- AC4-AC5: Continue hero ----------------------------------------------------

test('AC4: the hero names the first course with chip, tile, title, line, two actions and the hint', async () => {
  const html = await render();
  const box = hero(html);
  assert.match(box, /^<section\b[^>]*\baria-labelledby="([^"]+)"/);
  const id = box.match(/^<section\b[^>]*\baria-labelledby="([^"]+)"/)![1];
  const h2 = box.match(
    new RegExp(`<h2\\b[^>]*\\bid="${id}"[^>]*>([\\s\\S]*?)</h2>`),
  );
  assert.ok(h2, 'the hero is labelled by its h2');
  assert.equal(textOf(h2[1]!), 'JavaScript');
  assert.match(h2[1]!, /<bdi\b[^>]*>JavaScript<\/bdi>/);
  const text = textOf(box);
  assert.match(text, /Continue learning • JavaScript/);
  assert.match(text, /Track 2026\.1/);
  assert.match(box, /<bdi\b[^>]*>2026\.1<\/bdi>/);
  assert.match(
    text,
    /3 suggested tasks today, about 45 min • 12 left in this course/,
  );
  const tile = box.indexOf('var(--skill-javascript)');
  assert.ok(tile >= 0 && tile < box.indexOf('<h2'), 'stage tile before h2');
  const open = linkTo(box, 'Open stage');
  assert.ok(open, 'Open stage');
  assert.equal(open.href, '/roadmap/javascript');
  assert.match(open.inner, /<svg\b[^>]*aria-hidden="true"/, 'play icon');
  const roadmap = linkTo(box, 'Open the roadmap');
  assert.ok(roadmap, 'secondary Open the roadmap');
  assert.equal(roadmap.href, '/roadmap');
  assert.equal(links(box).length, 2, 'exactly two actions');
  assert.match(
    text,
    /A suggestion from your daily goals\. Minutes are suggested, not measured\./,
  );
  const order = [
    'Continue learning',
    '<h2',
    'suggested tasks today',
    'Open stage',
    'Open the roadmap',
    'A suggestion from your daily goals',
  ].map((part) => box.indexOf(part));
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
    'DOM order: chip, title, line, actions, hint',
  );
  assert.doesNotMatch(text, new RegExp(habitsText.en.welcomeBack));
  assert.doesNotMatch(text, /%|Lesson|#\d|assignment/i);
  assert.doesNotMatch(
    links(box)
      .map((entry) => entry.href)
      .join(' '),
    /\/learn\//,
  );
});

test('AC4 and Q1: a key that needs encoding, an unknown stage and title fallbacks', async () => {
  const html = await render({
    plan: ok({
      items: [{ key: 'node js', minutes: 20, titleEn: null, titleAr: null }],
    }),
    hero: { stageKnown: false, firstLessonKey: null },
  });
  const box = hero(html);
  assert.equal(linkTo(box, 'Open stage')?.href, '/roadmap/node%20js');
  assert.match(
    textOf(box.match(/<h2\b[^>]*>([\s\S]*?)<\/h2>/)![1]!),
    /^node js$/,
  );
  assert.doesNotMatch(box, /var\(--skill-/, 'no tile for an unknown stage');
  assert.doesNotMatch(textOf(box), /left in this course/);
  const ar = hero(
    await render({
      locale: 'ar',
      plan: ok({
        items: [
          { key: 'css', minutes: 30, tasks: 2, titleEn: 'CSS', titleAr: null },
        ],
      }),
      hero: { stageKnown: true, firstLessonKey: 'css.lesson-01' },
    }),
  );
  const arText = textOf(ar);
  assert.match(arText, /تابع التعلّم • CSS/);
  assert.match(arText, /مهمتان مقترحتان اليوم، حوالي 30 دقيقة/);
  assert.match(arText, /نسخة المسار 2026\.1/);
  assert.equal(linkTo(ar, 'افتح المرحلة')?.href, '/roadmap/css');
  assert.equal(linkTo(ar, 'افتح خارطة التعلم')?.href, '/roadmap');
  assert.match(
    arText,
    /اقتراح من أهدافك اليومية\. الدقائق مقترحة وليست مقيسة\./,
  );
});

test('AC4 and Q1: only a new learner with a first lesson gets "Start first lesson"', async () => {
  const fresh = progressData({
    full: breakdown(0, 200, 0),
    core: breakdown(0, 120, 0),
  });
  const box = hero(await render({ progress: ok(fresh) }));
  assert.match(textOf(box), /Suggested first step • JavaScript/);
  assert.doesNotMatch(textOf(box), /Continue learning/);
  assert.equal(
    linkTo(box, 'Start first lesson')?.href,
    '/learn/javascript.lesson-001',
  );
  assert.equal(linkTo(box, 'Open stage')?.href, '/roadmap/javascript');
  assert.equal(linkTo(box, 'Open the roadmap'), undefined);

  const noLesson = hero(
    await render({
      progress: ok(fresh),
      hero: { stageKnown: true, firstLessonKey: null },
    }),
  );
  assert.match(textOf(noLesson), /Suggested first step/);
  assert.equal(linkTo(noLesson, 'Start first lesson'), undefined);
  assert.equal(linkTo(noLesson, 'Open the roadmap')?.href, '/roadmap');

  for (const progress of [ok(progressData()), failed('unavailable')]) {
    const other = hero(await render({ progress }));
    assert.match(textOf(other), /Continue learning • JavaScript/);
    assert.equal(linkTo(other, 'Start first lesson'), undefined);
    assert.equal(linkTo(other, 'Open the roadmap')?.href, '/roadmap');
  }

  const ar = textOf(hero(await render({ locale: 'ar', progress: ok(fresh) })));
  assert.match(ar, /خطوتك الأولى المقترحة • جافاسكريبت/);
  assert.match(ar, /ابدأ أول درس/);
});

test('AC4: a returning learner sees the welcome-back line in the hero', async () => {
  const box = hero(await render({ week: ok(weekData({ returning: true })) }));
  assert.ok(textOf(box).includes(habitsText.en.welcomeBack));
  const ar = hero(
    await render({ locale: 'ar', week: ok(weekData({ returning: true })) }),
  );
  assert.ok(textOf(ar).includes(habitsText.ar.welcomeBack));
});

test('AC5: empty, signed-out and failed plan states of the hero', async () => {
  const empty = hero(
    await render({
      plan: ok({ items: [] }),
      hero: { stageKnown: false, firstLessonKey: null },
    }),
  );
  assert.match(textOf(empty), /No open course right now/);
  assert.ok(textOf(empty).includes(habitsText.en.planEmpty));
  assert.deepEqual(
    links(empty).map((entry) => [entry.text, entry.href]),
    [['Open the roadmap', '/roadmap']],
  );
  assert.match(
    textOf(
      hero(
        await render({
          locale: 'ar',
          plan: ok({ items: [] }),
          hero: { stageKnown: false, firstLessonKey: null },
        }),
      ),
    ),
    /لا يوجد مسار مفتوح الآن/,
  );

  const out = hero(
    await render({
      plan: failed('unauthenticated'),
      hero: { stageKnown: false, firstLessonKey: null },
    }),
  );
  assert.ok(textOf(out).includes(habitsText.en.signIn));
  assert.ok(
    links(out).some((entry) => entry.href === '/login?next=/dashboard'),
    'sign-in link',
  );

  for (const error of ['unavailable', 'failed']) {
    const down = hero(
      await render({
        plan: failed(error),
        hero: { stageKnown: false, firstLessonKey: null },
      }),
    );
    const status = down.match(/<[a-z]+\b[^>]*role="status"[^>]*>([\s\S]*?)<\//);
    assert.ok(status, `${error}: role="status"`);
    assert.ok(textOf(down).includes(habitsText.en.error), error);
    assert.equal(linkTo(down, 'Open the roadmap')?.href, '/roadmap');
  }
  for (const box of [empty, out])
    assert.doesNotMatch(textOf(box), /%|Lesson|#\d|assignment/i);
});

// --- AC6-AC10: daily goal ------------------------------------------------------

test('AC6 and AC7: both goals set: head, status chip and two 78px rings with value/goal text', async () => {
  const html = await render();
  const box = card(html, GOAL);
  const h2At = box.indexOf('<h2');
  assert.ok(
    /<svg\b[^>]*aria-hidden="true"/.test(box.slice(0, h2At)),
    'target icon before h2',
  );
  assert.match(
    box,
    /<span class="ui-status-badge ui-tone-warning">Behind<\/span>/,
  );
  const rings = progressbars(box).filter((bar) => bar.ring);
  assert.equal(rings.length, 2, 'two rings');
  const [minutes, tasks] = rings;
  assert.equal(attr(minutes!.attrs, 'aria-label'), 'Study minutes (estimate)');
  assert.equal(attr(minutes!.attrs, 'aria-valuenow'), '33');
  assert.equal(attr(minutes!.attrs, 'aria-valuetext'), '20 of 60');
  assert.match(minutes!.attrs, /inline-size:78px/);
  assert.equal(attr(tasks!.attrs, 'aria-label'), 'Tasks completed');
  assert.equal(attr(tasks!.attrs, 'aria-valuenow'), '50');
  assert.equal(attr(tasks!.attrs, 'aria-valuetext'), '1 of 2');
  const ringText = (at: number) => outer(box, at);
  assert.match(ringText(minutes!.at), /dir="ltr"[^>]*>20\/60</);
  assert.match(ringText(tasks!.at), /dir="ltr"[^>]*>1\/2</);
  assert.doesNotMatch(textOf(box), /%/);
  assert.match(textOf(box), /Study minutes \(estimate\)/);
  assert.match(textOf(box), /Tasks completed/);

  const capped = card(
    await render({ today: ok(todayData({ minutes: 90 })) }),
    GOAL,
  );
  assert.equal(attr(progressbars(capped)[0]!.attrs, 'aria-valuenow'), '100');

  const ar = card(await render({ locale: 'ar' }), 'هدفك اليومي');
  const arRings = progressbars(ar);
  assert.equal(
    attr(arRings[0]!.attrs, 'aria-label'),
    'دقائق المذاكرة (تقديرية)',
  );
  assert.equal(attr(arRings[0]!.attrs, 'aria-valuetext'), '20 من 60');
  assert.equal(attr(arRings[1]!.attrs, 'aria-label'), 'المهام المكتملة');
  assert.equal(attr(arRings[1]!.attrs, 'aria-valuetext'), '1 من 2');
});

test('AC6: the status chip follows plannerStatus with the planner labels and tones', async () => {
  const cases = [
    {
      today: todayData({ minutes: 40 }),
      en: 'On track',
      ar: 'على المسار',
      tone: 'info',
    },
    {
      today: todayData({ minutes: 60, tasks: 2 }),
      en: 'Goal met',
      ar: 'تحقق الهدف',
      tone: 'success',
    },
    { today: todayData(), en: 'Behind', ar: 'متأخر عن الخطة', tone: 'warning' },
    {
      today: todayData({ session: pausedSession }),
      en: 'Paused',
      ar: 'متوقف مؤقتًا',
      tone: 'neutral',
    },
  ];
  for (const { today, en, ar, tone } of cases) {
    const status = plannerStatus({
      paused: today.session?.state === 'paused',
      minutes: today.minutes,
      minutesGoal: today.minutesGoal!,
      tasks: today.tasks,
      tasksGoal: today.tasksGoal!,
      dayFraction: today.dayFraction,
    });
    const box = card(await render({ today: ok(today) }), GOAL);
    assert.match(
      box,
      new RegExp(`<span class="ui-status-badge ui-tone-${tone}">${en}</span>`),
      `${status}`,
    );
    const arBox = card(
      await render({ locale: 'ar', today: ok(today) }),
      'هدفك اليومي',
    );
    assert.match(arBox, new RegExp(`ui-tone-${tone}">${ar}<`), `${status} ar`);
  }
});

test('AC7: one goal unset shows the value with "No goal set", no ring for it and no chip', async () => {
  const box = card(
    await render({ today: ok(todayData({ minutesGoal: null })) }),
    GOAL,
  );
  const text = textOf(box);
  assert.match(text, /20 min/);
  assert.match(text, /No goal set/);
  const rings = progressbars(box);
  assert.equal(rings.length, 1, 'only the tasks ring');
  assert.equal(attr(rings[0]!.attrs, 'aria-label'), 'Tasks completed');
  assert.doesNotMatch(box, /ui-status-badge/);
  const ar = textOf(
    card(
      await render({ locale: 'ar', today: ok(todayData({ tasksGoal: null })) }),
      'هدفك اليومي',
    ),
  );
  assert.match(ar, /لم تحدد هدفًا/);
  assert.match(ar, /المهام المكتملة/);
});

test('AC7 and AC28 (round 2): the AR minutes-only value isolates only the number, the Arabic word keeps the page direction', async () => {
  const arCard = async (minutes: number) =>
    card(
      await render({
        locale: 'ar',
        today: ok(todayData({ minutes, minutesGoal: null })),
      }),
      'هدفك اليومي',
    );
  const box = await arCard(20);
  const value = byClass(box, 'dashboard-goal-value');
  assert.match(value, /<bdi>20<\/bdi> دقيقة/, 'number first, then the word');
  assert.doesNotMatch(value, /dir="ltr"/, 'no forced LTR around the word');
  assert.doesNotMatch(
    value,
    /<bdi[^>]*>[^<]*دقيقة/,
    'the Arabic word is not inside a bdi',
  );
  assert.match(textOf(box), /20 دقيقة/);
  assert.match(
    byClass(await arCard(5), 'dashboard-goal-value'),
    /<bdi>5<\/bdi> دقائق/,
  );
  assert.match(
    textOf(byClass(await arCard(1), 'dashboard-goal-value')),
    /^دقيقة واحدة$/,
  );
  assert.match(
    textOf(byClass(await arCard(2), 'dashboard-goal-value')),
    /^دقيقتان$/,
  );
  // The tasks ring text is unchanged.
  assert.match(box, /1\/2/);
});

test('round 2: Arabic plural forms for minutes and tasks follow Intl.PluralRules', async () => {
  const copy = await load('./dashboard/dashboard-copy');
  const minutesLabel = copy.minutesLabel as (l: string, n: number) => string;
  const heroLineLabel = copy.heroLineLabel as (
    l: string,
    tasks: number,
    minutes: number,
  ) => string;
  const minutes: Array<[number, string]> = [
    [1, 'دقيقة واحدة'],
    [2, 'دقيقتان'],
    [3, '3 دقائق'],
    [10, '10 دقائق'],
    [11, '11 دقيقة'],
    [45, '45 دقيقة'],
    [100, '100 دقيقة'],
  ];
  for (const [n, text] of minutes) assert.equal(minutesLabel('ar', n), text);
  assert.equal(minutesLabel('en', 20), '20 min');
  const tasks: Array<[number, string]> = [
    [1, 'مهمة واحدة مقترحة'],
    [2, 'مهمتان مقترحتان'],
    [3, '3 مهام مقترحة'],
    [10, '10 مهام مقترحة'],
    [11, '11 مهمة مقترحة'],
  ];
  for (const [n, text] of tasks)
    assert.equal(heroLineLabel('ar', n, 5), `${text} اليوم، حوالي 5 دقائق`);
  assert.equal(
    heroLineLabel('en', 3, 45),
    '3 suggested tasks today, about 45 min',
  );
});

test('round 2: card titles are a div around the h2, never a span', async () => {
  const html = await render();
  assert.doesNotMatch(
    html,
    /<span class="habits-card-title">/,
    'no h2 inside a span',
  );
  assert.match(html, /<div class="habits-card-title">/);
});

test('AC7: no goals show the planner noPlan text and a link to onboarding', async () => {
  const box = card(
    await render({
      today: ok(todayData({ minutesGoal: null, tasksGoal: null })),
    }),
    GOAL,
  );
  assert.match(
    textOf(box),
    /Set your daily minutes and tasks goals during onboarding to track them here\./,
  );
  assert.equal(progressbars(box).length, 0);
  assert.doesNotMatch(box, /ui-status-badge/);
  assert.equal(linkTo(box, 'Set your daily goal')?.href, '/onboarding');
  const ar = card(
    await render({
      locale: 'ar',
      today: ok(todayData({ minutesGoal: null, tasksGoal: null })),
    }),
    'هدفك اليومي',
  );
  assert.match(
    textOf(ar),
    /حدّد هدفك اليومي من الدقائق والمهام أثناء الإعداد لتتابعه هنا\./,
  );
  assert.equal(linkTo(ar, 'حدّد هدفك اليومي')?.href, '/onboarding');
});

test('AC8 and Q6: streak line, Open planner link and the timer note; no grace wording', async () => {
  const box = card(await render(), GOAL);
  const text = textOf(box);
  assert.match(text, /4-day streak/);
  const planner = linkTo(box, 'Open planner');
  assert.equal(planner?.href, '/planner');
  assert.match(planner!.inner, /<svg\b[^>]*aria-hidden="true"/, 'clock icon');
  assert.ok(text.includes(habitsText.en.timerNote));
  assert.doesNotMatch(text, /grace|سماح|Start timer/i);
  assert.match(
    textOf(
      card(
        await render({
          week: ok(weekData({ streak: { current: 1, longest: 1 } })),
        }),
        GOAL,
      ),
    ),
    /1-day streak/,
  );
  for (const streak of [null, undefined]) {
    const none = textOf(
      card(await render({ week: ok(weekData({ streak })) }), GOAL),
    );
    assert.ok(none.includes(habitsText.en.streakUnavailable), String(streak));
    assert.doesNotMatch(none, /day streak/);
  }
  const ar = (current: number) =>
    render({
      locale: 'ar',
      week: ok(weekData({ streak: { current, longest: current } })),
    }).then((html) => textOf(card(html, 'هدفك اليومي')));
  assert.match(await ar(4), /سلسلة 4 أيام/);
  const eleven = await ar(11);
  assert.match(eleven, /سلسلة.*11/);
  assert.doesNotMatch(eleven, /11 أيام/, 'Arabic plural form for 11');
  assert.doesNotMatch(await ar(1), /1 أيام/, 'Arabic plural form for 1');
  const arBox = card(await render({ locale: 'ar' }), 'هدفك اليومي');
  assert.equal(linkTo(arBox, 'افتح المخطط')?.href, '/planner');
  assert.ok(textOf(arBox).includes(habitsText.ar.timerNote));
});

test('AC9: ProgressRing takes optional text and valueText; default callers are unchanged', async () => {
  const Ring = await component('@elzero/ui', 'ProgressRing');
  const plain = wrap(
    createElement(Ring, { value: 50, label: 'Plain' } as never),
  );
  assert.match(plain, /<span>50%<\/span>/);
  assert.doesNotMatch(plain, /aria-valuetext/);
  const custom = wrap(
    createElement(Ring, {
      value: 50,
      label: 'Custom',
      text: '1/2',
      valueText: '1 of 2',
    } as never),
  );
  assert.match(custom, /aria-valuetext="1 of 2"/);
  assert.match(custom, />1\/2</);
  assert.doesNotMatch(custom, /50%/);
  assert.match(custom, /aria-label="Custom"/);
});

test('AC10: study-today errors show the sign-in hint or the error banner, no rings or chip, and the page still renders', async () => {
  const out = await render({ today: failed('unauthenticated') });
  const box = card(out, GOAL);
  assert.ok(textOf(box).includes(habitsText.en.signIn));
  assert.equal(progressbars(box).length, 0);
  assert.doesNotMatch(box, /ui-status-badge/);
  for (const error of ['unavailable', 'failed', 'rateLimited']) {
    const html = await render({ today: failed(error) });
    const down = card(html, GOAL);
    assert.match(down, /class="ui-banner\b/, error);
    assert.ok(textOf(down).includes(habitsText.en.error), error);
    assert.equal(progressbars(down).length, 0, error);
    assert.doesNotMatch(down, /ui-status-badge/, error);
    card(html, PROGRESS);
    card(html, NEXT);
    hero(html);
  }
});

// --- AC11-AC14: Core vs Full -------------------------------------------------

test('AC11 and AC12: head, then Core and Full sub-cards with floored percents, bars and counts', async () => {
  const html = await render({
    progress: ok(
      progressData({
        core: breakdown(249, 250, 99.6),
        full: breakdown(40, 200, 20),
      }),
    ),
  });
  const box = card(html, PROGRESS);
  const text = textOf(box);
  assert.ok(
    /<svg\b[^>]*aria-hidden="true"/.test(box.slice(0, box.indexOf('<h2'))),
    'chart icon',
  );
  assert.match(
    text,
    /Each track is counted separately\. The Full Track certificate needs every required item\./,
  );
  assert.equal(linkTo(box, 'Details and evidence')?.href, '/progress');
  const core = box.indexOf('Core Track (main courses)');
  const full = box.indexOf('Full Track (main + extra)');
  assert.ok(core >= 0 && full > core, 'Core first, then Full');
  assert.match(box, /<bdi dir="ltr">99%<\/bdi>/);
  assert.match(box, /<bdi dir="ltr">20%<\/bdi>/);
  assert.doesNotMatch(text, /100%/, '99.6 never reads 100');
  const bars = progressbars(box).filter((bar) => !bar.ring);
  assert.equal(bars.length, 2);
  assert.equal(
    attr(bars[0]!.attrs, 'aria-label'),
    'Core Track (main courses): 99%',
  );
  assert.equal(attr(bars[0]!.attrs, 'aria-valuenow'), '99');
  assert.equal(
    attr(bars[1]!.attrs, 'aria-label'),
    'Full Track (main + extra): 20%',
  );
  assert.match(text, /249 \/ 250 required items/);
  assert.match(text, /40 \/ 200 required items/);
  assert.match(box, /dir="ltr"[^>]*>[^<]*249/);
  const ar = card(
    await render({ locale: 'ar' }),
    'تقدّم المسار: الأساسي والكامل',
  );
  const arText = textOf(ar);
  assert.match(arText, /المسار الأساسي \(Core\)/);
  assert.match(arText, /المسار الكامل \(Full\)/);
  assert.match(arText, /30 \/ 120 عنصرًا مطلوبًا/);
  assert.match(
    arText,
    /يُحسب كل مسار منفصلًا\. شهادة المسار الكامل تتطلب إكمال كل عناصره\./,
  );
  assert.equal(linkTo(ar, 'التفاصيل والأدلة')?.href, '/progress');
});

test('AC12: unknown values are never 0%: Core null, no required items, no release', async () => {
  const coreless = card(
    await render({
      progress: ok(progressData({ core: null, unclassified: 3 })),
    }),
    PROGRESS,
  );
  assert.match(textOf(coreless), /Not available yet/);
  assert.match(textOf(coreless), /3 stages are not classified yet/);
  assert.equal(progressbars(coreless).length, 1, 'only the Full bar');
  assert.doesNotMatch(
    textOf(
      card(
        await render({ progress: ok(progressData({ core: null })) }),
        PROGRESS,
      ),
    ),
    /not classified/,
  );

  const empty = card(
    await render({
      progress: ok(
        progressData({
          full: breakdown(0, 0, null),
          core: breakdown(0, 0, null),
        }),
      ),
    }),
    PROGRESS,
  );
  assert.equal((textOf(empty).match(/No required items yet/g) ?? []).length, 2);
  assert.equal(progressbars(empty).length, 0);
  assert.doesNotMatch(textOf(empty), /\b0%/);

  const unreleased = card(
    await render({ progress: ok(progressData({ version: null })) }),
    PROGRESS,
  );
  assert.equal(
    (textOf(unreleased).match(/No published release yet/g) ?? []).length,
    2,
  );
  assert.equal(progressbars(unreleased).length, 0);
  assert.doesNotMatch(textOf(unreleased), /%/);

  const ar = textOf(
    card(
      await render({
        locale: 'ar',
        progress: ok(
          progressData({
            core: null,
            unclassified: 3,
            full: breakdown(0, 0, null),
          }),
        ),
      }),
      'تقدّم المسار: الأساسي والكامل',
    ),
  );
  assert.match(ar, /غير متاح بعد/);
  assert.match(ar, /3 مراحل لم تُصنَّف بعد/);
  assert.match(ar, /لا توجد عناصر مطلوبة بعد/);
  assert.match(
    textOf(
      card(
        await render({
          locale: 'ar',
          progress: ok(progressData({ version: null })),
        }),
        'تقدّم المسار: الأساسي والكامل',
      ),
    ),
    /لا يوجد إصدار منشور بعد/,
  );
});

test('AC13: the community link shows only at the join threshold, with no per-course line', async () => {
  const at = communityConfig.joinThresholdPct;
  const join = card(
    await render({
      progress: ok(progressData({ full: breakdown(100, 200, at) })),
    }),
    PROGRESS,
  );
  assert.equal(
    linkTo(join, 'You can join the optional community')?.href,
    '/community',
  );
  const below = card(
    await render({
      progress: ok(progressData({ full: breakdown(99, 200, at - 0.1) })),
    }),
    PROGRESS,
  );
  assert.equal(
    links(below).some((entry) => entry.href === '/community'),
    false,
  );
  assert.doesNotMatch(textOf(below), /community/i);
  const ar = card(
    await render({
      locale: 'ar',
      progress: ok(progressData({ full: breakdown(100, 200, at) })),
    }),
    'تقدّم المسار: الأساسي والكامل',
  );
  assert.equal(
    linkTo(ar, 'يمكنك الانضمام إلى المجتمع الاختياري')?.href,
    '/community',
  );
  for (const box of [join, below]) assert.doesNotMatch(textOf(box), /HTML|✓|•/);
});

test('AC14: progress errors show the sign-in hint or the error banner and no numbers', async () => {
  const out = card(
    await render({ progress: failed('unauthenticated') }),
    PROGRESS,
  );
  assert.ok(textOf(out).includes(habitsText.en.signIn));
  const down = card(
    await render({ progress: failed('unavailable') }),
    PROGRESS,
  );
  assert.match(down, /class="ui-banner\b/);
  assert.ok(textOf(down).includes(habitsText.en.error));
  for (const box of [out, down]) {
    assert.equal(progressbars(box).length, 0);
    assert.doesNotMatch(textOf(box), /%|\d+ \/ \d+/);
  }
});

// --- AC15-AC17: Next up --------------------------------------------------------

const medium = (locale: string, iso: string, timeZone?: string) =>
  new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone }).format(
    new Date(iso),
  );

test('AC15: at most three review rows, each with an icon, a <bdi> title, a dated meta line and one Review link', async () => {
  const box = card(await render(), NEXT);
  assert.ok(
    /<svg\b[^>]*aria-hidden="true"/.test(box.slice(0, box.indexOf('<h2'))),
    'list icon',
  );
  assert.equal(linkTo(box, 'Open the roadmap')?.href, '/roadmap');
  const review = rows(box).filter((row) => /Review [A-D]/.test(row));
  assert.deepEqual(
    review.map((row) => row.match(/<bdi\b[^>]*>(Review [A-D])<\/bdi>/)?.[1]),
    ['Review A', 'Review B', 'Review C'],
  );
  for (const row of review) {
    assert.match(row, /<svg\b[^>]*aria-hidden="true"/);
    assert.doesNotMatch(row, /<button\b/);
    const all = links(row);
    assert.equal(all.length, 1, 'one link per row');
    assert.match(all[0]!.inner, /class="visually-hidden">: Review [A-C]</);
    assert.match(all[0]!.text, /^Review: Review [A-C]$/);
  }
  assert.equal(links(review[0]!)[0]!.href, '/learn/html.lesson-01');
  assert.ok(
    textOf(review[0]!).includes(
      `Flagged for review • ${medium('en', '2026-03-01T20:30:00.000Z', 'Asia/Tokyo')}`,
    ),
    'date in the saved time zone',
  );
  assert.match(textOf(review[0]!), /Mar 2, 2026/);
  const utc = rows(card(await render({ timeZone: null }), NEXT)).find((row) =>
    row.includes('Review A'),
  )!;
  assert.match(textOf(utc), /Flagged for review • Mar 1, 2026/);

  const ar = rows(card(await render({ locale: 'ar' }), 'التالي في خطتك')).find(
    (row) => row.includes('Review A'),
  )!;
  const arDate = medium('ar-EG', '2026-03-01T20:30:00.000Z', 'Asia/Tokyo');
  assert.ok(
    textOf(ar).includes(`علّمته للمراجعة • ${arDate.replace(/\s+/g, ' ')}`),
    'Arabic meta',
  );
  assert.match(links(ar)[0]!.text, /^راجِع/);
});

test('AC15: plan rows skip the hero course and open each stage page', async () => {
  const box = card(await render(), NEXT);
  const plan = rows(box).filter((row) => !/Review [A-D]/.test(row));
  assert.deepEqual(
    plan.map((row) => row.match(/<bdi\b[^>]*>([^<]+)<\/bdi>/)?.[1]),
    ['CSS', 'React'],
  );
  assert.doesNotMatch(
    textOf(box),
    /JavaScript/,
    'the hero course is not repeated',
  );
  for (const row of plan) {
    assert.match(row, /<svg\b[^>]*aria-hidden="true"/);
    assert.equal(links(row).length, 1);
  }
  const css = links(plan[0]!)[0]!;
  assert.equal(css.href, '/roadmap/css');
  assert.equal(css.text, 'Open: CSS');
  assert.match(css.inner, /class="visually-hidden">: CSS</);
  assert.match(textOf(plan[0]!), /2 tasks, about 30 min/);
  assert.doesNotMatch(textOf(plan[0]!), /left in this course/);
  const remaining = card(
    await render({
      plan: ok({
        items: [
          planData().items[0]!,
          {
            key: 'sass',
            minutes: 15,
            tasks: 1,
            remaining: 7,
            titleEn: 'Sass',
            titleAr: null,
          },
        ],
      }),
    }),
    NEXT,
  );
  assert.match(textOf(remaining), /7 left in this course/);
  const ar = card(await render({ locale: 'ar' }), 'التالي في خطتك');
  assert.equal(linkTo(ar, 'افتح: CSS')?.href, '/roadmap/css');
});

test('AC16: review rows first for a returning learner, plan rows first otherwise', async () => {
  const first = (html: string) => {
    const box = card(html, NEXT);
    return box.indexOf('Review A') < box.indexOf('CSS') ? 'review' : 'plan';
  };
  assert.equal(first(await render()), 'plan');
  assert.equal(
    first(await render({ week: ok(weekData({ returning: true })) })),
    'review',
  );
});

test('AC17: one empty hint when both lists are empty; a failed source shows its own line', async () => {
  const empty = card(
    await render({
      plan: ok({ items: [] }),
      review: ok({ items: [] }),
      hero: { stageKnown: false, firstLessonKey: null },
    }),
    NEXT,
  );
  assert.equal(rows(empty).length, 0);
  assert.equal(textOf(empty).split(habitsText.en.reviewEmpty).length - 1, 1);

  const noReview = card(await render({ review: failed('unavailable') }), NEXT);
  assert.match(textOf(noReview), /The review list could not be loaded\./);
  assert.ok(noReview.includes('/roadmap/css'), 'plan rows still render');
  const noPlan = card(await render({ plan: failed('failed') }), NEXT);
  assert.match(textOf(noPlan), /The plan could not be loaded\./);
  assert.ok(noPlan.includes('Review A'), 'review rows still render');

  const ar = textOf(
    card(
      await render({
        locale: 'ar',
        review: failed('failed'),
        plan: failed('failed'),
      }),
      'التالي في خطتك',
    ),
  );
  assert.match(ar, /تعذّر تحميل قائمة المراجعة\./);
  assert.match(ar, /تعذّر تحميل الخطة\./);
});

// --- AC18-AC20: side column ----------------------------------------------------

test('AC18: WeeklyCard keeps its data with a calendar icon and the range chip; Progress still renders its cards', async () => {
  const Weekly = await component('./habits-blocks', 'WeeklyCard');
  const html = wrap(
    createElement(Weekly, { locale: 'en', result: ok(weekData()) } as never),
  );
  const head = html.slice(0, html.indexOf('<h2'));
  assert.match(
    head,
    /<svg\b[^>]*aria-hidden="true"/,
    'calendar icon before the h2',
  );
  assert.match(html, /<h2 id="habits-weekly-title">This week<\/h2>/);
  assert.match(html, /ui-status-badge[^"]*">Last 7 days</);
  const text = textOf(html);
  for (const part of [
    'Items completed 5',
    'Focus time (estimate) 120 min',
    'Streak 4',
  ])
    assert.ok(text.includes(part), part);
  assert.equal(
    (html.match(/<dl\b/g) ?? []).length,
    2,
    'stats and evidence lists',
  );
  assert.ok(text.includes(habitsText.en.timerNote));

  // #82b moved the Progress cards into the view.
  const page = read('./progress/progress-view.tsx');
  assert.match(
    page,
    /import \{[^}]*\bEtaCard\b[^}]*\bReviewBlock\b[^}]*\bWeeklyCard\b[^}]*\} from '\.\.\/habits-blocks'/,
  );
  const Eta = await component('./habits-blocks', 'EtaCard');
  const Review = await component('./habits-blocks', 'ReviewBlock');
  assert.match(
    wrap(
      createElement(Eta, {
        locale: 'en',
        result: ok({ status: 'insufficient_data' }),
      } as never),
    ),
    /Estimated finish/,
  );
  const list = wrap(
    createElement(Review, { locale: 'en', result: ok(reviewData()) } as never),
  );
  assert.equal(links(list).length, 4, 'the full review list on Progress');
});

test('AC18: the weekly stats are three columns, two on narrow screens', () => {
  const tracks = (template: string | undefined) => {
    assert.ok(template, 'grid-template-columns');
    const repeat = template.match(/^repeat\(\s*(\d+)\s*,/);
    if (repeat) return Number(repeat[1]);
    let depth = 0;
    let count = 1;
    for (const ch of template.trim()) {
      if (ch === '(') depth += 1;
      else if (ch === ')') depth -= 1;
      else if (ch === ' ' && depth === 0) count += 1;
    }
    return count;
  };
  assert.equal(
    tracks(value('.habits-stats', 'grid-template-columns', 1440)),
    3,
  );
  assert.equal(tracks(value('.habits-stats', 'grid-template-columns', 320)), 2);
});

test('AC19: the notifications head gets an icon before the same h2', () => {
  const source = read('./dashboard/notifications-card.tsx');
  const head = source.indexOf('notifications-head');
  const h2 = source.indexOf('<h2 id="notifications-title">{t.title}</h2>');
  assert.ok(head > 0 && h2 > head, 'head row and h2 unchanged');
  assert.match(source.slice(head, h2), /<[A-Z]\w*Icon\b|<AppIcon\b|<svg\b/);
});

test('AC20 and AC28: no XP, challenge, placement, glyphs, emoji or raw template text in any state', async () => {
  const states: Props[] = [
    {},
    { week: ok(weekData({ returning: true })) },
    { progress: ok(progressData({ full: breakdown(0, 200, 0) })) },
    { plan: ok({ items: [] }), review: ok({ items: [] }) },
    { today: ok(todayData({ minutesGoal: null, tasksGoal: null })) },
    // #82c AC23: one weekly challenge. "XP" and "challenge" are allowed only
    // inside the dashboard-challenge card; the rest of the page has none.
    {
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
    },
  ];
  for (const locale of ['en', 'ar'])
    for (const state of states) {
      const html = await render({ locale, ...state });
      const t = habitsText[locale as 'en' | 'ar'];
      const text = textOf(withoutDialog(html)).split(t.timerNote).join(' ');
      const where = `${locale} ${JSON.stringify(Object.keys(state))}`;
      const challenge = 'challenges' in state;
      const outside = challenge
        ? withoutDialog(html).replace(byClass(html, 'dashboard-challenge'), '')
        : withoutDialog(html);
      assert.ok(
        !challenge || outside.length < withoutDialog(html).length,
        `${where}: the challenge card renders`,
      );
      const rest = textOf(outside).split(t.timerNote).join(' ');
      assert.doesNotMatch(rest, /\bXP\b|challenge/i, where);
      assert.doesNotMatch(rest, /تحدي الأسبوع/, where);
      assert.doesNotMatch(
        text,
        /placement|proficient|Real Tasks|Active Min/i,
        where,
      );
      assert.doesNotMatch(
        text,
        /هل تتقن|مهام حقيقية|نقاط خبرة|تحديد المستوى/,
        where,
      );
      assert.doesNotMatch(text, /[✓✔→←⌘✕]|\p{Extended_Pictographic}/u, where);
      assert.doesNotMatch(text, /IC\(|\{\w+\}/, where);
      for (const svg of html.match(/<svg\b[^>]*>/g) ?? [])
        assert.match(svg, /aria-hidden="true"/, where);
      assert.doesNotMatch(
        html,
        /<svg\b[^>]*>(?:(?!<\/svg>)[\s\S])*<(title|text)\b/,
        where,
      );
    }
});

// --- AC21-AC24, AC27: states, outline and order -------------------------------

test('AC21: signed out shows the header and a sign-in card only', async () => {
  const Out = await component(
    './dashboard/dashboard-view',
    'DashboardSignedOut',
  );
  const html = wrap(createElement(Out, { locale: 'en' } as never));
  assert.match(html, /class="[^"]*\bdashboard-page\b/);
  assert.deepEqual(headings(html).slice(0, 1), [
    'h1 Welcome — ready for your next step?',
  ]);
  assert.ok(textOf(html).includes(habitsText.en.signIn));
  assert.deepEqual(
    links(html).map((entry) => [entry.text, entry.href]),
    [['Sign in', '/login?next=/dashboard']],
  );
  assert.doesNotMatch(
    html,
    /role="progressbar"|Release history|Next up|<dialog/,
  );
  const ar = wrap(createElement(Out, { locale: 'ar' } as never));
  assert.match(textOf(ar), /أهلًا بك — جاهز لخطوتك التالية؟/);
  assert.equal(linkTo(ar, 'تسجيل الدخول')?.href, '/login?next=/dashboard');
  assert.doesNotMatch(textOf(ar), /أهلًا بعودتك/);
});

test('AC22: the loading state keeps the dashboard header and a status line', () => {
  const loading = read('./dashboard/loading.tsx');
  assert.match(loading, /dashboard-page|from '\.\/dashboard-view'/);
  assert.match(loading, /role="status"/);
  assert.match(loading, /habitsText\[locale\]\.loading|\.loading\b/);
  assert.match(loading, /<h1\b|from '\.\/dashboard-view'/);
  assert.doesNotMatch(loading, /<PageContent\b/);
});

test('AC23, AC24 and AC27: one h1, one h2 per card in grid order, and every card survives the others failing', async () => {
  const html = await render();
  assert.deepEqual(headings(html), [
    'h1 Welcome — ready for your next step?',
    'h2 JavaScript',
    'h2 Daily goal',
    'h2 Track progress: Core and Full',
    'h2 Next up',
    'h2 This week',
    'h2 Notifications',
  ]);
  const grid = byClass(html, 'dashboard-grid');
  assert.ok(grid.includes('dashboard-hero'), 'hero in the grid');
  assert.ok(
    grid.includes('data-probe="notifications"'),
    'notifications in the grid',
  );
  assert.doesNotMatch(
    grid.slice(grid.indexOf('data-probe="notifications"')),
    /<h2\b(?![^>]*probe-notices)/,
    'notifications card is last',
  );
  const broken = await render({
    plan: failed('unavailable'),
    review: failed('unavailable'),
    week: failed('unavailable'),
    progress: failed('unavailable'),
    today: failed('unavailable'),
    hero: { stageKnown: false, firstLessonKey: null },
  });
  for (const title of [GOAL, PROGRESS, NEXT, 'This week', 'Notifications'])
    card(broken, title);
  hero(broken);
  // #82c AC23: with a weekly challenge, its h2 comes after Track progress.
  const withChallenge = await render({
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
  });
  assert.deepEqual(headings(withChallenge), [
    'h1 Welcome — ready for your next step?',
    'h2 JavaScript',
    'h2 Daily goal',
    'h2 Track progress: Core and Full',
    'h2 Weekly challenge',
    'h2 Next up',
    'h2 This week',
    'h2 Notifications',
  ]);
  const ar = headings(await render({ locale: 'ar' }));
  assert.deepEqual(ar.slice(2, 5), [
    'h2 هدفك اليومي',
    'h2 تقدّم المسار: الأساسي والكامل',
    'h2 التالي في خطتك',
  ]);
});

// --- Page wiring, boundaries and no writes (AC 1, 30, 31) --------------------

test('page: signed out returns first; one Promise.all adds getStudyToday; the hero stage is resolved on the server', () => {
  const page = read('./dashboard/page.tsx');
  assert.doesNotMatch(page, /^\s*['"]use client['"]/);
  assert.match(
    page,
    /export async function generateMetadata\b[\s\S]*pageMetadata\('dashboard'\)/,
  );
  const api = [
    ...page.matchAll(/import\s*\{([^}]*)\}\s*from\s*'[./]*api-client'/g),
  ]
    .flatMap((m) => m[1]!.split(',').map((name) => name.trim()))
    .filter(Boolean)
    .sort();
  assert.deepEqual(api, [
    'getChallenges',
    'getNotificationPreferences',
    'getNotifications',
    'getPlan',
    'getProgress',
    'getReviewQueue',
    'getSavedPreferences',
    'getStudyToday',
    'getWeeklySummary',
  ]);
  const all = [
    ...page.matchAll(
      /const \[([^\]]+)\]\s*=\s*await Promise\.all\(\[([\s\S]*?)\]\);/g,
    ),
  ].find((m) => m[2]!.includes('getPlan('));
  assert.ok(all, 'the data Promise.all');
  assert.match(all[2]!, /\bgetStudyToday\(\)/);
  assert.match(all[2]!, /\bgetChallenges\(\)/);
  const out = page.search(
    /if \(!signedIn\)\s*return\s*\(?\s*<DashboardSignedOut\b/,
  );
  assert.ok(out >= 0, 'signed out renders DashboardSignedOut');
  assert.ok(out < page.indexOf('getPlan('), 'before any data call');
  assert.match(
    page,
    /import\s*\{[^}]*\bstageSummary\b[^}]*\}\s*from\s*'\.\.\/roadmap\/stage-catalog'/,
  );
  assert.match(
    page,
    /import\s*\{[^}]*\bfirstLessonKey\b[^}]*\}\s*from\s*'\.\.\/roadmap\/first-lesson'/,
  );
  assert.match(page, /\bstageSummary\(/);
  assert.match(page, /\bfirstLessonKey\(/);
  const at = page.indexOf('<DashboardView');
  assert.ok(at >= 0, 'renders <DashboardView />');
  const view = page.slice(at);
  for (const prop of [
    'plan',
    'review',
    'week',
    'progress',
    'today',
    'timeZone',
    'hero',
    'notifications',
    'locale',
    'challenges',
  ])
    assert.match(view, new RegExp(`\\b${prop}=\\{`), prop);
  assert.match(view, /notifications=\{\s*<NotificationsCard\b/);
});

test('AC30: the view and its helpers never reach the inventory or the catalog', () => {
  const view = read('./dashboard/dashboard-view.tsx');
  assert.doesNotMatch(view, /^\s*['"]use client['"]/);
  assert.doesNotMatch(view, /from '\.\.\/page-content'|<PageContent\b/);
  for (const path of [
    './habits-blocks.tsx',
    './habits-view.ts',
    './planner-timer.ts',
  ])
    assert.doesNotMatch(
      read(path),
      /inventory|stage-catalog|first-lesson|\.json['"]/,
      path,
    );
});

test('AC31: the dashboard makes no write call and the actions are unchanged', () => {
  for (const path of ['./dashboard/dashboard-view.tsx', './dashboard/page.tsx'])
    assert.doesNotMatch(
      read(path),
      /startStudySession|updateStudySession|saveLessonProgress|method:\s*'(PUT|POST|PATCH|DELETE)'|\bfetch\(/,
      path,
    );
  const actions = read('./dashboard/actions.ts');
  const exported = [
    ...actions.matchAll(/export\s+(?:async\s+)?(?:function|const)\s+(\w+)/g),
  ]
    .map((m) => m[1])
    .sort();
  assert.deepEqual(exported, [
    'comparison',
    'history',
    'loadNotificationsAction',
    'markAllNotificationsReadAction',
    'markNotificationReadAction',
    'setNotificationSwitchAction',
    // #179 AC 4: the read-only /health probe for the waking panel.
    'wakeApiAction',
  ]);
});

// --- AC24-AC26: stylesheet -----------------------------------------------------

// A small stylesheet reader (as in lesson-workspace.test.ts): top-level rules
// and the rules inside @media blocks, in source order.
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
const rules = parseCss(read('./styles.css'));
/** The cascaded value of `prop` for exactly `selector` at a viewport width. */
function value(selector: string, prop: string, width: number) {
  let found: string | undefined;
  for (const rule of rules)
    if (rule.selectors.includes(selector) && applies(rule.media, width))
      for (const [name, val] of rule.decls) if (name === prop) found = val;
  return found;
}
const dashboardRules = rules.filter((rule) =>
  rule.selectors.some((selector) => /\.dashboard-/.test(selector)),
);
const squash = (text: string | undefined) => text?.replace(/\s+/g, '');

test('AC24: two columns with named areas from 1100px, one column below, no order overrides', () => {
  assert.equal(
    squash(value('.dashboard-grid', 'grid-template-columns', 1440)),
    'minmax(0,1fr)minmax(0,27.5rem)',
  );
  assert.equal(
    squash(value('.dashboard-grid', 'grid-template-columns', 1100)),
    'minmax(0,1fr)minmax(0,27.5rem)',
  );
  assert.equal(
    value('.dashboard-grid', 'grid-template-areas', 1440)
      ?.replace(/"/g, "'")
      .replace(/\s+/g, ' '),
    "'hero goal' 'progress weekly' 'next notifications'",
  );
  assert.equal(
    value('.dashboard-grid', 'gap', 1440) ??
      value('.dashboard-grid', 'column-gap', 1440),
    '1.25rem',
  );
  assert.equal(value('.dashboard-grid', 'align-items', 1440), 'start');
  for (const width of [320, 600, 1099])
    assert.doesNotMatch(
      value('.dashboard-grid', 'grid-template-columns', width) ?? '',
      /27\.5rem/,
      `${width}px is one column`,
    );
  for (const rule of dashboardRules)
    for (const [prop, val] of rule.decls) {
      assert.notEqual(prop, 'order', rule.selectors.join(', '));
      if (prop === 'flex-direction') assert.doesNotMatch(val!, /reverse/);
    }
  assert.ok(
    dashboardRules.some((rule) =>
      rule.decls.some(
        ([prop, val]) => prop === 'overflow-wrap' && val === 'anywhere',
      ),
    ),
    'long titles wrap',
  );
});

test('AC4, AC5 and AC25: the hero is accent-filled, 28px, elevated and plain; its failed state is a tonal surface', () => {
  const fill = (selector: string) =>
    value(selector, 'background', 1440) ??
    value(selector, 'background-color', 1440);
  assert.equal(fill('.dashboard-hero'), 'var(--accent)');
  assert.equal(value('.dashboard-hero', 'color', 1440), 'var(--surface)');
  assert.equal(value('.dashboard-hero', 'border-radius', 1440), '28px');
  assert.ok(value('.dashboard-hero', 'box-shadow', 1440), 'elevation');
  for (const rule of dashboardRules.filter((r) =>
    r.selectors.some((s) => s.includes('dashboard-hero')),
  ))
    for (const [, val] of rule.decls)
      assert.doesNotMatch(val!, /gradient|url\(/, rule.selectors.join(', '));
  assert.ok(
    dashboardRules.some(
      (rule) =>
        rule.selectors.some(
          (s) =>
            /^\.dashboard-hero\S/.test(s) || /\.dashboard-hero\.\S/.test(s),
        ) &&
        rule.decls.some(
          ([prop, val]) =>
            /^background(-color)?$/.test(prop!) &&
            val === 'var(--surface-container-high)',
        ) &&
        rule.decls.some(
          ([prop, val]) => prop === 'color' && val === 'var(--text)',
        ),
    ),
    'a failed-hero variant on --surface-container-high with --text',
  );
});

test('AC25: dashboard CSS uses tokens, logical properties and shape-scale radii only', () => {
  assert.ok(dashboardRules.length > 10, 'dashboard rules found');
  for (const rule of dashboardRules)
    for (const [prop, val] of rule.decls) {
      const where = `${rule.selectors.join(', ')} { ${prop}: ${val} }`;
      const v =
        prop === 'box-shadow'
          ? val!.replace(/rgb\(0 0 0 \/ [\d.]+\)/g, '')
          : val!;
      assert.doesNotMatch(
        v,
        /#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?|hwb|lab|lch|oklch)\(/,
        where,
      );
      if (/color|background|border|outline|fill|stroke/.test(prop!))
        assert.doesNotMatch(
          v,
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

test('AC26: a visible focus ring on the hero, no ring removed, and 44px actions on narrow screens', () => {
  assert.ok(
    dashboardRules.some(
      (rule) =>
        rule.selectors.some(
          (s) => s.includes('.dashboard-hero') && s.includes(':focus-visible'),
        ) && rule.decls.some(([prop]) => /^outline|^box-shadow$/.test(prop!)),
    ),
    'a hero focus-visible rule',
  );
  for (const rule of dashboardRules)
    for (const [prop, val] of rule.decls)
      if (prop === 'outline' || prop === 'outline-style')
        assert.doesNotMatch(val!, /^(none|0)$/, rule.selectors.join(', '));
  assert.ok(
    dashboardRules.some(
      (rule) =>
        applies(rule.media, 600) &&
        rule.decls.some(
          ([prop, val]) =>
            prop === 'min-block-size' &&
            /^[\d.]+(px|rem)$/.test(val!) &&
            px(val!) >= 44,
        ),
    ),
    'actions at least 44px tall at 600px',
  );
});

// --- #187 item 3 (fix187 AC 16): `streak: null` now means "could not be read" --
// Contract: .abdy/jobs/fix187/spec.md. The key streakSoon is renamed to
// streakUnavailable; a streak of 0 keeps the existing labels.

const unavailable = {
  en: "Streak isn't available right now.",
  ar: 'سلسلة الأيام غير متاحة الآن.',
} as const;

test('AC16 (fix187): habitsText renames streakSoon to streakUnavailable in both languages', () => {
  for (const locale of ['en', 'ar'] as const) {
    const copy = habitsText[locale] as Record<string, unknown>;
    assert.equal(copy.streakUnavailable, unavailable[locale], locale);
    assert.ok(!('streakSoon' in copy), `${locale}: streakSoon is gone`);
  }
});

test('AC16 (fix187): the goal card says the streak is unavailable for null or absent, and keeps 0-day labels for zero', async () => {
  const goal = { en: GOAL, ar: 'هدفك اليومي' } as const;
  for (const locale of ['en', 'ar'] as const) {
    for (const streak of [null, undefined]) {
      const text = textOf(
        card(
          await render({ locale, week: ok(weekData({ streak })) }),
          goal[locale],
        ),
      );
      assert.ok(text.includes(unavailable[locale]), `${locale} ${streak}`);
      assert.doesNotMatch(text, /coming soon|قادمة قريبًا|day streak/);
    }
    const zero = textOf(
      card(
        await render({
          locale,
          week: ok(weekData({ streak: { current: 0, longest: 0 } })),
        }),
        goal[locale],
      ),
    );
    assert.ok(
      zero.includes(locale === 'en' ? '0-day streak' : 'سلسلة 0 يوم'),
      `${locale}: zero label`,
    );
    assert.ok(
      !zero.includes(unavailable[locale]),
      `${locale}: zero is a streak`,
    );
  }
});

test('AC16 (fix187): WeeklyCard shows the unavailable hint for null and the number for zero, in both languages', async () => {
  const Weekly = await component('./habits-blocks', 'WeeklyCard');
  const label = { en: 'Streak', ar: 'سلسلة الأيام' } as const;
  for (const locale of ['en', 'ar'] as const) {
    for (const streak of [null, undefined]) {
      const html = wrap(
        createElement(Weekly, {
          locale,
          result: ok(weekData({ streak })),
        } as never),
      );
      const text = textOf(html);
      assert.ok(
        text.includes(`${label[locale]} ${unavailable[locale]}`),
        `${locale} ${streak}`,
      );
      assert.match(html, /<span class="hint">/);
      assert.doesNotMatch(text, /coming soon|قادمة قريبًا/);
    }
    const zero = textOf(
      wrap(
        createElement(Weekly, {
          locale,
          result: ok(weekData({ streak: { current: 0, longest: 0 } })),
        } as never),
      ),
    );
    assert.ok(zero.includes(`${label[locale]} 0`), `${locale}: Streak 0`);
    assert.ok(!zero.includes(unavailable[locale]));
  }
});

test('AC16 (fix187): the two readers use streakUnavailable and nothing reads streakSoon', () => {
  for (const path of [
    './habits-blocks.tsx',
    './dashboard/dashboard-view.tsx',
    './habits-view.ts',
    './progress/progress-view.tsx',
  ]) {
    const code = readFileSync(new URL(path, import.meta.url), 'utf8');
    assert.ok(!code.includes('streakSoon'), path);
  }
  for (const path of ['./habits-blocks.tsx', './dashboard/dashboard-view.tsx'])
    assert.ok(
      readFileSync(new URL(path, import.meta.url), 'utf8').includes(
        'streakUnavailable',
      ),
      path,
    );
});
