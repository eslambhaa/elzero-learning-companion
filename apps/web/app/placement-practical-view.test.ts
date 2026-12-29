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
  placementPracticalResponseSchema,
  placementQuestionsResponseSchema,
  type PlacementAttemptResponse,
  type PlacementPracticalResponse,
} from '@elzero/shared';

// Issue 117, part 117b: the learner's practical step on /placement/[stage].
// Spec: .abdy/jobs/117/spec2.md §5 (AC20–AC22, AC24); test list:
// .abdy/jobs/117/tests-b.md.
// Contract (beyond the spec text):
// - api-client.ts exports getPlacementPractical(id) (a PlacementReadResult)
//   and submitPlacementPractical(id, body) ({ ok: true } | { ok: false,
//   error }), with the error union PlacementPracticalSubmitError.
// - The practical part lives in app/_placement-practical/ (a private
//   folder, not a route), because the 83b tests fix app/placement's files,
//   client markers and api-client imports:
//   practical-actions.ts ('use server') exports submitPracticalAction(
//   attemptId, answers); practical-form.tsx ('use client') exports
//   PracticalForm and PracticalOutcome; practical-blocks.tsx the read-only
//   cards; practical-copy.ts practicalText; practical-read.ts readPractical.
// - PlacementView's `attempt` state takes an optional `practical` (the
//   getPlacementPractical result) and its actions an optional
//   submitPractical(attemptId, answers).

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
const sessionValue = 'session-value-117b';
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
const DIR = './_placement-practical/';
const VIEW = './placement/[stage]/placement-view';
const router = {
  back: () => undefined,
  forward: () => undefined,
  refresh: () => undefined,
  push: () => undefined,
  replace: () => undefined,
  prefetch: () => undefined,
};
// Entities are kept (so escaped text stays visible as &lt;); only React's
// text separators go.
const wrap = (element: ReactElement) =>
  renderToStaticMarkup(
    createElement(
      AppRouterContext.Provider,
      { value: router as never },
      element,
    ),
  ).replace(/<!-- -->/g, '');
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
      .replace(/\s+([).,:،؛;])/g, '$1')
      .trim(),
  );
const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');
const readIf = (path: string) =>
  existsSync(new URL(path, import.meta.url)) ? read(path) : '';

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
/** The element labelled by the heading whose text is `title`. */
function labelled(html: string, level: 2 | 3, title: string): string {
  const heading = [
    ...html.matchAll(
      new RegExp(`<h${level}\\b([^>]*)>([\\s\\S]*?)</h${level}>`, 'g'),
    ),
  ].find((m) => textOf(m[2]!) === title);
  assert.ok(heading, `no h${level} "${title}"`);
  const id = heading[1]!.match(/\bid="([^"]+)"/)?.[1];
  assert.ok(id, `h${level} "${title}" has no id`);
  const at = html.indexOf(`aria-labelledby="${id}"`);
  assert.ok(at >= 0, `nothing is labelled by "${title}"`);
  return outer(html, html.lastIndexOf('<', at));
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

// --- Fixtures ----------------------------------------------------------------

const attemptId = '5b0c7d2e-41f3-4a8b-9c6d-2e1f0a3b4c5d';
const startedAt = '2026-12-13T22:30:00.000Z';
const submittedAt = '2026-12-13T23:10:00.000Z';
const dueAt = '2026-12-16T23:10:00.000Z';
function attempt(over: Record<string, unknown> = {}): PlacementAttemptResponse {
  return placementAttemptResponseSchema.parse({
    id: attemptId,
    stageKey: 'html',
    assessmentRevision: 417,
    configVersion: 913,
    theoryScore: null,
    practicalScore: null,
    overallScore: null,
    verdict: null,
    thresholds: { overall: 80, theory: 60, practical: 70 },
    retryEligibleAt: null,
    startedAt,
    submittedAt: null,
    ...over,
  });
}
const pendingAttempt = () => attempt({ submittedAt, theoryScore: 75 });
const passedAttempt = () =>
  attempt({
    submittedAt,
    theoryScore: 75,
    practicalScore: 90,
    overallScore: 84,
    verdict: 'pass',
  });
const failedAttempt = () =>
  attempt({
    submittedAt,
    theoryScore: 90,
    practicalScore: 70,
    overallScore: 78,
    verdict: 'fail',
    retryEligibleAt: '2026-12-15T09:00:00.000Z',
  });
const scriptPrompt = 'Build a card.\n<script>alert(1)</script> stays text.';
const practicalKeys = ['card-layout', 'nav-list'];
function practical(
  over: Partial<PlacementPracticalResponse> = {},
): PlacementPracticalResponse {
  return placementPracticalResponseSchema.parse({
    questions: [
      { questionKey: practicalKeys[0], prompt: scriptPrompt },
      { questionKey: practicalKeys[1], prompt: 'Mark up a navigation list.' },
    ],
    submitted: false,
    review: null,
    ...over,
  });
}
const waitingPractical = () =>
  practical({
    submitted: true,
    review: {
      state: 'review_needed',
      dueAt,
      finalizedAt: null,
      feedback: null,
    },
  });
