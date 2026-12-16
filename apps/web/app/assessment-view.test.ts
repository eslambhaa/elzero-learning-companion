import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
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
import { formatDay } from './roadmap/roadmap-copy';
import { isPublicRoute } from './shell-routes';

// #83c: the official assessment page /assessments/[id]. Spec:
// .abdy/jobs/83c/spec.md. Contract (beyond the spec text):
// - The page is tested as a whole: app/assessments/[id]/page.tsx's default
//   export is called with { params: Promise<{ id }> } while fetch is stubbed
//   and the locale cookie is set, so the state union stays the implementer's.
//   generateMetadata is called the same way.
// - app/assessments/[id]/assessment-copy.ts exports displayAddress(url).
// - app/assessments/[id]/loading.tsx is an async server component.
// - The address under "Test link:" wraps through a rule whose selector holds
//   `.assessment-reference` (or `.assessment-address`).
// Class names read: assessment-page, assessment-header, assessment-eyebrow,
// assessment-title, assessment-independent, assessment-grid,
// assessment-source, assessment-record, assessment-alternative,
// assessment-reference, assessment-open, assessment-evidence,
// assessment-locked, assessment-signed-out, dashboard-signed-out,
// dashboard-pill-filled, dashboard-pill-outlined.
// Modules are loaded lazily, by a computed path, so each test fails on its own
// while they are missing.

// --- Harness -----------------------------------------------------------------

// The .tsx files run as CommonJS under tsx with classic JSX, so provide React
// globally and resolve @elzero/ui to its built entry, as the other tests do.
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
// A fixed session stands in for the Supabase one; null means signed out.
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
// next/headers outside a request: the locale cookie only.
type Locale = 'en' | 'ar';
const locales: Locale[] = ['en', 'ar'];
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
      set: () => undefined,
    }),
    headers: async () => new Headers(),
  },
} as never;
const setLocale = (locale: Locale) => {
  jar.clear();
  jar.set('elzero-locale', locale);
};

type Mod = Record<string, unknown>;
const load = (path: string) => import(path) as Promise<Mod>;
async function exported<T>(path: string, name: string): Promise<T> {
  const mod = await load(path);
  assert.equal(typeof mod[name], 'function', `${path} exports ${name}`);
  return mod[name] as T;
}
const DIR = './assessments/[id]/';
const PAGE = `${DIR}page`;
const COPY = `${DIR}assessment-copy`;
const LOADING = `${DIR}loading`;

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
// Awaits every async (server) component in the tree, so the result renders
// with renderToStaticMarkup.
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
const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');
const readIf = (path: string) =>
  existsSync(new URL(path, import.meta.url)) ? read(path) : '';
const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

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
const classAt = (html: string, name: string) =>
  new RegExp(
    `<[a-zA-Z][\\w-]*\\b[^>]*\\bclass="(?:[^"]*\\s)?${escapeRe(name)}(?:\\s[^"]*)?"`,
  ).exec(html)?.index ?? -1;
