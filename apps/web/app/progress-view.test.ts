import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import Module from 'node:module';
import { fileURLToPath } from 'node:url';
import * as React from 'react';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import {
  communityConfig,
  type ProgressResponse,
  type ReviewQueueResponse,
  type RoadmapResponse,
  type WeeklySummaryResponse,
} from '@elzero/shared';
import { certificateText } from './certificate/certificate-text';
import { habitsText } from './habits-view';
import { roadmapText } from './roadmap/roadmap-copy';
import type { StageSummary } from './roadmap/stage-model';

// #82b (/progress, Figma Progress frames) AC 1-36. Contract:
// .abdy/jobs/82b/tests.md.
//
// apps/web/app/progress/progress-view.tsx (server module, no 'use client')
// exports:
// - ProgressView({ locale, week, eta, review, progress, roadmap, summaries }):
//   week/eta/review/progress/roadmap are the getWeeklySummary(), getEta(),
//   getReviewQueue(), getProgress() and getRoadmap() results; summaries is the
//   stageSummaries() record built by the page (or {}).
// - ProgressHeader({ locale, progress? }): the header; no chip without progress.
// - ProgressSignedOut({ locale }).
// apps/web/app/track-cards.tsx (server module) exports TrackCard, CardHead,
// CardFailed (moved from the dashboard view), WeightedCard and SelfReportCard.
// Class names the tests read: progress-page (the page section),
// progress-header (the header), progress-release-chip (the header chip),
// progress-stats (the four summary cards), dashboard-track (each summary
// card), dashboard-track-percent (the large number slot),
// progress-track-neutral (Weighted and Self-reported cards), progress-details
// (the breakdown + evidence row), progress-table, progress-stage-table,
// progress-table-wrap (the stage table wrapper), habits-grid (kept cards).

// --- Harness -----------------------------------------------------------------

// The .tsx files run as CommonJS under tsx with classic JSX, so provide React
// globally and resolve @elzero/ui (exports has only an "import" condition) to
// its built entry, as dashboard-view.test.ts does. Build @elzero/ui first.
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
    .replace(/\s+([).,:;])/g, '$1')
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
  );
/** The first element carrying the whole class name `name`. */
function byClass(html: string, name: string): string {
  const match = classRe(name).exec(html);
  assert.ok(match, `no .${name}`);
  return outer(html, match.index);
}
const hasClass = (html: string, name: string) => classRe(name).test(html);
/** All elements carrying the whole class name `name`, in order. */
function allByClass(html: string, name: string): string[] {
  const re = new RegExp(classRe(name).source, 'g');
  return [...html.matchAll(re)].map((m) => outer(html, m.index));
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
const h2Id = (html: string, title: string) =>
  [...html.matchAll(/<h2\b([^>]*)>([\s\S]*?)<\/h2>/g)]
    .find((m) => textOf(m[2]!) === title)?.[1]!
    .match(/\bid="([^"]+)"/)?.[1];
const links = (html: string) =>
  [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map((m) => ({
    attrs: m[1]!,
    href: m[1]!.match(/href="([^"]*)"/)?.[1] ?? '',
    inner: m[2]!,
    text: textOf(m[2]!),
  }));
const linkTo = (html: string, text: string) =>
  links(html).find((entry) => entry.text === text);
const attr = (attrs: string, name: string) =>
  attrs.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1];
const progressbars = (html: string) =>
  [...html.matchAll(/<div\b([^>]*\brole="progressbar"[^>]*)>/g)].map(
    (m) => m[1]!,
  );
const headings = (html: string, levels = '12') =>
  [...html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/g)]
    .filter((m) => levels.includes(m[1]!))
    .map((m) => `h${m[1]} ${textOf(m[2]!)}`);
/** A table's column headers (th scope="col"), as text. */
const colHeads = (table: string) =>
  [...table.matchAll(/<th\b([^>]*\bscope="col"[^>]*)>([\s\S]*?)<\/th>/g)].map(
    (m) => textOf(m[2]!),
  );
type Cell = { tag: string; attrs: string; inner: string; text: string };
/** The body rows of a table, each as its cells. */
function bodyRows(table: string): Cell[][] {
  const body = table.match(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/)?.[1];
  assert.ok(body, 'a <tbody>');
  return [...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map((row) =>
    [...row[1]!.matchAll(/<(th|td)\b([^>]*)>([\s\S]*?)<\/\1>/g)].map((m) => ({
      tag: m[1]!,
      attrs: m[2]!,
      inner: m[3]!,
      text: textOf(m[3]!),
    })),
  );
}
/** dt/dd pairs of every <dl> in `html`, as [label, value, valueHtml]. */
const pairs = (html: string) =>
  [
    ...html.matchAll(
      /<dt\b[^>]*>([\s\S]*?)<\/dt>\s*<dd\b[^>]*>([\s\S]*?)<\/dd>/g,
    ),
  ].map((m) => [textOf(m[1]!), textOf(m[2]!), m[2]!] as const);
const table = (html: string) => outer(html, html.search(/<table\b/));

// --- Fixtures ----------------------------------------------------------------

const ok = <T>(data: T) => ({ ok: true as const, data });
const failed = (error: string) => ({ ok: false as const, error });

type Breakdown = NonNullable<ProgressResponse['completion']['core']>;
type Counts = { completed: number; required: number };
const breakdown = (
  completed: number,
  required: number,
  percent: number | null,
  parts: { lessons?: Counts; assignments?: Counts; quizzes?: Counts } = {},
): Breakdown => ({
  completed,
  required,
  percent,
  lessons: parts.lessons ?? { completed, required },
  assignments: parts.assignments ?? { completed: 0, required: 0 },
  quizzes: parts.quizzes ?? { completed: 0, required: 0 },
});
const coreDefault = () =>
  breakdown(30, 120, 25, {
    lessons: { completed: 25, required: 100 },
    assignments: { completed: 5, required: 15 },
    quizzes: { completed: 0, required: 5 },
  });
const fullDefault = () =>
  breakdown(40, 200, 20, {
    lessons: { completed: 33, required: 160 },
    assignments: { completed: 7, required: 30 },
    quizzes: { completed: 0, required: 10 },
  });
type Ratio = ProgressResponse['weighted']['full'];
const progressData = (
  extra: {
    core?: Breakdown | null;
    full?: Breakdown;
    weighted?: Ratio;
    version?: { label: string } | null;
    unclassified?: number;
    selfReport?: number;
  } = {},
): ProgressResponse => ({
  version: 'version' in extra ? extra.version! : { label: '2026.1' },
  completion: {
    core: 'core' in extra ? extra.core! : coreDefault(),
    full: extra.full ?? fullDefault(),
  },
  weighted: {
    weightSource: 'default',
    core: { completedWeight: 30, requiredWeight: 120, percent: 25 },
    full: extra.weighted ?? {
      completedWeight: 91,
      requiredWeight: 200,
      percent: 45.5,
    },
  },
  stageUnlock: {
    total: 8,
    unlocked: 3,
    percent: 37.5,
    states: { completed: 1, available: 2, locked: 4, unknown: 1 },
  },
  evidence: {
    bySource: { selfReport: extra.selfReport ?? 7, githubUrl: 3 },
    byVerification: { unverified: 8, verified: 2 },
  },
  unclassifiedStageCount: extra.unclassified ?? 0,
});
type Stage = RoadmapResponse['stages'][number];
const stage = (
  key: string,
  position: number,
  titleEn: string | null,
  titleAr: string | null,
  access: Stage['access'] = { state: 'unknown' },
): Stage => ({
  key,
  position,
  titleEn,
  titleAr,
  quiz: { state: 'unknown' },
  access,
});
const lockedPreview = 'Preview text from the access source';
const roadmapData = (): RoadmapResponse => ({
  version: { label: '2026.1' },
  stages: [
    stage('reactjs', 1, 'React', 'رياكت'),
    stage('css', 2, 'CSS', null, { state: 'locked', preview: lockedPreview }),
    stage('html', 3, 'HTML', 'لغة HTML'),
    stage('node js', 4, 'Node', null),
    stage('sass', 5, 'Sass', null),
  ],
});
const summariesData = (): Record<string, StageSummary> => ({
  reactjs: { classification: 'extra', lessonCount: 2, assignmentCount: 1 },
  css: { classification: 'main', lessonCount: 11, assignmentCount: 3 },
  html: { classification: 'main', lessonCount: 37, assignmentCount: 12 },
  'node js': {
    classification: 'unknown',
    lessonCount: null,
    assignmentCount: null,
  },
  sass: { classification: 'extra', lessonCount: 1, assignmentCount: 2 },
});
const reviewData = (): ReviewQueueResponse => ({
  items: ['01', '02', '03', '04', '05'].map((n, index) => ({
    lessonKey: `html.lesson-${n}`,
    title: `Review ${n}`,
    updatedAt: `2026-02-${String(10 + index)}T10:00:00.000Z`,
  })),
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

type Props = Record<string, unknown>;
const baseProps = (): Props => ({
  locale: 'en',
  week: ok(weekData()),
  eta: ok({ status: 'insufficient_data' }),
  review: ok(reviewData()),
  progress: ok(progressData()),
  roadmap: ok(roadmapData()),
  summaries: summariesData(),
});
async function render(extra: Props = {}) {
  const View = await component('./progress/progress-view', 'ProgressView');
  return wrap(createElement(View, { ...baseProps(), ...extra } as never));
}

const SUMMARY = 'Progress summary';
const BREAKDOWN = 'Required items in detail';
const EVIDENCE = 'Evidence';
const STAGES = 'Stages and required items';
const AR = {
  summary: 'ملخص التقدم',
  breakdown: 'تفاصيل العناصر المطلوبة',
  evidence: 'الأدلة',
  stages: 'المراحل والعناصر المطلوبة',
};
const CORE = 'Core Track (main courses)';
const FULL = 'Full Track (main + extra)';
const WEIGHTED = 'Weighted progress';
const SELF = 'Lessons you marked complete';
const summary = (html: string) => byClass(html, 'progress-stats');
/** The four summary cards, in DOM order. */
const tracks = (html: string) => allByClass(summary(html), 'dashboard-track');
const trackTitled = (html: string, title: string) => {
  const found = tracks(html).find(
    (box) =>
      textOf(box.match(/<h3\b[^>]*>([\s\S]*?)<\/h3>/)?.[1] ?? '') === title,
  );
  assert.ok(found, `no summary card "${title}"`);
  return found;
};
const stageTable = (html: string) => byClass(html, 'progress-stage-table');

const descriptionEn =
  'Simple and weighted progress are shown separately, and what you reported yourself is kept apart from what is verified.';
const descriptionAr =
  'نعرض التقدم البسيط والموزون كلًّا على حدة، ونفصل ما أقررت به بنفسك عمّا تم توثيقه.';
const completionNoteEn =
  'Completion counts the lessons you marked complete and the assignments you submitted; it does not mean they are verified.';
const completionNoteAr =
  'يُحسب الإكمال من الدروس التي علّمتها مكتملة والتكليفات التي أرسلتها، ولا يعني ذلك أنها موثّقة.';
const quizNoteEn =
  'Quiz results are not recorded yet, so no quiz counts as completed.';
const quizNoteAr =
  'نتائج الاختبارات لا تُسجَّل بعد، لذلك لا يُحسب أي اختبار مكتملًا.';
const evidenceNoteEn =
  'Elzero scores and GitHub links are never verified automatically.';
const evidenceNoteAr = 'لا نوثّق درجات Elzero أو روابط GitHub تلقائيًا.';
const stagesNoteEn =
  'Per-stage status and scores are not shown until verified evidence exists.';
const stagesNoteAr = 'لا نعرض حالة أو درجة لكل مرحلة قبل توفر أدلة موثّقة.';

// --- AC1-AC4: header, milestone and order -------------------------------------

test('AC2: own header with the eyebrow dot, h1, description and the release chip (EN)', async () => {
  const html = await render();
  assert.match(
    html,
    /<section\b[^>]*\bclass="(?=[^"]*\bpage-content\b)(?=[^"]*\bprogress-page\b)[^"]*"/,
  );
  const header = byClass(html, 'progress-header');
  const h1s = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/g)];
  assert.equal(h1s.length, 1, 'one h1');
  assert.equal(textOf(h1s[0]![1]!), 'Progress and skill evidence');
  assert.ok(header.includes('<h1'), 'the h1 is in the header');
  const eyebrow = html.indexOf('Transparent progress');
  assert.ok(eyebrow >= 0 && eyebrow < h1s[0]!.index, 'eyebrow before the h1');
  assert.match(
    header,
    /class="[^"]*\beyebrow\b[^"]*"[^>]*>\s*<span\b[^>]*aria-hidden="true"/,
    'the eyebrow starts with a decorative dot',
  );
  assert.ok(textOf(header).includes(descriptionEn), 'description');
  const chip = byClass(header, 'progress-release-chip');
  assert.equal(textOf(chip), 'Content release: 2026.1');
  assert.match(chip, /Content release: <bdi\b[^>]*>2026\.1<\/bdi>/);
  assert.doesNotMatch(
    textOf(html),
    /PRD|§|Active version|النسخة النشطة|v1\.\d/,
  );
});