const feedbackText = 'Good structure.\n<b>Use</b> a <nav> landmark next time.';
const finalPractical = (feedback: string | null = feedbackText) =>
  practical({
    submitted: true,
    review: {
      state: 'finalized',
      dueAt,
      finalizedAt: '2026-12-14T10:00:00.000Z',
      feedback,
    },
  });
const noTasks = () =>
  placementPracticalResponseSchema.parse({
    questions: [],
    submitted: false,
    review: null,
  });
const theory = () =>
  placementQuestionsResponseSchema.parse({
    questions: [{ questionKey: 'link-tag', prompt: 'Which tag makes a link?' }],
  });
const ok = <T>(value: T) => ({ ok: true as const, data: value });
const failed = (error: string) => ({ ok: false as const, error });
const stateOf = (value: PlacementAttemptResponse, practicalRead?: unknown) => ({
  kind: 'attempt',
  attemptId,
  attempt: ok(value),
  questions: ok(theory()),
  ...(practicalRead === undefined ? {} : { practical: practicalRead }),
});
const sent: unknown[] = [];
const actions = {
  start: async () => ({ status: 'idle' }),
  submit: async () => ({ status: 'idle' }),
  submitPractical: async (id: unknown, answers: unknown) => {
    sent.push([id, answers]);
    return { status: 'sent' };
  },
};
type Locale = 'en' | 'ar';
const locales = ['en', 'ar'] as const;
async function render(
  locale: Locale,
  state: unknown,
  withActions: Record<string, unknown> = actions,
) {
  const View = await exported<React.FC<Record<string, unknown>>>(
    VIEW,
    'PlacementView',
  );
  return wrap(
    createElement(View, {
      locale,
      stageKey: 'html',
      stageTitle: 'HTML',
      timeZone: 'Africa/Cairo',
      state,
      actions: withActions,
    }),
  );
}

const copy = {
  en: {
    title: 'Practical part',
    task: (i: number, n: number) => `Task ${i} of ${n}`,
    label: (i: number) => `Your answer to task ${i}`,
    count: '0 of 20,000 characters',
    send: 'Send for review',
    sentBadge: 'Waiting for review',
    sentLine: 'Sent for review. A reviewer usually answers within 3 days.',
    feedback: "Reviewer's feedback",
    noFeedback: 'The reviewer left no written feedback.',
    notYet: 'not available yet',
    note: 'Checked by a reviewer',
    notSent: 'Not sent yet',
    reload: 'Reload the page',
  },
  ar: {
    title: 'الجزء العملي',
    task: (i: number, n: number) =>
      `المهمة ${i.toLocaleString('ar-EG')} من ${n.toLocaleString('ar-EG')}`,
    label: (i: number) => `إجابتك عن المهمة ${i.toLocaleString('ar-EG')}`,
    count: '٠ من ٢٠٬٠٠٠ حرفًا',
    send: 'أرسل للمراجعة',
    sentBadge: 'بانتظار المراجعة',
    sentLine: 'أُرسلت للمراجعة. عادةً يرد المراجع خلال ثلاثة أيام.',
    feedback: 'ملاحظات المراجع',
    noFeedback: 'لم يكتب المراجع ملاحظات.',
    notYet: 'غير متاح بعد',
    note: 'يراجعه مراجع',
    notSent: 'لم تُرسل بعد',
    reload: 'أعد تحميل الصفحة',
  },
};

// --- Fetch stub --------------------------------------------------------------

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
const headerOf = (init: RequestInit, name: string) =>
  new Headers(init.headers).get(name);

/** No session and no base URL: fixed answers, without any request. */
async function noSessionNoBase(
  run: () => Promise<unknown>,
  unauthenticated: unknown,
  unavailable: unknown,
) {
  const signedOut = await withFetch(
    () => json(200, {}),
    async () => {
      session.value = null;
      return run();
    },
  );
  assert.deepEqual(signedOut.result, unauthenticated);
  assert.equal(signedOut.calls.length, 0, 'no request without a session');
  const noBase = await withFetch(
    () => json(200, {}),
    async () => {
      delete process.env.NEXT_PUBLIC_API_URL;
      return run();
    },
  );
  assert.deepEqual(noBase.result, unavailable);
  assert.equal(noBase.calls.length, 0, 'no request without the API URL');
}

// --- P1, P2: API client ------------------------------------------------------

type ReadPractical = (id: string) => Promise<Record<string, unknown>>;
type SubmitPractical = (
  id: string,
  body: unknown,
) => Promise<Record<string, unknown>>;

