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
  assignmentResponseSchema,
  type AssignmentResponse,
} from '@elzero/shared';

// #83a: the assignment page /assignments/[id]. Spec: .abdy/jobs/83/spec.md.
// Contract (beyond the spec text):
// - api-client.ts exports getAssignment(key) and createSubmission(body, key)
//   resolving to { ok: true, data } | { ok: false, error } (AC 1).
// - assignments/[id]/actions.ts exports submitLink(assignmentKey, previous,
//   form) (AC 3) next to startCheck and reportCheck.
// - assignments/[id]/assignment-view.tsx (server, no 'use client') exports
//   AssignmentView({ locale, result, timeZone, scope, assignmentKey,
//   actions: { start, report, submit } }), where result is the
//   getAssignment() result, and AssignmentSignedOut({ locale, assignmentKey })
//   (React reserves the `key` prop, so the route key is `assignmentKey`).
// - assignments/[id]/assignment-copy.ts exports submittedOnText(locale, iso,
//   timeZone), the AR/EN copy (every AC 14 outcome string is one of its
//   exported strings) and keepSubmissionKey(lastError, sameValue), unless
//   keepSubmissionKey lives in assignments/[id]/submission-key.ts.
// - assignments/[id]/submission-form.tsx ('use client') is rendered by the view.
// Class names read: assignment-page, assignment-header, assignment-chips,
// assignment-title, assignment-status, assignment-source, assignment-grid,
// assignment-status-card, assignment-submit, check-runner (existing).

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
const COPY = './assignments/[id]/assignment-copy';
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
// React keeps camelCase names (inputMode, maxLength) in server HTML.
const attr = (attrs: string, name: string) =>
  attrs.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`, 'i'))?.[1];
const links = (html: string) =>
  [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map((m) => ({
    attrs: m[1]!,
    href: attr(m[1]!, 'href') ?? '',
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

// --- Fixtures ----------------------------------------------------------------

const submissionId = '3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b';
const githubUrl = 'https://github.com/learner-one/dom-events-task';
const submittedAt = '2026-12-13T22:30:00.000Z';
const sourceUrl = 'https://elzero.org/js-assignments-from-lesson-86/';
const groupTitle = 'Group title sample';
const submission = () => ({
  id: submissionId,
  assignmentKey: 'js-dom-events',
  status: 'submitted' as const,
  evidenceSource: 'github_url' as const,
  verificationStatus: 'unverified' as const,
  githubUrl,
  submittedAt,
});
function data(over: Record<string, unknown> = {}): AssignmentResponse {
  const base = {
    assignment: {
      key: 'js-dom-events',
      titleAr: 'أحداث صفحة الويب',
      titleEn: 'DOM events',
      source: {
        url: sourceUrl,
        sourceName: 'Elzero Web School',
        retrievedOn: '2026-11-01',
        attributionNote: 'Exercise by Elzero Web School.',
      },
    },
    course: { key: 'javascript', titleAr: 'جافاسكريبت', titleEn: 'JavaScript' },
    group: {
      key: 'js-86-93',
      position: 12,
      titleAr: null,
      titleEn: groupTitle,
      firstLesson: 86,
      lastLesson: 93,
    },
    latestSubmission: null,
  };
  return assignmentResponseSchema.parse({ ...base, ...over });
}
const withSource = (source: unknown) =>
  data({ assignment: { ...data().assignment, source } });
const ok = (value: AssignmentResponse) => ({ ok: true as const, data: value });
const failed = (error: string) => ({ ok: false as const, error });
const actions = {
  start: async () => ({ ok: false, error: 'invalid' }),
  report: async () => ({ ok: false, error: 'invalid' }),
  submit: async () => ({ status: 'idle' }),
};
type Props = {
  locale?: 'en' | 'ar';
  result?: unknown;
  timeZone?: string | null;
  scope?: string | null;
  assignmentKey?: string;
};
async function render(props: Props = {}) {
  const View = await exported<React.FC<Record<string, unknown>>>(
    VIEW,
    'AssignmentView',
  );
  return wrap(
    createElement(View, {
      locale: 'en',
      result: ok(data()),
      timeZone: 'Africa/Cairo',
      scope: 'u-1',
      assignmentKey: 'js-dom-events',
      actions,
      ...props,
    }),
  );
}
async function signedOut(locale: 'en' | 'ar', assignmentKey = 'js-dom-events') {
  const Out = await exported<React.FC<Record<string, unknown>>>(
    VIEW,
    'AssignmentSignedOut',
  );
  return wrap(createElement(Out, { locale, assignmentKey }));
}
const submitted = () => ok(data({ latestSubmission: submission() }));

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
const problem = (status: number, code: string) =>
  json(status, { code, message: code, requestId: 'req-1' });

test('AC1: getAssignment sends one bearer GET with the key encoded and maps every outcome', async () => {
  const get = await exported<(key: string) => Promise<unknown>>(
    './api-client',
    'getAssignment',
  );
  const body = data({ latestSubmission: submission() });
  const { result, calls } = await withFetch(
    () => json(200, body),
    () => get('a b/c'),
  );
  assert.deepEqual(result, { ok: true, data: body });
  assert.equal(calls.length, 1);
  const [{ url, init }] = calls as [Call];
  assert.equal(url, 'http://api.test/v1/assignments/a%20b%2Fc');
  assert.ok(init.method === undefined || init.method === 'GET', 'GET only');
  assert.equal(init.body, undefined, 'no body');
  assert.equal(
    new Headers(init.headers).get('authorization'),
    `Bearer ${sessionValue}`,
  );
  assert.equal(init.cache, 'no-store');
  assert.ok(init.signal, 'a timeout signal');
  const cases: [Response | 'throw', string][] = [
    [problem(401, 'unauthenticated'), 'unauthenticated'],
    [problem(403, 'stage_locked'), 'locked'],
    [problem(404, 'assignment_not_found'), 'notFound'],
    [problem(503, 'service_unavailable'), 'unavailable'],
    [problem(500, 'internal_error'), 'failed'],
    [problem(400, 'invalid_request'), 'failed'],
    // The schema is strict: an extra field fails the parse.
    [json(200, { ...body, extra: 1 }), 'failed'],
    [
      json(200, {
        ...body,
        latestSubmission: { ...submission(), verificationStatus: 'verified' },
      }),
      'failed',
    ],
    ['throw', 'unavailable'],
  ];
  for (const [response, error] of cases) {
    const { result: out } = await withFetch(
      () => {
        if (response === 'throw') throw new TypeError('network');
        return response;
      },
      () => get('js-dom-events'),
    );
    assert.deepEqual(out, { ok: false, error }, error);
  }
  const { result: noToken, calls: none } = await withFetch(
    () => json(200, body),
    async () => {
      session.value = null;
      return get('js-dom-events');
    },
  );
  assert.deepEqual(noToken, { ok: false, error: 'unauthenticated' });
  assert.equal(none.length, 0, 'no request without a session');
  const { result: noBase, calls: noCalls } = await withFetch(
    () => json(200, body),
    async () => {
      delete process.env.NEXT_PUBLIC_API_URL;
      return get('js-dom-events');
    },
  );
  assert.deepEqual(noBase, { ok: false, error: 'unavailable' });
  assert.equal(noCalls.length, 0, 'no request without NEXT_PUBLIC_API_URL');
});

test('AC1: createSubmission POSTs JSON with the idempotency key and maps every outcome', async () => {
  const create = await exported<
    (body: unknown, key: string) => Promise<unknown>
  >('./api-client', 'createSubmission');
  const attempt = 'attempt-0001';
  const body = { assignmentKey: 'js-dom-events', githubUrl };
  const created = { submission: submission() };
  const { result, calls } = await withFetch(
    () => json(201, created),
    () => create(body, attempt),
  );
  assert.deepEqual(result, { ok: true, data: created });
  assert.equal(calls.length, 1);
  const [{ url, init }] = calls as [Call];
  assert.equal(url, 'http://api.test/v1/submissions');
  assert.equal(init.method, 'POST');
  const headers = new Headers(init.headers);
  assert.equal(headers.get('authorization'), `Bearer ${sessionValue}`);
  assert.equal(headers.get('content-type'), 'application/json');
  assert.equal(headers.get('idempotency-key'), attempt);
  assert.deepEqual(JSON.parse(String(init.body)), body);
  assert.equal(init.cache, 'no-store');
  assert.ok(init.signal, 'a timeout signal');
  const cases: [Response | 'throw', string][] = [
    [json(201, { submission: { ...submission(), extra: 1 } }), 'failed'],
    [
      json(201, { submission: { ...submission(), status: 'passed' } }),
      'failed',
    ],
    [problem(400, 'invalid_request'), 'invalid'],
    [problem(401, 'unauthenticated'), 'unauthenticated'],
    [problem(403, 'stage_access_unknown'), 'accessUnknown'],
    [problem(403, 'stage_locked'), 'locked'],
    [new Response('not json', { status: 403 }), 'locked'],
    [problem(404, 'assignment_not_found'), 'notFound'],
    [problem(409, 'idempotency_key_reused'), 'conflict'],
    [problem(429, 'rate_limited'), 'rateLimited'],
    [problem(503, 'service_unavailable'), 'unavailable'],
    [problem(500, 'internal_error'), 'failed'],
    ['throw', 'unavailable'],
  ];
  for (const [response, error] of cases) {
    const { result: out } = await withFetch(
      () => {
        if (response === 'throw') throw new TypeError('network');
        return response;
      },
      () => create(body, attempt),
    );
    assert.deepEqual(out, { ok: false, error }, error);
  }
  const { result: noToken, calls: none } = await withFetch(
    () => json(201, created),
    async () => {
      session.value = null;
      return create(body, attempt);
    },
  );
  assert.deepEqual(noToken, { ok: false, error: 'unauthenticated' });
  assert.equal(none.length, 0, 'no request without a session');
  const { result: noBase, calls: noCalls } = await withFetch(
    () => json(201, created),
    async () => {
      delete process.env.NEXT_PUBLIC_API_URL;
      return create(body, attempt);
    },
  );
  assert.deepEqual(noBase, { ok: false, error: 'unavailable' });
  assert.equal(noCalls.length, 0, 'no request without NEXT_PUBLIC_API_URL');
});

test('AC1: the client uses the shared schemas, exports the error types and defines no local schema', () => {
  const client = read('./api-client.ts');
  const shared = [
    ...client.matchAll(/import\s*\{([^}]*)\}\s*from\s*'@elzero\/shared'/g),
  ]
    .map((m) => m[1]!)
    .join(',');
  for (const name of ['assignmentResponseSchema', 'submissionResponseSchema'])
    assert.match(shared, new RegExp(`\\b${name}\\b`), name);
  const union = (name: string) =>
    client
      .match(new RegExp(`export type ${name}\\s*=([^;]*);`))?.[1]
      ?.match(/'[A-Za-z]+'/g)
      ?.map((part) => part.slice(1, -1))
      .sort();
  assert.deepEqual(union('AssignmentError'), [
    'failed',
    'locked',
    'notFound',
    'unauthenticated',
    'unavailable',
  ]);
  assert.deepEqual(union('SubmissionError'), [
    'accessUnknown',
    'conflict',
    'failed',
    'invalid',
    'locked',
    'notFound',
    'rateLimited',
    'unauthenticated',
    'unavailable',
  ]);
  const body = (name: string) => {
    const at = client.indexOf(`export async function ${name}(`);
    assert.ok(at >= 0, `${name} is defined`);
    const next = client.indexOf('\nexport ', at + 1);
    return client.slice(at, next < 0 ? undefined : next);
  };
  for (const name of ['getAssignment', 'createSubmission']) {
    const fn = body(name);
    assert.match(fn, /encodeURIComponent\(key\)|\/v1\/submissions/, name);
    assert.match(fn, /cache: 'no-store'/, name);
    assert.match(fn, /AbortSignal\.timeout\(/, name);
  }
  assert.match(body('getAssignment'), /encodeURIComponent\(key\)/);
  assert.match(body('createSubmission'), /'idempotency-key'/);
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
      /\b(?:const|let|var)\s+\w*(?:[aA]ssignment|[sS]ubmission)\w*Schema\s*=/,
      `${file.pathname} defines no assignment or submission schema`,
    );
});

// --- AC 3: submitLink ----------------------------------------------------------

type SubmitLink = (
  assignmentKey: unknown,
  previous: unknown,
  form: FormData,
) => Promise<Record<string, unknown>>;
const formOf = (fields: Record<string, string>) => {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return form;
};
const attemptId = 'attempt-0001';

test('AC3: submitLink returns invalid with the typed value and makes no request', async () => {
  const submit = await exported<SubmitLink>(ACTIONS, 'submitLink');
  const idle = { status: 'idle' };
  const long = `https://github.com/learner-one/${'x'.repeat(600)}`;
  const cases: [unknown, Record<string, string>, string][] = [
    ['js-dom-events', { githubUrl: 'not a url', key: attemptId }, 'not a url'],
    [
      'js-dom-events',
      { githubUrl: 'https://gitlab.com/learner-one/repo', key: attemptId },
      'https://gitlab.com/learner-one/repo',
    ],
    [
      'js-dom-events',
      { githubUrl: 'https://github.com/learner-one', key: attemptId },
      'https://github.com/learner-one',
    ],
    ['js-dom-events', { githubUrl, key: 'short' }, githubUrl],
    ['js-dom-events', { githubUrl, key: 'has space 1234' }, githubUrl],
    ['js-dom-events', { githubUrl }, githubUrl],
    ['Bad Key!', { githubUrl, key: attemptId }, githubUrl],
    [42, { githubUrl, key: attemptId }, githubUrl],
    ['js-dom-events', { key: attemptId }, ''],
    ['js-dom-events', { githubUrl: long, key: attemptId }, long.slice(0, 500)],
  ];
  for (const [assignmentKey, fields, value] of cases) {
    const { result, calls } = await withFetch(
      () => json(201, { submission: submission() }),
      () => submit(assignmentKey, idle, formOf(fields)),
    );
    assert.deepEqual(
      result,
      { status: 'error', error: 'invalid', value },
      JSON.stringify([assignmentKey, fields.githubUrl?.slice(0, 40)]),
    );
    assert.equal(calls.length, 0, 'no request for invalid input');
  }
});

