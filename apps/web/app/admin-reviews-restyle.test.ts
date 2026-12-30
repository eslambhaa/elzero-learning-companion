import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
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
import {
  adminMeResponseSchema,
  gradingQueueResponseSchema,
  reviewerWorkSchema,
} from '@elzero/shared';
import { adminReviewsRestyle, fileText } from './test-pins';

// #86b: the reviewer-only grading queue /admin/reviews and the review page
// /admin/reviews/[id], restyled to the 86a card language and the Figma
// "Manual Review Queue" table. Spec: .abdy/jobs/86b/spec.md.
// Behaviour does not change; these tests pin the new markup (header, cards
// with an icon head, filled row actions, back links, loading card), the long
// date style and the appended 86b CSS section, and they pin, as guard rails,
// the reviewer check, the refusal mapping, the reads, every handler, ref and
// live region of both views, the confirmation dialog and the server side.
// admin-reviews.test.ts (37b) keeps pinning the views' behaviour, unedited.
// Contract (beyond the spec text):
// - The pages are rendered whole: getPreferences() and the Supabase session
//   are stubbed, and fetch answers /v1/admin/me, /v1/review-queue and
//   /v1/review-queue/reviews/:id, so the reviewer check is read from the
//   real page.
// - Cards are the shared `Card` (a <section class="ui-card …">), labelled by
//   their h2 through aria-labelledby. Icons are recognised by their SVG
//   drawing, compared with AppIcon's own render of that name.
// - Attributes are read in any order and case-insensitively.
// - "Unchanged" code is pinned by sha256 slices of the 132ef89 sources, cut
//   at markers outside the parts the spec allows to change.
// Modules are loaded lazily, so a broken module fails only its own tests.

// --- Harness -----------------------------------------------------------------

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

type Locale = 'en' | 'ar';
const locales = ['en', 'ar'] as const;
const state: { locale: Locale; signedIn: boolean } = {
  locale: 'en',
  signedIn: true,
};
const sessionValue = 'session-value-86b';
const cache = createRequire(import.meta.url).cache;
const stub = (path: string, exports: Record<string, unknown>) => {
  const filename = fileURLToPath(new URL(path, import.meta.url));
  cache[filename] = {
    id: filename,
    filename,
    loaded: true,
    exports,
  } as never;
};
stub('./supabase-server.ts', {
  createSupabaseServerClient: async () => ({
    auth: {
      getSession: async () => ({
        data: {
          session: state.signedIn ? { access_token: sessionValue } : null,
        },
      }),
      getUser: async () => ({
        data: { user: state.signedIn ? { id: 'u' } : null },
        error: null,
      }),
    },
  }),
  getSignedIn: async () => state.signedIn,
  getSignedInUserId: async () => null,
});
stub('./server-preferences.ts', {
  getPreferences: async () => ({
    locale: state.locale,
    theme: 'light',
    motion: 'full',
  }),
});

type Mod = Record<string, unknown>;
const load = (path: string) => import(path) as Promise<Mod>;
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
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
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
// with renderToStaticMarkup. Client components are left to React.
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
const read = (path: string) => {
  const url = new URL(path, import.meta.url);
  assert.ok(existsSync(url), `${path} exists`);
  return readFileSync(url, 'utf8');
};
const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const sha = (text: string) => createHash('sha256').update(text).digest('hex');

/** The whole element that opens at `start`, nested same-name tags included. */
function outer(html: string, start: number): string {
  const tag = html.slice(start).match(/^<([a-zA-Z][\w-]*)/)?.[1];
  assert.ok(tag, 'no element at index');
  const re = new RegExp(`<${tag}\\b[^>]*>|</${tag}>`, 'gi');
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
    `<[a-zA-Z][\\w-]*\\b[^>]*\\bclass="(?:[^"]*\\s)?${escapeRe(name)}(?:\\s[^"]*)?"`,
    'gi',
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
  html.search(new RegExp(classRe(name).source, 'i'));
/** The whole opening tag of an element (`html` starts with it). */
const tagOf = (element: string) => element.match(/^<[^>]*>/)?.[0] ?? '';
const tagName = (element: string) =>
  element.match(/^<([a-zA-Z][\w-]*)/)?.[1]?.toLowerCase();
const attr = (attrs: string, name: string) =>
  attrs.match(new RegExp(`\\s${escapeRe(name)}="([^"]*)"`, 'i'))?.[1];
const classesOf = (tag: string) => (attr(tag, 'class') ?? '').split(/\s+/);
const links = (html: string) =>
  [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)].map((m) => ({
    attrs: m[1]!,
    href: attr(m[1]!, 'href'),
    cls: attr(m[1]!, 'class') ?? '',
    inner: m[2]!,
    text: textOf(m[2]!),
  }));
const buttons = (html: string) =>
  [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)].map((m) => ({
    attrs: m[1]!,
    cls: attr(m[1]!, 'class') ?? '',
    type: attr(m[1]!, 'type'),
    disabled: /\sdisabled(?:=""|\s|$)/i.test(` ${m[1]!} `),
    text: textOf(m[2]!),
  }));
const tags = (html: string, name: string) =>
  [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, 'gi'))].map((m) => m[0]);
const headings = (html: string) =>
  [...html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)].map((m) =>
    Number(m[1]),
  );
/** The h2 whose id is `id`: its opening tag and inner HTML. */
function h2ById(html: string, id: string | undefined) {
  assert.ok(id, 'an aria-labelledby id');
  const m = new RegExp(
    `<h2\\b[^>]*\\sid="${escapeRe(id)}"[^>]*>([\\s\\S]*?)</h2>`,
    'i',
  ).exec(html);
  assert.ok(m, `an h2 with id ${id}`);
  return { at: m.index, inner: m[1]!, whole: m[0] };
}
const alerts = (html: string) =>
  [...html.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/gi)]
    .filter((m) => attr(m[1]!, 'role') === 'alert')
    .map((m) => ({ attrs: m[1]!, inner: m[2]!, text: textOf(m[2]!) }));
/** The dialog subtree, which the spec leaves untouched, removed. */
const withoutDialog = (html: string) => {
  const at = html.search(/<dialog\b/i);
  return at < 0 ? html : html.replace(outer(html, at), '');
};

// Icons: an SVG is matched by its drawing.
const svgs = (html: string) =>
  [...html.matchAll(/<svg\b([^>]*)>([\s\S]*?)<\/svg>/gi)].map((m) => ({
    at: m.index,
    attrs: m[1]!,
    drawing: m[2]!.replace(/ui-icon-[\w-]+/g, 'mask'),
  }));
async function iconDrawing(name: string) {
  const { AppIcon } = (await load('@elzero/ui')) as {
    AppIcon: (props: { name: string }) => ReactElement;
  };
  const drawing = svgs(wrap(createElement(AppIcon, { name })))[0]?.drawing;
  assert.ok(drawing, `AppIcon ${name} renders an svg`);
  return drawing;
}
const allIconsHidden = (html: string) =>
  svgs(html).every((svg) => /\saria-hidden="true"/i.test(` ${svg.attrs}`));

// --- Fixtures ----------------------------------------------------------------

const reviewNone = '6f1c2a4e-8b0d-4c3e-9a1f-2b3c4d5e6f70';
const reviewSelf = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const reviewOther = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const jobId = '0b1c2d3e-4f50-4617-8899-aabbccddeeff';
const reviewerId = 'e7d8c9b0-a1f2-4e3d-8c5b-a60718293b4c';
const originalId = 'c3b4a596-8d7e-4f1a-9b2c-d3e4f5a6b7c8';
const githubUrl =
  'https://github.com/example-org/a-very-long-repository-name-that-must-wrap-anywhere';
const pastDue = '2020-03-01T10:00:00.000Z';
const futureDue = '2099-03-01T10:00:00.000Z';
const longTitle = `${'Responsive landing page with a contact form '.repeat(3)}`
  .slice(0, 100)
  .trim();
const feedbackText =
  'Clear structure.\nThe form needs labels.\n\nThe nav is not keyboard reachable.';
type Json = Record<string, unknown>;
const landing = {
  key: 'html.landing',
  titleAr: 'صفحة الهبوط',
  titleEn: 'Landing page',
};
const queueReview = (
  id: string,
  reason: string,
  reviewState: string,
  dueAt: string,
  claim: string,
  assignment: Json,
) => ({
  id,
  reason,
  state: reviewState,
  dueAt,
  createdAt: '2026-12-10T08:00:00.000Z',
  claim,
  assignment,
});
type Queue = {
  reviews: Json[];
  reviewsMore: boolean;
  checks: Json[];
  checksMore: boolean;
};
const fullQueue = (more: Partial<Queue> = {}): Queue => ({
  reviews: [
    queueReview(reviewNone, 'check_failed', 'review_needed', pastDue, 'none', {
      key: 'html.landing',
      titleAr: longTitle,
      titleEn: longTitle,
    }),
    queueReview(reviewSelf, 'project_submission', 'audit', futureDue, 'self', {
      key: 'css.grid',
      titleAr: null,
      titleEn: 'Grid layout',
    }),
    queueReview(reviewOther, 'appeal', 'review_needed', futureDue, 'other', {
      key: 'js.async-patterns-with-a-very-long-assignment-key-that-wraps',
      titleAr: null,
      titleEn: null,
    }),
  ],
  reviewsMore: false,
  checks: [
    {
      jobId,
      waitingSince: '2026-12-11T09:00:00.000Z',
      attemptCount: 3,
      assignment: {
        key: 'html.form',
        titleAr: 'نموذج التواصل',
        titleEn: 'Contact form',
      },
    },
  ],
  checksMore: false,
  ...more,
});
const emptyQueue: Queue = {
  reviews: [],
  reviewsMore: false,
  checks: [],
  checksMore: false,
};
const rubric = [
  { key: 'correctness', maxPoints: 40, position: 1 },
  { key: 'structure_semantics', maxPoints: 25, position: 2 },
  { key: 'styling_responsive', maxPoints: 20, position: 3 },
  { key: 'code_quality', maxPoints: 15, position: 4 },
];
const saved = {
  correctness: 35,
  structure_semantics: 20,
  styling_responsive: 15,
  code_quality: 10,
};
const criteria = [
  { id: 'has-title', label: 'The page has a title', passed: false },
  { id: 'has-h1', label: 'The page has an h1', passed: true },
];
const work = (over: Json = {}, rest: Json = {}) => ({
  review: {
    id: reviewNone,
    reason: 'check_failed',
    state: 'review_needed',
    dueAt: pastDue,
    createdAt: '2026-12-10T08:00:00.000Z',
    originalReviewId: null,
    reviewerId,
    scores: null,
    feedback: null,
    total: null,
    verdict: null,
    finalizedAt: null,
    ...over,
  },
  assignment: {
    ...landing,
    githubUrl,
    submittedAt: '2026-12-09T08:00:00.000Z',
  },
  rubric,
  passThreshold: 70,
  check: { attemptCount: 3, criteria },
  ...rest,
});
const claimedWork = () => work();
const scoredWork = () =>
  work({ state: 'audit', scores: saved, feedback: feedbackText });
const appealWork = () =>
  work({ reason: 'appeal', originalReviewId: originalId }, { check: null });
const noCriteriaWork = () =>
  work({}, { check: { attemptCount: 2, criteria: [] } });
const finalizedWork = () =>
  work({
    state: 'finalized',
    scores: saved,
    feedback: feedbackText,
    total: 80,
    verdict: 'pass',
    finalizedAt: '2026-12-12T11:30:00.000Z',
  });
type AllRoles = Record<
  'admin' | 'editor' | 'publisher' | 'reviewer' | 'moderator',
  boolean
>;
const rolesOf = (reviewer: boolean): { roles: AllRoles } => ({
  roles: {
    admin: false,
    editor: false,
    publisher: false,
    reviewer,
    moderator: false,
  },
});
const eyebrow = { en: 'Admin workspace', ar: 'مساحة الإدارة' };

