import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createElement, type FC, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';

// #187 item 3 (job 187c). Spec: .abdy/jobs/81/spec-final.md L1; test list in
// .abdy/jobs/187c/tests.md. Contract:
// - api-client recordLessonCompletion(key, idempotencyKey, instance?): the
//   body is {"status":"completed","instance":"<32 hex>"} with an instance and
//   {"status":"completed"} without one; 409 with code lesson_changed gives
//   'lessonChanged', any other 409 still 'conflict'.
// - actions markLessonComplete(lessonKey, attempt, account?, instance?): an
//   instance that is not 32 lowercase hex is 'invalid' with no request; a
//   missing (undefined or null) one sends the body without it.
// - lesson-view createCompletion({ ..., instance? }): press() calls
//   complete(lessonKey, attempt, account, instance) with an instance and with
//   exactly three arguments without one.
// - completeErrors.lessonChanged in en and ar; CompletionMessage({ locale,
//   state, reload? }) shows the `reload` node inside its message only for
//   lessonChanged.
// - learn/[lesson]/lesson-reload.tsx exports LessonReload({ locale }): one
//   <button type="button"> that calls router.refresh().
// - page.tsx keys LessonView by the lesson key and its instance, and passes
//   reloadLesson={<LessonReload locale={locale} />}.

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');

// The session and revalidatePath stand-ins, as in lesson-account.test.ts.
const signedIn: { user: string | null } = { user: 'user-a' };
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
            session: signedIn.user
              ? { access_token: `session-value-${signedIn.user}` }
              : null,
          },
        }),
        getUser: async () => ({
          data: { user: signedIn.user ? { id: signedIn.user } : null },
          error: null,
        }),
      },
    }),
    getSignedIn: async () => signedIn.user !== null,
    getSignedInUserId: async () => signedIn.user,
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
async function exported<T>(path: string, name: string): Promise<T> {
  const mod = (await import(path)) as Mod;
  assert.equal(typeof mod[name], 'function', `${path} exports ${name}`);
  return mod[name] as T;
}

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
const problem = (status: number, code: string) =>
  json(status, { code, message: 'x', requestId: 'r' });
const progressBody = () => ({
  lessonKey: 'html.lesson-02',
  progress: {
    status: 'completed',
    evidenceSource: 'self_report',
    verificationStatus: 'unverified',
    completedAt: '2026-12-22T12:00:00.000Z',
  },
  stageAccess: { state: 'available' },
});
const ATTEMPT = '6f1c2b8e-0a4d-4c55-9a3e-2f0b7d9c1e11';
const LESSON = 'html.lesson-02';
const INSTANCE = '0123456789abcdef0123456789abcdef';
const OTHER = 'fedcba9876543210fedcba9876543210';

type Record3 = (
  key: string,
  idempotencyKey: string,
  instance?: string,
) => Promise<unknown>;
type Mark = (
  lessonKey: unknown,
  attempt: unknown,
  account?: unknown,
  instance?: unknown,
) => Promise<unknown>;
const record = () =>
  exported<Record3>('./api-client', 'recordLessonCompletion');
const markAction = () =>
  exported<Mark>('./learn/[lesson]/actions', 'markLessonComplete');
const markOfUserA = async () =>
  (await exported<(userId: string) => string>('./account-mark', 'accountMark'))(
    'user-a',
  );

// --- api-client ----------------------------------------------------------------

test('187c AC2/AC4: recordLessonCompletion sends the instance when given, and the old body without one', async () => {
  const send = await record();
  const withOne = await withFetch(
    () => json(200, progressBody()),
    () => send(LESSON, ATTEMPT, INSTANCE),
  );
  assert.equal((withOne.result as { ok: boolean }).ok, true);
  assert.equal(withOne.calls.length, 1);
  assert.equal(
    withOne.calls[0]!.init.body,
    `{"status":"completed","instance":"${INSTANCE}"}`,
  );
  const without = await withFetch(
    () => json(200, progressBody()),
    () => send(LESSON, ATTEMPT),
  );
  assert.equal(without.calls[0]!.init.body, '{"status":"completed"}');
  for (const { logs } of [withOne, without])
    assert.ok(
      !logs.join('\n').includes(INSTANCE),
      'the instance is not logged',
    );
});

test('187c AC3: 409 lesson_changed maps to lessonChanged; any other 409 is still conflict', async () => {
  const send = await record();
  const cases: [() => Response, string][] = [
    [() => problem(409, 'lesson_changed'), 'lessonChanged'],
    [() => problem(409, 'idempotency_key_reused'), 'conflict'],
    [() => problem(409, 'code'), 'conflict'],
    [() => new Response('not json', { status: 409 }), 'conflict'],
    [() => json(409, null), 'conflict'],
  ];
  for (const [respond, error] of cases) {
    const { result } = await withFetch(respond, () =>
      send(LESSON, ATTEMPT, INSTANCE),
    );
    assert.deepEqual(result, { ok: false, error }, error);
  }
});

