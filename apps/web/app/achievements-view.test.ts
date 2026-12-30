import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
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
  badgeLabels,
  milestoneBadgeConfig,
  milestonesResponseSchema,
  rewardsResponseSchema,
  streakResponseSchema,
  type MilestonesResponse,
  type RewardsResponse,
  type StreakResponse,
} from '@elzero/shared';
import { habitsText } from './habits-view';

// #84a: the achievements page /achievements. Spec: .abdy/jobs/84/spec.md.
// Contract (beyond the spec text):
// - api-client.ts exports getRewards() and getStreak() (AC 1).
// - achievements/achievements-view.tsx (server, no 'use client') exports
//   AchievementsView({ locale, rewards, streak, milestones, timeZone,
//   stageNames }); #84c adds `milestones`, the getMilestones() result.
//   AchievementsHeader({ locale, rewards? }) and AchievementsSignedOut({
//   locale }). `rewards` and `streak` are the getRewards() and getStreak()
//   results ({ ok: true, data } | { ok: false, error }), `timeZone` the saved
//   zone or null, `stageNames` a plain Record<stageKey, title>.
// - achievements/achievements-copy.ts exports achievementsText (with
//   en.title / ar.title), earnedCountText(locale, n), daysText(locale, n),
//   xpText(locale, xp), ledgerEventText(locale, eventKind, entryKind),
//   ledgerMomentText(locale, iso, timeZone) and calendarDateText(locale,
//   'YYYY-MM-DD'). earnedCountText and daysText may return a string or a
//   React node (the number in <bdi>); the tests read their text.
// - The h1 is styled through `.achievements-header h1` or `.achievements-title`.
// Class names read: achievements-page, achievements-header, eyebrow,
// achievements-level, achievements-grid, achievements-badges,
// achievements-side, achievements-streak, achievements-note,
// achievements-ledger-card, achievements-badge-grid, achievements-badge,
// achievements-badge-locked, achievements-badge-count, achievements-ledger-wrap,
// achievements-ledger, achievements-streak-rules, achievements-signed-out.

// --- Harness -----------------------------------------------------------------

// The .tsx files run as CommonJS under tsx with classic JSX, so provide React
// globally and resolve @elzero/ui to its built entry, as dashboard-view.test.ts.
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
// The API client reads the bearer from the Supabase session; a fixed session
// stands in for it so the client runs with fetch stubbed, as in
// placement-view.test.ts. `session.value = null` means signed out.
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

type Mod = Record<string, unknown>;
// Modules that do not exist yet are loaded lazily, so each test fails alone.
const load = (path: string) => import(path) as Promise<Mod>;
async function exported<T>(path: string, name: string): Promise<T> {
  const mod = await load(path);
  assert.equal(typeof mod[name], 'function', `${path} exports ${name}`);
  return mod[name] as T;
}
const DIR = './achievements/';
const VIEW = `${DIR}achievements-view`;
const COPY = `${DIR}achievements-copy`;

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
    .replace(/\s+([).,:،؛;])/g, '$1')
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
/** Every element carrying the whole class name `name`. */
const allByClass = (html: string, name: string) =>
  [...html.matchAll(classRe(name))].map((m) => outer(html, m.index));
const hasClass = (html: string, name: string) => classRe(name).test(html);
const indexOfClass = (html: string, name: string) =>
  html.search(new RegExp(classRe(name).source));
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
  attrs.match(new RegExp(`\\b${name}="([^"]*)"`, 'i'))?.[1];
const links = (html: string) =>
  [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map((m) => ({
    href: attr(m[1]!, 'href') ?? '',
    text: textOf(m[2]!),
  }));
const headings = (html: string) =>
  [...html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/g)].map(
    (m) => `h${m[1]} ${textOf(m[2]!)}`,
  );
/** Status badges in order: tone and text. */
const badges = (html: string) =>
  [
    ...html.matchAll(
      /<span class="ui-status-badge ui-tone-(\w+)">([\s\S]*?)<\/span>/g,
    ),
  ].map((m) => ({ tone: m[1]!, text: textOf(m[2]!), inner: m[2]! }));