test('P1: getPlacementPractical GETs the encoded attempt with the bearer, no-store and a timeout, and maps every outcome', async () => {
  const get = await exported<ReadPractical>(
    './api-client',
    'getPlacementPractical',
  );
  const body = practical();
  const { result, calls } = await withFetch(
    () => json(200, body),
    () => get('a b/c'),
  );
  assert.deepEqual(result, { ok: true, data: body });
  assert.equal(calls.length, 1);
  assert.equal(
    calls[0]!.url,
    'http://api.test/v1/placement/attempts/a%20b%2Fc/practical',
  );
  assert.equal(calls[0]!.init.method ?? 'GET', 'GET');
  assert.equal(
    headerOf(calls[0]!.init, 'authorization'),
    `Bearer ${sessionValue}`,
  );
  assert.equal(calls[0]!.init.body, undefined, 'no body');
  assert.equal(calls[0]!.init.cache, 'no-store');
  assert.ok(calls[0]!.init.signal instanceof AbortSignal, 'a timeout signal');
  for (const [response, error] of [
    [problem(404, 'placement_attempt_not_found'), 'notFound'],
    [problem(401, 'unauthenticated'), 'unauthenticated'],
    [problem(503, 'service_unavailable'), 'unavailable'],
    [problem(500, 'internal_error'), 'failed'],
    [json(200, { questions: [], submitted: 'no', review: null }), 'failed'],
    [json(200, { ...body, rubric: [] }), 'failed'],
  ] as const) {
    const out = await withFetch(
      () => response.clone(),
      () => get(attemptId),
    );
    assert.deepEqual(out.result, { ok: false, error }, error);
  }
  const thrown = await withFetch(
    () => {
      throw new TypeError('network');
    },
    () => get(attemptId),
  );
  assert.deepEqual(thrown.result, { ok: false, error: 'unavailable' });
  await noSessionNoBase(
    () => get(attemptId),
    { ok: false, error: 'unauthenticated' },
    { ok: false, error: 'unavailable' },
  );
});

test('P2: submitPlacementPractical POSTs exactly the JSON body and maps every status, the two 409 codes apart', async () => {
  const submit = await exported<SubmitPractical>(
    './api-client',
    'submitPlacementPractical',
  );
  const body = {
    answers: [
      { questionKey: 'card-layout', text: '<div class="card"></div>' },
      { questionKey: 'nav-list', text: 'nav > ul' },
    ],
  };
  const { result, calls } = await withFetch(
    () => json(201, { submitted: true }),
    () => submit(attemptId, body),
  );
  assert.deepEqual(result, { ok: true });
  assert.equal(
    calls[0]!.url,
    `http://api.test/v1/placement/attempts/${attemptId}/practical`,
  );
  assert.equal(calls[0]!.init.method, 'POST');
  assert.equal(
    headerOf(calls[0]!.init, 'authorization'),
    `Bearer ${sessionValue}`,
  );
  assert.equal(headerOf(calls[0]!.init, 'content-type'), 'application/json');
  assert.equal(headerOf(calls[0]!.init, 'idempotency-key'), null);
  assert.deepEqual(JSON.parse(String(calls[0]!.init.body)), body);
  assert.equal(calls[0]!.init.cache, 'no-store');
  assert.ok(calls[0]!.init.signal instanceof AbortSignal);
  for (const [response, error] of [
    [problem(400, 'invalid_request'), 'invalid'],
    [problem(401, 'unauthenticated'), 'unauthenticated'],
    [problem(404, 'placement_attempt_not_found'), 'notFound'],
    [problem(409, 'practical_not_open'), 'notOpen'],
    [problem(409, 'practical_unavailable'), 'practicalUnavailable'],
    [json(409, null), 'notOpen'],
    [problem(429, 'rate_limited'), 'rateLimited'],
    [problem(503, 'service_unavailable'), 'unavailable'],
    [problem(500, 'internal_error'), 'failed'],
    [json(200, { submitted: true }), 'failed'],
    [json(201, { submitted: false }), 'failed'],
  ] as const) {
    const out = await withFetch(
      () => response.clone(),
      () => submit(attemptId, body),
    );
    assert.deepEqual(out.result, { ok: false, error }, error);
  }
  const thrown = await withFetch(
    () => {
      throw new TypeError('network');
    },
    () => submit(attemptId, body),
  );
  assert.deepEqual(thrown.result, { ok: false, error: 'unavailable' });
  await noSessionNoBase(
    () => submit(attemptId, body),
    { ok: false, error: 'unauthenticated' },
    { ok: false, error: 'unavailable' },
  );
});

test('P2: the client exports the practical error union and uses the shared schemas only', () => {
  const client = read('./api-client.ts');
  const union = client
    .match(/export type PlacementPracticalSubmitError\s*=([^;]*);/)?.[1]
    ?.match(/'[A-Za-z]+'/g)
    ?.map((part) => part.slice(1, -1))
    .sort();
  assert.deepEqual(union, [
    'failed',
    'invalid',
    'notFound',
    'notOpen',
    'practicalUnavailable',
    'rateLimited',
    'unauthenticated',
    'unavailable',
  ]);
  for (const name of [
    'placementPracticalResponseSchema',
    'placementPracticalSubmitResponseSchema',
    'type PlacementPracticalSubmit',
  ])
    assert.match(client, new RegExp(`\\b${name}\\b`), name);
});