// --- the server action -----------------------------------------------------------

test('187c AC2: markLessonComplete passes the instance on and revalidates on success', async () => {
  const mark = await markAction();
  const account = await markOfUserA();
  const { result, calls } = await withFetch(
    () => json(200, progressBody()),
    () => mark(LESSON, ATTEMPT, account, INSTANCE),
  );
  assert.deepEqual(result, {
    ok: true,
    completedAt: '2026-12-22T12:00:00.000Z',
  });
  assert.equal(calls.length, 1);
  assert.equal(
    calls[0]!.init.body,
    `{"status":"completed","instance":"${INSTANCE}"}`,
  );
  assert.deepEqual(revalidated, ['/learn/html.lesson-02']);
});

test('187c AC4: markLessonComplete without an instance (undefined or null) sends the old body', async () => {
  const mark = await markAction();
  const account = await markOfUserA();
  for (const instance of [undefined, null]) {
    const { calls } = await withFetch(
      () => json(200, progressBody()),
      () => mark(LESSON, ATTEMPT, account, instance),
    );
    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.init.body, '{"status":"completed"}');
  }
});

test('187c: a malformed instance is invalid, with no request and nothing revalidated', async () => {
  const mark = await markAction();
  const account = await markOfUserA();
  for (const instance of [
    INSTANCE.toUpperCase(),
    INSTANCE.slice(1),
    `${INSTANCE}0`,
    '3f2b8c1e-5d4a-4b6f-9e7d-2a1c0b9e8f7d',
    '',
    42,
    [INSTANCE],
  ]) {
    const { result, calls } = await withFetch(
      () => json(200, progressBody()),
      () => mark(LESSON, ATTEMPT, account, instance),
    );
    assert.deepEqual(
      result,
      { ok: false, error: 'invalid' },
      JSON.stringify(instance),
    );
    assert.equal(calls.length, 0, 'no request');
  }
  assert.deepEqual(revalidated, []);
});

test('187c AC3/AC5: lesson_changed from the API reaches the page as lessonChanged, with nothing revalidated', async () => {
  const mark = await markAction();
  const account = await markOfUserA();
  const { result } = await withFetch(
    () => problem(409, 'lesson_changed'),
    () => mark(LESSON, ATTEMPT, account, OTHER),
  );
  assert.deepEqual(result, { ok: false, error: 'lessonChanged' });
  assert.deepEqual(revalidated, []);
});

// --- the completion controller and message ----------------------------------------

type Outcome = { ok: true; completedAt: string } | { ok: false; error: string };
type Complete = (...args: unknown[]) => Promise<Outcome>;
type State = { status: string; error: string | null; announce: boolean };
type Controller = { press(): Promise<void>; get(): State };
type Create = (options: {
  lessonKey: string;
  done: boolean;
  complete: Complete;
  account?: string | null;
  instance?: string | null;
}) => Controller;
type Component = (props: Record<string, unknown>) => ReactNode;
const VIEW = './learn/[lesson]/lesson-view';
const scripted = (answers: Outcome[]) => {
  const calls: unknown[][] = [];
  const complete: Complete = async (...args) => {
    calls.push(args);
    return answers[Math.min(calls.length, answers.length) - 1]!;
  };
  return { calls, complete };
};
const clean = (html: string) =>
  html
    .replace(/<!-- -->/g, '')
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
const textOf = (html: string) =>
  clean(html)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const renderPart = (part: Component, props: Record<string, unknown>) =>
  clean(
    renderToStaticMarkup(
      createElement(part as FC<Record<string, unknown>>, props),
    ),
  );
const MARK_A = 'a'.repeat(64);
const changedCopy = {
  en: 'This lesson was updated since you opened it. Reload the page, then mark it again. Nothing was recorded.',
  ar: 'تم تحديث هذا الدرس بعد فتحه. أعد تحميل الصفحة ثم علّمه مرة أخرى. لم يُسجَّل شيء.',
} as const;
const reloadStub = createElement(
  'button',
  { type: 'button', className: 'reload-stub' },
  'Reload stub',
);

