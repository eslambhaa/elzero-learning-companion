import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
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
  placementReviewDetailSchema,
  placementReviewQueueSchema,
  type PlacementReviewDetail,
} from '@elzero/shared';

// Issue 117, part 117b: the reviewer's placement practicals on
// /admin/reviews and their review page /admin/reviews/placement/[attemptId].
// Spec: .abdy/jobs/117/spec2.md §5 (AC23, AC24) and the reviewer note on
// bidi controls; test list: .abdy/jobs/117/tests-b.md.
// Contract (beyond the spec text):
// - api-client.ts exports getPlacementReviews(), getPlacementReview(id),
//   claimPlacementReview(id), releasePlacementReview(id) and
//   finalizePlacementReview(id, body), on the grading queue's ReviewResult
//   and ReviewError.
// - admin/reviews/placement-actions.ts ('use server') exports
//   claimPlacementReviewAction(id), releasePlacementReviewAction(id) and
//   finalizePlacementReviewAction(id, body).
// - admin/reviews/placement-queue.tsx exports PlacementQueueView({ locale,
//   queue, actions: { claim }, now }); the queue page renders it after the
//   assignment queue, for reviewers, when the assignment queue loaded.
// - admin/reviews/placement/answer-text.tsx exports answerParts(answer),
//   hiddenCount(answer) and AnswerText({ answer, labelledBy }).
// - admin/reviews/placement/[attemptId]/placement-review-view.tsx exports
//   PlacementReviewView({ locale, review, error, actions: { release,
//   finalize } }) and previewScore(review, ticks).
// - admin/placement-reviews-copy.ts exports adminPlacementReviewsCopy.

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
const sessionValue = 'session-value-117b-review';
const requireHere = createRequire(import.meta.url);
const stub = (path: string, exports: Record<string, unknown>) => {
  const filename = fileURLToPath(new URL(path, import.meta.url));
  requireHere.cache[filename] = {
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
const revalidated: string[] = [];
const nextCache = requireHere.resolve('next/cache');
requireHere.cache[nextCache] = {
  id: nextCache,
  filename: nextCache,
  loaded: true,
  exports: {
    revalidatePath: (path: string) => {
      revalidated.push(path);
    },
    revalidateTag: () => undefined,
    unstable_noStore: () => undefined,
  },
} as never;

type Mod = Record<string, unknown>;
const load = (path: string) => import(path) as Promise<Mod>;
async function exported<T>(path: string, name: string): Promise<T> {
  const mod = await load(path);
  assert.equal(typeof mod[name], 'function', `${path} exports ${name}`);
  return mod[name] as T;
}
const router = {
  back: () => undefined,
  forward: () => undefined,
  refresh: () => undefined,
  push: () => undefined,
  replace: () => undefined,
  prefetch: () => undefined,
};
const wrap = (element: ReactNode) =>
  renderToStaticMarkup(
    createElement(
      AppRouterContext.Provider,
      { value: router as never },
      element,
    ),
  ).replace(/<!-- -->/g, '');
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
const decode = (html: string) =>
  html
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
const textOf = (html: string) =>
  decode(
    html
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  );
const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');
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
const classAt = (html: string, name: string) =>
  new RegExp(
    `<[a-zA-Z][\\w-]*\\b[^>]*\\bclass="(?:[^"]*\\s)?${name}(?:\\s[^"]*)?"`,
  ).exec(html)?.index ?? -1;
const hasClass = (html: string, name: string) => classAt(html, name) >= 0;
function byClass(html: string, name: string): string {
  const at = classAt(html, name);
  assert.ok(at >= 0, `no .${name}`);
  return outer(html, at);
}
function allByClass(html: string, name: string): string[] {
  const found: string[] = [];
  let rest = html;
  for (let at = classAt(rest, name); at >= 0; at = classAt(rest, name)) {
    const element = outer(rest, at);
    found.push(element);
    rest = rest.slice(at + element.length);
  }
  return found;
}
const attr = (attrs: string, name: string) =>
  attrs.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`, 'i'))?.[1];
const tags = (html: string, tag: string) =>
  [...html.matchAll(new RegExp(`<${tag}\\b([^>]*)>`, 'g'))].map((m) => m[1]!);
const buttons = (html: string) =>
  [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map((m) => ({
    attrs: m[1]!,
    text: textOf(m[2]!),
  }));
const links = (html: string) =>
  [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map((m) => ({
    href: attr(m[1]!, 'href') ?? '',
    text: textOf(m[2]!),
  }));
const sourcesIn = (dir: string): [string, string][] => {
  const root = new URL(dir, import.meta.url);
  return readdirSync(root).flatMap((name): [string, string][] => {
    const path = `${dir}${name}`;
    if (statSync(new URL(path, import.meta.url)).isDirectory())
      return sourcesIn(`${path}/`);
    return /\.tsx?$/.test(name) ? [[path, read(path)]] : [];
  });
};

// --- Fixtures ----------------------------------------------------------------

const attemptA = '0d6f3e1a-7c2b-4e5f-9a8b-1c2d3e4f5a6b';
const attemptB = '9e8d7c6b-5a49-4382-a716-152433221100';
const learnerId = '11111111-2222-4333-8444-555555555555';
const queueBody = (over: Record<string, unknown>[] = []) =>
  placementReviewQueueSchema.parse({
    reviews: [
      {
        attemptId: attemptA,
        stageKey: 'html',
        state: 'review_needed',
        dueAt: '2026-12-10T10:00:00.000Z',
        createdAt: '2026-12-07T10:00:00.000Z',
        claimedByMe: false,
      },
      {
        attemptId: attemptB,
        stageKey: 'css',
        state: 'claimed',
        dueAt: '2099-12-31T10:00:00.000Z',
        createdAt: '2026-12-08T10:00:00.000Z',
        claimedByMe: true,
      },
      ...over,
    ],
  });
const rlo = '\u202e';
const lri = '\u2066';
const pdi = '\u2069';
const trickyAnswer = `<script>alert(1)</script>\nif (isAdmin) { ${rlo}/* end */${lri} }${pdi}\n\tdone`;
const detailBody = (over: Partial<PlacementReviewDetail> = {}) =>
  placementReviewDetailSchema.parse({
    attemptId: attemptA,
    stageKey: 'html',
    dueAt: '2026-12-10T10:00:00.000Z',
    questions: [
      {
        questionKey: 'card-layout',
        prompt: 'Build a card.\nUse <article>.',
        rubric: [
          { key: 'semantic', observation: 'Uses an <article> element' },
          { key: 'heading', observation: 'Has one heading' },
        ],
        answer: trickyAnswer,
      },
      {
        questionKey: 'nav-list',
        prompt: 'Mark up a navigation list.',
        rubric: [{ key: 'list', observation: 'Links are in a list' }],
        answer: '<nav><ul><li><a href="/">Home</a></li></ul></nav>',
      },
    ],
    ...over,
  });
const reviewer = {
  roles: {
    admin: false,
    editor: false,
    publisher: false,
    reviewer: true,
    moderator: false,
  },
};
const notReviewer = { roles: { ...reviewer.roles, reviewer: false } };
const emptyGradingQueue = {
  reviews: [],
  checks: [],
  reviewsMore: false,
  checksMore: false,
};

// --- Fetch stub ----------------------------------------------------------------

type Answer = number | { problem: [number, string] } | object;
type Api = {
  me: Answer;
  queue?: Answer;
  placement?: Answer;
  detail?: Answer;
};
type Call = { url: string; init: RequestInit };
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const problem = (status: number, code: string) =>
  json(status, { code, message: code, requestId: 'r' });
const answer = (value: Answer | undefined) =>
  value === undefined
    ? problem(404, 'not_found')
    : typeof value === 'number'
      ? problem(value, 'error')
      : 'problem' in value
        ? problem(...(value as { problem: [number, string] }).problem)
        : json(200, value);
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
    state.signedIn = true;
  }
}
const pageApi = (api: Api) => (call: Call) => {
  const path = new URL(call.url).pathname;
  if (path === '/v1/admin/me') return answer(api.me);
  if (path === '/v1/review-queue') return answer(api.queue);
  if (path === '/v1/placement-reviews') return answer(api.placement);
  if (path.startsWith('/v1/placement-reviews/')) return answer(api.detail);
  return problem(404, 'not_found');
};
async function renderPage(path: string, props: unknown = {}) {
  const mod = await load(path);
  assert.equal(typeof mod.default, 'function', `${path} default export`);
  const element = await (mod.default as (p: unknown) => Promise<ReactNode>)(
    props,
  );
  return wrap(await expand(element));
}
async function queuePage(locale: Locale, api: Api) {
  state.locale = locale;
  return withFetch(pageApi(api), () => renderPage('./admin/reviews/page'));
}
async function detailPage(locale: Locale, api: Api, id = attemptA) {
  state.locale = locale;
  return withFetch(pageApi(api), () =>
    renderPage('./admin/reviews/placement/[attemptId]/page', {
      params: Promise.resolve({ attemptId: id }),
    }),
  );
}
const callsOf = (calls: Call[]) =>
  calls
    .map(
      (c) =>
        `${(c.init.method ?? 'GET').toUpperCase()} ${new URL(c.url).pathname}`,
    )
    .sort();
type Copy = {
  queue: Record<string, string> & { states: Record<string, string> };
  review: Record<string, unknown> & Record<string, string>;
  errors: Record<string, string>;
};
async function copy(locale: Locale): Promise<Copy> {
  const { adminPlacementReviewsCopy } = await load(
    './admin/placement-reviews-copy',
  );
  assert.ok(adminPlacementReviewsCopy, 'adminPlacementReviewsCopy');
  return (adminPlacementReviewsCopy as Record<Locale, Copy>)[locale];
}
/** The Card labelled by the h2 whose text is `title`. */
function card(html: string, title: string): string {
  const h2 = [...html.matchAll(/<h2\b([^>]*)>([\s\S]*?)<\/h2>/g)].find(
    (m) => textOf(m[2]!) === title,
  );
  assert.ok(h2, `no h2 "${title}"`);
  const id = attr(h2[1]!, 'id');
  assert.ok(id, `h2 "${title}" has no id`);
  const at = html.indexOf(`aria-labelledby="${id}"`);
  assert.ok(at >= 0, `nothing is labelled by "${title}"`);
  return outer(html, html.lastIndexOf('<', at));
}

// --- R1: API client ------------------------------------------------------------

type Fn = (...args: unknown[]) => Promise<Record<string, unknown>>;

test('R1: the five placement review functions call their routes with the bearer, no-store and a timeout; writes are POSTs, only finalize has a body', async () => {
  const detail = detailBody();
  const body = {
    criteria: { 'card-layout': { semantic: true, heading: false } },
    feedback: null,
  };
  const cases: [string, unknown[], Response, string, string, unknown][] = [
    [
      'getPlacementReviews',
      [],
      json(200, queueBody()),
      'GET',
      '/v1/placement-reviews',
      undefined,
    ],
    [
      'getPlacementReview',
      [attemptA.toUpperCase()],
      json(200, detail),
      'GET',
      `/v1/placement-reviews/${attemptA}`,
      undefined,
    ],
    [
      'claimPlacementReview',
      [attemptA],
      json(200, { state: 'claimed' }),
      'POST',
      `/v1/placement-reviews/${attemptA}/claim`,
      undefined,
    ],
    [
      'releasePlacementReview',
      [attemptA],
      json(200, { state: 'review_needed' }),
      'POST',
      `/v1/placement-reviews/${attemptA}/release`,
      undefined,
    ],
    [
      'finalizePlacementReview',
      [attemptA, body],
      json(200, { verdict: 'pass' }),
      'POST',
      `/v1/placement-reviews/${attemptA}/finalize`,
      body,
    ],
  ];
  for (const [name, args, response, method, path, sent] of cases) {
    const fn = await exported<Fn>('./api-client', name);
    const { result, calls } = await withFetch(
      () => response.clone(),
      () => fn(...args),
    );
    assert.equal(result.ok, true, name);
    assert.equal(calls.length, 1, name);
    const call = calls[0]!;
    assert.equal(new URL(call.url).pathname, path, name);
    assert.equal((call.init.method ?? 'GET').toUpperCase(), method, name);
    const headers = new Headers(call.init.headers);
    assert.equal(headers.get('authorization'), `Bearer ${sessionValue}`, name);
    assert.equal(call.init.cache, 'no-store', name);
    assert.ok(call.init.signal instanceof AbortSignal, `${name}: timeout`);
    if (sent === undefined) {
      assert.equal(call.init.body, undefined, `${name}: no body`);
      assert.equal(
        headers.get('content-type'),
        null,
        `${name}: no content type`,
      );
    } else {
      assert.deepEqual(JSON.parse(String(call.init.body)), sent, name);
      assert.equal(headers.get('content-type'), 'application/json');
    }
  }
});

test('R1: a bad attempt id makes no request, and every problem maps to a grading queue error key', async () => {
  for (const name of [
    'getPlacementReview',
    'claimPlacementReview',
    'releasePlacementReview',
    'finalizePlacementReview',
  ]) {
    const fn = await exported<Fn>('./api-client', name);
    for (const bad of ['not-a-uuid', `${attemptA}/../x`, '']) {
      const { result, calls } = await withFetch(
        () => json(200, {}),
        () => fn(bad, { criteria: {}, feedback: null }),
      );
      assert.deepEqual(result, { ok: false, error: 'review_not_found' }, name);
      assert.equal(calls.length, 0, `${name}: no request for ${bad}`);
    }
  }
  const claim = await exported<Fn>('./api-client', 'claimPlacementReview');
  for (const [response, error] of [
    [problem(403, 'review_forbidden'), 'review_forbidden'],
    [problem(404, 'review_not_found'), 'review_not_found'],
    [problem(409, 'review_conflict'), 'review_conflict'],
    [problem(400, 'invalid_request'), 'invalid_request'],
    [problem(429, 'rate_limited'), 'rate_limited'],
    [problem(401, 'unauthenticated'), 'unauthenticated'],
    [problem(503, 'service_unavailable'), 'unavailable'],
    [problem(500, 'internal_error'), 'unavailable'],
    [json(200, { state: 'finalized' }), 'unavailable'],
  ] as const) {
    const { result } = await withFetch(
      () => response.clone(),
      () => claim(attemptA),
    );
    assert.deepEqual(result, { ok: false, error }, error);
  }
  const get = await exported<Fn>('./api-client', 'getPlacementReviews');
  const leaky = await withFetch(
    () =>
      json(200, {
        reviews: [{ ...queueBody().reviews[0], userId: learnerId }],
      }),
    () => get(),
  );
  assert.deepEqual(
    leaky.result,
    { ok: false, error: 'unavailable' },
    'a row with a learner id is refused by the strict schema',
  );
});

// --- R2: server actions ----------------------------------------------------------

test('R2: the actions check the id and the finalize body before any request, lower-case the claimed id and revalidate the queue on finalize only', async () => {
  const path = './admin/reviews/placement-actions';
  const source = read(`${path}.ts`);
  assert.match(source, /^'use server';/);
  assert.deepEqual(
    [...source.matchAll(/export\s+async\s+function\s+(\w+)/g)]
      .map((m) => m[1])
      .sort(),
    [
      'claimPlacementReviewAction',
      'finalizePlacementReviewAction',
      'releasePlacementReviewAction',
    ],
  );
  const claim = await exported<Fn>(path, 'claimPlacementReviewAction');
  const release = await exported<Fn>(path, 'releasePlacementReviewAction');
  const finalize = await exported<Fn>(path, 'finalizePlacementReviewAction');
  for (const fn of [claim, release, finalize]) {
    const { result, calls } = await withFetch(
      () => json(200, {}),
      () => fn('nope', { criteria: {}, feedback: null }),
    );
    assert.deepEqual(result, { ok: false, error: 'review_not_found' });
    assert.equal(calls.length, 0);
  }
  for (const body of [
    { criteria: { q: { c: 'yes' } }, feedback: null },
    { criteria: {}, feedback: 'x'.repeat(10001) },
    { criteria: {}, feedback: null, score: 100 },
    { criteria: {} },
  ]) {
    const { result, calls } = await withFetch(
      () => json(200, { verdict: 'pass' }),
      () => finalize(attemptA, body),
    );
    assert.deepEqual(result, { ok: false, error: 'invalid_request' });
    assert.equal(calls.length, 0, JSON.stringify(body));
  }
  revalidated.length = 0;
  const claimed = await withFetch(
    () => json(200, { state: 'claimed' }),
    () => claim(attemptA.toUpperCase()),
  );
  assert.deepEqual(claimed.result, { ok: true, data: { attemptId: attemptA } });
  const released = await withFetch(
    () => json(200, { state: 'review_needed' }),
    () => release(attemptA),
  );
  assert.deepEqual(released.result, {
    ok: true,
    data: { state: 'review_needed' },
  });
  assert.deepEqual(revalidated, []);
  const body = {
    criteria: { 'card-layout': { semantic: true } },
    feedback: 'Fine.',
  };
  const done = await withFetch(
    () => json(200, { verdict: 'fail' }),
    () => finalize(attemptA, body),
  );
  assert.deepEqual(done.result, { ok: true, data: { verdict: 'fail' } });
  assert.deepEqual(JSON.parse(String(done.calls[0]!.init.body)), body);
  assert.deepEqual(revalidated, ['/admin/reviews']);
  const refused = await withFetch(
    () => problem(409, 'review_conflict'),
    () => finalize(attemptA, body),
  );
  assert.deepEqual(refused.result, { ok: false, error: 'review_conflict' });
});

// --- R3: the list on /admin/reviews ------------------------------------------------

test('R3 (AC23): reviewers see "Placement practicals" after the assignment queue, in the same table style, with stage, due date, state and Claim or Open', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const { result: html, calls } = await queuePage(locale, {
      me: reviewer,
      queue: emptyGradingQueue,
      placement: queueBody(),
    });
    assert.deepEqual(callsOf(calls), [
      'GET /v1/admin/me',
      'GET /v1/placement-reviews',
      'GET /v1/review-queue',
    ]);
    const list = card(html, t.queue.title!);
    assert.match(
      list,
      /^<section\b[^>]*class="ui-card[^"]*\badmin-card\b[^"]*\badmin-queue-card\b/,
    );
    const cards = allByClass(html, 'admin-card');
    assert.equal(
      cards.length,
      3,
      `${locale}: the two queue cards, then this one`,
    );
    assert.equal(cards[2], list, 'last');
    assert.ok(byClass(list, 'admin-table-wrap'));
    assert.match(list, /<table class="admin-table admin-queue-table">/);
    assert.equal(
      textOf(list.match(/<caption\b[^>]*>([\s\S]*?)<\/caption>/)![1]!),
      t.queue.caption,
    );
    const rows = [...list.matchAll(/<tr>([\s\S]*?)<\/tr>/g)]
      .slice(1)
      .map((m) => m[1]!);
    assert.equal(rows.length, 2);
    // Row A: waiting, overdue, Claim.
    assert.match(
      rows[0]!,
      /<bdi dir="ltr" class="mono" title="0d6f3e1a-7c2b-4e5f-9a8b-1c2d3e4f5a6b">0d6f3e1a…<\/bdi>/,
    );
    assert.match(rows[0]!, /<bdi dir="ltr" class="mono">html<\/bdi>/);
    assert.ok(textOf(rows[0]!).includes(t.queue.states.review_needed!));
    assert.match(
      rows[0]!,
      /<time dateTime="2026-12-10T10:00:00.000Z">[^<]+<bdi>UTC<\/bdi><\/time>/,
    );
    assert.ok(textOf(byClass(rows[0]!, 'admin-overdue')) === t.queue.overdue);
    const claim = buttons(rows[0]!);
    assert.equal(claim.length, 1);
    assert.equal(claim[0]!.text, t.queue.claim);
    assert.match(claim[0]!.attrs, /class="ui-button ui-button-filled"/);
    // Row B: the caller's own claim, not overdue, Open.
    assert.ok(textOf(rows[1]!).includes(t.queue.states.claimed!));
    assert.ok(!hasClass(rows[1]!, 'admin-overdue'));
    assert.equal(buttons(rows[1]!).length, 0);
    assert.deepEqual(links(rows[1]!), [
      { href: `/admin/reviews/placement/${attemptB}`, text: t.queue.open },
    ]);
    // A polite result line for a failed claim.
    assert.match(
      list,
      /<p tabindex="-1" class="admin-result" role="status" aria-live="polite">/i,
    );
    if (locale === 'ar') assert.match(textOf(list), /[٠-٩]/, 'Arabic digits');
  }
});

test('R3 (AC23): empty, failed and refused states: an empty line, one alert with a reload link, and nothing for non-reviewers or a failed queue', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const empty = (
      await queuePage(locale, {
        me: reviewer,
        queue: emptyGradingQueue,
        placement: { reviews: [] },
      })
    ).result;
    const list = card(empty, t.queue.title!);
    assert.ok(textOf(list).includes(t.queue.empty!));
    assert.equal(tags(list, 'table').length, 0);
    assert.equal(buttons(list).length, 0);
    const failed = (
      await queuePage(locale, {
        me: reviewer,
        queue: emptyGradingQueue,
        placement: 503,
      })
    ).result;
    const failedList = card(failed, t.queue.title!);
    const alert = failedList.match(
      /<p class="alert" role="alert">([\s\S]*?)<\/p>/,
    );
    assert.ok(alert, 'one alert');
    assert.ok(textOf(alert[1]!).includes(t.queue.unavailable!));
    assert.deepEqual(links(alert[1]!), [{ href: '', text: t.queue.reload }]);
    assert.equal(tags(failedList, 'table').length, 0);
    for (const api of [
      {
        me: notReviewer,
        queue: { problem: [403, 'review_forbidden'] },
        placement: { problem: [403, 'review_forbidden'] },
      },
      { me: reviewer, queue: 500, placement: queueBody() },
    ] as Api[]) {
      const html = (await queuePage(locale, api)).result;
      assert.ok(
        !hasClass(html, 'placement-review-queue'),
        JSON.stringify(api.me),
      );
      assert.ok(!textOf(html).includes(t.queue.title!));
    }
  }
});

// --- R4: the review page -------------------------------------------------------------

test('a task written in both languages is shown in the interface language, its criteria too; the ticks keep the same keys', async () => {
  const body = detailBody({
    questions: [
      {
        questionKey: 'nav-list',
        prompt: 'اكتب قائمة',
        promptEn: 'Write a list',
        rubric: [
          {
            key: 'list',
            observation: 'الروابط في قائمة',
            observationEn: 'Links are in a list',
          },
        ],
        answer: '<ul></ul>',
      },
    ],
  });
  for (const [locale, dir, prompt, line, other] of [
    ['ar', 'rtl', 'اكتب قائمة', 'الروابط في قائمة', 'Write a list'],
    ['en', 'ltr', 'Write a list', 'Links are in a list', 'اكتب قائمة'],
  ] as const) {
    const { result: html } = await detailPage(locale, {
      me: reviewer,
      detail: body,
    });
    const shown = byClass(html, 'placement-review-prompt');
    assert.match(shown, new RegExp(`lang="${locale}" dir="${dir}"`));
    assert.ok(shown.includes(prompt));
    assert.ok(html.includes(`lang="${locale}" dir="${dir}">${line}</label>`));
    assert.ok(!html.includes(other));
    assert.match(html, /name="nav-list\.list"/);
  }
});

test('R4 (AC23): the review page shows each task, the answer as escaped text in <pre dir="ltr">, the criteria as labelled checkboxes and a display-only score', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const { result: html, calls } = await detailPage(locale, {
      me: reviewer,
      detail: detailBody(),
    });
    assert.deepEqual(callsOf(calls), [
      'GET /v1/admin/me',
      `GET /v1/placement-reviews/${attemptA}`,
    ]);
    assert.equal((html.match(/<h1\b/g) ?? []).length, 1);
    const tasks = allByClass(html, 'placement-review-task');
    assert.equal(tasks.length, 2);
    const pres = [...html.matchAll(/<pre\b([^>]*)>([\s\S]*?)<\/pre>/g)];
    assert.equal(pres.length, 2, 'one <pre> per answer');
    for (const [, attrs] of pres) {
      assert.equal(attr(attrs!, 'dir'), 'ltr');
      assert.match(attrs!, /class="placement-review-answer"/);
      assert.equal(attr(attrs!, 'tabindex') ?? attr(attrs!, 'tabIndex'), '0');
      const label = attr(attrs!, 'aria-labelledby');
      assert.ok(
        label &&
          textOf(
            html.match(new RegExp(`id="${label}"[^>]*>([\\s\\S]*?)<`))![1]!,
          ) === t.review.answerLabel,
      );
    }
    // Escaped, never markup or a script.
    assert.ok(pres[0]![2]!.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.doesNotMatch(html, /<script\b/);
    assert.doesNotMatch(tasks.join(''), /<nav\b|<article\b|<a\b/);
    assert.ok(pres[1]![2]!.includes('&lt;nav&gt;&lt;ul&gt;'));
    // Line breaks and tabs are kept.
    assert.ok(pres[0]![2]!.includes('\n\tdone'));
    // Prompts are text, with their line breaks.
    const prompt = byClass(tasks[0]!, 'placement-review-prompt');
    assert.match(prompt, /dir="auto"/);
    assert.ok(prompt.includes('Build a card.\nUse &lt;article&gt;.'));
    // Criteria: one fieldset per task, one labelled checkbox per criterion.
    const fieldsets = allByClass(html, 'placement-review-criteria');
    assert.equal(fieldsets.length, 2);
    assert.equal(
      textOf(fieldsets[0]!.match(/<legend>([\s\S]*?)<\/legend>/)![1]!),
      t.review.criteriaLegend,
    );
    const boxes = tags(html, 'input').filter(
      (a) => attr(a, 'type') === 'checkbox',
    );
    assert.equal(boxes.length, 3);
    const labels = boxes.map((box) => {
      const id = attr(box, 'id')!;
      const label = html.match(
        new RegExp(`<label for="${id}"[^>]*>([\\s\\S]*?)</label>`),
      );
      assert.ok(label, `a label for ${id}`);
      assert.doesNotMatch(box, /checked/);
      return textOf(label[1]!);
    });
    assert.deepEqual(labels, [
      'Uses an <article> element',
      'Has one heading',
      'Links are in a list',
    ]);
    // A display-only score: text in a polite line, no input for it.
    const total = byClass(html, 'admin-total');
    assert.match(total, /aria-live="polite"/);
    assert.equal(
      textOf(total),
      `${t.review.score}: ${locale === 'ar' ? '٠ / ١٠٠' : '0 / 100'}`,
    );
    assert.equal(tags(html, 'input').length, 3, 'no score input');
    // Feedback, Release and a Finalize that asks first.
    assert.equal(tags(html, 'textarea').length, 1);
    const shown = buttons(html.replace(/<dialog\b[\s\S]*?<\/dialog>/g, ''));
    assert.deepEqual(
      shown.map((b) => b.text),
      [t.review.finalize, t.review.release],
    );
    assert.equal(attr(shown[0]!.attrs, 'type'), 'submit');
    // The closed dialog renders its title only; its body is in the source.
    const dialog = html.match(/<dialog\b[\s\S]*?<\/dialog>/)?.[0];
    assert.ok(dialog, 'a confirm dialog');
    assert.ok(textOf(dialog).includes(t.review.confirmTitle as string));
    // Nothing names the learner.
    assert.ok(!html.includes(learnerId));
  }
  assert.equal((await copy('en')).review.final, "This can't be changed later.");
  const view = read(
    './admin/reviews/placement/[attemptId]/placement-review-view.tsx',
  );
  const modal = view.slice(
    view.indexOf('<ModalDialog'),
    view.indexOf('</ModalDialog>'),
  );
  assert.match(modal, /open=\{confirming\}/);
  assert.match(modal, /<strong>\{r\.final\}<\/strong>/);
  assert.match(modal, /onClick=\{finalize\}/);
  assert.match(modal, /\{busy \? r\.finalizing : r\.confirm\}/);
  assert.match(modal, /data-autofocus/);
  // Finalize (the form's submit) only opens the dialog; only Confirm sends.
  assert.match(view, /if \(!busy && !tooLong\) setConfirming\(true\);/);
  assert.equal(view.split('actions.finalize(').length - 1, 1);
});

test('R4 (reviewer note): bidi controls and invisible characters are shown as [U+XXXX] marks and counted, never left in the page', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const { result: html } = await detailPage(locale, {
      me: reviewer,
      detail: detailBody(),
    });
    for (const char of [rlo, lri, pdi])
      assert.ok(
        !html.includes(char),
        `U+${char.codePointAt(0)!.toString(16)} removed`,
      );
    const pre = html.match(/<pre\b[^>]*>([\s\S]*?)<\/pre>/)![1]!;
    const marks = allByClass(pre, 'placement-review-hidden').map(textOf);
    assert.deepEqual(marks, ['[U+202E]', '[U+2066]', '[U+2069]']);
    const note = byClass(html, 'placement-review-hidden-note');
    assert.equal(
      textOf(note),
      (t.review.hidden as unknown as (n: string) => string)(
        locale === 'ar' ? '٣' : '3',
      ),
    );
    assert.equal(
      allByClass(html, 'placement-review-hidden-note').length,
      1,
      'only the answer that has some',
    );
  }
  const { answerParts, hiddenCount } = (await load(
    './admin/reviews/placement/answer-text',
  )) as {
    answerParts: (a: string) => unknown[];
    hiddenCount: (a: string) => number;
  };
  assert.deepEqual(answerParts(`a${rlo}b\u200bc\u0007d\te\nf\r\ng\ufeff`), [
    { kind: 'text', text: 'a' },
    { kind: 'hidden', code: 'U+202E' },
    { kind: 'text', text: 'b' },
    { kind: 'hidden', code: 'U+200B' },
    { kind: 'text', text: 'c' },
    { kind: 'hidden', code: 'U+0007' },
    { kind: 'text', text: 'd\te\nf\r\ng' },
    { kind: 'hidden', code: 'U+FEFF' },
  ]);
  for (const char of [
    '\u061c',
    '\u200e',
    '\u200f',
    '\u202a',
    '\u202b',
    '\u202c',
    '\u202d',
    '\u2067',
    '\u2068',
    '\u2060',
  ])
    assert.equal(
      hiddenCount(`x${char}y`),
      1,
      `U+${char.codePointAt(0)!.toString(16)}`,
    );
  assert.equal(
    hiddenCount('قائمة ﻻ عادية\n\tcode'),
    0,
    'ordinary text is untouched',
  );
  assert.deepEqual(answerParts(''), []);
});

test('R4 (review round 1, finding 2): soft hyphen, line and paragraph separators, invisible operators, annotation marks and Tag characters are marked and counted', async () => {
  const { answerParts, hiddenCount } = (await load(
    './admin/reviews/placement/answer-text',
  )) as {
    answerParts: (a: string) => unknown[];
    hiddenCount: (a: string) => number;
  };
  for (const [char, code] of [
    ['\u00ad', 'U+00AD'],
    ['\u180e', 'U+180E'],
    ['\u2028', 'U+2028'],
    ['\u2029', 'U+2029'],
    ['\u2061', 'U+2061'],
    ['\u2062', 'U+2062'],
    ['\u2063', 'U+2063'],
    ['\u2064', 'U+2064'],
    ['\ufff9', 'U+FFF9'],
    ['\ufffa', 'U+FFFA'],
    ['\ufffb', 'U+FFFB'],
    ['\u{e0000}', 'U+E0000'],
    ['\u{e0041}', 'U+E0041'],
    ['\u{e007f}', 'U+E007F'],
  ] as const) {
    assert.equal(hiddenCount(`x${char}y`), 1, code);
    assert.deepEqual(
      answerParts(`x${char}y`),
      [
        { kind: 'text', text: 'x' },
        { kind: 'hidden', code },
        { kind: 'text', text: 'y' },
      ],
      code,
    );
  }
  // A Tag character is one mark, not two halves of a surrogate pair.
  const tagged = 'ok\u{e0068}\u{e0069}!';
  assert.equal(hiddenCount(tagged), 2);
  assert.deepEqual(answerParts(tagged), [
    { kind: 'text', text: 'ok' },
    { kind: 'hidden', code: 'U+E0068' },
    { kind: 'hidden', code: 'U+E0069' },
    { kind: 'text', text: '!' },
  ]);
  // ZWNJ and ZWJ stay: Arabic and emoji text use them. Emoji and other
  // astral text outside the Tag block are untouched too.
  for (const text of ['می\u200cخواهم', '👩\u200d💻', '😀 \u{1d400}'])
    assert.equal(hiddenCount(text), 0, text);
  // On the page, U+2028 and a Tag character show as marks, not as themselves.
  const base = detailBody();
  const detail = detailBody({
    questions: [
      { ...base.questions[0]!, answer: 'line\u2028next\u{e0041}end' },
      base.questions[1]!,
    ],
  });
  for (const locale of locales) {
    const { result: html } = await detailPage(locale, {
      me: reviewer,
      detail,
    });
    assert.ok(!html.includes('\u2028'), 'U+2028 removed');
    assert.ok(!html.includes('\u{e0041}'), 'U+E0041 removed');
    const pre = html.match(/<pre\b[^>]*>([\s\S]*?)<\/pre>/)![1]!;
    assert.deepEqual(allByClass(pre, 'placement-review-hidden').map(textOf), [
      '[U+2028]',
      '[U+E0041]',
    ]);
  }
});

test('R4: previewScore is round(100 × met / total, 2), as the server computes it', async () => {
  const previewScore = await exported<(r: unknown, t: unknown) => number>(
    './admin/reviews/placement/[attemptId]/placement-review-view',
    'previewScore',
  );
  const detail = detailBody();
  assert.equal(previewScore(detail, {}), 0);
  assert.equal(
    previewScore(detail, { 'card-layout': { semantic: true, heading: true } }),
    66.67,
  );
  assert.equal(
    previewScore(detail, {
      'card-layout': { semantic: true, heading: true },
      'nav-list': { list: true },
    }),
    100,
  );
  const ten = detailBody({
    questions: [
      {
        questionKey: 'ten',
        prompt: 'p',
        rubric: Array.from({ length: 10 }, (_, i) => ({
          key: `c${i}`,
          observation: `o${i}`,
        })),
        answer: 'a',
      },
    ],
  });
  const ticks = (n: number) => ({
    ten: Object.fromEntries(
      Array.from({ length: 10 }, (_, i) => [`c${i}`, i < n]),
    ),
  });
  assert.equal(previewScore(ten, ticks(7)), 70);
  assert.equal(previewScore(ten, ticks(9)), 90);
  assert.equal(
    previewScore(
      detailBody({ questions: [{ ...detail.questions[0]!, rubric: [] }] }),
      {},
    ),
    0,
  );
});

test('R4 (AC23): non-reviewers get the grading queue refusal and no task; a refused or failed detail shows one alert and the back link', async () => {
  const { adminReviewsCopy } = (await load('./admin/reviews-copy')) as {
    adminReviewsCopy: Record<Locale, { refusal: Record<string, string> }>;
  };
  for (const locale of locales) {
    const t = await copy(locale);
    const refused = (
      await detailPage(locale, {
        me: notReviewer,
        detail: { problem: [403, 'review_forbidden'] },
      })
    ).result;
    assert.ok(
      textOf(refused).includes(adminReviewsCopy[locale].refusal.forbidden!),
    );
    assert.ok(!hasClass(refused, 'placement-review-task'));
    assert.equal(tags(refused, 'form').length, 0);
    state.signedIn = false;
    const signedOut = (await detailPage(locale, { me: 401 })).result;
    assert.ok(
      signedOut.includes(
        `href="/login?next=${encodeURIComponent(`/admin/reviews/placement/${attemptA}`)}"`,
      ),
      'sign-in returns to this review',
    );
    const bad = await detailPage(locale, { me: reviewer }, 'not-a-uuid');
    assert.deepEqual(
      callsOf(bad.calls),
      ['GET /v1/admin/me'],
      'no detail read for a bad id',
    );
    for (const [detail, error] of [
      [{ problem: [403, 'review_forbidden'] }, 'review_forbidden'],
      [{ problem: [404, 'review_not_found'] }, 'review_not_found'],
      [503, 'unavailable'],
    ] as const) {
      const html = (
        await detailPage(locale, { me: reviewer, detail: detail as Answer })
      ).result;
      const alerts = [
        ...html.matchAll(/<p class="alert" role="alert">([\s\S]*?)<\/p>/g),
      ];
      assert.equal(alerts.length, 1, error);
      assert.ok(textOf(alerts[0]![1]!).startsWith(t.errors[error]!), error);
      const backs = [
        ...html.matchAll(
          /<a class="admin-back" href="([^"]*)">([\s\S]*?)<\/a>/g,
        ),
      ];
      assert.deepEqual(
        backs.map((m) => [m[1], textOf(m[2]!)]),
        [['/admin/reviews', t.review.back]],
      );
      assert.ok(!hasClass(html, 'placement-review-task'));
    }
  }
});

test('R4: the loading state is the admin loading card', async () => {
  for (const locale of locales) {
    state.locale = locale;
    const html = await renderPage(
      './admin/reviews/placement/[attemptId]/loading',
    );
    assert.match(
      html,
      /^<div class="admin-page admin-content"><section class="ui-card ui-card-surface admin-card admin-loading"><p role="status">/,
    );
  }
});

// --- R5: copy and sources ------------------------------------------------------------

test('R5: the copy has the same keys in both languages, Arabic text in Arabic, every review error, and no email, emoji or learner wording', async () => {
  const shape = (value: unknown): unknown =>
    typeof value === 'function'
      ? 'fn'
      : Array.isArray(value)
        ? value.map(shape)
        : typeof value === 'object' && value !== null
          ? Object.fromEntries(
              Object.entries(value).map(([k, v]) => [k, shape(v)]),
            )
          : typeof value;
  const en = await copy('en');
  const ar = await copy('ar');
  assert.deepEqual(shape(ar), shape(en));
  assert.deepEqual(Object.keys(en.errors).sort(), [
    'invalid_request',
    'rate_limited',
    'review_conflict',
    'review_forbidden',
    'review_not_found',
    'unauthenticated',
    'unavailable',
  ]);
  const strings = (value: unknown): string[] =>
    typeof value === 'string'
      ? [value]
      : typeof value === 'function'
        ? [String((value as (s: string) => string)('٣'))]
        : typeof value === 'object' && value !== null
          ? Object.values(value).flatMap(strings)
          : [];
  for (const line of strings(ar).filter((s) => s !== 'UTC'))
    assert.match(line, /[\u0600-\u06ff]/, line);
  for (const line of [...strings(en), ...strings(ar)]) {
    assert.doesNotMatch(line, /@|email|\p{Extended_Pictographic}/u, line);
  }
});

test('R5: the new reviewer sources render answers only through AnswerText, never as HTML, and log, fetch or style nothing inline', () => {
  const sources = [
    ...sourcesIn('./admin/reviews/placement/'),
    [
      './admin/reviews/placement-queue.tsx',
      read('./admin/reviews/placement-queue.tsx'),
    ],
    [
      './admin/reviews/placement-actions.ts',
      read('./admin/reviews/placement-actions.ts'),
    ],
    [
      './admin/placement-reviews-copy.ts',
      read('./admin/placement-reviews-copy.ts'),
    ],
  ] as [string, string][];
  for (const [path, source] of sources) {
    assert.doesNotMatch(
      source,
      /dangerouslySetInnerHTML|console\.|localStorage|sessionStorage|\bfetch\(|style=\{|\beval\(/,
      path,
    );
    assert.doesNotMatch(
      source,
      /#[0-9a-f]{3,8}\b/i,
      `${path}: nothing reads as a hex colour`,
    );
  }
  const view = read(
    './admin/reviews/placement/[attemptId]/placement-review-view.tsx',
  );
  assert.match(view, /^'use client';/);
  assert.match(view, /<AnswerText\s+answer=\{question\.answer\}/);
  assert.match(view, /<ProjectReview\s[^>]*answer=\{question\.answer\}/);
  assert.match(
    read('./_placement-project/project-review.tsx'),
    /<AnswerText\s/,
    "a project's files are plain text too",
  );
  assert.equal(
    view.split('question.answer').length - 1,
    3,
    'the answer goes to AnswerText, the project and the count only',
  );
  assert.match(read('./admin/reviews/placement-queue.tsx'), /^'use client';/);
  const answer = read('./admin/reviews/placement/answer-text.tsx');
  assert.doesNotMatch(answer, /^'use (client|server)';/);
  assert.match(answer, /dir="ltr"/);
  const page = read('./admin/reviews/page.tsx');
  assert.match(page, /getPlacementReviews\(\)/);
  assert.match(page, /\{result\.ok && \(\s*<PlacementQueueView/);
  const detailPageSource = read(
    './admin/reviews/placement/[attemptId]/page.tsx',
  );
  assert.match(detailPageSource, /me\.ok && me\.data\.roles\.reviewer/);
  assert.match(detailPageSource, /<ReviewsRefusal/);
});