test('AC3: submitLink sends the normalized link with the form key and keeps the typed value on an error', async () => {
  const submit = await exported<SubmitLink>(ACTIONS, 'submitLink');
  const typed = 'HTTPS://GitHub.com/learner-one/dom-events-task/';
  const { result, calls } = await withFetch(
    () => problem(403, 'stage_access_unknown'),
    () =>
      submit(
        'js-dom-events',
        { status: 'idle' },
        formOf({ githubUrl: typed, key: attemptId }),
      ),
  );
  assert.deepEqual(result, {
    status: 'error',
    error: 'accessUnknown',
    value: typed,
  });
  assert.equal(calls.length, 1);
  const [{ url, init }] = calls as [Call];
  assert.equal(url, 'http://api.test/v1/submissions');
  assert.equal(init.method, 'POST');
  assert.equal(new Headers(init.headers).get('idempotency-key'), attemptId);
  assert.deepEqual(JSON.parse(String(init.body)), {
    assignmentKey: 'js-dom-events',
    githubUrl,
  });
  for (const [response, error] of [
    [problem(409, 'idempotency_key_reused'), 'conflict'],
    [problem(503, 'service_unavailable'), 'unavailable'],
    [problem(403, 'stage_locked'), 'locked'],
  ] as const) {
    const { result: out } = await withFetch(
      () => response,
      () =>
        submit(
          'js-dom-events',
          { status: 'idle' },
          formOf({ githubUrl: typed, key: attemptId }),
        ),
    );
    assert.deepEqual(out, { status: 'error', error, value: typed }, error);
  }
});