test('AC2: the Arabic header and chip', async () => {
  const html = await render({ locale: 'ar' });
  const header = byClass(html, 'progress-header');
  const text = textOf(header);
  assert.ok(text.includes('الشفافية في التقدم'), 'eyebrow');
  assert.equal(
    textOf(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/)![1]!),
    'تحليل التقدم وأدلة المهارات',
  );
  assert.ok(text.includes(descriptionAr), 'description');
  const chip = byClass(header, 'progress-release-chip');
  assert.equal(textOf(chip), 'إصدار المحتوى: 2026.1');
  assert.match(chip, /<bdi\b[^>]*>2026\.1<\/bdi>/);
  assert.doesNotMatch(textOf(html), /PRD|النسخة النشطة/);
});

test('AC2: the chip without a published release, and no chip when progress failed', async () => {
  const none = await render({
    progress: ok(progressData({ version: null })),
  });
  assert.equal(
    textOf(byClass(byClass(none, 'progress-header'), 'progress-release-chip')),
    'No published release yet',
  );
  const arNone = await render({
    locale: 'ar',
    progress: ok(progressData({ version: null })),
  });
  assert.equal(
    textOf(
      byClass(byClass(arNone, 'progress-header'), 'progress-release-chip'),
    ),
    'لا يوجد إصدار منشور بعد',
  );
  for (const error of ['unavailable', 'unauthenticated']) {
    const html = await render({ progress: failed(error) });
    assert.equal(hasClass(html, 'progress-release-chip'), false, error);
    assert.doesNotMatch(
      textOf(byClass(html, 'progress-header')),
      /Content release|No published release/,
      error,
    );
  }
});