const banners = (html: string) =>
  (html.match(/class="ui-banner ui-tone-/g) ?? []).length;
/** Table rows of the tbody: each cell's tag, attributes and inner HTML. */
const bodyRows = (html: string) => {
  const body = html.match(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/)?.[1] ?? '';
  return [...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map((row) =>
    [...row[1]!.matchAll(/<(td|th)\b([^>]*)>([\s\S]*?)<\/\1>/g)].map((c) => ({
      tag: c[1]!,
      attrs: c[2]!,
      inner: c[3]!,
      text: textOf(c[3]!),
    })),
  );
};
const headCells = (html: string) => {
  const head = html.match(/<thead\b[^>]*>([\s\S]*?)<\/thead>/)?.[1] ?? '';
  return [...head.matchAll(/<th\b([^>]*)>([\s\S]*?)<\/th>/g)].map((m) => ({
    attrs: m[1]!,
    text: textOf(m[2]!),
  }));
};
/** <dt>/<dd> pairs of the first <dl>. */
const definitions = (html: string) => {
  const dl = html.match(/<dl\b[^>]*>([\s\S]*?)<\/dl>/)?.[1] ?? '';
  const terms = [...dl.matchAll(/<dt\b[^>]*>([\s\S]*?)<\/dt>/g)].map((m) =>
    textOf(m[1]!),
  );
  const values = [...dl.matchAll(/<dd\b[^>]*>([\s\S]*?)<\/dd>/g)].map(
    (m) => m[1]!,
  );
  return terms.map((term, i) => ({
    term,
    inner: values[i] ?? '',
    text: textOf(values[i] ?? ''),
  }));
};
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

// Ledger row ids, held apart from any name the secret scan watches.
const rowOne = '3d6f0a52-8c1e-4b7d-9f20-5a4c3b2e1d01';
const rowTwo = '3d6f0a52-8c1e-4b7d-9f20-5a4c3b2e1d02';
const rowThree = '3d6f0a52-8c1e-4b7d-9f20-5a4c3b2e1d03';
const rowFour = '3d6f0a52-8c1e-4b7d-9f20-5a4c3b2e1d04';
const rowFive = '3d6f0a52-8c1e-4b7d-9f20-5a4c3b2e1d05';
const rowSix = '3d6f0a52-8c1e-4b7d-9f20-5a4c3b2e1d06';
const rowIds = [rowOne, rowTwo, rowThree, rowFour, rowFive, rowSix];
const sources = [
  'src-asg-alpha',
  'src-proj-beta',
  'src-stage-gamma',
  'src-ch-delta',
  'src-odd-epsilon',
];

type LedgerRow = RewardsResponse['ledger'][number];
const row = (
  id: string,
  eventKind: string,
  entryKind: 'award' | 'reversal',
  xp: number,
  createdAt: string,
  sourceId = 'src-asg-alpha',
): LedgerRow => ({ id, eventKind, sourceId, entryKind, xp, createdAt });

// The default data: a reversal, an accepted project and the reversed pass
// (newest first). No challenge row, no sample figure from Figma.
const defaultLedger = (): LedgerRow[] => [
  row(rowOne, 'assignment_pass', 'reversal', -20, '2026-12-13T22:30:00.000Z'),
  row(
    rowTwo,
    'project_accepted',
    'award',
    60,
    '2026-12-10T09:05:00.000Z',
    'src-proj-beta',
  ),
  row(rowThree, 'assignment_pass', 'award', 20, '2026-12-08T14:00:00.000Z'),
];
// Every known kind, an unknown kind and a zero row.
const everyKind = (): LedgerRow[] => [
  row(rowOne, 'assignment_pass', 'reversal', -20, '2026-12-13T22:30:00.000Z'),
  row(rowTwo, 'assignment_pass', 'award', 20, '2026-12-12T10:00:00.000Z'),
  row(
    rowThree,
    'project_accepted',
    'award',
    60,
    '2026-12-11T10:00:00.000Z',
    'src-proj-beta',
  ),
  row(
    rowFour,
    'placement_pass',
    'award',
    30,
    '2026-12-10T10:00:00.000Z',
    'src-stage-gamma',
  ),
  row(
    rowFive,
    'challenge_verified',
    'award',
    0,
    '2026-12-09T10:00:00.000Z',
    'src-ch-delta',
  ),
  row(
    rowSix,
    'mystery_kind',
    'award',
    5,
    '2026-12-08T10:00:00.000Z',
    'src-odd-epsilon',
  ),
];

const rewardsData = (over: Partial<RewardsResponse> = {}): RewardsResponse =>
  rewardsResponseSchema.parse({
    configVersion: 1,
    balance: 60,
    level: 2,
    nextLevelAt: 120,
    badges: ['first_project', 'stage_complete:html'],
    ledger: defaultLedger(),
    ...over,
  });
const emptyRewards = () =>
  rewardsData({
    balance: 0,
    level: 1,
    nextLevelAt: 50,
    badges: [],
    ledger: [],
  });
// #84c: none recorded and the 7-day badge not earned, so the default count
// stays the rewards badges'.
const milestonesData = (
  recorded: Partial<Record<10 | 25 | 50 | 100, string>> = {},
  streak: MilestonesResponse['streak'] = { days: 7, earned: false },
): MilestonesResponse =>
  milestonesResponseSchema.parse({
    configVersion: 1,
    milestones: ([10, 25, 50, 100] as const).map((threshold) => ({
      threshold,
      recordedAt: recorded[threshold] ?? null,
    })),
    streak,
  });
const streakData = (over: Partial<StreakResponse> = {}): StreakResponse =>
  streakResponseSchema.parse({
    current: 4,
    longest: 6,
    lastAttributedDate: '2026-11-01',
    ruleVersion: 1,
    ...over,
  });

type Props = {
  locale?: Locale;
  rewards?: Result<RewardsResponse>;
  streak?: Result<StreakResponse>;
  milestones?: Result<MilestonesResponse>;
  timeZone?: string | null;
  timeZoneFailed?: boolean;
  stageNames?: Record<string, string>;
};
async function render(props: Props = {}) {
  const View = await exported<React.FC<Record<string, unknown>>>(
    VIEW,
    'AchievementsView',
  );
  return wrap(
    createElement(View, {
      locale: 'en',
      rewards: ok(rewardsData()),
      streak: ok(streakData()),
      milestones: ok(milestonesData()),
      timeZone: 'Africa/Cairo',
      stageNames: { html: 'HTML' },
      ...props,
    }),
  );
}
async function renderSignedOut(locale: Locale) {
  const SignedOut = await exported<React.FC<Record<string, unknown>>>(
    VIEW,
    'AchievementsSignedOut',
  );
  return wrap(createElement(SignedOut, { locale }));
}
async function copy<T>(name: string) {
  return exported<T>(COPY, name);
}

// Expected copy (spec text).
const t = {
  en: {
    eyebrow: 'XP and badges',
    h1: 'Achievements, XP history and badges',
    lead: 'XP comes only from verified results. Lessons, videos and focus time earn none.',
    badges: 'Badges',
    ledger: 'XP history',
    streak: 'Daily streak',
    note: 'Why are there no coins or store?',
    noteBody:
      'Only XP and badges: rewards stay quiet so your focus stays on real learning.',
    earned: 'Earned',
    notEarned: 'Not earned yet',
    stageFallback: 'Stage complete',
    newest:
      'Newest first. Corrections appear as their own entries; nothing is deleted.',
    provisional:
      'XP values may change in a later version; XP you already earned keeps its value.',
    empty:
      'No XP yet. XP comes only from verified results: a passed assignment, an accepted project or a passed placement test.',
    columns: ['Event', 'Date', 'XP'],
    correctionNote: 'This entry takes back an earlier award.',
    notAvailable: 'Not available right now',
    noStreak: 'No streak right now',
    longest: 'Longest streak',
    lastDay: 'Last counted day',
    noneYet: 'None yet',
    signedOut: 'Sign in to see your XP and badges.',
    signIn: 'Sign in',
    highest: 'You have reached the highest level.',
    rules: [
      'Only activity the platform verifies counts. Focus-timer minutes, videos and self-reported completions never count.',
      'Activity before 12:00 in your time zone can count for the day before, if that day had none.',
      'A broken streak never takes away XP.',
    ],
    zone: 'Days follow your saved time zone: Africa/Cairo.',
    utcZone: 'Days follow UTC because no valid time zone is saved.',
    loading: 'Loading your achievements…',
    descriptions: {
      first_assignment: 'Earned with your first verified assignment pass.',
      first_project: 'Earned when your first project is accepted after review.',
      placement_passed: 'Earned when you pass a placement test.',
      stage_complete: 'Recorded when you complete this stage.',
    },
  },
  ar: {
    eyebrow: 'النقاط والشارات',
    h1: 'الإنجازات وسجل XP والشارات',
    lead: 'تأتي XP من النتائج الموثّقة فقط. الدروس والفيديوهات ووقت التركيز لا تمنح أي XP.',
    badges: 'الشارات',
    ledger: 'سجل XP',
    streak: 'سلسلة الأيام',
    note: 'لماذا لا توجد عملات أو متجر؟',
    noteBody:
      'XP والشارات فقط: المكافآت هادئة حتى يبقى تركيزك على التعلم الحقيقي.',
    earned: 'مكتسبة',
    notEarned: 'لم تُكتسب بعد',
    stageFallback: 'إتمام مرحلة',
    newest: 'الأحدث أولًا. التصحيحات تظهر كقيود مستقلة ولا يُحذف أي قيد.',
    provisional:
      'قد تتغير قيم XP في إصدار لاحق، وتحتفظ XP التي حصلت عليها بقيمتها.',
    empty:
      'لا توجد XP بعد. تأتي XP من النتائج الموثّقة فقط: اجتياز تكليف، أو قبول مشروع، أو اجتياز اختبار تحديد المستوى.',
    columns: ['الحدث', 'التاريخ', 'XP'],
    correctionNote: 'يلغي هذا القيد مكافأة سابقة.',
    notAvailable: 'غير متاحة الآن',
    noStreak: 'لا توجد سلسلة الآن',
    longest: 'أطول سلسلة',
    lastDay: 'آخر يوم محتسب',
    noneYet: 'لا يوجد بعد',
    signedOut: 'سجّل الدخول لعرض نقاطك وشاراتك.',
    signIn: 'تسجيل الدخول',
    highest: 'وصلت إلى أعلى مستوى.',
    rules: [
      'يُحتسب النشاط الذي تتحقق منه المنصة فقط. دقائق مؤقت التركيز والفيديوهات والإكمال المُعلن ذاتيًا لا تُحتسب أبدًا.',
      'النشاط قبل الساعة 12:00 بتوقيتك يمكن أن يُحتسب لليوم السابق إذا خلا من النشاط.',
      'انقطاع السلسلة لا يخصم أي XP أبدًا.',
    ],
    zone: 'تُحسب الأيام حسب منطقتك الزمنية المحفوظة: Africa/Cairo.',
    utcZone: 'تُحسب الأيام بتوقيت UTC لأنه لا توجد منطقة زمنية صالحة محفوظة.',
    loading: 'جارٍ تحميل إنجازاتك…',
    descriptions: {
      first_assignment: 'تُمنح عند أول اجتياز موثّق لتكليف.',
      first_project: 'تُمنح عند قبول أول مشروع لك بعد المراجعة.',
      placement_passed: 'تُمنح عند اجتياز اختبار تحديد المستوى.',
      stage_complete: 'تُسجَّل عند إتمامك هذه المرحلة.',
    },
  },
} as const;
const fixedKinds = [
  'first_assignment',
  'first_project',
  'placement_passed',
] as const;
// #84c (A27): the five tiles after the three fixed ones.
const milestoneNames = {
  en: [
    '10% of Full Track',
    '25% of Full Track',
    '50% of Full Track',
    '100% of Full Track',
    '7-day streak',
  ],
  ar: [
    '١٠٪ من المسار الكامل',
    '٢٥٪ من المسار الكامل',
    '٥٠٪ من المسار الكامل',
    '١٠٠٪ من المسار الكامل',
    'سلسلة ٧ أيام',
  ],
} as const;
const tiles = (html: string) => {
  const grid = byClass(
    byClass(html, 'achievements-badges'),
    'achievements-badge-grid',
  );
  return allByClass(grid, 'achievements-badge').map((tile) => ({
    html: tile,
    name: textOf(tile.match(/<h3\b[^>]*>([\s\S]*?)<\/h3>/)?.[1] ?? ''),
    h3: tile.match(/<h3\b[^>]*>([\s\S]*?)<\/h3>/)?.[1] ?? '',
    text: textOf(tile),
    locked: hasClass(tile, 'achievements-badge-locked'),
    status: badges(tile),
  }));
};
const svgCount = (html: string) => (html.match(/<svg\b/g) ?? []).length;

// --- AC 1: API client -----------------------------------------------------------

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

function webSources(dir: URL): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const entry = new URL(name, dir);
    if (statSync(entry).isDirectory())
      out.push(...webSources(new URL(`${name}/`, dir)));
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.ts$/.test(name))
      out.push(readFileSync(entry, 'utf8'));
  }
  return out;
}

test('AC1: getRewards and getStreak are two getRequest lines with the shared schemas; no local schema', () => {
  const client = read('./api-client.ts');
  assert.match(
    client,
    /export const getRewards = \(\) =>\s*getRequest\('rewards', rewardsResponseSchema\);/,
  );
  assert.match(
    client,
    /export const getStreak = \(\) =>\s*getRequest\('streak', streakResponseSchema\);/,
  );
  const imports = client.match(
    /^import \{([\s\S]*?)\} from '@elzero\/shared';/m,
  );
  assert.ok(imports, 'the @elzero/shared import');
  assert.match(imports[1]!, /\brewardsResponseSchema\b/);
  assert.match(imports[1]!, /\bstreakResponseSchema\b/);
  for (const source of webSources(new URL('../', import.meta.url)))
    assert.doesNotMatch(
      source,
      /\b(rewardsResponseSchema|streakResponseSchema|\w*(?:[Rr]ewards|[Ss]treak)\w*Schema)\s*=\s*z\./,
      'no local schema for these contracts in apps/web',
    );
});

for (const [name, path, body] of [
  ['getRewards', 'rewards', () => rewardsData()],
  ['getStreak', 'streak', () => streakData()],
  // #84c (A20).
  ['getMilestones', 'rewards/milestones', () => milestonesData()],
] as const)
  test(`AC1: ${name} GETs /v1/${path} with only the bearer and maps every outcome`, async () => {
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
    const cases: [Response | 'throw', string][] = [
      [problem(401, 'unauthenticated'), 'unauthenticated'],
      [problem(503, 'service_unavailable'), 'unavailable'],
      [problem(500, 'internal_error'), 'failed'],
      [json(200, { ...body(), extra: 1 }), 'failed'],
      [new Response('not json', { status: 200 }), 'failed'],
      ['throw', 'unavailable'],
    ];
    for (const [response, error] of cases) {
      const { result: outcome } = await withFetch(
        () => {
          if (response === 'throw') throw new TypeError('network');
          return response;
        },
        () => get(),
      );
      assert.deepEqual(outcome, { ok: false, error }, error);
    }
    const { result: noToken, calls: none } = await withFetch(
      () => json(200, body()),
      async () => {
        session.value = null;
        return get();
      },
    );
    assert.deepEqual(noToken, { ok: false, error: 'unauthenticated' });
    assert.equal(none.length, 0, 'no request without a session');
    const { result: noBase, calls: noCalls } = await withFetch(
      () => json(200, body()),
      async () => {
        delete process.env.NEXT_PUBLIC_API_URL;
        return get();
      },
    );
    assert.deepEqual(noBase, { ok: false, error: 'unavailable' });
    assert.equal(noCalls.length, 0, 'no request without NEXT_PUBLIC_API_URL');
  });

