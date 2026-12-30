import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as React from 'react';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import {
  placementAttemptResponseSchema,
  placementQuestionsResponseSchema,
  type PlacementAttemptResponse,
  type PlacementQuestionsResponse,
} from '@elzero/shared';

// #83b: the placement page /placement/[stage]. Spec: .abdy/jobs/83b/spec.md.
// Contract (beyond the spec text):
// - api-client.ts exports startPlacementAttempt(stageKey),
//   getPlacementAttempt(id), getPlacementQuestions(id) and
//   submitPlacementAnswers(id, body) (AC 1).
// - placement/[stage]/actions.ts exports startAttempt(stageKey, previous,
//   form) and submitAnswers(stageKey, attemptId, previous, form) (AC 3).
// - placement/[stage]/placement-view.tsx (server, no 'use client') exports
//   PlacementView({ locale, stageKey, stageTitle, timeZone, state,
//   actions: { start, submit } }) and PlacementSignedOut({ locale, stageKey,
//   attemptId }). The tests render `state` as one of:
//     { kind: 'notFound' }            bad stage key or not in the roadmap
//     { kind: 'intro' }               no ?attempt=
//     { kind: 'attemptNotFound' }     invalid id or an attempt of another stage
//     { kind: 'attempt', attemptId, attempt, questions }
//   where `attempt` and `questions` are the getPlacementAttempt() and
//   getPlacementQuestions() results ({ ok: true, data } | { ok: false, error }).
// - placement/[stage]/placement-copy.ts exports momentText(locale, iso,
//   timeZone), percentText(locale, value) and questionCount(locale, n).
// - placement/[stage]/start-form.tsx ('use client') exports StartOutcome({
//   locale, state, timeZone }), the content of its live region; and
//   placement/[stage]/answers-form.tsx ('use client') exports SubmitOutcome({
//   locale, state }), the content of its live region.
// Class names read: placement-page, placement-header, placement-eyebrow,
// placement-title, placement-steps, placement-policy, placement-thresholds,
// placement-threshold, placement-answers, placement-questions,
// placement-practical, placement-status, placement-result.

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
// assignment-view.test.ts. `session.value = null` means signed out.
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
// revalidatePath needs a Next request store; outside one it throws. The
// actions' calls are recorded instead.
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
// Modules that do not exist yet are loaded lazily, so each test fails alone.
const load = (path: string) => import(path) as Promise<Mod>;
async function exported<T>(path: string, name: string): Promise<T> {
  const mod = await load(path);
  assert.equal(typeof mod[name], 'function', `${path} exports ${name}`);
  return mod[name] as T;
}
const DIR = './placement/[stage]/';
const VIEW = `${DIR}placement-view`;
const COPY = `${DIR}placement-copy`;
const ACTIONS = `${DIR}actions`;
const START_FORM = `${DIR}start-form`;
const ANSWERS_FORM = `${DIR}answers-form`;

const router = {
  back: () => undefined,
  forward: () => undefined,
  refresh: () => undefined,
  push: () => undefined,
  replace: () => undefined,
  prefetch: () => undefined,
};
// React adds a form-replay <script> next to a form with a function action;
// it is not page text.
const clean = (html: string) =>
  html
    .replace(/<script\b[\s\S]*?<\/script>/g, '')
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
const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');
const readIf = (path: string) =>
  existsSync(new URL(path, import.meta.url)) ? read(path) : '';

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
    `<[a-zA-Z][\\w-]*\\b[^>]*\\bclass="(?:[^"]*\\s)?${name}(?:\\s[^"]*)?"`,
  ).exec(html)?.index ?? -1;
/** The first element carrying the whole class name `name`. */
function byClass(html: string, name: string): string {
  const at = classAt(html, name);
  assert.ok(at >= 0, `no .${name}`);
  return outer(html, at);
}
/** Every element carrying the whole class name `name`, outermost only. */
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
const hasClass = (html: string, name: string) => classAt(html, name) >= 0;
/** The page without its (closed) dialogs. */
function withoutDialogs(html: string): string {
  let out = html;
  for (let at = out.indexOf('<dialog'); at >= 0; at = out.indexOf('<dialog'))
    out = out.slice(0, at) + out.slice(at + outer(out, at).length);
  return out;
}
const dialogs = (html: string) =>
  [...html.matchAll(/<dialog\b/g)].map((m) => outer(html, m.index!));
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
// React keeps camelCase names (maxLength) in server HTML.
const attr = (attrs: string, name: string) =>
  attrs.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`, 'i'))?.[1];
const links = (html: string) =>
  [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map((m) => ({
    attrs: m[1]!,
    href: attr(m[1]!, 'href') ?? '',
    text: textOf(m[2]!),
  }));
const buttons = (html: string) =>
  [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map((m) => ({
    attrs: m[1]!,
    inner: m[2]!,
    text: textOf(m[2]!),
  }));
const headings = (html: string) =>
  [...html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/g)].map(
    (m) => `h${m[1]} ${textOf(m[2]!)}`,
  );
const banners = (html: string, tone?: string) =>
  (
    html.match(
      new RegExp(`class="ui-banner ui-tone-${tone ?? '[a-z]+'}"`, 'g'),
    ) ?? []
  ).length;
const liveRegion =
  /<[a-z]+\b(?=[^>]*\brole="status")(?=[^>]*\baria-live="polite")[^>]*>/;
const inOrder = (html: string, names: string[], where: string) => {
  const at = names.map((name) => classAt(html, name));
  names.forEach((name, i) => assert.ok(at[i]! >= 0, `${where}: .${name}`));
  assert.deepEqual(
    [...at].sort((a, b) => a - b),
    at,
    `${where}: DOM order ${names.join(', ')}`,
  );
};
const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// --- Fixtures ----------------------------------------------------------------

const attemptId = '5b0c7d2e-41f3-4a8b-9c6d-2e1f0a3b4c5d';
const startedAt = '2026-12-13T22:30:00.000Z';
const submittedAt = '2026-12-13T23:10:00.000Z';
const retryAt = '2026-12-15T09:00:00.000Z';
// Unusual pins, so the bans can look for them in the page text.
const revision = 417;
const config = 913;
function attempt(over: Record<string, unknown> = {}): PlacementAttemptResponse {
  return placementAttemptResponseSchema.parse({
    id: attemptId,
    stageKey: 'html',
    assessmentRevision: revision,
    configVersion: config,
    theoryScore: null,
    practicalScore: null,
    overallScore: null,
    verdict: null,
    thresholds: { overall: 75.5, theory: 60, practical: 70 },
    retryEligibleAt: null,
    startedAt,
    submittedAt: null,
    ...over,
  });
}
const pending = () => attempt({ submittedAt, theoryScore: 66.67 });
const passed = () =>
  attempt({
    submittedAt,
    theoryScore: 90,
    practicalScore: 85,
    overallScore: 87,
    verdict: 'pass',
  });
const notPassed = () =>
  attempt({
    submittedAt,
    theoryScore: 40,
    practicalScore: 50,
    overallScore: 46,
    verdict: 'fail',
    retryEligibleAt: retryAt,
  });
const keys = ['link-tag', 'bold-text', 'alt-text'];
const boldPrompt = 'Name the element for <b>bold</b> text.';
function questions(n = 3): PlacementQuestionsResponse {
  const prompts = [
    'Which tag makes a link?',
    boldPrompt,
    'What does the alt attribute describe?',
  ];
  return placementQuestionsResponseSchema.parse({
    questions: keys
      .slice(0, n)
      .map((questionKey, i) => ({ questionKey, prompt: prompts[i] })),
  });
}
const ok = <T>(value: T) => ({ ok: true as const, data: value });
const failed = (error: string) => ({ ok: false as const, error });
const intro = { kind: 'intro' };
const open = (qs: unknown = ok(questions())) => ({
  kind: 'attempt',
  attemptId,
  attempt: ok(attempt()),
  questions: qs,
});
const submittedState = (value: PlacementAttemptResponse) => ({
  kind: 'attempt',
  attemptId,
  attempt: ok(value),
  questions: ok(questions()),
});
const actions = {
  start: async () => ({ status: 'idle' }),
  submit: async () => ({ status: 'idle' }),
};
type Locale = 'en' | 'ar';
type Props = {
  locale?: Locale;
  stageKey?: string;
  stageTitle?: string | null;
  timeZone?: string | null;
  state?: unknown;
};
async function render(props: Props = {}) {
  const View = await exported<React.FC<Record<string, unknown>>>(
    VIEW,
    'PlacementView',
  );
  return wrap(
    createElement(View, {
      locale: 'en',
      stageKey: 'html',
      stageTitle: 'HTML',
      timeZone: 'Africa/Cairo',
      state: intro,
      actions,
      ...props,
    }),
  );
}
async function signedOut(
  locale: Locale,
  stageKey = 'html',
  attemptIdProp: string | null = null,
) {
  const Out = await exported<React.FC<Record<string, unknown>>>(
    VIEW,
    'PlacementSignedOut',
  );
  return wrap(
    createElement(Out, { locale, stageKey, attemptId: attemptIdProp }),
  );
}
type MomentText = (
  locale: Locale,
  iso: string,
  timeZone: string | null,
) => string;
const moment = () => exported<MomentText>(COPY, 'momentText');
const pct = (locale: Locale, value: number) =>
  new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en', {
    style: 'percent',
    maximumFractionDigits: 2,
  }).format(value / 100);

const fallbackTitle = { en: 'Placement test', ar: 'اختبار تحديد المستوى' };
const signInLine = {
  en: 'Sign in to start or continue the placement test.',
  ar: 'سجّل الدخول لبدء اختبار تحديد المستوى أو متابعته.',
};
const signInLabel = { en: 'Sign in', ar: 'تسجيل الدخول' };
const loadFailed = {
  en: 'The attempt could not be loaded right now. Try again later.',
  ar: 'تعذّر تحميل المحاولة الآن. حاول مرة أخرى لاحقًا.',
};
const attemptMissing = {
  en: 'This attempt was not found.',
  ar: 'لم يُعثر على هذه المحاولة.',
};
const backToTest = { en: 'Back to the test', ar: 'العودة إلى الاختبار' };

// --- AC 1: API client ----------------------------------------------------------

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
const problem = (status: number, code: string, details?: unknown) =>
  json(status, {
    code,
    message: code,
    requestId: 'req-1',
    ...(details === undefined ? {} : { details }),
  });
const respondWith = (response: Response | 'throw') => () => {
  if (response === 'throw') throw new TypeError('network');
  return response;
};

/** No session and no base URL: the fixed answers, without any request. */
async function noSessionNoBase(
  run: () => Promise<unknown>,
  respond: () => Response,
  extra: Record<string, unknown> = {},
) {
  const { result: noToken, calls: none } = await withFetch(
    respond,
    async () => {
      session.value = null;
      return run();
    },
  );
  assert.deepEqual(noToken, { ok: false, error: 'unauthenticated', ...extra });
  assert.equal(none.length, 0, 'no request without a session');
  const { result: noBase, calls: noCalls } = await withFetch(
    respond,
    async () => {
      delete process.env.NEXT_PUBLIC_API_URL;
      return run();
    },
  );
  assert.deepEqual(noBase, { ok: false, error: 'unavailable', ...extra });
  assert.equal(noCalls.length, 0, 'no request without NEXT_PUBLIC_API_URL');
}

test('AC1: startPlacementAttempt POSTs with only the bearer and no body', async () => {
  const start = await exported<(stageKey: string) => Promise<unknown>>(
    './api-client',
    'startPlacementAttempt',
  );
  const body = attempt();
  const { result, calls } = await withFetch(
    () => json(201, body),
    () => start('a b/c'),
  );
  assert.deepEqual(result, { ok: true, data: body });
  assert.equal(calls.length, 1);
  const [{ url, init }] = calls as [Call];
  assert.equal(url, 'http://api.test/v1/placement/a%20b%2Fc/attempts');
  assert.equal(init.method, 'POST');
  assert.equal(init.body, undefined, 'no body');
  const headers = new Headers(init.headers);
  assert.equal(headers.get('authorization'), `Bearer ${sessionValue}`);
  assert.equal(headers.get('content-type'), null, 'no content-type');
  assert.deepEqual(
    [...headers.keys()],
    ['authorization'],
    'only the authorization header',
  );
  assert.equal(init.cache, 'no-store');
  assert.ok(init.signal, 'a timeout signal');
});

test('AC1: startPlacementAttempt maps every status and reads retryEligibleAt from the 403 details only', async () => {
  const start = await exported<(stageKey: string) => Promise<unknown>>(
    './api-client',
    'startPlacementAttempt',
  );
  const cases: [Response | 'throw', string, string | null][] = [
    [
      problem(403, 'retry_cooldown', { retryEligibleAt: retryAt }),
      'cooldown',
      retryAt,
    ],
    [
      problem(403, 'attempt_locked', { retryEligibleAt: retryAt }),
      'locked',
      retryAt,
    ],
    [problem(403, 'retry_cooldown'), 'cooldown', null],
    [
      problem(403, 'retry_cooldown', { retryEligibleAt: 'soon' }),
      'cooldown',
      null,
    ],
    [problem(403, 'attempt_locked', { retryEligibleAt: 42 }), 'locked', null],
    [problem(403, 'attempt_locked', null), 'locked', null],
    [
      problem(403, 'stage_locked', { retryEligibleAt: retryAt }),
      'failed',
      null,
    ],
    [new Response('not json', { status: 403 }), 'failed', null],
    [problem(404, 'placement_not_found'), 'notFound', null],
    [problem(409, 'placement_result_pending'), 'pending', null],
    [problem(429, 'rate_limited'), 'rateLimited', null],
    [problem(401, 'unauthenticated'), 'unauthenticated', null],
    [problem(503, 'service_unavailable'), 'unavailable', null],
    [problem(500, 'internal_error'), 'failed', null],
    [problem(400, 'invalid_request'), 'failed', null],
    // The schema is strict: an extra field or a bad id fails the parse.
    [json(201, { ...attempt(), extra: 1 }), 'failed', null],
    [json(201, { ...attempt(), id: 'not-a-uuid' }), 'failed', null],
    ['throw', 'unavailable', null],
  ];
  for (const [response, error, retryEligibleAt] of cases) {
    const { result } = await withFetch(respondWith(response), () =>
      start('html'),
    );
    assert.deepEqual(
      result,
      { ok: false, error, retryEligibleAt },
      `${error} ${retryEligibleAt}`,
    );
  }
  await noSessionNoBase(
    () => start('html'),
    () => json(201, attempt()),
    {
      retryEligibleAt: null,
    },
  );
});

test('AC1: getPlacementAttempt and getPlacementQuestions GET the encoded attempt and map every outcome', async () => {
  for (const [name, path, body] of [
    ['getPlacementAttempt', 'result', pending()],
    ['getPlacementQuestions', 'questions', questions()],
  ] as const) {
    const get = await exported<(id: string) => Promise<unknown>>(
      './api-client',
      name,
    );
    const { result, calls } = await withFetch(
      () => json(200, body),
      () => get('a b/c'),
    );
    assert.deepEqual(result, { ok: true, data: body }, name);
    assert.equal(calls.length, 1);
    const [{ url, init }] = calls as [Call];
    assert.equal(
      url,
      `http://api.test/v1/placement/attempts/a%20b%2Fc/${path}`,
    );
    assert.ok(init.method === undefined || init.method === 'GET', 'GET only');
    assert.equal(init.body, undefined, 'no body');
    assert.equal(
      new Headers(init.headers).get('authorization'),
      `Bearer ${sessionValue}`,
    );
    assert.equal(init.cache, 'no-store');
    assert.ok(init.signal, 'a timeout signal');
    const cases: [Response | 'throw', string][] = [
      [problem(404, 'placement_attempt_not_found'), 'notFound'],
      [problem(401, 'unauthenticated'), 'unauthenticated'],
      [problem(503, 'service_unavailable'), 'unavailable'],
      [problem(500, 'internal_error'), 'failed'],
      [problem(403, 'forbidden'), 'failed'],
      [problem(429, 'rate_limited'), 'failed'],
      [json(200, { ...body, extra: 1 }), 'failed'],
      ['throw', 'unavailable'],
    ];
    for (const [response, error] of cases) {
      const { result: out } = await withFetch(respondWith(response), () =>
        get(attemptId),
      );
      assert.deepEqual(out, { ok: false, error }, `${name} ${error}`);
    }
    await noSessionNoBase(
      () => get(attemptId),
      () => json(200, body),
    );
  }
});

