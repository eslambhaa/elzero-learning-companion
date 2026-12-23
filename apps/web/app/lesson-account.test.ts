import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// #187 item 2 (fix187 AC 7, 8, 10, 12): the account check of the lesson
// completion action. Contract: .abdy/jobs/fix187/spec.md.
// - apps/web/app/account-mark.ts (server-only, not 'use server') exports
//   accountMark(userId) = sha256("elzero-lesson-account:" + userId) as hex,
//   and currentAccountMark(): the mark of getSignedInUserId(), or null.
// - page.tsx passes account={scope ? accountMark(scope) : null}.
// - markLessonComplete(lessonKey, attempt, account?) checks, in order:
//   invalid input -> 'invalid'; signed out -> 'unauthenticated'; a missing,
//   malformed or other mark -> 'accountChanged'; then records as before.

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');

// The signed-in user (and the bearer the API client reads) is a fixed stand-in
// for the Supabase session, as in lesson-workspace.test.ts; every auth lookup
// is counted. revalidatePath needs a Next request store, so it is recorded.
const signedIn: { user: string | null } = { user: 'user-a' };
let authLookups = 0;
const bearerOf = (user: string) => `session-value-${user}`;
const requireHere = createRequire(import.meta.url);
const supabaseServer = fileURLToPath(
  new URL('./supabase-server.ts', import.meta.url),
);
requireHere.cache[supabaseServer] = {
  id: supabaseServer,
  filename: supabaseServer,
  loaded: true,
  exports: {
    createSupabaseServerClient: async () => {
      authLookups += 1;
      return {
        auth: {
          getSession: async () => ({
            data: {
              session: signedIn.user
                ? { access_token: bearerOf(signedIn.user) }
                : null,
            },
          }),
          getUser: async () => ({
            data: { user: signedIn.user ? { id: signedIn.user } : null },
            error: null,
          }),
        },
      };
    },
    getSignedIn: async () => {
      authLookups += 1;
      return signedIn.user !== null;
    },
    getSignedInUserId: async () => {
      authLookups += 1;
      return signedIn.user;
    },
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
// Read lazily, so each test fails alone until the export exists.
async function exported<T>(path: string, name: string): Promise<T> {
  const mod = (await import(path)) as Mod;
  assert.equal(typeof mod[name], 'function', `${path} exports ${name}`);
  return mod[name] as T;
}
type MarkOf = (userId: string) => string;
type CurrentMark = () => Promise<string | null>;
type Complete = (
  lessonKey: unknown,
  attempt: unknown,
  account?: unknown,
) => Promise<unknown>;
const markOf = () => exported<MarkOf>('./account-mark', 'accountMark');
const complete = () =>
  exported<Complete>('./learn/[lesson]/actions', 'markLessonComplete');
/** The expected mark, computed here the way the spec defines it. */
const expectedMark = (userId: string) =>
  createHash('sha256').update(`elzero-lesson-account:${userId}`).digest('hex');

type Call = { url: string; init: RequestInit };
const realFetch = globalThis.fetch;
async function withFetch<T>(
  respond: (call: Call) => Response,
  run: () => Promise<T>,
): Promise<{ result: T; calls: Call[]; logs: string[] }> {
  const calls: Call[] = [];
  const logs: string[] = [];
  const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;
  const saved = methods.map((name) => console[name]);
  for (const name of methods)
    console[name] = (...args: unknown[]) => {
      logs.push(args.map((arg) => String(arg)).join(' '));
    };
  globalThis.fetch = (async (url: string | URL, init: RequestInit = {}) => {
    const call = { url: String(url), init };
    calls.push(call);
    return respond(call);
  }) as typeof fetch;
  process.env.NEXT_PUBLIC_API_URL = 'http://api.test';
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://supabase.test';
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'publishable-test';
  revalidated.length = 0;
  authLookups = 0;
  try {
    return { result: await run(), calls, logs };
  } finally {
    globalThis.fetch = realFetch;
    methods.forEach((name, i) => (console[name] = saved[i]!));
    signedIn.user = 'user-a';
  }
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const progressBody = () => ({
  lessonKey: 'html.lesson-02',
  progress: {
    status: 'completed',
    evidenceSource: 'self_report',
    verificationStatus: 'unverified',
    completedAt: '2026-12-22T12:00:00.000Z',
  },
  stageAccess: { state: 'unknown' },
});
const recorded = () => json(200, progressBody());
const ATTEMPT = '6f1c2b8e-0a4d-4c55-9a3e-2f0b7d9c1e11';
const LESSON = 'html.lesson-02';
const headerOf = (init: RequestInit, name: string) =>
  new Headers(init.headers).get(name);

// --- AC7: accountMark and currentAccountMark -----------------------------------

test('AC7 and AC12: accountMark is the sha256 of the prefixed id, 64 lowercase hex, deterministic and per id', async () => {
  const mark = await markOf();
  for (const id of [
    'user-a',
    'user-b',
    '7d3f0a52-9c1e-4b8a-a6f4-2e0d1c9b8a77',
    'x',
  ]) {
    const value = mark(id);
    assert.match(value, /^[0-9a-f]{64}$/, id);
    assert.equal(value, mark(id), `${id}: deterministic`);
    assert.equal(value, expectedMark(id), `${id}: sha256 of the prefixed id`);
    assert.notEqual(value, id);
  }
  assert.notEqual(mark('user-a'), mark('user-b'), 'per id');
  assert.notEqual(mark('user-a'), mark('user-A'), 'case matters');
  assert.notEqual(
    mark('user-a'),
    createHash('sha256').update('user-a').digest('hex'),
    'the prefix is part of the hash',
  );
});

test('AC7: currentAccountMark is the mark of the signed-in user, or null when signed out', async () => {
  const current = await exported<CurrentMark>(
    './account-mark',
    'currentAccountMark',
  );
  const mark = await markOf();
  const { result: a } = await withFetch(recorded, () => current());
  assert.equal(a, mark('user-a'));
  const { result: b } = await withFetch(recorded, async () => {
    signedIn.user = 'user-b';
    return current();
  });
  assert.equal(b, mark('user-b'));
  const { result: none, calls } = await withFetch(recorded, async () => {
    signedIn.user = null;
    return current();
  });
  assert.equal(none, null);
  assert.equal(calls.length, 0, 'no API request');
});

test('AC7: account-mark.ts is a plain server module on node:crypto and supabase-server, with no env and no key/token/secret names', () => {
  const source = read('./account-mark.ts');
  assert.doesNotMatch(source, /^\s*['"]use (server|client)['"]/m);
  assert.match(
    source,
    /import\s*\{[^}]*\bcreateHash\b[^}]*\}\s*from\s*'node:crypto'/,
  );
  assert.match(
    source,
    /import\s*\{[^}]*\bgetSignedInUserId\b[^}]*\}\s*from\s*'\.\/supabase-server'/,
  );
  assert.match(source, /createHash\(\s*'sha256'\s*\)/);
  assert.ok(source.includes("'elzero-lesson-account:'"), 'the prefix');
  assert.doesNotMatch(source, /process\.env|import\.meta\.env/);
  assert.doesNotMatch(source, /\bfetch\(|api-client/);
  for (const [, name] of source.matchAll(
    /\b(?:const|let|var|function)\s+([A-Za-z_$][\w$]*)/g,
  ))
    assert.doesNotMatch(name!, /key|token|secret/i, name);
  const names = [
    ...source.matchAll(/export\s+(?:async\s+)?(?:function|const)\s+(\w+)/g),
  ]
    .map((match) => match[1]!)
    .sort();
  assert.deepEqual(names, ['accountMark', 'currentAccountMark']);
});

// --- AC10: markLessonComplete ---------------------------------------------------

test('AC10 and AC12: a matching mark records once, with the same URL, key header and body, and revalidates the lesson', async () => {
  const mark = await markOf();
  const run = await complete();
  const markA = mark('user-a');
  const { result, calls, logs } = await withFetch(recorded, () =>
    run(LESSON, ATTEMPT, markA),
  );
  assert.deepEqual(result, {
    ok: true,
    completedAt: '2026-12-22T12:00:00.000Z',
  });
  assert.equal(calls.length, 1, 'one request');
  const [{ url, init }] = calls as [Call];
  assert.equal(url, 'http://api.test/v1/lessons/html.lesson-02/progress');
  assert.equal(init.method, 'PUT');
  assert.equal(init.body, '{"status":"completed"}');
  assert.equal(headerOf(init, 'idempotency-key'), ATTEMPT);
  assert.equal(headerOf(init, 'authorization'), `Bearer ${bearerOf('user-a')}`);
  assert.deepEqual(revalidated, ['/learn/html.lesson-02']);
  // Neither the mark nor the user id goes to the API or the logs.
  const sent = JSON.stringify([
    url,
    init.body,
    [...new Headers(init.headers).entries()].filter(
      ([name]) => name !== 'authorization',
    ),
  ]);
  assert.ok(!sent.includes(markA), 'the mark is not sent');
  assert.ok(!sent.includes('user-a'), 'the user id is not sent');
  assert.ok(!logs.join('\n').includes(markA), 'the mark is not logged');
  assert.ok(!logs.join('\n').includes('user-a'), 'the user id is not logged');
});

test('AC10 and AC12: a page rendered for A while the session is now B returns accountChanged with no request and nothing revalidated', async () => {
  const mark = await markOf();
  const run = await complete();
  const markA = mark('user-a');
  const { result, calls, logs } = await withFetch(recorded, async () => {
    signedIn.user = 'user-b';
    return run(LESSON, ATTEMPT, markA);
  });
  assert.deepEqual(result, { ok: false, error: 'accountChanged' });
  assert.equal(calls.length, 0, 'no request');
  assert.deepEqual(revalidated, [], 'nothing revalidated');
  const all = logs.join('\n');
  for (const value of [markA, mark('user-b'), 'user-a', 'user-b'])
    assert.ok(!all.includes(value), `${value.slice(0, 8)} logged`);
  // The same mark records again once A is back.
  const { result: back, calls: again } = await withFetch(recorded, () =>
    run(LESSON, ATTEMPT, markA),
  );
  assert.equal((back as { ok: boolean }).ok, true);
  assert.equal(again.length, 1);
});

test('AC10 and AC12: a missing or malformed mark returns accountChanged with no request and nothing revalidated', async () => {
  const mark = await markOf();
  const run = await complete();
  const markA = mark('user-a');
  const bad: [string, unknown][] = [
    ['missing', undefined],
    ['null', null],
    ['empty', ''],
    ['upper case', markA.toUpperCase()],
    ['63 hex', markA.slice(1)],
    ['65 hex', `${markA}0`],
    ['padded', ` ${markA}`],
    ['not hex', 'g'.repeat(64)],
    ['the raw id', 'user-a'],
    ['a number', 42],
    ['an object', { mark: markA }],
    ['an array', [markA]],
  ];
  for (const [name, account] of bad) {
    const { result, calls } = await withFetch(recorded, () =>
      name === 'missing' ? run(LESSON, ATTEMPT) : run(LESSON, ATTEMPT, account),
    );
    assert.deepEqual(result, { ok: false, error: 'accountChanged' }, name);
    assert.equal(calls.length, 0, `${name}: no request`);
    assert.deepEqual(revalidated, [], `${name}: nothing revalidated`);
  }
});

test('AC10 and AC12: signed out returns unauthenticated with no request, whatever the mark', async () => {
  const mark = await markOf();
  const run = await complete();
  for (const account of [mark('user-a'), undefined, 'not-a-mark']) {
    const { result, calls } = await withFetch(recorded, async () => {
      signedIn.user = null;
      return run(LESSON, ATTEMPT, account);
    });
    assert.deepEqual(
      result,
      { ok: false, error: 'unauthenticated' },
      String(account).slice(0, 8),
    );
    assert.equal(calls.length, 0);
    assert.deepEqual(revalidated, []);
  }
});

test('AC10 (a): an invalid key or attempt is refused first, with no auth lookup and no request', async () => {
  const mark = await markOf();
  const run = await complete();
  const markA = mark('user-a');
  for (const [key, attempt, account, user] of [
    ['Bad Key', ATTEMPT, markA, 'user-a'],
    [LESSON, 'short', markA, 'user-a'],
    [undefined, ATTEMPT, 'malformed', null],
    [LESSON, undefined, undefined, 'user-b'],
  ] as [unknown, unknown, unknown, string | null][]) {
    const { result, calls } = await withFetch(recorded, async () => {
      signedIn.user = user;
      return run(key, attempt, account);
    });
    assert.deepEqual(result, { ok: false, error: 'invalid' }, String(key));
    assert.equal(calls.length, 0, 'no request');
    assert.equal(authLookups, 0, 'no auth lookup');
    assert.deepEqual(revalidated, []);
  }
});

test('AC10 (d): with a matching mark, API errors still pass through and revalidate nothing', async () => {
  const mark = await markOf();
  const run = await complete();
  for (const [status, error] of [
    [401, 'unauthenticated'],
    [403, 'locked'],
    [409, 'conflict'],
    [503, 'unavailable'],
  ] as const) {
    const { result, calls } = await withFetch(
      () => json(status, { code: 'code', message: 'code', requestId: 'r' }),
      () => run(LESSON, ATTEMPT, mark('user-a')),
    );
    assert.deepEqual(result, { ok: false, error }, String(status));
    assert.equal(calls.length, 1);
    assert.deepEqual(revalidated, []);
  }
});

test('AC10: actions.ts checks the mark through account-mark and still names no user id', () => {
  const source = read('./learn/[lesson]/actions.ts');
  assert.match(source, /^\s*['"]use server['"]/);
  assert.match(
    source,
    /import\s*\{[^}]*\bcurrentAccountMark\b[^}]*\}\s*from\s*'\.\.\/\.\.\/account-mark'/,
  );
  assert.match(
    source,
    // 187c adds the lesson instance as a fourth optional argument.
    /export async function markLessonComplete\(\s*lessonKey:\s*unknown,\s*attempt:\s*unknown,\s*account\?:\s*unknown,\s*instance\?:\s*unknown,?\s*\)/,
  );
  assert.match(source, /'accountChanged'/);
  assert.doesNotMatch(source, /userId|user_id|getSignedInUserId/);
  assert.doesNotMatch(source, /console\.|\.log\(/, 'nothing is logged');
  // The exports stay the same three.
  const names = [
    ...source.matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+(\w+)/g),
  ]
    .map((match) => match[1]!)
    .sort();
  assert.deepEqual(names, ['markLessonComplete', 'reloadNote', 'saveNote']);
});

// --- AC8: the page passes the mark of the user it rendered for -------------------

test('AC8: page.tsx passes account={scope ? accountMark(scope) : null} and adds no auth or API call', () => {
  const page = read('./learn/[lesson]/page.tsx');
  assert.match(
    page,
    /import\s*\{[^}]*\baccountMark\b[^}]*\}\s*from\s*'\.\.\/\.\.\/account-mark'/,
  );
  assert.match(
    page,
    /\baccount=\{\s*scope\s*\?\s*accountMark\(\s*scope\s*\)\s*:\s*null\s*\}/,
  );
  assert.doesNotMatch(page, /currentAccountMark|createSupabaseServerClient/);
  assert.equal(
    [...page.matchAll(/getSignedInUserId\(/g)].length,
    1,
    'the one existing user lookup',
  );
  const api = [
    ...page.matchAll(/import\s*\{([^}]*)\}\s*from\s*'[./]*api-client'/g),
  ]
    .flatMap((match) => match[1]!.split(',').map((name) => name.trim()))
    .filter(Boolean)
    .sort();
  assert.deepEqual(api, ['getLesson', 'getLessonNote']);
  const prop = page.match(/actions=\{\{([^}]*)\}\}/)?.[1] ?? '';
  assert.deepEqual(
    prop
      .split(',')
      .map((entry) => entry.trim().replace(/\s+/g, ' '))
      .filter(Boolean)
      .sort(),
    ['complete: markLessonComplete', 'reload: reloadNote', 'save: saveNote'],
  );
});