// --- AC 2, 3, 26: page, loading and boundaries ---------------------------------------

test('AC2 and A27: the page checks sign-in first, then reads all five results in one Promise.all and passes plain stage names', () => {
  const page = read('./achievements/page.tsx');
  assert.doesNotMatch(page, /^\s*['"]use client['"]/m);
  assert.match(
    page,
    /export async function generateMetadata\b[\s\S]*achievementsText\[[^\]]+\]\.title[\s\S]*\| Elzero Learning Companion/,
  );
  assert.doesNotMatch(page, /pageMetadata\(\s*'achievements'/);
  assert.match(
    page,
    /await Promise\.all\(\[\s*getPreferences\(\),\s*getSignedIn\(\),?\s*\]\)/,
  );
  const out = page.search(
    /if \(!signedIn\)\s*return\s*\(?\s*<AchievementsSignedOut\b/,
  );
  assert.ok(out >= 0, 'signed out renders AchievementsSignedOut');
  for (const call of [
    'getRewards(',
    'getStreak(',
    'getSavedPreferences(',
    'getRoadmap(',
    'getMilestones(',
  ])
    assert.ok(
      page.indexOf(call) > out,
      `${call} comes after the sign-in check`,
    );
  const alls = [...page.matchAll(/Promise\.all\(\[([\s\S]*?)\]\)/g)].filter(
    (m) =>
      /get(Rewards|Streak|SavedPreferences|Roadmap|Milestones)\(/.test(m[1]!),
  );
  assert.equal(alls.length, 1, 'one data Promise.all');
  for (const call of [
    /\bgetRewards\(\)/,
    /\bgetStreak\(\)/,
    /\bgetSavedPreferences\(\)/,
    /\bgetRoadmap\(\)/,
    /\bgetMilestones\(\)/,
  ])
    assert.match(alls[0]![1]!, call);
  for (const call of [
    'getRewards(',
    'getStreak(',
    'getSavedPreferences(',
    'getRoadmap(',
    'getMilestones(',
  ])
    assert.equal(page.split(call).length - 1, 1, `${call} is called once`);
  assert.match(
    page,
    /<AchievementsView\b[\s\S]*\bmilestones=\{\s*milestones\s*\}/,
  );
  assert.match(page, /\bstageTitle\(/);
  assert.match(page, /<AchievementsView\b[\s\S]*\bstageNames=/);
  assert.doesNotMatch(
    page.slice(page.search(/<AchievementsView\b/)),
    /\broadmap=/,
    'the view never receives the roadmap',
  );
  assert.match(
    page,
    /timeZone=\{[^}]*\.ok\s*\?[^}]*timeZone[^}]*:\s*null\s*\}/,
  );
  const api = [
    ...page.matchAll(/import\s*\{([^}]*)\}\s*from\s*'[./]*api-client'/g),
  ]
    .flatMap((m) => m[1]!.split(',').map((name) => name.trim()))
    .filter(Boolean)
    .sort();
  assert.deepEqual(api, [
    'getMilestones',
    'getRewards',
    'getRoadmap',
    'getSavedPreferences',
    'getStreak',
  ]);
});

test('AC2: achievementsText has a title in both locales', async () => {
  const mod = await load(COPY);
  const text = mod.achievementsText as Record<Locale, { title: string }>;
  assert.ok(text, 'achievementsText is exported');
  for (const locale of ['en', 'ar'] as const)
    assert.ok(
      typeof text[locale]?.title === 'string' && text[locale].title.length > 0,
      `${locale} title`,
    );
});

test('AC3: loading renders the header without a level block and a status line, with no animation', async () => {
  const loading = read('./achievements/loading.tsx');
  assert.doesNotMatch(loading, /^\s*['"]use client['"]/m);
  assert.match(loading, /achievements-page/);
  assert.match(loading, /<AchievementsHeader\s+locale=\{locale\}\s*\/>/);
  assert.match(loading, /<p role="status">/);
  assert.match(loading, /getPreferences\(\)/);
  assert.doesNotMatch(loading, /animat|transition|rewards=|<PageContent\b/);
  const copyFile = read('./achievements/achievements-copy.ts');
  assert.ok(copyFile.includes(t.en.loading), 'English loading text');
  assert.ok(copyFile.includes(t.ar.loading), 'Arabic loading text');
  const Header = await exported<React.FC<Record<string, unknown>>>(
    VIEW,
    'AchievementsHeader',
  );
  const html = wrap(createElement(Header, { locale: 'en' }));
  assert.ok(!hasClass(html, 'achievements-level'), 'no level block');
  assert.match(textOf(html), new RegExp(`^${t.en.eyebrow} ${t.en.h1}`));
});

test('AC26 and AC20: no client module, fetch, writes or storage under achievements/; the nav link; no new dependency', () => {
  const dir = new URL('./achievements/', import.meta.url);
  const files = readdirSync(dir).filter((name) => /\.(ts|tsx)$/.test(name));
  assert.deepEqual([...files].sort(), [
    'achievements-copy.ts',
    'achievements-view.tsx',
    'loading.tsx',
    'page.tsx',
  ]);
  for (const name of files) {
    const source = readFileSync(new URL(name, dir), 'utf8');
    assert.doesNotMatch(source, /['"]use client['"]/, name);
    assert.doesNotMatch(source, /\bfetch\(/, name);
    assert.doesNotMatch(source, /\bmethod:/, name);
    assert.doesNotMatch(source, /localStorage|sessionStorage/, name);
    assert.doesNotMatch(source, /['"]use server['"]/, `${name}: no actions`);
    if (name !== 'page.tsx')
      assert.doesNotMatch(
        source,
        /import\s*\{[^}]*\}\s*from\s*'[./]*api-client'/,
        `${name} imports no api-client value`,
      );
  }
  const shell = read('./shell.tsx');
  assert.match(
    shell,
    /\{\s*icon: 'achievements',\s*href: '\/achievements'\s*\}/,
  );
  assert.match(shell, /\{ icon: 'community', href: '\/community' \}/);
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

// --- AC 19: signed out ------------------------------------------------------------

for (const locale of ['en', 'ar'] as const)
  test(`AC19: signed out (${locale}) shows the header, the sign-in text and link, and no data`, async () => {
    const html = await renderSignedOut(locale);
    assert.ok(hasClass(html, 'achievements-page'));
    assert.ok(hasClass(html, 'achievements-header'));
    const block = byClass(html, 'achievements-signed-out');
    assert.ok(textOf(block).includes(t[locale].signedOut));
    const link = links(block).find((entry) => entry.text === t[locale].signIn);
    assert.ok(link, 'the sign-in link');
    assert.equal(link.href, '/login?next=%2Fachievements');
    assert.equal(
      link.href,
      `/login?next=${encodeURIComponent('/achievements')}`,
    );
    for (const name of [
      'achievements-badges',
      'achievements-level',
      'achievements-badge-count',
      'achievements-ledger-card',
      'achievements-streak',
    ])
      assert.ok(!hasClass(html, name), `no .${name}`);
    assert.doesNotMatch(html, /<table\b/);
    assert.doesNotMatch(textOf(html), /[0-9\u0660-\u0669]/, 'no digit');
    assert.deepEqual(headings(html), [`h1 ${t[locale].h1}`]);
  });

// --- AC 4, 5: header --------------------------------------------------------------

test('AC4: the header holds the eyebrow, the h1, the lead and the level block, in this order', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await render({ locale });
    const page = byClass(html, 'achievements-page');
    assert.match(page, /^<section\b[^>]*class="[^"]*\bpage-content\b/);
    const header = byClass(html, 'achievements-header');
    assert.match(header, /^<header\b/);
    const eyebrow = byClass(header, 'eyebrow');
    assert.equal(textOf(eyebrow), t[locale].eyebrow);
    assert.match(eyebrow, /aria-hidden="true"/, 'the dot is hidden');
    const h1 = header.search(/<h1\b/);
    const lead = header.indexOf(t[locale].lead);
    const level = indexOfClass(header, 'achievements-level');
    assert.ok(header.indexOf(t[locale].eyebrow) < h1, `${locale} eyebrow`);
    assert.ok(h1 >= 0 && h1 < lead, `${locale} h1 then lead`);
    assert.ok(lead < level, `${locale} lead then level`);
    assert.equal(
      textOf(header.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/)?.[1] ?? ''),
      t[locale].h1,
    );
    assert.match(
      header,
      new RegExp(`<p\\b[^>]*>${t[locale].lead.replace(/[.]/g, '\\.')}</p>`),
    );
  }
});

test('AC5: the level chip formats balance and level per locale, numbers in <bdi>, with the next level line', async () => {
  const rewards = ok(
    rewardsData({ balance: 1240, level: 3, nextLevelAt: 1500 }),
  );
  const en = byClass(await render({ rewards }), 'achievements-level');
  assert.equal(textOf(en), '1,240 XP · Level 3 Next level at 1,500 XP');
  assert.match(en, /<bdi\b[^>]*>1,240<\/bdi>/);
  assert.match(en, /<bdi\b[^>]*>3<\/bdi>/);
  assert.match(en, /<bdi\b[^>]*>1,500<\/bdi>/);
  const ar = byClass(
    await render({ locale: 'ar', rewards }),
    'achievements-level',
  );
  assert.equal(textOf(ar), 'المستوى ٣ · ١٬٢٤٠ XP المستوى التالي عند ١٬٥٠٠ XP');
  assert.match(ar, /<bdi\b[^>]*>١٬٢٤٠<\/bdi>/);
  assert.match(ar, /<bdi\b[^>]*>٣<\/bdi>/);
  for (const level of [en, ar]) {
    assert.ok(svgCount(level) >= 1, 'the bolt icon');
    assert.doesNotMatch(level, /role="progressbar"|<progress\b/, 'no bar');
  }
});

test('AC5: the highest level reads as such; a failed rewards result shows no level block', async () => {
  const top = ok(rewardsData({ balance: 1240, level: 8, nextLevelAt: null }));
  for (const locale of ['en', 'ar'] as const) {
    const level = byClass(
      await render({ locale, rewards: top }),
      'achievements-level',
    );
    assert.ok(textOf(level).endsWith(t[locale].highest), locale);
    for (const error of ['failed', 'unavailable', 'unauthenticated']) {
      const html = await render({ locale, rewards: failed(error) });
      assert.ok(!hasClass(html, 'achievements-level'), `${locale} ${error}`);
      assert.ok(hasClass(html, 'achievements-header'));
    }
  }
});

// --- AC 6, 23: layout and outline ----------------------------------------------------

test('AC6 and AC23: grid order is badges, side (streak, note), history; headings follow it', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await render({ locale });
    const grid = byClass(html, 'achievements-grid');
    const at = (name: string) => indexOfClass(grid, name);
    assert.ok(at('achievements-badges') >= 0);
    assert.ok(at('achievements-badges') < at('achievements-side'));
    assert.ok(at('achievements-side') < at('achievements-ledger-card'));
    const side = byClass(grid, 'achievements-side');
    assert.ok(
      indexOfClass(side, 'achievements-streak') >= 0 &&
        indexOfClass(side, 'achievements-streak') <
          indexOfClass(side, 'achievements-note'),
      'streak then note inside the side wrapper',
    );
    assert.ok(!hasClass(side, 'achievements-ledger-card'));
    assert.ok(
      indexOfClass(html, 'achievements-header') <
        indexOfClass(html, 'achievements-grid'),
    );
    const outline = headings(html).filter((h) => /^h[12]/.test(h));
    assert.deepEqual(outline, [
      `h1 ${t[locale].h1}`,
      `h2 ${t[locale].badges}`,
      `h2 ${t[locale].streak}`,
      `h2 ${t[locale].note}`,
      `h2 ${t[locale].ledger}`,
    ]);
    assert.equal((html.match(/<h1\b/g) ?? []).length, 1);
    assert.equal(
      (html.match(/<h3\b/g) ?? []).length,
      tiles(html).length,
      'an h3 per badge tile and no other',
    );
  }
});

test('AC23: every svg is aria-hidden in every state', async () => {
  const renders = [
    await render(),
    await render({ locale: 'ar' }),
    await render({ rewards: ok(emptyRewards()) }),
    await render({ rewards: failed('failed'), streak: failed('failed') }),
    await renderSignedOut('en'),
  ];
  for (const html of renders)
    for (const svg of html.match(/<svg\b[^>]*>/g) ?? [])
      assert.match(svg, /aria-hidden="true"/, svg);
});

// --- AC 7-10: badges -------------------------------------------------------------

test('AC7, AC9 and A27: none earned shows the three fixed kinds and the five milestone tiles locked, in order, with a zero count', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await render({ locale, rewards: ok(emptyRewards()) });
    const box = card(html, t[locale].badges);
    assert.match(box, /^<section\b[^>]*class="[^"]*\bhabits-card\b[^"]*"/);
    assert.match(box, /^<section\b[^>]*class="[^"]*\bachievements-badges\b/);
    assert.match(box, /aria-labelledby="achievements-badges-title"/);
    assert.match(box, /<h2 id="achievements-badges-title">/);
    const head = byClass(box, 'habits-card-head');
    assert.equal(
      textOf(byClass(head, 'achievements-badge-count')),
      locale === 'en' ? 'No badges earned yet' : 'لا شارات مكتسبة بعد',
    );
    assert.match(byClass(box, 'achievements-badge-grid'), /^<ul\b/);
    const list = tiles(html);
    assert.deepEqual(
      list.map((tile) => tile.name),
      [
        ...fixedKinds.map((kind) => badgeLabels[kind][locale]),
        ...milestoneNames[locale],
      ],
    );
    for (const tile of list.slice(3)) {
      assert.ok(tile.locked, `${tile.name} locked`);
      assert.deepEqual(
        tile.status.map(({ tone, text }) => ({ tone, text })),
        [{ tone: 'neutral', text: t[locale].notEarned }],
      );
    }
    for (const [i, tile] of list.slice(0, 3).entries()) {
      assert.match(tile.html, /^<li\b/);
      assert.ok(tile.locked, `${tile.name} locked`);
      assert.deepEqual(
        tile.status.map(({ tone, text }) => ({ tone, text })),
        [{ tone: 'neutral', text: t[locale].notEarned }],
      );
      assert.ok(
        tile.text.includes(t[locale].descriptions[fixedKinds[i]!]),
        `${tile.name} description`,
      );
    }
  }
});