// --- P3: the server action -----------------------------------------------------

type PracticalAction = (
  attemptId: unknown,
  answers: unknown,
) => Promise<Record<string, unknown>>;
const action = () =>
  exported<PracticalAction>(`${DIR}practical-actions`, 'submitPracticalAction');

test('P3: submitPracticalAction answers invalid without a request for a bad id or a body the shared schema refuses', async () => {
  const submit = await action();
  const good = [{ questionKey: 'card-layout', text: 'x' }];
  for (const [id, answers] of [
    ['not-a-uuid', good],
    [undefined, good],
    [attemptId, []],
    [attemptId, [{ questionKey: 'card-layout', text: '' }]],
    [attemptId, [{ questionKey: 'card-layout', text: 'x'.repeat(20001) }]],
    [
      attemptId,
      [
        { questionKey: 'card-layout', text: 'a' },
        { questionKey: 'card-layout', text: 'b' },
      ],
    ],
    [attemptId, [{ questionKey: 'card-layout', text: 'x', extra: 1 }]],
    [attemptId, 'card-layout'],
  ] as const) {
    const { result, calls } = await withFetch(
      () => json(201, { submitted: true }),
      () => submit(id, answers),
    );
    assert.deepEqual(result, { status: 'error', error: 'invalid' });
    assert.equal(calls.length, 0, JSON.stringify(answers).slice(0, 40));
  }
});

test('P3: submitPracticalAction sends the answers once, answers sent on 201 and passes every refusal on, revalidating nothing', async () => {
  const submit = await action();
  const answers = [
    { questionKey: 'card-layout', text: '<div>\n  card\n</div>' },
    { questionKey: 'nav-list', text: 'قائمة' },
  ];
  revalidated.length = 0;
  const { result, calls } = await withFetch(
    () => json(201, { submitted: true }),
    () => submit(attemptId, answers),
  );
  assert.deepEqual(result, { status: 'sent' });
  assert.equal(calls.length, 1);
  assert.deepEqual(JSON.parse(String(calls[0]!.init.body)), { answers });
  for (const [response, error] of [
    [problem(409, 'practical_not_open'), 'notOpen'],
    [problem(409, 'practical_unavailable'), 'practicalUnavailable'],
    [problem(404, 'placement_attempt_not_found'), 'notFound'],
    [problem(429, 'rate_limited'), 'rateLimited'],
    [problem(503, 'service_unavailable'), 'unavailable'],
  ] as const) {
    const out = await withFetch(
      () => response.clone(),
      () => submit(attemptId, answers),
    );
    assert.deepEqual(out.result, { status: 'error', error });
  }
  assert.deepEqual(revalidated, [], 'the page is dynamic: no revalidation');
});

// --- P4–P10: the view ------------------------------------------------------------