type ReviewsCopy = Record<string, unknown> & {
  title: string;
  intro: string;
  loading: string;
  back: string;
  utc: string;
  signIn: string;
  refusal: Record<string, string>;
  errors: Record<string, string>;
  states: Record<string, string>;
  queue: Record<string, string>;
  review: Record<string, unknown> & {
    title: string;
    scoresTitle: string;
    github: string;
    save: string;
    finalize: string;
  };
};
async function copy(locale: Locale): Promise<ReviewsCopy> {
  const { adminReviewsCopy } = await load('./admin/reviews-copy');
  assert.ok(adminReviewsCopy, 'adminReviewsCopy');
  return (adminReviewsCopy as Record<Locale, ReviewsCopy>)[locale];
}

// --- Fetch stub (the page reads) ---------------------------------------------

type Problem = { problem: { status: number; code: string } };
type Answer = number | Problem | object;
const problem = (status: number, code: string): Problem => ({
  problem: { status, code },
});
type Api = {
  /** The /v1/admin/me body, or an HTTP status / problem to fail with. */
  me: Answer;
  /** The /v1/review-queue body, or a status / problem. */
  queue?: Answer;
  /** The /v1/review-queue/reviews/:id body, or a status / problem. */
  work?: Answer;
  /** The /v1/placement-reviews body (issue 117); an empty list if unset. */
  placement?: Answer;
  signedOut?: boolean;
};
type Call = { url: string; method: string };
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const answer = (value: Answer | undefined) =>
  value === undefined
    ? json(404, { code: 'not_found', message: 'x', requestId: 'r' })
    : typeof value === 'number'
      ? json(value, { code: 'error', message: 'x', requestId: 'r' })
      : 'problem' in value
        ? json(value.problem.status, {
            code: value.problem.code,
            message: 'x',
            requestId: 'r',
          })
        : json(200, value);
const realFetch = globalThis.fetch;
async function renderDefault(path: string, props: unknown = {}) {
  const mod = await load(path);
  assert.equal(typeof mod.default, 'function', `${path} default export`);
  const element = await (mod.default as (p: unknown) => Promise<ReactNode>)(
    props,
  );
  return wrap(await expand(element));
}
const queuePath = './admin/reviews/page';
const reviewPagePath = './admin/reviews/[id]/page';
async function renderWith(
  locale: Locale,
  api: Api,
  path: string,
  props: unknown = {},
) {
  state.locale = locale;
  state.signedIn = !api.signedOut;
  const calls: Call[] = [];
  globalThis.fetch = (async (url: string | URL, init: RequestInit = {}) => {
    calls.push({
      url: String(url),
      method: (init.method ?? 'GET').toUpperCase(),
    });
    const pathname = new URL(String(url)).pathname;
    if (pathname === '/v1/admin/me') return answer(api.me);
    if (pathname === '/v1/review-queue') return answer(api.queue);
    if (pathname.startsWith('/v1/review-queue/reviews/'))
      return answer(api.work);
    if (pathname === '/v1/placement-reviews')
      return answer(api.placement ?? { reviews: [] });
    return json(404, { code: 'not_found', message: 'x', requestId: 'r' });
  }) as typeof fetch;
  process.env.NEXT_PUBLIC_API_URL = 'http://api.test';
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://supabase.test';
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'publishable-test';
  try {
    const html = await renderDefault(path, props);
    return { html, calls };
  } finally {
    globalThis.fetch = realFetch;
    state.signedIn = true;
  }
}
const renderQueue = (locale: Locale, api: Api) =>
  renderWith(locale, api, queuePath);
const queuePage = async (locale: Locale, api: Api) =>
  (await renderQueue(locale, api)).html;
const renderReview = (locale: Locale, api: Api, id = reviewNone) =>
  renderWith(locale, api, reviewPagePath, { params: Promise.resolve({ id }) });
const reviewPage = async (locale: Locale, api: Api, id = reviewNone) =>
  (await renderReview(locale, api, id)).html;
const callsOf = (calls: Call[]) =>
  calls.map((c) => `${c.method} ${new URL(c.url).pathname}`).sort();
async function renderLoading(locale: Locale, path: string) {
  state.locale = locale;
  return renderDefault(path);
}
const reviewer = rolesOf(true);
const notReviewer = rolesOf(false);
const queueApi = (queue: Answer, me: Answer = reviewer): Api => ({
  me,
  queue,
});
const workApi = (value: Answer, me: Answer = reviewer): Api => ({
  me,
  work: value,
});

type PageState = {
  name: string;
  kind: 'queue' | 'review' | 'loading';
  api?: Api;
  id?: string;
};
const queueStates: PageState[] = [
  { name: 'queue with rows', kind: 'queue', api: queueApi(fullQueue()) },
  { name: 'queue empty', kind: 'queue', api: queueApi(emptyQueue) },
  {
    name: 'queue first 100',
    kind: 'queue',
    api: queueApi(fullQueue({ reviewsMore: true, checksMore: true })),
  },
  { name: 'queue failed', kind: 'queue', api: queueApi(500) },
  {
    name: 'queue not a reviewer',
    kind: 'queue',
    api: queueApi(problem(403, 'review_forbidden'), notReviewer),
  },
  {
    name: 'queue me forbidden',
    kind: 'queue',
    api: queueApi(problem(403, 'review_forbidden'), 403),
  },
  {
    name: 'queue signed out',
    kind: 'queue',
    api: { ...queueApi(fullQueue()), signedOut: true },
  },
  {
    name: 'queue me unavailable',
    kind: 'queue',
    api: queueApi(fullQueue(), 500),
  },
];
const reviewStates: PageState[] = [
  { name: 'review claimed', kind: 'review', api: workApi(claimedWork()) },
  { name: 'review scored', kind: 'review', api: workApi(scoredWork()) },
  { name: 'review appeal', kind: 'review', api: workApi(appealWork()) },
  {
    name: 'review no criteria',
    kind: 'review',
    api: workApi(noCriteriaWork()),
  },
  { name: 'review finalized', kind: 'review', api: workApi(finalizedWork()) },
  {
    name: 'review forbidden',
    kind: 'review',
    api: workApi(problem(403, 'review_forbidden')),
  },
  {
    name: 'review not found',
    kind: 'review',
    api: workApi(problem(404, 'review_not_found')),
  },
  { name: 'review unavailable', kind: 'review', api: workApi(500) },
  {
    name: 'review invalid id',
    kind: 'review',
    api: workApi(claimedWork()),
    id: 'not-a-uuid',
  },
  {
    name: 'review not a reviewer',
    kind: 'review',
    api: workApi(problem(403, 'review_forbidden'), notReviewer),
  },
  {
    name: 'review signed out',
    kind: 'review',
    api: { ...workApi(claimedWork()), signedOut: true },
  },
  {
    name: 'review me unavailable',
    kind: 'review',
    api: workApi(claimedWork(), 500),
  },
];
const loadingPaths = [
  './admin/reviews/loading',
  './admin/reviews/[id]/loading',
] as const;

/** Every page state named in the spec, as whole pages, plus both loadings. */
async function everyState() {
  const out: { name: string; locale: Locale; html: string; kind: string }[] =
    [];
  for (const locale of locales) {
    for (const s of queueStates)
      out.push({
        name: s.name,
        kind: s.kind,
        locale,
        html: await queuePage(locale, s.api!),
      });
    for (const s of reviewStates)
      out.push({
        name: s.name,
        kind: s.kind,
        locale,
        html: await reviewPage(locale, s.api!, s.id),
      });
    for (const path of loadingPaths)
      out.push({
        name: `loading ${path}`,
        kind: 'loading',
        locale,
        html: await renderLoading(locale, path),
      });
  }
  return out;
}

test('fixtures: every me, queue and review body passes the shared schemas', () => {
  for (const me of [reviewer, notReviewer])
    assert.ok(adminMeResponseSchema.safeParse(me).success, 'me');
  for (const queue of [
    fullQueue(),
    emptyQueue,
    fullQueue({ reviewsMore: true, checksMore: true }),
  ])
    assert.ok(gradingQueueResponseSchema.safeParse(queue).success, 'queue');
  for (const value of [
    claimedWork(),
    scoredWork(),
    appealWork(),
    noCriteriaWork(),
    finalizedWork(),
  ])
    assert.ok(
      reviewerWorkSchema.safeParse(value).success,
      JSON.stringify(reviewerWorkSchema.safeParse(value).error?.issues),
    );
  assert.equal(longTitle.length <= 100 && longTitle.length >= 95, true);
});

// --- AC 1, 2: the pages keep their reads, reviewer check and refusal --------

