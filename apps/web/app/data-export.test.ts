import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// #40 40f (AC-16): "Export your data" on /settings. The button (a client
// island, data-export-button.tsx) fetches GET /data-export, a route handler
// (data-export/route.ts) that calls the API's GET /v1/me/export with the
// learner's session token on the server and hands the JSON back as a file.
// The token never reaches the browser; the API decides whose data it is.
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
const session: { value: string | null } = { value: 'session-token-sentinel' };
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
      },
    }),
  },
} as never;

type Call = { url: string; init: RequestInit };
const calls: Call[] = [];
let answer: () => Promise<Response> = async () => new Response('{}');
globalThis.fetch = (async (url: string | URL, init: RequestInit = {}) => {
  calls.push({ url: String(url), init });
  return answer();
}) as typeof fetch;
const exportBody = JSON.stringify({
  format: 'elzero-learning-companion-export',
  version: 1,
  exportedAt: '2026-12-23T10:00:00.000Z',
  data: { lessonNotes: [{ lessonKey: 'html.lesson-01', body: 'mine' }] },
});
const reset = (status = 200, body = exportBody) => {
  calls.length = 0;
  session.value = 'session-token-sentinel';
  process.env.NEXT_PUBLIC_API_URL = 'https://api.example.test';
  answer = async () =>
    new Response(body, {
      status,
      headers: { 'content-type': 'application/json' },
    });
};

type Mod = Record<string, unknown>;
const load = (path: string) => import(path) as Promise<Mod>;
const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');
type Result =
  | { ok: true; body: string }
  | { ok: false; error: 'unauthenticated' | 'unavailable' | 'failed' };
async function request(): Promise<Result> {
  const mod = await load('./data-export');
  assert.equal(typeof mod.requestDataExport, 'function');
  return (mod.requestDataExport as () => Promise<Result>)();
}

test('40f: the server calls GET /v1/me/export with the session token, uncached, and returns the body', async () => {
  reset();
  const result = await request();
  assert.deepEqual(result, { ok: true, body: exportBody });
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.url, 'https://api.example.test/v1/me/export');
  assert.equal(calls[0]?.init.method ?? 'GET', 'GET');
  assert.equal(calls[0]?.init.cache, 'no-store');
  assert.deepEqual(calls[0]?.init.headers, {
    authorization: 'Bearer session-token-sentinel',
  });
  assert.ok(calls[0]?.init.signal instanceof AbortSignal, 'a timeout');
});

test('40f: signed out or without an API address nothing is fetched', async () => {
  reset();
  session.value = null;
  assert.deepEqual(await request(), { ok: false, error: 'unauthenticated' });
  reset();
  delete process.env.NEXT_PUBLIC_API_URL;
  assert.deepEqual(await request(), { ok: false, error: 'unavailable' });
  assert.equal(calls.length, 0);
});

test('40f: API answers map to fixed error kinds; a body that is not an export is refused', async () => {
  for (const [status, error] of [
    [401, 'unauthenticated'],
    [429, 'unavailable'],
    [503, 'unavailable'],
    [500, 'failed'],
    [404, 'failed'],
  ] as const) {
    reset(status, JSON.stringify({ code: 'x', message: 'y', requestId: 'z' }));
    assert.deepEqual(await request(), { ok: false, error }, String(status));
  }
  for (const body of [
    'not json',
    '{}',
    JSON.stringify({ format: 'other', version: 1, data: {} }),
  ]) {
    reset(200, body);
    assert.deepEqual(await request(), { ok: false, error: 'failed' }, body);
  }
  reset();
  answer = async () => {
    throw new TypeError('network down');
  };
  assert.deepEqual(await request(), { ok: false, error: 'unavailable' });
});

async function route(): Promise<Response> {
  const mod = await load('./data-export/route');
  assert.equal(typeof mod.GET, 'function');
  return (mod.GET as () => Promise<Response>)();
}

test('40f: GET /data-export answers the export as a private JSON file', async () => {
  reset();
  const res = await route();
  assert.equal(res.status, 200);
  assert.equal(await res.text(), exportBody);
  assert.match(res.headers.get('content-type') ?? '', /^application\/json/);
  assert.equal(
    res.headers.get('content-disposition'),
    'attachment; filename="elzero-data-export.json"',
  );
  assert.equal(res.headers.get('cache-control'), 'private, no-store');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(!(await route()).headers.has('set-cookie'));
});

