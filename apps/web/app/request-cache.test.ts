import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

// #152: the web functions run in Frankfurt, next to the Render API, and one
// server request checks auth once. Outside a server render React's cache()
// does not memoise, so a stand-in cache() that memoises within a "request"
// (reset before each test) checks that both auth helpers share one cached
// getUser() and that the API calls share one cached session lookup. The
// source checks below make sure the real modules use React's cache().

const require = createRequire(import.meta.url);
const source = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');
const sessionValue = 'session-value';

// --- Harness -------------------------------------------------------------------

let request = new Map<unknown, unknown>();
const cache = <A extends unknown[], R>(fn: (...args: A) => R) =>
  ((...args: A) => {
    const key = fn;
    if (!request.has(key)) request.set(key, fn(...args));
    return request.get(key) as R;
  }) as (...args: A) => R;

const stub = (specifier: string, exports: Record<string, unknown>) => {
  const filename = require.resolve(specifier);
  require.cache[filename] = {
    id: filename,
    filename,
    loaded: true,
    exports,
  } as never;
};

const calls = { getUser: 0, getSession: 0, fetch: 0 };
const auth: {
  user: { id: string } | null;
  fail: 'error' | 'throw' | null;
} = { user: { id: 'user-152' }, fail: null };

stub('react', { ...(require('react') as object), cache });
stub('next/headers', {
  cookies: async () => ({ getAll: () => [], set: () => undefined }),
});
stub('@supabase/ssr', {
  createServerClient: () => ({
    auth: {
      getUser: async () => {
        calls.getUser += 1;
        if (auth.fail === 'throw') throw new Error('network');
        return auth.fail === 'error'
          ? { data: { user: null }, error: new Error('invalid') }
          : { data: { user: auth.user }, error: null };
      },
      getSession: async () => {
        calls.getSession += 1;
        if (auth.fail === 'throw') throw new Error('network');
        return { data: { session: { access_token: sessionValue } } };
      },
    },
  }),
});

type Server = typeof import('./supabase-server');
type Client = typeof import('./api-client');
const server = () => import('./supabase-server') as Promise<Server>;
const client = () => import('./api-client') as Promise<Client>;

beforeEach(() => {
  request = new Map();
  calls.getUser = 0;
  calls.getSession = 0;
  calls.fetch = 0;
  auth.user = { id: 'user-152' };
  auth.fail = null;
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://supabase.test';
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'publishable-test';
  process.env.NEXT_PUBLIC_API_URL = 'http://api.test';
  globalThis.fetch = (async () => {
    calls.fetch += 1;
    return new Response('{}', { status: 503 });
  }) as typeof fetch;
});

// --- Region --------------------------------------------------------------------

test('apps/web/vercel.json runs the functions in fra1 only', () => {
  const config = JSON.parse(source('../vercel.json')) as {
    regions?: unknown;
  };
  assert.deepEqual(config.regions, ['fra1']);
});

// --- Auth check ----------------------------------------------------------------

test('the auth helpers and the session lookup use React cache()', () => {
  for (const file of ['./supabase-server.ts', './api-client.ts']) {
    const text = source(file);
    assert.match(text, /import \{ cache \} from 'react';/, file);
  }
  const server = source('./supabase-server.ts');
  assert.equal(server.match(/auth\.getUser\(\)/g)?.length, 1);
  assert.match(server, /= cache\(async/);
  assert.match(source('./api-client.ts'), /const sessionToken = cache\(/);
});

test('getSignedIn and getSignedInUserId share one getUser per request', async () => {
  const { getSignedIn, getSignedInUserId } = await server();
  assert.equal(await getSignedIn(), true);
  assert.equal(await getSignedInUserId(), 'user-152');
  assert.equal(await getSignedIn(), true);
  assert.equal(calls.getUser, 1);
  // A new request checks again.
  request = new Map();
  auth.user = null;
  assert.equal(await getSignedIn(), false);
  assert.equal(await getSignedInUserId(), null);
  assert.equal(calls.getUser, 2);
});

test('an auth error or failure still reads as signed out', async () => {
  const { getSignedIn, getSignedInUserId } = await server();
  auth.fail = 'error';
  assert.equal(await getSignedIn(), false);
  assert.equal(await getSignedInUserId(), null);
  request = new Map();
  auth.fail = 'throw';
  assert.equal(await getSignedIn(), false);
  assert.equal(await getSignedInUserId(), null);
});

test('missing Supabase config reads as signed out without a lookup', async () => {
  const { getSignedIn, getSignedInUserId } = await server();
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  assert.equal(await getSignedIn(), false);
  assert.equal(await getSignedInUserId(), null);
  assert.equal(calls.getUser, 0);
});

// --- Session lookup ------------------------------------------------------------

test('parallel API calls in one request share one session lookup', async () => {
  const { getRoadmap, getLesson, getLessonNote } = await client();
  const results = await Promise.all([
    getRoadmap(),
    getLesson('html-01'),
    getLessonNote('html-01'),
  ]);
  assert.equal(calls.getSession, 1);
  assert.equal(calls.fetch, 3);
  assert.deepEqual(results, [
    { ok: false, error: 'unavailable' },
    { ok: false, error: 'unavailable' },
    { status: 'unavailable' },
  ]);
});

test('a failed session lookup still reads as unauthenticated', async () => {
  const { getRoadmap, getLesson } = await client();
  auth.fail = 'throw';
  assert.deepEqual(await getRoadmap(), { ok: false, error: 'unauthenticated' });
  assert.deepEqual(await getLesson('html-01'), {
    ok: false,
    error: 'unauthenticated',
  });
  assert.equal(calls.getSession, 1);
  assert.equal(calls.fetch, 0);
});
