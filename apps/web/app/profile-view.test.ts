import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as React from 'react';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import {
  certificateMeResponseSchema,
  communityStatusSchema,
  preferencesResponseSchema,
  progressResponseSchema,
  rewardsResponseSchema,
  type CertificateMeResponse,
  type CommunityStatus,
  type ProgressResponse,
  type RewardsResponse,
} from '@elzero/shared';
import { fileBytes, profileView } from './test-pins';

// #85d: the private profile page /profile. Spec: .abdy/jobs/85d/spec.md.
// Contract (beyond the spec text, which names the files):
// - profile/profile-view.tsx (server) exports ProfileView({ locale, rewards,
//   progress, community, certificate, timeZone }), ProfileHeader({ locale })
//   and ProfileSignedOut({ locale }). The four reads are the api-client
//   results ({ ok: true, data } | { ok: false, error }); timeZone is a zone
//   name or null.
// - profile/profile-copy.ts exports profileText ({ en, ar }, each with
//   `title`), verifiedResults(ledger) (returns the kept ledger rows) and
//   signInHref.
// - profile/page.tsx exports default and generateMetadata; profile/loading.tsx
//   exports default (sync or async).
// There is no DOM library here, so widths, overflow and focus are checked
// from the stylesheet; Hana checks them live (AC 31, AC 37).

// --- Harness -----------------------------------------------------------------