/** The text from `from` to `to` (`to` excluded unless `inclusive`). */
function between(
  src: string,
  from: string,
  to: string | RegExp,
  inclusive = false,
) {
  const start = src.indexOf(from);
  assert.ok(start >= 0, `marker ${JSON.stringify(from.slice(0, 40))}`);
  assert.equal(
    src.indexOf(from, start + 1),
    -1,
    `marker ${JSON.stringify(from.slice(0, 40))} appears once`,
  );
  const rest = src.slice(start + from.length);
  const m =
    typeof to === 'string'
      ? { index: rest.indexOf(to), length: to.length }
      : (() => {
          const r = to.exec(rest);
          return r
            ? { index: r.index, length: r[0].length }
            : { index: -1, length: 0 };
        })();
  assert.ok(m.index >= 0, `end marker ${String(to).slice(0, 40)}`);
  return src.slice(
    start,
    start + from.length + m.index + (inclusive ? m.length : 0),
  );
}
type Piece = {
  path: string;
  from: string;
  to: string | RegExp;
  inclusive?: boolean;
  /** Undoes a change the spec allows before the digest is taken. */
  normal?: (text: string) => string;
  digest: string;
  what: string;
};
// 183d adds the waking gate right after the reads; the slice is compared
// without it (exactly one gate).
const withoutWaking = (text: string) => {
  const gate =
    /\n {2}const waking = await adminWaking\([^;]*\);\n {2}if \(waking\) return waking;/g;
  assert.equal(text.match(gate)?.length, 1, 'the 183d waking gate, once');
  return text.replace(gate, '');
};
const queueView = './admin/reviews/queue-view.tsx';
const reviewView = './admin/reviews/[id]/review-view.tsx';
const queuePageSrc = './admin/reviews/page.tsx';
const reviewPageSrc = './admin/reviews/[id]/page.tsx';
// sha256 of each slice on abdy/86 (132ef89).
const pieces: Piece[] = [
  {
    what: 'queue page: metadata, the one Promise.all, the reviewer check',
    path: queuePageSrc,
    from: 'export async function generateMetadata()',
    to: 'const reviewer = me.ok && me.data.roles.reviewer;',
    normal: withoutWaking,
    inclusive: true,
    digest: adminReviewsRestyle.pieces[0],
  },
  {
    what: 'queue page: sub-nav, refusal mapping and next, the view and its props',
    path: queuePageSrc,
    from: '{me.ok && (',
    to: /\n {4}<\/div>\n {2}\);\n\}\n?$/,
    digest: adminReviewsRestyle.pieces[1],
  },
  {
    what: 'review page: reviewPath, metadata, params, the one Promise.all, the reviewer check',
    path: reviewPageSrc,
    from: 'const reviewPath =',
    to: 'const reviewer = me.ok && me.data.roles.reviewer;',
    normal: withoutWaking,
    inclusive: true,
    digest: adminReviewsRestyle.pieces[2],
  },
  {
    what: 'review page: sub-nav, refusal mapping and next, the view and its props',
    path: reviewPageSrc,
    from: '{me.ok && (',
    to: /\n {4}<\/div>\n {2}\);\n\}\n?$/,
    digest: adminReviewsRestyle.pieces[3],
  },
  {
    what: 'queue view: exported action types',
    path: queueView,
    from: 'export type QueueActionResult',
    to: 'const formatters',
    digest: adminReviewsRestyle.pieces[4],
  },
  {
    what: 'queue view: AssignmentName, ShortId and Time',
    path: queueView,
    from: '// The assignment title in the UI language',
    to: '// /admin/reviews (#37, 37b)',
    digest: adminReviewsRestyle.pieces[5],
  },
  {
    what: 'queue view: props, state, refs, focus effect, failed-queue alert and run()',
    path: queueView,
    from: 'export function ReviewQueueView({',
    to: 'const reviewAction = ',
    digest: adminReviewsRestyle.pieces[6],
  },
  {
    what: 'queue view: the claim branches and the check row (variant aside)',
    path: queueView,
    from: 'const reviewAction = ',
    to: '\n  return (\n',
    normal: (text) => text.replaceAll('variant="filled"', 'variant="tonal"'),
    digest: adminReviewsRestyle.pieces[7],
  },
  {
    what: 'queue view: the result line',
    path: queueView,
    from: 'ref={resultRef}',
    to: '</p>',
    inclusive: true,
    digest: adminReviewsRestyle.pieces[8],
  },
  {
    what: 'queue view: the reviews table, empty text and "first 100" note',
    path: queueView,
    from: '{queue.reviews.length === 0 ? (',
    to: '{queue.reviewsMore && <p className="hint">{q.more}</p>}',
    inclusive: true,
    digest: adminReviewsRestyle.pieces[9],
  },
  {
    what: 'queue view: the checks table, empty text and "first 100" note',
    path: queueView,
    from: '{queue.checks.length === 0 ? (',
    to: '{queue.checksMore && <p className="hint">{q.more}</p>}',
    inclusive: true,
    digest: adminReviewsRestyle.pieces[10],
  },
  {
    what: 'review view: action types, helpers and CriterionName',
    path: reviewView,
    from: 'export type ReviewActionResult',
    to: 'export function ReviewWorkView({',
    digest: adminReviewsRestyle.pieces[11],
  },
  {
    what: 'review view: props, state, refs and effects',
    path: reviewView,
    from: 'export function ReviewWorkView({',
    to: 'const times = new Intl.DateTimeFormat(',
    digest: adminReviewsRestyle.pieces[12],
  },
  {
    what: 'review view: the time element',
    path: reviewView,
    from: 'const time = (value: string) => (',
    to: 'if (!work || !review)',
    digest: adminReviewsRestyle.pieces[13],
  },
  {
    what: 'review view: computed values and every handler',
    path: reviewView,
    from: 'const rubric = [...work.rubric]',
    to: 'const header = (',
    digest: adminReviewsRestyle.pieces[14],
  },
  {
    what: 'review view: the facts, GitHub link, appeal and check notes',
    path: reviewView,
    from: '<dl className="admin-facts admin-review-facts">',
    to: /\n {4}<\//,
    digest: adminReviewsRestyle.pieces[15],
  },
  {
    what: 'review view: the status line and the error alert',
    path: reviewView,
    from: '// The status line is always rendered',
    to: 'if (finalized)',
    digest: adminReviewsRestyle.pieces[16],
  },
  {
    what: 'review view: the finalized table and facts',
    path: reviewView,
    from: '<div className="admin-table-wrap">',
    to: '</dl>',
    inclusive: true,
    digest: adminReviewsRestyle.pieces[17],
  },
  {
    what: 'review view: the field ids',
    path: reviewView,
    from: 'const feedbackHintId',
    to: '\n  return (\n',
    digest: adminReviewsRestyle.pieces[18],
  },
  {
    what: 'review view: the score form',
    path: reviewView,
    from: '<form',
    to: '</form>',
    inclusive: true,
    digest: adminReviewsRestyle.pieces[19],
  },
  {
    what: 'review view: the ModalDialog subtree',
    path: reviewView,
    from: '<ModalDialog',
    to: '</ModalDialog>',
    inclusive: true,
    digest: adminReviewsRestyle.pieces[20],
  },
];

test('AC1-AC4: the reads, reviewer check, refusal mapping, view props and every handler, ref, live region, form and dialog are unchanged', () => {
  for (const piece of pieces) {
    const slice = between(
      read(piece.path),
      piece.from,
      piece.to,
      piece.inclusive,
    );
    assert.equal(
      sha((piece.normal ?? ((t: string) => t))(slice)),
      piece.digest,
      `${piece.path}: ${piece.what}`,
    );
  }
});

test('AC1/AC2: generateMetadata keeps the queue and review titles', async () => {
  for (const locale of locales) {
    state.locale = locale;
    const t = await copy(locale);
    const queue = (await load(queuePath)) as {
      generateMetadata: () => Promise<{ title: string }>;
    };
    assert.deepEqual(await queue.generateMetadata(), { title: t.title });
    const review = (await load(reviewPagePath)) as {
      generateMetadata: () => Promise<{ title: string }>;
    };
    assert.deepEqual(await review.generateMetadata(), {
      title: t.review.title,
    });
  }
});

test('AC1/AC2: the queue reads /v1/admin/me, /v1/review-queue and (issue 117) /v1/placement-reviews; the review reads /v1/admin/me and its review, and no review for a bad id', async () => {
  const q = await renderQueue('en', queueApi(fullQueue()));
  assert.deepEqual(callsOf(q.calls), [
    'GET /v1/admin/me',
    'GET /v1/placement-reviews',
    'GET /v1/review-queue',
  ]);
  const r = await renderReview('en', workApi(claimedWork()));
  assert.deepEqual(callsOf(r.calls), [
    'GET /v1/admin/me',
    `GET /v1/review-queue/reviews/${reviewNone}`,
  ]);
  const bad = await renderReview('en', workApi(claimedWork()), 'not-a-uuid');
  assert.deepEqual(callsOf(bad.calls), ['GET /v1/admin/me']);
  for (const call of [...q.calls, ...r.calls])
    assert.equal(call.method, 'GET', 'the pages only read');
});

test('AC1/AC30: a non-reviewer, a signed-out visitor and an unavailable /v1/admin/me get one refusal, with its link, and no card, table, button or form', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const cases: [string, string, string | null, string | undefined][] = [
      // [page, refusal key, link href, html]
      ['queue not a reviewer', 'forbidden', null, undefined],
      ['queue me forbidden', 'forbidden', null, undefined],
      [
        'queue signed out',
        'unauthenticated',
        '/login?next=%2Fadmin%2Freviews',
        undefined,
      ],
      ['queue me unavailable', 'unavailable', '', undefined],
      ['review not a reviewer', 'forbidden', null, undefined],
      [
        'review signed out',
        'unauthenticated',
        `/login?next=${encodeURIComponent(`/admin/reviews/${reviewNone}`)}`,
        undefined,
      ],
      ['review me unavailable', 'unavailable', '', undefined],
    ];
    for (const [name, key, href] of cases) {
      const s = [...queueStates, ...reviewStates].find((x) => x.name === name)!;
      const html =
        s.kind === 'queue'
          ? await queuePage(locale, s.api!)
          : await reviewPage(locale, s.api!, s.id);
      const what = `${locale} ${name}`;
      const list = alerts(html);
      assert.equal(list.length, 1, `${what}: one alert`);
      assert.ok(list[0]!.text.startsWith(t.refusal[key]!), `${what}: ${key}`);
      const alertLinks = links(list[0]!.inner);
      if (href === null) assert.equal(alertLinks.length, 0, `${what}: no link`);
      else
        assert.ok(
          alertLinks.some((a) => a.href === href),
          `${what}: ${href}`,
        );
      assert.equal(hasClass(html, 'admin-card'), false, `${what}: no card`);
      assert.doesNotMatch(
        html,
        /<table\b|<form\b/i,
        `${what}: no table or form`,
      );
      assert.equal(
        buttons(withoutDialog(html)).length,
        0,
        `${what}: no button`,
      );
      assert.equal(
        hasClass(html, 'admin-header-intro'),
        false,
        `${what}: no intro`,
      );
      assert.equal(
        textOf(html).includes(t.intro),
        false,
        `${what}: no intro text`,
      );
    }
    const invalid = await reviewPage(
      locale,
      { ...workApi(claimedWork(), notReviewer), signedOut: true },
      'not-a-uuid',
    );
    assert.ok(
      links(invalid).some((a) => a.href === '/login?next=%2Fadmin%2Freviews'),
      `${locale}: a bad id signs in back to the queue`,
    );
  }
});

test('AC1: a failed queue read shows one alert with the reload link, and no card, table or button', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const html = await queuePage(locale, queueApi(500));
    const list = alerts(html);
    assert.equal(list.length, 1);
    assert.ok(list[0]!.text.startsWith(t.errors.unavailable!));
    assert.ok(
      links(list[0]!.inner).some((a) => a.href === ''),
      'reload link',
    );
    assert.equal(hasClass(html, 'admin-card'), false);
    assert.doesNotMatch(html, /<table\b/i);
    assert.equal(buttons(html).length, 0);
    assert.ok(
      hasClass(html, 'admin-header-intro'),
      'a reviewer keeps the intro',
    );
  }
});

// --- AC 7, 8, 9: page root and header ----------------------------------------

test('AC7/AC8: both pages are div.admin-page.admin-content whose header holds the eyebrow, then one h1, then the intro for a reviewer only', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const pages: [string, string, string, boolean][] = [
      [
        'queue reviewer',
        await queuePage(locale, queueApi(fullQueue())),
        t.title,
        true,
      ],
      ['queue failed', await queuePage(locale, queueApi(500)), t.title, true],
      [
        'queue not a reviewer',
        await queuePage(locale, queueApi(403, notReviewer)),
        t.title,
        false,
      ],
      [
        'review claimed',
        await reviewPage(locale, workApi(claimedWork())),
        t.review.title,
        false,
      ],
      [
        'review not a reviewer',
        await reviewPage(locale, workApi(403, notReviewer)),
        t.review.title,
        false,
      ],
    ];
    for (const [name, html, title, intro] of pages) {
      const what = `${locale} ${name}`;
      assert.equal(tagName(html), 'div', `${what}: the root is a div`);
      const root = classesOf(tagOf(html));
      for (const name of ['admin-page', 'admin-content'])
        assert.ok(root.includes(name), `${what}: root .${name}`);
      const headerTags = tags(html, 'header');
      assert.equal(headerTags.length, 1, `${what}: one header`);
      assert.ok(
        classesOf(headerTags[0]!).includes('admin-header'),
        `${what}: header.admin-header`,
      );
      const header = outer(html, html.search(/<header\b/i));
      assert.equal(
        tagOf(html.slice(tagOf(html).length))
          .toLowerCase()
          .startsWith('<header'),
        true,
        `${what}: the header comes first`,
      );
      // The eyebrow: a dot span, hidden, then the 86a text.
      const brow = byClass(header, 'eyebrow');
      assert.equal(tagName(brow), 'div', `${what}: div.eyebrow`);
      const dot = brow.slice(tagOf(brow).length).match(/^<span\b[^>]*>/i)?.[0];
      assert.ok(
        dot && attr(dot, 'aria-hidden') === 'true',
        `${what}: hidden dot`,
      );
      assert.equal(textOf(brow), eyebrow[locale], `${what}: eyebrow text`);
      // Then one h1 with the title.
      const h1s = [...header.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)];
      assert.equal(h1s.length, 1, `${what}: one h1 in the header`);
      assert.equal(textOf(h1s[0]![1]!), title, `${what}: h1 text`);
      assert.ok(header.indexOf(brow) < h1s[0]!.index, `${what}: eyebrow first`);
      // Then the intro, only on the queue and only for a reviewer.
      const paragraphs = [...header.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/gi)];
      if (intro) {
        assert.equal(paragraphs.length, 1, `${what}: one intro`);
        assert.ok(
          classesOf(`<p${paragraphs[0]![1]}>`).includes('admin-header-intro'),
          `${what}: p.admin-header-intro`,
        );
        assert.equal(
          textOf(paragraphs[0]![2]!),
          t.intro,
          `${what}: intro text`,
        );
        assert.ok(
          paragraphs[0]!.index > h1s[0]!.index,
          `${what}: intro after h1`,
        );
      } else
        assert.equal(
          paragraphs.length,
          0,
          `${what}: no paragraph in the header`,
        );
      // Nothing else in the header.
      const rest = header
        .slice(tagOf(header).length, -'</header>'.length)
        .replace(brow, '')
        .replace(h1s[0]![0], '')
        .replace(paragraphs[0]?.[0] ?? '', '');
      assert.equal(rest.trim(), '', `${what}: nothing else in the header`);
    }
  }
});