const hasClass = (html: string, name: string) => classAt(html, name) >= 0;
function byClass(html: string, name: string): string {
  const at = classAt(html, name);
  assert.ok(at >= 0, `no .${name}`);
  return outer(html, at);
}
const openTag = (element: string) => element.match(/^<[^>]*>/)?.[0] ?? '';
/** `html` without every element matching `opening` (and its content). */
function without(html: string, opening: RegExp): string {
  let out = html;
  for (let m = opening.exec(out); m; m = opening.exec(out))
    out =
      out.slice(0, m.index) + out.slice(m.index + outer(out, m.index).length);
  return out;
}
const hidden =
  /<[a-z]+\b[^>]*\bclass="(?:[^"]*\s)?(?:ui-)?visually-hidden\b[^"]*"/;
/** The text a sighted reader sees: visually hidden hints removed. */
const visible = (html: string) => textOf(without(html, hidden));
const attr = (attrs: string, name: string) =>
  attrs.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`))?.[1];
const links = (html: string) =>
  [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map((m) => ({
    attrs: m[1]!,
    inner: m[2]!,
    href: attr(m[1]!, 'href') ?? '',
    cls: attr(m[1]!, 'class') ?? '',
    text: visible(m[2]!),
    all: textOf(m[2]!),
  }));
const headings = (html: string) =>
  [...html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/g)].map(
    (m) => `h${m[1]} ${textOf(m[2]!)}`,
  );
const banners = (html: string, tone?: string) =>
  [
    ...html.matchAll(
      new RegExp(`<div class="ui-banner ui-tone-${tone ?? '[a-z]+'}"`, 'g'),
    ),
  ].map((m) => outer(html, m.index));
const badges = (html: string) =>
  [
    ...html.matchAll(
      /<span class="ui-status-badge ui-tone-([a-z]+)">([\s\S]*?)<\/span>/g,
    ),
  ].map((m) => ({ tone: m[1]!, text: textOf(m[2]!) }));
/** The card labelled by the h2 whose text is `title`. */
function card(html: string, title: string): string {
  const h2 = [...html.matchAll(/<h2\b([^>]*)>([\s\S]*?)<\/h2>/g)].find(
    (m) => textOf(m[2]!) === title,
  );
  assert.ok(h2, `no h2 "${title}"`);
  const id = attr(h2[1]!, 'id');
  assert.ok(id, `h2 "${title}" has no id`);
  const at = html.indexOf(`aria-labelledby="${id}"`);
  assert.ok(at >= 0, `nothing is labelled by h2 "${title}"`);
  return outer(html, html.lastIndexOf('<', at));
}
const svgs = (html: string) =>
  [...html.matchAll(/<svg\b([^>]*)>([\s\S]*?)<\/svg>/g)].map((m) => ({
    attrs: m[1]!,
    drawing: m[2]!,
  }));
// The drawings of the existing roadmap icons (roadmap-icons.tsx).
const backDrawing = 'M19 12H5M11 6l-6 6 6 6';
const externalDrawing = 'M14 4h6v6M20 4l-9 9';

// --- Fixtures ----------------------------------------------------------------

// Test-only addresses on example.org, never elzero.org. No digits, so the
// "no number but the date" rule can look at the whole text.
const sourceUrl = 'https://example.org/evidence/front-end';
const sourceName = 'Example evidence page';
const retrievedOn = '2026-11-03';
const quizUrl = 'https://example.org/tests/html-quiz?lang=ar';
const quizAddress = 'example.org/tests/html-quiz?lang=ar';
const reactQuizUrl = 'https://example.org/tests/react-quiz';
const versionLabel = 'release-label-x';
const preview = 'Hidden preview text';
const evidence = { sourceUrl, sourceName, retrievedOn };
const locked = { state: 'locked', preview };
const open = { state: 'unknown' };
type Stage = {
  key: string;
  position: number;
  titleAr: string | null;
  titleEn: string | null;
  quiz: Record<string, unknown>;
  access: Record<string, unknown>;
};
const stages: Stage[] = [
  {
    key: 'html',
    position: 1,
    titleAr: 'أساسيات HTML',
    titleEn: 'HTML',
    quiz: { state: 'available', ...evidence, quizUrl },
    access: open,
  },
  {
    key: 'css',
    position: 2,
    titleAr: 'تنسيق CSS',
    titleEn: 'CSS',
    quiz: { state: 'absent', ...evidence },
    access: open,
  },
  {
    key: 'javascript',
    position: 3,
    titleAr: null,
    titleEn: 'JavaScript',
    quiz: { state: 'unknown' },
    access: open,
  },
  {
    key: 'reactjs',
    position: 4,
    titleAr: 'رياكت',
    titleEn: 'Reactjs',
    quiz: { state: 'available', ...evidence, quizUrl: reactQuizUrl },
    access: locked,
  },
  {
    key: 'git',
    position: 5,
    titleAr: 'جيت',
    titleEn: 'Git',
    quiz: { state: 'unknown' },
    access: locked,
  },
  {
    key: 'command-line',
    position: 6,
    titleAr: 'سطر الأوامر',
    titleEn: 'Command Line',
    quiz: { state: 'absent', ...evidence },
    access: locked,
  },
];
const roadmap = { version: { label: versionLabel }, stages };
const titleOf = (key: string, locale: Locale) => {
  const stage = stages.find((entry) => entry.key === key)!;
  return locale === 'ar'
    ? (stage.titleAr ?? stage.titleEn)!
    : (stage.titleEn ?? stage.titleAr)!;
};

const copy = {
  en: {
    fallback: "Elzero's official test",
    title: (stage: string) => `Elzero's official test: ${stage}`,
    eyebrow: 'From Elzero Web School · external source',
    lead: "We do not copy Elzero's questions and never ask for your Elzero login. We link to the official source and say plainly how far a result can be trusted.",
    independent:
      'This platform is independent and not run by Elzero Web School.',
    back: 'Back to the stage',
    signIn: "Sign in to see Elzero's official test for this stage.",
    signInLabel: 'Sign in',
    notFound: 'There is no roadmap stage with this name.',
    loadError:
      'The test details could not be loaded right now. Try again later.',
    backRoadmap: 'Back to the roadmap',
    loading: 'Loading the test details…',
    sourceTitle: 'Official test source',
    badgeAvailable: 'External — not connected',
    availableLine:
      'Take the test on Elzero Web School. The platform cannot see your result there.',
    testLink: 'Test link:',
    open: 'Open the test on Elzero Web School',
    newTab: '(opens in a new tab)',
    badgeAbsent: 'No official test',
    absentLine:
      'Elzero Web School does not publish an official test for this stage.',
    badgeUnknown: 'Not established yet',
    unknownLine:
      'We have not yet confirmed whether Elzero Web School publishes an official test for this stage.',
    evidence: (day: string) =>
      `Source: ${sourceName} · Checked on ${formatDay('en', day)}`,
    recordTitle: 'Record your result',
    recordBadge: 'Not available yet',
    recordLine:
      'Saving an external test score is not available on the platform yet, so there is no field or save button here.',
    recordBanner:
      'When it is available, a score will be stored as self-reported. It will never be shown as verified without real evidence, and it will not unlock stages or give XP.',
    altTitle: 'Completing this stage another way',
    altBadge: 'Not published yet',
    altLine:
      'A rule for completing this stage instead of an official test has not been published yet. Nothing on this page marks the stage as complete.',
    altLink: "See this stage's lessons and assignments",
    locked:
      'This stage is still locked on the roadmap. Opening the external source does not change that.',
  },
  ar: {
    fallback: 'اختبار الزيرو الرسمي',
    title: (stage: string) => `اختبار الزيرو الرسمي: ${stage}`,
    eyebrow: 'من أكاديمية الزيرو · مصدر خارجي',
    lead: 'لا ننسخ أسئلة الزيرو ولا نطلب بيانات دخولك إلى موقعه. نربطك بالمصدر الرسمي ونوضح بصدق حدود الثقة في أي نتيجة.',
    independent: 'هذه المنصة مستقلة وغير تابعة لأكاديمية الزيرو.',
    back: 'العودة إلى المرحلة',
    signIn: 'سجّل الدخول لعرض اختبار الزيرو الرسمي لهذه المرحلة.',
    signInLabel: 'تسجيل الدخول',
    notFound: 'لا توجد مرحلة بهذا الاسم في خارطة الطريق.',
    loadError: 'تعذّر تحميل بيانات الاختبار الآن. حاول مرة أخرى لاحقًا.',
    backRoadmap: 'العودة إلى خارطة الطريق',
    loading: 'جارٍ تحميل تفاصيل الاختبار…',
    sourceTitle: 'المصدر الرسمي للاختبار',
    badgeAvailable: 'خارجي — غير مرتبط بالمنصة',
    availableLine:
      'أدِّ الاختبار على موقع أكاديمية الزيرو. لا تصل المنصة إلى نتيجتك هناك.',
    testLink: 'رابط الاختبار:',
    open: 'افتح الاختبار على موقع الزيرو',
    newTab: '(يفتح في تبويب جديد)',
    badgeAbsent: 'لا يوجد اختبار رسمي',
    absentLine: 'لا تنشر أكاديمية الزيرو اختبارًا رسميًا لهذه المرحلة.',
    badgeUnknown: 'لم يُحدَّد بعد',
    unknownLine:
      'لم نتأكد بعد إن كانت أكاديمية الزيرو تنشر اختبارًا رسميًا لهذه المرحلة.',
    evidence: (day: string) =>
      `المصدر: ${sourceName} · تاريخ التحقق: ${formatDay('ar', day)}`,
    recordTitle: 'توثيق نتيجتك',
    recordBadge: 'غير متاح بعد',
    recordLine:
      'حفظ درجة الاختبار الخارجي غير متاح في المنصة بعد، لذلك لا يوجد هنا حقل ولا زر حفظ.',
    recordBanner:
      'عند إتاحته ستُحفظ الدرجة كإقرار ذاتي، ولن تُعرض كنتيجة موثّقة دون دليل حقيقي، ولن تفتح مراحل ولن تمنح نقاطًا.',
    altTitle: 'إكمال المرحلة بطريقة بديلة',
    altBadge: 'لم تُنشر بعد',
    altLine:
      'لم تُنشر بعد قاعدة لإكمال هذه المرحلة بديلًا عن الاختبار الرسمي. لا شيء في هذه الصفحة يعلّم المرحلة كمكتملة.',
    altLink: 'عرض دروس المرحلة وتكليفاتها',
    locked:
      'هذه المرحلة ما زالت مقفولة في خارطة الطريق. فتح المصدر الخارجي لا يغيّر ذلك.',
  },
};
const metaSuffix = ' | Elzero Learning Companion';