// The .tsx files run as CommonJS under tsx with classic JSX, so provide React
// globally and resolve @elzero/ui to its built entry, as in the 85a test.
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
// The sign-in name and email the page reads for the learner.
type Identity = { name: string | null; email: string | null } | null;
const identity: { value: Identity } = { value: null };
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
    getSignedInIdentity: async () => identity.value,
  },
} as never;
// next/headers outside a request: a cookie jar.
const jar = new Map<string, string>();
const nextHeaders = requireHere.resolve('next/headers');
requireHere.cache[nextHeaders] = {
  id: nextHeaders,
  filename: nextHeaders,
  loaded: true,
  exports: {
    cookies: async () => ({
      get: (name: string) =>
        jar.has(name) ? { name, value: jar.get(name)! } : undefined,
      set: (name: string, value: string) => {
        jar.set(name, value);
      },
    }),
    headers: async () => new Headers(),
  },
} as never;
const resetCookies = (locale: Locale = 'en') => {
  jar.clear();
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
const DIR = './profile/';
const VIEW = `${DIR}profile-view`;
const COPY = `${DIR}profile-copy`;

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
const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');
const readOr = (path: string) => {
  try {
    return read(path);
  } catch {
    return '';
  }
};
const sha = (text: string | Buffer) =>
  createHash('sha256').update(text).digest('hex');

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
const attr = (attrs: string, name: string) =>
  attrs.match(new RegExp(`\\b${name}="([^"]*)"`, 'i'))?.[1];
/** The element labelled by the heading (h2 or h3) whose text is `title`. */
function labelled(html: string, level: 'h2' | 'h3', title: string): string {
  const heading = [
    ...html.matchAll(
      new RegExp(`<${level}\\b([^>]*)>([\\s\\S]*?)</${level}>`, 'g'),
    ),
  ].find((m) => textOf(m[2]!) === title);
  assert.ok(heading, `no ${level} "${title}"`);
  const id = attr(heading[1]!, 'id');
  assert.ok(id, `${level} "${title}" has no id`);
  const at = html.indexOf(`aria-labelledby="${id}"`);
  assert.ok(at >= 0, `nothing is labelled by ${level} "${title}"`);
  return outer(html, html.lastIndexOf('<', at));
}
const card = (html: string, title: string) => labelled(html, 'h2', title);
const links = (html: string) =>
  [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map((m) => ({
    attrs: m[1]!,
    href: attr(m[1]!, 'href') ?? '',
    text: textOf(m[2]!),
  }));
const headings = (html: string) =>
  [...html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/g)].map(
    (m) => `h${m[1]} ${textOf(m[2]!)}`,
  );
const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const banners = (html: string) =>
  (html.match(/class="ui-banner ui-tone-/g) ?? []).length;
/** The text of each <dt> and its <dd>. */
const facts = (html: string) =>
  [
    ...html.matchAll(
      /<dt\b[^>]*>([\s\S]*?)<\/dt>\s*<dd\b[^>]*>([\s\S]*?)<\/dd>/g,
    ),
  ].map((m) => ({ term: textOf(m[1]!), detail: textOf(m[2]!) }));
/** The text of the status badges in `html`, in order. */
const badges = (html: string, tone?: string) =>
  [
    ...html.matchAll(
      /<span class="ui-status-badge ui-tone-([a-z]+)">([\s\S]*?)<\/span>/g,
    ),
  ]
    .filter((m) => !tone || m[1] === tone)
    .map((m) => textOf(m[2]!));

// --- Fixtures ----------------------------------------------------------------

type Locale = 'en' | 'ar';
type Result<T> = { ok: true; data: T } | { ok: false; error: string };
const ok = <T>(data: T) => ({ ok: true as const, data });
const failed = (error: string) => ({ ok: false as const, error });
const locales = ['en', 'ar'] as const;

// Ids and codes, held apart from any name the secret scan watches.
const learnerId = '3f1e2d4c-5b6a-4798-8a1b-2c3d4e5f6a70';
const rowId = (n: number) =>
  `5b0c7e1a-2d3f-4a5b-8c6d-${String(n).padStart(12, '0')}`;
const sourceOf = (n: number) =>
  `9e8d7c6b-5a49-4382-9716-${String(n).padStart(12, '0')}`;
const sample = '0123456789abcdefghjkmnpqrstvwxyz';
const shareSample = 'abcdefghjkmnpqrstvwxyz01';
const printedName = 'Nadia Example';
const alias = 'quiet-falcon-studies'; // 20 characters
const reservedAlias = 'reserved-heron';
const issuedAt = '2026-12-10T09:30:00.000Z';
const sharedAt = '2026-12-11T08:00:00.000Z';
const revokedAt = '2026-12-12T10:00:00.000Z';
// The newest verified award: 22:30 UTC is the next day in Cairo.
const lateAt = '2026-12-13T22:30:00Z';

type Row = RewardsResponse['ledger'][number];
const row = (
  n: number,
  eventKind: string,
  source: number,
  createdAt: string,
  entryKind: 'award' | 'reversal' = 'award',
  xp = entryKind === 'award' ? 20 : -20,
): Row => ({
  id: rowId(n),
  eventKind,
  sourceId: sourceOf(source),
  entryKind,
  xp,
  createdAt,
});
// Newest first, as the API sends it. Kept: 1, 2, 5. Dropped: the challenge
// (3), the reversal (4) and the award it takes back (6).
const defaultLedger: Row[] = [
  row(1, 'project_accepted', 11, lateAt, 'award', 60),
  row(2, 'assignment_pass', 12, '2026-12-12T10:00:00Z'),
  row(3, 'challenge_verified', 13, '2026-12-11T10:00:00Z', 'award', 15),
  row(4, 'assignment_pass', 14, '2026-12-10T10:00:00Z', 'reversal'),
  row(5, 'placement_pass', 15, '2026-12-09T10:00:00Z', 'award', 30),
  row(6, 'assignment_pass', 14, '2026-12-08T10:00:00Z'),
];
const rewardsData = (over: Partial<RewardsResponse> = {}): RewardsResponse =>
  rewardsResponseSchema.parse({
    configVersion: 1,
    balance: 400,
    level: 5,
    nextLevelAt: 520,
    badges: ['first_assignment', 'first_project'],
    ledger: defaultLedger,
    ...over,
  });
const progressData = (
  bySource: { selfReport: number; githubUrl: number } = {
    selfReport: 12,
    githubUrl: 3,
  },
): ProgressResponse =>
  progressResponseSchema.parse({
    version: { label: 'Front-End spring release' },
    completion: {
      core: null,
      full: {
        completed: 3,
        required: 10,
        percent: 30,
        lessons: { completed: 2, required: 6 },
        assignments: { completed: 1, required: 3 },
        quizzes: { completed: 0, required: 1 },
      },
    },
    weighted: {
      weightSource: 'default',
      core: null,
      full: { completedWeight: 3, requiredWeight: 10, percent: 30 },
    },
    stageUnlock: {
      total: 4,
      unlocked: 2,
      percent: 50,
      states: { completed: 1, available: 1, locked: 2, unknown: 0 },
    },
    evidence: {
      bySource,
      byVerification: { unverified: 13, verified: 2 },
    },
    unclassifiedStageCount: 0,
  });
const joined = (): CommunityStatus =>
  communityStatusSchema.parse({ joined: true, alias });
const notJoined = (): CommunityStatus =>
  communityStatusSchema.parse({ joined: false, invitation_eligible: true });
const invited = (): CommunityStatus =>
  communityStatusSchema.parse({
    joined: false,
    alias: reservedAlias,
    invitation_eligible: true,
  });
const view = (status: 'active' | 'revoked') => ({
  verificationCode: sample,
  printedName,
  status,
  issuedAt,
  revokedAt: status === 'revoked' ? revokedAt : null,
});
const certificates = {
  on: (): CertificateMeResponse =>
    certificateMeResponseSchema.parse({
      state: 'issued',
      certificate: view('active'),
      share: { enabled: true, shareCode: shareSample, sharedAt },
    }),
  off: (): CertificateMeResponse =>
    certificateMeResponseSchema.parse({
      state: 'issued',
      certificate: view('active'),
      share: { enabled: false },
    }),
  noShare: (): CertificateMeResponse =>
    certificateMeResponseSchema.parse({
      state: 'issued',
      certificate: view('active'),
    }),
  revoked: (): CertificateMeResponse =>
    certificateMeResponseSchema.parse({
      state: 'issued',
      certificate: view('revoked'),
      share: { enabled: false },
    }),
  revokedShared: (): CertificateMeResponse =>
    certificateMeResponseSchema.parse({
      state: 'issued',
      certificate: view('revoked'),
      share: { enabled: true, shareCode: shareSample, sharedAt },
    }),
  locked: (): CertificateMeResponse =>
    certificateMeResponseSchema.parse({
      state: 'locked',
      fullTrackPercent: 42,
    }),
  eligible: (): CertificateMeResponse =>
    certificateMeResponseSchema.parse({
      state: 'eligible',
      suggestedName: null,
    }),
};
const savedData = () =>
  preferencesResponseSchema.parse({
    locale: 'en',
    theme: 'light',
    timeZone: 'Africa/Cairo',
    dailyMinutesGoal: 45,
    dailyTasksGoal: 3,
    onboardingCompletedAt: '2026-11-01T08:00:00.000Z',
  });

type Props = {
  locale?: Locale;
  identity?: Identity;
  rewards?: Result<RewardsResponse>;
  progress?: Result<ProgressResponse>;
  community?: Result<CommunityStatus>;
  certificate?: Result<CertificateMeResponse>;
  timeZone?: string | null;
};
async function render(props: Props = {}) {
  const View = await exported<React.FC<Record<string, unknown>>>(
    VIEW,
    'ProfileView',
  );
  return wrap(
    createElement(View, {
      locale: 'en',
      rewards: ok(rewardsData()),
      progress: ok(progressData()),
      community: ok(joined()),
      certificate: ok(certificates.on()),
      timeZone: null,
      ...props,
    }),
  );
}
async function renderSignedOut(locale: Locale) {
  const SignedOut = await exported<React.FC<Record<string, unknown>>>(
    VIEW,
    'ProfileSignedOut',
  );
  return wrap(createElement(SignedOut, { locale }));
}
async function renderHeader(locale: Locale) {
  const Header = await exported<React.FC<Record<string, unknown>>>(
    VIEW,
    'ProfileHeader',
  );
  return wrap(createElement(Header, { locale }));
}
async function renderLoading(locale: Locale) {
  resetCookies(locale);
  const mod = await load(`${DIR}loading`);
  assert.equal(typeof mod.default, 'function', 'loading.tsx default export');
  const element = await (
    mod.default as () => ReactElement | Promise<ReactElement>
  )();
  return wrap(element);
}

// Expected copy (spec text).
const t = {
  en: {
    eyebrow: 'Private to you',
    h1: 'Profile and skill evidence',
    chip: 'Profile is private',
    lead: 'Only you can see this page. There is no public version of your profile.',
    loading: 'Loading your profile…',
    identity: 'Your private profile',
    privacy:
      'Your sign-in name and email are shown to you only and are never published.',
    summary: 'Account summary',
    level: (n: string) => `Level ${n}`,
    xp: (n: string) => `${n} XP`,
    alias: (a: string) => `Pseudonym: ${a}`,
    rewardsFailed: 'Level and XP could not be loaded.',
    settings: 'Edit settings',
    portfolio: 'Your projects',
    reviewed: 'Projects accepted after review',
    reviewedBadge: 'Reviewed',
    accepted:
      'A project accepted after a human review counts in your XP record.',
    notAccepted: 'No accepted project counts in your XP record right now.',
    reviewFailed: 'Review status could not be loaded.',
    github: 'Assignment submissions',
    notVerified: 'Not verified',
    quality: "A GitHub link alone never proves a project's quality.",
    countFailed: 'Submissions could not be counted.',
    notAvailable:
      'A list of your projects with their names and review results is not available yet.',
    evidence: 'Verified evidence',
    evidenceLead:
      'Results the platform checked or a person reviewed, from your certificate and your recent XP history. Nothing you reported yourself counts here.',
    certificate: 'Full Track certificate',
    verified: 'Verified',
    evidenceFailed: 'Your verified results could not be loaded.',
    evidenceEmpty:
      'No verified results in your recent XP history. Assignments passed on review, accepted projects and passed placement tests appear here.',
    oldEmpty: 'No verified results yet',
    recent: 'recent XP history',
    selfReport: (n: string) =>
      `Lessons you marked complete: ${n}. This is self-reported, not verified evidence.`,
    selfReportStart: 'Lessons you marked complete',
    history: 'Full XP history',
    progressLink: 'Progress details',
    visibility: 'What others can see',
    thisPage: 'This page',
    onlyYou: 'Only you. There is no public profile page.',
    community: 'Community',
    listed: (a: string) => `You appear on the leaderboard as ${a}.`,
    notListed: 'You are not listed in the community.',
    communityFailed: 'Community status could not be loaded.',
    manage: 'Manage visibility',
    certLink: 'Certificate link',
    linkOn: 'On: anyone with the link sees the printed name and issue date.',
    linkOff: 'Off.',
    revoked: 'The certificate is revoked.',
    revokedOn:
      'The certificate is revoked. Link on: anyone with the link sees only that it is revoked and when.',
    revokedOff: 'The certificate is revoked. Link off.',
    noCertificate: 'No certificate yet.',
    certFailed: 'Certificate status could not be loaded.',
    certificateLink: 'Certificate',
    signedOut: 'Sign in to see your private profile.',
    signIn: 'Sign in',
    session: 'Your session has ended. Sign in again.',
    labels: {
      project: 'Project accepted',
      assignment: 'Assignment passed',
      placement: 'Placement test passed',
    },
    lateUtc: 'December 13, 2026',
    lateCairo: 'December 14, 2026',
    issued: 'December 10, 2026',
  },
  ar: {
    eyebrow: 'خاص بك وحدك',
    h1: 'الملف الشخصي وأدلة المهارات',
    chip: 'الملف خاص',
    lead: 'لا يرى هذه الصفحة أحد غيرك. لا توجد نسخة عامة من ملفك.',
    loading: 'جارٍ تحميل ملفك الشخصي…',
    identity: 'ملفك الخاص',
    privacy:
      'اسمك وبريدك من حساب تسجيل الدخول يظهران لك وحدك، ولا يُنشران أبدًا.',
    summary: 'ملخص حسابك',
    level: (n: string) => `المستوى ${n}`,
    xp: (n: string) => `${n} XP`,
    alias: (a: string) => `الاسم المستعار: ${a}`,
    rewardsFailed: 'تعذّر تحميل المستوى وXP.',
    settings: 'تعديل الإعدادات',
    portfolio: 'مشاريعك',
    reviewed: 'مشاريع مقبولة بعد المراجعة',
    reviewedBadge: 'مراجَع',
    accepted: 'يُحتسب في سجل XP مشروع قُبل بعد مراجعة بشرية.',
    notAccepted: 'لا يُحتسب في سجل XP أي مشروع مقبول حاليًا.',
    reviewFailed: 'تعذّر تحميل حالة المراجعة.',
    github: 'تسليمات التكليفات',
    notVerified: 'غير موثّقة',
    quality: 'رابط GitHub وحده لا يثبت جودة المشروع.',
    countFailed: 'تعذّر تحميل عدد التسليمات.',
    notAvailable: 'قائمة مشاريعك بأسمائها ونتائج مراجعتها غير متاحة بعد.',
    evidence: 'الأدلة الموثّقة',
    evidenceLead:
      'نتائج تحققت منها المنصة أو راجعها شخص، من شهادتك ومن سجل XP الحديث. لا يُحتسب هنا ما أقررت به بنفسك.',
    certificate: 'شهادة المسار الكامل',
    verified: 'موثّق',
    evidenceFailed: 'تعذّر تحميل نتائجك الموثّقة.',
    evidenceEmpty:
      'لا توجد نتائج موثّقة في سجل XP الحديث. تظهر هنا التكليفات المجتازة بعد المراجعة والمشاريع المقبولة واختبارات تحديد المستوى المجتازة.',
    oldEmpty: 'لا توجد نتائج موثّقة بعد',
    recent: 'سجل XP الحديث',
    selfReport: (n: string) =>
      `دروس أشرت إلى إكمالها: ${n}. هذا إقرار ذاتي وليس دليلًا موثّقًا.`,
    selfReportStart: 'دروس أشرت إلى إكمالها',
    history: 'سجل XP كاملًا',
    progressLink: 'تفاصيل التقدم',
    visibility: 'ما الذي يراه الآخرون',
    thisPage: 'هذه الصفحة',
    onlyYou: 'أنت فقط. لا توجد صفحة ملف عامة.',
    community: 'المجتمع',
    listed: (a: string) => `تظهر في لوحة الترتيب باسمك المستعار ${a}.`,
    notListed: 'لا تظهر في المجتمع.',
    communityFailed: 'تعذّر تحميل حالة المجتمع.',
    manage: 'إدارة الظهور',
    certLink: 'رابط الشهادة',
    linkOn: 'مفعّل: يرى من لديه الرابط الاسم المطبوع وتاريخ الإصدار.',
    linkOff: 'متوقف.',
    revoked: 'الشهادة ملغاة.',
    revokedOn:
      'الشهادة ملغاة. الرابط مفعّل: يرى من لديه الرابط أنها ملغاة وتاريخ إلغائها فقط.',
    revokedOff: 'الشهادة ملغاة. الرابط متوقف.',
    noCertificate: 'لا توجد شهادة بعد.',
    certFailed: 'تعذّر تحميل حالة الشهادة.',
    certificateLink: 'الشهادة',
    signedOut: 'سجّل الدخول لعرض ملفك الخاص.',
    signIn: 'تسجيل الدخول',
    session: 'انتهت جلستك. سجّل الدخول مرة أخرى.',
    labels: {
      project: 'قبول مشروع',
      assignment: 'اجتياز تكليف',
      placement: 'اجتياز اختبار تحديد المستوى',
    },
    lateUtc: '١٣ ديسمبر ٢٠٢٦',
    lateCairo: '١٤ ديسمبر ٢٠٢٦',
    issued: '١٠ ديسمبر ٢٠٢٦',
  },
} as const;
const num = (locale: Locale, n: number) =>
  new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en').format(n);
const loginNext = '/login?next=%2Fprofile';

// --- Fetch stub ----------------------------------------------------------------

type Call = { url: string; method: string };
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
/** Answers every read the page makes, by path. */
const pageApi = (call: Call) => {
  const path = new URL(call.url).pathname;
  if (path === '/v1/rewards') return json(200, rewardsData());
  if (path === '/v1/progress') return json(200, progressData());
  if (path === '/v1/community') return json(200, joined());
  if (path === '/v1/certificates/me') return json(200, certificates.on());
  if (path === '/v1/me/preferences') return json(200, savedData());
  return json(404, { code: 'not_found', message: 'x', requestId: 'req-1' });
};

// --- AC 1: page ------------------------------------------------------------------

const fiveReads = [
  'getRewards',
  'getProgress',
  'getCommunity',
  'getCertificate',
  'getSavedPreferences',
];
// #181: the admin roles read joins the five, for the profile's admin link.
const pageReads = [...fiveReads, 'getAdminMe'];

test('AC1: the page source checks sign-in first, then makes the five reads and the admin roles read in one Promise.all', () => {
  const page = readOr('./profile/page.tsx');
  assert.ok(page, 'profile/page.tsx exists');
  assert.doesNotMatch(page, /['"]use client['"]/);
  assert.match(
    page,
    /export async function generateMetadata\b[\s\S]*profileText\[[^\]]+\]\.title[\s\S]*\| Elzero Learning Companion/,
  );
  assert.match(
    page,
    /await Promise\.all\(\[\s*getPreferences\(\),\s*getSignedIn\(\),?\s*\]\)/,
  );
  const out = page.search(
    /if \(!\w+\)\s*return\s*\(?\s*<ProfileSignedOut\s+locale=\{locale\}\s*\/>/,
  );
  assert.ok(out >= 0, 'signed out renders ProfileSignedOut');
  const all = [...page.matchAll(/Promise\.all\(\[([\s\S]*?)\]\)/g)];
  assert.equal(all.length, 2, 'two Promise.all and nothing else in sequence');
  const reads = all.find((m) => /getRewards\(/.test(m[1]!));
  assert.ok(reads, 'one Promise.all holds the reads');
  assert.ok(reads.index! > out, 'the reads come after the sign-in check');
  const calls = [...reads[1]!.matchAll(/(\w+)\(\s*\)/g)].map((m) => m[1]!);
  assert.deepEqual([...calls].sort(), [...pageReads].sort(), 'exactly six');
  for (const name of pageReads)
    assert.equal(page.split(`${name}(`).length - 1, 1, `${name}( once`);
  assert.match(page, /<ProfileView\b/);
  for (const prop of [
    'locale',
    'rewards',
    'progress',
    'community',
    'certificate',
  ])
    assert.match(page, new RegExp(`\\b${prop}=\\{`), `prop ${prop}`);
  assert.match(
    page,
    /timeZone=\{\s*(\w+)\.ok\s*\?\s*\1\.data\.timeZone\s*:\s*null\s*\}/,
  );
  assert.doesNotMatch(page, /getMe\b|\/v1\/me/);
  const imported = [
    ...page.matchAll(/import\s*\{([^}]*)\}\s*from\s*'\.\.\/api-client'/g),
  ]
    .flatMap((m) => m[1]!.split(','))
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith('type '));
  assert.ok(imported.length > 0, 'imports the reads from ../api-client');
  for (const name of imported)
    assert.ok(pageReads.includes(name), `no other api-client value: ${name}`);
});

test('AC1: generateMetadata names the page from profileText in both languages', async () => {
  const generateMetadata = await exported<() => Promise<{ title: string }>>(
    `${DIR}page`,
    'generateMetadata',
  );
  const profileText = (await load(COPY)).profileText as Record<
    Locale,
    { title: string }
  >;
  for (const locale of locales) {
    resetCookies(locale);
    assert.equal(typeof profileText[locale].title, 'string');
    assert.ok(profileText[locale].title.length > 0);
    const meta = await generateMetadata();
    assert.equal(
      meta.title,
      `${profileText[locale].title} | Elzero Learning Companion`,
    );
  }
});

test('AC1 and AC21: signed out, the page renders the signed-out block and makes no API call', async () => {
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
    assert.ok(!hasClass(result, 'profile-card'));
  }
});

test('AC1: signed in, the page makes exactly the five GET reads and the admin roles read, and renders the four cards', async () => {
  const mod = await load(`${DIR}page`);
  const Page = mod.default as () => Promise<ReactElement>;
  resetCookies('en');
  const { result, calls } = await withFetch(pageApi, async () =>
    wrap(await Page()),
  );
  assert.deepEqual(
    calls.map((c) => `${c.method} ${new URL(c.url).pathname}`).sort(),
    [
      'GET /v1/admin/me',
      'GET /v1/certificates/me',
      'GET /v1/community',
      'GET /v1/me/preferences',
      'GET /v1/progress',
      'GET /v1/rewards',
    ],
  );
  for (const title of [
    t.en.identity,
    t.en.portfolio,
    t.en.evidence,
    t.en.visibility,
  ])
    card(result, title);
  // The saved zone (Africa/Cairo) reaches the evidence dates.
  assert.ok(textOf(card(result, t.en.evidence)).includes(t.en.lateCairo));
});

// --- AC 2: loading ------------------------------------------------------------------

test('AC2: loading.tsx shows the header and a status line, with no animation', async () => {
  const source = readOr('./profile/loading.tsx');
  assert.ok(source, 'profile/loading.tsx exists');
  assert.match(source, /<ProfileHeader\s+locale=\{locale\}\s*\/>/);
  assert.match(source, /<p role="status">/);
  assert.doesNotMatch(source, /spinner|animate|animation|skeleton/i);
  for (const locale of locales) {
    const html = await renderLoading(locale);
    const section = byClass(html, 'profile-page');
    assert.match(section, /^<section\b[^>]*class="[^"]*\bpage-content\b/);
    assert.deepEqual(headings(html), [`h1 ${t[locale].h1}`]);
    const status = section.match(/<p role="status">([\s\S]*?)<\/p>/)?.[1];
    assert.equal(textOf(status ?? ''), t[locale].loading, locale);
    assert.ok(!hasClass(html, 'profile-card'));
  }
});

// --- AC 3: shell ------------------------------------------------------------------

test('AC3: the shell rail ends with Settings, then one row of Profile and sign out, with both copy values', () => {
  const shell = read('./shell.tsx');
  const entry =
    /\{\s*navEntry\(\s*\{\s*icon:\s*'user',\s*href:\s*'\/profile',?\s*\},\s*s\.profile,?\s*\)\s*\}\s*<form method="post" action="\/auth\/sign-out">/;
  assert.match(shell, entry, 'the Profile rail item');
  assert.equal(
    (shell.match(/href:\s*'\/profile'/g) ?? []).length,
    1,
    'one entry',
  );
  const bottom = shell.slice(shell.indexOf('className="sidebar-bottom"'));
  assert.ok(bottom.length < shell.length, 'the sidebar-bottom group');
  const profileAt = bottom.search(entry);
  const settingsAt = bottom.indexOf('<li>{config}</li>');
  assert.ok(profileAt >= 0, 'Profile is in the bottom group');
  assert.ok(settingsAt >= 0, 'Settings stays in the bottom group');
  assert.ok(settingsAt < profileAt, 'Settings stays above the avatar row');
  assert.match(bottom, /aria-label=\{t\.signOut\}/, 'the icon has a name');
  assert.doesNotMatch(bottom, /href="\/onboarding"/, 'no second setup link');
  assert.match(
    shell,
    /navEntry\(\s*\{\s*icon:\s*'settings',\s*href:\s*'\/settings'\s*\},\s*s\.settings\s*\)/,
  );
  assert.match(shell, /\bprofile:\s*'Profile',/);
  assert.match(shell, /\bprofile:\s*'الملف الشخصي',/);
});

// --- AC 4, 5, 6: header and layout ---------------------------------------------------

test('AC4: the header holds the eyebrow, h1, lead and a private chip with a hidden lock icon (AR, EN)', async () => {
  for (const locale of locales)
    for (const html of [await render({ locale }), await renderHeader(locale)]) {
      const header = byClass(html, 'profile-header');
      assert.match(header, /^<header\b/);
      const eyebrow = byClass(header, 'eyebrow');
      assert.equal(textOf(eyebrow), t[locale].eyebrow);
      assert.match(eyebrow, /aria-hidden="true"/, 'the dot is hidden');
      assert.equal(
        textOf(header.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/)?.[1] ?? ''),
        t[locale].h1,
      );
      const paragraphs = [...header.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/g)].map(
        (m) => textOf(m[1]!),
      );
      assert.ok(paragraphs.includes(t[locale].lead), `${locale}: lead`);
      assert.ok(
        textOf(header).indexOf(t[locale].eyebrow) <
          textOf(header).indexOf(t[locale].h1),
      );
      const chip = byClass(header, 'profile-private-chip');
      assert.match(chip, /^<span\b/, 'the chip is a span, never a button');
      assert.equal(textOf(chip), t[locale].chip);
      assert.match(chip, /<svg\b[^>]*aria-hidden="true"/, 'lock icon hidden');
      assert.doesNotMatch(header, /<button\b/);
    }
});