test('AC7/AC8: the sub-navigation follows the header only when /v1/admin/me succeeds', async () => {
  for (const locale of locales) {
    for (const html of [
      await queuePage(locale, queueApi(fullQueue())),
      await queuePage(locale, queueApi(403, notReviewer)),
      await reviewPage(locale, workApi(claimedWork())),
    ]) {
      const end = html.search(/<\/header>/i);
      const nav = indexOfClass(html, 'admin-subnav');
      assert.ok(nav > end, `${locale}: sub-nav after the header`);
      assert.ok(
        nav <
          Math.max(
            indexOfClass(html, 'admin-card'),
            html.search(/role="alert"/i),
          ) || indexOfClass(html, 'admin-card') < 0,
        `${locale}: sub-nav before the content`,
      );
    }
    for (const html of [
      await queuePage(locale, queueApi(fullQueue(), 403)),
      await queuePage(locale, queueApi(fullQueue(), 500)),
      await reviewPage(locale, workApi(claimedWork(), 500)),
      await reviewPage(locale, { ...workApi(claimedWork()), signedOut: true }),
    ])
      assert.equal(
        hasClass(html, 'admin-subnav'),
        false,
        `${locale}: no sub-nav`,
      );
  }
});

// --- AC 10, 11, 12: cards -----------------------------------------------------

type CardSpec = {
  kind: string;
  icon: string;
  title: (t: ReviewsCopy) => string;
};
const queueCards: CardSpec[] = [
  {
    kind: 'admin-queue-card',
    icon: 'user',
    title: (t) => t.queue.reviewsTitle!,
  },
  {
    kind: 'admin-queue-card',
    icon: 'warn',
    title: (t) => t.queue.checksTitle!,
  },
];
/** The card `section` whose labelling h2 holds `title` (as text). */
async function checkCard(
  html: string,
  spec: CardSpec,
  title: string,
  what: string,
) {
  const cards = allByClass(html, 'admin-card').filter((c) =>
    hasClass(c, spec.kind),
  );
  const card = cards.find((c) => {
    const id = attr(tagOf(c), 'aria-labelledby');
    return (
      id !== undefined &&
      new RegExp(`\\sid="${escapeRe(id)}"`).test(c) &&
      textOf(h2ById(c, id).inner) === title
    );
  });
  assert.ok(card, `${what}: a .${spec.kind} labelled by an h2 "${title}"`);
  const open = tagOf(card);
  assert.equal(tagName(card), 'section', `${what}: a section`);
  for (const name of ['ui-card', 'admin-card', spec.kind])
    assert.ok(classesOf(open).includes(name), `${what}: .${name}`);
  const h2 = h2ById(card, attr(open, 'aria-labelledby'));
  // The head is the card's first child: the icon, then the h2.
  const inner = card.slice(open.length);
  assert.match(inner, /^<div\b/i, `${what}: the card starts with its head`);
  const head = outer(inner, 0);
  assert.ok(
    classesOf(tagOf(head)).includes('admin-card-head'),
    `${what}: div.admin-card-head`,
  );
  assert.ok(head.includes(h2.whole), `${what}: the h2 is in the head`);
  const icons = svgs(head);
  assert.equal(icons.length, 1, `${what}: one icon in the head`);
  assert.equal(
    icons[0]!.drawing,
    await iconDrawing(spec.icon),
    `${what}: ${spec.icon} icon`,
  );
  assert.ok(
    icons[0]!.at < head.indexOf(h2.whole),
    `${what}: icon before the h2`,
  );
  assert.doesNotMatch(h2.inner, /<svg\b/i, `${what}: icon outside the h2`);
  assert.ok(allIconsHidden(head), `${what}: icon hidden`);
  assert.equal(
    hasClass(head, 'ui-status-badge'),
    false,
    `${what}: no chip in the head`,
  );
  assert.equal(
    textOf(head.replace(h2.whole, '')),
    '',
    `${what}: nothing else in the head`,
  );
  return { card, head, body: inner.slice(head.length) };
}

test('AC10/AC12: the queue shows two labelled Cards, Reviews (user icon) then Checks (warn icon), with their content in the same order, then (issue 117) the placement practicals card', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const html = await queuePage(
      locale,
      queueApi(fullQueue({ reviewsMore: true, checksMore: true })),
    );
    const [reviews, checks] = [
      await checkCard(
        html,
        queueCards[0]!,
        t.queue.reviewsTitle!,
        `${locale} reviews`,
      ),
      await checkCard(
        html,
        queueCards[1]!,
        t.queue.checksTitle!,
        `${locale} checks`,
      ),
    ];
    assert.ok(
      html.indexOf(reviews.card) < html.indexOf(checks.card),
      'reviews first',
    );
    // Issue 117: the placement practicals card follows the two queue cards.
    const cards = allByClass(html, 'admin-card');
    assert.equal(cards.length, 3, `${locale}: two cards, then placement`);
    assert.equal(cards[0], reviews.card, `${locale}: reviews first`);
    assert.equal(cards[1], checks.card, `${locale}: checks second`);
    assert.match(
      cards[2]!,
      /^<section\b[^>]*class="ui-card ui-card-surface admin-card admin-queue-card placement-review-queue"/,
      `${locale}: the placement practicals card last`,
    );
    for (const [card, caption] of [
      [reviews, t.queue.reviewsCaption],
      [checks, t.queue.checksCaption],
    ] as const) {
      // The table wrapper, then the "first 100" note.
      assert.match(card.body, /^<div\b[^>]*class="[^"]*\badmin-table-wrap\b/i);
      const wrapEl = outer(card.body, 0);
      assert.ok(wrapEl.includes(caption!), `${locale}: caption ${caption}`);
      const after = card.body.slice(wrapEl.length);
      assert.match(
        after,
        /^<p\b[^>]*class="hint"[^>]*>/i,
        `${locale}: then the note`,
      );
      assert.equal(
        textOf(after),
        t.queue.more,
        `${locale}: the "first 100" note`,
      );
    }
    // The result line comes before both cards.
    const result = html.search(/<p\b[^>]*role="status"/i);
    assert.ok(
      result >= 0 && result < html.indexOf(reviews.card),
      'result line first',
    );
  }
});

test('AC10: an empty queue says so in each card, with no table and no button', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const html = await queuePage(locale, queueApi(emptyQueue));
    const reviews = await checkCard(
      html,
      queueCards[0]!,
      t.queue.reviewsTitle!,
      `${locale} reviews`,
    );
    const checks = await checkCard(
      html,
      queueCards[1]!,
      t.queue.checksTitle!,
      `${locale} checks`,
    );
    assert.equal(textOf(reviews.body), t.queue.noReviews);
    assert.equal(textOf(checks.body), t.queue.noChecks);
    assert.doesNotMatch(html, /<table\b/i);
    assert.equal(buttons(html).length, 0);
  }
});

test('AC11: a claimed review shows the facts card (info icon, assignment name) then the status line, then the scores card (tune icon) with the form and the back link', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const html = await reviewPage(locale, workApi(claimedWork()));
    const titleText = locale === 'ar' ? landing.titleAr : landing.titleEn;
    const facts = await checkCard(
      html,
      { kind: 'admin-review-card', icon: 'info', title: () => titleText },
      titleText,
      `${locale} facts`,
    );
    const h2 = h2ById(facts.card, attr(tagOf(facts.card), 'aria-labelledby'));
    assert.match(
      h2.inner,
      /^<bdi\b[^>]*dir="auto"[^>]*>/i,
      `${locale}: the name stays in <bdi dir="auto">`,
    );
    const scores = await checkCard(
      html,
      {
        kind: 'admin-score-card',
        icon: 'tune',
        title: (x) => x.review.scoresTitle,
      },
      t.review.scoresTitle,
      `${locale} scores`,
    );
    assert.equal(
      allByClass(html, 'admin-card').length,
      2,
      `${locale}: two cards`,
    );
    // Facts card content: facts dl, GitHub link, check note with the h3.
    const dl = facts.body.search(/<dl\b[^>]*admin-review-facts/i);
    const gh = facts.body.indexOf(t.review.github);
    const note = indexOfClass(facts.body, 'admin-note');
    assert.ok(dl === 0, `${locale}: the facts come first after the head`);
    assert.ok(dl < gh && gh < note, `${locale}: facts, link, note`);
    assert.match(
      facts.body,
      /<h3\b/i,
      `${locale}: the check results h3 stays in the facts card`,
    );
    assert.ok(hasClass(facts.body, 'admin-check-results'));
    // The status line sits between the cards.
    const status = html.search(/<p\b[^>]*role="status"/i);
    assert.ok(
      status >= html.indexOf(facts.card) + facts.card.length &&
        status < html.indexOf(scores.card),
      `${locale}: status line between the cards`,
    );
    // Scores card: the form, then the back link.
    assert.match(scores.body, /^<form\b/i, `${locale}: the form first`);
    const form = outer(scores.body, 0);
    const back = links(scores.body.slice(form.length));
    assert.equal(back.length, 1, `${locale}: one link after the form`);
    assert.equal(back[0]!.href, '/admin/reviews');
    assert.ok(
      back[0]!.cls.split(/\s+/).includes('admin-back'),
      `${locale}: a.admin-back`,
    );
    assert.equal(back[0]!.text, t.back);
    // Save filled, Finalize outlined and disabled until saved.
    const save = buttons(form).find((b) => b.text === t.review.save);
    const finalize = buttons(form).find((b) => b.text === t.review.finalize);
    assert.ok(
      save &&
        save.type === 'submit' &&
        save.cls.split(/\s+/).includes('ui-button-filled'),
      `${locale}: Save filled submit`,
    );
    assert.ok(
      finalize && finalize.cls.split(/\s+/).includes('ui-button-outlined'),
      `${locale}: Finalize outlined`,
    );
    assert.ok(finalize.disabled, `${locale}: Finalize disabled while unsaved`);
    // The dialog stays outside every card.
    const dialog = html.search(/<dialog\b/i);
    assert.ok(
      dialog >= html.indexOf(scores.card) + scores.card.length,
      `${locale}: dialog after the cards`,
    );
  }
});

test('AC11: a scored review enables Finalize; an appeal keeps its note in the facts card; a check with no stored criteria keeps its hint there', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const titleText = locale === 'ar' ? landing.titleAr : landing.titleEn;
    const spec = {
      kind: 'admin-review-card',
      icon: 'info',
      title: () => titleText,
    };
    const scored = await reviewPage(locale, workApi(scoredWork()));
    const finalize = buttons(scored).find((b) => b.text === t.review.finalize);
    assert.ok(finalize && !finalize.disabled, `${locale}: Finalize enabled`);
    const appeal = await reviewPage(locale, workApi(appealWork()));
    const facts = await checkCard(appeal, spec, titleText, `${locale} appeal`);
    assert.ok(
      facts.body.includes(String(t.review.appeal)),
      `${locale}: appeal note in the facts card`,
    );
    assert.ok(hasClass(facts.body, 'admin-note'));
    const none = await reviewPage(locale, workApi(noCriteriaWork()));
    const noneFacts = await checkCard(
      none,
      spec,
      titleText,
      `${locale} no criteria`,
    );
    assert.ok(
      noneFacts.body.includes(String(t.review.checkNone)),
      `${locale}: the none hint in the facts card`,
    );
  }
});