test('AC3 and AC21: actions keeps startCheck and reportCheck, revalidates the page and imports only the allowed client calls', async () => {
  const mod = await load(ACTIONS);
  assert.equal(typeof mod.startCheck, 'function');
  assert.equal(typeof mod.reportCheck, 'function');
  assert.equal(typeof mod.submitLink, 'function');
  const source = read('./assignments/[id]/actions.ts');
  assert.match(source, /^'use server';/);
  assert.match(
    source,
    /import\s*\{[^}]*\brevalidatePath\b[^}]*\}\s*from\s*'next\/cache'/,
  );
  assert.match(
    source,
    /revalidatePath\(\s*`\/assignments\/\$\{encodeURIComponent\([\w.]+\)\}`\s*\)/,
  );
  for (const name of [
    'assignmentKeySchema',
    'githubRepositoryUrlSchema',
    'idempotencyKeySchema',
  ])
    assert.match(source, new RegExp(`\\b${name}\\b`), name);
  assert.deepEqual(
    [...source.matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)]
      .map((m) => m[1])
      .sort(),
    // #126 AC24 adds the two draft actions; 0044 adds submitCode (the
    // editor's code as the submission of an on-platform task).
    [
      'loadDraft',
      'reportCheck',
      'saveDraft',
      'startCheck',
      'submitCode',
      'submitLink',
    ],
  );
});

// --- AC 2, 6, 21: page, loading and boundaries -------------------------------

const valueImports = (source: string, from: RegExp) =>
  [...source.matchAll(/import\s+(type\s+)?\{([^}]*)\}\s*from\s*'([^']+)'/g)]
    .filter((m) => from.test(m[3]!) && !m[1])
    .flatMap((m) => m[2]!.split(','))
    .map((name) => name.trim())
    .filter((name) => name && !name.startsWith('type '))
    .sort();