test('AC5: the columns follow the header; main holds identity, portfolio then visibility, side holds evidence', async () => {
  for (const locale of locales) {
    const html = await render({ locale });
    const page = byClass(html, 'profile-page');
    assert.match(page, /^<section\b[^>]*class="[^"]*\bpage-content\b/);
    assert.ok(
      indexOfClass(html, 'profile-header') <
        indexOfClass(html, 'profile-columns'),
    );
    const columns = byClass(html, 'profile-columns');
    const main = byClass(columns, 'profile-main');
    const side = byClass(columns, 'profile-side');
    assert.ok(columns.indexOf(main) < columns.indexOf(side), 'main first');
    assert.ok(
      indexOfClass(main, 'profile-identity') >= 0 &&
        indexOfClass(main, 'profile-identity') <
          indexOfClass(main, 'profile-portfolio') &&
        indexOfClass(main, 'profile-portfolio') <
          indexOfClass(main, 'profile-visibility'),
    );
    assert.ok(hasClass(side, 'profile-evidence'));
    assert.ok(!hasClass(side, 'profile-visibility'));
    assert.ok(!hasClass(main, 'profile-evidence'));
    assert.ok(!hasClass(side, 'profile-identity'));
    assert.equal(allByClass(columns, 'profile-card').length, 4);
  }
});

test('AC6: every card is a Card section labelled by its own h2, with a hidden icon before the h2 in the head', async () => {
  const cards: [string, keyof (typeof t)['en'], string][] = [
    ['identity', 'identity', 'profile-identity-title'],
    ['portfolio', 'portfolio', 'profile-portfolio-title'],
    ['evidence', 'evidence', 'profile-evidence-title'],
    ['visibility', 'visibility', 'profile-visibility-title'],
  ];
  for (const locale of locales) {
    const html = await render({ locale });
    for (const [name, title, id] of cards) {
      const el = card(html, t[locale][title] as string);
      assert.match(el, /^<section\b/, `${name} is a section`);
      const open = el.slice(0, el.indexOf('>') + 1);
      for (const cls of ['ui-card', 'profile-card', `profile-${name}`])
        assert.match(open, new RegExp(`class="(?:[^"]*\\s)?${cls}(?:\\s|")`));
      assert.equal(attr(open, 'aria-labelledby'), id, `${name} label id`);
      // The identity card's icon is the avatar (AC 8); its h2 sits in the
      // text block, so only the other three cards are held to the head.
      const head = name === 'identity' ? el : byClass(el, 'profile-card-head');
      if (name !== 'identity') assert.match(head, /^<div\b/);
      const h2 = head.match(/<h2\b([^>]*)>([\s\S]*?)<\/h2>/);
      assert.ok(h2, `${name}: the h2 is in the head`);
      assert.equal(attr(h2[1]!, 'id'), id);
      assert.doesNotMatch(h2[2]!, /</, `${name}: the text is directly in h2`);
      if (name !== 'identity') {
        const svg = head.search(/<svg\b/);
        assert.ok(svg >= 0 && svg < head.indexOf('<h2'), `${name}: icon first`);
        assert.match(head.slice(svg), /^<svg\b[^>]*aria-hidden="true"/);
      }
    }
  }
});

// --- AC 7-11: identity card --------------------------------------------------------------

test('AC7-AC9: the identity card holds the avatar (icon only), the h2, the privacy line, then the settings link', async () => {
  for (const locale of locales) {
    const identity = card(await render({ locale }), t[locale].identity);
    const avatar = byClass(identity, 'profile-avatar');
    assert.match(avatar, /^<span\b[^>]*aria-hidden="true"/);
    assert.match(avatar, /<svg\b/, 'the user icon');
    assert.equal(textOf(avatar), '', 'no initials or letters');
    assert.doesNotMatch(avatar, /<img\b/);
    assert.ok(textOf(identity).includes(t[locale].privacy));
    const order = [
      identity.indexOf(avatar),
      identity.indexOf('<h2'),
      identity.indexOf('href="/settings"'),
    ];
    assert.ok(order.every((i) => i >= 0));
    assert.deepEqual(
      [...order].sort((a, b) => a - b),
      order,
      'DOM order',
    );
  }
});

test('the identity card shows the sign-in name and email to the learner, and nothing for a missing one', async () => {
  const labels = {
    en: ['Name', 'Email'],
    ar: ['الاسم', 'البريد الإلكتروني'],
  } as const;
  for (const locale of locales) {
    const both = card(
      await render({
        locale,
        identity: { name: 'Sample <b>', email: 'learner@example.test' },
      }),
      t[locale].identity,
    );
    assert.ok(both.includes('<bdi>Sample &lt;b&gt;</bdi>'), 'plain text');
    assert.ok(both.includes('<bdi dir="ltr">learner@example.test</bdi>'));
    for (const label of labels[locale])
      assert.ok(both.includes(`<dt>${label}</dt>`), label);
    const emailOnly = card(
      await render({
        locale,
        identity: { name: null, email: 'learner@example.test' },
      }),
      t[locale].identity,
    );
    assert.ok(!emailOnly.includes(`<dt>${labels[locale][0]}</dt>`));
    for (const none of [null, { name: null, email: null }])
      assert.doesNotMatch(
        card(await render({ locale, identity: none }), t[locale].identity),
        /<dl\b/,
      );
  }
});

test('the page passes the sign-in name and email to the view', async () => {
  const mod = await load(`${DIR}page`);
  const Page = mod.default as () => Promise<ReactElement>;
  resetCookies('en');
  identity.value = { name: 'Sample Learner', email: 'learner@example.test' };
  try {
    const { result } = await withFetch(pageApi, async () => wrap(await Page()));
    const shown = textOf(card(result, t.en.identity));
    assert.ok(shown.includes('Sample Learner'));
    assert.ok(shown.includes('learner@example.test'));
  } finally {
    identity.value = null;
  }
});