test('AC11: a finalized review shows the facts card, the status line, then the result card (check icon) with the table, facts and back link and no input or button', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const html = await reviewPage(locale, workApi(finalizedWork()));
    const titleText = locale === 'ar' ? landing.titleAr : landing.titleEn;
    const facts = await checkCard(
      html,
      { kind: 'admin-review-card', icon: 'info', title: () => titleText },
      titleText,
      `${locale} facts`,
    );
    const result = await checkCard(
      html,
      {
        kind: 'admin-final-card',
        icon: 'check',
        title: (x) => x.review.scoresTitle,
      },
      t.review.scoresTitle,
      `${locale} result`,
    );
    assert.equal(allByClass(html, 'admin-card').length, 2);
    assert.ok(html.indexOf(facts.card) < html.indexOf(result.card));
    assert.match(
      result.body,
      /^<div\b[^>]*admin-table-wrap/i,
      `${locale}: the table first`,
    );
    const table = outer(result.body, 0);
    const rest = result.body.slice(table.length);
    assert.match(
      rest,
      /^<dl\b[^>]*class="admin-facts"/i,
      `${locale}: then the facts`,
    );
    const dl = outer(rest, 0);
    assert.match(dl, /<dd class="admin-feedback-text"><bdi dir="auto">/);
    const back = links(rest.slice(dl.length));
    assert.equal(back.length, 1);
    assert.equal(back[0]!.href, '/admin/reviews');
    assert.ok(back[0]!.cls.split(/\s+/).includes('admin-back'));
    assert.equal(back[0]!.text, t.back);
    assert.doesNotMatch(html, /<input\b|<textarea\b|<form\b/i);
    assert.equal(
      buttons(withoutDialog(html)).length,
      0,
      `${locale}: no Save or Finalize`,
    );
  }
});

test('AC4/AC20: a failed or refused review read shows one alert, then the back link, and no card or form', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const cases: [string, Answer, string, boolean][] = [
      [
        'forbidden',
        problem(403, 'review_forbidden'),
        'review_forbidden',
        false,
      ],
      [
        'not found',
        problem(404, 'review_not_found'),
        'review_not_found',
        false,
      ],
      ['unavailable', 500, 'unavailable', true],
    ];
    for (const [name, value, key, reload] of cases) {
      const html = await reviewPage(locale, workApi(value));
      const what = `${locale} ${name}`;
      const list = alerts(html);
      assert.equal(list.length, 1, `${what}: one alert`);
      assert.ok(list[0]!.text.startsWith(t.errors[key]!), `${what}: ${key}`);
      assert.equal(
        links(list[0]!.inner).some((a) => a.href === ''),
        reload,
        `${what}: reload link`,
      );
      const back = links(html).filter((a) => a.text === t.back);
      assert.equal(back.length, 1, `${what}: one back link`);
      assert.ok(
        back[0]!.cls.split(/\s+/).includes('admin-back'),
        `${what}: a.admin-back`,
      );
      assert.equal(back[0]!.text, t.back);
      assert.ok(
        html.indexOf(back[0]!.attrs) > html.indexOf(list[0]!.inner),
        `${what}: back link after the alert`,
      );
      assert.equal(hasClass(html, 'admin-card'), false, `${what}: no card`);
      assert.doesNotMatch(html, /<form\b|<dl\b/i, `${what}: no form or facts`);
    }
    const bad = await reviewPage(locale, workApi(claimedWork()), 'not-a-uuid');
    assert.ok(
      alerts(bad)[0]!.text.startsWith(t.errors.review_not_found!),
      `${locale}: bad id`,
    );
  }
});

test('AC11/AC23: no section.admin-card without ui-card in any state, and no <section className="admin-card"> in the reviews sources', async () => {
  for (const { name, locale, html } of await everyState())
    for (const section of tags(html, 'section'))
      if (classesOf(section).includes('admin-card'))
        assert.ok(
          classesOf(section).includes('ui-card'),
          `${locale} ${name}: ${section}`,
        );
  for (const path of changedSources.slice(0, 6))
    assert.doesNotMatch(read(path), /<section\b/, `${path}: no raw section`);
  for (const path of [queueView, reviewView])
    assert.match(
      read(path),
      /import \{[^}]*\bAppIcon\b[^}]*\bCard\b[^}]*\} from '@elzero\/ui'|import \{[^}]*\bCard\b[^}]*\bAppIcon\b[^}]*\} from '@elzero\/ui'/,
      `${path} imports AppIcon and Card`,
    );
});

// --- AC 3, 15, 16: the queue rows --------------------------------------------

test("AC16: Claim and Start review are filled Button pills; Continue is the a.admin-link-button to your review; another reviewer's claim is plain text", async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const html = await queuePage(locale, queueApi(fullQueue()));
    const all = buttons(html);
    for (const label of [t.queue.claim, t.queue.start]) {
      const found = all.filter((b) => b.text === label);
      assert.equal(found.length, 1, `${locale}: one ${label}`);
      const cls = found[0]!.cls.split(/\s+/);
      assert.ok(
        cls.includes('ui-button') && cls.includes('ui-button-filled'),
        `${locale}: ${label} filled`,
      );
      assert.equal(
        cls.includes('ui-button-tonal'),
        false,
        `${locale}: ${label} not tonal`,
      );
      const described = attr(found[0]!.attrs, 'aria-describedby');
      assert.ok(
        described &&
          new RegExp(`<td\\b[^>]*\\sid="${escapeRe(described)}"`).test(html),
        `${locale}: ${label} described by its assignment cell`,
      );
    }
    assert.equal(all.length, 2, `${locale}: two buttons`);
    const cont = links(html).filter((a) => a.text === t.queue.continue);
    assert.equal(cont.length, 1);
    assert.equal(cont[0]!.href, `/admin/reviews/${reviewSelf}`);
    assert.ok(cont[0]!.cls.split(/\s+/).includes('admin-link-button'));
    assert.ok(
      attr(cont[0]!.attrs, 'aria-describedby'),
      `${locale}: Continue described`,
    );
    assert.equal(
      links(html).some((a) => a.href === `/admin/reviews/${reviewOther}`),
      false,
    );
    const other = [...html.matchAll(/<span\b([^>]*)>([^<]*)<\/span>/gi)].filter(
      (m) => m[2] === t.queue.claimedByOther,
    );
    assert.equal(other.length, 1, `${locale}: claimed by another, as text`);
    assert.ok(
      classesOf(`<span${other[0]![1]}>`).includes('hint'),
      `${locale}: span.hint`,
    );
  }
});

test('AC3/AC15: the Status cell is plain text in a bare td; the Due cell keeps <span><time; Overdue is span.admin-overdue on the past date only', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const html = await queuePage(locale, queueApi(fullQueue()));
    const statusCells = [
      ...html.matchAll(/<td\b([^>]*)>([\s\S]*?)<\/td>/gi),
    ].filter((m) => attr(m[1]!, 'data-label') === t.queue.statusColumn);
    assert.equal(statusCells.length, 3, `${locale}: one status per review`);
    for (const m of statusCells) {
      assert.match(
        m[1]!,
        /^\s+data-label="[^"]*"$/i,
        `${locale}: no other attribute on the status td`,
      );
      assert.doesNotMatch(m[2]!, /</, `${locale}: plain text, no chip`);
      assert.ok(Object.values(t.states).includes(m[2]!), `${locale}: ${m[2]}`);
    }
    const dueCells = [
      ...html.matchAll(/<td\b([^>]*)>([\s\S]*?)<\/td>/gi),
    ].filter((m) => attr(m[1]!, 'data-label') === t.queue.dueColumn);
    assert.equal(dueCells.length, 3);
    for (const m of dueCells)
      assert.match(m[2]!, /^<span><time\b/i, `${locale}: <span><time`);
    const overdue = allByClass(html, 'admin-overdue');
    assert.equal(overdue.length, 1, `${locale}: one Overdue`);
    assert.equal(tagName(overdue[0]!), 'span');
    assert.equal(textOf(overdue[0]!), t.queue.overdue);
    const row =
      [...html.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)].find((m) =>
        m[0].includes(overdue[0]!),
      )?.[0] ?? '';
    assert.ok(
      row.includes(reviewNone.slice(0, 8)),
      `${locale}: Overdue on the past-due review`,
    );
  }
});