test('AC2: the page reads no query, returns signed out first and loads data in one Promise.all', () => {
  const page = read('./assignments/[id]/page.tsx');
  assert.doesNotMatch(page, /^\s*['"]use client['"]/);
  assert.doesNotMatch(page, /searchParams/);
  assert.doesNotMatch(page, /userIdSchema/);
  assert.match(page, /decodeURIComponent\(/);
  const first = page.match(/await Promise\.all\(\[([\s\S]*?)\]\)/);
  assert.ok(first, 'a first Promise.all');
  for (const part of [
    /getPreferences\(\)/,
    /\bparams\b/,
    /getSignedInUserId\(\)/,
  ])
    assert.match(first[1]!, part);
  const out = page.search(/<AssignmentSignedOut\b/);
  assert.ok(out >= 0, 'renders AssignmentSignedOut');
  const check = page.search(/scope\s*===\s*null|!scope\b/);
  assert.ok(check >= 0 && check < out, 'the scope check leads to signed out');
  for (const call of ['getAssignment(', 'getSavedPreferences('])
    assert.ok(page.indexOf(call) > out, `${call} only after signed out`);
  assert.equal((page.match(/\bgetAssignment\(/g) ?? []).length, 1);
  const all = [...page.matchAll(/await Promise\.all\(\[([\s\S]*?)\]\)/g)].find(
    (m) => m[1]!.includes('getAssignment('),
  );
  assert.ok(all, 'getAssignment is in a Promise.all');
  assert.match(all[1]!, /getAssignment\(assignmentKey\)/);
  assert.match(all[1]!, /getSavedPreferences\(\)/);
  const body = page.slice(page.search(/export default async function/));
  assert.equal(
    (body.match(/\bawait\b/g) ?? []).length,
    2,
    'two awaits in the page: no waterfall',
  );
  // #126 AC24: the draft is loaded in the same Promise.all.
  assert.deepEqual(valueImports(page, /api-client$/), [
    'getAssignment',
    'getCodeDraft',
    'getSavedPreferences',
  ]);
  assert.match(page, /\.ok\s*\?\s*\w+\.data\.timeZone\s*:\s*null/);
  const at = page.indexOf('<AssignmentView');
  assert.ok(at >= 0, 'renders AssignmentView');
  const tag = page.slice(at, page.indexOf('/>', at));
  for (const prop of [
    'locale',
    'result',
    'timeZone',
    'scope',
    'assignmentKey',
    'actions',
  ])
    assert.match(tag, new RegExp(`\\b${prop}=\\{`), prop);
  assert.match(tag, /start:\s*startCheck/);
  assert.match(tag, /report:\s*reportCheck/);
  assert.match(tag, /submit:\s*submitLink/);
});

test('AC6: the loading state keeps the page section and a status line in both languages', () => {
  const path = './assignments/[id]/loading.tsx';
  assert.ok(existsSync(new URL(path, import.meta.url)), 'loading.tsx exists');
  const loading = read(path);
  assert.match(loading, /assignment-page|from '\.\/assignment-view'/);
  assert.match(loading, /role="status"/);
  assert.match(loading, /getPreferences\(\)/);
  assert.doesNotMatch(loading, /animation|<PageContent\b/);
  const copy = loading + read('./assignments/[id]/assignment-copy.ts');
  assert.ok(copy.includes('Loading the assignment…'));
  assert.ok(copy.includes('جارٍ تحميل التكليف…'));
});

test('AC15 and AC21: client boundaries, no fetch and no new way to run code in app/assignments', () => {
  const dir = './assignments/[id]/';
  for (const name of ['assignment-view.tsx', 'assignment-copy.ts'])
    assert.doesNotMatch(read(dir + name), /['"]use client['"]/, name);
  assert.match(read(dir + 'submission-form.tsx'), /^'use client';/);
  const files = readdirSync(new URL(dir, import.meta.url));
  for (const name of files) {
    const source = read(dir + name);
    assert.doesNotMatch(source, /\bfetch\(|\bmethod:/, name);
    if (['check-runner.tsx', 'code-editor.tsx'].includes(name)) continue;
    assert.doesNotMatch(
      source,
      /<iframe\b|\beval\(|\bFunction\(|\bWorker\(|srcDoc/,
      name,
    );
    if (!['page.tsx', 'actions.ts'].includes(name))
      assert.deepEqual(valueImports(source, /api-client$/), [], name);
  }
  // #126 AC24 adds the two draft calls.
  assert.deepEqual(valueImports(read(dir + 'actions.ts'), /api-client$/), [
    'createCheckJob',
    'createSubmission',
    'getCodeDraft',
    'reportCheckJob',
    'saveCodeDraft',
  ]);
});

// --- AC 4, 5: signed out and errors ----------------------------------------

const noOkParts = (html: string, where: string) => {
  assert.doesNotMatch(html, /<form\b/, `${where}: no form`);
  assert.ok(!hasClass(html, 'check-runner'), `${where}: no check runner`);
  assert.ok(!hasClass(html, 'assignment-status'), `${where}: no status`);
  assert.ok(!hasClass(html, 'assignment-chips'), `${where}: no chip`);
  assert.doesNotMatch(html, /ui-status-badge/, `${where}: no badge`);
};

test('AC4: signed out shows the page h1, a sign-in card and an encoded login link only', async () => {
  for (const [locale, title, line, label] of [
    [
      'en',
      'Assignment',
      'Sign in to view and submit this assignment.',
      'Sign in',
    ],
    ['ar', 'التكليف', 'سجّل الدخول لعرض هذا التكليف وتسليمه.', 'تسجيل الدخول'],
  ] as const) {
    const html = await signedOut(locale, 'a b');
    assert.ok(hasClass(html, 'assignment-page'), 'section');
    assert.ok(hasClass(html, 'page-content'), 'page-content');
    assert.equal(headings(html)[0], `h1 ${title}`);
    assert.equal((html.match(/<h1\b/g) ?? []).length, 1, 'one h1');
    assert.ok(textOf(html).includes(line), line);
    assert.deepEqual(
      links(html).map((link) => [link.text, link.href]),
      [[label, '/login?next=%2Fassignments%2Fa%2520b']],
    );
    noOkParts(html, `signed out ${locale}`);
  }
});

test('AC5: each error kind shows its own text, the roadmap link only for not found and locked', async () => {
  const cases = {
    notFound: [
      'This assignment was not found.',
      'لم يُعثر على هذا التكليف.',
      true,
    ],
    locked: [
      'Complete the earlier stages first to open this assignment.',
      'أكمل المراحل السابقة أولًا لفتح هذا التكليف.',
      true,
    ],
    unavailable: [
      'The assignment could not be loaded right now. Try again later.',
      'تعذّر تحميل التكليف الآن. حاول مرة أخرى لاحقًا.',
      false,
    ],
    failed: [
      'The assignment could not be loaded right now. Try again later.',
      'تعذّر تحميل التكليف الآن. حاول مرة أخرى لاحقًا.',
      false,
    ],
  } as const;
  for (const [error, [en, ar, roadmap]] of Object.entries(cases))
    for (const [locale, line, title, back] of [
      ['en', en, 'Assignment', 'Back to the roadmap'],
      ['ar', ar, 'التكليف', 'العودة إلى خارطة الطريق'],
    ] as const) {
      const where = `${error} ${locale}`;
      const html = await render({ locale, result: failed(error) });
      assert.ok(hasClass(html, 'assignment-page'), where);
      assert.equal(headings(html)[0], `h1 ${title}`, where);
      assert.equal((html.match(/<h1\b/g) ?? []).length, 1, `${where}: one h1`);
      assert.equal(banners(html, 'warning'), 1, `${where}: one warning`);
      assert.equal(banners(html), 1, `${where}: one banner`);
      assert.ok(textOf(html).includes(line), where);
      const list = links(html).map((link) => [link.text, link.href]);
      assert.deepEqual(list, roadmap ? [[back, '/roadmap']] : [], where);
      noOkParts(html, where);
      assert.doesNotMatch(textOf(html), /[0-9٠-٩]/, `${where}: digits`);
      assert.doesNotMatch(textOf(html), /\bfailed\b|فشل/i, where);
    }
});

test('AC5: an unauthenticated result shows the signed-out card', async () => {
  for (const [locale, line, label] of [
    ['en', 'Sign in to view and submit this assignment.', 'Sign in'],
    ['ar', 'سجّل الدخول لعرض هذا التكليف وتسليمه.', 'تسجيل الدخول'],
  ] as const) {
    const html = await render({
      locale,
      result: failed('unauthenticated'),
      assignmentKey: 'a b',
    });
    assert.ok(textOf(html).includes(line));
    assert.deepEqual(
      links(html).map((link) => [link.text, link.href]),
      [[label, '/login?next=%2Fassignments%2Fa%2520b']],
    );
    noOkParts(html, `unauthenticated ${locale}`);
  }
});

// --- AC 7, 8, 9: header -----------------------------------------------------

test('AC7: header order is chips, h1, status, source; the h1 holds the title in <bdi>', async () => {
  const html = await render();
  assert.ok(hasClass(html, 'page-content'));
  assert.ok(hasClass(html, 'assignment-page'));
  const header = byClass(html, 'assignment-header');
  assert.match(header, /^<header\b/);
  const order = [
    'assignment-chips',
    'assignment-title',
    'assignment-status',
    'assignment-source',
  ].map((name) => classAt(header, name));
  for (const at of order) assert.ok(at >= 0, 'all four parts');
  assert.deepEqual(
    [...order].sort((a, b) => a - b),
    order,
    'DOM order',
  );
  const h1 = byClass(header, 'assignment-title');
  assert.match(h1, /^<h1\b/);
  assert.match(h1, /<bdi>DOM events<\/bdi>/);
  assert.equal((html.match(/<h1\b/g) ?? []).length, 1, 'one h1');
  assert.match(byClass(header, 'assignment-status'), /^<p\b/);
});

test('AC7: title falls back to the other language; nothing from the keys or the group title shows', async () => {
  const ar = await render({
    locale: 'ar',
    result: ok(
      data({
        assignment: { ...data().assignment, titleAr: null },
        course: { key: 'javascript', titleAr: null, titleEn: 'JavaScript' },
      }),
    ),
  });
  assert.equal(textOf(byClass(ar, 'assignment-title')), 'DOM events');
  assert.match(byClass(ar, 'assignment-chips'), /<bdi>JavaScript<\/bdi>/);
  const en = await render({
    result: ok(data({ assignment: { ...data().assignment, titleEn: null } })),
  });
  assert.equal(textOf(byClass(en, 'assignment-title')), 'أحداث صفحة الويب');
  for (const html of [ar, en, await render({ result: submitted() })]) {
    const text = textOf(html);
    for (const hidden of [
      'js-dom-events',
      'js-86-93',
      groupTitle,
      submissionId,
    ])
      assert.ok(!text.includes(hidden), hidden);
  }
});

test('AC7: the chip names the course and the lesson range in <bdi dir="ltr"> with an en dash', async () => {
  const en = byClass(await render(), 'assignment-chips');
  assert.equal((en.match(/ui-status-badge/g) ?? []).length, 1, 'one chip');
  assert.match(en, /ui-tone-neutral/);
  assert.match(en, /<bdi>JavaScript<\/bdi>/);
  assert.match(en, /<bdi dir="ltr">86–93<\/bdi>/);
  assert.equal(textOf(en), 'JavaScript · Lessons 86–93');
  const ar = byClass(await render({ locale: 'ar' }), 'assignment-chips');
  assert.match(ar, /<bdi>جافاسكريبت<\/bdi>/);
  assert.match(ar, /<bdi dir="ltr">86–93<\/bdi>/);
  assert.equal(textOf(ar), 'جافاسكريبت · الدروس 86–93');
  const none = byClass(
    await render({ result: ok(data({ group: null })) }),
    'assignment-chips',
  );
  assert.equal(textOf(none), 'JavaScript');
  assert.doesNotMatch(none, /dir="ltr"|·/);
});

test('AC8: the status badge is neutral before a submission and info after; never a pass style or word', async () => {
  const cases = [
    ['en', ok(data()), 'neutral', 'Not submitted yet'],
    ['ar', ok(data()), 'neutral', 'لم يُسلَّم بعد'],
    ['en', submitted(), 'info', 'Submitted, unverified'],
    ['ar', submitted(), 'info', 'مُسلَّم، غير موثّق'],
  ] as const;
  for (const [locale, result, tone, label] of cases) {
    const status = byClass(
      await render({ locale, result }),
      'assignment-status',
    );
    assert.equal(
      (status.match(/ui-status-badge/g) ?? []).length,
      1,
      `${label}: one badge`,
    );
    assert.match(status, new RegExp(`ui-status-badge ui-tone-${tone}`), label);
    assert.doesNotMatch(status, /ui-tone-(success|warning|danger)/, label);
    assert.equal(textOf(status), label);
  }
});

test('AC9: the source link opens the original page in a new tab with the retrieval date and note', async () => {
  for (const [locale, label, hidden, retrieved, only] of [
    [
      'en',
      'Read the assignment on Elzero Web School',
      '(opens in a new tab)',
      'Retrieved from the source on November 1, 2026',
      'The assignment text lives on the original source only and is not copied here.',
    ],
    [
      'ar',
      'اقرأ نص التكليف على Elzero Web School',
      '(يفتح في نافذة جديدة)',
      'تاريخ الجلب من المصدر:',
      'نص التكليف موجود على المصدر الأصلي فقط، ولا يُنسخ هنا.',
    ],
  ] as const) {
    const source = byClass(await render({ locale }), 'assignment-source');
    const list = links(source);
    assert.equal(list.length, 1, 'one link');
    const [link] = list as [(typeof list)[number]];
    assert.equal(link.href, sourceUrl);
    assert.equal(attr(link.attrs, 'target'), '_blank');
    assert.equal(attr(link.attrs, 'rel'), 'noopener noreferrer');
    assert.match(link.inner, /<bdi>Elzero Web School<\/bdi>/);
    assert.match(
      link.inner,
      new RegExp(
        `class="[^"]*visually-hidden[^"]*">\\s*${hidden.replace(/[()]/g, '\\$&')}`,
      ),
    );
    assert.match(link.inner, /<svg\b[^>]*aria-hidden="true"/);
    assert.ok(link.text.startsWith(label), link.text);
    const text = textOf(source);
    assert.ok(text.includes(retrieved), retrieved);
    assert.ok(text.includes(only), only);
    assert.match(source, /<bdi>Exercise by Elzero Web School\.<\/bdi>/);
    if (locale === 'ar') assert.ok(text.includes('نوفمبر'), 'Arabic month');
  }
});

test('AC9: the retrieval date is a calendar date whatever the process time zone', async () => {
  const saved = process.env.TZ;
  try {
    for (const zone of ['America/Los_Angeles', 'Pacific/Kiritimati']) {
      process.env.TZ = zone;
      const en = textOf(byClass(await render(), 'assignment-source'));
      assert.ok(en.includes('November 1, 2026'), `${zone}: ${en}`);
      const ar = textOf(
        byClass(await render({ locale: 'ar' }), 'assignment-source'),
      );
      const day = new Intl.DateTimeFormat('ar-EG', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      }).format(new Date(Date.UTC(2026, 10, 1)));
      assert.ok(ar.includes(day), `${zone}: ${ar}`);
    }
  } finally {
    if (saved === undefined) delete process.env.TZ;
    else process.env.TZ = saved;
  }
});

test('AC9: no attribution note and no source', async () => {
  const noNote = byClass(
    await render({
      result: ok(
        withSource({ ...data().assignment.source, attributionNote: null }),
      ),
    }),
    'assignment-source',
  );
  assert.equal(links(noNote).length, 1);
  assert.ok(!textOf(noNote).includes('Exercise by'));
  for (const [locale, line, only] of [
    [
      'en',
      'The link to the assignment text is not available yet.',
      'The assignment text lives on the original source only and is not copied here.',
    ],
    [
      'ar',
      'رابط نص التكليف غير متاح بعد.',
      'نص التكليف موجود على المصدر الأصلي فقط، ولا يُنسخ هنا.',
    ],
  ] as const) {
    const html = await render({ locale, result: ok(withSource(null)) });
    const source = byClass(html, 'assignment-source');
    assert.equal(links(source).length, 0, 'no link');
    assert.ok(textOf(source).includes(line), line);
    assert.ok(textOf(source).includes(only), only);
    assert.ok(!html.includes('elzero.org'), 'no source url anywhere');
  }
});

// --- AC 10: layout order ----------------------------------------------------

test('AC10 and AC18: the grid holds status, submit and check in that order; h2s follow it', async () => {
  for (const [locale, titles] of [
    [
      'en',
      [
        'h1 DOM events',
        'h2 Your submission',
        'h2 Submit a GitHub link',
        'h2 Automated check',
      ],
    ],
    [
      'ar',
      [
        'h1 أحداث صفحة الويب',
        'h2 تسليمك',
        'h2 تسليم رابط GitHub',
        'h2 الفحص التلقائي',
      ],
    ],
  ] as const)
    for (const result of [ok(data()), submitted()]) {
      const html = await render({ locale, result });
      assert.deepEqual(
        headings(html).filter((h) => /^h[12] /.test(h)),
        titles,
        locale,
      );
      const grid = byClass(html, 'assignment-grid');
      const order = [
        'assignment-status-card',
        'assignment-submit',
        'check-runner',
      ].map((name) => classAt(grid, name));
      for (const at of order) assert.ok(at >= 0, 'all three in the grid');
      assert.deepEqual(
        [...order].sort((a, b) => a - b),
        order,
        'DOM order',
      );
      assert.ok(
        classAt(html, 'assignment-header') < classAt(html, 'assignment-grid'),
        'header before the grid',
      );
    }
});

// --- AC 11: your submission ---------------------------------------------------

const honesty = {
  en: [
    'A GitHub link is never verified automatically, and a submission alone is not a pass.',
    'Your link goes to a human reviewer. Check and review results are not shown on this page yet.',
  ],
  ar: [
    'رابط GitHub لا يُوثَّق تلقائيًا، والتسليم وحده ليس نجاحًا.',
    'يذهب رابطك إلى مراجع بشري. نتائج الفحص والمراجعة لا تظهر في هذه الصفحة بعد.',
  ],
};

test('AC11: the status card with no submission says so, with both honesty notes', async () => {
  for (const [locale, title, empty] of [
    [
      'en',
      'Your submission',
      'There is no submission for this assignment yet.',
    ],
    ['ar', 'تسليمك', 'لا يوجد تسليم لهذا التكليف بعد.'],
  ] as const) {
    const html = await render({ locale });
    const status = card(html, title);
    assert.match(status, /aria-labelledby="assignment-status-title"/);
    assert.match(
      status,
      /\bclass="[^"]*\bhabits-card\b[^"]*\bassignment-status-card\b/,
    );
    assert.match(status, /<h2 id="assignment-status-title"/);
    assert.match(status, /<svg\b[^>]*aria-hidden="true"/);
    assert.doesNotMatch(status, /<dl\b/);
    const text = textOf(status);
    assert.ok(text.includes(empty), empty);
    for (const note of honesty[locale]) assert.ok(text.includes(note), note);
  }
});

test('AC11: a submission shows its link and the time in the saved zone', async () => {
  const submittedOnText = await exported<
    (locale: string, iso: string, timeZone: string | null) => string
  >(COPY, 'submittedOnText');
  for (const [locale, title, linkLabel, dateLabel, hidden] of [
    ['en', 'Your submission', 'Link', 'Submitted on', '(opens in a new tab)'],
    ['ar', 'تسليمك', 'الرابط', 'تاريخ التسليم', '(يفتح في نافذة جديدة)'],
  ] as const) {
    const status = card(
      await render({ locale, result: submitted(), timeZone: 'Africa/Cairo' }),
      title,
    );
    const dl = outer(status, status.indexOf('<dl'));
    const terms = [...dl.matchAll(/<dt\b[^>]*>([\s\S]*?)<\/dt>/g)].map((m) =>
      textOf(m[1]!),
    );
    assert.deepEqual(terms, [linkLabel, dateLabel]);
    const values = [...dl.matchAll(/<dd\b[^>]*>([\s\S]*?)<\/dd>/g)].map(
      (m) => m[1]!,
    );
    assert.equal(values.length, 2);
    const [link] = links(values[0]!);
    assert.ok(link, 'a link');
    assert.equal(link.href, githubUrl);
    assert.equal(attr(link.attrs, 'target'), '_blank');
    assert.equal(attr(link.attrs, 'rel'), 'noopener noreferrer nofollow');
    assert.match(link.inner, new RegExp(`<bdi dir="ltr">${githubUrl}</bdi>`));
    assert.ok(link.text.includes(hidden), hidden);
    assert.equal(
      textOf(values[1]!),
      textOf(submittedOnText(locale, submittedAt, 'Africa/Cairo')),
    );
    const text = textOf(status);
    for (const note of honesty[locale]) assert.ok(text.includes(note), note);
    assert.doesNotMatch(text, /UTC/);
  }
  const utc = card(
    await render({ result: submitted(), timeZone: null }),
    'Your submission',
  );
  assert.match(textOf(utc), /Dec 13, 2026.*\(UTC\)/);
});

test('AC11: submittedOnText formats in the saved zone, falls back to UTC with a note, and ignores the process zone', async () => {
  const submittedOnText = await exported<
    (locale: string, iso: string, timeZone: string | null) => string
  >(COPY, 'submittedOnText');
  const saved = process.env.TZ;
  try {
    for (const zone of ['America/Los_Angeles', 'Pacific/Kiritimati']) {
      process.env.TZ = zone;
      const cairo = submittedOnText('en', submittedAt, 'Africa/Cairo');
      assert.ok(cairo.includes('Dec 14, 2026'), `${zone}: ${cairo}`);
      assert.doesNotMatch(cairo, /UTC/);
      assert.equal(
        cairo,
        new Intl.DateTimeFormat('en', {
          dateStyle: 'medium',
          timeStyle: 'short',
          timeZone: 'Africa/Cairo',
        }).format(new Date(submittedAt)),
      );
      for (const fallback of [null, 'Not/AZone']) {
        const en = submittedOnText('en', submittedAt, fallback);
        assert.ok(en.includes('Dec 13, 2026'), `${zone}: ${en}`);
        assert.ok(en.endsWith(' (UTC)'), en);
        const ar = submittedOnText('ar', submittedAt, fallback);
        assert.ok(ar.endsWith(' (بتوقيت UTC)'), ar);
      }
      const ar = submittedOnText('ar', submittedAt, 'Africa/Cairo');
      assert.equal(
        ar,
        new Intl.DateTimeFormat('ar-EG', {
          dateStyle: 'medium',
          timeStyle: 'short',
          timeZone: 'Africa/Cairo',
        }).format(new Date(submittedAt)),
      );
    }
  } finally {
    if (saved === undefined) delete process.env.TZ;
    else process.env.TZ = saved;
  }
  const copy = read('./assignments/[id]/assignment-copy.ts');
  assert.doesNotMatch(copy, /Date\.now\(\)|new Date\(\)/, 'pure');
});

// --- AC 12, 13, 14: the submit form ----------------------------------------

test('AC12: the submit card has its h2, the info banner, a labelled URL field with a hint and a hidden key', async () => {
  for (const [locale, title, banner, label, hint] of [
    [
      'en',
      'Submit a GitHub link',
      'The link is recorded as an unverified submission. GitHub links are never verified automatically, and submitting is not a pass.',
      'GitHub repository link',
      'The link starts with https://github.com/ and points to a repository.',
    ],
    [
      'ar',
      'تسليم رابط GitHub',
      'يُسجَّل الرابط كتسليم غير موثّق. لا نوثّق روابط GitHub تلقائيًا، ولا يعني التسليم النجاح.',
      'رابط المستودع على GitHub',
      'يبدأ الرابط بـ https://github.com/ ويشير إلى مستودع.',
    ],
  ] as const) {
    const html = await render({ locale });
    const submit = card(html, title);
    assert.match(submit, /\bclass="[^"]*\bassignment-submit\b/);
    assert.equal(banners(submit, 'info'), 1, 'one info banner');
    assert.equal(banners(submit), 1);
    assert.ok(textOf(submit).includes(banner), banner);
    const form = outer(submit, submit.indexOf('<form'));
    assert.match(form, /^<form\b[^>]*\bnovalidate=""/i);
    const inputs = [...form.matchAll(/<input\b([^>]*)>/g)].map((m) => m[1]!);
    const field = inputs.find((a) => attr(a, 'name') === 'githubUrl');
    assert.ok(field, 'githubUrl field');
    for (const [name, value] of [
      ['type', 'url'],
      ['dir', 'ltr'],
      ['inputmode', 'url'],
      ['autocomplete', 'off'],
      ['autocapitalize', 'off'],
      ['spellcheck', 'false'],
      ['maxlength', '500'],
    ])
      assert.equal(attr(field, name), value, name);
    assert.match(field, /\srequired=""/);
    assert.doesNotMatch(field, /\bplaceholder=/);
    const id = attr(field, 'id');
    assert.ok(id, 'field id');
    const labelTag = form.match(
      new RegExp(`<label\\b[^>]*for="${id}"[^>]*>([\\s\\S]*?)</label>`),
    );
    assert.ok(labelTag, 'a label for the field');
    assert.equal(textOf(labelTag[1]!), label);
    const hintTag = [
      ...form.matchAll(/<p\b([^>]*class="hint"[^>]*)>([\s\S]*?)<\/p>/g),
    ][0];
    assert.ok(hintTag, 'a hint');
    assert.equal(textOf(hintTag[2]!), hint);
    assert.match(hintTag[2]!, /<bdi dir="ltr">https:\/\/github\.com\/<\/bdi>/);
    const hintId = attr(hintTag[1]!, 'id');
    assert.ok(hintId, 'hint id');
    assert.ok(
      (attr(field, 'aria-describedby') ?? '').split(' ').includes(hintId),
      'described by the hint',
    );
    assert.doesNotMatch(field, /aria-invalid/, 'no error in the idle state');
    const key = inputs.find((a) => attr(a, 'name') === 'key');
    assert.ok(key, 'a key input');
    assert.equal(attr(key, 'type'), 'hidden');
    assert.ok(!attr(key, 'value'), 'no key in the server HTML');
    assert.match(
      form,
      /<[a-z]+\b(?=[^>]*\brole="status")(?=[^>]*\baria-live="polite")[^>]*>/,
      'a polite status region',
    );
  }
  const form = read('./assignments/[id]/submission-form.tsx');
  assert.match(form, /useActionState\(/);
  assert.match(form, /crypto\.randomUUID\(\)/);
  assert.match(form, /keepSubmissionKey\(/);
  assert.match(form, /useRef\b/);
});

test('AC12 and Q8: the button reads "Submit link" before a submission and "Submit a new link" after', async () => {
  const button = (html: string) => {
    const tags = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)]
      .filter((m) => attr(m[1]!, 'type') === 'submit')
      .filter((m) => html.indexOf(m[0]) > classAt(html, 'assignment-submit'))
      .filter((m) => html.indexOf(m[0]) < classAt(html, 'check-runner'));
    assert.equal(tags.length, 1, 'one submit button in the submit card');
    return textOf(tags[0]![2]!);
  };
  assert.equal(button(await render()), 'Submit link');
  assert.equal(
    button(await render({ result: submitted() })),
    'Submit a new link',
  );
  assert.equal(button(await render({ locale: 'ar' })), 'تسليم الرابط');
  assert.equal(
    button(await render({ locale: 'ar', result: submitted() })),
    'تسليم رابط جديد',
  );
});

async function keepKey() {
  const copy = await load(COPY);
  if (typeof copy.keepSubmissionKey === 'function')
    return copy.keepSubmissionKey as (
      e: string | null,
      same: boolean,
    ) => boolean;
  return exported<(e: string | null, same: boolean) => boolean>(
    './assignments/[id]/submission-key',
    'keepSubmissionKey',
  );
}

test('AC13: the key is reused only after an unavailable or failed try with the same text', async () => {
  const keep = await keepKey();
  assert.equal(keep('unavailable', true), true);
  assert.equal(keep('failed', true), true);
  assert.equal(keep('unavailable', false), false);
  assert.equal(keep('failed', false), false);
  for (const error of [
    null,
    'conflict',
    'invalid',
    'accessUnknown',
    'locked',
    'notFound',
    'rateLimited',
    'unauthenticated',
  ]) {
    assert.equal(keep(error, true), false, `${error} same`);
    assert.equal(keep(error, false), false, `${error} changed`);
  }
});

const outcomes = {
  saved: [
    'Your link was saved as an unverified submission.',
    'حُفظ رابطك كتسليم غير موثّق.',
  ],
  invalid: [
    'Enter a GitHub repository link that starts with https://github.com/.',
    'أدخل رابط مستودع على GitHub يبدأ بـ https://github.com/.',
  ],
  accessUnknown: [
    'This stage cannot take your link right now. Your link was not saved.',
    'لا تستقبل هذه المرحلة رابطك الآن. لم يُحفظ رابطك.',
  ],
  locked: [
    'Complete the earlier stages first. Your link was not saved.',
    'أكمل المراحل السابقة أولًا. لم يُحفظ رابطك.',
  ],
  notFound: [
    'This assignment was not found. Your link was not saved.',
    'لم يُعثر على هذا التكليف. لم يُحفظ رابطك.',
  ],
  rateLimited: [
    'Too many submissions for now. Try again later.',
    'عدد التسليمات كبير الآن. حاول لاحقًا.',
  ],
  conflict: [
    'The link could not be saved. Send it again.',
    'تعذّر حفظ الرابط. أرسله مرة أخرى.',
  ],
  unauthenticated: [
    'Your session ended. Sign in, then try again.',
    'انتهت جلستك. سجّل الدخول ثم أعد المحاولة.',
  ],
  unavailable: [
    'Could not reach the service. Check your connection, then try again. Your link is not saved yet.',
    'تعذّر الوصول إلى الخدمة. تحقّق من اتصالك ثم حاول مرة أخرى. لم يُحفظ رابطك بعد.',
  ],
  failed: ['Something went wrong. Try again.', 'حدث خطأ ما. حاول مرة أخرى.'],
};
/** Every string reachable from a module's exports (functions skipped). */
function strings(value: unknown, seen = new Set<unknown>()): string[] {
  if (typeof value === 'string') return [value];
  if (!value || typeof value !== 'object' || seen.has(value)) return [];
  seen.add(value);
  return Object.values(value).flatMap((item) => strings(item, seen));
}

test('AC14: the copy has every outcome in both languages and never claims a pass', async () => {
  const copy = strings(await load(COPY));
  assert.ok(copy.length > 20, 'copy strings exported');
  for (const [name, [en, ar]] of Object.entries(outcomes)) {
    assert.ok(copy.includes(en), `${name} en`);
    assert.ok(copy.includes(ar), `${name} ar`);
    assert.doesNotMatch(en, /\b(passed|verified|accepted|approved)\b/i);
  }
  for (const line of copy) {
    assert.doesNotMatch(line, /\b(passed|accepted|approved)\b/i, line);
    assert.doesNotMatch(line, /ناجح/, line);
    for (const m of line.matchAll(/موثّق/g))
      assert.equal(line.slice(m.index! - 4, m.index), 'غير ', line);
  }
});

test('AC14: the form shows outcomes in a live region, keeps the value and refocuses on invalid', () => {
  const form = read('./assignments/[id]/submission-form.tsx');
  assert.match(form, /role="status"/);
  assert.match(form, /aria-live="polite"/);
  assert.match(form, /aria-invalid=/);
  assert.match(form, /defaultValue=\{[^}]*\bvalue\b/);
  assert.match(form, /\.focus\(\)/);
  assert.match(form, /\bkey=\{/, 'a remount key on the field');
});

test('AC19: the invalid-link outcome keeps https://github.com/ in <bdi dir="ltr"> in both languages', async () => {
  const FORM = './assignments/[id]/submission-form';
  const Outcome = await exported<(props: { message: string }) => ReactElement>(
    FORM,
    'OutcomeMessage',
  );
  const { assignmentText } = (await load(COPY)) as {
    assignmentText: Record<'ar' | 'en', { outcomes: Record<string, string> }>;
  };
  for (const locale of ['ar', 'en'] as const) {
    const message = assignmentText[locale].outcomes.invalid!;
    assert.ok(
      message.includes('https://github.com/'),
      `${locale} names the prefix`,
    );
    const html = wrap(createElement(Outcome, { message }));
    assert.match(
      html,
      /<bdi dir="ltr">https:\/\/github\.com\/<\/bdi>/,
      `${locale}: prefix isolated`,
    );
    assert.equal(
      (html.match(/https:\/\/github\.com\//g) ?? []).length,
      1,
      `${locale}: prefix once`,
    );
    assert.equal(textOf(html.replace(/<[^>]+>/g, '')), textOf(message));
  }
  // The Arabic line reads "…بـ <bdi dir="ltr">https://github.com/</bdi>.":
  // the full stop stays outside the isolated URL.
  const ar = wrap(
    createElement(Outcome, { message: assignmentText.ar.outcomes.invalid! }),
  );
  assert.match(ar, /بـ <bdi dir="ltr">https:\/\/github\.com\/<\/bdi>\.$/);
  // Lines without the prefix render as they are.
  const saved = assignmentText.ar.outcomes.saved!;
  assert.equal(wrap(createElement(Outcome, { message: saved })), saved);
  const form = read('./assignments/[id]/submission-form.tsx');
  const region = form.slice(form.indexOf('role="status"'));
  assert.match(
    region.slice(0, region.indexOf('</p>')),
    /<OutcomeMessage message=\{message\} \/>/,
    'the live region renders the outcome through OutcomeMessage',
  );
});

test('AC13 and AC18: a thrown request shows "unavailable" and keeps the key; focus stays while pending', () => {
  const form = read('./assignments/[id]/submission-form.tsx');
  assert.match(
    form,
    /try \{\s*result = await submit\([^)]*\);\s*\} catch \{\s*result = \{ status: 'error', error: 'unavailable', value \};/,
  );
  assert.doesNotMatch(form, /\bdisabled=\{pending\}/, 'no native disabled');
  assert.match(form, /aria-disabled=\{pending/);
  assert.match(form, /if \(pending\) event\.preventDefault\(\)/);
});

// --- AC 15: check runner ---------------------------------------------------

test('AC15: the view feeds the runner the latest submission id, or null', async () => {
  // 0044: the editor and Run show without a submission too; with none, Run
  // checks locally only and says so.
  const none = await render();
  const runner = byClass(none, 'check-runner');
  assert.ok(!textOf(runner).includes('Submit this assignment first'));
  assert.match(runner, /<button\b[^>]*>[\s\S]*?Run check[\s\S]*?<\/button>/);
  assert.ok(textOf(runner).includes('in your browser, and saves nothing'));
  const ar = byClass(await render({ locale: 'ar' }), 'check-runner');
  assert.ok(textOf(ar).includes('تشغيل الفحص'));
  const html = await render({ result: submitted() });
  const live = byClass(html, 'check-runner');
  assert.ok(!textOf(live).includes('Submit this assignment first'));
  assert.match(live, /<button\b[^>]*>[\s\S]*?Run check[\s\S]*?<\/button>/);
  const view = read('./assignments/[id]/assignment-view.tsx');
  const at = view.indexOf('<CheckRunner');
  assert.ok(at >= 0, 'the view renders CheckRunner');
  const tag = view.slice(at, view.indexOf('/>', at));
  assert.match(tag, /submissionId=\{[^}]*latestSubmission\?\.id \?\? null/);
  for (const prop of ['locale', 'assignmentKey', 'scope'])
    assert.match(tag, new RegExp(`\\b${prop}=\\{`), prop);
  assert.match(tag, /start:/);
  assert.match(tag, /report:/);
});

// --- AC 18, 19, 20: a11y and honesty across every state --------------------

async function everyState() {
  const states: [string, string][] = [];
  for (const locale of ['en', 'ar'] as const) {
    states.push([`ok none ${locale}`, await render({ locale })]);
    states.push([
      `ok submitted ${locale}`,
      await render({ locale, result: submitted(), timeZone: null }),
    ]);
    states.push([
      `source null ${locale}`,
      await render({ locale, result: ok(withSource(null)) }),
    ]);
    for (const error of [
      'unauthenticated',
      'notFound',
      'locked',
      'unavailable',
      'failed',
    ])
      states.push([
        `${error} ${locale}`,
        await render({ locale, result: failed(error) }),
      ]);
    states.push([`signed out ${locale}`, await signedOut(locale)]);
  }
  return states;
}

test('AC18 and AC19: one h1, hidden SVGs, <bdi> isolation and no glyphs, emoji or template text', async () => {
  for (const [where, html] of await everyState()) {
    assert.equal((html.match(/<h1\b/g) ?? []).length, 1, `${where}: one h1`);
    for (const svg of html.match(/<svg\b[^>]*>/g) ?? [])
      assert.match(svg, /aria-hidden="true"/, where);
    const text = textOf(html);
    assert.doesNotMatch(text, /[✓▶→←⌘✕]/u, `${where}: glyphs`);
    assert.doesNotMatch(text, /\p{Extended_Pictographic}/u, `${where}: emoji`);
    assert.doesNotMatch(
      text,
      /IC\(|\{title\}|\{date\}|\$\{|undefined|null/,
      where,
    );
  }
  const html = await render({ result: submitted() });
  for (const isolated of [
    /<bdi>DOM events<\/bdi>/,
    /<bdi>Elzero Web School<\/bdi>/,
    /<bdi>Exercise by Elzero Web School\.<\/bdi>/,
    /<bdi dir="ltr">86–93<\/bdi>/,
    new RegExp(`<bdi dir="ltr">${githubUrl}</bdi>`),
    /<bdi dir="ltr">https:\/\/github\.com\/<\/bdi>/,
  ])
    assert.match(html, isolated);
});

test('AC19: no raw contract or Figma state codes appear as text', async () => {
  const codes = [
    'submitted',
    'unverified',
    'github_url',
    'stage_access_unknown',
    'draft',
    'checking',
    'manual_pending',
    'self_reported',
  ];
  for (const [where, html] of await everyState()) {
    const text = textOf(html);
    for (const code of codes.filter((c) => c.includes('_')))
      assert.ok(!text.includes(code), `${where}: ${code}`);
    // English copy may use "unverified" as a word; no element is just a code.
    for (const m of html.matchAll(/>([^<>]+)</g))
      assert.ok(
        !codes.includes(m[1]!.trim().toLowerCase()),
        `${where}: "${m[1]!.trim()}"`,
      );
    if (where.endsWith(' ar'))
      for (const code of codes)
        assert.doesNotMatch(text, new RegExp(code, 'i'), `${where}: ${code}`);
  }
});

test('AC20: no XP, rubric, difficulty, number, sandbox, grader, placement or pass wording in any state', async () => {
  for (const [where, html] of await everyState()) {
    const text = textOf(html);
    for (const banned of [
      /XP/,
      /Rubric/i,
      /معايير التقييم/,
      /متوسط/,
      /Medium/,
      /#\s*[0-9٠-٩]/,
      /Sandbox/i,
      /auto-?grader/i,
      /Placement/i,
      /تحديد المستوى/,
      /\bpassed\b/i,
      /ناجح/,
      /\bverified\b(?! automatically)/i,
    ])
      assert.doesNotMatch(text, banned, `${where}: ${banned}`);
    for (const m of text.matchAll(/موثّق/g))
      assert.equal(text.slice(m.index! - 4, m.index), 'غير ', `${where}: موثّق`);
  }
});

// --- AC 10, 16, 17, 18: stylesheet -----------------------------------------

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
/** The value of `prop` from the last rule whose selector matches `test`. */
function valueWhere(test: RegExp, prop: string, width: number) {
  let found: string | undefined;
  for (const rule of rules)
    if (rule.selectors.some((s) => test.test(s)) && applies(rule.media, width))
      for (const [name, val] of rule.decls) if (name === prop) found = val;
  return found;
}
const assignmentRules = rules.filter((rule) =>
  rule.selectors.some((selector) => /\.assignment-/.test(selector)),
);
const squash = (text: string | undefined) => text?.replace(/\s+/g, '');

test('AC10: two columns with named areas from 1100px, one column below, no order overrides', () => {
  for (const width of [1100, 1440])
    assert.equal(
      squash(value('.assignment-grid', 'grid-template-columns', width)),
      'minmax(0,1fr)minmax(0,27.5rem)',
      `${width}px`,
    );
  assert.equal(
    value('.assignment-grid', 'grid-template-areas', 1440)
      ?.replace(/"/g, "'")
      .replace(/\s+/g, ' '),
    "'submit status' 'check group'",
  );
  assert.equal(
    value('.assignment-grid', 'gap', 1440) ??
      value('.assignment-grid', 'column-gap', 1440),
    '1.25rem',
  );
  assert.equal(value('.assignment-grid', 'align-items', 1440), 'start');
  for (const width of [320, 600, 1099]) {
    assert.doesNotMatch(
      value('.assignment-grid', 'grid-template-columns', width) ?? '',
      /27\.5rem/,
      `${width}px is one column`,
    );
    assert.doesNotMatch(
      value('.assignment-grid', 'grid-template-areas', width) ?? '',
      /status/,
      `${width}px has no areas`,
    );
  }
  for (const [part, area] of [
    [/\.assignment-status-card\b/, 'status'],
    [/\.assignment-submit\b/, 'submit'],
    [/\.assignment-[\w-]+.*\.check-runner\b/, 'check'],
  ] as const)
    assert.equal(valueWhere(part, 'grid-area', 1440), area, area);
  for (const rule of assignmentRules)
    for (const [prop, val] of rule.decls) {
      assert.notEqual(prop, 'order', rule.selectors.join(', '));
      if (prop === 'flex-direction') assert.doesNotMatch(val!, /reverse/);
    }
});

test('AC16: the title is about 2rem from 720px and 1.5rem below, and long text wraps', () => {
  const size = (width: number) => {
    const found = value('.assignment-title', 'font-size', width);
    assert.ok(found, `.assignment-title font-size at ${width}`);
    return px(found);
  };
  assert.ok(size(1440) >= 28 && size(1440) <= 36, `1440: ${size(1440)}`);
  assert.ok(size(720) >= 28 && size(720) <= 36, `720: ${size(720)}`);
  assert.ok(size(320) >= 20 && size(320) <= 26, `320: ${size(320)}`);
  assert.equal(value('.assignment-title', 'overflow-wrap', 320), 'anywhere');
  assert.ok(
    assignmentRules.some(
      (rule) =>
        rule.selectors.some((s) => /\.assignment-status-card\b/.test(s)) &&
        rule.decls.some(
          ([prop, val]) => prop === 'overflow-wrap' && val === 'anywhere',
        ),
    ),
    'long GitHub URLs wrap in the status card',
  );
  for (const rule of assignmentRules)
    for (const [prop, val] of rule.decls)
      if (prop === 'white-space')
        assert.doesNotMatch(val!, /nowrap/, rule.selectors.join(', '));
});

test('AC17: an "Assignment (#83a)" section with tokens, logical properties and scale radii only', () => {
  assert.match(stylesheet, /\/\*[^*]*Assignment \(#83a\)/);
  const at = stylesheet.search(/\/\*[^*]*Assignment \(#83a\)/);
  for (const rule of parseCss(stylesheet.slice(0, at)))
    assert.ok(
      !rule.selectors.some((s) => /\.assignment-/.test(s)),
      `${rule.selectors.join(', ')} is before the section`,
    );
  assert.ok(assignmentRules.length > 5, 'assignment rules found');
  for (const rule of assignmentRules) {
    for (const selector of rule.selectors)
      if (/\.check-runner\b/.test(selector))
        assert.match(selector, /\.assignment-/, 'runner rules not edited');
    for (const [prop, val] of rule.decls) {
      const where = `${rule.selectors.join(', ')} { ${prop}: ${val} }`;
      assert.doesNotMatch(
        val!,
        /#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?|hwb|lab|lch|oklch)\(/,
        where,
      );
      if (/color|background|border|outline|fill|stroke/.test(prop!))
        assert.doesNotMatch(
          val!,
          /\b(white|black|red|gray|grey|blue|green)\b/,
          where,
        );
      assert.doesNotMatch(prop!, /^--/, `${where}: no new tokens`);
      assert.doesNotMatch(
        prop!,
        /^(?:(?:margin|padding|border|inset|scroll-margin|scroll-padding)-(?:left|right|top|bottom)\b|(?:left|right|top|bottom)$|(?:min-|max-)?(?:width|height)$|border-(?:top|bottom)-(?:left|right)-radius$)/,
        where,
      );
      assert.doesNotMatch(prop!, /^(transition|animation)/, where);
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
  }
});

test('AC18: no focus ring removed, and 44px pills and buttons on narrow screens', () => {
  for (const rule of assignmentRules)
    for (const [prop, val] of rule.decls)
      if (prop === 'outline' || prop === 'outline-style')
        assert.doesNotMatch(val!, /^(none|0)$/, rule.selectors.join(', '));
  for (const width of [320, 920])
    assert.ok(
      assignmentRules.some(
        (rule) =>
          applies(rule.media, width) &&
          rule.decls.some(
            ([prop, val]) =>
              prop === 'min-block-size' &&
              /^[\d.]+(px|rem)$/.test(val!) &&
              px(val!) >= 44,
          ),
      ),
      `actions at least 44px tall at ${width}px`,
    );
});