test('AC7, AC8 and AC9: earned, stage, unknown and empty-key badges', async () => {
  const rewards = ok(
    rewardsData({
      badges: [
        'first_assignment',
        'stage_complete:html',
        'unknown_badge',
        'stage_complete:',
      ],
    }),
  );
  for (const locale of ['en', 'ar'] as const) {
    const html = await render({
      locale,
      rewards,
      stageNames: { html: 'HTML' },
    });
    const list = tiles(html);
    const stageName = badgeLabels.stage_complete[locale].replace(
      '{stage}',
      'HTML',
    );
    assert.deepEqual(
      list.map((tile) => tile.name),
      [
        ...fixedKinds.map((kind) => badgeLabels[kind][locale]),
        ...milestoneNames[locale],
        stageName,
      ],
    );
    assert.deepEqual(
      list.map((tile) => tile.locked),
      [false, true, true, true, true, true, true, true, false],
    );
    for (const tile of list)
      assert.deepEqual(
        tile.status.map(({ tone, text }) => ({ tone, text })),
        tile.locked
          ? [{ tone: 'neutral', text: t[locale].notEarned }]
          : [{ tone: 'success', text: t[locale].earned }],
        tile.name,
      );
    assert.match(list[8]!.h3, /<bdi\b[^>]*>HTML<\/bdi>/);
    assert.ok(list[8]!.text.includes(t[locale].descriptions.stage_complete));
    assert.equal(
      textOf(byClass(card(html, t[locale].badges), 'achievements-badge-count')),
      locale === 'en' ? '2 earned' : 'شارتان مكتسبتان',
    );
    assert.doesNotMatch(html, /unknown_badge|stage_complete/);
  }
});

test('AC8: a stage key without a name reads "Stage complete", never the key; duplicates count once', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await render({
      locale,
      rewards: ok(
        rewardsData({
          badges: [
            'first_project',
            'first_project',
            'stage_complete:zz-stage-key',
            'stage_complete:zz-stage-key',
          ],
        }),
      ),
      stageNames: {},
    });
    const list = tiles(html);
    assert.deepEqual(
      list.map((tile) => tile.name),
      [
        ...fixedKinds.map((kind) => badgeLabels[kind][locale]),
        ...milestoneNames[locale],
        t[locale].stageFallback,
      ],
    );
    assert.deepEqual(
      list.map((tile) => tile.locked),
      [true, false, true, true, true, true, true, true, false],
    );
    assert.doesNotMatch(html, /zz-stage-key/);
    assert.doesNotMatch(html, /\{stage\}/);
    assert.equal(
      textOf(byClass(card(html, t[locale].badges), 'achievements-badge-count')),
      locale === 'en' ? '2 earned' : 'شارتان مكتسبتان',
    );
  }
});

test('AC7: a locked tile has the lock icon and the locked class; an earned one has neither', async () => {
  const earnedAll = await render({
    rewards: ok(rewardsData({ badges: [...fixedKinds] })),
  });
  const none = await render({ rewards: ok(emptyRewards()) });
  // The three fixed kinds, then the five milestone tiles (#84c), locked here.
  const earnedTiles = tiles(earnedAll).slice(0, 3);
  const lockedTiles = tiles(none);
  assert.equal(tiles(earnedAll).length, 3 + 5);
  assert.equal(earnedTiles.length, 3);
  for (const [i, tile] of earnedTiles.entries()) {
    assert.ok(!tile.locked);
    assert.ok(
      svgCount(lockedTiles[i]!.html) > svgCount(tile.html),
      `${tile.name}: a lock icon when locked`,
    );
  }
  assert.equal(
    textOf(byClass(card(earnedAll, t.en.badges), 'achievements-badge-count')),
    '3 earned',
  );
});