test('P4 (AC20): after the theory result, a Practical part section holds one card per task, with the prompt as text and a labelled box', async () => {
  for (const locale of locales) {
    const c = copy[locale];
    const html = await render(
      locale,
      stateOf(pendingAttempt(), ok(practical())),
    );
    const result = byClass(html, 'placement-result');
    const part = labelled(html, 2, c.title);
    assert.ok(html.indexOf(result) < html.indexOf(part), 'after the result');
    const cards = allByClass(part, 'placement-practical-task');
    assert.equal(cards.length, 2, `${locale}: one card per task`);
    cards.forEach((card, i) => {
      assert.match(card, /^<section\b[^>]*class="ui-card/, 'a Card');
      assert.equal(
        textOf(card.match(/<h3\b[^>]*>([\s\S]*?)<\/h3>/)![1]!),
        c.task(i + 1, 2),
      );
      const prompt = byClass(card, 'placement-practical-prompt');
      assert.match(prompt, /^<p\b[^>]*dir="auto"/);
      const areas = tags(card, 'textarea');
      assert.equal(areas.length, 1, 'one box');
      const area = areas[0]!;
      const fieldId = attr(area, 'id');
      assert.ok(fieldId, 'the box has an id');
      const label = [
        ...card.matchAll(/<label\b([^>]*)>([\s\S]*?)<\/label>/g),
      ].find((m) => attr(m[1]!, 'for') === fieldId);
      assert.ok(label, `${locale}: a visible label for the box`);
      assert.equal(textOf(label[2]!), c.label(i + 1));
      assert.equal(attr(area, 'maxLength'), '20000');
      assert.equal(attr(area, 'dir'), 'auto');
      assert.equal(attr(area, 'name'), `practical.${practicalKeys[i]}`);
      const describedBy = attr(area, 'aria-describedby')!.split(' ');
      assert.ok(
        describedBy.includes(attr(prompt, 'id')!),
        'described by the prompt',
      );
      const count = byClass(card, 'placement-practical-count');
      assert.ok(describedBy.includes(attr(count, 'id')!), 'and by the count');
      assert.match(count, /aria-live="polite"/, 'the count is polite');
      assert.equal(textOf(count), c.count);
    });
    // The prompt is text: the <script> in it is escaped, never markup.
    assert.ok(part.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.doesNotMatch(html, /<script\b/);
    assert.match(
      readIf('./styles.css'),
      /\.placement-practical-prompt[\s\S]*?white-space:\s*pre-wrap/,
    );
  }
});

test('P4 (AC20): one Send for all answers, disabled until every answer has text, busy while sending, with a polite outcome line', async () => {
  for (const locale of locales) {
    const c = copy[locale];
    const html = await render(
      locale,
      stateOf(pendingAttempt(), ok(practical())),
    );
    const part = labelled(html, 2, c.title);
    const forms = tags(part, 'form');
    assert.equal(forms.length, 1, 'one form');
    const send = buttons(part);
    assert.equal(send.length, 1, 'one button');
    assert.equal(send[0]!.text, c.send);
    assert.equal(attr(send[0]!.attrs, 'type'), 'submit');
    assert.match(send[0]!.attrs, /\sdisabled=""/, 'disabled while empty');
    const hint = attr(send[0]!.attrs, 'aria-describedby');
    assert.ok(hint && part.includes(`id="${hint}"`), 'Send names why');
    const live = part.match(
      /<p\b(?=[^>]*role="status")(?=[^>]*aria-live="polite")[^>]*>([\s\S]*?)<\/p>/,
    );
    assert.ok(live, 'a polite outcome line');
    assert.equal(textOf(live[1]!), '', 'empty before a send');
  }
  const form = read(`${DIR}practical-form.tsx`);
  assert.match(form, /^'use client';/);
  assert.match(form, /disabled=\{!complete \|\| pending\}/);
  assert.match(form, /aria-busy=\{pending \|\| undefined\}/);
  assert.match(form, /\.trim\(\) !== ''/, 'whitespace is not an answer');
  // The boxes are controlled and only typing and the kept draft change them,
  // so an error keeps every typed answer.
  assert.equal(form.split('setAnswers(').length - 1, 2);
  assert.match(form, /value=\{value\}/);
  assert.match(form, /router\.refresh\(\)/);
});

test('the unsent answers are kept per attempt, only for its own tasks, and blocked storage never throws', async () => {
  const draft = (await load(`${DIR}practical-draft`)) as {
    readPracticalDraft: (...args: unknown[]) => Record<string, string>;
    writePracticalDraft: (...args: unknown[]) => boolean;
    removePracticalDraft: (...args: unknown[]) => void;
  };
  const kept = new Map<string, string>();
  const storage = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  };
  const questions = [
    { questionKey: 'a', prompt: 'A' },
    { questionKey: 'b', prompt: 'B' },
  ];
  assert.equal(
    draft.writePracticalDraft(storage, 'one', { a: '<main>', z: 'other' }),
    true,
  );
  assert.deepEqual(draft.readPracticalDraft(storage, 'one', questions), {
    a: '<main>',
  });
  assert.deepEqual(draft.readPracticalDraft(storage, 'two', questions), {});
  draft.writePracticalDraft(storage, 'one', { a: 'x'.repeat(20_001) });
  assert.equal(
    draft.readPracticalDraft(storage, 'one', questions).a!.length,
    20_000,
  );
  draft.removePracticalDraft(storage, 'one');
  assert.equal(kept.size, 0);
  for (const broken of ['{', '[1]', '"text"', '{"a":1}']) {
    storage.getItem = () => broken;
    assert.deepEqual(draft.readPracticalDraft(storage, 'one', questions), {});
  }
  const blocked = {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('full');
    },
    removeItem: () => {
      throw new Error('blocked');
    },
  };
  for (const none of [blocked, null]) {
    assert.deepEqual(draft.readPracticalDraft(none, 'one', questions), {});
    assert.equal(draft.writePracticalDraft(none, 'one', { a: 'x' }), false);
    draft.removePracticalDraft(none, 'one');
  }
});

test('P4 (AC20): every refusal has its own line in both languages and none claims the answers were saved when they were not', async () => {
  const Outcome = await exported<React.FC<Record<string, unknown>>>(
    `${DIR}practical-form`,
    'PracticalOutcome',
  );
  const errors = [
    'invalid',
    'notFound',
    'notOpen',
    'practicalUnavailable',
    'rateLimited',
    'unauthenticated',
    'unavailable',
    'failed',
  ];
  for (const locale of locales) {
    const lines = new Set<string>();
    for (const error of errors) {
      const line = textOf(
        wrap(
          createElement(Outcome, { locale, state: { status: 'error', error } }),
        ),
      );
      assert.ok(line.length > 10, `${locale} ${error}`);
      lines.add(line);
    }
    assert.equal(lines.size, errors.length, `${locale}: one line each`);
    assert.equal(
      wrap(createElement(Outcome, { locale, state: { status: 'idle' } })),
      '',
    );
  }
  const { practicalText } = (await load(`${DIR}practical-copy`)) as {
    practicalText: Record<Locale, { outcomes: Record<string, string> }>;
  };
  for (const error of [
    'invalid',
    'rateLimited',
    'unauthenticated',
    'unavailable',
    'failed',
  ])
    assert.match(
      practicalText.en.outcomes[error]!,
      /Your answers are still here\./,
      error,
    );
  assert.match(practicalText.en.outcomes.unavailable!, /starting/);
});