test('AC1 and AC3: the view keeps MilestoneCelebration with the same props, after the header', () => {
  const source = read('./progress/progress-view.tsx');
  assert.doesNotMatch(source, /^\s*['"]use client['"]/);
  assert.doesNotMatch(source, /<PageContent\b|from '\.\.\/page-content'/);
  const element = source.match(/<MilestoneCelebration\b[\s\S]*?\/>/);
  assert.ok(element, '<MilestoneCelebration />');
  for (const prop of ['percent', 'curriculum', 'locale'])
    assert.match(element[0], new RegExp(`\\b${prop}=\\{`), prop);
  assert.match(element[0], /completion\.full\.percent/);
  assert.match(element[0], /version\?\.label/);
});

test('AC4: DOM order header, summary, details row (breakdown, evidence), stages, kept cards, certificate', async () => {
  const html = await render();
  const at = (needle: string | RegExp) => {
    const index =
      typeof needle === 'string' ? html.indexOf(needle) : html.search(needle);
    assert.ok(index >= 0, String(needle));
    return index;
  };
  const order = [
    at('<h1'),
    at(classRe('progress-stats')),
    at(classRe('progress-details')),
    at(`>${BREAKDOWN}</h2>`),
    at(`>${EVIDENCE}</h2>`),
    at(`>${STAGES}</h2>`),
    at(classRe('habits-grid')),
    at('href="/certificate"'),
  ];
  assert.deepEqual(
    [...order].sort((a, b) => a - b),
    order,
    'header → summary → breakdown → evidence → stages → kept → certificate',
  );
  const details = byClass(html, 'progress-details');
  assert.ok(details.includes(`>${BREAKDOWN}</h2>`), 'breakdown in the row');
  assert.ok(details.includes(`>${EVIDENCE}</h2>`), 'evidence in the row');
  assert.ok(!details.includes(`>${STAGES}</h2>`), 'stages below the row');
});

// --- AC5-AC11: summary cards -------------------------------------------------

test('AC5: a summary section named by a hidden h2 holds four sub-cards with h3 titles in order', async () => {
  const html = await render();
  assert.match(html, /<section\b[^>]*aria-labelledby="progress-summary-title"/);
  assert.match(
    html,
    /<h2\b(?=[^>]*\bid="progress-summary-title")(?=[^>]*\bclass="[^"]*\bvisually-hidden\b)[^>]*>Progress summary<\/h2>/,
  );
  const section = card(html, SUMMARY);
  assert.ok(section.includes('progress-stats'), 'the cards are in the section');
  const titles = tracks(html).map((box) =>
    textOf(box.match(/<h3\b[^>]*>([\s\S]*?)<\/h3>/)?.[1] ?? ''),
  );
  assert.deepEqual(titles, [CORE, FULL, WEIGHTED, SELF]);
  const ar = await render({ locale: 'ar' });
  assert.match(ar, /id="progress-summary-title"[^>]*>ملخص التقدم<\/h2>/);
  assert.deepEqual(
    tracks(ar).map((box) =>
      textOf(box.match(/<h3\b[^>]*>([\s\S]*?)<\/h3>/)?.[1] ?? ''),
    ),
    [
      'المسار الأساسي (Core)',
      'المسار الكامل (Full)',
      'التقدم الموزون',
      'دروس أقررت بإكمالها',
    ],
  );
});

test('AC6 and AC7: Core, Full and Weighted floor the percent (99.6 → 99) with named bars', async () => {
  const html = await render({
    progress: ok(
      progressData({
        core: breakdown(249, 250, 99.6),
        full: breakdown(249, 250, 99.6),
        weighted: { completedWeight: 249, requiredWeight: 250, percent: 99.6 },
      }),
    ),
  });
  const box = summary(html);
  assert.equal(
    (box.match(/<bdi dir="ltr">99%<\/bdi>/g) ?? []).length,
    3,
    'Core, Full and Weighted read 99%',
  );
  assert.doesNotMatch(textOf(box), /100%|99\.6/);
  const bars = progressbars(box);
  assert.deepEqual(
    bars.map((bar) => attr(bar, 'aria-label')),
    [`${CORE}: 99%`, `${FULL}: 99%`, `${WEIGHTED}: 99%`],
  );
  for (const bar of bars) assert.equal(attr(bar, 'aria-valuenow'), '99');
  assert.equal(
    (textOf(box).match(/249 \/ 250 required items/g) ?? []).length,
    2,
  );
  const ar = summary(
    await render({
      locale: 'ar',
      progress: ok(
        progressData({
          weighted: {
            completedWeight: 249,
            requiredWeight: 250,
            percent: 99.6,
          },
        }),
      ),
    }),
  );
  assert.ok(
    progressbars(ar).some(
      (bar) => attr(bar, 'aria-label') === 'التقدم الموزون: 99%',
    ),
    'the Arabic weighted bar label',
  );
  assert.match(textOf(ar), /30 \/ 120 عنصرًا مطلوبًا/);
});

test('AC7: the Weighted card states default weights and claims no weighting', async () => {
  const en = trackTitled(await render(), WEIGHTED);
  assert.match(en, /<bdi dir="ltr">45%<\/bdi>/);
  assert.ok(
    textOf(en).includes('Default weights: every item counts 1'),
    'EN footer',
  );
  const ar = trackTitled(await render({ locale: 'ar' }), 'التقدم الموزون');
  assert.ok(textOf(ar).includes('أوزان افتراضية: كل عنصر بوزن 1'), 'AR footer');
  for (const locale of ['en', 'ar']) {
    const text = textOf(summary(await render({ locale })));
    assert.doesNotMatch(text, /weighted higher|Projects|أعلى|المشاريع/i);
  }
});

test('AC8: the Self-reported card shows the count in the number slot, no bar and no percent', async () => {
  const html = await render({ progress: ok(progressData({ selfReport: 7 })) });
  const box = trackTitled(html, SELF);
  const slot = byClass(box, 'dashboard-track-percent');
  assert.match(slot, /<bdi dir="ltr">7<\/bdi>/);
  assert.doesNotMatch(textOf(box), /%/);
  assert.equal(progressbars(box).length, 0, 'no bar');
  assert.ok(
    textOf(box).includes('Unverified, not counted as verification'),
    'EN footer',
  );
  const ar = trackTitled(await render({ locale: 'ar' }), 'دروس أقررت بإكمالها');
  assert.match(
    byClass(ar, 'dashboard-track-percent'),
    /<bdi dir="ltr">7<\/bdi>/,
  );
  assert.ok(textOf(ar).includes('غير موثَّق ولا يُحسب كتحقق'), 'AR footer');
});

test('AC6 and AC7: Core null, no required items and the unclassified count; never 0%', async () => {
  const coreless = summary(
    await render({
      progress: ok(progressData({ core: null, unclassified: 3 })),
    }),
  );
  const core = trackTitled(coreless, CORE);
  assert.match(textOf(core), /Not available yet/);
  assert.match(textOf(core), /3 stages are not classified yet/);
  assert.equal(progressbars(core).length, 0);
  assert.doesNotMatch(textOf(core), /%/);

  const empty = await render({
    progress: ok(
      progressData({
        core: breakdown(0, 0, null),
        full: breakdown(0, 0, null),
        weighted: { completedWeight: 0, requiredWeight: 0, percent: null },
      }),
    ),
  });
  const box = summary(empty);
  assert.equal(
    (textOf(box).match(/No required items yet/g) ?? []).length,
    3,
    'Core, Full and Weighted',
  );
  assert.equal(progressbars(box).length, 0);
  assert.doesNotMatch(textOf(empty), /\b0%/);

  const ar = textOf(
    summary(
      await render({
        locale: 'ar',
        progress: ok(
          progressData({
            core: null,
            unclassified: 3,
            full: breakdown(0, 0, null),
            weighted: { completedWeight: 0, requiredWeight: 0, percent: null },
          }),
        ),
      }),
    ),
  );
  assert.match(ar, /غير متاح بعد/);
  assert.match(ar, /3 مراحل لم تُصنَّف بعد/);
  assert.equal((ar.match(/لا توجد عناصر مطلوبة بعد/g) ?? []).length, 2);
});

test('AC6-AC8: no published release shows the no-release text in all four cards and no numbers', async () => {
  const html = await render({ progress: ok(progressData({ version: null })) });
  const box = summary(html);
  assert.equal(
    (textOf(box).match(/No published release yet/g) ?? []).length,
    4,
  );
  assert.equal(progressbars(box).length, 0);
  assert.doesNotMatch(textOf(box), /\d/);
  const ar = summary(
    await render({
      locale: 'ar',
      progress: ok(progressData({ version: null })),
    }),
  );
  assert.equal((textOf(ar).match(/لا يوجد إصدار منشور بعد/g) ?? []).length, 4);
});

test('AC9: one muted completion note under the cards, only with a release', async () => {
  const html = await render();
  const note = html.indexOf(completionNoteEn);
  const stats = html.search(classRe('progress-stats'));
  assert.ok(note > stats, 'after the cards');
  assert.ok(
    note > stats + summary(html).length - 1,
    'outside the cards, under them',
  );
  assert.ok(note < html.indexOf(`>${BREAKDOWN}</h2>`), 'before the details');
  assert.ok(textOf(await render({ locale: 'ar' })).includes(completionNoteAr));
  for (const state of [
    { progress: ok(progressData({ version: null })) },
    { progress: failed('unavailable') },
  ])
    assert.ok(!textOf(await render(state)).includes(completionNoteEn));
});

test('AC6: the community link sits on Full only at the join threshold', async () => {
  const at = communityConfig.joinThresholdPct;
  const join = summary(
    await render({
      progress: ok(progressData({ full: breakdown(100, 200, at) })),
    }),
  );
  assert.equal(
    linkTo(trackTitled(join, FULL), 'You can join the optional community')
      ?.href,
    '/community',
  );
  assert.equal(
    links(join).filter((entry) => entry.href === '/community').length,
    1,
  );
  const below = await render({
    progress: ok(progressData({ full: breakdown(99, 200, at - 0.1) })),
  });
  assert.equal(
    links(below).some((entry) => entry.href === '/community'),
    false,
  );
});

test('AC11 and AC25: a failed progress request shows one sign-in hint or banner and no numbers; the page still renders', async () => {
  const out = await render({ progress: failed('unauthenticated') });
  const outBox = card(out, SUMMARY);
  assert.ok(textOf(outBox).includes(habitsText.en.signIn));
  const down = await render({ progress: failed('unavailable') });
  const downBox = card(down, SUMMARY);
  assert.equal((downBox.match(/class="ui-banner ui-tone-/g) ?? []).length, 1);
  assert.ok(textOf(downBox).includes(habitsText.en.error));
  for (const box of [outBox, downBox]) {
    assert.equal(progressbars(box).length, 0);
    assert.doesNotMatch(textOf(box), /\d/);
  }
  for (const title of [STAGES, 'This week', 'Estimated finish', 'Review later'])
    card(down, title);
  assert.ok(bodyRows(stageTable(down)).length === 5, 'the stage table stays');
});

// --- AC12-AC14: breakdown and evidence ---------------------------------------

test('AC12: the breakdown table has Core and Full columns, three row headers and "c / r" cells with data-label', async () => {
  const html = await render();
  const box = card(html, BREAKDOWN);
  assert.match(
    box.slice(0, box.indexOf('<h2')),
    /<svg\b[^>]*aria-hidden="true"/,
    'checklist icon before the h2',
  );
  const t = table(box);
  assert.match(t, /^<table\b[^>]*\bclass="[^"]*\bprogress-table\b/);
  assert.equal(
    attr(t.match(/^<table\b([^>]*)>/)![1]!, 'aria-labelledby'),
    h2Id(html, BREAKDOWN),
  );
  assert.deepEqual(colHeads(t).slice(-2), ['Core', 'Full']);
  const rows = bodyRows(t);
  assert.deepEqual(
    rows.map((row) => [
      row[0]!.tag,
      attr(row[0]!.attrs, 'scope'),
      row[0]!.text,
    ]),
    [
      ['th', 'row', 'Lessons'],
      ['th', 'row', 'Assignments'],
      ['th', 'row', 'Quizzes'],
    ],
  );
  assert.deepEqual(
    rows.map((row) => row.slice(1).map((cell) => cell.text)),
    [
      ['25 / 100', '33 / 160'],
      ['5 / 15', '7 / 30'],
      ['0 / 5', '0 / 10'],
    ],
  );
  for (const row of rows) {
    assert.deepEqual(
      row.slice(1).map((cell) => [cell.tag, attr(cell.attrs, 'data-label')]),
      [
        ['td', 'Core'],
        ['td', 'Full'],
      ],
    );
    for (const cell of row.slice(1))
      assert.match(cell.inner, /<bdi dir="ltr">\d+ \/ \d+<\/bdi>/);
  }
});

test('AC12: the Arabic breakdown headers, rows and data-labels', async () => {
  const html = await render({ locale: 'ar' });
  const t = table(card(html, AR.breakdown));
  assert.deepEqual(colHeads(t).slice(-2), ['الأساسي (Core)', 'الكامل (Full)']);
  const rows = bodyRows(t);
  assert.deepEqual(
    rows.map((row) => row[0]!.text),
    ['الدروس', 'التكليفات', 'الاختبارات'],
  );
  assert.deepEqual(
    rows[0]!.slice(1).map((cell) => attr(cell.attrs, 'data-label')),
    ['الأساسي (Core)', 'الكامل (Full)'],
  );
});

test('AC12: Core null cells, and the quiz note only when quizzes are required', async () => {
  const html = await render({ progress: ok(progressData({ core: null })) });
  const box = card(html, BREAKDOWN);
  const rows = bodyRows(table(box));
  assert.deepEqual(
    rows.map((row) => row[1]!.text),
    ['Not available yet', 'Not available yet', 'Not available yet'],
  );
  assert.deepEqual(
    rows.map((row) => row[2]!.text),
    ['33 / 160', '7 / 30', '0 / 10'],
  );
  assert.ok(textOf(box).includes(quizNoteEn), 'quiz note with quizzes');
  assert.ok(
    textOf(card(await render({ locale: 'ar' }), AR.breakdown)).includes(
      quizNoteAr,
    ),
  );
  const noQuiz = card(
    await render({
      progress: ok(
        progressData({
          core: breakdown(30, 120, 25),
          full: breakdown(40, 200, 20),
        }),
      ),
    }),
    BREAKDOWN,
  );
  assert.ok(!textOf(noQuiz).includes(quizNoteEn), 'no note without quizzes');
});

test('AC12: no release shows only the no-release text; an error shows CardFailed; neither has a table', async () => {
  const none = card(
    await render({ progress: ok(progressData({ version: null })) }),
    BREAKDOWN,
  );
  assert.ok(textOf(none).includes('No published release yet'));
  assert.doesNotMatch(none, /<table\b/);
  const down = card(
    await render({ progress: failed('unavailable') }),
    BREAKDOWN,
  );
  assert.match(down, /class="ui-banner\b/);
  assert.doesNotMatch(down, /<table\b/);
  const out = card(
    await render({ progress: failed('unauthenticated') }),
    BREAKDOWN,
  );
  assert.ok(textOf(out).includes(habitsText.en.signIn));
  assert.doesNotMatch(out, /<table\b/);
});

test('AC13: the evidence card lists GitHub submissions and verified/unverified records with the note', async () => {
  const html = await render();
  const box = card(html, EVIDENCE);
  assert.match(
    box.slice(0, box.indexOf('<h2')),
    /<svg\b[^>]*aria-hidden="true"/,
    'icon before the h2',
  );
  assert.match(box, /<dl\b/);
  assert.deepEqual(
    pairs(box).map(([label, value]) => [label, value]),
    [
      ['GitHub link submissions', '3'],
      ['Verified records', '2'],
      ['Unverified records', '8'],
    ],
  );
  for (const [, , inner] of pairs(box))
    assert.match(inner, /<bdi dir="ltr">\d+<\/bdi>/);
  assert.ok(textOf(box).includes(evidenceNoteEn), 'EN note');
  const ar = card(await render({ locale: 'ar' }), AR.evidence);
  assert.deepEqual(
    pairs(ar).map(([label, value]) => [label, value]),
    [
      ['تسليمات برابط GitHub', '3'],
      ['سجلات موثّقة', '2'],
      ['سجلات غير موثّقة', '8'],
    ],
  );
  assert.ok(textOf(ar).includes(evidenceNoteAr), 'AR note');
});

test('AC13: evidence with no release shows only the no-release text; an error shows CardFailed', async () => {
  const none = card(
    await render({ progress: ok(progressData({ version: null })) }),
    EVIDENCE,
  );
  assert.ok(textOf(none).includes('No published release yet'));
  assert.doesNotMatch(none, /<dl\b/);
  const down = card(
    await render({ progress: failed('unavailable') }),
    EVIDENCE,
  );
  assert.match(down, /class="ui-banner\b/);
  assert.doesNotMatch(down, /<dl\b/);
  assert.doesNotMatch(textOf(down), /\d/);
});

// --- AC15-AC19: stages card ----------------------------------------------------

test('AC15 and AC17: the stages card head, note and a four-column table named by its h2', async () => {
  const html = await render();
  const box = card(html, STAGES);
  assert.match(
    box.slice(0, box.indexOf('<h2')),
    /<svg\b[^>]*aria-hidden="true"/,
    'list icon before the h2',
  );
  const head = byClass(box, 'habits-card-head');
  assert.ok(head.includes(`>${STAGES}</h2>`), 'h2 in the head row');
  assert.ok(textOf(head).includes(stagesNoteEn), 'note in the head row');
  const t = stageTable(html);
  assert.match(t, /^<table\b[^>]*\bclass="[^"]*\bprogress-table\b/);
  assert.ok(box.includes(t), 'the table is in the stages card');
  assert.equal(
    attr(t.match(/^<table\b([^>]*)>/)![1]!, 'aria-labelledby'),
    h2Id(html, STAGES),
  );
  assert.deepEqual(colHeads(t), [
    'Course',
    'Type',
    'Required items (as stated by the source)',
    'Access',
  ]);
  assert.equal((t.match(/<th\b[^>]*scope="col"/g) ?? []).length, 4);
  assert.doesNotMatch(
    textOf(t.match(/<thead\b[\s\S]*?<\/thead>/)![0]),
    /Status|Evidence|Score/i,
  );
  const ar = await render({ locale: 'ar' });
  const arBox = card(ar, AR.stages);
  assert.ok(textOf(arBox).includes(stagesNoteAr), 'AR note');
  assert.deepEqual(colHeads(stageTable(ar)), [
    'الكورس',
    'التصنيف',
    'العناصر المطلوبة (حسب المصدر)',
    'الوصول',
  ]);
});

test('AC16: stage-access totals sit above the table, with no percent', async () => {
  const html = await render();
  const box = card(html, STAGES);
  const label = box.indexOf('Stage access (totals)');
  assert.ok(label >= 0, 'the totals label');
  const dl = box.search(/<dl\b/);
  assert.ok(
    dl > label && dl < box.indexOf('<table'),
    'totals before the table',
  );
  assert.deepEqual(
    pairs(box).map(([name, value]) => [name, value]),
    [
      ['Open stages', '3 / 8'],
      ['Completed', '1'],
      ['Available', '2'],
      ['Locked', '4'],
      ['Not determined yet', '1'],
    ],
  );
  assert.match(pairs(box)[0]![2], /<bdi dir="ltr">3 \/ 8<\/bdi>/);
  assert.doesNotMatch(
    textOf(box.slice(0, box.indexOf('<table'))),
    /%|37|38/,
    'no stage-access percent',
  );
  const ar = card(await render({ locale: 'ar' }), AR.stages);
  assert.ok(textOf(ar).includes('حالة الوصول للمراحل (إجمالي)'));
  assert.deepEqual(
    pairs(ar).map(([name]) => name),
    ['مراحل مفتوحة', 'مكتملة', 'متاحة', 'مقفولة', 'غير محددة بعد'],
  );
});

test('AC16 and AC19: totals are hidden on a progress error or no release; a roadmap error keeps them', async () => {
  for (const progress of [
    failed('unavailable'),
    ok(progressData({ version: null })),
  ]) {
    const box = card(await render({ progress }), STAGES);
    assert.doesNotMatch(box, /<dl\b/);
    assert.ok(!textOf(box).includes('Stage access (totals)'));
  }
  const broken = card(await render({ roadmap: failed('unavailable') }), STAGES);
  assert.ok(textOf(broken).includes('Stage access (totals)'));
  assert.equal(pairs(broken)[0]![1], '3 / 8');
});

test('AC18: rows follow Main by position, then Extra, then unclassified, each with a tile and one stage link', async () => {
  const html = await render();
  const rows = bodyRows(stageTable(html));
  assert.deepEqual(
    rows.map((row) => [
      row[0]!.tag,
      attr(row[0]!.attrs, 'scope'),
      row[0]!.text,
    ]),
    [
      ['th', 'row', 'CSS'],
      ['th', 'row', 'HTML'],
      ['th', 'row', 'React'],
      ['th', 'row', 'Sass'],
      ['th', 'row', 'Node'],
    ],
  );
  const stages = stageTable(html);
  const trs = [...stages.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].slice(1);
  assert.equal(trs.length, 5);
  for (const tr of trs)
    assert.equal(links(tr[1]!).length, 1, 'one link per row');
  assert.doesNotMatch(stages, /<tr\b[^>]*(onClick|onclick|role="link")/);
  assert.deepEqual(
    rows.map((row) => links(row[0]!.inner)[0]?.href),
    [
      '/roadmap/css',
      '/roadmap/html',
      '/roadmap/reactjs',
      '/roadmap/sass',
      '/roadmap/node%20js',
    ],
  );
  for (const row of rows) {
    const inner = row[0]!.inner;
    const tile = inner.search(/<span\b[^>]*aria-hidden="true"/);
    assert.ok(
      tile >= 0 && tile < inner.indexOf('<a'),
      'a tile before the link',
    );
    assert.match(links(inner)[0]!.inner, /<bdi\b[^>]*>[^<]+<\/bdi>/);
  }
  assert.match(
    rows[0]![0]!.inner,
    /var\(--skill-/,
    'a known stage is coloured',
  );
  const ar = bodyRows(stageTable(await render({ locale: 'ar' })));
  assert.deepEqual(
    ar.map((row) => row[0]!.text),
    ['CSS', 'لغة HTML', 'رياكت', 'Sass', 'Node'],
  );
});

test('AC18: a stage without titles falls back to its key', async () => {
  const roadmap = roadmapData();
  roadmap.stages = [stage('vue.js', 1, null, null)];
  const rows = bodyRows(
    stageTable(await render({ roadmap: ok(roadmap), summaries: {} })),
  );
  assert.equal(rows[0]![0]!.text, 'vue.js');
  assert.equal(links(rows[0]![0]!.inner)[0]!.href, '/roadmap/vue.js');
});

test('AC18: Type uses the roadmap badge classes and labels', async () => {
  // An unclassified stage keeps the neutral base badge (a "-unknown" modifier
  // has no rule either, so it is accepted).
  const badge = (cell: Cell) =>
    cell.inner
      .match(/<span\b[^>]*class="([^"]*)"/)?.[1]
      ?.replace(/ roadmap-badge-unknown$/, '');
  const rows = bodyRows(stageTable(await render()));
  assert.deepEqual(
    rows.map((row) => [badge(row[1]!), row[1]!.text]),
    [
      ['roadmap-badge roadmap-badge-main', 'Main'],
      ['roadmap-badge roadmap-badge-main', 'Main'],
      ['roadmap-badge roadmap-badge-extra', 'Extra'],
      ['roadmap-badge roadmap-badge-extra', 'Extra'],
      ['roadmap-badge', 'Unclassified'],
    ],
  );
  const arHtml = await render({ locale: 'ar' });
  assert.deepEqual(
    bodyRows(stageTable(arHtml)).map((row) => row[1]!.text),
    ['أساسية', 'أساسية', 'إضافية', 'إضافية', 'غير مصنّفة'],
  );
  assert.doesNotMatch(
    bodyRows(stageTable(arHtml))
      .map((row) => row[1]!.text)
      .join(' '),
    /\b(Main|Extra)\b/,
  );
});

test('AC18: Required items show the stated counts with Arabic plural forms, or "Not available yet"', async () => {
  const en = bodyRows(stageTable(await render()));
  assert.deepEqual(
    en.map((row) => row[2]!.text),
    [
      '11 lessons • 3 assignments',
      '37 lessons • 12 assignments',
      '2 lessons • 1 assignment',
      '1 lesson • 2 assignments',
      'Not available yet',
    ],
  );
  const ar = bodyRows(stageTable(await render({ locale: 'ar' })));
  assert.deepEqual(
    ar.map((row) => row[2]!.text),
    [
      '11 درسًا • 3 تكليفات',
      '37 درسًا • 12 تكليفًا',
      'درسان • تكليف واحد',
      'درس واحد • تكليفان',
      'غير متاح بعد',
    ],
  );
  const unknown = bodyRows(stageTable(await render({ summaries: {} })));
  for (const row of unknown) {
    assert.equal(row[1]!.text, 'Unclassified');
    assert.equal(row[2]!.text, 'Not available yet');
  }
});

test('AC18: Access shows the locked badge or "Not determined yet", never the preview text', async () => {
  const html = await render();
  const rows = bodyRows(stageTable(html));
  assert.match(
    rows[0]![3]!.inner,
    /<span\b[^>]*class="roadmap-badge roadmap-badge-warning"[^>]*>Locked \(preview only\)<\/span>/,
  );
  assert.deepEqual(
    rows.slice(1).map((row) => row[3]!.text),
    Array(4).fill('Not determined yet'),
  );
  for (const row of rows.slice(1))
    assert.doesNotMatch(row[3]!.inner, /roadmap-badge/);
  assert.ok(!html.includes(lockedPreview), 'no preview text on the page');
  const ar = bodyRows(stageTable(await render({ locale: 'ar' })));
  assert.equal(ar[0]![3]!.text, roadmapText.ar.locked);
  assert.equal(ar[1]![3]!.text, 'غير محدد بعد');
});

test('AC18 and AC27: every stage td carries data-label with its column name', async () => {
  for (const [locale, heads] of [
    ['en', ['Type', 'Required items (as stated by the source)', 'Access']],
    ['ar', ['التصنيف', 'العناصر المطلوبة (حسب المصدر)', 'الوصول']],
  ] as const) {
    const rows = bodyRows(stageTable(await render({ locale })));
    for (const row of rows) {
      assert.equal(row.length, 4, 'four cells');
      assert.deepEqual(
        row.slice(1).map((cell) => [cell.tag, attr(cell.attrs, 'data-label')]),
        heads.map((head) => ['td', head]),
      );
    }
  }
});

test('AC19: roadmap sign-in, error, empty and no-stages states', async () => {
  const out = card(
    await render({ roadmap: failed('unauthenticated') }),
    STAGES,
  );
  assert.ok(textOf(out).includes(roadmapText.en.login));
  assert.doesNotMatch(out, /<table\b/);
  const down = card(await render({ roadmap: failed('unavailable') }), STAGES);
  assert.match(down, /class="ui-banner\b/);
  assert.ok(textOf(down).includes(roadmapText.en.unavailable));
  assert.doesNotMatch(down, /<table\b/);
  const broken = card(await render({ roadmap: failed('failed') }), STAGES);
  assert.ok(textOf(broken).includes(roadmapText.en.error));
  const empty = card(
    await render({ roadmap: ok({ version: null, stages: [] }), summaries: {} }),
    STAGES,
  );
  assert.ok(textOf(empty).includes(roadmapText.en.empty));
  assert.doesNotMatch(empty, /<table\b/);
  const noStages = card(
    await render({
      roadmap: ok({ version: { label: '2026.1' }, stages: [] }),
      summaries: {},
    }),
    STAGES,
  );
  assert.ok(textOf(noStages).includes(roadmapText.en.noStages));
  assert.doesNotMatch(noStages, /<table\b/);
  const ar = card(
    await render({ locale: 'ar', roadmap: failed('unavailable') }),
    AR.stages,
  );
  assert.ok(textOf(ar).includes(roadmapText.ar.unavailable));
});

// --- AC20, AC32: honest text ---------------------------------------------------

test('AC20 and AC32: no enum codes, placement, score, XP, glyphs, emoji or raw template text in any state', async () => {
  const states: Props[] = [
    {},
    { progress: ok(progressData({ version: null })) },
    { progress: ok(progressData({ core: null, unclassified: 2 })) },
    { progress: failed('unavailable') },
    { roadmap: failed('unavailable') },
    { summaries: {} },
  ];
  for (const locale of ['en', 'ar'] as const)
    for (const state of states) {
      const html = await render({ locale, ...state });
      const where = `${locale} ${JSON.stringify(Object.keys(state))}`;
      // The two honest notes and the timer note name what is not shown.
      let text = textOf(html);
      for (const note of [
        habitsText[locale].timerNote,
        locale === 'en' ? evidenceNoteEn : evidenceNoteAr,
        locale === 'en' ? stagesNoteEn : stagesNoteAr,
      ])
        text = text.split(note).join(' ');
      assert.doesNotMatch(
        text,
        /learned_completed|platform_verified|in_progress|alternative_completion|completed_learning|completed_alternative|bypassed|\bnone\b/,
        where,
      );
      assert.doesNotMatch(text, /placement|score|mastery|\bXP\b/i, where);
      assert.doesNotMatch(text, /تحديد المستوى|نقاط خبرة|درجة|إتقان/, where);
      assert.doesNotMatch(text, /[✓✔→←⌘✕]|\p{Extended_Pictographic}/u, where);
      assert.doesNotMatch(text, /IC\(|\{\w+\}/, where);
      for (const svg of html.match(/<svg\b[^>]*>/g) ?? [])
        assert.match(svg, /aria-hidden="true"/, where);
    }
  const copy = read('./progress/progress-copy.ts');
  assert.doesNotMatch(copy, /[✓✔→←⌘✕]|\p{Extended_Pictographic}/u);
  assert.doesNotMatch(copy, /PRD|Active version|weighted higher/i);
});

// --- AC21-AC24: kept blocks, signed out, loading -------------------------------

test('AC21: Weekly, ETA and the full Review list stay in .habits-grid in that order', async () => {
  const html = await render();
  const grid = byClass(html, 'habits-grid');
  const ids = [...grid.matchAll(/<h2\b[^>]*\bid="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids, [
    'habits-weekly-title',
    'habits-eta-title',
    'habits-review-title',
  ]);
  const review = card(html, 'Review later');
  assert.equal(links(review).length, 5, 'the full review list, no limit');
  assert.ok(
    textOf(card(html, 'Estimated finish')).length > 'Estimated finish'.length,
  );
  assert.ok(textOf(card(html, 'This week')).includes('Items completed 5'));
});

test('AC21: EtaCard and ReviewBlock get the weekly head row with an icon before the same h2', async () => {
  const Eta = await component('./habits-blocks', 'EtaCard');
  const Review = await component('./habits-blocks', 'ReviewBlock');
  const cases = [
    [
      wrap(
        createElement(Eta, {
          locale: 'en',
          result: ok({ status: 'insufficient_data' }),
        } as never),
      ),
      '<h2 id="habits-eta-title">Estimated finish</h2>',
    ],
    [
      wrap(
        createElement(Eta, {
          locale: 'en',
          result: failed('unavailable'),
        } as never),
      ),
      '<h2 id="habits-eta-title">Estimated finish</h2>',
    ],
    [
      wrap(
        createElement(Review, {
          locale: 'en',
          result: ok(reviewData()),
        } as never),
      ),
      '<h2 id="habits-review-title">Review later</h2>',
    ],
    [
      wrap(
        createElement(Review, {
          locale: 'en',
          result: failed('unavailable'),
        } as never),
      ),
      '<h2 id="habits-review-title">Review later</h2>',
    ],
  ] as const;
  for (const [html, h2] of cases) {
    const head = byClass(html, 'habits-card-head');
    const title = byClass(head, 'habits-card-title');
    assert.ok(title.includes(h2), h2);
    assert.match(
      title.slice(0, title.indexOf('<h2')),
      /<svg\b[^>]*aria-hidden="true"/,
      `icon before ${h2}`,
    );
  }
  const source = read('./habits-blocks.tsx');
  assert.match(source, /<ClockIcon\s*\/>[\s\S]*habits-eta-title/);
  assert.match(source, /<RefreshIcon\s*\/>[\s\S]*habits-review-title/);
  const limited = wrap(
    createElement(Review, {
      locale: 'en',
      result: ok(reviewData()),
      limit: 3,
    } as never),
  );
  assert.equal(links(limited).length, 3, 'limit still works');
});

test('AC22: the certificate entry is the outlined pill after the kept cards', async () => {
  const html = await render();
  const link = links(html).find((entry) => entry.href === '/certificate');
  assert.ok(link, 'a /certificate link');
  assert.equal(link.text, certificateText.en.fromProgress);
  assert.match(
    attr(link.attrs, 'class') ?? '',
    /(?=.*\bdashboard-pill\b)(?=.*\bdashboard-pill-outlined\b)/,
  );
  assert.ok(
    html.indexOf('href="/certificate"') >
      html.search(classRe('habits-grid')) +
        byClass(html, 'habits-grid').length -
        1,
    'after the kept cards',
  );
  const ar = await render({ locale: 'ar' });
  assert.equal(
    links(ar).find((entry) => entry.href === '/certificate')?.text,
    certificateText.ar.fromProgress,
  );
});

test('AC23: signed out shows the header without a chip and a sign-in card only', async () => {
  const Out = await component('./progress/progress-view', 'ProgressSignedOut');
  const html = wrap(createElement(Out, { locale: 'en' } as never));
  assert.match(html, /class="[^"]*\bprogress-page\b/);
  assert.deepEqual(headings(html, '1'), ['h1 Progress and skill evidence']);
  assert.ok(textOf(html).includes('Transparent progress'));
  assert.equal(hasClass(html, 'progress-release-chip'), false);
  assert.ok(textOf(html).includes(habitsText.en.signIn));
  const all = links(html);
  assert.deepEqual(
    all.map((entry) => [entry.text, entry.href]),
    [['Sign in', '/login?next=/progress']],
  );
  assert.match(attr(all[0]!.attrs, 'class') ?? '', /\bdashboard-pill\b/);
  assert.doesNotMatch(html, /role="progressbar"|<table\b|<dl\b/);
  const ar = wrap(createElement(Out, { locale: 'ar' } as never));
  assert.ok(textOf(ar).includes('تحليل التقدم وأدلة المهارات'));
  assert.equal(linkTo(ar, 'تسجيل الدخول')?.href, '/login?next=/progress');
});

test('AC24: the loading state renders the progress header and a status line', async () => {
  const loading = read('./progress/loading.tsx');
  assert.match(loading, /progress-page|from '\.\/progress-view'/);
  assert.match(loading, /role="status"/);
  assert.match(loading, /habitsText\[locale\]\.loading|\.loading\b/);
  assert.match(loading, /<h1\b|<ProgressHeader\b/);
  assert.doesNotMatch(loading, /<PageContent\b/);
  const Header = await component('./progress/progress-view', 'ProgressHeader');
  const html = wrap(createElement(Header, { locale: 'en' } as never));
  assert.deepEqual(headings(html, '1'), ['h1 Progress and skill evidence']);
  assert.ok(textOf(html).includes('Transparent progress'));
  assert.equal(hasClass(html, 'progress-release-chip'), false, 'no chip');
});

// --- AC25, AC31: outline and independence --------------------------------------

test('AC25 and AC31: one h1, the h2 outline in order, and every card survives the others failing', async () => {
  const html = await render();
  assert.deepEqual(headings(html), [
    'h1 Progress and skill evidence',
    `h2 ${SUMMARY}`,
    `h2 ${BREAKDOWN}`,
    `h2 ${EVIDENCE}`,
    `h2 ${STAGES}`,
    'h2 This week',
    'h2 Estimated finish',
    'h2 Review later',
  ]);
  assert.deepEqual(
    headings(summary(html), '3'),
    [CORE, FULL, WEIGHTED, SELF].map((title) => `h3 ${title}`),
  );
  const broken = await render({
    week: failed('unavailable'),
    eta: failed('unavailable'),
    review: failed('unavailable'),
    progress: failed('unavailable'),
    roadmap: failed('unavailable'),
  });
  assert.equal(headings(broken, '1').length, 1);
  for (const title of [
    SUMMARY,
    BREAKDOWN,
    EVIDENCE,
    STAGES,
    'This week',
    'Estimated finish',
    'Review later',
  ])
    card(broken, title);
  assert.ok(broken.includes('href="/certificate"'));
  const ar = headings(await render({ locale: 'ar' }));
  assert.deepEqual(ar.slice(1, 5), [
    `h2 ${AR.summary}`,
    `h2 ${AR.breakdown}`,
    `h2 ${AR.evidence}`,
    `h2 ${AR.stages}`,
  ]);
});

// --- AC1, AC33-AC35: page wiring and boundaries --------------------------------

test('AC1 and AC23: the page fetches five results in one Promise.all, builds the summaries on the server and renders ProgressView', () => {
  const page = read('./progress/page.tsx');
  assert.doesNotMatch(page, /^\s*['"]use client['"]/);
  assert.match(
    page,
    /export async function generateMetadata\b[\s\S]*pageMetadata\('progress'\)/,
  );
  assert.doesNotMatch(page, /<PageContent\b/);
  const out = page.search(
    /if \(!signedIn\)\s*return\s*\(?\s*<ProgressSignedOut\b/,
  );
  assert.ok(out >= 0, 'signed out renders ProgressSignedOut');
  assert.ok(out < page.indexOf('getProgress('), 'before any data call');
  const all = [
    ...page.matchAll(
      /const \[([^\]]+)\]\s*=\s*await Promise\.all\(\[([\s\S]*?)\]\);/g,
    ),
  ].find((m) => m[2]!.includes('getProgress('));
  assert.ok(all, 'the data Promise.all');
  for (const call of [
    'getWeeklySummary()',
    'getEta()',
    'getReviewQueue()',
    'getProgress()',
    'getRoadmap()',
  ])
    assert.ok(all[2]!.includes(call), call);
  assert.match(
    page,
    /import\s*\{[^}]*\bstageSummaries\b[^}]*\}\s*from\s*'\.\.\/roadmap\/stage-catalog'/,
  );
  assert.match(page, /stageSummaries\(\s*roadmap\.data\.stages\.map\(/);
  assert.match(page, /roadmap\.ok/);
  assert.match(
    page,
    /import\s*\{[^}]*\bProgressView\b[^}]*\}\s*from\s*'\.\/progress-view'/,
  );
  const at = page.indexOf('<ProgressView');
  assert.ok(at >= 0, 'renders <ProgressView />');
  const view = page.slice(at, page.indexOf('/>', at));
  for (const prop of [
    'locale',
    'week',
    'eta',
    'review',
    'progress',
    'roadmap',
    'summaries',
  ])
    assert.match(view, new RegExp(`\\b${prop}=\\{`), prop);
});

const files = (dir: string): string[] =>
  readdirSync(new URL(dir, import.meta.url)).flatMap((name) => {
    const path = `${dir}/${name}`;
    if (statSync(new URL(path, import.meta.url)).isDirectory())
      return files(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });

test('AC33: the view, copy, page and shared cards are server modules; the cards never reach the catalog', () => {
  // The app/progress catalog scan is in roadmap-stage-view.test.ts (#82b AC33).
  for (const path of [
    './progress/progress-view.tsx',
    './progress/progress-copy.ts',
    './progress/page.tsx',
    './track-cards.tsx',
  ])
    assert.doesNotMatch(read(path), /^\s*['"]use client['"]/, path);
  assert.doesNotMatch(
    read('./track-cards.tsx'),
    /inventory|stage-catalog|first-lesson|\.json['"]/,
  );
  assert.doesNotMatch(
    read('./progress/progress-view.tsx'),
    /inventory|stage-catalog|first-lesson|\.json['"]/,
  );
});

test('AC34: /progress makes no write call and imports only the five read clients', () => {
  assert.equal(
    existsSync(new URL('./progress/actions.ts', import.meta.url)),
    false,
  );
  const imported = new Set<string>();
  for (const path of files('./progress')) {
    const source = read(path);
    assert.doesNotMatch(source, /['"]use server['"]/, path);
    assert.doesNotMatch(source, /\bfetch\(|\bmethod:/, path);
    for (const m of source.matchAll(
      /import\s*\{([^}]*)\}\s*from\s*'[./]*api-client'/g,
    ))
      for (const name of m[1]!.split(','))
        if (name.trim()) imported.add(name.trim().replace(/^type\s+/, ''));
  }
  assert.deepEqual([...imported].filter((name) => /^get/.test(name)).sort(), [
    'getEta',
    'getProgress',
    'getReviewQueue',
    'getRoadmap',
    'getWeeklySummary',
  ]);
  assert.deepEqual(
    [...imported].filter((name) => !/^[A-Z]/.test(name) && !/^get/.test(name)),
    [],
    'no other api-client function',
  );
  const view = read('./progress/progress-view.tsx');
  assert.doesNotMatch(view, /<form\b|<button\b|\baction=\{/);
});

test('AC34: the rendered view has no form and no button of its own', async () => {
  const html = await render();
  assert.doesNotMatch(html, /<form\b/);
  assert.doesNotMatch(html, /<button\b/);
});

test('AC35: track-cards.tsx exports the shared and new cards; the dashboard imports them', async () => {
  const mod = await load('./track-cards');
  for (const name of [
    'TrackCard',
    'CardHead',
    'CardFailed',
    'WeightedCard',
    'SelfReportCard',
  ])
    assert.equal(typeof mod[name], 'function', name);
  const dashboard = read('./dashboard/dashboard-view.tsx');
  const names = (
    dashboard.match(/import\s*\{([^}]*)\}\s*from\s*'\.\.\/track-cards'/)?.[1] ??
    ''
  )
    .split(',')
    .map((name) => name.trim());
  for (const name of ['TrackCard', 'CardHead', 'CardFailed'])
    assert.ok(names.includes(name), `dashboard imports ${name}`);
  assert.doesNotMatch(
    dashboard,
    /function (TrackCard|CardHead|CardFailed)\b/,
    'moved, not copied',
  );
  const view = read('./progress/progress-view.tsx');
  assert.match(view, /from '\.\.\/track-cards'/);
});

test('AC10: Weighted and Self-reported carry the neutral class; Core and Full do not', async () => {
  const html = await render();
  const [core, full, weighted, self] = tracks(html);
  for (const box of [weighted!, self!])
    assert.match(
      box.match(/^<[^>]+>/)![0],
      /class="[^"]*\bprogress-track-neutral\b/,
    );
  for (const box of [core!, full!])
    assert.doesNotMatch(box.match(/^<[^>]+>/)![0], /progress-track-neutral/);
});

// --- AC10, AC14, AC26-AC30: stylesheet ------------------------------------------

// The stylesheet reader of dashboard-view.test.ts: top-level rules and the
// rules inside @media blocks, in source order.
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
/** The cascaded value of `prop` for exactly `selector` at a viewport width. */
function value(selector: string, prop: string, width: number) {
  let found: string | undefined;
  for (const rule of rules)
    if (rule.selectors.includes(selector) && applies(rule.media, width))
      for (const [name, val] of rule.decls) if (name === prop) found = val;
  return found;
}
const progressRules = rules.filter((rule) =>
  rule.selectors.some((selector) => /\.progress-/.test(selector)),
);
const squash = (text: string | undefined) => text?.replace(/\s+/g, '');
const trackCount = (template: string | undefined) => {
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
/** Rules applying at `width` with a selector matching `pattern`. */
const matching = (pattern: RegExp, width: number) =>
  progressRules.filter(
    (rule) =>
      applies(rule.media, width) &&
      rule.selectors.some((selector) => pattern.test(selector)),
  );
const declared = (list: Rule[], prop: string, test: (v: string) => boolean) =>
  list.some((rule) =>
    rule.decls.some(([name, val]) => name === prop && test(val!)),
  );

test('AC26: the summary grid is four columns from 1100px, two from 600px, one below', () => {
  for (const width of [1440, 1100])
    assert.equal(
      trackCount(value('.progress-stats', 'grid-template-columns', width)),
      4,
      `${width}px`,
    );
  assert.equal(
    squash(value('.progress-stats', 'grid-template-columns', 1440)),
    'repeat(4,minmax(0,1fr))',
  );
  assert.equal(
    value('.progress-stats', 'gap', 1440) ??
      value('.progress-stats', 'column-gap', 1440),
    '1rem',
  );
  for (const width of [1099, 800, 600])
    assert.equal(
      trackCount(value('.progress-stats', 'grid-template-columns', width)),
      2,
      `${width}px`,
    );
  for (const width of [599, 320])
    assert.equal(
      trackCount(
        value('.progress-stats', 'grid-template-columns', width) ?? 'none',
      ),
      1,
      `${width}px`,
    );
});

test('AC14: the details row is two columns from 1100px and one below', () => {
  assert.equal(
    squash(value('.progress-details', 'grid-template-columns', 1440)),
    'minmax(0,1fr)minmax(0,27.5rem)',
  );
  assert.equal(
    value('.progress-details', 'gap', 1440) ??
      value('.progress-details', 'column-gap', 1440),
    '1.25rem',
  );
  for (const width of [320, 720, 1099])
    assert.doesNotMatch(
      value('.progress-details', 'grid-template-columns', width) ?? '',
      /27\.5rem/,
      `${width}px is one column`,
    );
});

test('AC10: the progress page enlarges the summary numbers; the dashboard keeps 1.25rem', () => {
  const big = progressRules.filter((rule) =>
    rule.selectors.some(
      (s) =>
        s.includes('.progress-stats') && s.includes('.dashboard-track-percent'),
    ),
  );
  assert.ok(
    declared(big, 'font-size', (v) => v === '1.75rem'),
    '1.75rem',
  );
  assert.ok(
    declared(big, 'font-weight', (v) => v === 'bold' || Number(v) >= 700),
    'bold',
  );
  assert.equal(value('.dashboard-track-percent', 'font-size', 1440), '1.25rem');
  assert.equal(
    value('.dashboard-track-percent', 'color', 1440),
    'var(--accent)',
  );
  const neutral = progressRules.filter((rule) =>
    rule.selectors.some(
      (s) =>
        s.includes('.progress-track-neutral') &&
        s.includes('.dashboard-track-percent'),
    ),
  );
  assert.ok(
    declared(neutral, 'color', (v) => v === 'var(--text)'),
    '--text',
  );
});

test('AC27: below 720px both progress tables become the admin card list; admin tables are unchanged', () => {
  const at = 700;
  const thead = matching(/^\.progress-table thead$/, at);
  assert.ok(
    declared(thead, 'position', (v) => v === 'absolute') &&
      declared(thead, 'clip-path', (v) => v === 'inset(50%)'),
    'thead visually hidden',
  );
  const tr = matching(/^\.progress-table tr$/, at);
  assert.ok(
    declared(tr, 'display', (v) => v === 'block'),
    'tr block',
  );
  assert.ok(
    declared(tr, 'border-block-end', (v) => v.includes('var(--border)')),
    'tr divider',
  );
  const th = matching(/^\.progress-table (tbody )?th(\[scope='row'\])?$/, at);
  assert.ok(
    declared(th, 'display', (v) => v === 'block'),
    'row header line',
  );
  const td = matching(/^\.progress-table td$/, at);
  assert.ok(
    declared(td, 'display', (v) => v === 'grid'),
    'td grid',
  );
  assert.ok(
    declared(td, 'grid-template-columns', (v) => trackCount(v) === 2),
    'td two columns',
  );
  const before = matching(/^\.progress-table td::before$/, at);
  assert.ok(declared(before, 'content', (v) => v === 'attr(data-label)'));
  assert.ok(declared(before, 'color', (v) => v === 'var(--muted)'));
  for (const rule of [...thead, ...tr, ...td, ...before])
    assert.ok(
      rule.media && /max-width:\s*719px/.test(rule.media),
      `${rule.selectors.join(', ')} is inside (max-width: 719px)`,
    );
  assert.notEqual(value('.progress-table td', 'display', 1440), 'grid');
  // The admin card list, as before #82b.
  assert.equal(value('.admin-table td', 'display', at), 'grid');
  assert.equal(
    value('.admin-table td', 'grid-template-columns', at),
    'minmax(6.5rem, 35%) minmax(0, 1fr)',
  );
  assert.equal(
    value('.admin-table td::before', 'content', at),
    'attr(data-label)',
  );
  assert.equal(
    value('.admin-table tr', 'border-block-end', at),
    '1px solid var(--border)',
  );
  assert.equal(value('.admin-table thead', 'clip-path', at), 'inset(50%)');
  assert.equal(value('.admin-table tfoot td', 'display', at), 'block');
});

test('AC27 and AC28: from 720px the stage table sits in a 12px bordered wrapper that scrolls by itself', async () => {
  const html = await render();
  const wrapper = byClass(html, 'progress-table-wrap');
  assert.ok(
    wrapper.includes('progress-stage-table'),
    'the wrapper holds the table',
  );
  assert.equal(value('.progress-table-wrap', 'border-radius', 1440), '12px');
  assert.match(
    value('.progress-table-wrap', 'border', 1440) ?? '',
    /var\(--border\)/,
  );
  assert.match(
    value('.progress-table-wrap', 'overflow-x', 1440) ??
      value('.progress-table-wrap', 'overflow', 1440) ??
      '',
    /auto/,
  );
  assert.ok(
    declared(
      matching(/\.progress-[\w-]*table[\w-]* .*\b(thead|th)\b/, 1440),
      'background',
      (v) => v === 'var(--surface-container)',
    ) ||
      declared(
        matching(/\.progress-[\w-]*table[\w-]* .*\b(thead|th)\b/, 1440),
        'background-color',
        (v) => v === 'var(--surface-container)',
      ),
    'a --surface-container header row',
  );
  assert.ok(
    progressRules.some((rule) =>
      rule.decls.some(
        ([prop, val]) => prop === 'overflow-wrap' && val === 'anywhere',
      ),
    ),
    'long titles wrap',
  );
});

test('AC29: a "Progress (#82b)" section with tokens, logical properties and shape-scale radii only', () => {
  assert.match(stylesheet, /\/\*[^*]*Progress \(#82b\)/);
  assert.ok(progressRules.length > 10, 'progress rules found');
  for (const rule of progressRules)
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
          /\b(white|black|red|gray|grey|blue|green|purple)\b/,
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
      assert.notEqual(prop, 'order', where);
      if (prop === 'flex-direction')
        assert.doesNotMatch(val!, /reverse/, where);
    }
  const used = new Set(
    [...stylesheet.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]),
  );
  const definedTokens = new Set(
    [...stylesheet.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]),
  );
  for (const rule of progressRules)
    for (const [, val] of rule.decls)
      for (const m of val!.matchAll(/var\((--[\w-]+)/g))
        assert.ok(
          definedTokens.has(m[1]!) || m[1]!.startsWith('--stage-'),
          `${m[1]} is an existing token`,
        );
  assert.ok(used.size > 0);
});

test('AC30: focus rings use 3px var(--focus); stage links are 44px tall on narrow screens; hover changes only colour', () => {
  const focus = progressRules.filter((rule) =>
    rule.selectors.some((s) => s.includes(':focus-visible')),
  );
  assert.ok(
    focus.some((rule) =>
      rule.decls.some(
        ([prop, val]) =>
          /^outline$/.test(prop!) &&
          /3px/.test(val!) &&
          /var\(--focus\)/.test(val!),
      ),
    ),
    'a 3px var(--focus) outline',
  );
  for (const rule of progressRules)
    for (const [prop, val] of rule.decls)
      if (prop === 'outline' || prop === 'outline-style')
        assert.doesNotMatch(val!, /^(none|0)$/, rule.selectors.join(', '));
  assert.ok(
    matching(/\.progress-[\w-]*(table[\w-]*\b.*\ba\b|link)/, 920).some((rule) =>
      rule.decls.some(
        ([prop, val]) =>
          prop === 'min-block-size' &&
          /^[\d.]+(px|rem)$/.test(val!) &&
          px(val!) >= 44,
      ),
    ),
    'course links at least 44px tall at 920px',
  );
  // Hover changes only colour or border; the global reduced-motion rules
  // cut any transition, and nothing here animates.
  for (const rule of progressRules) {
    const where = rule.selectors.join(', ');
    if (rule.selectors.some((s) => s.includes(':hover')))
      for (const [prop] of rule.decls)
        assert.match(
          prop!,
          /^(color|background(-color)?|border(-[\w-]+)?-color|border-color|outline-color|text-decoration(-[\w-]+)?)$/,
          `${where} { ${prop} } on hover`,
        );
    for (const [prop, val] of rule.decls) {
      assert.doesNotMatch(prop!, /^animation/, where);
      if (/^transition(-property)?$/.test(prop!))
        assert.doesNotMatch(
          val!,
          /\b(all|transform|inset|width|height|block-size|inline-size|margin|padding)\b/,
          where,
        );
    }
  }
});

// --- Round 2 (review 82b round 1) -----------------------------------------------

/** Top-level children of an HTML fragment: elements plus non-blank text runs. */
function topLevelChildren(fragment: string): number {
  const voids =
    /^(area|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i;
  let depth = 0;
  let count = 0;
  for (const part of fragment.split(/(<[^>]+>)/)) {
    if (!part) continue;
    if (!part.startsWith('<')) {
      if (depth === 0 && part.trim() !== '') count += 1;
      continue;
    }
    if (part.startsWith('</')) {
      depth -= 1;
      continue;
    }
    if (part.startsWith('<!')) continue;
    const name = part.match(/^<([\w-]+)/)?.[1] ?? '';
    if (depth === 0) count += 1;
    if (!part.endsWith('/>') && !voids.test(name)) depth += 1;
  }
  return count;
}

test('AC27 and AC28: every td of both progress tables has exactly one child, so the narrow grid cell has one item', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await render({ locale });
    const stageRows = bodyRows(stageTable(html));
    assert.ok(stageRows.length > 0, 'stage rows');
    const required = stageRows.map((row) => row[2]!);
    assert.ok(
      required.some((cell) => /<bdi\b/.test(cell.inner)),
      'a stated count is rendered',
    );
    for (const cell of required)
      assert.equal(
        topLevelChildren(cell.inner),
        1,
        `Required items cell: ${cell.inner}`,
      );
    const breakdown = bodyRows(table(byClass(html, 'progress-breakdown')));
    assert.ok(breakdown.length > 0, 'breakdown rows');
    for (const row of [...stageRows, ...breakdown])
      for (const cell of row.filter((c) => c.tag === 'td'))
        assert.equal(
          topLevelChildren(cell.inner),
          1,
          `${attr(cell.attrs, 'data-label')}: ${cell.inner}`,
        );
  }
});

test('AC27: progress table cells are start-aligned at every width, not only from 720px', () => {
  const base = progressRules.filter(
    (rule) =>
      rule.media === null &&
      rule.selectors.includes('.progress-table th') &&
      rule.selectors.includes('.progress-table tbody td'),
  );
  assert.ok(
    declared(base, 'text-align', (v) => v === 'start'),
    'text-align: start outside any media query',
  );
  for (const width of [360, 700, 1440]) {
    assert.equal(value('.progress-table th', 'text-align', width), 'start');
    assert.equal(
      value('.progress-table tbody td', 'text-align', width),
      'start',
    );
  }
});