test('187c AC2: the controller sends its instance as the fourth argument, and exactly three without one', async () => {
  const create = await exported<Create>(VIEW, 'createCompletion');
  const withOne = scripted([{ ok: false, error: 'failed' }]);
  const controller = create({
    lessonKey: LESSON,
    done: false,
    complete: withOne.complete,
    account: MARK_A,
    instance: INSTANCE,
  });
  await controller.press();
  await controller.press();
  assert.equal(withOne.calls.length, 2);
  for (const call of withOne.calls) {
    assert.equal(call.length, 4);
    assert.equal(call[0], LESSON);
    assert.equal(call[2], MARK_A);
    assert.equal(call[3], INSTANCE);
  }
  for (const instance of [undefined, null]) {
    const plain = scripted([{ ok: false, error: 'failed' }]);
    await create({
      lessonKey: LESSON,
      done: false,
      complete: plain.complete,
      account: MARK_A,
      instance,
    }).press();
    assert.equal(plain.calls[0]!.length, 3, String(instance));
  }
});

test('187c AC5: lessonChanged keeps the button idle, announces nothing and shows its copy with the reload control, in both languages', async () => {
  const create = await exported<Create>(VIEW, 'createCompletion');
  const Button = await exported<Component>(VIEW, 'CompletionButton');
  const Message = await exported<Component>(VIEW, 'CompletionMessage');
  for (const locale of ['en', 'ar'] as const) {
    const stub = scripted([{ ok: false, error: 'lessonChanged' }]);
    const controller = create({
      lessonKey: LESSON,
      done: false,
      complete: stub.complete,
      instance: INSTANCE,
    });
    await controller.press();
    const state = controller.get();
    assert.equal(state.status, 'idle', locale);
    assert.equal(state.error, 'lessonChanged');
    assert.equal(state.announce, false);
    const button = renderPart(Button, {
      locale,
      state,
      onPress: () => undefined,
    });
    assert.match(button, /data-status="idle"/);
    assert.doesNotMatch(button, /aria-(busy|disabled)="true"/);
    const announced =
      /<span class="visually-hidden" role="status">([^<]*)<\/span>/.exec(
        button,
      );
    assert.equal(announced?.[1], '', 'nothing is announced as recorded');
    const message = renderPart(Message, { locale, state, reload: reloadStub });
    const region =
      /<div class="lesson-complete-message" role="status">([\s\S]*)<\/div>$/.exec(
        message,
      );
    assert.ok(region, 'one message region');
    assert.ok(
      textOf(region[1]!).startsWith(changedCopy[locale]),
      `${locale}: ${textOf(region[1]!)}`,
    );
    assert.match(region[1]!, /<button type="button" class="reload-stub">/);
    assert.match(region[1]!, /<svg\b[^>]*aria-hidden="true"/);
    assert.doesNotMatch(region[1]!, /<a\b/, 'no link');
  }
});

test('187c AC5: the reload control shows only for lessonChanged, and the message holds without one', async () => {
  const Message = await exported<Component>(VIEW, 'CompletionMessage');
  for (const error of [
    null,
    'failed',
    'conflict',
    'accountChanged',
    'unauthenticated',
  ]) {
    const html = renderPart(Message, {
      locale: 'en',
      state: { status: 'idle', error, announce: false },
      reload: reloadStub,
    });
    assert.doesNotMatch(html, /reload-stub/, String(error));
  }
  const bare = renderPart(Message, {
    locale: 'en',
    state: { status: 'idle', error: 'lessonChanged', announce: false },
  });
  assert.equal(textOf(bare), changedCopy.en);
});

test('187c AC5: completeErrors.lessonChanged is the spec copy in en and ar', () => {
  const view = read('./learn/[lesson]/lesson-view.tsx');
  const block = /\nconst text = \{[\s\S]*?\n\};\n/.exec(view)?.[0] ?? '';
  const values = [
    ...block.matchAll(/\n\s*lessonChanged:\s*\n?\s*(?:'([^']*)'|"([^"]*)")/g),
  ].map((match) => match[1] ?? match[2]);
  assert.deepEqual(values, [changedCopy.en, changedCopy.ar]);
});

// --- the reload control --------------------------------------------------------------

const router = {
  back: () => undefined,
  forward: () => undefined,
  refresh: () => undefined,
  push: () => undefined,
  replace: () => undefined,
  prefetch: () => undefined,
};