test('P5 (AC21): with practical tasks the result card no longer says the practical part is not available', async () => {
  for (const locale of locales) {
    const c = copy[locale];
    const html = await render(
      locale,
      stateOf(pendingAttempt(), ok(practical())),
    );
    const result = byClass(html, 'placement-result');
    assert.ok(!textOf(result).includes(c.notYet), `${locale}: result`);
    assert.ok(textOf(result).includes(c.notSent), `${locale}: not sent yet`);
    const thresholds = byClass(html, 'placement-thresholds');
    assert.ok(textOf(thresholds).includes(c.note), `${locale}: the note`);
    assert.ok(!textOf(thresholds).includes(c.notYet), `${locale}: thresholds`);
  }
});

test('P6 (AC21): sent answers show the waiting card with the 3-day line and its badge, and no form', async () => {
  for (const locale of locales) {
    const c = copy[locale];
    const html = await render(
      locale,
      stateOf(pendingAttempt(), ok(waitingPractical())),
    );
    const card = byClass(html, 'placement-practical-waiting');
    assert.match(card, /^<section\b[^>]*class="ui-card/);
    assert.ok(textOf(card).includes(c.sentLine), `${locale}: the 3-day line`);
    assert.equal(
      textOf(byClass(card, 'ui-status-badge')),
      c.sentBadge,
      `${locale}: badge`,
    );
    assert.equal(tags(html, 'form').length, 0, 'no form');
    assert.equal(tags(html, 'textarea').length, 0, 'no box');
    assert.ok(textOf(byClass(html, 'placement-result')).includes(c.sentBadge));
    assert.ok(!hasClass(html, 'placement-practical-feedback'));
  }
});

test('P7 (AC21): after finalize, the result shows the verdict and scores and the feedback as text with its line breaks', async () => {
  for (const locale of locales) {
    const c = copy[locale];
    for (const value of [passedAttempt(), failedAttempt()]) {
      const html = await render(locale, stateOf(value, ok(finalPractical())));
      assert.ok(hasClass(html, 'placement-result'));
      assert.ok(hasClass(html, 'placement-scores'));
      const card = labelled(html, 2, c.feedback);
      const text = byClass(card, 'placement-practical-feedback-text');
      assert.match(text, /^<p\b[^>]*dir="auto"/);
      assert.ok(
        text.includes('Good structure.\n&lt;b&gt;Use&lt;/b&gt; a &lt;nav&gt;'),
        'escaped, with the line break',
      );
      assert.doesNotMatch(card, /<b>|<nav\b/);
      assert.equal(tags(html, 'form').length, 0);
      assert.ok(!hasClass(html, 'placement-practical-waiting'));
    }
    const none = await render(
      locale,
      stateOf(passedAttempt(), ok(finalPractical(null))),
    );
    assert.ok(textOf(labelled(none, 2, c.feedback)).includes(c.noFeedback));
  }
  assert.match(
    readIf('./styles.css'),
    /\.placement-practical-feedback-text[\s\S]*?white-space:\s*pre-wrap/,
  );
});

test('P7 (AC21): the learner never sees a rubric, a reviewer or a question key', async () => {
  for (const locale of locales)
    for (const state of [
      stateOf(pendingAttempt(), ok(practical())),
      stateOf(pendingAttempt(), ok(waitingPractical())),
      stateOf(passedAttempt(), ok(finalPractical())),
    ]) {
      const text = textOf(await render(locale, state));
      for (const banned of [
        /rubric/i,
        /reviewer id/i,
        /claimed/i,
        ...practicalKeys,
      ])
        assert.ok(
          typeof banned === 'string'
            ? !text.includes(banned)
            : !banned.test(text),
          `${locale}: ${banned}`,
        );
    }
});

test('P8 (AC22): without practical tasks, or without a practical read, the page is the 83b page byte for byte', async () => {
  for (const locale of locales)
    for (const value of [
      attempt(),
      pendingAttempt(),
      passedAttempt(),
      failedAttempt(),
    ]) {
      const base = await render(locale, stateOf(value), {
        start: actions.start,
        submit: actions.submit,
      });
      for (const read of [
        null,
        ok(noTasks()),
        failed('notFound'),
        failed('unauthenticated'),
      ])
        assert.equal(
          await render(locale, stateOf(value, read)),
          base,
          `${locale} ${value.verdict ?? (value.submittedAt ? 'pending' : 'open')}`,
        );
    }
});

test('P9: an open attempt with practical tasks says they open after the theory part, with no control', async () => {
  for (const locale of locales) {
    const html = await render(locale, stateOf(attempt(), ok(practical())));
    const card = byClass(html, 'placement-practical');
    assert.ok(!textOf(card).includes(copy[locale].notYet));
    assert.doesNotMatch(card, /<(button|textarea|input|a|form)\b/);
    assert.ok(!hasClass(html, 'placement-practical-part'));
  }
});

test('P10: a practical read that failed (a server that is starting) shows a warning and a reload link, only while no verdict is recorded', async () => {
  for (const locale of locales)
    for (const error of ['unavailable', 'failed']) {
      const html = await render(
        locale,
        stateOf(pendingAttempt(), failed(error)),
      );
      const box = byClass(html, 'placement-practical-failed');
      assert.match(box, /class="ui-banner ui-tone-warning"/);
      const link = box.match(/<a\b([^>]*)>([\s\S]*?)<\/a>/);
      assert.ok(link, 'a reload link');
      assert.equal(attr(link[1]!, 'href'), '');
      assert.equal(textOf(link[2]!), copy[locale].reload);
      const decided = await render(
        locale,
        stateOf(passedAttempt(), failed(error)),
      );
      assert.ok(!hasClass(decided, 'placement-practical-failed'));
    }
});

// --- P11: page and boundaries ------------------------------------------------------

test('P11: the page reads the practical part in its one Promise.all and binds the practical action', () => {
  const page = read('./placement/[stage]/page.tsx');
  const all = [...page.matchAll(/await Promise\.all\(\[([\s\S]*?)\]\)/g)].find(
    (m) => m[1]!.includes('getPlacementAttempt('),
  );
  assert.ok(all);
  assert.match(
    all[1]!,
    /attemptId === null \? null : readPractical\(attemptId\)/,
  );
  assert.equal(
    page.split('readPractical(').length - 1,
    1,
    'one practical read',
  );
  assert.match(page, /kind: 'attempt', attemptId, attempt, practical \}/);
  assert.match(page, /submitPractical: submitPracticalAction/);
  assert.match(
    read(`${DIR}practical-read.ts`),
    /return getPlacementPractical\(attemptId\);/,
  );
});