test('AC9: earnedCountText covers the Arabic plural forms and English', async () => {
  const earnedCountText =
    await copy<(l: Locale, n: number) => unknown>('earnedCountText');
  const ar: [number, string][] = [
    [0, 'لا شارات مكتسبة بعد'],
    [1, 'شارة واحدة مكتسبة'],
    [2, 'شارتان مكتسبتان'],
    [3, '٣ شارات مكتسبة'],
    [11, '١١ شارة مكتسبة'],
    [100, '١٠٠ شارة مكتسبة'],
  ];
  for (const [n, text] of ar)
    assert.equal(plain(earnedCountText('ar', n)), text, `ar ${n}`);
  assert.equal(plain(earnedCountText('en', 0)), 'No badges earned yet');
  assert.equal(plain(earnedCountText('en', 1)), '1 earned');
  assert.equal(plain(earnedCountText('en', 5)), '5 earned');
  assert.match(
    renderToStaticMarkup(
      createElement(Fragment, null, earnedCountText('ar', 3) as ReactNode),
    ),
    /<bdi\b[^>]*>٣<\/bdi>/,
    'the number in <bdi>',
  );
});

test('AC10 and AC14: a failed rewards result fails the badges and history cards, with no tile, table or count', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await render({ locale, rewards: failed('failed') });
    const box = card(html, t[locale].badges);
    assert.ok(!hasClass(box, 'achievements-badge-count'));
    assert.ok(!hasClass(box, 'achievements-badge'));
    assert.ok(!textOf(box).includes(t[locale].notEarned));
    assert.equal(banners(box), 1);
    assert.ok(textOf(box).includes(habitsText[locale].error));
    const ledger = card(html, t[locale].ledger);
    assert.doesNotMatch(ledger, /<table\b/);
    assert.equal(banners(ledger), 1);
    for (const line of [
      t[locale].newest,
      t[locale].provisional,
      t[locale].empty,
    ])
      assert.ok(!textOf(ledger).includes(line), line);
    assert.equal(banners(html), 2, 'one banner per rewards card');
    const signedOut = await render({
      locale,
      rewards: failed('unauthenticated'),
    });
    const badgesBox = card(signedOut, t[locale].badges);
    assert.equal(banners(badgesBox), 0);
    assert.ok(textOf(badgesBox).includes(habitsText[locale].signIn));
    assert.ok(
      textOf(card(signedOut, t[locale].ledger)).includes(
        habitsText[locale].signIn,
      ),
    );
  }
});

// --- AC 11-14: XP history -----------------------------------------------------------

test('AC11 and AC12: the history card heads a labelled table with Event, Date and XP columns', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await render({ locale });
    const box = card(html, t[locale].ledger);
    assert.match(box, /^<section\b[^>]*class="[^"]*\bhabits-card\b/);
    assert.match(
      box,
      /^<section\b[^>]*class="[^"]*\bachievements-ledger-card\b/,
    );
    assert.match(box, /aria-labelledby="achievements-ledger-title"/);
    assert.match(box, /<h2 id="achievements-ledger-title">/);
    assert.ok(textOf(box).includes(t[locale].newest));
    assert.ok(textOf(box).includes(t[locale].provisional));
    const wrapper = byClass(box, 'achievements-ledger-wrap');
    assert.match(wrapper, /^<div\b/);
    const table = byClass(wrapper, 'achievements-ledger');
    assert.match(
      table,
      /^<table\b[^>]*class="progress-table achievements-ledger"/,
    );
    assert.match(table, /aria-labelledby="achievements-ledger-title"/);
    const head = headCells(table);
    assert.deepEqual(
      head.map((cell) => cell.text),
      t[locale].columns,
    );
    for (const cell of head) assert.equal(attr(cell.attrs, 'scope'), 'col');
    const rows = bodyRows(table);
    assert.equal(rows.length, 3);
    for (const cells of rows) {
      assert.deepEqual(
        cells.map((cell) => [cell.tag, attr(cell.attrs, 'data-label')]),
        t[locale].columns.map((column) => ['td', column]),
      );
    }
  }
});

test('AC12: a row per entry in API order with the event label for every kind, an unknown kind as "Reward"', async () => {
  const rewards = ok(rewardsData({ ledger: everyKind() }));
  const expected = {
    en: [
      'Correction: Assignment passed',
      'Assignment passed',
      'Project accepted',
      'Placement test passed',
      'Challenge completed',
      'Reward',
    ],
    ar: [
      'تصحيح: اجتياز تكليف',
      'اجتياز تكليف',
      'قبول مشروع',
      'اجتياز اختبار تحديد المستوى',
      'إتمام تحدٍّ',
      'مكافأة',
    ],
  };
  for (const locale of ['en', 'ar'] as const) {
    const html = await render({ locale, rewards });
    const rows = bodyRows(byClass(html, 'achievements-ledger'));
    assert.equal(rows.length, 6);
    assert.deepEqual(
      rows.map((cells) =>
        attr(cells[1]!.inner.match(/<time\b([^>]*)>/)?.[1] ?? '', 'datetime'),
      ),
      everyKind().map((entry) => entry.createdAt),
      'API order, <time dateTime>',
    );
    for (const [i, cells] of rows.entries()) {
      const label = expected[locale][i]!;
      if (i === 0) {
        assert.ok(cells[0]!.text.startsWith(label), cells[0]!.text);
        assert.ok(cells[0]!.text.includes(t[locale].correctionNote));
      } else assert.equal(cells[0]!.text, label);
    }
  }
});

test('AC12: ledgerEventText labels each kind and prefixes corrections', async () => {
  const ledgerEventText =
    await copy<
      (l: Locale, kind: string, entry: 'award' | 'reversal') => string
    >('ledgerEventText');
  assert.equal(
    ledgerEventText('en', 'placement_pass', 'reversal'),
    'Correction: Placement test passed',
  );
  assert.equal(
    ledgerEventText('en', 'project_accepted', 'award'),
    'Project accepted',
  );
  assert.equal(ledgerEventText('en', 'something_else', 'award'), 'Reward');
  assert.equal(
    ledgerEventText('ar', 'something_else', 'reversal'),
    'تصحيح: مكافأة',
  );
  assert.equal(
    ledgerEventText('ar', 'challenge_verified', 'award'),
    'إتمام تحدٍّ',
  );
});

/** The element children directly inside `html` (comments and text skipped). */
const childElements = (html: string) => {
  const voids = /^(area|br|col|embed|hr|img|input|link|meta|source|wbr)$/i;
  const children: string[] = [];
  let depth = 0;
  for (const tag of html.matchAll(/<(\/?)([a-z][\w-]*)\b[^>]*?(\/?)>/gi)) {
    const [, closing, name, selfClosing] = tag;
    if (closing) depth -= 1;
    else {
      if (depth === 0) children.push(name!.toLowerCase());
      if (!selfClosing && !voids.test(name!)) depth += 1;
    }
  }
  return children;
};

test('AC12 and AC21: a correction keeps its event and note in one element, so the 320px grid keeps them in the value column', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const rows = bodyRows(
      byClass(await render({ locale }), 'achievements-ledger'),
    );
    const reversal = rows.find((cells) =>
      cells[0]!.text.includes(t[locale].correctionNote),
    );
    assert.ok(reversal, 'the default data has a correction row');
    for (const cells of rows) {
      const event = cells[0]!;
      assert.deepEqual(childElements(event.inner), ['div'], event.inner);
      const wrapper = byClass(event.inner, 'achievements-ledger-event-cell');
      assert.match(wrapper, /^<div\b/);
      assert.equal(
        textOf(wrapper),
        event.text,
        'everything sits in the one child',
      );
    }
    const wrapper = byClass(
      reversal![0]!.inner,
      'achievements-ledger-event-cell',
    );
    assert.ok(hasClass(wrapper, 'achievements-ledger-event'));
    assert.ok(hasClass(wrapper, 'achievements-ledger-note'));
    assert.ok(textOf(wrapper).includes(t[locale].correctionNote));
  }
  for (const width of [320, 719, 1440]) {
    assert.equal(
      value('.achievements-ledger-event-cell', 'display', width),
      'grid',
    );
    assert.equal(
      value('.achievements-ledger-event-cell', 'min-inline-size', width),
      '0',
    );
  }
});

test('AC12: XP chips are signed, in <bdi dir="ltr">, success for +, warning for -, neutral for 0', async () => {
  const rewards = ok(rewardsData({ ledger: everyKind() }));
  const expected = {
    en: ['-20 XP', '+20 XP', '+60 XP', '+30 XP', '0 XP', '+5 XP'],
    ar: ['-٢٠ XP', '+٢٠ XP', '+٦٠ XP', '+٣٠ XP', '٠ XP', '+٥ XP'],
  };
  const tones = [
    'warning',
    'success',
    'success',
    'success',
    'neutral',
    'success',
  ];
  for (const locale of ['en', 'ar'] as const) {
    const rows = bodyRows(
      byClass(await render({ locale, rewards }), 'achievements-ledger'),
    );
    for (const [i, cells] of rows.entries()) {
      const chips = badges(cells[2]!.inner);
      assert.equal(chips.length, 1, `row ${i}`);
      assert.equal(chips[0]!.tone, tones[i]);
      assert.equal(chips[0]!.text, expected[locale][i]);
      assert.match(chips[0]!.inner, /<bdi dir="ltr">/);
    }
  }
});

test('AC12: xpText uses an ASCII sign and Intl digits, never signDisplay marks', async () => {
  const xpText = await copy<(l: Locale, xp: number) => string>('xpText');
  assert.equal(xpText('en', 1240), '+1,240 XP');
  assert.equal(xpText('en', -20), '-20 XP');
  assert.equal(xpText('en', 0), '0 XP');
  assert.equal(xpText('ar', 1240), '+١٬٢٤٠ XP');
  assert.equal(xpText('ar', -20), '-٢٠ XP');
  assert.equal(xpText('ar', 0), '٠ XP');
  for (const text of [xpText('ar', -20), xpText('ar', 30), xpText('en', -5)])
    assert.doesNotMatch(text, /[\u061C\u200E\u200F\u2212]/);
});