test('187c AC5: LessonReload is one labelled button in each language that refreshes the route', async () => {
  const LessonReload = await exported<Component>(
    './learn/[lesson]/lesson-reload',
    'LessonReload',
  );
  const labels = new Set<string>();
  for (const locale of ['en', 'ar'] as const) {
    const html = clean(
      renderToStaticMarkup(
        createElement(
          AppRouterContext.Provider,
          { value: router as never },
          createElement(LessonReload as FC<Record<string, unknown>>, {
            locale,
          }),
        ),
      ),
    );
    const buttons = html.match(/<button\b[^>]*>/g) ?? [];
    assert.equal(buttons.length, 1, html);
    assert.match(buttons[0]!, /type="button"/);
    assert.doesNotMatch(buttons[0]!, /\bdisabled\b/);
    const label = textOf(html);
    assert.ok(label.length > 0, `${locale}: a visible label`);
    labels.add(label);
  }
  assert.equal(labels.size, 2, 'the label is translated');
  const source = read('./learn/[lesson]/lesson-reload.tsx');
  assert.match(source, /^\s*['"]use client['"]/);
  assert.match(
    source,
    /import\s*\{[^}]*\buseRouter\b[^}]*\}\s*from\s*'next\/navigation'/,
  );
  assert.match(source, /router\.refresh\(\)/);
  assert.doesNotMatch(source, /location\.reload|\bfetch\(|console\./);
});

test('187c AC5: the reload button inside the message is styled like its link, with the shared focus ring', () => {
  const css = read('./styles.css');
  const rule = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].find(([, selector]) =>
    selector!
      .split(',')
      .some((one) => one.trim() === '.lesson-complete-message button'),
  );
  assert.ok(rule, 'a .lesson-complete-message button rule');
  assert.match(rule[2]!, /color:\s*inherit/);
  assert.match(rule[2]!, /font-weight:\s*600/);
  assert.doesNotMatch(rule[2]!, /#[0-9a-f]{3,8}\b/i, 'no hex colour');
  assert.doesNotMatch(rule[2]!, /outline:\s*(none|0)/, 'the focus ring stays');
});

// --- the page and the workspace wiring ---------------------------------------------

test('187c: the workspace gives createCompletion the lesson instance', () => {
  const code = read('./learn/[lesson]/lesson-view.tsx');
  const workspace = code.slice(
    code.indexOf('function LessonWorkspace('),
    code.indexOf('export function LessonView('),
  );
  const create = workspace.match(/createCompletion\(\{[\s\S]*?\}\)/)?.[0] ?? '';
  assert.match(create, /\binstance\b/);
  assert.match(workspace, /lesson\.lesson\.instance/);
  assert.match(workspace, /<CompletionMessage\b[^>]*\breload=\{reloadLesson\}/);
});

test('187c: page.tsx keys the view by the lesson key and instance, and passes the reload control', () => {
  const page = read('./learn/[lesson]/page.tsx');
  assert.match(
    page,
    /import\s*\{\s*LessonReload\s*\}\s*from\s*'\.\/lesson-reload'/,
  );
  assert.match(page, /reloadLesson=\{<LessonReload locale=\{locale\} \/>\}/);
  assert.match(page, /\.lesson\.instance/);
  // The key still starts from the lesson key, so another lesson remounts too.
  assert.match(page, /\bkey=\{[^}]*\bkey\b/);
  assert.doesNotMatch(page, /\bfetch\(|recordLessonCompletion/);
});

test('187c: a republished lesson (new instance) renders a fresh, idle button', async () => {
  const { LessonView } = (await import(VIEW)) as unknown as {
    LessonView: FC<Record<string, unknown>>;
  };
  const outline = [1, 2].map((n) => ({
    key: `html.lesson-0${n}`,
    number: n,
    titleAr: null,
    titleEn: `Topic ${n}`,
    completed: false,
  }));
  const data = {
    lesson: {
      ...outline[1]!,
      sourceUrl: null,
      completion: null,
      instance: INSTANCE,
    },
    course: { key: 'html', titleAr: null, titleEn: 'HTML' },
    video: null,
    outline,
    previousKey: 'html.lesson-01',
    nextKey: null,
  };
  const stub = scripted([
    { ok: true, completedAt: '2026-12-22T12:00:00.000Z' },
  ]);
  for (const locale of ['en', 'ar'] as const) {
    const html = clean(
      renderToStaticMarkup(
        createElement(LessonView, {
          locale,
          result: { ok: true, data },
          note: {
            status: 'ok',
            note: { text: '', version: 0, reviewLater: false, updatedAt: null },
          },
          scope: 'user-a',
          account: MARK_A,
          actions: {
            save: async () => ({ status: 'failed' }),
            reload: async () => ({ status: 'failed' }),
            complete: stub.complete,
          },
          group: null,
          reloadLesson: reloadStub,
        }),
      ),
    );
    assert.match(
      html,
      /class="lesson-button lesson-complete"[^>]*data-status="idle"/,
    );
    assert.doesNotMatch(
      html,
      /reload-stub/,
      'no reload control before an error',
    );
    assert.ok(!html.includes(INSTANCE), 'the instance is not in the markup');
  }
  assert.equal(stub.calls.length, 0);
});