test('P11: the practical folder is private (not a route), one client module, one server action, no HTML injection, fetch or /placement literal', () => {
  const dir = new URL(DIR, import.meta.url);
  assert.ok(existsSync(dir));
  const files = readdirSync(dir).sort();
  assert.deepEqual(files, [
    'picture.ts',
    'placement-picture.tsx',
    'practical-actions.ts',
    'practical-blocks.tsx',
    'practical-copy.ts',
    'practical-draft.ts',
    'practical-form.tsx',
    'practical-read.ts',
  ]);
  for (const name of files) {
    const source = read(DIR + name);
    assert.equal(
      /^'use client';/.test(source),
      name === 'practical-form.tsx',
      name,
    );
    assert.equal(
      /^'use server';/.test(source),
      name === 'practical-actions.ts',
      name,
    );
    for (const banned of [
      /dangerouslySetInnerHTML/,
      /\bfetch\(/,
      /\beval\(/,
      /new Function\b/,
      /localStorage|sessionStorage/,
      /['"`]\/placement\b/,
      /console\./,
      /page\.tsx/,
    ])
      assert.doesNotMatch(source, banned, `${name}: ${banned}`);
  }
  assert.ok(!files.includes('page.tsx'), 'no route');
  const actionsSource = read(`${DIR}practical-actions.ts`);
  assert.deepEqual(
    [...actionsSource.matchAll(/export\s+async\s+function\s+(\w+)/g)].map(
      (m) => m[1],
    ),
    ['submitPracticalAction'],
  );
  assert.match(actionsSource, /placementAttemptIdSchema/);
  assert.match(actionsSource, /placementPracticalSubmitSchema/);
});

test('P11: the copy has the same keys in both languages, Arabic text in Arabic, and no XP, emoji or "{n}" text', async () => {
  const { practicalText } = (await load(`${DIR}practical-copy`)) as {
    practicalText: Record<Locale, Record<string, unknown>>;
  };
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
  assert.deepEqual(shape(practicalText.ar), shape(practicalText.en));
  const strings = (value: unknown): string[] =>
    typeof value === 'string'
      ? [value]
      : typeof value === 'function'
        ? [String((value as (s: string) => string)('٣'))]
        : typeof value === 'object' && value !== null
          ? Object.values(value).flatMap(strings)
          : [];
  for (const line of strings(practicalText.ar))
    assert.match(line, /[\u0600-\u06ff]/, line);
  for (const line of [
    ...strings(practicalText.en),
    ...strings(practicalText.ar),
  ]) {
    assert.doesNotMatch(
      line,
      /\bXP\b|\p{Extended_Pictographic}|\{n\}|\$\{/u,
      line,
    );
  }
});

// --- P12: stylesheet -----------------------------------------------------------

const header = '/* Placement practical review, issue 117';
function section() {
  const all = read('./styles.css');
  const start = all.indexOf(header);
  assert.ok(start >= 0, `styles.css has "${header}"`);
  assert.equal(all.indexOf(header, start + 1), -1, 'one section');
  return { all, start, text: all.slice(start) };
}
const usedClasses = (dirs: string[], prefix: RegExp) => {
  const walk = (dir: URL): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? walk(new URL(`${entry.name}/`, dir))
        : /\.tsx$/.test(entry.name)
          ? [readFileSync(new URL(entry.name, dir), 'utf8')]
          : [],
    );
  const sources = dirs
    .flatMap((d) => walk(new URL(d, import.meta.url)))
    .join('\n');
  return new Set(
    [
      ...sources.matchAll(
        /className=(?:"([^"]*)"|\{`([^`]*)`\}|\{'([^']*)'\})/g,
      ),
    ]
      .flatMap((m) => (m[1] ?? m[2] ?? m[3] ?? '').split(/\s+/))
      .concat(
        [...sources.matchAll(/'(placement-[\w-]+)(?: [\w-]+)*'/g)].flatMap(
          (m) => m[0].slice(1, -1).split(/\s+/),
        ),
      )
      .filter((c) => prefix.test(c)),
  );
};
const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test('P12 (AC24): one section, appended last after Friend challenges, with a header no older section counter reads as numbered', () => {
  const { all, start, text } = section();
  assert.ok(all.indexOf('/* Friend challenges (issue 123)') < start);
  const line = all.slice(start, all.indexOf('\n', start));
  assert.doesNotMatch(line, /\((?:#|issue)\s?\d/);
  assert.equal(/\n\/\* [^\n]*\(#\d+/.exec(text), null);
  assert.equal(
    /\n\/\* [A-Z][^\n]*\((?:issue|#)\s?\d+/.exec(text.slice(header.length)),
    null,
    'no later numbered section',
  );
});

test('P12 (AC24): the section styles every new practical and review class, and only it does, with tokens and logical properties', () => {
  const { all, start, text } = section();
  const rules = text.replace(/\/\*[\s\S]*?\*\//g, '');
  const used = usedClasses(
    [DIR, './admin/reviews/'],
    /^placement-(practical-|review-)[\w-]+$/,
  );
  assert.ok(used.size >= 12, `classes used: ${[...used]}`);
  const before = all.slice(0, start).replace(/\/\*[\s\S]*?\*\//g, '');
  for (const name of used) {
    assert.match(rules, new RegExp(`\\.${escapeRe(name)}(?![\\w-])`), name);
    assert.doesNotMatch(
      before,
      new RegExp(`\\.${escapeRe(name)}(?![\\w-])`),
      `${name} only in the new section`,
    );
  }
  for (const [, selector, body] of rules.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    assert.doesNotMatch(body!, /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i, selector);
    assert.doesNotMatch(
      body!,
      /(^|[\s;])--[\w-]+\s*:/,
      `${selector}: no new tokens`,
    );
    assert.doesNotMatch(
      body!,
      /(^|[\s;])(margin|padding|border)-(left|right|top|bottom)\s*:|(^|[\s;])(left|right|top|bottom|width|height|min-width|min-height|max-width|max-height)\s*:|text-align\s*:\s*(left|right)|float\s*:|(^|[\s;])direction\s*:/,
      `physical property in ${selector}`,
    );
    assert.doesNotMatch(body!, /(^|[\s;])(transition|animation)\s*:/, selector);
    for (const m of body!.matchAll(/border-radius\s*:\s*([^;]+)/g))
      for (const part of m[1]!.trim().split(/\s+/))
        assert.ok(
          ['0', '8px', '12px', '16px', '9999px'].includes(part),
          selector,
        );
  }
});

test('P12 (AC21, AC24): answers are monospace and isolated, prompts and feedback keep line breaks, and actions are 44px on narrow screens', () => {
  const { text } = section();
  const rule = (selector: string) => {
    const m = text.match(
      new RegExp(`\\n${escapeRe(selector)}\\s*\\{([^}]*)\\}`),
    );
    assert.ok(m, selector);
    return m[1]!;
  };
  const answer = rule('.placement-review-answer');
  assert.match(answer, /unicode-bidi:\s*isolate/);
  assert.match(answer, /white-space:\s*pre;/);
  assert.match(answer, /overflow:\s*auto/);
  assert.match(answer, /font-family:\s*ui-monospace/);
  assert.match(
    rule('.placement-practical-answer'),
    /font-family:\s*ui-monospace/,
  );
  assert.match(rule('.placement-practical-answer'), /inline-size:\s*100%/);
  assert.match(
    rule('.placement-review-hidden'),
    /border:\s*1px solid var\(--warning\)/,
  );
  assert.match(
    text,
    /@media \(max-width: 920px\) \{\s*\.placement-practical-send,[\s\S]*?min-block-size:\s*44px/,
  );
});