test('AC8 and AC9: the view threads account from LessonView to the workspace and the controller', () => {
  const code = read('./learn/[lesson]/lesson-view.tsx');
  const start = code.indexOf('export function LessonView(');
  assert.ok(start >= 0);
  const view = code.slice(start);
  assert.match(
    view.slice(0, view.indexOf('}) {')),
    /\baccount\?:\s*string\s*\|\s*null/,
    'LessonView takes account?: string | null',
  );
  assert.match(
    view.match(/<LessonWorkspace\b[\s\S]*?\/>/)?.[0] ?? '',
    /\baccount=\{\s*account\s*\}/,
    'LessonView passes account to LessonWorkspace',
  );
  const workspace = code.slice(
    code.indexOf('function LessonWorkspace('),
    start,
  );
  const create = workspace.match(/createCompletion\(\{[\s\S]*?\}\)/)?.[0] ?? '';
  assert.match(create, /\baccount\b/, 'createCompletion gets account');
  assert.match(
    code,
    // 187c adds the lesson instance as a fourth optional argument.
    /export type CompleteAction = \(\s*lessonKey: unknown,\s*attempt: unknown,\s*account\?: unknown,\s*instance\?: unknown,?\s*\)/,
  );
  // The controller passes its current account as the third argument.
  const controller = code.slice(
    code.indexOf('export function createCompletion'),
    code.indexOf('export function CompletionButton'),
  );
  assert.match(controller, /\bcomplete\(\s*lessonKey,\s*attempt,\s*\w+\s*\)/);
});