test('AC12: ledgerMomentText follows the saved zone, else UTC with a note, whatever process.env.TZ is', async () => {
  const ledgerMomentText =
    await copy<(l: Locale, iso: string, zone: string | null) => string>(
      'ledgerMomentText',
    );
  const iso = '2026-12-13T22:30:00Z';
  for (const zone of ['Pacific/Kiritimati', 'America/Los_Angeles', 'UTC'])
    await inZone(zone, () => {
      const cairo = ledgerMomentText('en', iso, 'Africa/Cairo');
      assert.ok(cairo.includes('December 14, 2026'), `${zone}: ${cairo}`);
      assert.doesNotMatch(cairo, /UTC/);
      for (const bad of [null, 'Not/AZone']) {
        const utc = ledgerMomentText('en', iso, bad);
        assert.ok(utc.includes('December 13, 2026'), `${zone}: ${utc}`);
        assert.ok(utc.endsWith(' (UTC)'), utc);
        const ar = ledgerMomentText('ar', iso, bad);
        assert.ok(ar.includes('ديسمبر'), ar);
        assert.ok(ar.endsWith(' (بتوقيت UTC)'), ar);
      }
      const arCairo = ledgerMomentText('ar', iso, 'Africa/Cairo');
      assert.ok(arCairo.includes('١٤ ديسمبر ٢٠٢٦'), arCairo);
      assert.doesNotMatch(arCairo, /[\u061C\u200E\u200F]/);
    });
});

test('AC12: the rendered date cell is a <time> in the saved zone', async () => {
  const first = (html: string) =>
    bodyRows(byClass(html, 'achievements-ledger'))[0]![1]!;
  const cairo = first(await render());
  assert.match(
    cairo.inner,
    /<time\b[^>]*\bdatetime="2026-12-13T22:30:00.000Z"/i,
  );
  assert.ok(cairo.text.includes('December 14, 2026'), cairo.text);
  assert.doesNotMatch(cairo.text, /UTC/);
  const utc = first(await render({ timeZone: null }));
  assert.ok(utc.text.includes('December 13, 2026'), utc.text);
  assert.ok(utc.text.endsWith('(UTC)'), utc.text);
});

test('AC13: an empty ledger shows the empty text and no table', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const box = card(
      await render({ locale, rewards: ok(emptyRewards()) }),
      t[locale].ledger,
    );
    assert.doesNotMatch(box, /<table\b/);
    assert.match(
      box,
      new RegExp(`<p\\b[^>]*>${t[locale].empty.replace(/[.]/g, '\\.')}</p>`),
    );
  }
});

test('AC12 and AC24: no ledger id, source id or raw event code in the HTML', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await render({
      locale,
      rewards: ok(rewardsData({ ledger: everyKind() })),
    });
    for (const raw of [
      ...rowIds,
      ...sources,
      'assignment_pass',
      'project_accepted',
      'placement_pass',
      'challenge_verified',
      'mystery_kind',
      'configVersion',
    ])
      assert.ok(!html.includes(raw), `${locale}: ${raw}`);
  }
});

// --- AC 15-17: streak ----------------------------------------------------------------

const streakBox = async (
  locale: Locale,
  streak: Result<StreakResponse>,
  timeZone: string | null = 'Africa/Cairo',
) => card(await render({ locale, streak, timeZone }), t[locale].streak);

test('AC15: the streak card head and its day chip for null, 0, 1, 2 and 11', async () => {
  const cases: [number | null, string, string, string][] = [
    [null, 'neutral', t.en.notAvailable, t.ar.notAvailable],
    [0, 'neutral', t.en.noStreak, t.ar.noStreak],
    [1, 'info', '1 day', 'يوم واحد'],
    [2, 'info', '2 days', 'يومان'],
    [11, 'info', '11 days', '١١ يومًا'],
  ];
  for (const [current, tone, en, ar] of cases)
    for (const locale of ['en', 'ar'] as const) {
      const box = await streakBox(
        locale,
        ok(streakData({ current, longest: Math.max(current ?? 0, 6) })),
      );
      assert.match(
        box,
        /^<section\b[^>]*class="[^"]*\bhabits-card\b[^"]*\bachievements-streak\b/,
      );
      assert.match(box, /<h2 id="achievements-streak-title">/);
      const head = byClass(box, 'habits-card-head');
      const chips = badges(head);
      assert.equal(chips.length, 1, `${locale} ${current}`);
      assert.equal(chips[0]!.tone, tone, `${locale} ${current}`);
      assert.equal(chips[0]!.text, locale === 'en' ? en : ar);
    }
});

test('AC15: daysText covers the Arabic plural forms and English', async () => {
  const daysText = await copy<(l: Locale, n: number) => unknown>('daysText');
  const ar: [number, string][] = [
    [1, 'يوم واحد'],
    [2, 'يومان'],
    [3, '٣ أيام'],
    [11, '١١ يومًا'],
    [100, '١٠٠ يوم'],
  ];
  for (const [n, text] of ar)
    assert.equal(plain(daysText('ar', n)), text, `ar ${n}`);
  assert.equal(plain(daysText('en', 1)), '1 day');
  assert.equal(plain(daysText('en', 9)), '9 days');
  assert.match(
    renderToStaticMarkup(
      createElement(Fragment, null, daysText('ar', 11) as ReactNode),
    ),
    /<bdi\b[^>]*>١١<\/bdi>/,
  );
});

test('AC15: longest and last counted day, "None yet" when there is none', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const none = definitions(
      await streakBox(
        locale,
        ok(streakData({ current: 0, longest: 0, lastAttributedDate: null })),
      ),
    );
    assert.deepEqual(
      none.map(({ term, text }) => [term, text]),
      [
        [t[locale].longest, t[locale].noneYet],
        [t[locale].lastDay, t[locale].noneYet],
      ],
    );
    const some = definitions(await streakBox(locale, ok(streakData())));
    assert.deepEqual(
      some.map(({ term, text }) => [term, text]),
      [
        [t[locale].longest, locale === 'en' ? '6 days' : '٦ أيام'],
        [
          t[locale].lastDay,
          locale === 'en' ? 'November 1, 2026' : '١ نوفمبر ٢٠٢٦',
        ],
      ],
    );
    assert.match(some[1]!.inner, /<time\b[^>]*\bdatetime="2026-11-01"/i);
  }
});

test('AC15: calendarDateText reads the date from its UTC parts whatever process.env.TZ is', async () => {
  const calendarDateText =
    await copy<(l: Locale, date: string) => string>('calendarDateText');
  for (const zone of ['America/Los_Angeles', 'Pacific/Kiritimati', 'UTC'])
    await inZone(zone, () => {
      assert.equal(
        calendarDateText('en', '2026-11-01'),
        'November 1, 2026',
        zone,
      );
      const ar = calendarDateText('ar', '2026-11-01');
      assert.ok(ar.includes('نوفمبر') && ar.includes('١'), `${zone}: ${ar}`);
      assert.doesNotMatch(ar, /[\u061C\u200E\u200F]/);
    });
});

test('AC16: the rules at ruleVersion 1, with 12:00 and the saved zone line', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const box = await streakBox(locale, ok(streakData()));
    const rules = byClass(box, 'achievements-streak-rules');
    assert.match(rules, /^<ul\b/);
    const items = [...rules.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((m) =>
      textOf(m[1]!),
    );
    assert.deepEqual(items, [...t[locale].rules, t[locale].zone]);
    assert.match(rules, /<bdi dir="ltr">12:00<\/bdi>/);
    assert.match(rules, /<bdi dir="ltr">Africa\/Cairo<\/bdi>/);
    const utc = byClass(
      await streakBox(locale, ok(streakData()), null),
      'achievements-streak-rules',
    );
    const utcItems = [...utc.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map(
      (m) => textOf(m[1]!),
    );
    assert.deepEqual(utcItems, [...t[locale].rules, t[locale].utcZone]);
    const invalid = await streakBox(locale, ok(streakData()), 'Not/AZone');
    assert.ok(textOf(invalid).includes(t[locale].utcZone));
    assert.doesNotMatch(box, /<button\b/);
  }
});

test('AC16 follow-up: a saved UTC or GMT zone is named, and a failed read never claims no zone is saved', async () => {
  const unread = {
    en: 'Your time zone setting could not be read right now.',
    ar: 'تعذّرت قراءة إعداد منطقتك الزمنية الآن.',
  };
  const zoneLine = {
    en: 'Days follow your saved time zone: UTC.',
    ar: 'تُحسب الأيام حسب منطقتك الزمنية المحفوظة: UTC.',
  };
  const items = (html: string) =>
    [
      ...byClass(html, 'achievements-streak-rules').matchAll(
        /<li\b[^>]*>([\s\S]*?)<\/li>/g,
      ),
    ].map((m) => textOf(m[1]!));
  for (const locale of ['en', 'ar'] as const) {
    for (const timeZone of ['UTC', 'Etc/UTC', 'GMT']) {
      const box = await streakBox(locale, ok(streakData()), timeZone);
      assert.deepEqual(
        items(box),
        [...t[locale].rules, zoneLine[locale]],
        `${locale} ${timeZone}`,
      );
      assert.ok(
        !textOf(box).includes(t[locale].utcZone),
        `${locale} ${timeZone}`,
      );
      assert.match(box, /<bdi dir="ltr">UTC<\/bdi>/);
    }
    const failed = card(
      await render({
        locale,
        streak: ok(streakData()),
        timeZone: null,
        timeZoneFailed: true,
      }),
      t[locale].streak,
    );
    assert.deepEqual(items(failed), [...t[locale].rules, unread[locale]]);
    assert.ok(!textOf(failed).includes(t[locale].utcZone), `${locale}: unread`);
    const missing = card(
      await render({ locale, timeZone: null, timeZoneFailed: false }),
      t[locale].streak,
    );
    assert.ok(textOf(missing).includes(t[locale].utcZone), `${locale}: none`);
  }
  const page = read('./achievements/page.tsx');
  assert.match(page, /timeZoneFailed=\{\s*!\s*\w+\.ok\s*\}/);
});

