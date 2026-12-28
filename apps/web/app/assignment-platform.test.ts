import { test } from 'node:test';
import assert from 'node:assert/strict';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as React from 'react';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import {
  assignmentResponseSchema,
  assignmentTaskLabel,
  checksFor,
  taskFor,
  type AssignmentResponse,
} from '@elzero/shared';

// Solving an assignment on the platform (0044), on /assignments/[id]: an
// assignment with an on-platform task shows our task text with its label
// and criteria, the editor with the starter, a local Run, Submit code, the
// GitHub form folded as optional and the original assignment link; one
// without a task keeps the link view with a line that it is not on the
// platform yet. The harness is the one of assignment-view.test.ts.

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
// dashboard-challenge.test.ts. `session.value = null` means signed out.
const sessionValue = 'session-value';
const session: { value: string | null } = { value: sessionValue };
const supabaseServer = fileURLToPath(
  new URL('./supabase-server.ts', import.meta.url),
);
createRequire(import.meta.url).cache[supabaseServer] = {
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
const VIEW = './assignments/[id]/assignment-view';
const ACTIONS = './assignments/[id]/actions';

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
    .replace(/\s+([).,:،])/g, '$1')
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
const hasClass = (html: string, name: string) => classAt(html, name) >= 0;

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

const key = 'html.assignment-01';
const sourceUrl = 'https://elzero.org/html-assignments-lessons-from-1-to-5/';
function data(
  assignmentKey: string,
  courseKey: string,
  latestSubmission: unknown = null,
  results?: unknown,
): AssignmentResponse {
  return assignmentResponseSchema.parse({
    assignment: {
      key: assignmentKey,
      titleAr: null,
      titleEn: 'Assignment 1',
      source: {
        url: sourceUrl,
        sourceName: 'Elzero Web School',
        retrievedOn: '2026-11-21',
        attributionNote: null,
      },
    },
    course: { key: courseKey, titleAr: null, titleEn: courseKey },
    group: null,
    latestSubmission,
    ...(results ? { results } : {}),
  });
}
const actions = {
  start: async () => ({ ok: false, error: 'invalid' }),
  report: async () => ({ ok: false, error: 'invalid' }),
  submit: async () => ({ status: 'idle' }),
  submitCode: async () => ({ ok: false, error: 'invalid' }),
};
async function render(
  over: {
    locale?: 'en' | 'ar';
    assignmentKey?: string;
    course?: string;
    latestSubmission?: unknown;
    results?: unknown;
    hasBrowserCheck?: boolean;
  } = {},
) {
  const View = await exported<React.FC<Record<string, unknown>>>(
    VIEW,
    'AssignmentView',
  );
  const assignmentKey = over.assignmentKey ?? key;
  return wrap(
    createElement(View, {
      locale: over.locale ?? 'en',
      result: {
        ok: true,
        data: data(
          assignmentKey,
          over.course ?? 'html',
          over.latestSubmission ?? null,
          over.results,
        ),
      },
      timeZone: 'Africa/Cairo',
      scope: 'u-1',
      assignmentKey,
      actions,
      hasBrowserCheck: over.hasBrowserCheck ?? true,
    }),
  );
}

test('an on-platform task shows the task, its label and what the check looks for', async () => {
  const task = taskFor(key)!;
  for (const locale of ['en', 'ar'] as const) {
    const html = await render({ locale });
    const card = byClass(html, 'assignment-task-card');
    assert.ok(textOf(card).includes(task[locale]), locale);
    assert.ok(textOf(card).includes(assignmentTaskLabel[locale]), locale);
    for (const criterion of checksFor(key))
      assert.ok(textOf(card).includes(criterion[locale]), criterion.id);
    assert.ok(!html.includes('assignment-not-on-platform'), locale);
  }
});

test('the order is task, editor with the starter, Run and Submit code, folded link, original link', async () => {
  const html = await render();
  const order = [
    'assignment-task-card',
    'check-runner',
    'assignment-optional-link',
    'assignment-source',
  ].map((name) => classAt(html, name));
  assert.ok(
    order.every((at) => at >= 0),
    JSON.stringify(order),
  );
  assert.deepEqual(
    [...order].sort((a, b) => a - b),
    order,
  );
  const runner = byClass(html, 'check-runner');
  // The HTML field opens with the starter (escaped in the markup).
  const starter = taskFor(key)!.starter.html;
  const field = runner.match(/<textarea\b[^>]*>([\s\S]*?)<\/textarea>/)?.[1];
  assert.equal(
    field?.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/^\n/, ''),
    starter,
  );
  assert.match(runner, /<button\b[^>]*>Run check<\/button>/);
  assert.match(runner, /<button\b[^>]*>Submit code<\/button>/);
  assert.ok(textOf(runner).includes('in your browser, and saves nothing'));
  const folded = byClass(html, 'assignment-optional-link');
  assert.match(folded, /^<details\b(?![^>]*\bopen\b)/);
  assert.ok(
    textOf(folded).startsWith('Optional: also send a GitHub link'),
    textOf(folded).slice(0, 60),
  );
  assert.ok(hasClass(folded, 'assignment-submit'), 'the GitHub form');
  const source = byClass(html, 'assignment-source');
  assert.ok(
    textOf(source).includes('Original assignment on Elzero Web School'),
  );
  assert.ok(source.includes(`href="${sourceUrl}"`));
  // The header has no second source link.
  assert.ok(!hasClass(byClass(html, 'assignment-header'), 'assignment-source'));
});