test('AC1: submitPlacementAnswers POSTs the JSON body and maps every outcome', async () => {
  const submit = await exported<
    (id: string, body: unknown) => Promise<unknown>
  >('./api-client', 'submitPlacementAnswers');
  const body = {
    answers: [
      { questionKey: 'link-tag', answer: 'a' },
      { questionKey: 'bold-text', answer: '' },
    ],
  };
  const done = pending();
  const { result, calls } = await withFetch(
    () => json(200, done),
    () => submit('a b/c', body),
  );
  assert.deepEqual(result, { ok: true, data: done });
  assert.equal(calls.length, 1);
  const [{ url, init }] = calls as [Call];
  assert.equal(url, 'http://api.test/v1/placement/attempts/a%20b%2Fc/submit');
  assert.equal(init.method, 'POST');
  const headers = new Headers(init.headers);
  assert.equal(headers.get('authorization'), `Bearer ${sessionValue}`);
  assert.equal(headers.get('content-type'), 'application/json');
  assert.equal(headers.get('idempotency-key'), null, 'no idempotency key');
  assert.deepEqual(JSON.parse(String(init.body)), body);
  assert.equal(init.cache, 'no-store');
  assert.ok(init.signal, 'a timeout signal');
  const cases: [Response | 'throw', string][] = [
    [problem(400, 'invalid_request'), 'invalid'],
    [problem(404, 'placement_attempt_not_found'), 'notFound'],
    [problem(409, 'placement_attempt_submitted'), 'alreadySubmitted'],
    [problem(429, 'rate_limited'), 'rateLimited'],
    [problem(401, 'unauthenticated'), 'unauthenticated'],
    [problem(503, 'service_unavailable'), 'unavailable'],
    [problem(500, 'internal_error'), 'failed'],
    [problem(403, 'forbidden'), 'failed'],
    [json(200, { ...done, extra: 1 }), 'failed'],
    [json(200, { ...done, verdict: 'passed' }), 'failed'],
    ['throw', 'unavailable'],
  ];
  for (const [response, error] of cases) {
    const { result: out } = await withFetch(respondWith(response), () =>
      submit(attemptId, body),
    );
    assert.deepEqual(out, { ok: false, error }, error);
  }
  await noSessionNoBase(
    () => submit(attemptId, body),
    () => json(200, done),
  );
});