test('AC3/AC16: the queue view keeps its exports, run() and the plain Status cell; Claim and Start review are variant="filled"', () => {
  const src = read(queueView);
  for (const re of [
    /export type QueueActionResult\b/,
    /export type QueueActions\b/,
    /export function AssignmentName\(/,
    /export function ShortId\(/,
    /export function ReviewQueueView\(\{\s*locale,\s*queue,\s*actions,\s*now,?\s*\}/,
    /function run\(action: \(\) => Promise<QueueActionResult>\)/,
    /router\.push\(`\/admin\/reviews\/\$\{result\.reviewId\}`\)/,
    /'invalid_request'\s*\?\s*q\.notReady/,
    /ref=\{resultRef\}\s+tabIndex=\{-1\}/,
    /<td data-label=\{q\.statusColumn\}>\s*\{t\.states\[review\.state\]\}\s*<\/td>/,
    /<span className="hint">\{q\.claimedByOther\}<\/span>/,
    /className="admin-overdue"/,
  ])
    assert.match(src, re);
  const buttonTags = [...src.matchAll(/<Button\b[\s\S]*?>/g)].map((m) => m[0]);
  assert.equal(buttonTags.length, 2, 'two Buttons');
  for (const tag of buttonTags) {
    assert.match(tag, /\svariant="filled"/, tag);
    assert.match(tag, /\sdisabled=\{busy\}/, tag);
    assert.match(tag, /\saria-describedby=\{nameId\}/, tag);
  }
  assert.doesNotMatch(src, /variant="tonal"/);
  assert.match(
    src,
    /onClick=\{\(\) => run\(\(\) => actions\.claim\(review\.id\)\)\}/,
  );
  assert.match(
    src,
    /onClick=\{\(\) => run\(\(\) => actions\.startCheck\(check\.jobId\)\)\}/,
  );
});

test('AC4/AC20: the review view keeps its handlers, refs, live regions and dialog; Save is the default (filled) Button and Finalize outlined; three back links are Link.admin-back', () => {
  const src = read(reviewView);
  for (const re of [
    /function save\(/,
    /function finalize\(/,
    /function fail\(/,
    /function settle\(/,
    /const closeDialog = /,
    /const signIn = /,
    /const canFinalize = !unsaved && !busy;/,
    /ref=\{statusRef\}\s+tabIndex=\{-1\}\s+className="admin-result"\s+role="status"\s+aria-live="polite"/,
    /ref=\{alertRef\}\s+tabIndex=\{-1\}\s+className="admin-result alert"\s+role="alert"/,
    /ref=\{dialogErrorRef\}\s+className="alert admin-dialog-error"\s+role="alert"\s+tabIndex=\{-1\}/,
    /<div className="admin-dialog-actions admin-score-actions">\s*<Button type="submit" disabled=\{busy\}>/,
    /variant="outlined"\s+disabled=\{!canFinalize\}/,
    /open=\{confirming\}/,
    /onClose=\{closeDialog\}/,
    /className="admin-modal"/,
  ])
    assert.match(src, re);
  const back = [...src.matchAll(/<Link\b([^>]*)>\s*\{t\.back\}\s*<\/Link>/g)];
  assert.equal(back.length, 3, 'three back links');
  for (const m of back) {
    assert.match(m[1]!, /\sclassName="admin-back"/, m[0]);
    assert.match(m[1]!, /\shref="\/admin\/reviews"/, m[0]);
  }
});

// --- AC 21: dates ------------------------------------------------------------

test('AC21: the views format dates with ar-EG or en, a long date, a short time and UTC; no medium date', () => {
  for (const path of [queueView, reviewView]) {
    const src = read(path);
    assert.match(src, /dateStyle: 'long'/, `${path}: long date`);
    assert.doesNotMatch(src, /dateStyle: 'medium'/, `${path}: no medium date`);
    assert.match(src, /timeStyle: 'short'/, `${path}: short time`);
    assert.match(src, /timeZone: 'UTC'/, `${path}: UTC`);
    assert.match(src, /locale === 'ar' \? 'ar-EG' : 'en'/, `${path}: locales`);
  }
});

test('AC21/AC27: every queue and review date is the long UTC date with its <bdi>UTC</bdi> label; Arabic uses Arabic-Indic digits and no U+200F', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const fmt = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en', {
      dateStyle: 'long',
      timeStyle: 'short',
      timeZone: 'UTC',
    });
    for (const html of [
      await queuePage(locale, queueApi(fullQueue())),
      await reviewPage(locale, workApi(claimedWork())),
      await reviewPage(locale, workApi(finalizedWork())),
    ]) {
      const times = [...html.matchAll(/<time\b([^>]*)>([\s\S]*?)<\/time>/gi)];
      assert.ok(times.length >= 2, `${locale}: dates rendered`);
      for (const m of times) {
        const value = attr(m[1]!, 'datetime');
        assert.ok(value, 'dateTime');
        assert.equal(
          m[2],
          `${fmt.format(new Date(value))} <bdi>${t.utc}</bdi>`,
          `${locale}: ${value}`,
        );
        if (locale === 'ar') {
          assert.match(m[2]!, /[\u0660-\u0669]/, 'Arabic-Indic digits');
          assert.doesNotMatch(m[2]!, /[0-9]/, 'no Western digits');
        }
        assert.doesNotMatch(m[2]!, /\u200F/, 'no U+200F');
      }
    }
  }
});

// --- AC 23: loading ----------------------------------------------------------

test('AC23: both loading states render the admin-content wrapper with one loading card holding the status line, no h2, label or spinner', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    for (const path of loadingPaths) {
      const html = await renderLoading(locale, path);
      const what = `${locale} ${path}`;
      assert.equal(tagName(html), 'div', what);
      const root = classesOf(tagOf(html));
      assert.ok(
        root.includes('admin-page') && root.includes('admin-content'),
        `${what}: root`,
      );
      const inner = html.slice(tagOf(html).length, -'</div>'.length);
      assert.match(inner, /^<section\b/i, `${what}: one card inside the root`);
      const card = outer(inner, 0);
      assert.equal(card, inner, `${what}: only the card`);
      for (const name of ['ui-card', 'admin-card', 'admin-loading'])
        assert.ok(classesOf(tagOf(card)).includes(name), `${what}: .${name}`);
      assert.equal(attr(tagOf(card), 'aria-labelledby'), undefined, what);
      assert.equal(attr(tagOf(card), 'aria-label'), undefined, what);
      const body = card.slice(tagOf(card).length, -'</section>'.length);
      const p = /^<p\b([^>]*)>([^<]*)<\/p>$/i.exec(body);
      assert.ok(p, `${what}: one status paragraph`);
      assert.equal(attr(p[1]!, 'role'), 'status', `${what}: role=status`);
      assert.equal(p[2], t.loading, `${what}: loading text`);
      assert.doesNotMatch(
        html,
        /<h\d\b|<svg\b/i,
        `${what}: no heading or spinner`,
      );
    }
  }
});

// --- AC 27, 29, 30: every state ---------------------------------------------

const hidden = /[\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/u;

test('AC27: no bidi or invisible character in the rendered pages, in any state', async () => {
  for (const { name, locale, html } of await everyState()) {
    const at = [...html].findIndex((ch) => hidden.test(ch));
    assert.equal(at, -1, `${locale} ${name}: hidden character at ${at}`);
  }
});

test('AC29: one h1, one h2 per card, no skipped heading level, every icon hidden, no positive tabindex', async () => {
  for (const { name, locale, html, kind } of await everyState()) {
    const what = `${locale} ${name}`;
    const levels = headings(html);
    if (kind !== 'loading')
      assert.equal(levels.filter((l) => l === 1).length, 1, `${what}: one h1`);
    levels.forEach((level, i) => {
      const previous = i === 0 ? 0 : levels[i - 1]!;
      assert.ok(level <= previous + 1, `${what}: h${level} after h${previous}`);
    });
    for (const card of allByClass(html, 'admin-card'))
      assert.equal(
        (card.match(/<h2\b/gi) ?? []).length,
        hasClass(card, 'admin-loading') ? 0 : 1,
        `${what}: one h2 per card`,
      );
    assert.ok(allIconsHidden(html), `${what}: icons hidden`);
    for (const m of html.matchAll(/\stabindex="(-?\d+)"/gi))
      assert.ok(Number(m[1]) <= 0, `${what}: tabindex ${m[1]}`);
  }
});

const banned = [
  'SLA',
  'Approve',
  'Auto Check',
  'Learner (Alias)',
  'Alias',
  'Pending Human Review',
  'Reviewed & Passed',
  '✓',
  'SUB-',
  'dom_architect',
  'css_nomad',
  'cairo_gridder',
  'Manual Review Queue',
  'Placement Practical',
  'Mini Project',
  'PRD',
  'Role-Gated',
  '9 Days',
  '1,240',
];

test('AC30: no state renders the Figma prototype text, a reviewer or original review id, or an email', async () => {
  for (const { name, locale, html } of await everyState()) {
    const text = textOf(html);
    for (const word of banned)
      assert.equal(text.includes(word), false, `${locale} ${name}: "${word}"`);
    for (const id of [reviewerId, originalId])
      assert.equal(
        html.includes(id.slice(0, 8)),
        false,
        `${locale} ${name}: ${id}`,
      );
    assert.doesNotMatch(
      text,
      /[\w.+-]+@[\w-]+\.[a-z]{2,}/i,
      `${locale} ${name}: email`,
    );
  }
});

// --- AC 5, 26, 27, 30, 32: boundaries and server-side gating -----------------

const changedSources = [
  queuePageSrc,
  './admin/reviews/loading.tsx',
  queueView,
  reviewPageSrc,
  './admin/reviews/[id]/loading.tsx',
  reviewView,
  './admin-reviews-restyle.test.ts',
];

test('AC27: no bidi or invisible character in the six changed sources, this test or the 86b CSS section', () => {
  for (const path of changedSources) {
    const at = [...read(path)].findIndex((ch) => hidden.test(ch));
    assert.equal(at, -1, `${path}: hidden character at code point ${at}`);
  }
  const at = [...section86b().text].findIndex((ch) => hidden.test(ch));
  assert.equal(at, -1, `86b section: hidden character at code point ${at}`);
});

test('AC26: the eyebrow comes from adminCopy, the rest from adminReviewsCopy; ids, keys and URLs stay in <bdi dir="ltr" className="mono">', () => {
  assert.match(
    read(queuePageSrc),
    /\{adminCopy\[locale\]\.eyebrow\}|\badminCopy\[locale\]/,
  );
  assert.match(read(queuePageSrc), /from '\.\.\/copy'/);
  assert.match(read(reviewPageSrc), /from '\.\.\/\.\.\/copy'/);
  for (const path of [queuePageSrc, reviewPageSrc])
    assert.match(read(path), /eyebrow/, `${path}: the eyebrow`);
  const review = read(reviewView);
  assert.match(
    review,
    /<bdi dir="ltr" className="mono">\s*\{work\.assignment\.key\}\s*<\/bdi>/,
  );
  assert.match(
    review,
    /<bdi dir="ltr" className="mono">\s*\{work\.assignment\.githubUrl\}\s*<\/bdi>/,
  );
});

// sha256 on abdy/86 (132ef89) of the files 86b keeps unedited: the reviews
// actions, refusal and copy, the 86a copy, the sub-navigation and API
// client, and the server side that decides every permission.
const unchanged: Record<string, string> = {
  './admin/reviews/actions.ts': fileText['./admin/reviews/actions.ts'],
  './admin/reviews/refusal.tsx': fileText['./admin/reviews/refusal.tsx'],
  './admin/reviews-copy.ts': fileText['./admin/reviews-copy.ts'],
  // re-taken for admin-unpublish
  './admin/copy.ts': fileText['./admin/copy.ts'],
  // re-taken for #124
  './admin/admin-nav.tsx': fileText['./admin/admin-nav.tsx'],
  // re-taken for admin-unpublish and #123 web, then for #84c (planner web) and #124
  './api-client.ts': fileText['./api-client.ts'],
};
const server: Record<string, string> = {
  '../middleware.ts': fileText['../middleware.ts'],
  '../../api/src/review-queue.ts': fileText['../../api/src/review-queue.ts'],
  '../../api/src/manual-review.ts': fileText['../../api/src/manual-review.ts'],
  '../../api/src/admin-roles.ts': fileText['../../api/src/admin-roles.ts'],
  '../../../packages/database/src/manual-review.ts':
    fileText['../../../packages/database/src/manual-review.ts'],
  '../../../packages/database/src/review-queue.ts':
    fileText['../../../packages/database/src/review-queue.ts'],
  // Re-taken for #115 (uuid audit ids): the feed call casts the cursor id
  // to uuid.
  '../../../packages/database/src/admin-roles.ts':
    fileText['../../../packages/database/src/admin-roles.ts'],
  // Re-taken for #109 round 2: stored check criteria are read leniently.
  '../../../packages/shared/src/review-queue.ts':
    fileText['../../../packages/shared/src/review-queue.ts'],
  '../../../packages/shared/src/manual-review.ts':
    fileText['../../../packages/shared/src/manual-review.ts'],
  // Re-taken for #115 (uuid audit ids): event and cursor ids are uuids.
  // re-taken for admin-unpublish
  '../../../packages/shared/src/admin-roles.ts':
    fileText['../../../packages/shared/src/admin-roles.ts'],
};

test('AC5/AC26: the reviews actions, refusal and copy, the admin copy, the sub-navigation and the API client are unchanged', () => {
  for (const [path, digest] of Object.entries(unchanged))
    assert.equal(sha(read(path)), digest, path);
});

test('AC5/AC30: server-side gating is unchanged: middleware, API routes and reviewer and holder checks, database store and shared schemas', () => {
  for (const [path, digest] of Object.entries(server))
    assert.equal(sha(read(path)), digest, path);
});

test('AC5/AC32: the changed sources log nothing, fetch nothing, use no storage or inline style, and import only the allowed modules; no dependency is added', () => {
  const allowed: Record<string, string[]> = {
    [queuePageSrc]: [
      '../../api-client',
      '../../server-preferences',
      // 183d: the waking panel on a cold start.
      '../admin-waking',
      '../admin-nav',
      '../reviews-copy',
      '../copy',
      './actions',
      './refusal',
      './queue-view',
      // Issue 117 (117b): the placement practicals list and its actions.
      './placement-actions',
      './placement-queue',
    ],
    // Issue 117 (117b): the new placement practical sources meet the same
    // rules, each with its own short import list.
    './admin/reviews/placement-queue.tsx': [
      '../../api-client',
      '../../preferences',
      '../placement-reviews-copy',
      './placement-actions',
    ],
    './admin/reviews/placement-actions.ts': ['../../api-client', 'next/cache'],
    './admin/reviews/placement/answer-text.tsx': [],
    './admin/reviews/placement/[attemptId]/page.tsx': [
      '../../../../api-client',
      '../../../../server-preferences',
      // 183d: the waking panel on a cold start.
      '../../../admin-waking',
      '../../../admin-nav',
      '../../../copy',
      '../../../placement-reviews-copy',
      '../../placement-actions',
      '../../refusal',
      './placement-review-view',
    ],
    './admin/reviews/placement/[attemptId]/loading.tsx': [
      '../../../../server-preferences',
      '../../../reviews-copy',
    ],
    './admin/reviews/placement/[attemptId]/placement-review-view.tsx': [
      // #41: a task is shown in the interface language.
      '../../../../_placement-practical/practical-copy',
      '../../../../_placement-practical/practical-blocks',
      // #41: a placement project, its files and what the site found.
      '../../../../_placement-project/project-brief',
      '../../../../_placement-project/project-copy',
      '../../../../_placement-project/project-files',
      '../../../../_placement-project/project-review',
      '../../../../api-client',
      '../../../../preferences',
      '../../../placement-reviews-copy',
      '../answer-text',
      '../../placement-actions',
    ],
    './admin/reviews/loading.tsx': [
      '../../server-preferences',
      '../reviews-copy',
    ],
    [queueView]: ['../../api-client', '../../preferences', '../reviews-copy'],
    [reviewPageSrc]: [
      '../../../api-client',
      // #41: the task link's URL from the server-only catalog.
      '../../../roadmap/stage-catalog',
      '../../../server-preferences',
      // 183d: the waking panel on a cold start.
      '../../admin-waking',
      '../../admin-nav',
      '../../reviews-copy',
      '../../copy',
      '../actions',
      '../refusal',
      './review-view',
    ],
    './admin/reviews/[id]/loading.tsx': [
      '../../../server-preferences',
      '../../reviews-copy',
    ],
    [reviewView]: [
      '../../../api-client',
      '../../../preferences',
      '../../reviews-copy',
      '../queue-view',
    ],
  };
  const packages = [
    '@elzero/ui',
    '@elzero/shared',
    'react',
    'next/link',
    'next/navigation',
  ];
  for (const [path, relative] of Object.entries(allowed)) {
    const src = read(path);
    assert.doesNotMatch(
      src,
      /console\.|localStorage|sessionStorage|\bfetch\(|style=\{/,
      path,
    );
    assert.doesNotMatch(src, /#[0-9a-f]{3,8}\b/i, `${path}: no hex colour`);
    for (const m of src.matchAll(/from '([^']+)'/g))
      assert.ok([...packages, ...relative].includes(m[1]!), `${path}: ${m[1]}`);
  }
  for (const path of [
    './admin/reviews/loading.tsx',
    './admin/reviews/[id]/loading.tsx',
  ])
    assert.match(
      read(path),
      /import \{[^}]*\bCard\b[^}]*\} from '@elzero\/ui'/,
      `${path} imports Card`,
    );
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

// --- AC 9, 12-20, 22, 24, 25: styles.css ---------------------------------------

const header86b =
  '/* Grading queue restyle (86b of #86), from the Figma Admin review queue table.';
const header86a =
  '/* Admin workspace restyle (86a of #86), from the Figma Admin frames.';
const header85c =
  '/* Community restyle (85c of #85), from the Figma Community frames.';
const header85b = '/* Certificate and verification restyle (#85b)';
const header86e = '/* Analytics restyle (86e of #86),';
const css = () => read('./styles.css');
const withoutComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '');
function section86b() {
  const all = css();
  const start = all.indexOf(header86b);
  assert.ok(start >= 0, `styles.css has a section "${header86b}"`);
  assert.equal(all.indexOf(header86b, start + 1), -1, 'only one 86b section');
  const end = all.indexOf(header86e, start);
  const text = end < 0 ? all.slice(start) : all.slice(start, end);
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
    if (head.startsWith('@')) out.push(...parse(inner, head));
    else
      out.push({
        // Quotes are read as single quotes, spaces collapsed.
        selectors: head
          .split(',')
          .map((s) => s.trim().replace(/\s+/g, ' ').replace(/"/g, "'")),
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
      value: m[2]!.trim().replace(/\s+/g, ' ').replace(/"/g, "'"),
    })),
  );
const selMatch = (selectors: string[], sel: RegExp) =>
  selectors.some((s) => sel.test(s));
const base = (at: string) => at === '';
const narrowTable = (at: string) => /max-width:\s*44\.9375rem/.test(at);
/** The last value of `prop` for a selector matching `sel` (file order). */
const last = (
  decls: Decl[],
  sel: RegExp,
  prop: string,
  when: (at: string) => boolean = base,
) =>
  decls
    .filter((d) => when(d.at) && selMatch(d.selectors, sel) && d.prop === prop)
    .at(-1)?.value;
const oneOf = (value: string | undefined, ok: string[], what: string) =>
  assert.ok(ok.includes(value ?? ''), `${what}: ${value} is not one of ${ok}`);
const sectionDecls = () => declsOf(parse(section86b().rules));
const fileDecls = () => declsOf(parse(withoutComments(css())));
function assertDecls(
  decls: Decl[],
  sel: RegExp,
  want: Record<string, string | string[]>,
  when: (at: string) => boolean = base,
) {
  for (const [prop, value] of Object.entries(want))
    oneOf(
      last(decls, sel, prop, when),
      Array.isArray(value) ? value : [value],
      `${sel} { ${prop} }`,
    );
}
/** A selector under .admin-content whose last part matches `tail`. */
const scoped = (tail: string) =>
  new RegExp(`^\\.admin-content\\b[^,]*\\s${tail}$`);
const r12 = ['12px', '0.75rem'];
const r8 = ['8px', '0.5rem'];
const mono = /^ui-monospace, 'SF Mono', Menlo, Consolas, monospace$/;

const newClasses86b = [
  'admin-header-intro',
  'admin-queue-card',
  'admin-review-card',
  'admin-score-card',
  'admin-final-card',
];

test('AC24: one 86b section, last in styles.css, after the 86a, 85c and 85b sections, with a header no other section test sees as a section', () => {
  const { all, start, text } = section86b();
  for (const earlier of [header85b, header85c, header86a])
    assert.ok(
      all.indexOf(earlier) >= 0 && all.indexOf(earlier) < start,
      `${earlier} comes first`,
    );
  assert.equal(
    /\n\/\* [^\n]*\(#\d+/.exec(text),
    null,
    'no numbered section header after the 86b header',
  );
  const headerLine = text.slice(0, text.indexOf('\n'));
  assert.doesNotMatch(headerLine, /\(#\d/, 'no "(#" + digit in the header');
  // The 85b, 85c and 86a "last section" checks still hold.
  const after85b = all.slice(all.indexOf(header85b) + header85b.length);
  assert.equal(
    /\n\/\* [^\n]*\(#(?!85b\b|128\b|83c\b|179\b)\d+/.exec(after85b),
    null,
  );
  for (const earlier of [header85c, header86a])
    assert.equal(
      /\n\/\* [^\n]*\(#(?!128\b|83c\b|179\b)\d+/.exec(
        all.slice(all.indexOf(earlier)),
      ),
      null,
    );
});

test('AC24: styles.css before the 86b section is byte for byte the abdy/86 file (append only)', () => {
  const { all, start } = section86b();
  // sha256 of styles.css on abdy/86 (132ef89), trailing whitespace trimmed.
  assert.equal(
    sha(all.slice(0, start).trimEnd()),
    adminReviewsRestyle.stylesBefore86b,
  );
});

test('AC24: the 86b section styles every new class, and only it does', () => {
  const { all, start, rules } = section86b();
  const before = withoutComments(all.slice(0, start));
  for (const name of newClasses86b) {
    assert.match(rules, new RegExp(`\\.${escapeRe(name)}(?![\\w-])`), name);
    assert.doesNotMatch(
      before,
      new RegExp(`\\.${escapeRe(name)}(?![\\w-])`),
      `${name} is styled only in the 86b section`,
    );
  }
});

test('AC25: the 86b section uses logical properties, :root tokens, scale radii and no order, motion, opacity, custom property, white-space, foreign selector or 719px query', () => {
  const { all, rules: text } = section86b();
  const physical =
    /(?:^|[;{\s])(margin-(?:left|right|top|bottom)|padding-(?:left|right|top|bottom)|border-(?:left|right|top|bottom)(?:-[a-z]+)?|left|right|top|bottom|(?:min-|max-)?(?:width|height))\s*:/;
  for (const rule of parse(text))
    for (const line of rule.body.split('\n'))
      assert.doesNotMatch(line, physical, line.trim());
  assert.doesNotMatch(text, /float:\s*(left|right)|text-align:\s*(left|right)/);
  assert.doesNotMatch(text, /#[0-9a-f]{3,8}\b/i, 'no hex colour');
  assert.doesNotMatch(
    text,
    /\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix)\(/i,
  );
  const named =
    /\b(white|black|red|green|blue|yellow|orange|purple|pink|gray|grey|silver|navy|teal|maroon|olive|lime|aqua|fuchsia|brown|gold|beige|ivory|azure|coral|crimson|indigo|khaki|lavender|magenta|cyan|tan|violet)\b/i;
  for (const rule of parse(text))
    for (const m of rule.body.matchAll(/([a-z-]+)\s*:\s*([^;]+)/g)) {
      if (/color|background|border|outline|fill|stroke|shadow/.test(m[1]!))
        assert.doesNotMatch(m[2]!, named, `${m[1]}: ${m[2]}`);
      if (/^border(-[a-z]+)*-radius$/.test(m[1]!))
        for (const part of m[2]!.trim().split(/\s+/))
          oneOf(
            part,
            [
              '0',
              '50%',
              '8px',
              '12px',
              '16px',
              '28px',
              '9999px',
              '0.5rem',
              '0.75rem',
              '1rem',
              '1.75rem',
            ],
            `radius in ${rule.selectors}`,
          );
      if (m[1] === 'opacity')
        assert.ok(
          rule.selectors.every((s) =>
            /:disabled|\[disabled\]|\[aria-disabled/.test(s),
          ),
          `opacity only on disabled controls: ${rule.selectors}`,
        );
    }
  assert.doesNotMatch(text, /(^|[;{\s])order\s*:/, 'no order');
  assert.doesNotMatch(text, /transition|animation|@keyframes/, 'no motion');
  assert.doesNotMatch(text, /(^|[;{\s])--[\w-]+\s*:/, 'no custom property');
  assert.doesNotMatch(text, /--change-/, 'no --change-* property');
  assert.doesNotMatch(text, /outline:\s*(none|0)\b/, 'focus ring kept');
  assert.doesNotMatch(
    text,
    /white-space/,
    'the feedback keeps its pre-wrap rule',
  );
  assert.doesNotMatch(text, /@media print|@page/, 'no print rules');
  for (const rule of parse(text))
    for (const selector of rule.selectors) {
      assert.match(
        selector,
        /\.admin-content\b/,
        `${selector} is scoped under .admin-content`,
      );
      assert.doesNotMatch(
        selector,
        /analytics|achievements-|habits-|friend|certificate-|community-|admin-modal|admin-dialog|dialog/,
        selector,
      );
    }
  for (const m of text.matchAll(/@media[^{]*/g)) {
    assert.doesNotMatch(m[0], /max-width:\s*719px/, 'no 719px query');
    assert.doesNotMatch(m[0], /width\s*[<>]/, 'min-width / max-width only');
    assert.match(
      m[0],
      /^@media \((?:min|max)-width:\s*[\d.]+(?:px|rem|em)\)\s*$/,
      m[0],
    );
  }
  const root = /(?:^|\n):root\s*\{([^}]*)\}/.exec(all)?.[1] ?? '';
  const used = new Set(
    [...text.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1]!),
  );
  assert.ok(used.size > 0, 'uses theme variables');
  for (const name of used)
    assert.match(root, new RegExp(`${name}\\s*:`), `${name} is in :root`);
});

// The compounds of a selector, combinators dropped.
const compounds = (selector: string) =>
  selector
    .replace(/\s*[>+~]\s*/g, ' ')
    .trim()
    .split(' ');
test('AC25: the 86b section declares nothing on the selector shapes the 86a tests pin, and never styles the dialog facts', () => {
  const anywhere =
    /\.(eyebrow|admin-subnav|admin-card-head|admin-versions|admin-version-meta|admin-change|admin-audit|admin-confirm|admin-decisions|admin-catalog|admin-comparison|admin-badge)(?![\w-])/;
  const lastExact = new Set([
    'h1',
    '.admin-header',
    '.admin-header-roles',
    '.admin-card',
    'input',
    "input:not([type='file'])",
    "input[type='text']",
    "input[type='file']",
    'select',
    'textarea',
    '.admin-back',
    '.admin-page',
    '.admin-page.admin-content',
    '.admin-content.admin-page',
  ]);
  for (const rule of parse(section86b().rules))
    for (const selector of rule.selectors) {
      const parts = compounds(selector);
      const lastPart = parts.at(-1)!;
      const previous = parts.at(-2) ?? '';
      assert.doesNotMatch(selector, anywhere, selector);
      assert.equal(
        lastExact.has(lastPart),
        false,
        `${selector}: pinned by 86a`,
      );
      assert.ok(
        !(previous === '.admin-card' && /^(p|h2|h3)$/.test(lastPart)),
        `${selector}: .admin-card p/h2/h3 is pinned by 86a`,
      );
      assert.doesNotMatch(
        lastPart,
        /\[aria-invalid='true'\]|:focus-visible|\.ui-button(?![\w-])|\.alert(?![\w-])/,
        `${selector}: pinned by 86a`,
      );
      if (/\.admin-facts(?![\w-])/.test(selector))
        assert.match(
          selector,
          /\.admin-card\b[^,]*\.admin-facts/,
          `${selector}: facts only inside cards`,
        );
    }
});

test('AC9/AC12: the intro is flush, muted and 60ch wide; the new cards only get min-inline-size: 0', () => {
  const d = sectionDecls();
  const intro =
    /^\.admin-content\b[^,]*\.admin-header\b[^,]*\s\.admin-header-intro$/;
  oneOf(
    last(d, intro, 'margin') ?? last(d, intro, 'margin-block'),
    ['0'],
    'intro margin',
  );
  assertDecls(d, intro, {
    color: 'var(--muted)',
    'font-size': '0.9375rem',
    'max-inline-size': '60ch',
  });
  for (const name of newClasses86b.slice(1)) {
    const sel = new RegExp(
      `^\\.admin-content\\b[^,]*\\.${name}(?![\\w-])[^\\s,]*$`,
    );
    const own = d.filter((x) => selMatch(x.selectors, sel));
    assert.ok(own.length > 0, `.${name} has a rule`);
    assert.equal(last(d, sel, 'min-inline-size'), '0', `.${name}`);
    for (const x of own)
      assert.equal(
        x.prop,
        'min-inline-size',
        `.${name} sets only min-inline-size`,
      );
  }
});

test('AC13: queue and score tables sit in a bordered radius-12 wrapper with a tonal header row, padded bottom-bordered rows and mono ids', () => {
  const d = sectionDecls();
  const wrapSel = scoped('\\.admin-table-wrap');
  oneOf(last(d, wrapSel, 'margin'), ['0'], 'wrapper margin');
  assertDecls(d, wrapSel, {
    border: '1px solid var(--border)',
    'border-radius': r12,
  });
  oneOf(
    last(d, wrapSel, 'overflow-x') ??
      last(d, wrapSel, 'overflow-inline') ??
      last(d, wrapSel, 'overflow'),
    ['auto'],
    'wrapper scrolls inside itself',
  );
  const cell = (tag: string) =>
    new RegExp(`^\\.admin-content\\b[^,:]*\\.admin-table\\b[^,:]*\\s${tag}$`);
  for (const tag of ['th', 'td'])
    assertDecls(d, cell(tag), {
      'padding-block': '0.75rem',
      'padding-inline': '1rem',
      'border-block-end': '1px solid var(--border)',
      'vertical-align': 'middle',
      'text-align': 'start',
    });
  assertDecls(d, cell('th'), {
    background: 'var(--surface-container)',
    color: 'var(--muted)',
    'font-size': '0.8rem',
    'font-weight': '700',
  });
  assertDecls(d, cell('td'), {
    'font-size': '0.875rem',
    'overflow-wrap': 'anywhere',
  });
  oneOf(
    last(
      d,
      /^\.admin-content\b[^,]*\.admin-table\b[^,]*\stbody tr:last-child td$/,
      'border-block-end',
    ),
    ['0', 'none'],
    'last row has no bottom border',
  );
  const id = /^\.admin-content\b[^,]*\.admin-table\b[^,]*\sbdi\.mono$/;
  assert.match(last(d, id, 'font-family') ?? '', mono, 'mono id stack');
  assert.equal(last(d, id, 'font-size'), '0.8rem');
});

test('AC14: below 720px the stacked rows sit inside the wrapper (44.9375rem block); the first 719px block and the 2.75rem table buttons stay', () => {
  const d = sectionDecls();
  assert.equal(
    last(
      d,
      /^\.admin-content\b[^,]*\.admin-table\b[^,]*\str$/,
      'padding-inline',
      narrowTable,
    ),
    '1rem',
  );
  oneOf(
    last(
      d,
      /^\.admin-content\b[^,]*\.admin-table\b[^,]*\stbody tr:last-child$/,
      'border-block-end',
      narrowTable,
    ),
    ['0', 'none'],
    'last stacked row',
  );
  const all = css();
  assert.equal(
    all.match(/@media \(max-width: 719px\)/g)?.length ?? 0,
    (
      all.slice(0, section86b().start).match(/@media \(max-width: 719px\)/g) ??
      []
    ).length,
  );
  assert.equal(
    last(fileDecls(), /^\.admin-table \.ui-button$/, 'min-block-size'),
    '2.75rem',
  );
});

test('AC15/AC16: Overdue is a radius-8 warning-soft chip in --text; Continue is a 2.75rem pill', () => {
  const d = sectionDecls();
  const overdue = scoped('\\.admin-overdue');
  assertDecls(d, overdue, {
    display: 'inline-flex',
    'align-items': 'center',
    'margin-block-start': '0.25rem',
    'padding-block': '0.125rem',
    'padding-inline': '0.5rem',
    border: ['0', 'none'],
    'border-radius': r8,
    background: 'var(--warning-soft)',
    color: 'var(--text)',
    'font-size': '0.75rem',
    'font-weight': '700',
  });
  assertDecls(d, scoped('\\.admin-link-button'), {
    'border-radius': '9999px',
    'padding-inline': '1rem',
    'min-block-size': '2.75rem',
  });
});

test('AC17: review facts are bordered radius-12 tonal tiles in the auto-fit grid; the feedback keeps pre-wrap', () => {
  const d = sectionDecls();
  const facts = /^\.admin-content\b[^,]*\.admin-card\b[^,]*\s\.admin-facts$/;
  assertDecls(d, facts, { margin: '0', display: 'grid', gap: '0.5rem' });
  assert.equal(
    last(d, /\.admin-facts$/, 'grid-template-columns'),
    undefined,
    'review facts keep their columns',
  );
  assert.equal(
    last(fileDecls(), /\.admin-review-facts$/, 'grid-template-columns'),
    'repeat(auto-fit, minmax(min(100%, 14rem), 1fr))',
  );
  const tile =
    /^\.admin-content\b[^,]*\.admin-card\b[^,]*\s\.admin-facts(?: >)? div$/;
  assertDecls(d, tile, {
    'min-inline-size': '0',
    'padding-block': '0.625rem',
    'padding-inline': '0.75rem',
    border: '1px solid var(--border)',
    'border-radius': r12,
    background: 'var(--surface-container-low)',
  });
  const dt =
    /^\.admin-content\b[^,]*\.admin-card\b[^,]*\s\.admin-facts\b[^,]*\sdt$/;
  assertDecls(d, dt, { color: 'var(--muted)', 'font-size': '0.8rem' });
  const dd =
    /^\.admin-content\b[^,]*\.admin-card\b[^,]*\s\.admin-facts\b[^,]*\sdd$/;
  assertDecls(d, dd, {
    margin: '0',
    'font-weight': '600',
    'overflow-wrap': 'anywhere',
  });
  assert.match(css(), /\.admin-feedback-text \{\s*white-space: pre-wrap;/);
});

test('AC18: notes are bordered radius-12 tonal tiles with a 4px outline edge; check results are a tight list', () => {
  const d = sectionDecls();
  const note = scoped('\\.admin-note');
  assertDecls(d, note, {
    margin: '0',
    display: 'grid',
    gap: '0.5rem',
    'padding-block': '0.75rem',
    'padding-inline': '1rem',
    border: '1px solid var(--border)',
    'border-inline-start': '4px solid var(--outline)',
    'border-radius': r12,
    background: 'var(--surface-container-low)',
  });
  // The edge is declared after the border shorthand, so it wins.
  const order = d.filter((x) => selMatch(x.selectors, note));
  const edge = order.findLastIndex((x) => x.prop === 'border-inline-start');
  const border = order.findLastIndex((x) => x.prop === 'border');
  assert.ok(edge > border, 'border-inline-start after border');
  assertDecls(d, scoped('\\.admin-check-results'), {
    margin: '0',
    display: 'grid',
    gap: '0.25rem',
    'padding-inline-start': '1.25rem',
  });
});

/** [ids, classes/attributes/pseudo-classes, elements] of one selector. */
function specificity(selector: string): [number, number, number] {
  const s = selector
    .replace(/::[\w-]+/g, ' ')
    .replace(/:not\(([^)]*)\)/g, ' $1');
  const ids = (s.match(/#[\w-]+/g) ?? []).length;
  const classes =
    (s.match(/\.[\w-]+/g) ?? []).length +
    (s.match(/\[[^\]]*\]/g) ?? []).length +
    (s.match(/:[\w-]+/g) ?? []).length;
  const elements = (
    s.replace(/\[[^\]]*\]/g, '').match(/(?:^|[\s>+~])[a-z][\w-]*/gi) ?? []
  ).length;
  return [ids, classes, elements];
}
const atLeast = (a: number[], b: number[]) => {
  for (let i = 0; i < 3; i += 1) if (a[i] !== b[i]) return a[i]! > b[i]!;
  return true;
};

test('AC19: score inputs stay short over the 86a full-width field rule; the total is a bordered radius-12 tile that fits its text', () => {
  const d = sectionDecls();
  const number =
    /^\.admin-content\b[^,]*\.admin-score-form\b[^,]*input\[type='number'\]$/;
  assert.equal(last(d, number, 'inline-size'), 'min(100%, 8rem)');
  const selector = d
    .filter((x) => selMatch(x.selectors, number) && x.prop === 'inline-size')
    .at(-1)!
    .selectors.find((s) => number.test(s))!;
  assert.ok(
    atLeast(
      specificity(selector),
      specificity(".admin-content .admin-form .field input:not([type='file'])"),
    ),
    `${selector} wins over the 86a field rule`,
  );
  assertDecls(d, scoped('\\.admin-total'), {
    'inline-size': 'fit-content',
    margin: '0',
    'padding-block': '0.5rem',
    'padding-inline': '0.75rem',
    border: '1px solid var(--border)',
    'border-radius': r12,
    background: 'var(--surface-container-low)',
  });
});

test('AC20: the back link, alerts and the empty result line keep the 86a and 37a rules', () => {
  const d = fileDecls();
  assert.equal(last(d, /^\.admin-back$/, 'display'), 'inline-flex');
  assert.equal(last(d, /^\.admin-back$/, 'min-block-size'), '2.75rem');
  assert.equal(last(d, /^\.admin-result:empty$/, 'border'), '0');
  assert.equal(last(d, /^\.admin-result:empty$/, 'padding'), '0');
});