// --- Fetch stub and page render ------------------------------------------------

type Call = { url: string; method: string };
type Respond = (call: Call) => Response;
const realFetch = globalThis.fetch;
async function withFetch<T>(
  respond: Respond,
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
const answer =
  (body: unknown, status = 200): Respond =>
  (call) =>
    call.url === 'http://api.test/v1/tracks/front-end'
      ? json(status, body)
      : json(404, { code: 'not_found' });
const roadmapOk = answer(roadmap);
const statusOnly =
  (status: number): Respond =>
  () =>
    json(status, { code: 'x', message: 'x', requestId: 'req-1' });
const networkDown: Respond = () => {
  throw new TypeError('network');
};
const params = (id: string) => ({ params: Promise.resolve({ id }) });

/** /assessments/{id} as a whole page. */
async function page(
  id: string,
  locale: Locale = 'en',
  respond: Respond = roadmapOk,
  signedIn = true,
) {
  setLocale(locale);
  return withFetch(respond, async () => {
    if (!signedIn) session.value = null;
    const mod = await load(PAGE);
    assert.equal(typeof mod.default, 'function', 'page.tsx default export');
    const element = await (mod.default as (p: unknown) => Promise<ReactNode>)(
      params(id),
    );
    return wrap(await expand(element));
  });
}
async function html(id: string, locale: Locale = 'en') {
  return (await page(id, locale)).result;
}
async function metadata(
  id: string,
  locale: Locale,
  respond: Respond = roadmapOk,
  signedIn = true,
) {
  setLocale(locale);
  return withFetch(respond, async () => {
    if (!signedIn) session.value = null;
    const generate = await exported<
      (p: unknown) => Promise<{ title?: unknown }>
    >(PAGE, 'generateMetadata');
    return generate(params(id));
  });
}

const failureStates: [string, Respond, boolean][] = [
  ['401', statusOnly(401), true],
  ['503', statusOnly(503), true],
  ['500', statusOnly(500), true],
  ['bad body', answer({ stages: 'nope' }), true],
  ['network', networkDown, true],
  ['no session', roadmapOk, false],
];
const pageShell = (markup: string, where: string) => {
  assert.match(markup, /^<section\b/, `${where}: a section first`);
  const tag = openTag(markup);
  assert.match(tag, /class="[^"]*\bpage-content\b/, `${where}: page-content`);
  assert.match(tag, /class="[^"]*\bassessment-page\b/, `${where}: section`);
};
const noStageParts = (markup: string, where: string) => {
  for (const name of [
    'assessment-grid',
    'assessment-source',
    'assessment-record',
    'assessment-alternative',
    'assessment-evidence',
    'assessment-locked',
  ])
    assert.ok(!hasClass(markup, name), `${where}: no .${name}`);
  assert.equal(badges(markup).length, 0, `${where}: no chip`);
  assert.doesNotMatch(markup, /href="https?:/, `${where}: no external link`);
  assert.doesNotMatch(markup, /<time\b/, `${where}: no date`);
};

// --- AC 1: route and data flow -----------------------------------------------------

test('AC1: an id that is malformed or not a stage key shows not found without any API call', async () => {
  for (const id of ['%E0%A4%A', 'HTML!', 'a b', 'html/css', '..', '-html']) {
    const { result: markup, calls } = await page(id);
    assert.equal(calls.length, 0, `${id}: no request`);
    pageShell(markup, id);
    assert.deepEqual(headings(markup), [`h1 ${copy.en.fallback}`], id);
    assert.equal(banners(markup, 'warning').length, 1, `${id}: one warning`);
    assert.ok(visible(markup).includes(copy.en.notFound), id);
    noStageParts(markup, id);
  }
});

test('AC1: a valid id makes exactly one GET /v1/tracks/front-end and decodes the id first', async () => {
  const { result: markup, calls } = await page('html');
  assert.deepEqual(calls, [
    { url: 'http://api.test/v1/tracks/front-end', method: 'GET' },
  ]);
  assert.ok(hasClass(markup, 'assessment-source'), 'the stage renders');

  const encoded = await page('%63ommand-line');
  assert.equal(encoded.calls.length, 1, 'one request for an encoded id');
  assert.ok(
    visible(encoded.result).includes(copy.en.title('Command Line')),
    'the encoded id is decoded to command-line',
  );
});

test('AC1/AC5: a valid key that is not in the roadmap, or an empty roadmap, is not found after one request', async () => {
  for (const locale of locales) {
    for (const [id, respond] of [
      ['python', roadmapOk],
      ['html', answer({ version: null, stages: [] })],
    ] as const) {
      const where = `${locale} ${id}`;
      const { result: markup, calls } = await page(id, locale, respond);
      assert.equal(calls.length, 1, `${where}: one request`);
      pageShell(markup, where);
      assert.deepEqual(headings(markup), [`h1 ${copy[locale].fallback}`]);
      assert.equal(banners(markup, 'warning').length, 1, `${where}: warning`);
      assert.equal(banners(markup).length, 1, `${where}: one banner`);
      assert.ok(visible(markup).includes(copy[locale].notFound), where);
      assert.deepEqual(
        links(markup).map((link) => [link.text, link.href]),
        [[copy[locale].backRoadmap, '/roadmap']],
        where,
      );
      assert.match(
        links(markup)[0]!.cls,
        /\bdashboard-pill-outlined\b/,
        `${where}: outlined pill`,
      );
      noStageParts(markup, where);
    }
  }
});

// --- AC 2: metadata ------------------------------------------------------------

test('AC2: the title names the stage when found and falls back otherwise', async () => {
  for (const locale of locales) {
    const found = await metadata('css', locale);
    assert.equal(
      found.result.title,
      copy[locale].title(titleOf('css', locale)) + metaSuffix,
      `${locale}: found`,
    );
    assert.ok(found.calls.length <= 1, `${locale}: at most one request`);
    for (const [where, id, respond, signedIn] of [
      ['missing', 'python', roadmapOk, true],
      ['invalid', 'HTML!', roadmapOk, true],
      ['malformed', '%E0%A4%A', roadmapOk, true],
      ['outage', 'css', statusOnly(503), true],
      ['bad body', 'css', answer({ stages: 'nope' }), true],
      ['signed out', 'css', statusOnly(401), true],
      ['no session', 'css', roadmapOk, false],
    ] as const) {
      const { result, calls } = await metadata(id, locale, respond, signedIn);
      assert.equal(
        result.title,
        copy[locale].fallback + metaSuffix,
        `${locale} ${where}`,
      );
      assert.ok(calls.length <= 1, `${locale} ${where}: at most one request`);
    }
  }
});

test('AC1/AC2: the page and its metadata share one module-level cached roadmap read', () => {
  const source = readIf(`${DIR}page.tsx`);
  assert.ok(source, 'page.tsx exists');
  const loaders = [
    ...source.matchAll(
      /^const\s+(\w+)\s*=\s*cache\(\s*\(\)\s*=>\s*getRoadmap\(\)\s*\)/gm,
    ),
  ];
  assert.equal(loaders.length, 1, 'one module-level cache(() => getRoadmap())');
  assert.equal(
    (source.match(/getRoadmap\(/g) ?? []).length,
    1,
    'getRoadmap is called only inside the cache',
  );
  assert.match(
    source,
    /export async function generateMetadata\b/,
    'generateMetadata is exported',
  );
  const pageBody = source.slice(source.search(/export default async function/));
  assert.match(pageBody, /^export default async function Assessment\(/);
  assert.match(source, /await Promise\.all\(\[\s*getPreferences\(\),\s*params/);
  assert.match(source, /decodeURIComponent\(/);
  assert.match(source, /try\s*\{[\s\S]*decodeURIComponent[\s\S]*\}\s*catch/);
  assert.match(source, /roadmapTrackKeySchema\.safeParse\(/);
  assert.doesNotMatch(
    source,
    /notFound\(\)/,
    'renders its own not-found state',
  );
  assert.match(source, /<AssessmentView\b/);
});

// --- AC 3: no writes, no client code, not public ---------------------------------

test('AC3: the route is not public and adds no client file, form, action or storage', () => {
  assert.equal(isPublicRoute('/assessments/html'), false);
  assert.doesNotMatch(read('./shell-routes.ts'), /assessments/);
  const dir = new URL(DIR, import.meta.url);
  assert.ok(existsSync(dir), 'app/assessments/[id] exists');
  const allowed = [
    'page.tsx',
    'assessment-view.tsx',
    'assessment-copy.ts',
    'loading.tsx',
  ];
  const files = readdirSync(dir);
  for (const name of allowed) assert.ok(files.includes(name), `${name} exists`);
  for (const name of files) {
    assert.ok(allowed.includes(name), `unexpected file ${name}`);
    const source = read(`${DIR}${name}`);
    assert.doesNotMatch(source, /['"]use (client|server)['"]/, name);
    assert.doesNotMatch(source, /<form\b|<input\b|<button\b|<iframe\b/, name);
    assert.doesNotMatch(
      source,
      /localStorage|sessionStorage|document\.cookie|indexedDB/,
      name,
    );
    assert.doesNotMatch(
      source,
      /\bfetch\(/,
      `${name}: reads only via getRoadmap`,
    );
    assert.doesNotMatch(
      source,
      /elzero\.org|https?:\/\/[a-z0-9-]+\./i,
      `${name}: no hard-coded address`,
    );
  }
  const page = read(`${DIR}page.tsx`);
  const apiImports = [
    ...page.matchAll(/import\s*\{([^}]*)\}\s*from\s*'[./]*api-client'/g),
  ].map((m) =>
    m[1]!
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean),
  );
  assert.deepEqual(
    apiImports,
    [['getRoadmap']],
    'only getRoadmap from api-client',
  );
});

// --- AC 4, 5, 6: signed out, errors, loading ------------------------------------

test('AC4: signed out (401 or no session) shows the fallback h1 and the sign-in card with an encoded next', async () => {
  for (const locale of locales) {
    for (const [id, respond, signedIn] of [
      ['html', statusOnly(401), true],
      ['command-line', roadmapOk, false],
      ['%63ss', statusOnly(401), true],
    ] as const) {
      const where = `${locale} ${id} ${signedIn ? '401' : 'no session'}`;
      const { result: markup } = await page(id, locale, respond, signedIn);
      const key = decodeURIComponent(id);
      pageShell(markup, where);
      assert.deepEqual(headings(markup), [`h1 ${copy[locale].fallback}`]);
      const block = byClass(markup, 'assessment-signed-out');
      assert.match(openTag(block), /\bdashboard-signed-out\b/, where);
      assert.ok(visible(block).includes(copy[locale].signIn), where);
      const next = encodeURIComponent(
        '/assessments/' + encodeURIComponent(key),
      );
      assert.deepEqual(
        links(markup).map((link) => [link.text, link.href]),
        [[copy[locale].signInLabel, `/login?next=${next}`]],
        where,
      );
      assert.match(links(markup)[0]!.cls, /\bdashboard-pill-filled\b/, where);
      assert.equal(banners(markup).length, 0, `${where}: no banner`);
      noStageParts(markup, where);
    }
  }
});

test('AC6: an outage or a bad answer shows the load-error banner and the roadmap link, never a quiz-state line', async () => {
  for (const locale of locales) {
    for (const [where, respond] of [
      ['503', statusOnly(503)],
      ['500', statusOnly(500)],
      ['bad body', answer({ stages: 'nope' })],
      ['network', networkDown],
    ] as const) {
      const label = `${locale} ${where}`;
      const { result: markup, calls } = await page('html', locale, respond);
      assert.equal(calls.length, 1, `${label}: one request`);
      pageShell(markup, label);
      assert.deepEqual(headings(markup), [`h1 ${copy[locale].fallback}`]);
      assert.equal(banners(markup, 'warning').length, 1, `${label}: warning`);
      assert.equal(banners(markup).length, 1, `${label}: one banner`);
      const text = visible(markup);
      assert.ok(text.includes(copy[locale].loadError), label);
      for (const line of [
        copy[locale].badgeAbsent,
        copy[locale].absentLine,
        copy[locale].badgeUnknown,
        copy[locale].unknownLine,
        copy[locale].notFound,
      ])
        assert.ok(!text.includes(line), `${label}: no "${line}"`);
      assert.deepEqual(
        links(markup).map((link) => [link.text, link.href]),
        [[copy[locale].backRoadmap, '/roadmap']],
        label,
      );
      assert.match(links(markup)[0]!.cls, /\bdashboard-pill-outlined\b/);
      noStageParts(markup, label);
    }
  }
});

test('AC6: loading.tsx keeps the page section, the fallback h1 and a still status line', async () => {
  const source = readIf(`${DIR}loading.tsx`);
  assert.ok(source, 'loading.tsx exists');
  assert.doesNotMatch(source, /animation|spinner|skeleton|shimmer/i);
  for (const locale of locales) {
    setLocale(locale);
    const mod = await load(LOADING);
    assert.equal(typeof mod.default, 'function', 'loading default export');
    const element = await (mod.default as () => Promise<ReactNode>)();
    const markup = wrap(await expand(element));
    pageShell(markup, `${locale} loading`);
    assert.deepEqual(headings(markup), [`h1 ${copy[locale].fallback}`]);
    const status = markup.match(
      /<p\b[^>]*\brole="status"[^>]*>([\s\S]*?)<\/p>/,
    );
    assert.ok(status, `${locale}: <p role="status">`);
    assert.equal(textOf(status[1]!), copy[locale].loading);
    assert.doesNotMatch(markup, /<a\b|<svg\b/, `${locale}: nothing else`);
  }
});

// --- AC 7, 8: header and back link ------------------------------------------------

test('AC7: the header holds eyebrow, h1 with the stage in <bdi>, lead and the independence line, in that order', async () => {
  for (const locale of locales) {
    for (const key of ['html', 'css', 'javascript', 'git']) {
      const where = `${locale} ${key}`;
      const markup = await html(key, locale);
      pageShell(markup, where);
      const header = byClass(markup, 'assessment-header');
      assert.match(header, /^<header\b/, `${where}: <header>`);
      const at = [
        'assessment-eyebrow',
        'assessment-title',
        'assessment-independent',
      ].map((name) => classAt(header, name));
      assert.ok(
        at.every((i) => i >= 0),
        `${where}: header parts`,
      );
      assert.deepEqual(
        [...at].sort((a, b) => a - b),
        at,
        `${where}: order`,
      );
      const eyebrow = byClass(header, 'assessment-eyebrow');
      assert.match(eyebrow, /^<p\b/);
      assert.equal(visible(eyebrow), copy[locale].eyebrow, where);
      const title = byClass(header, 'assessment-title');
      assert.match(title, /^<h1\b/);
      assert.equal(visible(title), copy[locale].title(titleOf(key, locale)));
      assert.match(
        title,
        new RegExp(`<bdi\\b[^>]*>${escapeRe(titleOf(key, locale))}</bdi>`),
        `${where}: stage name in <bdi>`,
      );
      const independent = byClass(header, 'assessment-independent');
      assert.match(independent, /^<p\b/);
      assert.equal(visible(independent), copy[locale].independent);
      const lead = header.indexOf(copy[locale].lead);
      assert.ok(lead > header.indexOf('</h1>'), `${where}: lead after h1`);
      assert.ok(
        lead < classAt(header, 'assessment-independent'),
        `${where}: lead before the independence line`,
      );
      assert.doesNotMatch(
        markup,
        /role="tab(list)?"|aria-selected|role="radiogroup"/,
        `${where}: no tabs or state switch`,
      );
      assert.equal(
        (markup.match(/<h1\b/g) ?? []).length,
        1,
        `${where}: one h1`,
      );
    }
  }
});

test('AC8: a "Back to the stage" link with the mirrored back icon comes before the cards', async () => {
  for (const locale of locales) {
    for (const key of ['html', 'command-line', 'javascript']) {
      const where = `${locale} ${key}`;
      const markup = await html(key, locale);
      const back = links(markup).find(
        (link) => link.text === copy[locale].back,
      );
      assert.ok(back, `${where}: back link`);
      assert.equal(back.href, `/roadmap/${encodeURIComponent(key)}`, where);
      assert.equal(attr(back.attrs, 'target'), undefined, `${where}: same tab`);
      const icon = svgs(back.inner);
      assert.equal(icon.length, 1, `${where}: one icon`);
      assert.ok(icon[0]!.drawing.includes(backDrawing), `${where}: BackIcon`);
      assert.match(icon[0]!.attrs, /aria-hidden="true"/);
      assert.match(icon[0]!.attrs, /\bflip-rtl\b/, `${where}: mirrored in RTL`);
      assert.ok(
        markup.indexOf(back.attrs) < classAt(markup, 'assessment-grid'),
        `${where}: before the cards`,
      );
    }
  }
});

// --- AC 9-15: cards --------------------------------------------------------------

const cardsIn = (markup: string) => {
  const grid = byClass(markup, 'assessment-grid');
  assert.match(grid, /^<div\b/, 'the grid is a <div>');
  return grid;
};
const headBadge = (section: string) => {
  const head = byClass(section, 'dashboard-card-head');
  const found = badges(head);
  assert.equal(found.length, 1, 'one chip in the card head');
  assert.equal(badges(section).length, 1, 'no other chip in the card');
  return found[0]!;
};
const headIcon = (section: string, where: string) => {
  const head = byClass(section, 'dashboard-card-head');
  const icons = svgs(head);
  assert.ok(icons.length >= 1, `${where}: an icon in the card head`);
  for (const icon of icons)
    assert.match(icon.attrs, /aria-hidden="true"/, `${where}: icon hidden`);
};
const asCard = (section: string, name: string, where: string) => {
  const tag = openTag(section);
  assert.match(tag, /^<section\b/, `${where}: a <section>`);
  assert.match(tag, /\bui-card\b/, `${where}: a Card`);
  assert.match(tag, new RegExp(`\\b${name}\\b`), `${where}: .${name}`);
};

test('AC9/AC10: available, the source card comes first with the info chip, the line, the address panel and the open link', async () => {
  for (const locale of locales) {
    const where = `${locale} available`;
    const t = copy[locale];
    const markup = await html('html', locale);
    const grid = cardsIn(markup);
    assert.ok(classAt(grid, 'assessment-source') >= 0, `${where}: source`);
    assert.ok(
      classAt(grid, 'assessment-source') < classAt(grid, 'assessment-record'),
      `${where}: source card first`,
    );
    const source = card(markup, t.sourceTitle);
    asCard(source, 'assessment-source', where);
    headIcon(source, where);
    assert.deepEqual(headBadge(source), {
      tone: 'info',
      text: t.badgeAvailable,
    });
    assert.ok(visible(source).includes(t.availableLine), `${where}: line`);

    const panel = byClass(source, 'assessment-reference');
    assert.equal(visible(panel), `${t.testLink} ${quizAddress}`, where);
    assert.doesNotMatch(visible(panel), /https:\/\//, `${where}: no scheme`);
    assert.match(
      panel,
      new RegExp(
        `<bdi\\b[^>]*>[\\s\\S]*${escapeRe(quizAddress)}[\\s\\S]*</bdi>`,
      ),
      `${where}: address in <bdi>`,
    );
    assert.match(
      panel,
      new RegExp(
        `dir="ltr"[^>]*>[^<]*(?:<[^>]+>[^<]*)*${escapeRe(quizAddress)}`,
      ),
      `${where}: address is LTR`,
    );
    assert.ok(
      classAt(source, 'assessment-reference') <
        classAt(source, 'assessment-open'),
      `${where}: panel before the open link`,
    );

    const openLink = links(source).find((link) =>
      /\bassessment-open\b/.test(link.cls),
    );
    assert.ok(openLink, `${where}: .assessment-open`);
    assert.equal(openLink.href, quizUrl);
    assert.equal(openLink.text, t.open);
    assert.equal(openLink.all, `${t.open} ${t.newTab}`);
    assert.equal(attr(openLink.attrs, 'target'), '_blank');
    assert.equal(attr(openLink.attrs, 'rel'), 'noopener noreferrer');
    const icon = svgs(openLink.inner);
    assert.equal(icon.length, 1, `${where}: one icon`);
    assert.ok(
      icon[0]!.drawing.includes(externalDrawing),
      `${where}: ExternalIcon`,
    );
    assert.match(icon[0]!.attrs, /aria-hidden="true"/);
  }
});

test('AC10: the displayed address is quizUrl without its leading https://', async () => {
  const displayAddress = await exported<(url: string) => string>(
    COPY,
    'displayAddress',
  );
  assert.equal(displayAddress(quizUrl), quizAddress);
  assert.equal(displayAddress('https://example.org/a'), 'example.org/a');
  assert.equal(
    displayAddress('https://example.org/go/https://x'),
    'example.org/go/https://x',
    'only the leading scheme',
  );
});

test('AC11: available and absent show the evidence line with the source link and the checked <time>', async () => {
  for (const locale of locales) {
    for (const key of ['html', 'css']) {
      const where = `${locale} ${key}`;
      const markup = await html(key, locale);
      const source = card(markup, copy[locale].sourceTitle);
      const line = byClass(source, 'assessment-evidence');
      assert.match(line, /^<p\b/, `${where}: <p>`);
      assert.equal(
        visible(line),
        textOf(copy[locale].evidence(retrievedOn)),
        where,
      );
      const link = links(line);
      assert.equal(link.length, 1, `${where}: one link`);
      assert.equal(link[0]!.href, sourceUrl);
      assert.equal(attr(link[0]!.attrs, 'target'), '_blank');
      assert.equal(attr(link[0]!.attrs, 'rel'), 'noopener noreferrer');
      assert.match(
        link[0]!.inner,
        new RegExp(`<bdi\\b[^>]*>${escapeRe(sourceName)}</bdi>`),
      );
      assert.equal(link[0]!.all, `${sourceName} ${copy[locale].newTab}`);
      assert.match(
        line,
        new RegExp(
          `<time\\b[^>]*dateTime="${retrievedOn}"[^>]*>${escapeRe(formatDay(locale, retrievedOn))}</time>`,
        ),
        `${where}: <time>`,
      );
    }
  }
});

test('AC12: available, the record card says saving is not available, with an info banner and no control of any kind', async () => {
  for (const locale of locales) {
    const where = `${locale} available`;
    const t = copy[locale];
    const markup = await html('html', locale);
    const record = card(markup, t.recordTitle);
    asCard(record, 'assessment-record', where);
    headIcon(record, where);
    assert.deepEqual(headBadge(record), {
      tone: 'neutral',
      text: t.recordBadge,
    });
    assert.ok(visible(record).includes(t.recordLine), `${where}: line`);
    const info = banners(record, 'info');
    assert.equal(info.length, 1, `${where}: one info banner`);
    assert.equal(banners(record).length, 1, `${where}: one banner`);
    assert.equal(visible(info[0]!), t.recordBanner, where);
    assert.doesNotMatch(
      record,
      /<input\b|<form\b|<button\b|<textarea\b|<select\b|contenteditable/i,
      `${where}: no control`,
    );
    assert.doesNotMatch(record, /<a\b/, `${where}: no link`);
    assert.ok(!hasClass(markup, 'assessment-alternative'), where);
  }
});

test('AC10/AC13: absent, the warning chip and no test link, then the alternative card with the stage-page link', async () => {
  for (const locale of locales) {
    for (const key of ['css', 'command-line']) {
      const where = `${locale} ${key}`;
      const t = copy[locale];
      const markup = await html(key, locale);
      const grid = cardsIn(markup);
      assert.ok(
        classAt(grid, 'assessment-source') >= 0 &&
          classAt(grid, 'assessment-source') <
            classAt(grid, 'assessment-alternative'),
        `${where}: source card, then the alternative card`,
      );
      const source = card(markup, t.sourceTitle);
      asCard(source, 'assessment-source', where);
      assert.deepEqual(headBadge(source), {
        tone: 'warning',
        text: t.badgeAbsent,
      });
      assert.ok(visible(source).includes(t.absentLine), `${where}: line`);
      assert.deepEqual(
        links(source).map((link) => link.href),
        [sourceUrl],
        `${where}: only the evidence link`,
      );
      assert.ok(
        !hasClass(source, 'assessment-reference'),
        `${where}: no panel`,
      );
      assert.ok(!hasClass(markup, 'assessment-open'), `${where}: no test link`);

      const alternative = card(markup, t.altTitle);
      asCard(alternative, 'assessment-alternative', where);
      headIcon(alternative, where);
      assert.deepEqual(headBadge(alternative), {
        tone: 'neutral',
        text: t.altBadge,
      });
      assert.ok(visible(alternative).includes(t.altLine), `${where}: line`);
      const altLinks = links(alternative);
      assert.deepEqual(
        altLinks.map((link) => [link.text, link.href]),
        [[t.altLink, `/roadmap/${encodeURIComponent(key)}`]],
        where,
      );
      assert.match(altLinks[0]!.cls, /\bdashboard-pill-outlined\b/, where);
      assert.equal(attr(altLinks[0]!.attrs, 'target'), undefined);
      assert.doesNotMatch(
        alternative,
        /<li\b|<ol\b|<ul\b/,
        `${where}: no list`,
      );
      assert.doesNotMatch(
        visible(alternative),
        /mini[- ]?project|مشروع مصغر|unlock|يفتح المرحلة التالية|next stage|المرحلة التالية/i,
        where,
      );
      assert.ok(
        !hasClass(markup, 'assessment-record'),
        `${where}: no record card`,
      );
    }
  }
});

test('AC10/AC14: unknown shows the source card alone, with the neutral chip and no link, source or date', async () => {
  for (const locale of locales) {
    for (const key of ['javascript', 'git']) {
      const where = `${locale} ${key}`;
      const t = copy[locale];
      const markup = await html(key, locale);
      const grid = cardsIn(markup);
      assert.equal(
        (grid.match(/<section\b[^>]*\bui-card\b/g) ?? []).length,
        1,
        `${where}: one card`,
      );
      const source = card(markup, t.sourceTitle);
      asCard(source, 'assessment-source', where);
      assert.deepEqual(headBadge(source), {
        tone: 'neutral',
        text: t.badgeUnknown,
      });
      assert.ok(visible(source).includes(t.unknownLine), `${where}: line`);
      assert.doesNotMatch(
        markup,
        /<a\b[^>]*href="http/,
        `${where}: no external link`,
      );
      assert.doesNotMatch(markup, /<time\b/, `${where}: no date`);
      assert.ok(
        !hasClass(markup, 'assessment-evidence'),
        `${where}: no source`,
      );
      assert.ok(!visible(markup).includes(sourceName), where);
      for (const name of [
        'assessment-record',
        'assessment-alternative',
        'assessment-open',
      ])
        assert.ok(!hasClass(markup, name), `${where}: no .${name}`);
    }
  }
});

test('AC15: a locked stage shows the lock note above the grid, keeps its links and hides the preview', async () => {
  for (const locale of locales) {
    for (const key of ['reactjs', 'git', 'command-line']) {
      const where = `${locale} ${key}`;
      const markup = await html(key, locale);
      const note = byClass(markup, 'assessment-locked');
      assert.match(note, /^<p\b/, `${where}: <p>`);
      assert.match(openTag(note), /role="note"/, `${where}: role note`);
      assert.doesNotMatch(
        openTag(note),
        /tabindex/i,
        `${where}: not focusable`,
      );
      assert.equal(visible(note), copy[locale].locked, where);
      assert.ok(
        classAt(markup, 'assessment-locked') <
          classAt(markup, 'assessment-grid'),
        `${where}: above the grid`,
      );
      assert.ok(!markup.includes(preview), `${where}: no preview`);
    }
    const react = await html('reactjs', locale);
    const hrefs = links(react).map((link) => link.href);
    assert.ok(hrefs.includes(reactQuizUrl), `${locale}: the test link stays`);
    assert.ok(hrefs.includes(sourceUrl), `${locale}: the source link stays`);
    for (const key of ['html', 'css', 'javascript'])
      assert.ok(
        !hasClass(await html(key, locale), 'assessment-locked'),
        `${locale} ${key}: no lock note when not locked`,
      );
  }
});

// --- AC 16, 17, 18: honesty and links ----------------------------------------------

const everyPage = async () => {
  const pages: [string, Locale, string][] = [];
  for (const locale of locales) {
    for (const { key } of stages)
      pages.push([key, locale, await html(key, locale)]);
    pages.push(['not found', locale, await html('python', locale)]);
    for (const [where, respond, signedIn] of failureStates)
      pages.push([
        where,
        locale,
        (await page('html', locale, respond, signedIn)).result,
      ]);
  }
  return pages;
};

test('AC16: no chip, heading or link claims verified, passed or completed, and no number but the date is shown', async () => {
  const banned = /verified|موثّق|موثق|passed|ناجح|completed|مكتمل/i;
  for (const [key, locale, markup] of await everyPage()) {
    const where = `${locale} ${key}`;
    for (const badge of badges(markup))
      assert.doesNotMatch(badge.text, banned, `${where}: chip ${badge.text}`);
    for (const heading of headings(markup))
      assert.doesNotMatch(heading, banned, `${where}: ${heading}`);
    for (const link of links(markup))
      assert.doesNotMatch(link.all, banned, `${where}: link ${link.all}`);
    // Outside the record banner, which negates it, nothing says verified.
    const rest = without(markup, /<div class="ui-banner ui-tone-info"/);
    assert.doesNotMatch(visible(rest), /verified|موثّق|موثقة/i, where);
    const text = visible(without(markup, /<time\b/));
    assert.doesNotMatch(text, /[0-9٠-٩۰-۹]/, `${where}: no number`);
    assert.doesNotMatch(text, /%|٪/, `${where}: no percentage`);
    assert.doesNotMatch(text, /\b(absent|unknown)\b/i, `${where}: no raw code`);
    assert.doesNotMatch(markup, />\s*(available|absent|unknown)\s*</i, where);
    assert.ok(!markup.includes(versionLabel), `${where}: no version label`);
    assert.ok(!markup.includes(preview), `${where}: no preview`);
    assert.doesNotMatch(markup, /data-state=/, `${where}: no raw state`);
  }
});

test('AC17: every external address comes from the API; no elzero.org, credential field, question or iframe', async () => {
  const fromApi = new Set([quizUrl, reactQuizUrl, sourceUrl]);
  for (const [key, locale, markup] of await everyPage()) {
    const where = `${locale} ${key}`;
    assert.doesNotMatch(markup, /elzero\.org/i, `${where}: no elzero.org`);
    assert.doesNotMatch(markup, /<iframe\b/, `${where}: no iframe`);
    assert.doesNotMatch(
      markup,
      /<input\b|<textarea\b|<select\b|<form\b|<button\b/,
    );
    assert.doesNotMatch(
      markup,
      /type="(password|email)"|autocomplete=/i,
      where,
    );
    for (const link of links(markup))
      if (!link.href.startsWith('/'))
        assert.ok(
          fromApi.has(link.href),
          `${where}: ${link.href} is from the API`,
        );
    const addresses =
      visible(markup).match(/[\w.-]+\.(org|com|net|io)\b\S*/g) ?? [];
    for (const shown of addresses)
      assert.ok(
        [...fromApi].some((url) => url.includes(shown)),
        `${where}: ${shown} comes from the API`,
      );
  }
});

test('AC18: external links open a new tab with rel and a hidden hint; internal links stay in the tab', async () => {
  for (const [key, locale, markup] of await everyPage()) {
    const where = `${locale} ${key}`;
    for (const link of links(markup)) {
      if (link.href.startsWith('/')) {
        assert.equal(
          attr(link.attrs, 'target'),
          undefined,
          `${where}: ${link.href}`,
        );
        continue;
      }
      assert.match(link.href, /^https:\/\//, `${where}: ${link.href}`);
      assert.equal(
        attr(link.attrs, 'target'),
        '_blank',
        `${where}: ${link.href}`,
      );
      assert.equal(attr(link.attrs, 'rel'), 'noopener noreferrer');
      const hint = link.inner.match(hidden);
      assert.ok(hint, `${where}: ${link.href} has a visually hidden hint`);
      assert.equal(
        textOf(outer(link.inner, hint.index!)),
        copy[locale].newTab,
        `${where}: hint text`,
      );
    }
  }
  const view = readIf(`${DIR}assessment-view.tsx`);
  assert.ok(view, 'assessment-view.tsx exists');
  assert.match(
    view,
    /import Link from 'next\/link'/,
    'internal links use next/link',
  );
  assert.match(view, /export function AssessmentView\b/);
});

// --- AC 21, 22: language, keyboard, headings -------------------------------------------

test('AC21: the Arabic page has no English outside the API values in <bdi>', async () => {
  for (const key of ['html', 'css', 'javascript', 'reactjs', 'python']) {
    const markup = await html(key, 'ar');
    const text = visible(without(without(markup, /<bdi\b/), /<time\b/));
    assert.doesNotMatch(
      text,
      /[A-Za-z]/,
      `ar ${key}: ${text.match(/[A-Za-z]+/)?.[0]}`,
    );
  }
  for (const [where, respond, signedIn] of failureStates) {
    const { result } = await page('html', 'ar', respond, signedIn);
    assert.doesNotMatch(visible(result), /[A-Za-z]/, `ar ${where}`);
  }
});

test('AC22: links come in Tab order back, source, test, second card; one h1, an h2 per card; icons hidden', async () => {
  const order: [string, string[]][] = [
    ['html', ['/roadmap/html', sourceUrl, quizUrl]],
    ['css', ['/roadmap/css', sourceUrl, '/roadmap/css']],
    ['javascript', ['/roadmap/javascript']],
    ['reactjs', ['/roadmap/reactjs', sourceUrl, reactQuizUrl]],
  ];
  for (const locale of locales) {
    const t = copy[locale];
    for (const [key, hrefs] of order) {
      const where = `${locale} ${key}`;
      const markup = await html(key, locale);
      assert.deepEqual(
        links(markup).map((link) => link.href),
        hrefs,
        where,
      );
      assert.doesNotMatch(
        markup,
        /tabindex="[1-9]/,
        `${where}: no positive tabindex`,
      );
      const quiz = stages.find((entry) => entry.key === key)!.quiz.state;
      const second =
        quiz === 'available'
          ? [`h2 ${t.recordTitle}`]
          : quiz === 'absent'
            ? [`h2 ${t.altTitle}`]
            : [];
      assert.deepEqual(
        headings(markup),
        [
          `h1 ${t.title(titleOf(key, locale))}`,
          `h2 ${t.sourceTitle}`,
          ...second,
        ],
        where,
      );
      for (const icon of svgs(markup))
        assert.match(icon.attrs, /aria-hidden="true"/, `${where}: icon hidden`);
      assert.doesNotMatch(markup, /[↗↖]/, `${where}: no arrow glyph`);
    }
  }
});

// --- AC 20, 21, 22: stylesheet ------------------------------------------------------

// The stylesheet reader of placement-view.test.ts, which also reads
// @container blocks like @media (the main area's width stands in for the
// viewport's).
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
      const block = prelude.match(
        /^@(media|container)\b\s*(?:[\w-]+\s+)?(.*)$/,
      );
      if (block) {
        const query = block[2]!.trim();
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
const toPx = (length: string) => {
  const match = length.match(/^([\d.]+)(px|rem|em)$/);
  return match ? Number(match[1]) * (match[2] === 'px' ? 1 : 16) : null;
};
const applies = (media: string | null, width: number) => {
  if (!media) return true;
  if (/prefers-reduced-motion|print/.test(media)) return false;
  const features = [...media.matchAll(/\(([^)]+)\)/g)].map((m) => m[1]!);
  return features.every((feature) => {
    const [name, size] = feature.split(':').map((part) => part.trim());
    const limit = toPx(size ?? '');
    if (limit === null) return false;
    if (name === 'min-width') return width >= limit;
    if (name === 'max-width') return width <= limit;
    return false;
  });
};
const stylesheet = read('./styles.css');
const rules = parseCss(stylesheet);
function value(selector: string, prop: string, width: number) {
  let found: string | undefined;
  for (const rule of rules)
    if (rule.selectors.includes(selector) && applies(rule.media, width))
      for (const [name, val] of rule.decls) if (name === prop) found = val;
  return found;
}
function valueWhere(test: RegExp, prop: string, width: number) {
  let found: string | undefined;
  for (const rule of rules)
    if (rule.selectors.some((s) => test.test(s)) && applies(rule.media, width))
      for (const [name, val] of rule.decls) if (name === prop) found = val;
  return found;
}
const squash = (text: string | undefined) => text?.replace(/\s+/g, '');
const twoEqual = new Set([
  '1fr1fr',
  'repeat(2,1fr)',
  'repeat(2,minmax(0,1fr))',
  'minmax(0,1fr)minmax(0,1fr)',
]);
const sectionMark = /\/\*[^*]*Assessment \(#83c\)/;
const assessmentRules = rules.filter((rule) =>
  rule.selectors.some((selector) => /\.assessment-/.test(selector)),
);

test('AC21: one "Assessment (#83c)" section with tokens and logical properties only', () => {
  assert.match(stylesheet, sectionMark);
  const at = stylesheet.search(sectionMark);
  for (const rule of parseCss(stylesheet.slice(0, at)))
    assert.ok(
      !rule.selectors.some((s) => /\.assessment-/.test(s)),
      `${rule.selectors.join(', ')} is before the section`,
    );
  assert.ok(assessmentRules.length >= 5, 'assessment rules found');
  for (const rule of assessmentRules) {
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
          /\b(white|black|red|gray|grey|blue|green|purple|violet)\b/,
          where,
        );
      assert.doesNotMatch(prop!, /^--/, `${where}: no new tokens`);
      assert.doesNotMatch(
        prop!,
        /^(?:(?:margin|padding|border|inset)-(?:left|right)\b|(?:left|right)$)/,
        `${where}: logical properties`,
      );
      if (/^(text-align|float|clear)$/.test(prop!))
        assert.doesNotMatch(val!, /\b(left|right)\b/, where);
      assert.doesNotMatch(
        prop!,
        /^(transition|animation)/,
        `${where}: no motion`,
      );
      if (prop === 'outline' || prop === 'outline-style')
        assert.doesNotMatch(
          val!,
          /^(none|0)$/,
          `${where}: keeps the focus ring`,
        );
    }
  }
});

test('AC20: two equal cards side by side on desktop, one column on narrow screens, and long values wrap', () => {
  assert.ok(
    twoEqual.has(
      squash(value('.assessment-grid', 'grid-template-columns', 1440)) ?? '',
    ),
    `1440px: ${value('.assessment-grid', 'grid-template-columns', 1440)}`,
  );
  assert.match(value('.assessment-grid', 'display', 1440) ?? '', /^grid$/);
  for (const width of [320, 600])
    assert.ok(
      !twoEqual.has(
        squash(value('.assessment-grid', 'grid-template-columns', width)) ?? '',
      ),
      `${width}px is one column`,
    );
  const gap =
    value('.assessment-grid', 'gap', 1440) ??
    value('.assessment-grid', 'column-gap', 1440);
  assert.ok(gap, 'a grid gap');
  const gapPx = toPx(gap.split(' ').pop()!);
  if (gapPx !== null) assert.ok(gapPx >= 16 && gapPx <= 20, `gap ${gap}`);
  assert.equal(
    valueWhere(/\.assessment-evidence\b/, 'overflow-wrap', 320),
    'anywhere',
    'the evidence line wraps',
  );
  assert.equal(
    valueWhere(/\.assessment-(reference|address)\b/, 'overflow-wrap', 320),
    'anywhere',
    'the test address wraps',
  );
  const tall =
    valueWhere(/\.assessment-open\b/, 'min-block-size', 1440) ??
    valueWhere(/\.assessment-open\b/, 'min-height', 1440);
  assert.ok(tall, 'the open link has a minimum height');
  const tallPx = toPx(tall);
  assert.ok(tallPx !== null && tallPx >= 44, `min height ${tall} >= 44px`);
});