test('AC1: the client uses the shared schemas, exports the error types and defines no local schema', () => {
  const client = read('./api-client.ts');
  const shared = [
    ...client.matchAll(/import\s*\{([^}]*)\}\s*from\s*'@elzero\/shared'/g),
  ]
    .map((m) => m[1]!)
    .join(',');
  for (const name of [
    'placementAttemptResponseSchema',
    'placementQuestionsResponseSchema',
    'problemDetailsSchema',
    'type PlacementAttemptResponse',
    'type PlacementQuestionsResponse',
    'type PlacementSubmit',
  ])
    assert.match(shared, new RegExp(`\\b${name}\\b`), name);
  const union = (name: string) =>
    client
      .match(new RegExp(`export type ${name}\\s*=([^;]*);`))?.[1]
      ?.match(/'[A-Za-z]+'/g)
      ?.map((part) => part.slice(1, -1))
      .sort();
  assert.deepEqual(union('PlacementStartError'), [
    'cooldown',
    'failed',
    'locked',
    'notFound',
    'pending',
    'rateLimited',
    'unauthenticated',
    'unavailable',
  ]);
  assert.deepEqual(union('PlacementReadError'), [
    'failed',
    'notFound',
    'unauthenticated',
    'unavailable',
  ]);
  assert.deepEqual(union('PlacementSubmitError'), [
    'alreadySubmitted',
    'failed',
    'invalid',
    'notFound',
    'rateLimited',
    'unauthenticated',
    'unavailable',
  ]);
  assert.match(client, /export type PlacementStartResult\b/);
  const body = (name: string) => {
    const at = client.search(
      new RegExp(`export (?:async )?function ${name}\\(`),
    );
    assert.ok(at >= 0, `${name} is defined`);
    const next = client.indexOf('\nexport ', at + 1);
    return client.slice(at, next < 0 ? undefined : next);
  };
  for (const name of [
    'startPlacementAttempt',
    'getPlacementAttempt',
    'getPlacementQuestions',
    'submitPlacementAnswers',
  ]) {
    const fn = body(name);
    assert.match(fn, /encodeURIComponent\(/, name);
    assert.match(fn, /cache: 'no-store'/, name);
    assert.match(fn, /AbortSignal\.timeout\(/, name);
  }
  assert.match(
    body('startPlacementAttempt'),
    /placementAttemptResponseSchema\.shape\.retryEligibleAt\.safeParse\(/,
  );
  assert.match(body('startPlacementAttempt'), /problemDetailsSchema/);
  const app = new URL('./', import.meta.url);
  const walk = (dir: URL): URL[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? walk(new URL(`${entry.name}/`, dir))
        : /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.test.ts')
          ? [new URL(entry.name, dir)]
          : [],
    );
  for (const file of walk(app))
    assert.doesNotMatch(
      readFileSync(file, 'utf8'),
      /\b(?:const|let|var)\s+\w*[pP]lacement\w*Schema\s*=|\bSchema\s*=\s*z\./,
      `${file.pathname} defines no placement schema`,
    );
});

// --- AC 3, 4: actions --------------------------------------------------------

type StartAction = (
  stageKey: unknown,
  previous: unknown,
  form: FormData,
) => Promise<Record<string, unknown>>;
type SubmitAction = (
  stageKey: unknown,
  attemptId: unknown,
  previous: unknown,
  form: FormData,
) => Promise<Record<string, unknown>>;
/** The redirect target of Next's redirect() error, or a failure. */
async function redirectOf(run: () => Promise<unknown>): Promise<string> {
  try {
    const value = await run();
    assert.fail(`no redirect: ${JSON.stringify(value)}`);
  } catch (error) {
    const digest = String((error as { digest?: unknown }).digest ?? '');
    assert.match(digest, /^NEXT_REDIRECT;/, `a Next redirect: ${error}`);
    return digest.split(';')[2]!;
  }
}
/** Runs `run` with fetch stubbed; it must end in a Next redirect. */
async function redirected(
  respond: (call: Call) => Response,
  run: () => Promise<unknown>,
): Promise<{ href: string; calls: Call[] }> {
  const calls: Call[] = [];
  const href = await redirectOf(async () => {
    const out = await withFetch((call) => {
      calls.push(call);
      return respond(call);
    }, run);
    return out.result;
  });
  return { href, calls };
}
const answersForm = (fields: [string, string | Blob][]) => {
  const form = new FormData();
  for (const [name, value] of fields) form.append(name, value);
  return form;
};

test('AC3: startAttempt answers notFound for a bad stage key without a request', async () => {
  const start = await exported<StartAction>(ACTIONS, 'startAttempt');
  for (const stageKey of ['Bad Key!', '', 42, null, '../html']) {
    const { result, calls } = await withFetch(
      () => json(201, attempt()),
      () => start(stageKey, { status: 'idle' }, new FormData()),
    );
    assert.deepEqual(
      result,
      { status: 'error', error: 'notFound', retryEligibleAt: null },
      String(stageKey),
    );
    assert.equal(calls.length, 0, 'no request');
  }
});

test('AC3: startAttempt returns the open test with its questions, refuses an attempt of another stage and returns each error', async () => {
  const start = await exported<StartAction>(ACTIONS, 'startAttempt');
  // A test that opens comes back whole: no address shows its questions again.
  const reads = (questions: Response) => (call: Call) =>
    call.init.method === 'POST'
      ? json(201, attempt())
      : call.url.endsWith('/questions')
        ? questions
        : json(200, {
            questions: [
              {
                questionKey: 'task-1',
                prompt: 'اكتب صفحة',
                promptEn: 'Build a page',
              },
            ],
            submitted: false,
            review: null,
          });
  const given = {
    questions: [{ questionKey: 'q-1', prompt: 'سمّه.', promptEn: 'Name it.' }],
  };
  const done = await withFetch(reads(json(200, given)), () =>
    start('html', { status: 'idle' }, new FormData()),
  );
  assert.deepEqual(done.result, {
    status: 'started',
    attempt: attempt(),
    questions: given.questions,
    practical: {
      ok: true,
      data: {
        questions: [{ questionKey: 'task-1', prompt: '' }],
        submitted: false,
        review: null,
      },
    },
  });
  assert.deepEqual(
    done.calls.map(({ url }) => url.replace('http://api.test/v1', '')).sort(),
    [
      '/placement/html/attempts',
      `/placement/attempts/${attemptId}/practical`,
      `/placement/attempts/${attemptId}/questions`,
    ].sort(),
  );
  const lost = await withFetch(reads(problem(503, 'service_unavailable')), () =>
    start('html', { status: 'idle' }, new FormData()),
  );
  assert.deepEqual(lost.result, {
    status: 'error',
    error: 'unavailable',
    retryEligibleAt: null,
  });
  const other = await withFetch(
    () => json(201, attempt({ stageKey: 'css' })),
    () => start('html', { status: 'idle' }, new FormData()),
  );
  assert.deepEqual(other.result, {
    status: 'error',
    error: 'failed',
    retryEligibleAt: null,
  });
  assert.equal(other.calls.length, 1);
  assert.equal(
    other.calls[0]!.url,
    'http://api.test/v1/placement/html/attempts',
  );
  for (const [response, error, retryEligibleAt] of [
    [
      problem(403, 'retry_cooldown', { retryEligibleAt: retryAt }),
      'cooldown',
      retryAt,
    ],
    [
      problem(403, 'attempt_locked', { retryEligibleAt: retryAt }),
      'locked',
      retryAt,
    ],
    [problem(409, 'placement_result_pending'), 'pending', null],
    [problem(404, 'placement_not_found'), 'notFound', null],
    [problem(429, 'rate_limited'), 'rateLimited', null],
    [problem(401, 'unauthenticated'), 'unauthenticated', null],
    [problem(503, 'service_unavailable'), 'unavailable', null],
    [problem(500, 'internal_error'), 'failed', null],
  ] as const) {
    const { result } = await withFetch(
      () => response,
      () => start('html', { status: 'idle' }, new FormData()),
    );
    assert.deepEqual(
      result,
      { status: 'error', error, retryEligibleAt },
      error,
    );
  }
});

test('a start while a submitted attempt waits goes back to that attempt; a bad id shows the line instead', async () => {
  const start = await exported<StartAction>(ACTIONS, 'startAttempt');
  const run = () => start('html', { status: 'idle' }, new FormData());
  const done = await redirected(
    () => problem(409, 'placement_result_pending', { attemptId }),
    run,
  );
  assert.equal(done.href, `/placement/html?attempt=${attemptId}`);
  assert.equal(done.calls.length, 1);
  const { result } = await withFetch(
    () => problem(409, 'placement_result_pending', { attemptId: '../x' }),
    run,
  );
  assert.deepEqual(result, {
    status: 'error',
    error: 'pending',
    retryEligibleAt: null,
  });
});

test('AC3: submitAnswers returns invalid with the typed values and makes no request', async () => {
  const submit = await exported<SubmitAction>(ACTIONS, 'submitAnswers');
  const fields: [string, string][] = [
    ['answer.link-tag', 'a'],
    ['answer.bold-text', 'strong'],
  ];
  const values = { 'link-tag': 'a', 'bold-text': 'strong' };
  const idle = { status: 'idle' };
  for (const [stageKey, id] of [
    ['Bad Key!', attemptId],
    [42, attemptId],
    ['html', 'not-a-uuid'],
    ['html', 42],
    ['html', null],
  ] as const) {
    const { result, calls } = await withFetch(
      () => json(200, pending()),
      () => submit(stageKey, id, idle, answersForm(fields)),
    );
    assert.deepEqual(
      result,
      { status: 'error', error: 'invalid', values },
      `${stageKey} ${id}`,
    );
    assert.equal(calls.length, 0, 'no request');
  }
  // A question key the schema refuses.
  const badKey = await withFetch(
    () => json(200, pending()),
    () =>
      submit(
        'html',
        attemptId,
        idle,
        answersForm([...fields, ['answer.Bad Key', 'x']]),
      ),
  );
  assert.equal(badKey.result.status, 'error');
  assert.equal(badKey.result.error, 'invalid');
  assert.equal(badKey.calls.length, 0);
  // An over-long answer: the values keep the first 2000 characters.
  const long = 'x'.repeat(2001);
  const tooLong = await withFetch(
    () => json(200, pending()),
    () =>
      submit('html', attemptId, idle, answersForm([['answer.link-tag', long]])),
  );
  assert.deepEqual(tooLong.result, {
    status: 'error',
    error: 'invalid',
    values: { 'link-tag': long.slice(0, 2000) },
  });
  assert.equal(tooLong.calls.length, 0);
  // A key sent twice.
  const twice = await withFetch(
    () => json(200, pending()),
    () =>
      submit(
        'html',
        attemptId,
        idle,
        answersForm([
          ['answer.link-tag', 'a'],
          ['answer.link-tag', 'b'],
        ]),
      ),
  );
  assert.equal(twice.result.status, 'error');
  assert.equal(twice.result.error, 'invalid');
  assert.equal(twice.calls.length, 0);
  // More than 100 answers: refused, and the values hold at most 100 keys.
  const many = Array.from(
    { length: 101 },
    (_, i) => [`answer.q${i}`, 'x'] as [string, string],
  );
  const over = await withFetch(
    () => json(200, pending()),
    () => submit('html', attemptId, idle, answersForm(many)),
  );
  assert.equal(over.result.status, 'error');
  assert.equal(over.result.error, 'invalid');
  assert.ok(
    Object.keys(over.result.values as object).length <= 100,
    'at most 100 values',
  );
  assert.equal(over.calls.length, 0);
});

test('AC3: submitAnswers sends only the answer.* text entries, then revalidates and redirects on ok or 409', async () => {
  const submit = await exported<SubmitAction>(ACTIONS, 'submitAnswers');
  const form = () =>
    answersForm([
      ['$ACTION_ID_abc', 'ignored'],
      ['answer.link-tag', 'a'],
      ['answer.bold-text', ''],
      ['answer.alt-text', new Blob(['not text'])],
      ['other', 'ignored'],
    ]);
  for (const response of [
    () => json(200, pending()),
    () => problem(409, 'placement_attempt_submitted'),
  ]) {
    revalidated.length = 0;
    const done = await redirected(response, () =>
      submit('html', attemptId, { status: 'idle' }, form()),
    );
    assert.equal(done.href, `/placement/html?attempt=${attemptId}`);
    assert.equal(done.calls.length, 1, 'one submit request');
    assert.deepEqual(revalidated, ['/placement/html']);
  }
  // The request itself, seen through a failing answer.
  const { result, calls } = await withFetch(
    () => problem(400, 'invalid_request'),
    () => submit('html', attemptId, { status: 'idle' }, form()),
  );
  assert.equal(calls.length, 1);
  const [{ url, init }] = calls as [Call];
  assert.equal(
    url,
    `http://api.test/v1/placement/attempts/${attemptId}/submit`,
  );
  assert.deepEqual(JSON.parse(String(init.body)), {
    answers: [
      { questionKey: 'link-tag', answer: 'a' },
      { questionKey: 'bold-text', answer: '' },
    ],
  });
  assert.deepEqual(result, {
    status: 'error',
    error: 'invalid',
    values: { 'link-tag': 'a', 'bold-text': '' },
  });
});

test('AC3: submitAnswers keeps the typed values on every other error and does not revalidate', async () => {
  const submit = await exported<SubmitAction>(ACTIONS, 'submitAnswers');
  const values = { 'link-tag': 'a', 'bold-text': 'b' };
  for (const [response, error] of [
    [problem(404, 'placement_attempt_not_found'), 'notFound'],
    [problem(429, 'rate_limited'), 'rateLimited'],
    [problem(401, 'unauthenticated'), 'unauthenticated'],
    [problem(503, 'service_unavailable'), 'unavailable'],
    [problem(500, 'internal_error'), 'failed'],
    ['throw', 'unavailable'],
  ] as const) {
    revalidated.length = 0;
    const { result } = await withFetch(respondWith(response), () =>
      submit(
        'html',
        attemptId,
        { status: 'idle' },
        answersForm([
          ['answer.link-tag', 'a'],
          ['answer.bold-text', 'b'],
        ]),
      ),
    );
    assert.deepEqual(result, { status: 'error', error, values }, error);
    assert.deepEqual(revalidated, [], `${error}: no revalidate`);
  }
});

const valueImports = (source: string, from: RegExp) =>
  [...source.matchAll(/import\s+(type\s+)?\{([^}]*)\}\s*from\s*'([^']+)'/g)]
    .filter((m) => from.test(m[3]!) && !m[1])
    .flatMap((m) => m[2]!.split(','))
    .map((name) => name.trim())
    .filter((name) => name && !name.startsWith('type '))
    .sort();

test('AC3 and AC4: actions.ts is a server module with exactly two actions, the shared schemas and a retry note', () => {
  const source = readIf(`${DIR}actions.ts`);
  assert.ok(source, 'actions.ts exists');
  assert.match(source, /^'use server';/);
  assert.deepEqual(
    [...source.matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)]
      .map((m) => m[1])
      .sort(),
    ['startAttempt', 'submitAnswers'],
  );
  assert.doesNotMatch(source, /export\s+(?:const|let|var|default)\b/);
  assert.match(
    source,
    /import\s*\{[^}]*\bredirect\b[^}]*\}\s*from\s*'next\/navigation'/,
  );
  assert.match(
    source,
    /import\s*\{[^}]*\brevalidatePath\b[^}]*\}\s*from\s*'next\/cache'/,
  );
  for (const name of [
    'placementStageKeySchema',
    'placementAttemptIdSchema',
    'placementSubmitSchema',
  ])
    assert.match(source, new RegExp(`\\b${name}\\b`), name);
  assert.match(source, /encodeURIComponent\(/);
  assert.deepEqual(valueImports(source, /api-client$/), [
    'getPlacementQuestions',
    'startPlacementAttempt',
    'submitPlacementAnswers',
  ]);
  // AC 4: the retry rule is written down next to the code.
  const comments = [
    ...readdirSync(new URL(DIR, import.meta.url)).map((name) =>
      read(DIR + name),
    ),
  ]
    .flatMap((file) => file.match(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g) ?? [])
    .join('\n');
  assert.match(comments, /resum/i, 'a comment says a repeated start resumes');
  assert.match(comments, /409/, 'a comment names the 409 after a repeat');
});

// --- AC 2, 8: page and loading ------------------------------------------------