test('AC16: another ruleVersion hides the rules but keeps the chip and the list', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const box = await streakBox(locale, ok(streakData({ ruleVersion: 2 })));
    assert.ok(!hasClass(box, 'achievements-streak-rules'));
    assert.ok(!textOf(box).includes(t[locale].rules[1]));
    assert.equal(badges(byClass(box, 'habits-card-head')).length, 1);
    assert.equal(definitions(box).length, 2);
  }
});

test('AC17: a failed streak shows CardFailed instead of the chip, list and rules', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await render({ locale, streak: failed('unavailable') });
    const box = card(html, t[locale].streak);
    assert.equal(banners(box), 1);
    assert.ok(textOf(box).includes(habitsText[locale].error));
    assert.equal(badges(box).length, 0);
    assert.doesNotMatch(box, /<dl\b/);
    assert.ok(!hasClass(box, 'achievements-streak-rules'));
    assert.equal(banners(html), 1, 'the rewards cards are untouched');
    const signedOut = card(
      await render({ locale, streak: failed('unauthenticated') }),
      t[locale].streak,
    );
    assert.equal(banners(signedOut), 0);
    assert.ok(textOf(signedOut).includes(habitsText[locale].signIn));
  }
});

// --- AC 18: note ------------------------------------------------------------------

test('AC18: the note card is tonal and present in every signed-in state', async () => {
  const states: Props[] = [
    {},
    {
      rewards: ok(emptyRewards()),
      streak: ok(
        streakData({ current: 0, longest: 0, lastAttributedDate: null }),
      ),
    },
    { rewards: failed('failed') },
    { streak: failed('failed') },
    { rewards: failed('unavailable'), streak: failed('unauthenticated') },
  ];
  const stylesheet = read('./styles.css');
  const tonalByCss =
    /\.achievements-note\s*\{[^}]*background(?:-color)?:\s*var\(--surface-container[\w-]*\)/.test(
      stylesheet,
    );
  for (const locale of ['en', 'ar'] as const)
    for (const state of states) {
      const html = await render({ locale, ...state });
      const box = card(html, t[locale].note);
      assert.match(box, /^<section\b[^>]*class="[^"]*\bachievements-note\b/);
      assert.match(box, /<h2 id="achievements-note-title">/);
      assert.ok(svgCount(box) >= 1, 'the info icon');
      assert.ok(textOf(box).includes(t[locale].noteBody));
      assert.ok(
        /class="[^"]*\bui-card-tonal\b/.test(box) || tonalByCss,
        'the tonal surface',
      );
    }
});

// --- AC 24, 25: honesty and text bans ---------------------------------------------------

const bidi = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/;
const glyphs =
  /[\u2713\u25B6\u2715\u26A1]|\u{1F525}|\p{Extended_Pictographic}/u;
const bannedText = [
  'Level 7',
  '1,240',
  'of 6',
  'من 6',
  'Milestone',
  'معلم',
  '7-Day',
  'استمرارية 7',
  'Preview',
  'معاينة',
  'Immutable',
  'PRD',
  'XP-9',
  // #84c (A29): the Figma sample names.
  'Verified Streak',
  'Track Milestone',
];
const rawCodes = [
  'assignment_pass',
  'project_accepted',
  'placement_pass',
  'challenge_verified',
  'first_assignment',
  'first_project',
  'placement_passed',
  'stage_complete',
  'configVersion',
  ...rowIds,
  ...sources,
];