test('an assignment without a task keeps the link view and says it is not on the platform yet', async () => {
  for (const [assignmentKey, course, check] of [
    ['css.assignment-99', 'css', true],
    ['typescript.assignment-01', 'typescript', false],
  ] as const) {
    const html = await render({
      assignmentKey,
      course,
      hasBrowserCheck: check,
    });
    assert.ok(
      textOf(byClass(html, 'assignment-not-on-platform')).includes(
        'This assignment is not on the platform yet.',
      ),
      assignmentKey,
    );
    assert.ok(!hasClass(html, 'assignment-task-card'), `${assignmentKey} task`);
    assert.ok(
      !hasClass(html, 'assignment-optional-link'),
      `${assignmentKey} folded`,
    );
    assert.ok(!html.includes('Submit code'), `${assignmentKey} submit`);
    assert.ok(hasClass(html, 'assignment-submit'), `${assignmentKey} form`);
    assert.ok(
      textOf(byClass(html, 'assignment-header')).includes(
        'Read the assignment on Elzero Web School',
      ),
      `${assignmentKey} source`,
    );
  }
  const ar = await render({
    assignmentKey: 'css.assignment-99',
    course: 'css',
    locale: 'ar',
  });
  assert.ok(textOf(ar).includes('هذا التكليف غير متاح على المنصة بعد.'));
});

const submittedAt = '2026-12-13T22:30:00.000Z';
const codeSubmission = {
  id: '3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b',
  assignmentKey: key,
  status: 'submitted',
  evidenceSource: 'code',
  verificationStatus: 'unverified',
  githubUrl: null,
  submittedAt,
};

test('a code submission shows on the status card without a link', async () => {
  const html = await render({ latestSubmission: codeSubmission });
  const status = byClass(html, 'assignment-status-card');
  assert.ok(textOf(status).includes('Written and submitted on this platform'));
  assert.doesNotMatch(status, /href="https:\/\/github\.com/);
  assert.ok(textOf(html).includes('Submitted, unverified'));
  assert.doesNotMatch(textOf(html), /\bPassed\b|\bVerified\b/);
});

test('an unfinished check of a code submission says to submit the code again', async () => {
  const results = {
    check: {
      status: 'pending',
      attemptCount: 1,
      resultSource: 'browser',
      verificationStatus: 'unverified',
      verified: false,
      criteria: [],
      checkedAt: submittedAt,
    },
    review: null,
  };
  for (const [locale, line] of [
    ['en', 'Submit your code again to check it.'],
    ['ar', 'سلّم الكود مرة أخرى لفحصه.'],
  ] as const) {
    const html = await render({
      locale,
      latestSubmission: codeSubmission,
      results,
    });
    const text = textOf(byClass(html, 'assignment-results-check'));
    assert.ok(text.includes(line), text);
  }
});

type SubmitCode = (
  assignmentKey: unknown,
  code: unknown,
  key: unknown,
) => Promise<Record<string, unknown>>;
const code = { html: '<h1>Hi</h1>', css: '', script: '' };
const attempt = 'attempt-0001';

test('submitCode refuses bad input and assignments without a task, with no request', async () => {
  const submit = await exported<SubmitCode>(ACTIONS, 'submitCode');
  for (const [assignmentKey, body, id] of [
    ['css.assignment-99', code, attempt],
    ['Bad Key!', code, attempt],
    [key, { html: '', css: '' }, attempt],
    [key, { html: '', css: '', script: '' }, attempt],
    [key, taskFor(key)!.starter, attempt],
    [key, { ...code, html: 'x'.repeat(50001) }, attempt],
    [key, { ...code, extra: '' }, attempt],
    [key, code, 'short'],
  ] as const) {
    const { result, calls } = await withFetch(
      () => json(201, {}),
      () => submit(assignmentKey, body, id),
    );
    assert.deepEqual(result, { ok: false, error: 'invalid' });
    assert.equal(calls.length, 0);
  }
});

test('submitCode sends the code with its key and maps API errors', async () => {
  const submit = await exported<SubmitCode>(ACTIONS, 'submitCode');
  const { result, calls } = await withFetch(
    () => problem(403, 'stage_locked'),
    () => submit(key, code, attempt),
  );
  assert.deepEqual(result, { ok: false, error: 'locked' });
  const [{ url, init }] = calls as [Call];
  assert.equal(url, 'http://api.test/v1/submissions');
  assert.equal(new Headers(init.headers).get('idempotency-key'), attempt);
  assert.deepEqual(JSON.parse(String(init.body)), { assignmentKey: key, code });
  for (const [response, error] of [
    [problem(409, 'idempotency_key_reused'), 'conflict'],
    [problem(503, 'service_unavailable'), 'unavailable'],
    [problem(400, 'invalid_request'), 'invalid'],
  ] as const) {
    const { result: out } = await withFetch(
      () => response,
      () => submit(key, code, attempt),
    );
    assert.deepEqual(out, { ok: false, error }, error);
  }
});