test('AC2: the page reads params and searchParams first, returns early before any API call and loads in one Promise.all', () => {
  const page = readIf(`${DIR}page.tsx`);
  assert.ok(page, 'page.tsx exists');
  assert.doesNotMatch(page, /['"]use client['"]/);
  const first = page.match(/await Promise\.all\(\[([\s\S]*?)\]\)/);
  assert.ok(first, 'a first Promise.all');
  for (const part of [
    /getPreferences\(\)/,
    /\bparams\b/,
    /\bsearchParams\b/,
    /getSignedInUserId\(\)/,
  ])
    assert.match(first[1]!, part);
  assert.match(
    page,
    /try\s*\{[^}]*decodeURIComponent\([^}]*\}\s*catch\b/,
    'decodeURIComponent in a try/catch',
  );
  assert.match(page, /typeof\s+[\w.?[\]'"]+\s*===\s*'string'/);
  const body = page.slice(page.search(/export default async function/));
  assert.match(body, /^export default async function Placement\(/);
  const firstCall = body.search(
    /\bget(?:Roadmap|SavedPreferences|PlacementAttempt)\(/,
  );
  assert.ok(firstCall > 0, 'the page loads data');
  const stageCheck = body.search(/placementStageKeySchema\.safeParse\(/);
  assert.ok(stageCheck >= 0 && stageCheck < firstCall, 'stage check first');
  const notFound = body.search(/kind:\s*'notFound'/);
  assert.ok(notFound >= 0 && notFound < firstCall, 'notFound before any call');
  const out = body.search(/<PlacementSignedOut\b/);
  assert.ok(out >= 0 && out < firstCall, 'signed out before any call');
  const scope = body.search(/scope\s*===\s*null|!scope\b/);
  assert.ok(scope >= 0 && scope < out, 'the scope check leads to signed out');
  assert.match(body, /placementAttemptIdSchema\.safeParse\(/);
  assert.equal(body.split('getPlacementAttempt(').length - 1, 1, 'one read');
  // Leaving a test closes it: the page never reads an open test's questions,
  // and an attempt that was not submitted shows the conditions.
  assert.doesNotMatch(page, /getPlacementQuestions/);
  assert.match(body, /attempt\.data\.submittedAt === null\) return test;/);
  const all = [...body.matchAll(/await Promise\.all\(\[([\s\S]*?)\]\)/g)].find(
    (m) => m[1]!.includes('getPlacementAttempt('),
  );
  assert.ok(all, 'the attempt reads are in a Promise.all');
  for (const call of [
    /getRoadmap\(\)/,
    /getSavedPreferences\(\)/,
    /getPlacementAttempt\(\w+\)/,
  ])
    assert.match(all[1]!, call);
  assert.match(body, /\.key\s*===\s*stageKey|stageKey\s*===\s*\w+\.key/);
  assert.match(
    body,
    /\.stageKey\s*!==\s*stageKey|stageKey\s*!==\s*[\w.]+\.stageKey/,
  );
  assert.deepEqual(valueImports(page, /api-client$/), [
    'getPlacementAttempt',
    'getRoadmap',
    'getSavedPreferences',
  ]);
  assert.match(page, /\.ok\s*\?\s*\w+\.data\.timeZone\s*:\s*null/);
  const at = page.indexOf('<PlacementView');
  assert.ok(at >= 0, 'renders PlacementView');
  const tag = page.slice(at, page.indexOf('/>', at));
  for (const prop of [
    'locale',
    'stageKey',
    'stageTitle',
    'timeZone',
    'state',
    'actions',
  ])
    assert.match(tag, new RegExp(`\\b${prop}=\\{`), prop);
  assert.match(page, /start:\s*startAttempt/);
  assert.match(page, /submit:\s*submitAnswers/);
});

test('AC8: the loading state keeps the page section, the fallback h1 and a still status line', () => {
  const loading = readIf(`${DIR}loading.tsx`);
  assert.ok(loading, 'loading.tsx exists');
  assert.match(loading, /placement-page/);
  assert.match(loading, /<h1\b/);
  assert.match(loading, /role="status"/);
  assert.match(loading, /getPreferences\(\)/);
  assert.doesNotMatch(loading, /animation|spinner|<PageContent\b/i);
  const copy = loading + readIf(`${DIR}placement-copy.ts`);
  for (const line of [
    'Loading the test…',
    'جارٍ تحميل الاختبار…',
    fallbackTitle.en,
    fallbackTitle.ar,
  ])
    assert.ok(copy.includes(line), line);
});

// --- AC 5, 6, 7: signed out and errors -----------------------------------------

const noPageParts = (html: string, where: string) => {
  assert.doesNotMatch(html, /<form\b/, `${where}: no form`);
  assert.doesNotMatch(html, /<button\b/, `${where}: no button`);
  assert.doesNotMatch(html, /<textarea\b/, `${where}: no textarea`);
  for (const name of [
    'placement-steps',
    'placement-threshold',
    'placement-policy',
    'placement-answers',
    'placement-practical',
    'placement-result',
  ])
    assert.ok(!hasClass(html, name), `${where}: no .${name}`);
};

test('AC5: signed out shows the fallback h1 and a sign-in card with an encoded next path', async () => {
  for (const locale of ['en', 'ar'] as const) {
    for (const [stageKey, id, next] of [
      ['a b', null, '/placement/a%20b'],
      ['html', attemptId, `/placement/html?attempt=${attemptId}`],
      ['html', 'not-a-uuid', '/placement/html'],
    ] as const) {
      const where = `${locale} ${stageKey} ${id}`;
      const html = await signedOut(locale, stageKey, id);
      assert.ok(hasClass(html, 'placement-page'), `${where}: section`);
      assert.ok(hasClass(html, 'page-content'), `${where}: page-content`);
      assert.match(html, /^<section\b/);
      assert.deepEqual(headings(html), [`h1 ${fallbackTitle[locale]}`], where);
      assert.ok(textOf(html).includes(signInLine[locale]), where);
      assert.deepEqual(
        links(html).map((link) => [link.text, link.href]),
        [[signInLabel[locale], `/login?next=${encodeURIComponent(next)}`]],
        where,
      );
      noPageParts(html, where);
    }
  }
});

test('AC6: not found shows the fallback h1, one warning and the roadmap link only', async () => {
  for (const [locale, line, back] of [
    ['en', 'There is no placement test for this stage.', 'Back to the roadmap'],
    [
      'ar',
      'لا يوجد اختبار تحديد مستوى لهذه المرحلة.',
      'العودة إلى خارطة الطريق',
    ],
  ] as const) {
    for (const stageTitle of [null, 'HTML']) {
      const where = `${locale} ${stageTitle}`;
      const html = await render({
        locale,
        stageTitle,
        state: { kind: 'notFound' },
      });
      assert.ok(hasClass(html, 'placement-page'), where);
      assert.deepEqual(headings(html), [`h1 ${fallbackTitle[locale]}`], where);
      assert.equal(banners(html, 'warning'), 1, `${where}: one warning`);
      assert.equal(banners(html), 1, `${where}: one banner`);
      assert.ok(textOf(html).includes(line), where);
      assert.deepEqual(
        links(html).map((link) => [link.text, link.href]),
        [[back, '/roadmap']],
        where,
      );
      noPageParts(html, where);
    }
  }
});

test('AC7: an attempt that is not found, invalid or of another stage links back to the test', async () => {
  for (const locale of ['en', 'ar'] as const)
    for (const state of [
      { kind: 'attemptNotFound' },
      {
        kind: 'attempt',
        attemptId,
        attempt: failed('notFound'),
        questions: failed('notFound'),
      },
      {
        kind: 'attempt',
        attemptId,
        attempt: failed('notFound'),
        questions: ok(questions()),
      },
    ]) {
      const where = `${locale} ${JSON.stringify(state).slice(0, 60)}`;
      const html = await render({ locale, stageKey: 'a b', state });
      assert.ok(hasClass(html, 'placement-page'), where);
      assert.equal((html.match(/<h1\b/g) ?? []).length, 1, `${where}: one h1`);
      assert.equal(banners(html, 'warning'), 1, `${where}: one warning`);
      assert.equal(banners(html), 1, `${where}: one banner`);
      assert.ok(textOf(html).includes(attemptMissing[locale]), where);
      assert.deepEqual(
        links(html).map((link) => [link.text, link.href]),
        [[backToTest[locale], '/placement/a%20b']],
        where,
      );
      noPageParts(html, where);
    }
});

test('AC7: an outage on either read shows "could not be loaded", never a fail word', async () => {
  for (const locale of ['en', 'ar'] as const)
    for (const [a, q] of [
      ['unavailable', 'unavailable'],
      ['failed', 'unavailable'],
      ['unavailable', null],
      ['failed', null],
    ] as const) {
      const where = `${locale} ${a} ${q}`;
      const html = await render({
        locale,
        state: {
          kind: 'attempt',
          attemptId,
          attempt: failed(a),
          questions: q ? failed(q) : ok(questions()),
        },
      });
      assert.equal((html.match(/<h1\b/g) ?? []).length, 1, `${where}: one h1`);
      assert.equal(banners(html, 'warning'), 1, `${where}: one warning`);
      assert.equal(banners(html), 1, `${where}: one banner`);
      const text = textOf(html);
      assert.ok(text.includes(loadFailed[locale]), where);
      assert.doesNotMatch(text, /\bfailed\b|رسوب|فشل/i, where);
      noPageParts(html, where);
    }
});

test('AC7: an unauthenticated read shows the sign-in card with the attempt in the next path', async () => {
  for (const locale of ['en', 'ar'] as const)
    for (const [a, q] of [
      ['unauthenticated', 'unauthenticated'],
      ['unauthenticated', null],
    ] as const) {
      const where = `${locale} ${a} ${q}`;
      const html = await render({
        locale,
        state: {
          kind: 'attempt',
          attemptId,
          attempt: failed(a),
          questions: q ? failed(q) : ok(questions()),
        },
      });
      assert.ok(textOf(html).includes(signInLine[locale]), where);
      assert.deepEqual(
        links(html).map((link) => [link.text, link.href]),
        [
          [
            signInLabel[locale],
            `/login?next=${encodeURIComponent(`/placement/html?attempt=${attemptId}`)}`,
          ],
        ],
        where,
      );
      noPageParts(html, where);
    }
});

test('AC7: an open attempt whose questions failed keeps the header and thresholds, with the banner in place of the form', async () => {
  for (const locale of ['en', 'ar'] as const)
    for (const error of ['unavailable', 'failed', 'notFound']) {
      const where = `${locale} ${error}`;
      const html = await render({ locale, state: open(failed(error)) });
      assert.ok(hasClass(html, 'placement-header'), `${where}: header`);
      assert.equal(
        allByClass(html, 'placement-threshold').length,
        3,
        `${where}: thresholds`,
      );
      assert.equal(banners(html, 'warning'), 1, `${where}: one warning`);
      assert.ok(textOf(html).includes(loadFailed[locale]), where);
      inOrder(html, ['placement-thresholds', 'ui-banner'], where);
      assert.doesNotMatch(html, /<textarea\b/, `${where}: no textarea`);
      assert.doesNotMatch(html, /<form\b/, `${where}: no form`);
      const submitLabel = locale === 'en' ? 'Submit answers' : 'تسليم الإجابات';
      assert.ok(
        !buttons(html).some((b) => b.text === submitLabel),
        `${where}: no submit button`,
      );
    }
});

// --- AC 9, 10: header -------------------------------------------------------

const eyebrow = {
  en: 'Platform-written test, unofficial',
  ar: 'اختبار من إعداد المنصة، غير رسمي',
};
const lead = {
  en: 'A pass verified by the server records this stage as passed by placement. Its lessons are never marked as done.',
  ar: 'عند نجاح يتحقق منه الخادم تُسجَّل هذه المرحلة كمجتازة بالاختبار، ولا تُعلَّم دروسها كمكتملة.',
};
const steps = {
  en: ['Conditions', 'Test', 'Result'],
  ar: ['الشروط', 'الاختبار', 'النتيجة'],
};

test('AC9: the header holds the eyebrow, the h1 with the stage title in <bdi>, the lead and the steps, in that order', async () => {
  for (const locale of ['en', 'ar'] as const)
    for (const [name, state] of [
      ['intro', intro],
      ['open', open()],
      ['result', submittedState(pending())],
    ] as const) {
      const where = `${locale} ${name}`;
      const html = await render({
        locale,
        stageTitle: locale === 'en' ? 'HTML' : 'لغة HTML',
        state,
      });
      assert.ok(hasClass(html, 'placement-page'), where);
      assert.ok(hasClass(html, 'page-content'), where);
      const header = byClass(html, 'placement-header');
      assert.match(header, /^<header\b/, where);
      inOrder(
        header,
        ['placement-eyebrow', 'placement-title', 'placement-steps'],
        where,
      );
      const eyebrowEl = byClass(header, 'placement-eyebrow');
      assert.match(eyebrowEl, /^<p\b/);
      assert.equal(textOf(eyebrowEl), eyebrow[locale], where);
      const h1 = byClass(header, 'placement-title');
      assert.match(h1, /^<h1\b/);
      const title = locale === 'en' ? 'HTML' : 'لغة HTML';
      assert.match(h1, new RegExp(`<bdi>${title}</bdi>`), where);
      assert.equal(
        textOf(h1),
        locale === 'en'
          ? `Placement test: ${title}`
          : `اختبار تحديد المستوى: ${title}`,
        where,
      );
      assert.equal((html.match(/<h1\b/g) ?? []).length, 1, `${where}: one h1`);
      const leadAt = header.indexOf(lead[locale]);
      assert.ok(leadAt >= 0, `${where}: lead`);
      assert.ok(
        leadAt > classAt(header, 'placement-title') &&
          leadAt < classAt(header, 'placement-steps'),
        `${where}: lead between the h1 and the steps`,
      );
    }
  for (const locale of ['en', 'ar'] as const) {
    const h1 = byClass(
      await render({ locale, stageTitle: null }),
      'placement-title',
    );
    assert.equal(textOf(h1), fallbackTitle[locale]);
    assert.doesNotMatch(h1, /<bdi>/);
  }
});

test('AC10: the step indicator marks the real step and holds nothing interactive', async () => {
  for (const locale of ['en', 'ar'] as const)
    for (const [state, current] of [
      [intro, 0],
      [open(), 1],
      [open(ok(questions(0))), 1],
      [open(failed('unavailable')), 1],
      [submittedState(pending()), 2],
      [submittedState(passed()), 2],
      [submittedState(notPassed()), 2],
    ] as const) {
      const where = `${locale} step ${current + 1}`;
      const list = byClass(await render({ locale, state }), 'placement-steps');
      assert.match(list, /^<ol\b/, where);
      assert.equal(
        attr(list.slice(0, list.indexOf('>')), 'aria-label'),
        locale === 'en' ? 'Test steps' : 'مراحل الاختبار',
      );
      const items = [...list.matchAll(/<li\b([^>]*)>([\s\S]*?)<\/li>/g)];
      assert.equal(items.length, 3, where);
      items.forEach((item, i) => {
        assert.match(item[2]!, /<bdi>[^<]*[1-3١-٣][^<]*<\/bdi>/, where);
        assert.match(
          textOf(item[2]!),
          new RegExp(`^[${i + 1}${'١٢٣'[i]}]\\.?\\s*${steps[locale][i]}$`),
          where,
        );
      });
      assert.equal(
        (list.match(/aria-current="step"/g) ?? []).length,
        1,
        `${where}: one current step`,
      );
      assert.match(items[current]![1]!, /aria-current="step"/, where);
      assert.doesNotMatch(
        list,
        /<button\b|<a\b|role="tab|tabindex/i,
        `${where}: nothing interactive`,
      );
    }
});

// --- AC 11, 12, 13: intro -----------------------------------------------------

const policy = {
  en: [
    'Theory part: written questions you answer here; the server scores them.',
    'Practical part: tasks that a person reviews against set criteria, when this stage has them. Nothing you write is run. You wait for that review before the final result is decided.',
    'The pass marks are shown when the attempt starts, as the server sets them.',
    'The server sets no time limit for this test, so no timer is shown.',
    'Each start draws its own questions. If you leave or reload the page before you submit, your answers are lost and the next start gives a different test, at most three times a day.',
    'After a result is recorded as not passed, a new attempt opens after a waiting time the server sets.',
  ],
  ar: [
    'الجزء النظري: أسئلة مكتوبة تجيب عنها هنا، ويصححها الخادم.',
    'الجزء العملي: مهام يراجعها شخص وفق معايير محددة، إن كانت لهذه المرحلة مهام عملية. لا يُشغَّل أي شيء تكتبه. تنتظر هذه المراجعة قبل أن تُحسم النتيجة النهائية.',
    'حدود النجاح تظهر عند بدء المحاولة، كما يحددها الخادم.',
    'لا يفرض الخادم مدة لهذا الاختبار، لذلك لا يظهر مؤقت.',
    'كل بدء يسحب أسئلة خاصة به. إن غادرت الصفحة أو أعدت تحميلها قبل التسليم تضيع إجاباتك، ويعطيك البدء التالي اختبارًا مختلفًا، بحد أقصى ثلاث مرات في اليوم.',
    'بعد تسجيل نتيجة غير ناجحة، تُفتح محاولة جديدة بعد مدة انتظار يحددها الخادم.',
  ],
};

test('AC11: the intro shows the policy card with exactly the six items and no threshold, question or number', async () => {
  for (const [locale, title] of [
    ['en', 'How this test works'],
    ['ar', 'كيف يعمل الاختبار'],
  ] as const) {
    const html = await render({ locale });
    const policyCard = card(html, title);
    assert.match(policyCard, /\bclass="[^"]*\bplacement-policy\b/);
    assert.match(policyCard, /<svg\b[^>]*aria-hidden="true"/);
    const list = outer(policyCard, policyCard.indexOf('<ul'));
    const items = [...list.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((m) =>
      textOf(m[1]!),
    );
    assert.deepEqual(items, policy[locale].map(textOf));
    assert.deepEqual(
      headings(withoutDialogs(html)),
      [
        `h1 ${locale === 'en' ? 'Placement test: HTML' : 'اختبار تحديد المستوى: HTML'}`,
        `h2 ${title}`,
      ],
      locale,
    );
    assert.ok(!hasClass(html, 'placement-threshold'), 'no threshold card');
    assert.ok(!hasClass(html, 'placement-thresholds'), 'no thresholds');
    assert.ok(!hasClass(html, 'placement-answers'), 'no questions');
    assert.ok(!hasClass(html, 'placement-result'), 'no result');
    assert.doesNotMatch(html, /<textarea\b/);
    const steps = byClass(html, 'placement-steps');
    assert.doesNotMatch(
      textOf(html.replace(steps, '')),
      /[0-9٠-٩%٪]/,
      `${locale}: no number outside the steps`,
    );
  }
});

test('AC12: the start button opens a confirm dialog; the dialog copy and the pending rules are in the client form', async () => {
  for (const [locale, label, dialogTitle, close] of [
    ['en', 'Start the test', 'Start the placement test?', 'Close'],
    ['ar', 'ابدأ الاختبار', 'بدء اختبار تحديد المستوى؟', 'إغلاق'],
  ] as const) {
    const html = await render({ locale });
    const policyCard = card(
      html,
      locale === 'en' ? 'How this test works' : 'كيف يعمل الاختبار',
    );
    const outside = withoutDialogs(policyCard);
    const opener = buttons(outside).filter((b) => b.text === label);
    assert.equal(opener.length, 1, `${locale}: one start button`);
    assert.equal(attr(opener[0]!.attrs, 'type'), 'button');
    assert.match(opener[0]!.attrs, /ui-button-filled/);
    assert.match(opener[0]!.inner, /<svg\b[^>]*aria-hidden="true"/);
    const list = dialogs(html);
    assert.equal(list.length, 1, `${locale}: one dialog`);
    assert.match(list[0]!, /class="ui-modal/);
    assert.ok(
      headings(list[0]!).includes(`h2 ${dialogTitle}`),
      `${locale}: dialog title`,
    );
    assert.match(list[0]!, new RegExp(`aria-label="${escapeRe(close)}"`));
    assert.match(policyCard, liveRegion, `${locale}: polite status region`);
  }
  const form = readIf(`${DIR}start-form.tsx`);
  assert.match(form, /^'use client';/);
  assert.match(
    form,
    /import\s*\{[^}]*\bModalDialog\b[^}]*\}\s*from\s*'@elzero\/ui'/,
  );
  assert.match(form, /useActionState\(/);
  assert.match(form, /<form\b[^>]*action=\{formAction\}/);
  assert.match(form, /data-autofocus/);
  assert.match(form, /type="submit"/);
  assert.match(form, /aria-disabled=\{pending/);
  assert.match(form, /aria-busy=\{pending/);
  assert.doesNotMatch(form, /\bdisabled=\{pending\}/, 'no native disabled');
  assert.match(form, /if \(pending\) event\.preventDefault\(\)/);
  assert.match(form, /<StartOutcome\b/);
  // AC 4: a thrown request is shown as unavailable.
  assert.match(form, /catch\s*\{[\s\S]{0,200}'unavailable'/);
  const copy = [
    readIf(`${DIR}placement-copy.ts`),
    form,
    readIf(`${DIR}placement-view.tsx`),
  ].join('\n');
  for (const line of [
    'Stay on the page until you submit: leaving or reloading it closes this test, and the next start gives different questions. You can start at most three times a day.',
    'ابقَ في الصفحة حتى تسلّم: مغادرتها أو إعادة تحميلها تغلق هذا الاختبار، ويعطيك البدء التالي أسئلة مختلفة. يمكنك البدء ثلاث مرات على الأكثر في اليوم.',
    'After you submit your theory answers, the result stays pending while a person reviews the practical part. You cannot start another attempt for this stage until that review is done.',
    'بعد تسليم إجاباتك النظرية تبقى النتيجة معلّقة إلى أن يراجع شخص الجزء العملي، ولا يمكنك بدء محاولة أخرى لهذه المرحلة قبل انتهاء المراجعة.',
    'Start the test',
    'ابدأ الاختبار',
    'Cancel',
    'إلغاء',
  ])
    assert.ok(copy.includes(line), line);
});

const startLines = {
  pending: [
    'Your last attempt for this stage is waiting for a person to review its practical part, so a new one cannot start until that review is done.',
    'محاولتك السابقة لهذه المرحلة تنتظر أن يراجع شخص جزأها العملي، لذلك لا تبدأ محاولة جديدة قبل انتهاء المراجعة.',
  ],
  notFound: [
    'There is no placement test for this stage yet.',
    'لا يوجد اختبار تحديد مستوى لهذه المرحلة بعد.',
  ],
  rateLimited: [
    'Too many tries for now. Wait a little, then try again.',
    'محاولات كثيرة الآن. انتظر قليلًا ثم حاول مرة أخرى.',
  ],
  unauthenticated: [
    'Your session ended. Sign in, then try again.',
    'انتهت جلستك. سجّل الدخول ثم أعد المحاولة.',
  ],
  unavailable: [
    'Could not reach the service. Wait a minute, then try again.',
    'تعذّر الوصول إلى الخدمة. انتظر دقيقة ثم حاول مرة أخرى.',
  ],
  failed: ['Something went wrong. Try again.', 'حدث خطأ ما. حاول مرة أخرى.'],
} as const;
const notYet = [
  'A new attempt cannot start yet. Try again later.',
  'لا يمكن بدء محاولة جديدة بعد. حاول لاحقًا.',
] as const;
async function startOutcome(
  locale: Locale,
  state: unknown,
  timeZone: string | null = 'Africa/Cairo',
) {
  const Outcome = await exported<React.FC<Record<string, unknown>>>(
    START_FORM,
    'StartOutcome',
  );
  return wrap(createElement(Outcome, { locale, state, timeZone }));
}

test('AC13: every start error has its own line in both languages', async () => {
  for (const [error, [en, ar]] of Object.entries(startLines))
    for (const [locale, line] of [
      ['en', en],
      ['ar', ar],
    ] as const) {
      const html = await startOutcome(locale, {
        status: 'error',
        error,
        retryEligibleAt: null,
      });
      assert.equal(textOf(html), textOf(line), `${error} ${locale}`);
    }
  assert.equal(textOf(await startOutcome('en', { status: 'idle' })), '');
});

test('AC13: cooldown and locked name the time from the API in <bdi>, in the saved zone or UTC with a note', async () => {
  const momentText = await moment();
  for (const [locale, cooldown, locked, idx] of [
    [
      'en',
      'You can start a new attempt after',
      'New attempts for this stage are paused until',
      0,
    ],
    [
      'ar',
      'يمكنك بدء محاولة جديدة بعد',
      'المحاولات الجديدة لهذه المرحلة متوقفة حتى',
      1,
    ],
  ] as const) {
    for (const [error, words] of [
      ['cooldown', cooldown],
      ['locked', locked],
    ] as const) {
      for (const zone of ['Africa/Cairo', null]) {
        const where = `${error} ${locale} ${zone}`;
        const time = momentText(locale, retryAt, zone);
        const html = await startOutcome(
          locale,
          { status: 'error', error, retryEligibleAt: retryAt },
          zone,
        );
        assert.ok(html.includes(`<bdi>${time}</bdi>`), `${where}: <bdi>`);
        assert.equal(textOf(html), textOf(`${words} ${time}.`), where);
        if (zone === null)
          assert.match(
            textOf(html),
            locale === 'en' ? /\(UTC\)/ : /\(بتوقيت UTC\)/,
            where,
          );
      }
      const none = await startOutcome(locale, {
        status: 'error',
        error,
        retryEligibleAt: null,
      });
      assert.equal(
        textOf(none),
        textOf(notYet[idx]),
        `${error} ${locale} null`,
      );
    }
  }
});

// --- AC 14, 15, 16: attempt view ----------------------------------------------

const thresholdCards = {
  en: [
    ['Overall needed', 75.5, 'From both parts together'],
    ['Theory part needs', 60, 'Scored by the server'],
    ['Practical part needs', 70, 'The practical part is not available yet'],
  ],
  ar: [
    ['المجموع المطلوب', 75.5, 'من الجزأين معًا'],
    ['حد الجزء النظري', 60, 'يُصحَّح على الخادم'],
    ['حد الجزء العملي', 70, 'الجزء العملي غير متاح بعد'],
  ],
} as const;

function checkThresholds(html: string, locale: Locale, where: string) {
  const grid = byClass(html, 'placement-thresholds');
  assert.match(grid, /^<div\b/, where);
  const cards = allByClass(grid, 'placement-threshold');
  assert.equal(cards.length, 3, `${where}: three cards`);
  cards.forEach((one, i) => {
    const [label, value, note] = thresholdCards[locale][i]!;
    assert.match(one, /\bui-card\b/, `${where}: a Card`);
    const percent = pct(locale, value);
    assert.ok(one.includes(`<bdi>${percent}</bdi>`), `${where}: ${percent}`);
    assert.equal(
      textOf(one),
      textOf(`${label} ${percent} ${note}`),
      `${where}: card ${i + 1}`,
    );
  });
  assert.ok(!textOf(html).includes('≥'), `${where}: no ≥`);
}

test('AC14: the open attempt shows the start time, the thresholds, the answers and the practical card in order', async () => {
  const momentText = await moment();
  for (const [locale, started] of [
    ['en', 'Attempt started on'],
    ['ar', 'بدأت المحاولة في'],
  ] as const) {
    const html = await render({ locale, state: open() });
    const where = `${locale} open`;
    const time = momentText(locale, startedAt, 'Africa/Cairo');
    const startedAtIndex = html.indexOf(`<bdi>${time}</bdi>`);
    assert.ok(startedAtIndex >= 0, `${where}: start time in <bdi>`);
    assert.ok(
      textOf(html).includes(textOf(`${started} ${time}`)),
      `${where}: started line`,
    );
    assert.ok(startedAtIndex > classAt(html, 'placement-header'), where);
    assert.ok(startedAtIndex < classAt(html, 'placement-thresholds'), where);
    inOrder(
      html,
      [
        'placement-header',
        'placement-thresholds',
        'placement-answers',
        'placement-practical',
      ],
      where,
    );
    checkThresholds(html, locale, where);
    assert.deepEqual(
      headings(withoutDialogs(html)).filter((h) => h.startsWith('h2')),
      locale === 'en'
        ? ['h2 Theory questions', 'h2 Practical part']
        : ['h2 الأسئلة النظرية', 'h2 الجزء العملي'],
      where,
    );
  }
  const utc = await render({ state: open(), timeZone: null });
  assert.ok(
    textOf(utc).includes(
      textOf(`Attempt started on ${momentText('en', startedAt, null)}`),
    ),
  );
  assert.match(textOf(utc), /\(UTC\)/);
});

test('AC14: the practical card says not available yet and holds no control', async () => {
  for (const [locale, title, badge, line] of [
    [
      'en',
      'Practical part',
      'Not available yet',
      'This stage has no practical tasks yet, so the result cannot be decided for now. Practical tasks are reviewed by a person, and you wait for that review. No code is run here.',
    ],
    [
      'ar',
      'الجزء العملي',
      'غير متاح بعد',
      'لا توجد مهام عملية لهذه المرحلة بعد، لذلك لا تُحسم النتيجة الآن. يراجع شخصٌ المهام العملية، وتنتظر هذه المراجعة. لا يُشغَّل أي كود هنا.',
    ],
  ] as const) {
    const practical = card(await render({ locale, state: open() }), title);
    assert.match(practical, /\bclass="[^"]*\bplacement-practical\b/);
    const badges = [
      ...practical.matchAll(
        /<span class="ui-status-badge ui-tone-([a-z]+)">([\s\S]*?)<\/span>/g,
      ),
    ];
    assert.equal(badges.length, 1, `${locale}: one badge`);
    assert.equal(badges[0]![1], 'neutral');
    assert.equal(textOf(badges[0]![2]!), badge);
    assert.ok(textOf(practical).includes(line), line);
    assert.doesNotMatch(
      practical,
      /<(?:textarea|input|button|iframe|form|select|a)\b|contenteditable/i,
      `${locale}: no control`,
    );
  }
});

test('AC15: the answers card lists each question with its h3, prompt as text and a labelled textarea', async () => {
  for (const [locale, title, banner] of [
    [
      'en',
      'Theory questions',
      'Answers are not saved until you submit. If you leave or reload the page they are lost and the questions change.',
    ],
    [
      'ar',
      'الأسئلة النظرية',
      'الإجابات لا تُحفظ قبل التسليم. إن غادرت الصفحة أو أعدت تحميلها تضيع وتتغير الأسئلة.',
    ],
  ] as const) {
    const html = await render({ locale, state: open() });
    const answers = card(html, title);
    assert.match(answers, /\bclass="[^"]*\bplacement-answers\b/);
    assert.equal(banners(answers, 'info'), 1, `${locale}: one info banner`);
    assert.equal(banners(html), 1, `${locale}: no other banner`);
    assert.ok(textOf(answers).includes(banner), banner);
    const form = outer(answers, answers.indexOf('<form'));
    assert.match(form, /^<form\b[^>]*\bnovalidate=""/i);
    assert.ok(attr(form.slice(0, form.indexOf('>')), 'id'), 'form id');
    const list = byClass(form, 'placement-questions');
    assert.match(list, /^<ol\b/);
    const items = [...list.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map(
      (m) => m[1]!,
    );
    assert.equal(items.length, 3, `${locale}: three questions`);
    items.forEach((item, i) => {
      const where = `${locale} question ${i + 1}`;
      const h3 = item.match(/<h3\b([^>]*)>([\s\S]*?)<\/h3>/);
      assert.ok(h3, `${where}: h3`);
      const h3Id = attr(h3[1]!, 'id');
      assert.ok(h3Id, `${where}: h3 id`);
      assert.equal(
        textOf(h3[2]!),
        locale === 'en' ? `Question ${i + 1} of 3` : `السؤال ${i + 1} من 3`,
        where,
      );
      assert.match(h3[2]!, new RegExp(`<bdi>${i + 1}</bdi>`), where);
      assert.match(h3[2]!, /<bdi>3<\/bdi>/, where);
      const prompt = item.match(/<p\b([^>]*)>([\s\S]*?)<\/p>/);
      assert.ok(prompt, `${where}: prompt`);
      assert.equal(attr(prompt[1]!, 'dir'), 'auto', `${where}: prompt dir`);
      const promptId = attr(prompt[1]!, 'id');
      assert.ok(promptId, `${where}: prompt id`);
      const area = item.match(/<textarea\b([^>]*)>([\s\S]*?)<\/textarea>/);
      assert.ok(area, `${where}: textarea`);
      for (const [name, value] of [
        ['name', `answer.${keys[i]}`],
        ['dir', 'auto'],
        ['rows', '4'],
        ['maxLength', '2000'],
        ['aria-labelledby', `${h3Id} ${promptId}`],
      ])
        assert.equal(attr(area[1]!, name), value, `${where}: ${name}`);
      assert.equal(area[2], '', `${where}: empty`);
    });
    // The prompt is text: markup in it is shown, not parsed.
    assert.ok(
      items[1]!.includes('Name the element for &lt;b&gt;bold&lt;/b&gt; text.'),
      'escaped prompt',
    );
    assert.doesNotMatch(items[1]!, /<b>bold<\/b>/);
    assert.match(answers, liveRegion, `${locale}: polite status region`);
  }
});

test('a theory prompt that ends in lettered choices is a radio group whose value is the letter; any other prompt keeps the text field', async () => {
  const promptChoices = await exported<
    (prompt: string) => {
      question: string;
      choices: { letter: string; text: string }[];
    } | null
  >(`${DIR}placement-copy.ts`, 'promptChoices');
  assert.deepEqual(promptChoices('Which one?\nA) <main>\nB) <div> '), {
    question: 'Which one?',
    choices: [
      { letter: 'A', text: '<main>' },
      { letter: 'B', text: '<div>' },
    ],
  });
  for (const prompt of [
    'Which one?',
    'Which one?\nA) only',
    'Which one?\nB) b\nC) c',
    'Which one?\nA) a\nC) c',
    'A) a\nB) b',
    'Which one?\nA) a\nB) b\nExplain.',
  ])
    assert.equal(promptChoices(prompt), null, prompt);

  const html = await render({
    locale: 'ar',
    state: open(
      ok({
        questions: [
          { questionKey: 'q-choice', prompt: 'اختر\nA) <main>\nB) <b>' },
          { questionKey: 'q-text', prompt: 'اكتب' },
        ],
      }),
    ),
  });
  const [choice, text] = [
    ...byClass(html, 'placement-questions').matchAll(
      /<li\b[^>]*>([\s\S]*?)<\/li>/g,
    ),
  ].map((m) => m[1]!);
  assert.doesNotMatch(choice!, /<textarea\b/);
  const group = choice!.match(/<div\b([^>]*\brole="radiogroup"[^>]*)>/);
  assert.ok(group, 'radio group');
  const h3Id = choice!.match(/<h3 id="([^"]+)"/)![1];
  const promptId = choice!.match(/<p id="([^"]+)"/)![1];
  assert.equal(attr(group[1]!, 'aria-labelledby'), `${h3Id} ${promptId}`);
  const radios = [...choice!.matchAll(/<input\b([^>]*)>/g)].map((m) => m[1]!);
  assert.deepEqual(
    radios.map((r) => [attr(r, 'type'), attr(r, 'name'), attr(r, 'value')]),
    [
      ['radio', 'answer.q-choice', 'A'],
      ['radio', 'answer.q-choice', 'B'],
    ],
  );
  assert.ok(choice!.includes('&lt;main&gt;') && !choice!.includes('A)'));
  assert.doesNotMatch(choice!, /<b>/, 'choices are text');
  assert.match(text!, /<textarea\b/);
  assert.doesNotMatch(text!, /radiogroup/);
});

test('AC15: the count line uses the Arabic plural forms and isolates the number', async () => {
  const questionCount = await exported<(locale: Locale, n: number) => string>(
    COPY,
    'questionCount',
  );
  assert.equal(questionCount('en', 1), '1 question');
  assert.equal(questionCount('en', 3), '3 questions');
  assert.equal(questionCount('en', 11), '11 questions');
  assert.equal(questionCount('ar', 1), 'سؤال واحد');
  assert.equal(questionCount('ar', 2), 'سؤالان');
  assert.equal(questionCount('ar', 3), '3 أسئلة');
  assert.equal(questionCount('ar', 11), '11 سؤالًا');
  assert.equal(questionCount('ar', 100), '100 سؤال');
  for (const [locale, title] of [
    ['en', 'Theory questions'],
    ['ar', 'الأسئلة النظرية'],
  ] as const) {
    const answers = card(await render({ locale, state: open() }), title);
    const line = textOf(questionCount(locale, 3));
    assert.ok(textOf(answers).includes(line), `${locale}: ${line}`);
    assert.match(
      answers,
      /<bdi>[^<]*3[^<]*<\/bdi>/,
      `${locale}: number in <bdi>`,
    );
  }
});

test('AC15: the submit button opens a confirm dialog and the form submits through requestSubmit', async () => {
  for (const [locale, label, dialogTitle] of [
    ['en', 'Submit answers', 'Submit your answers?'],
    ['ar', 'تسليم الإجابات', 'تسليم الإجابات؟'],
  ] as const) {
    const html = await render({ locale, state: open() });
    const outside = withoutDialogs(html);
    const opener = buttons(outside).filter((b) => b.text === label);
    assert.equal(opener.length, 1, `${locale}: one submit button`);
    assert.equal(attr(opener[0]!.attrs, 'type'), 'button');
    assert.match(opener[0]!.attrs, /ui-button-filled/);
    const list = dialogs(html);
    assert.equal(list.length, 1, `${locale}: one dialog`);
    assert.ok(
      headings(list[0]!).includes(`h2 ${dialogTitle}`),
      `${locale}: dialog title`,
    );
    assert.equal(
      buttons(outside).filter((b) => attr(b.attrs, 'type') === 'submit').length,
      0,
      `${locale}: no direct submit button`,
    );
  }
  const form = readIf(`${DIR}answers-form.tsx`);
  assert.match(form, /^'use client';/);
  assert.match(
    form,
    /import\s*\{[^}]*\bModalDialog\b[^}]*\}\s*from\s*'@elzero\/ui'/,
  );
  assert.match(form, /useActionState\(/);
  assert.match(form, /\.requestSubmit\(\)/);
  assert.match(form, /\.trim\(\)/);
  assert.match(form, /data-autofocus/);
  assert.match(form, /aria-disabled=\{pending/);
  assert.match(form, /aria-busy=\{pending/);
  assert.doesNotMatch(form, /\bdisabled=\{pending\}/, 'no native disabled');
  assert.match(form, /if \(pending\) event\.preventDefault\(\)/);
  assert.match(form, /defaultValue=\{/);
  assert.match(form, /\bkey=\{/, 'a remount key for the answers');
  assert.match(form, /<SubmitOutcome\b/);
  // AC 4: a thrown request is shown as unavailable and keeps the answers.
  assert.match(form, /catch\s*\{[\s\S]{0,200}'unavailable'/);
  const copy = [readIf(`${DIR}placement-copy.ts`), form].join('\n');
  for (const line of [
    'You cannot change your answers after submitting.',
    'لا يمكن تغيير الإجابات بعد التسليم.',
    'have no answer, and an empty answer counts as incorrect.',
    'بلا إجابة، والسؤال بلا إجابة يُحسب خطأ.',
    'Keep editing',
    'متابعة الكتابة',
  ])
    assert.ok(copy.includes(line), line);
});

test('AC15: an attempt with no questions shows a line and no form or submit button', async () => {
  for (const [locale, line, label] of [
    ['en', 'This test has no theory questions yet.', 'Submit answers'],
    ['ar', 'لا توجد أسئلة نظرية في هذا الاختبار بعد.', 'تسليم الإجابات'],
  ] as const) {
    const html = await render({ locale, state: open(ok(questions(0))) });
    assert.ok(textOf(html).includes(line), line);
    assert.doesNotMatch(html, /<form\b/, `${locale}: no form`);
    assert.doesNotMatch(html, /<textarea\b/, `${locale}: no textarea`);
    assert.ok(
      !buttons(html).some((b) => b.text === label),
      `${locale}: no submit button`,
    );
    checkThresholds(html, locale, `${locale} empty`);
  }
});

const submitLines = {
  invalid: [
    'Some answers could not be sent. Check them, then submit again.',
    'تعذّر إرسال بعض الإجابات. راجعها ثم أعد التسليم.',
  ],
  notFound: [
    'This test is no longer open: it was started again on another page. Your answers were not saved.',
    'هذا الاختبار لم يعد مفتوحًا: بدأته من جديد في صفحة أخرى. لم تُحفظ إجاباتك.',
  ],
  rateLimited: [
    'Too many tries for now. Wait a little, then submit again. Your answers are still here.',
    'محاولات كثيرة الآن. انتظر قليلًا ثم أعد التسليم. إجاباتك ما زالت هنا.',
  ],
  unauthenticated: [
    'Your session ended. Sign in in a new tab, then submit again. Your answers are still here.',
    'انتهت جلستك. سجّل الدخول في نافذة جديدة ثم أعد التسليم. إجاباتك ما زالت هنا.',
  ],
  unavailable: [
    'Could not reach the service. Submit again; if your answers were already saved, your result will show.',
    'تعذّر الوصول إلى الخدمة. أعد التسليم؛ إن كانت إجاباتك قد حُفظت فستظهر نتيجتك.',
  ],
  failed: ['Something went wrong. Submit again.', 'حدث خطأ ما. أعد التسليم.'],
} as const;

test('AC16: every submit error has its own line in both languages and none claims a pass', async () => {
  const Outcome = await exported<React.FC<Record<string, unknown>>>(
    ANSWERS_FORM,
    'SubmitOutcome',
  );
  for (const [error, [en, ar]] of Object.entries(submitLines))
    for (const [locale, line] of [
      ['en', en],
      ['ar', ar],
    ] as const) {
      const html = wrap(
        createElement(Outcome, {
          locale,
          state: { status: 'error', error, values: { 'link-tag': 'a' } },
        }),
      );
      const text = textOf(html);
      assert.equal(text, textOf(line), `${error} ${locale}`);
      assert.doesNotMatch(text, /passed|verified|ناجح|اجتز/i, error);
    }
  assert.equal(
    textOf(
      wrap(createElement(Outcome, { locale: 'en', state: { status: 'idle' } })),
    ),
    '',
  );
});

// --- AC 17, 18: result view ----------------------------------------------------

function resultTerms(html: string, title: string) {
  const result = card(html, title);
  assert.match(result, /\bclass="[^"]*\bplacement-result\b/);
  const dl = outer(result, result.indexOf('<dl'));
  const terms = [...dl.matchAll(/<dt\b[^>]*>([\s\S]*?)<\/dt>/g)].map((m) =>
    textOf(m[1]!),
  );
  const values = [...dl.matchAll(/<dd\b[^>]*>([\s\S]*?)<\/dd>/g)].map(
    (m) => m[1]!,
  );
  return { result, terms, values };
}
const statusBadge = (html: string) => {
  const status = byClass(html, 'placement-status');
  assert.match(status, /^<p\b/);
  const badges = [
    ...status.matchAll(
      /<span class="ui-status-badge ui-tone-([a-z]+)">([\s\S]*?)<\/span>/g,
    ),
  ];
  assert.equal(badges.length, 1, 'one badge');
  return { tone: badges[0]![1]!, text: textOf(badges[0]![2]!) };
};
const passWords = /\bPassed\b|(?:^|[\s،.:])ناجح(?:$|[\s،.:])/;
const failWords = /did not pass|لم تجتز/;
const nullLines = {
  en: [
    'The server scored your theory answers. The final result needs the practical part, which is not available yet, so this stage is not opened by placement and no points are given.',
    'The theory score is not the final result.',
    "Keep this page's link to come back to this result.",
  ],
  ar: [
    'صحّح الخادم إجاباتك النظرية. النتيجة النهائية تحتاج الجزء العملي غير المتاح بعد، لذلك لم تُفتح هذه المرحلة بالاختبار ولا تُمنح نقاط.',
    'درجة الجزء النظري ليست النتيجة النهائية.',
    'احتفظ برابط هذه الصفحة للعودة إلى هذه النتيجة.',
  ],
};

test('AC17 and AC18: a result waiting for the practical part shows the theory score only and never a pass or fail', async () => {
  const momentText = await moment();
  for (const [locale, title, badge, terms, notYetText, notDecided, sent] of [
    [
      'en',
      'Your result',
      'Waiting for the practical part',
      ['Theory part', 'Practical part', 'Overall'],
      'Not available yet',
      'Not decided',
      'Submitted on',
    ],
    [
      'ar',
      'نتيجتك',
      'بانتظار الجزء العملي',
      ['الجزء النظري', 'الجزء العملي', 'المجموع'],
      'غير متاح بعد',
      'لم يُحسم',
      'سُلِّمت في',
    ],
  ] as const) {
    const where = `${locale} pending`;
    const html = await render({ locale, state: submittedState(pending()) });
    inOrder(
      html,
      [
        'placement-header',
        'placement-status',
        'placement-thresholds',
        'placement-result',
      ],
      where,
    );
    const status = statusBadge(html);
    assert.equal(status.tone, 'info', where);
    assert.equal(status.text, badge, where);
    const time = momentText(locale, submittedAt, 'Africa/Cairo');
    const timeAt = html.indexOf(`<bdi>${time}</bdi>`);
    assert.ok(timeAt >= 0, `${where}: submitted time in <bdi>`);
    assert.ok(
      timeAt > classAt(html, 'placement-status') &&
        timeAt < classAt(html, 'placement-thresholds'),
      `${where}: submitted line between the badge and the thresholds`,
    );
    assert.ok(textOf(html).includes(textOf(`${sent} ${time}`)), where);
    checkThresholds(html, locale, where);
    const dl = resultTerms(html, title);
    assert.deepEqual(dl.terms, [...terms], where);
    assert.ok(
      dl.values[0]!.includes(`<bdi>${pct(locale, 66.67)}</bdi>`),
      `${where}: theory score`,
    );
    assert.equal(textOf(dl.values[1]!), notYetText, where);
    assert.equal(textOf(dl.values[2]!), notDecided, where);
    const text = textOf(html);
    for (const line of nullLines[locale])
      assert.ok(text.includes(textOf(line)), `${where}: ${line}`);
    assert.doesNotMatch(html, /ui-tone-(?:success|warning|danger)/, where);
    assert.doesNotMatch(text, passWords, where);
    assert.doesNotMatch(text, failWords, where);
    assert.doesNotMatch(html, /<textarea\b|<form\b/, `${where}: no form`);
    assert.ok(!hasClass(html, 'placement-answers'), `${where}: no questions`);
    assert.ok(!text.includes('Which tag makes a link?'), `${where}: no prompt`);
    assert.deepEqual(
      headings(withoutDialogs(html)).filter((h) => h.startsWith('h2')),
      [`h2 ${title}`],
      where,
    );
  }
  assert.equal(pct('en', 66.67), '66.67%');
  const noTheory = resultTerms(
    await render({
      state: submittedState(attempt({ submittedAt, theoryScore: null })),
    }),
    'Your result',
  );
  assert.equal(textOf(noTheory.values[0]!), 'Not available');
  const noTheoryAr = resultTerms(
    await render({
      locale: 'ar',
      state: submittedState(attempt({ submittedAt, theoryScore: null })),
    }),
    'نتيجتك',
  );
  assert.equal(textOf(noTheoryAr.values[0]!), 'غير متاح');
});

test('AC18: a verified pass shows the success badge and the scores', async () => {
  for (const [locale, title, badge, line] of [
    [
      'en',
      'Your result',
      'Passed, verified by the server',
      'The server recorded your pass for this stage.',
    ],
    ['ar', 'نتيجتك', 'ناجح بتحقق الخادم', 'سجّل الخادم نجاحك في هذه المرحلة.'],
  ] as const) {
    const html = await render({ locale, state: submittedState(passed()) });
    const status = statusBadge(html);
    assert.equal(status.tone, 'success', locale);
    assert.equal(status.text, badge, locale);
    assert.ok(textOf(html).includes(line), line);
    const dl = resultTerms(html, title);
    [90, 85, 87].forEach((score, i) =>
      assert.ok(
        dl.values[i]!.includes(`<bdi>${pct(locale, score)}</bdi>`),
        `${locale}: score ${i + 1}`,
      ),
    );
    assert.doesNotMatch(textOf(html), failWords, locale);
    assert.doesNotMatch(html, /ui-tone-(?:warning|danger)/, locale);
  }
});

test('AC18: a recorded fail shows a warning badge, the retry time in the saved zone and the back link', async () => {
  const momentText = await moment();
  for (const [locale, title, badge, retry] of [
    [
      'en',
      'Your result',
      'This attempt did not pass',
      'You can start a new attempt after',
    ],
    ['ar', 'نتيجتك', 'لم تجتز هذه المحاولة', 'يمكنك بدء محاولة جديدة بعد'],
  ] as const) {
    for (const zone of ['Africa/Cairo', null]) {
      const where = `${locale} ${zone}`;
      const html = await render({
        locale,
        timeZone: zone,
        stageKey: 'a b',
        state: submittedState(notPassed()),
      });
      const status = statusBadge(html);
      assert.equal(status.tone, 'warning', where);
      assert.equal(status.text, badge, where);
      assert.doesNotMatch(html, /ui-tone-(?:danger|success)/, where);
      const time = momentText(locale, retryAt, zone);
      assert.ok(html.includes(`<bdi>${time}</bdi>`), `${where}: retry <bdi>`);
      assert.ok(
        textOf(html).includes(textOf(`${retry} ${time}.`)),
        `${where}: retry line`,
      );
      assert.deepEqual(
        links(html).map((link) => [link.text, link.href]),
        [[backToTest[locale], '/placement/a%20b']],
        where,
      );
      const dl = resultTerms(html, title);
      [40, 50, 46].forEach((score, i) =>
        assert.ok(
          dl.values[i]!.includes(`<bdi>${pct(locale, score)}</bdi>`),
          `${where}: score ${i + 1}`,
        ),
      );
      assert.doesNotMatch(textOf(html), passWords, where);
    }
  }
});

// --- AC 19: copy helpers --------------------------------------------------------

test('AC19: momentText formats in the saved zone, falls back to UTC with a note, and ignores the process zone', async () => {
  const momentText = await moment();
  const saved = process.env.TZ;
  try {
    for (const zone of ['America/Los_Angeles', 'Pacific/Kiritimati']) {
      process.env.TZ = zone;
      const cairo = momentText('en', startedAt, 'Africa/Cairo');
      assert.equal(
        cairo,
        new Intl.DateTimeFormat('en', {
          dateStyle: 'medium',
          timeStyle: 'short',
          timeZone: 'Africa/Cairo',
        }).format(new Date(startedAt)),
        zone,
      );
      assert.ok(cairo.includes('Dec 14, 2026'), `${zone}: ${cairo}`);
      assert.equal(
        momentText('ar', startedAt, 'Africa/Cairo'),
        new Intl.DateTimeFormat('ar-EG', {
          dateStyle: 'medium',
          timeStyle: 'short',
          timeZone: 'Africa/Cairo',
        }).format(new Date(startedAt)),
        zone,
      );
      for (const fallback of [null, 'Not/AZone']) {
        const en = momentText('en', startedAt, fallback);
        assert.ok(en.includes('Dec 13, 2026'), `${zone}: ${en}`);
        assert.ok(en.endsWith(' (UTC)'), en);
        assert.ok(
          momentText('ar', startedAt, fallback).endsWith(' (بتوقيت UTC)'),
        );
      }
    }
  } finally {
    if (saved === undefined) delete process.env.TZ;
    else process.env.TZ = saved;
  }
  const percentText = await exported<(locale: Locale, value: number) => string>(
    COPY,
    'percentText',
  );
  assert.equal(percentText('en', 75.5), '75.5%');
  assert.equal(percentText('en', 66.666), '66.67%');
  assert.equal(percentText('en', 100), '100%');
  assert.equal(percentText('ar', 75.5), pct('ar', 75.5));
  const copy = readIf(`${DIR}placement-copy.ts`);
  assert.ok(copy, 'placement-copy.ts exists');
  assert.doesNotMatch(copy, /['"]use client['"]/);
  assert.doesNotMatch(copy, /Date\.now\(\)|new Date\(\)|process\.env/, 'pure');
  assert.match(copy, /resolveTimeZone\(/);
  assert.match(copy, /export type StartState\b/);
  assert.match(copy, /export type SubmitState\b/);
});

// --- AC 23, 24: a11y and honesty across every state -----------------------------

async function everyState() {
  const states: [string, string][] = [];
  for (const locale of ['en', 'ar'] as const) {
    states.push([`intro ${locale}`, await render({ locale })]);
    states.push([
      `intro no title ${locale}`,
      await render({ locale, stageTitle: null, timeZone: null }),
    ]);
    states.push([`open ${locale}`, await render({ locale, state: open() })]);
    states.push([
      `open utc ${locale}`,
      await render({ locale, state: open(), timeZone: null }),
    ]);
    states.push([
      `open empty ${locale}`,
      await render({ locale, state: open(ok(questions(0))) }),
    ]);
    states.push([
      `open questions failed ${locale}`,
      await render({ locale, state: open(failed('unavailable')) }),
    ]);
    states.push([
      `result pending ${locale}`,
      await render({ locale, state: submittedState(pending()) }),
    ]);
    states.push([
      `result pass ${locale}`,
      await render({ locale, state: submittedState(passed()) }),
    ]);
    states.push([
      `result fail ${locale}`,
      await render({ locale, state: submittedState(notPassed()) }),
    ]);
    states.push([
      `not found ${locale}`,
      await render({ locale, state: { kind: 'notFound' } }),
    ]);
    states.push([
      `attempt not found ${locale}`,
      await render({ locale, state: { kind: 'attemptNotFound' } }),
    ]);
    for (const error of ['unavailable', 'failed', 'unauthenticated'])
      states.push([
        `attempt ${error} ${locale}`,
        await render({
          locale,
          state: {
            kind: 'attempt',
            attemptId,
            attempt: failed(error),
            questions: failed(error),
          },
        }),
      ]);
    states.push([`signed out ${locale}`, await signedOut(locale)]);
    states.push([
      `signed out attempt ${locale}`,
      await signedOut(locale, 'html', attemptId),
    ]);
  }
  return states;
}

test('AC23: one h1, hidden SVGs, <bdi> isolation, and no glyphs, emoji or template text in any state', async () => {
  for (const [where, html] of await everyState()) {
    assert.equal((html.match(/<h1\b/g) ?? []).length, 1, `${where}: one h1`);
    for (const svg of html.match(/<svg\b[^>]*>/g) ?? [])
      assert.match(svg, /aria-hidden="true"/, where);
    const text = textOf(html);
    assert.doesNotMatch(text, /[✓▶→←⌘✕]/u, `${where}: glyphs`);
    assert.doesNotMatch(text, /\p{Extended_Pictographic}/u, `${where}: emoji`);
    assert.doesNotMatch(
      text,
      /\{time\}|\{k\}|\{n\}|\{i\}|\$\{|undefined|\bnull\b|NaN/,
      where,
    );
    // Every percent is isolated.
    for (const m of html.matchAll(/>([^<>]*[%٪][^<>]*)</g))
      assert.match(
        html.slice(Math.max(0, m.index! - 5), m.index! + 1),
        /<bdi>$/,
        `${where}: ${m[1]} in <bdi>`,
      );
  }
});

test('AC24: no XP, timer, duration, weights, grader, PRD or raw code text, and no ids or pins in any state', async () => {
  for (const [where, html] of await everyState()) {
    const text = textOf(html);
    for (const banned of [
      /XP/,
      /نقطة خبرة/,
      /45 دقيقة/,
      /45 min/i,
      /minutes/i,
      /دقائق/,
      /24 ساعة/,
      /24 hours/i,
      /≥/,
      /PRD/,
      /platform_verified/,
      /Rubric/i,
      /Sandbox/i,
      /auto-?grader/i,
      /40\/60/,
      /#\s*[0-9٠-٩]/,
      /retry_cooldown/,
      /attempt_locked/,
      /placement_result_pending/,
      /placement_attempt_submitted/,
      /assessmentRevision|configVersion|questionKey/,
    ])
      assert.doesNotMatch(text, banned, `${where}: ${banned}`);
    for (const hidden of [attemptId, String(revision), String(config), ...keys])
      assert.ok(!text.includes(hidden), `${where}: ${hidden}`);
    // The raw verdict never stands alone as text.
    for (const m of html.matchAll(/>([^<>]+)</g))
      assert.ok(
        !['pass', 'fail', 'html'].includes(m[1]!.trim()),
        `${where}: "${m[1]!.trim()}"`,
      );
    // "timer" only in the intro's no-timer line.
    const timers = (text.match(/timer|مؤقت/gi) ?? []).length;
    assert.equal(timers, where.startsWith('intro') ? 1 : 0, `${where}: timer`);
    if (!where.startsWith('result pass'))
      assert.doesNotMatch(text, passWords, `${where}: pass words`);
    if (!where.startsWith('result fail'))
      assert.doesNotMatch(text, failWords, `${where}: fail words`);
  }
});

// --- AC 25: boundaries ---------------------------------------------------------

test('an open test lives in the page only: the conditions first, no stored copy, and a page shown again after leaving starts over', async () => {
  const Test = await exported<React.FC<Record<string, unknown>>>(
    `${DIR}placement-test`,
    'PlacementTest',
  );
  const html = wrap(
    createElement(Test, {
      locale: 'en',
      stageKey: 'html',
      stageTitle: 'HTML',
      timeZone: null,
      actions: { start: async () => ({ status: 'idle' }) },
    }),
  );
  assert.ok(hasClass(html, 'placement-policy'));
  assert.ok(!hasClass(html, 'placement-answers'));
  const source = readIf(`${DIR}placement-test.tsx`);
  assert.match(source, /'beforeunload'/);
  assert.match(source, /event\.persisted\) setTest\(null\)/);
  assert.doesNotMatch(source, /history\.|searchParams|router/);
});

test('AC25: client markers, no fetch or code-running APIs and the exact api-client imports in app/placement', () => {
  const dir = new URL(DIR, import.meta.url);
  assert.ok(existsSync(dir), 'app/placement/[stage] exists');
  const files = readdirSync(dir).sort();
  for (const name of [
    'actions.ts',
    'answers-form.tsx',
    'loading.tsx',
    'page.tsx',
    'placement-copy.ts',
    'placement-test.tsx',
    'placement-view.tsx',
    'start-form.tsx',
  ])
    assert.ok(files.includes(name), name);
  for (const name of files) {
    const source = read(DIR + name);
    const client = /^'use client';/.test(source);
    assert.equal(
      client,
      ['start-form.tsx', 'answers-form.tsx', 'placement-test.tsx'].includes(
        name,
      ),
      `${name}: 'use client'`,
    );
    for (const banned of [
      /\bfetch\(/,
      /\bmethod:/,
      /localStorage/,
      /sessionStorage/,
      /\beval\(/,
      /new Function\b/,
      /<iframe\b/,
      /\bWorker\(/,
      /setInterval/,
      /setTimeout/,
      /dangerouslySetInnerHTML/,
    ])
      assert.doesNotMatch(source, banned, `${name}: ${banned}`);
    if (!['page.tsx', 'actions.ts'].includes(name))
      assert.deepEqual(valueImports(source, /api-client$/), [], name);
  }
  const placementDir = new URL('./placement/', import.meta.url);
  assert.deepEqual(
    readdirSync(placementDir),
    ['[stage]', 'layout.tsx'],
    'one route',
  );
});

// #41: the stage page links to the test of a stage that has one.
test('AC25: only the stage page links to /placement outside app/placement', () => {
  const app = new URL('./', import.meta.url);
  const walk = (dir: URL): URL[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? entry.name === 'placement'
          ? []
          : walk(new URL(`${entry.name}/`, dir))
        : /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.test.ts')
          ? [new URL(entry.name, dir)]
          : [],
    );
  assert.deepEqual(
    walk(app)
      .filter((file) => /['"`]\/placement\b/.test(readFileSync(file, 'utf8')))
      .map((file) => decodeURIComponent(file.href.slice(app.href.length))),
    ['roadmap/[stage]/stage-view.tsx'],
  );
});

// --- AC 20, 21, 22: stylesheet -------------------------------------------------

// The stylesheet reader of assignment-view.test.ts: top-level rules and the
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
/** The value of `prop` from the last rule whose selector matches `test`. */
function valueWhere(test: RegExp, prop: string, width: number) {
  let found: string | undefined;
  for (const rule of rules)
    if (rule.selectors.some((s) => test.test(s)) && applies(rule.media, width))
      for (const [name, val] of rule.decls) if (name === prop) found = val;
  return found;
}
const placementRules = rules.filter((rule) =>
  rule.selectors.some((selector) => /\.placement-/.test(selector)),
);
const squash = (text: string | undefined) => text?.replace(/\s+/g, '');
const sectionMark = /\/\*[^*]*Placement \(#83b\)/;

test('AC22: one "Placement (#83b)" section with tokens, logical properties and scale radii only', () => {
  assert.match(stylesheet, sectionMark);
  const at = stylesheet.search(sectionMark);
  for (const rule of parseCss(stylesheet.slice(0, at)))
    assert.ok(
      !rule.selectors.some((s) => /\.placement-/.test(s)),
      `${rule.selectors.join(', ')} is before the section`,
    );
  assert.ok(placementRules.length > 5, 'placement rules found');
  for (const rule of placementRules) {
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
        /^(?:(?:margin|padding|border|inset|scroll-margin|scroll-padding)-(?:left|right|top|bottom)\b|(?:left|right|top|bottom)$|(?:min-|max-)?(?:width|height)$|border-(?:top|bottom)-(?:left|right)-radius$)/,
        where,
      );
      assert.doesNotMatch(prop!, /^(transition|animation)/, where);
      assert.notEqual(prop, 'order', where);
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
  }
});

test('AC20: the steps sit at the inline end of the header from 1100px, and the thresholds are three columns from 720px', () => {
  assert.equal(value('.placement-header', 'align-items', 1440), 'end');
  assert.match(
    value('.placement-header', 'display', 1440) ?? '',
    /^(flex|grid)$/,
    'the header is a row from 1100px',
  );
  assert.equal(
    valueWhere(/\.placement-steps\b/, 'flex-wrap', 320),
    'wrap',
    'the steps wrap on narrow screens',
  );
  for (const width of [720, 1100, 1440])
    assert.equal(
      squash(value('.placement-thresholds', 'grid-template-columns', width)),
      'repeat(3,minmax(0,1fr))',
      `${width}px`,
    );
  for (const width of [320, 600, 719])
    assert.notEqual(
      squash(value('.placement-thresholds', 'grid-template-columns', width)),
      'repeat(3,minmax(0,1fr))',
      `${width}px is one column`,
    );
  const gap =
    value('.placement-thresholds', 'gap', 1440) ??
    value('.placement-thresholds', 'column-gap', 1440);
  assert.ok(gap, 'a threshold gap');
  assert.ok(px(gap) >= 16 && px(gap) <= 20, `gap ${gap}`);
});

test('AC21: the title is about 2rem from 720px and 1.5rem below, text wraps and textareas fill the line', () => {
  const size = (width: number) => {
    const found = value('.placement-title', 'font-size', width);
    assert.ok(found, `.placement-title font-size at ${width}`);
    return px(found);
  };
  assert.ok(size(1440) >= 28 && size(1440) <= 36, `1440: ${size(1440)}`);
  assert.ok(size(720) >= 28 && size(720) <= 36, `720: ${size(720)}`);
  assert.ok(size(320) >= 20 && size(320) <= 26, `320: ${size(320)}`);
  assert.equal(value('.placement-title', 'overflow-wrap', 320), 'anywhere');
  assert.equal(
    valueWhere(/\.placement-[\w-]+.*\btextarea\b/, 'inline-size', 320),
    '100%',
  );
  for (const rule of placementRules)
    for (const [prop, val] of rule.decls)
      if (prop === 'white-space')
        assert.doesNotMatch(val!, /nowrap/, rule.selectors.join(', '));
});

test('AC12 and AC23: the start button is at least 48px tall, and actions are at least 44px on narrow screens', () => {
  const tall = (width: number, min: number) =>
    placementRules.some(
      (rule) =>
        applies(rule.media, width) &&
        rule.decls.some(
          ([prop, val]) =>
            prop === 'min-block-size' &&
            /^[\d.]+(px|rem)$/.test(val!) &&
            px(val!) >= min,
        ),
    );
  assert.ok(tall(1440, 48), 'a 48px action at 1440px');
  for (const width of [320, 920])
    assert.ok(tall(width, 44), `actions at least 44px tall at ${width}px`);
});