test('AC24 and AC25: no banned text, raw code, template text, glyph or bidi mark in any state', async () => {
  const states: Props[] = [
    {},
    {
      rewards: ok(
        rewardsData({ badges: [...fixedKinds, 'stage_complete:html'] }),
      ),
    },
    {
      rewards: ok(emptyRewards()),
      streak: ok(
        streakData({ current: 0, longest: 0, lastAttributedDate: null }),
      ),
    },
    { streak: ok(streakData({ current: null })) },
    { rewards: failed('failed') },
    { streak: failed('failed') },
    { rewards: failed('unauthenticated'), streak: failed('unavailable') },
    { timeZone: null },
    // #84c: milestones recorded and the 7-day badge earned, or no streak read.
    {
      milestones: ok(
        milestonesData(
          {
            10: '2026-11-02T21:30:00.000Z',
            25: '2026-12-01T09:00:00.000Z',
          },
          { days: 7, earned: true },
        ),
      ),
    },
    { milestones: ok(milestonesData({}, null)), timeZone: null },
  ];
  for (const locale of ['en', 'ar'] as const) {
    const renders = [
      ...(await Promise.all(
        states.map((state) => render({ locale, ...state })),
      )),
      await renderSignedOut(locale),
    ];
    for (const html of renders) {
      const text = textOf(html);
      for (const banned of bannedText)
        assert.ok(!text.includes(banned), `${locale}: "${banned}"`);
      assert.doesNotMatch(text, /#\d/, `${locale}: # followed by a digit`);
      for (const raw of rawCodes)
        assert.ok(!html.includes(raw), `${locale}: raw ${raw}`);
      assert.doesNotMatch(
        html,
        /IC\(|\{stage\}|\{n\}|\{h\}|\{zone\}|\{level\}/,
      );
      assert.doesNotMatch(html, glyphs, `${locale}: glyph or emoji`);
      assert.doesNotMatch(html, bidi, `${locale}: bidi or hidden mark`);
    }
  }
});

test('AC24 and AC25: the achievements sources hold no bidi mark and no zone literal', () => {
  const dir = new URL('./achievements/', import.meta.url);
  for (const name of readdirSync(dir).filter((n) => /\.(ts|tsx)$/.test(n))) {
    const source = readFileSync(new URL(name, dir), 'utf8');
    assert.doesNotMatch(source, bidi, `${name}: bidi or hidden mark`);
    assert.doesNotMatch(
      source,
      /[\u200B-\u200D\u2060\uFEFF]/,
      `${name}: hidden`,
    );
  }
  for (const name of ['achievements-copy.ts', 'achievements-view.tsx']) {
    const source = readFileSync(new URL(name, dir), 'utf8');
    assert.doesNotMatch(source, /Africa\//, name);
    assert.doesNotMatch(source, /signDisplay|dateStyle/, name);
    assert.doesNotMatch(source, /Date\.now\(\)/, name);
  }
});

// --- AC 6, 21, 22: stylesheet ------------------------------------------------------------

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
const achievementsRules = rules.filter((rule) =>
  rule.selectors.some((selector) => /\.achievements-/.test(selector)),
);
const squash = (text: string | undefined) => text?.replace(/\s+/g, '');
const sectionMark = /\/\*[^*]*Achievements \(#84a\)/;

test('AC22: one "Achievements (#84a)" section with tokens, logical properties and scale radii only', () => {
  assert.match(stylesheet, sectionMark);
  const at = stylesheet.search(sectionMark);
  for (const rule of parseCss(stylesheet.slice(0, at)))
    assert.ok(
      !rule.selectors.some((s) => /\.achievements-/.test(s)),
      `${rule.selectors.join(', ')} is before the section`,
    );
  assert.ok(achievementsRules.length > 5, 'achievements rules found');
  for (const rule of achievementsRules)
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
      assert.notEqual(prop, 'opacity', where);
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
  for (const rule of rules.filter((r) =>
    /progress-table|habits-card|dashboard-/.test(r.selectors.join(' ')),
  ))
    assert.ok(
      !rule.selectors.some((s) => /\.achievements-/.test(s)) ||
        rule.selectors.every((s) => /\.achievements-/.test(s)),
      `${rule.selectors.join(', ')}: an existing rule is not extended`,
    );
});

test('AC6: two named-area columns from 1100px, the side spanning both rows; one column below', () => {
  for (const width of [1100, 1440]) {
    assert.equal(
      squash(value('.achievements-grid', 'grid-template-columns', width)),
      'minmax(0,1fr)minmax(0,27.5rem)',
      `${width}px`,
    );
    assert.equal(
      value('.achievements-grid', 'grid-template-areas', width)
        ?.replace(/"/g, "'")
        .replace(/\s+/g, ' '),
      "'badges side' 'ledger side'",
      `${width}px`,
    );
  }
  assert.equal(
    value('.achievements-grid', 'gap', 1440) ??
      value('.achievements-grid', 'column-gap', 1440),
    '1.25rem',
  );
  assert.equal(value('.achievements-grid', 'align-items', 1440), 'start');
  assert.equal(
    valueWhere(/\.achievements-badges$/, 'grid-area', 1440),
    'badges',
  );
  assert.equal(valueWhere(/\.achievements-side$/, 'grid-area', 1440), 'side');
  assert.equal(
    valueWhere(/\.achievements-ledger-card$/, 'grid-area', 1440),
    'ledger',
  );
  for (const width of [320, 720, 1099]) {
    assert.doesNotMatch(
      value('.achievements-grid', 'grid-template-columns', width) ?? '',
      /27\.5rem/,
      `${width}px is one column`,
    );
    const areas = value('.achievements-grid', 'grid-template-areas', width);
    assert.ok(
      !areas || !/side/.test(areas) || !/badges side/.test(areas),
      `${width}px has no two-column areas`,
    );
  }
});

test('AC21: the badge grid auto-fills 13rem tiles, the ledger wrapper guards overflow, the h1 wraps and shrinks', () => {
  assert.equal(
    squash(
      valueWhere(/\.achievements-badge-grid$/, 'grid-template-columns', 1440),
    ),
    'repeat(auto-fill,minmax(min(100%,13rem),1fr))',
  );
  assert.equal(
    squash(
      valueWhere(/\.achievements-badge-grid$/, 'grid-template-columns', 320),
    ),
    'repeat(auto-fill,minmax(min(100%,13rem),1fr))',
  );
  assert.equal(
    valueWhere(/\.achievements-ledger-wrap$/, 'overflow-x', 320),
    'auto',
  );
  const h1 = /\.achievements-header h1$|\.achievements-title$/;
  assert.equal(valueWhere(h1, 'overflow-wrap', 320), 'anywhere');
  const wide = valueWhere(h1, 'font-size', 1440);
  const narrow = valueWhere(h1, 'font-size', 320);
  assert.ok(wide && px(wide) >= 30 && px(wide) <= 34, `h1 ${wide} at 1440`);
  assert.ok(
    narrow && px(narrow) >= 22 && px(narrow) <= 26,
    `h1 ${narrow} at 320`,
  );
});

test('AC7: a locked tile has a dashed border and muted text', () => {
  const locked = achievementsRules.filter((rule) =>
    rule.selectors.some((s) => /\.achievements-badge-locked/.test(s)),
  );
  assert.ok(locked.length > 0, 'locked tile rules');
  const decls = locked.flatMap((rule) => rule.decls);
  assert.ok(
    decls.some(
      ([prop, val]) => /^border(-style)?$/.test(prop!) && /dashed/.test(val!),
    ),
    'a dashed border',
  );
  assert.ok(
    decls.some(([prop, val]) => prop === 'color' && val === 'var(--muted)'),
    'muted text',
  );
});

// --- #84c Part B: milestone and streak badges (spec .abdy/jobs/84c A27) ----------

const milestoneText = {
  en: {
    description: (n: string) =>
      `Recorded the first time your Full Track progress reaches ${n}%. Progress includes lessons you mark complete.`,
    streak: 'Seven days in a row with server-checked activity.',
    failed: 'Milestone badges could not be loaded.',
  },
  ar: {
    description: (n: string) =>
      `تُسجَّل أول مرة يبلغ فيها تقدمك في المسار الكامل ${n}٪. يشمل التقدم الدروس التي تعلّمها بنفسك.`,
    streak: 'سبعة أيام متتالية بنشاط تحقّق منه الخادم.',
    failed: 'تعذّر تحميل شارات الإنجاز.',
  },
} as const;

test('A27: the five tiles follow the fixed kinds, with honest descriptions, the number in <bdi> and no XP', async () => {
  assert.deepEqual(milestoneBadgeConfig.thresholds, [10, 25, 50, 100]);
  assert.equal(milestoneBadgeConfig.streakDays, 7);
  for (const locale of ['en', 'ar'] as const) {
    const html = await render({ locale });
    const list = tiles(html).slice(3, 8);
    assert.deepEqual(
      list.map((tile) => tile.name),
      milestoneNames[locale],
    );
    const digits =
      locale === 'en' ? ['10', '25', '50', '100'] : ['١٠', '٢٥', '٥٠', '١٠٠'];
    list.slice(0, 4).forEach((tile, i) => {
      // The Arabic percent sign (U+066A) in Arabic, as elsewhere in the app.
      const sign = locale === 'en' ? '%' : '\u066a';
      assert.match(
        tile.h3,
        new RegExp(`<bdi\\b[^>]*>${digits[i]}${sign}</bdi>`),
      );
      assert.ok(
        tile.text.includes(milestoneText[locale].description(digits[i]!)),
        `${locale} ${digits[i]} description`,
      );
      assert.doesNotMatch(tile.text, /verified|موثّق|XP/i);
    });
    assert.ok(list[4]!.text.includes(milestoneText[locale].streak));
    assert.doesNotMatch(list[4]!.text, /XP/);
  }
});

test('A27: a recorded milestone shows its date in the saved zone; the earned streak reads Earned; the count includes them', async () => {
  const milestones = ok(
    milestonesData(
      {
        // 23:30 in Cairo on 2 November, 21:30 UTC.
        10: '2026-11-02T21:30:00.000Z',
        25: '2026-12-01T09:00:00.000Z',
      },
      { days: 7, earned: true },
    ),
  );
  for (const zone of ['UTC', 'Pacific/Kiritimati', 'America/Los_Angeles'])
    await inZone(zone, async () => {
      for (const locale of ['en', 'ar'] as const) {
        const html = await render({ locale, milestones });
        const list = tiles(html).slice(3, 8);
        assert.deepEqual(
          list.map((tile) => tile.locked),
          [false, false, true, true, false],
        );
        assert.deepEqual(
          list.map((tile) =>
            tile.status.map(({ tone, text }) => ({ tone, text })),
          ),
          locale === 'en'
            ? [
                [{ tone: 'success', text: 'Recorded November 2, 2026' }],
                [{ tone: 'success', text: 'Recorded December 1, 2026' }],
                [{ tone: 'neutral', text: t.en.notEarned }],
                [{ tone: 'neutral', text: t.en.notEarned }],
                [{ tone: 'success', text: t.en.earned }],
              ]
            : [
                [{ tone: 'success', text: 'سُجّلت في ٢ نوفمبر ٢٠٢٦' }],
                [{ tone: 'success', text: 'سُجّلت في ١ ديسمبر ٢٠٢٦' }],
                [{ tone: 'neutral', text: t.ar.notEarned }],
                [{ tone: 'neutral', text: t.ar.notEarned }],
                [{ tone: 'success', text: t.ar.earned }],
              ],
          `${zone} ${locale}`,
        );
        assert.match(
          list[0]!.html,
          /<time\b[^>]*dateTime="2026-11-02T21:30:00.000Z"/,
        );
        // Two rewards badges plus two milestones and the streak.
        assert.equal(
          textOf(
            byClass(card(html, t[locale].badges), 'achievements-badge-count'),
          ),
          locale === 'en' ? '5 earned' : '٥ شارات مكتسبة',
        );
      }
    });
  // In UTC (no saved zone) 21:30 on 2 November stays the 2nd; Tokyo is the 3rd.
  const utc = tiles(await render({ milestones, timeZone: null }))[3]!;
  assert.equal(utc.status[0]!.text, 'Recorded November 2, 2026');
  const tokyo = tiles(await render({ milestones, timeZone: 'Asia/Tokyo' }))[3]!;
  assert.equal(tokyo.status[0]!.text, 'Recorded November 3, 2026');
  const recordedDateText =
    await copy<(l: Locale, iso: string, zone: string | null) => unknown>(
      'recordedDateText',
    );
  assert.equal(
    plain(recordedDateText('en', '2026-11-02T21:30:00.000Z', 'Africa/Cairo')),
    'November 2, 2026',
  );
  assert.equal(
    plain(recordedDateText('en', '2026-11-02T22:30:00.000Z', 'Africa/Cairo')),
    'November 3, 2026',
  );
});

test('A27: a failed milestones read hides the five tiles and shows one muted line; no streak read hides only its tile', async () => {
  for (const locale of ['en', 'ar'] as const) {
    for (const error of ['failed', 'unavailable', 'unauthenticated']) {
      const html = await render({ locale, milestones: failed(error) });
      const list = tiles(html);
      assert.deepEqual(
        list.map((tile) => tile.name),
        [
          ...fixedKinds.map((kind) => badgeLabels[kind][locale]),
          badgeLabels.stage_complete[locale].replace('{stage}', 'HTML'),
        ],
      );
      const box = card(html, t[locale].badges);
      assert.match(
        box,
        new RegExp(`<p class="hint">${milestoneText[locale].failed}</p>`),
      );
      assert.equal(banners(box), 0, 'no banner for the milestones');
      assert.equal(
        textOf(byClass(box, 'achievements-badge-count')),
        locale === 'en' ? '2 earned' : 'شارتان مكتسبتان',
      );
      // The rest of the page's bans still hold.
      for (const banned of ['Verified Streak', 'Track Milestone', '7-Day'])
        assert.ok(!textOf(html).includes(banned), banned);
    }
    const ok200 = card(await render({ locale }), t[locale].badges);
    assert.ok(!textOf(ok200).includes(milestoneText[locale].failed));
    const noStreak = tiles(
      await render({ locale, milestones: ok(milestonesData({}, null)) }),
    );
    assert.deepEqual(
      noStreak.slice(3, 7).map((tile) => tile.name),
      milestoneNames[locale].slice(0, 4),
    );
    assert.ok(
      !noStreak.some((tile) => tile.name === milestoneNames[locale][4]),
      'no streak tile without a streak read',
    );
  }
  // A failed rewards read still fails the whole card (AC10).
  const html = await render({ rewards: failed('failed') });
  assert.ok(!hasClass(card(html, t.en.badges), 'achievements-badge-grid'));
  assert.ok(!textOf(html).includes(milestoneText.en.failed));
});

test('A27: the view takes the milestones result and imports only the shared types', () => {
  const view = read('./achievements/achievements-view.tsx');
  assert.match(view, /type MilestonesResponse/);
  assert.match(view, /milestones: Milestones/);
  assert.doesNotMatch(view, /no milestone or streak badge/);
  const copyFile = read('./achievements/achievements-copy.ts');
  for (const locale of ['en', 'ar'] as const) {
    assert.ok(copyFile.includes(milestoneText[locale].streak), locale);
    assert.ok(copyFile.includes(milestoneText[locale].failed), locale);
  }
  assert.doesNotMatch(copyFile, /percent'|style:\s*'percent'/);
});