test('40f: a failed export answers its kind with a status and no learner data', async () => {
  for (const [status, kind, expected] of [
    [401, 'unauthenticated', 401],
    [503, 'unavailable', 503],
    [500, 'failed', 502],
  ] as const) {
    reset(status, '{"code":"x"}');
    const res = await route();
    assert.equal(res.status, expected);
    assert.deepEqual(await res.json(), { error: kind });
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
    assert.equal(res.headers.get('content-disposition'), null);
  }
});

test('40f: the route reads no query, header or body, and never names a user id', () => {
  const source = read('./data-export/route.ts');
  assert.match(source, /export async function GET\(\)/);
  assert.doesNotMatch(source, /searchParams|request\.|headers\(\)|userId/);
  assert.doesNotMatch(source, /\bPOST\b|\bPUT\b|\bDELETE\b|\bPATCH\b/);
  const server = read('./data-export.ts');
  assert.doesNotMatch(server, /['"]use client['"]/);
  assert.match(server, /new URL\('\/v1\/me\/export', base\)/);
  assert.doesNotMatch(server, /console\./);
});

test('40f: the button is a client island that downloads the file and announces each state', async () => {
  const source = read('./data-export-button.tsx');
  assert.match(source, /^['"]use client['"]/);
  assert.match(source, /fetch\('\/data-export', \{ cache: 'no-store' \}\)/);
  assert.match(source, /URL\.createObjectURL\(/);
  assert.match(source, /URL\.revokeObjectURL\(/);
  assert.match(source, /\.download = 'elzero-data-export\.json'/);
  assert.match(source, /role="status"/);
  assert.match(source, /aria-live="polite"/);
  // Focus stays on the button while the file is prepared (review N1).
  assert.match(source, /aria-disabled=\{pending \|\| undefined\}/);
  assert.match(source, /aria-busy=\{pending \|\| undefined\}/);
  assert.doesNotMatch(source, /\sdisabled=\{/);
  assert.match(source, /className="settings-row-action settings-export"/);
  assert.doesNotMatch(source, /localStorage|document\.cookie|process\.env/);
  const mod = await load('./data-export-button');
  const Button = mod.DataExportButton as React.FC<{ locale: 'en' | 'ar' }>;
  assert.equal(typeof Button, 'function');
  for (const [locale, label] of [
    ['en', 'Download my data'],
    ['ar', 'تنزيل بياناتي'],
  ] as const) {
    const html = renderToStaticMarkup(createElement(Button, { locale }));
    assert.match(html, /<button\b[^>]*type="button"/);
    assert.ok(html.includes(label), `${locale}: ${label}`);
    assert.match(html, /role="status"/);
    assert.doesNotMatch(html, /<a\b|href=|danger|error/);
  }
});

test('40f: preparing and done are a status line; each failure is an alert in the error style', async () => {
  const mod = await load('./data-export-button');
  const Status = mod.DataExportStatus as React.FC<{
    locale: 'en' | 'ar';
    state: string;
  }>;
  const render = (locale: 'en' | 'ar', state: string) =>
    renderToStaticMarkup(createElement(Status, { locale, state }));
  for (const locale of ['en', 'ar'] as const) {
    const idle = render(locale, 'idle');
    assert.match(idle, /^<p class="settings-status" role="status"[^>]*><\/p>$/);
    for (const state of ['pending', 'done']) {
      const html = render(locale, state);
      assert.match(html, /class="settings-status" role="status"/);
      assert.doesNotMatch(
        html,
        /role="alert"|settings-error|settings-row-hint/,
      );
    }
    for (const state of ['unauthenticated', 'unavailable', 'failed']) {
      const html = render(locale, state);
      assert.match(html, /^<p class="settings-error" role="alert">/, state);
      assert.doesNotMatch(html, /role="status"|settings-row-hint/);
    }
    assert.match(
      render(locale, 'unauthenticated'),
      /<a href="\/login\?next=%2Fsettings">/,
    );
    assert.doesNotMatch(render(locale, 'failed'), /<a\b/);
  }
  assert.ok(
    render('en', 'failed').includes('Your data could not be exported.'),
  );
  assert.ok(render('en', 'pending').includes('Preparing your file'));
});