test('AC10: level and XP chips use Intl digits in <bdi>: ١٬٢٤٠ in Arabic, 1,240 in English', async () => {
  for (const locale of locales) {
    const html = await render({
      locale,
      rewards: ok(rewardsData({ balance: 1240, level: 8, nextLevelAt: null })),
    });
    const chips = byClass(card(html, t[locale].identity), 'profile-chips');
    assert.match(chips, /^<ul\b/);
    assert.equal(attr(chips, 'aria-label'), t[locale].summary);
    const level = byClass(chips, 'profile-chip-level');
    assert.match(level, /^<li\b|^<span\b/);
    assert.equal(textOf(level), t[locale].level(num(locale, 8)));
    assert.ok(level.includes(`<bdi>${num(locale, 8)}</bdi>`));
    const items = [...chips.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((m) =>
      textOf(m[1]!),
    );
    const xp = locale === 'ar' ? '١٬٢٤٠' : '1,240';
    assert.ok(items.includes(t[locale].xp(xp)), `${locale}: ${items}`);
    assert.ok(chips.includes(`<bdi>${xp}</bdi>`));
  }
});

test('AC10: the pseudonym chip shows only for a joined learner, the alias in a classless <bdi dir="ltr">', async () => {
  for (const locale of locales) {
    const shown = card(await render({ locale }), t[locale].identity);
    const chip = byClass(shown, 'profile-chip-alias');
    assert.equal(textOf(chip), t[locale].alias(alias));
    assert.ok(chip.includes(`<bdi dir="ltr">${alias}</bdi>`));
    for (const community of [
      ok(notJoined()),
      ok(invited()),
      failed('unavailable'),
    ]) {
      const identity = card(
        await render({ locale, community }),
        t[locale].identity,
      );
      assert.ok(!hasClass(identity, 'profile-chip-alias'));
      assert.ok(!identity.includes(reservedAlias), 'no reserved alias');
      assert.ok(!textOf(identity).includes(t[locale].alias('').trim()));
    }
  }
});

test('AC10: failed rewards show the failed line and no level or XP chip; with no chip, no list', async () => {
  for (const locale of locales) {
    const withAlias = card(
      await render({ locale, rewards: failed('unavailable') }),
      t[locale].identity,
    );
    assert.ok(textOf(withAlias).includes(t[locale].rewardsFailed));
    assert.ok(!hasClass(withAlias, 'profile-chip-level'));
    const chipItems = [
      ...byClass(withAlias, 'profile-chips').matchAll(
        /<li\b[^>]*>([\s\S]*?)<\/li>/g,
      ),
    ].map((m) => textOf(m[1]!));
    assert.deepEqual(
      chipItems,
      [t[locale].alias(alias)],
      'only the alias chip',
    );
    assert.ok(hasClass(withAlias, 'profile-chip-alias'), 'alias still shown');
    const none = card(
      await render({
        locale,
        rewards: failed('failed'),
        community: ok(notJoined()),
      }),
      t[locale].identity,
    );
    assert.ok(!hasClass(none, 'profile-chips'), 'no empty list');
    assert.doesNotMatch(none, /<ul\b/);
  }
});

test('AC11: the settings link is a pill link to /settings, never a button', async () => {
  for (const locale of locales) {
    const identity = card(await render({ locale }), t[locale].identity);
    const link = links(identity).find((l) => l.href === '/settings');
    assert.ok(link, 'a link to /settings');
    assert.equal(link.text, t[locale].settings);
    assert.match(link.attrs, /class="(?:[^"]*\s)?profile-action(?:\s|")/);
    assert.doesNotMatch(identity, /<button\b|<form\b|<input\b/);
  }
});

// --- AC 12-15: portfolio card ------------------------------------------------------------

test('AC12-AC13: two tiles, reviewed first; the reviewed line follows the first_project badge', async () => {
  const cases: [Props, 'accepted' | 'notAccepted' | 'reviewFailed'][] = [
    [{}, 'accepted'],
    [
      { rewards: ok(rewardsData({ badges: ['first_assignment'] })) },
      'notAccepted',
    ],
    [{ rewards: ok(rewardsData({ badges: [], ledger: [] })) }, 'notAccepted'],
    [{ rewards: failed('unavailable') }, 'reviewFailed'],
  ];
  for (const locale of locales)
    for (const [props, line] of cases) {
      const portfolio = card(
        await render({ locale, ...props }),
        t[locale].portfolio,
      );
      const tiles = byClass(portfolio, 'profile-tiles');
      assert.match(tiles, /^<div\b/);
      const list = allByClass(tiles, 'profile-tile');
      assert.equal(list.length, 2, 'two tiles');
      for (const tile of list)
        assert.match(tile, /^<section\b[^>]*aria-labelledby="/);
      const reviewed = labelled(portfolio, 'h3', t[locale].reviewed);
      const github = labelled(portfolio, 'h3', t[locale].github);
      assert.ok(portfolio.indexOf(reviewed) < portfolio.indexOf(github));
      assert.deepEqual(badges(reviewed, 'success'), [t[locale].reviewedBadge]);
      assert.ok(
        textOf(reviewed).includes(t[locale][line]),
        `${locale} ${line}`,
      );
      for (const other of ['accepted', 'notAccepted', 'reviewFailed'] as const)
        if (other !== line)
          assert.ok(!textOf(reviewed).includes(t[locale][other]));
      assert.doesNotMatch(textOf(reviewed), /\d|[٠-٩]/, 'no count');
    }
});

test('AC12 (round 3): the reviewed line speaks of projects that count in the XP record now, so a reversed award never contradicts it', async () => {
  for (const locale of locales) {
    // The first_project badge exists only while its award is not reversed;
    // after a reversal the finalized review still stands, so the line must
    // not claim that no project was ever accepted.
    for (const line of ['accepted', 'notAccepted'] as const) {
      assert.ok(t[locale][line].includes('XP'), `${locale} ${line}: XP record`);
      assert.doesNotMatch(t[locale][line], /\byet\b|first|حتى الآن|الأول/);
    }
    const reversed = card(
      await render({
        locale,
        rewards: ok(rewardsData({ badges: ['first_assignment'] })),
      }),
      t[locale].portfolio,
    );
    const reviewed = labelled(reversed, 'h3', t[locale].reviewed);
    assert.ok(textOf(reviewed).includes(t[locale].notAccepted));
    assert.ok(textOf(reviewed).includes('XP'), `${locale}: current XP record`);
  }
});

test('AC14: the GitHub tile shows the count in <bdi>, "Not verified" and the quality line; a failed read says so', async () => {
  for (const locale of locales) {
    const portfolio = card(
      await render({
        locale,
        progress: ok(progressData({ selfReport: 12, githubUrl: 7 })),
      }),
      t[locale].portfolio,
    );
    const github = labelled(portfolio, 'h3', t[locale].github);
    assert.deepEqual(badges(github, 'neutral'), [t[locale].notVerified]);
    const figure = byClass(github, 'profile-figure');
    assert.match(figure, /^<p\b/);
    assert.ok(figure.includes(`<bdi>${num(locale, 7)}</bdi>`));
    assert.ok(textOf(github).includes(t[locale].quality));
    assert.ok(!textOf(github).includes(t[locale].countFailed));
    const broken = labelled(
      card(
        await render({ locale, progress: failed('failed') }),
        t[locale].portfolio,
      ),
      'h3',
      t[locale].github,
    );
    assert.ok(textOf(broken).includes(t[locale].countFailed));
    assert.ok(textOf(broken).includes(t[locale].quality), 'quality line stays');
    assert.ok(!hasClass(broken, 'profile-figure'));
    assert.deepEqual(badges(broken, 'neutral'), [t[locale].notVerified]);
  }
});

test('AC15: the not-available note closes the card with a hidden info icon; no button or portfolio link', async () => {
  for (const locale of locales) {
    const portfolio = card(await render({ locale }), t[locale].portfolio);
    const note = byClass(portfolio, 'profile-note');
    assert.match(note, /^<p\b/);
    assert.equal(textOf(note), t[locale].notAvailable);
    assert.match(note, /<svg\b[^>]*aria-hidden="true"/);
    assert.ok(
      portfolio.indexOf(note) >
        portfolio.indexOf(byClass(portfolio, 'profile-tiles')),
    );
    assert.doesNotMatch(portfolio, /<button\b|<form\b|<input\b/);
    assert.equal(links(portfolio).length, 0, 'no link in the portfolio card');
    assert.doesNotMatch(textOf(portfolio), /coming soon|قريبًا/i);
  }
});

// --- AC 16: verifiedResults ----------------------------------------------------------------

async function verifiedResults(ledger: Row[]) {
  const fn = await exported<(rows: Row[]) => Row[]>(COPY, 'verifiedResults');
  return fn(
    rewardsResponseSchema.parse({ ...rewardsData(), ledger }).ledger,
  ).map((r) => r.id);
}

test('AC16: verifiedResults keeps the default ledger awards 1, 2 and 5, newest first', async () => {
  assert.deepEqual(await verifiedResults(defaultLedger), [
    rowId(1),
    rowId(2),
    rowId(5),
  ]);
  assert.deepEqual(await verifiedResults([]), []);
});

test('AC16: an award with a later reversal of the same kind and source is dropped', async () => {
  assert.deepEqual(
    await verifiedResults([
      row(2, 'project_accepted', 20, '2026-12-05T10:00:00Z', 'reversal', -60),
      row(1, 'project_accepted', 20, '2026-12-04T10:00:00Z', 'award', 60),
    ]),
    [],
  );
});

test('AC16: two awards and one reversal for one key keep one award (the newest)', async () => {
  assert.deepEqual(
    await verifiedResults([
      row(3, 'assignment_pass', 21, '2026-12-06T10:00:00Z'),
      row(2, 'assignment_pass', 21, '2026-12-05T10:00:00Z', 'reversal'),
      row(1, 'assignment_pass', 21, '2026-12-04T10:00:00Z'),
    ]),
    [rowId(3)],
  );
});

test('AC16: the key is kind and source together; a reversal touches only its own key', async () => {
  assert.deepEqual(
    await verifiedResults([
      row(4, 'assignment_pass', 31, '2026-12-07T10:00:00Z', 'reversal'),
      row(3, 'project_accepted', 31, '2026-12-06T10:00:00Z', 'award', 60),
      row(2, 'assignment_pass', 32, '2026-12-05T10:00:00Z'),
      row(1, 'assignment_pass', 31, '2026-12-04T10:00:00Z'),
    ]),
    [rowId(3), rowId(2)],
  );
});

test('AC16: challenges, unknown kinds and reversal rows are never returned', async () => {
  const ids = await verifiedResults([
    row(6, 'challenge_verified', 41, '2026-12-09T10:00:00Z', 'award', 15),
    row(5, 'streak_bonus', 42, '2026-12-08T10:00:00Z', 'award', 5),
    row(4, 'placement_pass', 43, '2026-12-07T10:00:00Z', 'reversal', -30),
    row(3, 'self_report', 44, '2026-12-06T10:00:00Z', 'award', 0),
    row(2, 'placement_pass', 45, '2026-12-05T10:00:00Z', 'award', 30),
  ]);
  assert.deepEqual(ids, [rowId(2)]);
  // A reversal with no award in the window takes nothing else back.
  assert.deepEqual(
    await verifiedResults([
      row(2, 'placement_pass', 46, '2026-12-05T10:00:00Z', 'award', 30),
      row(1, 'placement_pass', 47, '2026-12-04T10:00:00Z', 'reversal', -30),
    ]),
    [rowId(2)],
  );
});

test('AC16: at most five, newest first (API order)', async () => {
  const many = Array.from({ length: 8 }, (_, i) =>
    row(
      20 - i,
      ['assignment_pass', 'project_accepted', 'placement_pass'][i % 3]!,
      50 + i,
      `2026-12-${String(20 - i).padStart(2, '0')}T10:00:00Z`,
    ),
  );
  assert.deepEqual(
    await verifiedResults(many),
    [20, 19, 18, 17, 16].map(rowId),
  );
});

// --- AC 17-19: evidence card ---------------------------------------------------------------

const evidenceItems = (html: string) => {
  const list = byClass(html, 'profile-evidence-list');
  assert.match(list, /^<ol\b/);
  const items = allByClass(list, 'profile-tile');
  for (const item of items) assert.match(item, /^<li\b/);
  return items;
};

test('AC17: the evidence card lead, then the certificate first, then the verified rows with labels, badge and date', async () => {
  for (const locale of locales) {
    const evidence = card(await render({ locale }), t[locale].evidence);
    assert.ok(textOf(evidence).includes(t[locale].evidenceLead));
    const items = evidenceItems(evidence);
    const titles = [
      t[locale].certificate,
      t[locale].labels.project,
      t[locale].labels.assignment,
      t[locale].labels.placement,
    ];
    assert.equal(items.length, titles.length);
    items.forEach((item, i) => {
      assert.ok(textOf(item).startsWith(titles[i]!), `${locale} item ${i}`);
      assert.deepEqual(badges(item, 'success'), [t[locale].verified]);
      assert.equal((item.match(/<time\b/g) ?? []).length, 1);
    });
    assert.match(
      items[0]!,
      new RegExp(
        `<time\\b[^>]*dateTime="${escapeRe(issuedAt)}"[^>]*>${escapeRe(t[locale].issued)}</time>`,
      ),
    );
    assert.match(
      items[1]!,
      new RegExp(
        `<time\\b[^>]*dateTime="${escapeRe(lateAt)}"[^>]*>${escapeRe(t[locale].lateUtc)}</time>`,
      ),
    );
    const list = textOf(byClass(evidence, 'profile-evidence-list'));
    assert.doesNotMatch(list, /XP|\+|%/, 'no XP amount, sign or percent');
    for (const amount of ['60', '20', '30', '15', '٦٠', '٢٠', '٣٠', '١٥'])
      assert.ok(!list.split(' ').includes(amount), `${locale}: ${amount}`);
    assert.doesNotMatch(
      evidence,
      /assignment_pass|project_accepted|placement_pass|challenge/,
    );
  }
});

test('AC17 and AC23: dates follow the saved zone, UTC when none', async () => {
  for (const locale of locales) {
    const cairo = evidenceItems(
      card(
        await render({ locale, timeZone: 'Africa/Cairo' }),
        t[locale].evidence,
      ),
    );
    assert.ok(textOf(cairo[1]!).includes(t[locale].lateCairo));
    const utc = evidenceItems(
      card(await render({ locale, timeZone: null }), t[locale].evidence),
    );
    assert.ok(textOf(utc[1]!).includes(t[locale].lateUtc));
    assert.ok(!textOf(utc[1]!).includes('UTC'), 'no zone note');
  }
});

test('AC17: no certificate item unless issued and active', async () => {
  for (const locale of locales) {
    for (const certificate of [
      ok(certificates.off()),
      ok(certificates.noShare()),
    ]) {
      const items = evidenceItems(
        card(await render({ locale, certificate }), t[locale].evidence),
      );
      assert.ok(textOf(items[0]!).startsWith(t[locale].certificate));
    }
    for (const certificate of [
      ok(certificates.revoked()),
      ok(certificates.locked()),
      ok(certificates.eligible()),
      failed('unavailable'),
    ]) {
      const evidence = card(
        await render({ locale, certificate }),
        t[locale].evidence,
      );
      assert.ok(!textOf(evidence).includes(t[locale].certificate));
      assert.equal(evidenceItems(evidence).length, 3);
      assert.ok(
        !textOf(evidence).includes(t[locale].certFailed),
        'no extra line',
      );
    }
  }
});

test('AC18: failed rewards keep the certificate item and add the failed line; nothing to show gives the empty line and no list', async () => {
  for (const locale of locales) {
    const broken = card(
      await render({ locale, rewards: failed('unavailable') }),
      t[locale].evidence,
    );
    const items = evidenceItems(broken);
    assert.equal(items.length, 1);
    assert.ok(textOf(items[0]!).startsWith(t[locale].certificate));
    assert.ok(textOf(broken).includes(t[locale].evidenceFailed));
    assert.ok(!textOf(broken).includes(t[locale].evidenceEmpty));
    const brokenNoCert = card(
      await render({
        locale,
        rewards: failed('failed'),
        certificate: ok(certificates.locked()),
      }),
      t[locale].evidence,
    );
    assert.ok(textOf(brokenNoCert).includes(t[locale].evidenceFailed));
    assert.ok(!textOf(brokenNoCert).includes(t[locale].evidenceEmpty));
    for (const ledger of [
      [],
      [row(1, 'challenge_verified', 9, lateAt, 'award', 15)],
    ]) {
      const empty = card(
        await render({
          locale,
          rewards: ok(rewardsData({ ledger, badges: [] })),
          certificate: ok(certificates.locked()),
        }),
        t[locale].evidence,
      );
      assert.doesNotMatch(empty, /<ol\b/);
      assert.ok(textOf(empty).includes(t[locale].evidenceEmpty));
      assert.ok(!textOf(empty).includes(t[locale].evidenceFailed));
    }
  }
});

test('AC19: a divider, the self-reported lessons line with its count in <bdi>, then the two pill links', async () => {
  for (const locale of locales) {
    const evidence = card(await render({ locale }), t[locale].evidence);
    assert.ok(hasClass(evidence, 'profile-divider'));
    assert.ok(textOf(evidence).includes(t[locale].selfReport(num(locale, 12))));
    assert.ok(evidence.includes(`<bdi>${num(locale, 12)}</bdi>`));
    assert.ok(
      indexOfClass(evidence, 'profile-divider') >
        evidence.indexOf(byClass(evidence, 'profile-evidence-list')),
    );
    const found = links(evidence);
    assert.deepEqual(
      found.map((l) => [l.href, l.text]),
      [
        ['/achievements', t[locale].history],
        ['/progress', t[locale].progressLink],
      ],
    );
    for (const l of found)
      assert.match(l.attrs, /class="(?:[^"]*\s)?profile-action(?:\s|")/);
    const noProgress = card(
      await render({ locale, progress: failed('unavailable') }),
      t[locale].evidence,
    );
    assert.ok(!textOf(noProgress).includes(t[locale].selfReportStart));
    assert.equal(links(noProgress).length, 2, 'the links stay');
  }
});

test('AC18 (round 2): the empty line speaks of the recent XP history only, so an all-time badge never contradicts it', async () => {
  for (const locale of locales) {
    // The first_project badge is all-time; the ledger read is the newest
    // rows only, so a window without verified rows is not "no results ever".
    const html = await render({
      locale,
      rewards: ok(rewardsData({ ledger: [] })),
      certificate: ok(certificates.locked()),
    });
    const evidence = card(html, t[locale].evidence);
    const text = textOf(evidence);
    assert.ok(text.includes(t[locale].evidenceEmpty));
    assert.ok(text.includes(t[locale].recent), `${locale}: recent history`);
    assert.ok(!text.includes(t[locale].oldEmpty), `${locale}: no "yet" claim`);
    assert.ok(text.includes(t[locale].evidenceLead));
    assert.ok(
      t[locale].evidenceLead.includes(t[locale].recent),
      `${locale}: the lead names the recent XP history`,
    );
    assert.ok(
      textOf(card(html, t[locale].portfolio)).includes(t[locale].accepted),
      `${locale}: the all-time badge still shows in the portfolio card`,
    );
  }
});

// --- AC 20: visibility card ----------------------------------------------------------------

test('AC20: the visibility card lists three facts for each community and certificate state, with both links always', async () => {
  const communityCases: [Result<CommunityStatus>, (l: Locale) => string][] = [
    [ok(joined()), (l) => t[l].listed(alias)],
    [ok(notJoined()), (l) => t[l].notListed],
    [ok(invited()), (l) => t[l].notListed],
    [failed('unavailable'), (l) => t[l].communityFailed],
  ];
  const certificateCases: [
    Result<CertificateMeResponse>,
    (l: Locale) => string,
  ][] = [
    [ok(certificates.on()), (l) => t[l].linkOn],
    [ok(certificates.off()), (l) => t[l].linkOff],
    [ok(certificates.noShare()), (l) => t[l].linkOff],
    [ok(certificates.revoked()), (l) => t[l].revoked],
    [ok(certificates.revokedShared()), (l) => t[l].revoked],
    [ok(certificates.locked()), (l) => t[l].noCertificate],
    [ok(certificates.eligible()), (l) => t[l].noCertificate],
    [failed('failed'), (l) => t[l].certFailed],
  ];
  for (const locale of locales)
    for (const [community, communityLine] of communityCases)
      for (const [certificate, certificateLine] of certificateCases) {
        const html = await render({ locale, community, certificate });
        const visibility = card(html, t[locale].visibility);
        const dl = byClass(visibility, 'profile-facts');
        assert.match(dl, /^<dl\b/);
        const rows = facts(dl);
        assert.deepEqual(
          rows.map((r) => r.term),
          [t[locale].thisPage, t[locale].community, t[locale].certLink],
        );
        assert.ok(rows[0]!.detail.startsWith(t[locale].onlyYou));
        assert.ok(
          rows[1]!.detail.startsWith(communityLine(locale)),
          `${locale}: ${rows[1]!.detail}`,
        );
        assert.ok(
          rows[2]!.detail.startsWith(certificateLine(locale)),
          `${locale}: ${rows[2]!.detail}`,
        );
        const found = links(visibility).map((l) => [l.href, l.text]);
        assert.deepEqual(found, [
          ['/community', t[locale].manage],
          ['/certificate', t[locale].certificateLink],
        ]);
        assert.doesNotMatch(
          visibility,
          /<button\b|<input\b|<form\b|role="switch"/,
        );
        assert.doesNotMatch(
          textOf(visibility),
          /%|\d|[٠-٩]|eligib|percent|gate|مؤهل|نسبة/i,
        );
        assert.ok(!visibility.includes(reservedAlias));
        assert.ok(
          !visibility.includes(shareSample) && !visibility.includes(sample),
        );
      }
});

test('AC20 (round 2): a revoked certificate also shows its link state, read-only, with no code', async () => {
  const cases: [Result<CertificateMeResponse>, (l: Locale) => string][] = [
    [ok(certificates.revokedShared()), (l) => t[l].revokedOn],
    [ok(certificates.revoked()), (l) => t[l].revokedOff],
  ];
  for (const locale of locales)
    for (const [certificate, expected] of cases) {
      const visibility = card(
        await render({ locale, certificate }),
        t[locale].visibility,
      );
      const rows = facts(byClass(visibility, 'profile-facts'));
      assert.equal(rows[2]!.term, t[locale].certLink);
      assert.ok(
        rows[2]!.detail.startsWith(expected(locale)),
        `${locale}: ${rows[2]!.detail}`,
      );
      assert.ok(!rows[2]!.detail.includes(t[locale].linkOn));
      assert.ok(!visibility.includes(shareSample));
      assert.doesNotMatch(
        visibility,
        /<button\b|<input\b|<form\b|role="switch"/,
      );
      assert.deepEqual(
        links(visibility).map((l) => l.href),
        ['/community', '/certificate'],
      );
    }
});

test('AC20: a joined alias in the visibility card sits in a classless <bdi dir="ltr">', async () => {
  for (const locale of locales) {
    const visibility = card(await render({ locale }), t[locale].visibility);
    assert.ok(visibility.includes(`<bdi dir="ltr">${alias}</bdi>`));
  }
});

// --- AC 21, 22, 24: signed out, failures, session ended -----------------------------------

test('AC21: signed out shows the header and the sign-in block linking back to /profile, and no card', async () => {
  for (const locale of locales) {
    const html = await renderSignedOut(locale);
    const page = byClass(html, 'profile-page');
    assert.match(page, /^<section\b[^>]*class="[^"]*\bpage-content\b/);
    assert.ok(hasClass(page, 'profile-header'));
    const block = byClass(page, 'profile-signed-out');
    assert.ok(textOf(block).includes(t[locale].signedOut));
    const signIn = links(block).find((l) => l.href === loginNext);
    assert.ok(signIn, `${locale}: link to ${loginNext}`);
    assert.equal(signIn.text, t[locale].signIn);
    assert.ok(!hasClass(html, 'profile-card'));
    assert.ok(!hasClass(html, 'profile-chip'));
    assert.deepEqual(headings(html), [`h1 ${t[locale].h1}`]);
  }
  const copy = await load(COPY);
  assert.equal(copy.signInHref, loginNext);
});

test('AC22: each read failing alone leaves the other cards rendered, with no banner', async () => {
  const states: Props[] = [
    { rewards: failed('unavailable') },
    { progress: failed('failed') },
    { community: failed('unavailable') },
    { certificate: failed('failed') },
    {
      rewards: failed('failed'),
      progress: failed('failed'),
      community: failed('failed'),
      certificate: failed('failed'),
    },
  ];
  for (const locale of locales)
    for (const state of states) {
      const html = await render({ locale, ...state });
      for (const title of [
        t[locale].identity,
        t[locale].portfolio,
        t[locale].evidence,
        t[locale].visibility,
      ])
        card(html, title);
      assert.equal(banners(html), 0, 'no banner for a failed read');
      assert.ok(!textOf(html).includes(t[locale].session));
      const text = textOf(html);
      if (state.rewards) assert.ok(text.includes(t[locale].rewardsFailed));
      else assert.ok(text.includes(t[locale].level(num(locale, 5))));
      if (state.progress) assert.ok(text.includes(t[locale].countFailed));
      else assert.ok(text.includes(t[locale].selfReport(num(locale, 12))));
      if (state.community) assert.ok(text.includes(t[locale].communityFailed));
      else assert.ok(text.includes(t[locale].listed(alias)));
      if (state.certificate) assert.ok(text.includes(t[locale].certFailed));
      else assert.ok(text.includes(t[locale].linkOn));
    }
});

test('AC24: a read that returns unauthenticated shows the session line and the sign-in link in its card', async () => {
  const cases: [Props, keyof (typeof t)['en']][] = [
    [{ rewards: failed('unauthenticated') }, 'identity'],
    [{ progress: failed('unauthenticated') }, 'portfolio'],
    [{ community: failed('unauthenticated') }, 'visibility'],
    [{ certificate: failed('unauthenticated') }, 'visibility'],
  ];
  for (const locale of locales)
    for (const [state, where] of cases) {
      const html = await render({ locale, ...state });
      const target = card(html, t[locale][where] as string);
      assert.ok(
        textOf(target).includes(t[locale].session),
        `${locale} ${Object.keys(state)[0]}: the session line in ${where}`,
      );
      assert.ok(
        links(target).some((l) => l.href === loginNext),
        `${locale}: a link to ${loginNext}`,
      );
      for (const title of [
        t[locale].identity,
        t[locale].portfolio,
        t[locale].evidence,
        t[locale].visibility,
      ])
        card(html, title);
    }
  // With rewards unauthenticated the level chip is replaced, not shown.
  const identity = card(
    await render({ rewards: failed('unauthenticated') }),
    t.en.identity,
  );
  assert.ok(!hasClass(identity, 'profile-chip-level'));
  assert.ok(!textOf(identity).includes(t.en.rewardsFailed));
});

// --- AC 33: outline, icons, focus order -----------------------------------------------------

test('AC33: one h1, an h2 per card, h3 only for the two tiles; every svg hidden; links in DOM order; no positive tabindex', async () => {
  const states: Props[] = [
    {},
    { rewards: failed('failed'), progress: failed('failed') },
    { community: ok(notJoined()), certificate: ok(certificates.locked()) },
  ];
  for (const locale of locales)
    for (const state of states) {
      const html = await render({ locale, ...state });
      assert.deepEqual(headings(html), [
        `h1 ${t[locale].h1}`,
        `h2 ${t[locale].identity}`,
        `h2 ${t[locale].portfolio}`,
        `h3 ${t[locale].reviewed}`,
        `h3 ${t[locale].github}`,
        `h2 ${t[locale].visibility}`,
        `h2 ${t[locale].evidence}`,
      ]);
      for (const svg of html.match(/<svg\b[^>]*>/g) ?? [])
        assert.match(svg, /aria-hidden="true"/, `${locale}: ${svg}`);
      for (const tab of html.matchAll(/tabindex="(-?\d+)"/gi))
        assert.ok(Number(tab[1]) <= 0, 'no positive tabindex');
      assert.deepEqual(
        links(html).map((l) => l.href),
        [
          '/settings',
          '/community',
          '/certificate',
          '/achievements',
          '/progress',
        ],
      );
      assert.doesNotMatch(html, /<button\b|<form\b|<input\b|<select\b/);
    }
});

// --- AC 23, 26, 27, 32: text bans -----------------------------------------------------------

const bidi = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/;
const hidden = /[\u200B-\u200D\u2060-\u2065\uFEFF]/;
const bannedText = [
  'Eslam',
  'Bahaa',
  'إسلام',
  'بهاء',
  'إب',
  'OAuth',
  'Google',
  'PRD',
  'F07',
  '§10',
  'Portfolio',
  'البروفايل',
  'Alias:',
  'nile_coder',
  'Level 7',
  '1,240',
  'Rubric',
  '+60',
  'Reviewed & Passed',
  'Self-Reported',
  'platform_verified',
  'learned_completed',
  'CSS Placement',
  'HTML Stage',
  '37/37',
  '47/47',
  'T:82%',
  '2026-11-12',
  '\u2713',
  '\u24D8',
  '\u2022',
  '9 Days',
  '9 أيام',
  '@',
];

test('AC26, AC27 and AC32: no banned text, id, code, printed name, ISO date, glyph or bidi mark in any state', async () => {
  // The default fixture holds 400 XP at level 5: "1,240" and "Level 7" are
  // the Figma sample and must never render (the AC10 test checks 1240 alone).
  const states: Props[] = [
    {},
    { timeZone: 'Africa/Cairo' },
    {
      community: ok(notJoined()),
      certificate: ok(certificates.locked()),
      rewards: ok(
        rewardsData({ balance: 0, level: 1, badges: [], ledger: [] }),
      ),
      progress: ok(progressData({ selfReport: 0, githubUrl: 0 })),
    },
    { community: ok(invited()), certificate: ok(certificates.revoked()) },
    { certificate: ok(certificates.eligible()) },
    { certificate: ok(certificates.off()) },
    { rewards: failed('unavailable') },
    { progress: failed('failed') },
    { community: failed('unavailable') },
    { certificate: failed('failed') },
    { rewards: failed('unauthenticated') },
    {
      rewards: failed('failed'),
      progress: failed('failed'),
      community: failed('failed'),
      certificate: failed('failed'),
    },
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
      assert.doesNotMatch(text, /\d{4}-\d{2}-\d{2}/, 'no ISO date text');
      for (const secretish of [
        learnerId,
        sample,
        shareSample,
        printedName,
        reservedAlias,
        ...defaultLedger.flatMap((r) => [r.id, r.sourceId]),
      ])
        assert.ok(!html.includes(secretish), `${locale}: ${secretish}`);
      assert.doesNotMatch(
        text,
        /public profile (is|exists)|edit (your )?profile|project list is available/i,
      );
      assert.doesNotMatch(text, /\bofficial\b|رسمي/i, 'no official claim');
      assert.doesNotMatch(text, /\d+(\.\d+)?\s*%|[٠-٩]+٪/, 'no percent');
      assert.doesNotMatch(html, /\{n\}|\{alias\}|\{date\}|IC\(/);
      assert.doesNotMatch(html, /\p{Extended_Pictographic}/u, 'no emoji');
      assert.doesNotMatch(html, bidi, `${locale}: bidi mark`);
      assert.doesNotMatch(html, hidden, `${locale}: hidden character`);
      if (locale === 'ar')
        assert.doesNotMatch(text, /\d/, 'no Western digit in Arabic text');
    }
  }
});

test('AC23 and AC32: the profile sources hold no bidi or hidden mark, dateStyle, signDisplay or zone literal', () => {
  const dir = new URL('./profile/', import.meta.url);
  const names = readdirSync(dir).filter((n) => /\.(ts|tsx)$/.test(n));
  assert.equal(names.length, 4, 'the four profile files');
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
    assert.doesNotMatch(
      source,
      /toISOString|toLocaleDateString|toLocaleString/,
      name,
    );
  }
  const self = read('./profile-view.test.ts');
  assert.doesNotMatch(self, bidi, 'this test: bidi mark');
  assert.doesNotMatch(self, hidden, 'this test: hidden');
  const views = readOr('./profile/profile-view.tsx');
  assert.match(views, /\bformatNumber\b/);
  assert.match(views, /\bpublishedDateText\b/);
  assert.match(views, /\bledgerEventText\b/);
  assert.match(views, /<time\b[^>]*dateTime=\{/);
  assert.doesNotMatch(views, /<bdi[^>]*className=/, 'no class on <bdi>');
});

// --- AC 25, 27: copy -------------------------------------------------------------------

test('AC25 and AC27: profileText has identical key sets, Arabic letters in every Arabic value and no digit anywhere', async () => {
  const profileText = (await load(COPY)).profileText as {
    en: Record<string, unknown>;
    ar: Record<string, unknown>;
  };
  assert.ok(profileText && profileText.en && profileText.ar, 'profileText');
  const walk = (en: unknown, ar: unknown, path: string) => {
    if (typeof en === 'string') {
      assert.equal(typeof ar, 'string', `${path}: ar is a string`);
      assert.match(ar as string, /[ء-ي]/, `${path}: Arabic letters`);
      for (const value of [en, ar as string]) {
        assert.doesNotMatch(value, /[0-9٠-٩]/, `${path}: digit`);
        assert.doesNotMatch(value, /Elzero Web School|\bofficial\b|رسمي/i);
        assert.doesNotMatch(value, bidi, `${path}: bidi`);
        assert.doesNotMatch(value, hidden, `${path}: hidden`);
      }
      return;
    }
    if (typeof en === 'function') {
      assert.equal(typeof ar, 'function', `${path}: ar is a function`);
      return;
    }
    assert.ok(en && typeof en === 'object', `${path}: object`);
    assert.ok(ar && typeof ar === 'object', `${path}: ar object`);
    const enKeys = Object.keys(en as object).sort();
    assert.deepEqual(Object.keys(ar as object).sort(), enKeys, `${path} keys`);
    for (const key of enKeys)
      walk(
        (en as Record<string, unknown>)[key],
        (ar as Record<string, unknown>)[key],
        `${path}.${key}`,
      );
  };
  walk(profileText.en, profileText.ar, 'profileText');
  assert.ok(Object.keys(profileText.en).length >= 20, 'the page copy');
});

// --- AC 28-30: stylesheet ------------------------------------------------------------------

const header85d =
  '/* Private profile (85d of #85), from the Figma Profile frames.';
const header128 = '/* Certificate share link (#128, 36c)';
const css = () => read('./styles.css');
const withoutComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '');
function section85d() {
  const all = css();
  const start = all.indexOf(header85d);
  assert.ok(start >= 0, `styles.css has the line "${header85d}"`);
  assert.equal(all.indexOf(header85d, start + 1), -1, 'only one 85d section');
  const next = /\n\/\* [^\n]*\(#\d/.exec(all.slice(start + header85d.length));
  const end = next ? start + header85d.length + next.index : all.length;
  const text = all.slice(start, end);
  return { all, start, text, rules: withoutComments(text) };
}
type Rule = { selectors: string[]; body: string; at: string };
function parse(text: string, at = ''): Rule[] {
  const out: Rule[] = [];
  let i = 0;
  while (i < text.length) {
    const open = text.indexOf('{', i);
    if (open < 0) break;
    const head = text.slice(i, open).trim();
    let depth = 0;
    let j = open;
    for (; j < text.length; j += 1) {
      if (text[j] === '{') depth += 1;
      else if (text[j] === '}' && (depth -= 1) === 0) break;
    }
    const inner = text.slice(open + 1, j);
    if (head.startsWith('@'))
      out.push(...parse(inner, at ? `${at} and ${head}` : head));
    else
      out.push({
        selectors: head.split(',').map((s) => s.trim().replace(/\s+/g, ' ')),
        body: inner,
        at,
      });
    i = j + 1;
  }
  return out;
}
type Decl = { at: string; selectors: string[]; prop: string; value: string };
const declsOf = (rules: Rule[]): Decl[] =>
  rules.flatMap((r) =>
    [...r.body.matchAll(/([a-z-]+)\s*:\s*([^;]+)/g)].map((m) => ({
      at: r.at,
      selectors: r.selectors,
      prop: m[1]!,
      value: m[2]!.trim().replace(/\s+/g, ' '),
    })),
  );
const toPx = (n: string, unit: string) => Number(n) * (unit === 'px' ? 1 : 16);
/** Whether rules under `at` apply at a screen of `width` px. */
function applies(at: string, width: number): boolean {
  if (!at) return true;
  if (/\bprint\b|\bnot\b/.test(at)) return false;
  const features = [...at.matchAll(/\(([^()]+)\)/g)].map((m) => m[1]!.trim());
  return features.every((f) => {
    let m = /^min-width:\s*([\d.]+)(px|rem|em)$/.exec(f);
    if (m) return width >= toPx(m[1]!, m[2]!);
    m = /^max-width:\s*([\d.]+)(px|rem|em)$/.exec(f);
    if (m) return width <= toPx(m[1]!, m[2]!);
    m = /^width\s*(>=|>|<=|<)\s*([\d.]+)(px|rem|em)$/.exec(f);
    if (m) {
      const px = toPx(m[2]!, m[3]!);
      return m[1] === '>='
        ? width >= px
        : m[1] === '>'
          ? width > px
          : m[1] === '<='
            ? width <= px
            : width < px;
    }
    return false;
  });
}
type Sel = string | RegExp;
const selMatch = (selectors: string[], sel: Sel) =>
  typeof sel === 'string'
    ? selectors.includes(sel)
    : selectors.some((s) => sel.test(s));
/** The last value (file order) of any of `props` for `sel` at `width`. */
const valueAt = (
  decls: Decl[],
  sel: Sel,
  props: string | string[],
  width: number,
) =>
  decls
    .filter(
      (d) =>
        applies(d.at, width) &&
        selMatch(d.selectors, sel) &&
        ([] as string[]).concat(props).includes(d.prop),
    )
    .at(-1)?.value;
const remPx = (length: string | undefined) => {
  const m = /^([\d.]+)(rem|px)$/.exec(length ?? '');
  return m ? Number(m[1]) * (m[2] === 'rem' ? 16 : 1) : 0;
};
const squash = (text: string | undefined) => text?.replace(/\s+/g, '');
const sectionDecls = () => declsOf(parse(section85d().rules));
const isRadius = (value: string | undefined, ...allowed: string[]) =>
  allowed.includes(value ?? '');

test('AC28: one 85d section after the #128 section, with an exact header line that holds no "(#" and digit', () => {
  const { all, start, text } = section85d();
  const at128 = all.indexOf(header128);
  assert.ok(at128 >= 0 && at128 < start, 'after the #128 section');
  const headerLine = text.slice(0, text.indexOf('\n'));
  assert.ok(headerLine.startsWith(header85d));
  assert.doesNotMatch(headerLine, /\(#\d/, 'no "(#" + digit in the header');
  assert.doesNotMatch(text.slice(header85d.length), /\n\/\* [^\n]*\(#\d/);
  // Nothing outside the section names a profile class.
  const outside = withoutComments(
    all.slice(0, start) + all.slice(start + text.length),
  );
  assert.doesNotMatch(outside, /\.profile-/, 'profile rules only in 85d');
});

test('AC28: every selector in the section starts with .profile- and names no other page', () => {
  const rules = parse(section85d().rules);
  assert.ok(rules.length > 10, 'the section has rules');
  for (const rule of rules)
    for (const selector of rule.selectors) {
      assert.match(selector, /^\.profile-/, selector);
      assert.doesNotMatch(
        selector,
        /\.(settings|achievements|community|certificate|admin|habits|friends)-/,
        selector,
      );
    }
});

test('AC28: every profile-* class the profile TSX uses has a rule in the section', () => {
  const dir = new URL('./profile/', import.meta.url);
  const sources = readdirSync(dir)
    .filter((f) => /\.tsx$/.test(f))
    .map((f) => readFileSync(new URL(f, dir), 'utf8'))
    .join('\n');
  const used = new Set(
    [
      ...sources.matchAll(
        /className=(?:"([^"]*)"|\{`([^`]*)`\}|\{'([^']*)'\})/g,
      ),
    ].flatMap((m) => (m[1] ?? m[2] ?? m[3] ?? '').split(/\s+/)),
  );
  for (const m of sources.matchAll(/'(profile-[\w-]+)'/g)) used.add(m[1]!);
  const names = [...used].filter((c) => /^profile-[\w-]+$/.test(c));
  for (const name of [
    'profile-page',
    'profile-header',
    'profile-private-chip',
    'profile-columns',
    'profile-main',
    'profile-side',
    'profile-card',
    'profile-card-head',
    'profile-avatar',
    'profile-chips',
    'profile-chip',
    'profile-chip-level',
    'profile-chip-alias',
    'profile-action',
    'profile-tiles',
    'profile-tile',
    'profile-figure',
    'profile-note',
    'profile-evidence-list',
    'profile-divider',
    'profile-facts',
    'profile-signed-out',
  ])
    assert.ok(names.includes(name), `the TSX uses ${name}`);
  const { rules } = section85d();
  for (const name of names)
    assert.match(rules, new RegExp(`\\.${escapeRe(name)}(?![\\w-])`), name);
});

test('AC29: the section uses logical properties, :root tokens, scale radii and no order, motion, shadow, opacity or new token', () => {
  const { all, rules: text } = section85d();
  const physical =
    /(?:^|[;{\s])(margin-(?:left|right|top|bottom)|padding-(?:left|right|top|bottom)|border-(?:left|right|top|bottom)(?:-[a-z]+)?|left|right|top|bottom|(?:min-|max-)?(?:width|height))\s*:/;
  for (const line of text.split('\n'))
    assert.doesNotMatch(line, physical, line.trim());
  assert.doesNotMatch(text, /float\s*:|text-align:\s*(left|right)/);
  assert.doesNotMatch(text, /#[0-9a-f]{3,8}\b/i, 'no hex colour');
  assert.doesNotMatch(
    text,
    /\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix)\(/i,
  );
  const named =
    /\b(white|black|red|green|blue|yellow|orange|purple|pink|gray|grey|silver|navy|teal|maroon|olive|lime|aqua|fuchsia|brown|gold|beige|ivory|azure|coral|crimson|indigo|khaki|lavender|magenta|cyan|tan|violet|transparent|currentcolor)\b/i;
  for (const d of declsOf(parse(text))) {
    const where = `${d.selectors.join(', ')} { ${d.prop}: ${d.value} }`;
    if (/color|background|border|outline|fill|stroke/.test(d.prop))
      assert.doesNotMatch(d.value, named, where);
    if (d.prop === 'border-radius')
      for (const part of d.value.split(/[\s/]+/))
        assert.ok(
          [
            '50%',
            '8px',
            '12px',
            '16px',
            '9999px',
            '0.5rem',
            '0.75rem',
            '1rem',
          ].includes(part),
          `radius ${where}`,
        );
    if (d.prop === 'box-shadow') assert.equal(d.value, 'none', where);
    if (d.prop === 'flex-direction')
      assert.doesNotMatch(d.value, /reverse/, where);
    if (d.prop === 'text-align')
      assert.ok(['start', 'end', 'center'].includes(d.value), where);
    assert.notEqual(d.prop, 'opacity', where);
  }
  assert.doesNotMatch(text, /(^|[;{\s])order\s*:/, 'no order');
  assert.doesNotMatch(text, /transition|animation|@keyframes/, 'no motion');
  assert.doesNotMatch(text, /(^|[;{\s])--[\w-]+\s*:/, 'no new token');
  assert.doesNotMatch(text, /outline:\s*(none|0)\b/, 'focus ring kept');
  const root = /(?:^|\n):root\s*\{([^}]*)\}/.exec(all)?.[1] ?? '';
  const used = new Set(
    [...text.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1]!),
  );
  assert.ok(used.size > 0, 'uses theme variables');
  for (const name of used)
    assert.match(root, new RegExp(`${name}\\s*:`), `${name} is in :root`);
  assert.doesNotMatch(text, bidi, 'no bidi mark in the CSS');
  assert.doesNotMatch(text, hidden, 'no hidden mark in the CSS');
});

test('AC29: :root and the dark tokens are unchanged, and links keep the 3px focus ring', () => {
  const all = css();
  assert.equal(
    sha(all.slice(0, all.indexOf('\nbody {'))),
    profileView.stylesTokens,
  );
  const focus = declsOf(parse(withoutComments(all))).filter(
    (d) =>
      d.at === '' &&
      d.selectors.includes('a:focus-visible') &&
      d.prop === 'outline',
  );
  assert.equal(focus.at(-1)?.value, '3px solid var(--focus)');
});

test('AC5: two columns 65/35 from 1050px with a 1.25rem gap, one column below, columns are grids', () => {
  const d = sectionDecls();
  for (const width of [1050, 1440]) {
    assert.equal(
      squash(valueAt(d, '.profile-columns', 'grid-template-columns', width)),
      'minmax(0,65fr)minmax(0,35fr)',
      `${width}px`,
    );
    assert.equal(
      valueAt(d, '.profile-columns', ['gap', 'column-gap'], width),
      '1.25rem',
    );
    assert.equal(valueAt(d, '.profile-columns', 'align-items', width), 'start');
  }
  assert.equal(valueAt(d, '.profile-columns', 'display', 1440), 'grid');
  for (const width of [320, 720, 1049])
    assert.doesNotMatch(
      squash(valueAt(d, '.profile-columns', 'grid-template-columns', width)) ??
        '',
      /fr\S*fr|repeat\(2/,
      `${width}px is one column`,
    );
  for (const col of ['.profile-main', '.profile-side']) {
    const sel = new RegExp(`^${escapeRe(col)}$`);
    assert.equal(valueAt(d, sel, 'display', 1440), 'grid', col);
    assert.equal(valueAt(d, sel, ['gap', 'row-gap'], 1440), '1rem', col);
  }
});

test('AC30: cards are bordered surface boxes with no shadow; heads, tiles and the figure follow the spec', () => {
  const d = sectionDecls();
  const at = (sel: Sel, prop: string | string[], width = 1440) =>
    valueAt(d, sel, prop, width);
  assert.equal(at('.profile-card', 'box-sizing'), 'border-box');
  assert.equal(at('.profile-card', 'min-inline-size'), '0');
  assert.equal(at('.profile-card', 'display'), 'grid');
  assert.equal(at('.profile-card', ['gap', 'row-gap']), '0.75rem');
  assert.equal(
    squash(at('.profile-card', 'padding')),
    'clamp(1rem,3vw,1.4rem)',
  );
  assert.equal(at('.profile-card', 'border'), '1px solid var(--border)');
  assert.ok(isRadius(at('.profile-card', 'border-radius'), '1rem', '16px'));
  assert.equal(at('.profile-card', 'background'), 'var(--surface)');
  assert.equal(at('.profile-card', 'box-shadow'), 'none');
  assert.equal(at('.profile-card-head', 'display'), 'flex');
  assert.equal(at('.profile-card-head', 'align-items'), 'center');
  assert.equal(at('.profile-card-head', ['gap', 'column-gap']), '0.5rem');
  const headSvg = /^\.profile-card-head (> )?svg$/;
  assert.equal(at(headSvg, 'color'), 'var(--accent)');
  assert.equal(at(headSvg, ['inline-size', 'block-size']), '1.125rem');
  const headH2 = /^\.profile-card-head (> )?h2$/;
  assert.equal(at(headH2, 'font-size'), '1.05rem');
  assert.equal(at(headH2, 'font-weight'), '700');
  assert.equal(at(headH2, 'margin'), '0');
  assert.ok(isRadius(at('.profile-tile', 'border-radius'), '12px', '0.75rem'));
  assert.equal(
    at('.profile-tile', 'background'),
    'var(--surface-container-low)',
  );
  assert.equal(at('.profile-tile', 'border'), '1px solid var(--border)');
  assert.equal(at('.profile-tile', 'padding'), '0.875rem 1rem');
  assert.equal(at('.profile-figure', 'font-size'), '1.5rem');
  assert.equal(at('.profile-figure', 'font-weight'), '700');
  assert.ok(
    d.some(
      (x) =>
        selMatch(x.selectors, /^\.profile-divider$/) &&
        /^border/.test(x.prop) &&
        /var\(--border\)/.test(x.value),
    ),
    'the divider is a 1px border line',
  );
  assert.ok(
    isRadius(at('.profile-signed-out', 'border-radius'), '1rem', '16px'),
  );
  assert.equal(
    at('.profile-signed-out', 'background'),
    'var(--surface-container-low)',
  );
});

test('AC4 and AC30: the header row from 720px; the h1 ~2rem from 720px and ~1.5rem below, wrapping anywhere; the private chip', () => {
  const d = sectionDecls();
  for (const width of [720, 1440]) {
    assert.equal(valueAt(d, '.profile-header', 'display', width), 'flex');
    assert.equal(valueAt(d, '.profile-header', 'flex-wrap', width), 'wrap');
    assert.equal(
      valueAt(d, '.profile-header', 'justify-content', width),
      'space-between',
    );
    assert.equal(valueAt(d, '.profile-header', 'align-items', width), 'end');
  }
  const h1 = /^\.profile-header (> )?h1$|^\.profile-title$/;
  for (const width of [720, 1440]) {
    const size = remPx(valueAt(d, h1, 'font-size', width));
    assert.ok(size >= 30 && size <= 34, `h1 ${size}px at ${width}`);
  }
  for (const width of [320, 719]) {
    const size = remPx(valueAt(d, h1, 'font-size', width));
    assert.ok(size >= 22 && size <= 26, `h1 ${size}px at ${width}`);
  }
  assert.equal(valueAt(d, h1, 'overflow-wrap', 320), 'anywhere');
  assert.equal(valueAt(d, h1, 'font-weight', 1440), '800');
  assert.ok(
    isRadius(
      valueAt(d, '.profile-private-chip', 'border-radius', 1440),
      '8px',
      '0.5rem',
    ),
  );
  assert.equal(
    valueAt(d, '.profile-private-chip', 'background', 1440),
    'var(--success-soft)',
  );
  assert.equal(
    valueAt(d, '.profile-private-chip', 'color', 1440),
    'var(--text)',
  );
  assert.equal(
    valueAt(d, /^\.profile-private-chip (> )?svg$/, 'color', 1440),
    'var(--success)',
    'the lock icon is success-coloured (owner Q7)',
  );
});

test('AC7, AC8, AC10 and AC11: identity row, round avatar, radius-8 chips, mono alias, outlined pill link', () => {
  const d = sectionDecls();
  const identitySel = /^(\.profile-card)?\.profile-identity$/;
  for (const width of [720, 1440]) {
    assert.equal(valueAt(d, identitySel, 'display', width), 'flex');
    assert.equal(valueAt(d, identitySel, 'align-items', width), 'center');
    assert.equal(valueAt(d, identitySel, ['gap', 'column-gap'], width), '1rem');
    assert.equal(
      valueAt(
        d,
        /profile-identity.*profile-action|^\.profile-action$/,
        'margin-inline-start',
        width,
      ),
      'auto',
      `the link at the inline end at ${width}`,
    );
  }
  assert.equal(valueAt(d, '.profile-avatar', 'border-radius', 1440), '50%');
  assert.equal(
    valueAt(d, '.profile-avatar', 'background', 1440),
    'var(--accent-soft)',
  );
  assert.equal(valueAt(d, '.profile-avatar', 'color', 1440), 'var(--accent)');
  assert.equal(
    valueAt(d, '.profile-avatar', ['inline-size', 'block-size'], 1440),
    '3.875rem',
  );
  assert.ok(
    isRadius(
      valueAt(d, '.profile-chip', 'border-radius', 1440),
      '8px',
      '0.5rem',
    ),
  );
  assert.equal(valueAt(d, '.profile-chip', 'font-size', 1440), '0.8rem');
  assert.equal(valueAt(d, '.profile-chip', 'font-weight', 1440), '700');
  assert.equal(
    valueAt(d, /^\.profile-chip(-level)?$/, 'background', 1440),
    'var(--accent-soft)',
  );
  assert.equal(
    valueAt(d, '.profile-chip-alias', 'background', 1440),
    'var(--surface-container-high)',
  );
  assert.equal(
    valueAt(d, '.profile-chip-alias', 'color', 1440),
    'var(--muted)',
  );
  assert.match(
    valueAt(d, /^\.profile-chip-alias (> )?bdi$/, 'font-family', 1440) ?? '',
    /mono/i,
  );
  assert.equal(
    valueAt(d, /^\.profile-chip(-alias)?( (> )?bdi)?$/, 'overflow-wrap', 320),
    'anywhere',
  );
  assert.equal(
    valueAt(d, '.profile-action', 'border', 1440),
    '1px solid var(--outline)',
  );
  assert.equal(valueAt(d, '.profile-action', 'border-radius', 1440), '9999px');
  assert.equal(valueAt(d, '.profile-action', 'color', 1440), 'var(--accent)');
  assert.equal(valueAt(d, '.profile-action', 'min-block-size', 1440), '2rem');
});

test('AC12: the two tiles sit side by side from 720px with a 1rem gap and stack below', () => {
  const d = sectionDecls();
  for (const width of [720, 1440]) {
    assert.equal(
      squash(valueAt(d, '.profile-tiles', 'grid-template-columns', width)),
      'repeat(2,minmax(0,1fr))',
      `${width}px`,
    );
    assert.equal(
      valueAt(d, '.profile-tiles', ['gap', 'column-gap'], width),
      '1rem',
    );
  }
  assert.equal(valueAt(d, '.profile-tiles', 'display', 1440), 'grid');
  for (const width of [320, 719])
    assert.doesNotMatch(
      squash(valueAt(d, '.profile-tiles', 'grid-template-columns', width)) ??
        '',
      /repeat\(2|fr\S*fr/,
      `${width}px stacks`,
    );
});

test('AC30: every pill link is at least 44px tall at 920px and below', () => {
  const d = sectionDecls();
  for (const width of [920, 320]) {
    const value = valueAt(
      d,
      /^\.profile-action$|^\.profile-[\w-]+ \.profile-action$/,
      'min-block-size',
      width,
    );
    assert.ok(remPx(value) >= 44, `profile-action ${value} at ${width}`);
  }
  assert.ok(
    remPx(valueAt(d, /^\.profile-action$/, 'min-block-size', 1440)) < 44,
    'compact above 920px (2rem)',
  );
  // The filled sign-in pill of the signed-out block too.
  const signIn = d.filter(
    (x) =>
      applies(x.at, 320) &&
      selMatch(x.selectors, /profile-signed-out/) &&
      x.prop === 'min-block-size',
  );
  const pill = d.filter(
    (x) =>
      applies(x.at, 320) &&
      selMatch(x.selectors, /^\.profile-action/) &&
      x.prop === 'min-block-size',
  );
  assert.ok(
    [...signIn, ...pill].some((x) => remPx(x.value) >= 44),
    'the sign-in pill is at least 44px',
  );
});

// --- AC 34: boundaries ---------------------------------------------------------------------

/**
 * The files git tracks under a folder, relative to it, in the order a sorted
 * walk visits them (folder by folder), or null outside a git checkout.
 * Untracked local files (a .env, .DS_Store) never count.
 */
function trackedFiles(root: string): string[] | null {
  let out: string;
  try {
    out = execFileSync('git', ['ls-files', '-z', '--', '.'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return null;
  }
  const order = (a: string, b: string) => {
    const x = a.split('/');
    const y = b.split('/');
    for (let i = 0; i < Math.min(x.length, y.length); i++)
      if (x[i] !== y[i]) return x[i]! < y[i]! ? -1 : 1;
    return x.length - y.length;
  };
  return out
    .split('\0')
    .filter(Boolean)
    .filter((rel) => {
      const full = `${root}/${rel}`;
      return existsSync(full) && statSync(full).isFile();
    })
    .sort(order);
}
/** The tracked files directly in a folder, by name and bytes. */
const dirDigest = (path: string) => {
  const root = fileURLToPath(new URL(path, import.meta.url)).replace(/\/$/, '');
  const hash = createHash('sha256');
  const names =
    trackedFiles(root)?.filter((rel) => !rel.includes('/')) ??
    readdirSync(root)
      .sort()
      .filter(
        (name) => name !== '.DS_Store' && statSync(`${root}/${name}`).isFile(),
      );
  for (const name of names) {
    hash.update(`${name}\n`);
    hash.update(readFileSync(`${root}/${name}`));
  }
  return hash.digest('hex');
};
// Digests on main (ff28a61).
const unchangedFiles: [string, string][] = [
  [
    './api-client.ts',
    // re-taken for admin-unpublish and #123 web, then for #84c (planner web) and #124
    fileBytes['./api-client.ts'],
  ],
  ['./content.ts', fileBytes['./content.ts']],
  ['./page-content.tsx', fileBytes['./page-content.tsx']],
  ['./api-preferences.ts', fileBytes['./api-preferences.ts']],
  ['./server-preferences.ts', fileBytes['./server-preferences.ts']],
  ['./supabase-server.ts', fileBytes['./supabase-server.ts']],
  ['../middleware.ts', fileBytes['../middleware.ts']],
  ['./preferences.ts', fileBytes['./preferences.ts']],
];
// ./achievements/ and ./progress/ changed in #183b, through page.tsx and
// the copy file only (pinned there file by file).
const unchangedDirs: [string, string][] = [
  [
    './achievements/',
    // re-taken for #84c (the milestone and 7-day badge tiles)
    profileView.dirs['./achievements/'],
  ],
  ['./settings/', profileView.dirs['./settings/']],
  [
    './community/',
    // re-taken for #123 (friend challenges web) and #124 (project showcase), committed tree
    profileView.dirs['./community/'],
  ],
  [
    // #176: the certificate share race cases changed this folder.
    './certificate/',
    profileView.dirs['./certificate/'],
  ],
  ['./progress/', profileView.dirs['./progress/']],
];

test('AC34: the reused web modules and the neighbouring page folders are unchanged', () => {
  for (const [path, digest] of unchangedFiles)
    assert.equal(
      sha(readFileSync(new URL(path, import.meta.url))),
      digest,
      `${path} is unchanged`,
    );
  for (const [path, digest] of unchangedDirs)
    assert.equal(dirDigest(path), digest, `${path} is unchanged`);
});

test('AC34: the profile folder holds the four files; none touches the client, network, clock, console or a form', () => {
  const dir = new URL('./profile/', import.meta.url);
  assert.deepEqual(readdirSync(dir).sort(), [
    'loading.tsx',
    'page.tsx',
    'profile-copy.ts',
    'profile-view.tsx',
  ]);
  for (const name of readdirSync(dir)) {
    const source = read(`./profile/${name}`);
    assert.doesNotMatch(source, /['"]use (client|server)['"]/, name);
    assert.doesNotMatch(
      source,
      /\bfetch\(|localStorage|sessionStorage|document\.cookie|Date\.now\(\)|new Date\(\)|console\./,
      name,
    );
    // #183: the one exemption is the partial banner's retry button in
    // profile-view.tsx, written exactly like this; any other action= fails.
    const checked =
      name === 'profile-view.tsx'
        ? source.replace('action={<RetryButton locale={locale} />}', '')
        : source;
    assert.doesNotMatch(
      checked,
      /<form\b|<button\b|<input\b|\baction=\{/,
      name,
    );
    assert.doesNotMatch(
      source,
      /from\s*'zod'|\bz\.object\(|Schema\s*=\s*z\./,
      `${name}: no local schema`,
    );
    assert.doesNotMatch(source, /dangerouslySetInnerHTML/, name);
    const imports = [...source.matchAll(/from\s*'([^']+)'/g)].map((m) => m[1]!);
    for (const from of imports)
      assert.ok(
        [
          'react',
          'next',
          'next/link',
          '@elzero/ui',
          '@elzero/shared',
          '../api-client',
          '../server-preferences',
          '../supabase-server',
          '../achievements/achievements-copy',
          '../settings/settings-copy',
          '../preferences',
          '../api-reachability',
          '../server-waking',
          '../waking-copy',
          '../dashboard/retry-button',
          './profile-view',
          './profile-copy',
        ].includes(from),
        `${name} imports ${from}`,
      );
    if (name !== 'page.tsx')
      assert.doesNotMatch(
        source,
        /import\s*\{[^}]*\}\s*from\s*'\.\.\/api-client'/,
        `${name}: only page.tsx imports api-client values (types use import type)`,
      );
  }
  const viewSource = read('./profile/profile-view.tsx');
  for (const call of pageReads)
    assert.ok(!viewSource.includes(`${call}(`), `the view never calls ${call}`);
});

test('AC34: no dependency is added to apps/web', () => {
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
