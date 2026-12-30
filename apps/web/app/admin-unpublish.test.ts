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
import { adminUnpublish } from './test-pins';

// admin-unpublish (owner request 2026-12-22): withdraw a published version
// and discard a draft from /admin. Spec: .abdy/jobs/admin-unpublish/spec.md,
// A17-A21.
// Contract (beyond the spec text):
// - The page is rendered whole, as in admin-restyle.test.ts: getPreferences()
//   and the Supabase session are stubbed, and fetch answers
//   /v1/admin/content-versions(/:id) and /v1/admin/me.
// - The withdraw form is the AdminActionForm whose submit button reads
//   copy.withdraw; the discard form the one whose button reads
//   copy.discard. Each holds one required checkbox named "confirmed" with
//   value "yes", labelled by copy.confirmWithdraw or copy.confirmDiscard.
//   The withdraw form also shows copy.withdrawNote.
// - A withdrawn version is an archived one whose events include a withdraw
//   event; its detail shows copy.withdrawnNote. An archived version that a
//   later publication replaced does not.
// - admin/actions.ts exports removeContent(action, id, previous, form);
//   api-client.ts exports removeContentVersion(id, action).
// - Discard redirects to /admin; withdraw answers 'saved'. Both run
//   revalidatePath('/admin') first.
// Modules are loaded lazily and new exports are read by name, so a missing
// one fails only its own tests.

// --- Harness -----------------------------------------------------------------

// The .tsx files run as CommonJS under tsx with classic JSX, so provide React
// globally and resolve @elzero/ui to its built entry, as in the other tests.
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
const sessionValue = 'session-value-unpublish';
const requireHere = createRequire(import.meta.url);
const stub = (filename: string, exports: Record<string, unknown>) => {
  requireHere.cache[filename] = {
    id: filename,
    filename,
    loaded: true,
    exports,
  } as never;
};
stub(fileURLToPath(new URL('./supabase-server.ts', import.meta.url)), {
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
stub(fileURLToPath(new URL('./server-preferences.ts', import.meta.url)), {
  getPreferences: async () => ({
    locale: state.locale,
    theme: 'light',
    motion: 'full',
  }),
});
// revalidatePath needs a Next request store; outside one it throws. The
// actions' calls are recorded instead (as in placement-view.test.ts).
const revalidated: string[] = [];
stub(requireHere.resolve('next/cache'), {
  revalidatePath: (path: string) => {
    revalidated.push(path);
  },
  revalidateTag: () => undefined,
  unstable_noStore: () => undefined,
});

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
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const attr = (attrs: string, name: string) =>
  attrs.match(new RegExp(`\\s${name}="([^"]*)"`, 'i'))?.[1];
/** Every <form>…</form> of the page, with its text and parts. */
const forms = (html: string) =>
  [...html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)].map((m) => ({
    at: m.index,
    attrs: m[1]!,
    inner: m[2]!,
    text: textOf(m[2]!),
    buttons: [...m[2]!.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)].map(
      (b) => ({ attrs: b[1]!, text: textOf(b[2]!) }),
    ),
    inputs: [...m[2]!.matchAll(/<input\b[^>]*>/gi)].map((i) => i[0]),
    labels: [...m[2]!.matchAll(/<label\b([^>]*)>([\s\S]*?)<\/label>/gi)].map(
      (l) => ({ attrs: l[1]!, inner: l[2]!, text: textOf(l[2]!) }),
    ),
  }));
type Form = ReturnType<typeof forms>[number];
const formWithButton = (html: string, label: string) =>
  forms(html).filter((form) => form.buttons.some((b) => b.text === label));

// --- Fixtures ----------------------------------------------------------------

const draftId = '1d2c3b4a-5f6e-4d7c-8b9a-0a1b2c3d4e5f';
const publishedId = '2e3d4c5b-6a7f-4e8d-9c0b-1b2c3d4e5f60';
const revisionId = '5b6a7f8e-9d0c-4b1a-8f3e-4e5f60718293';
const newRevision = '6a7b8c9d-0e1f-4a2b-9c3d-4e5f60718294';
const editorActor = '6c7b8a9f-0e1d-4c2b-9a4f-5f60718293a4';
const publisherActor = '7d8c9b0a-1f2e-4d3c-8b5a-60718293a4b5';
const trackKey = 'front-end';
const testLabel = 'html test';
type Roles = { editor: boolean; publisher: boolean };
const both: Roles = { editor: true, publisher: true };
const editorOnly: Roles = { editor: true, publisher: false };
const publisherOnly: Roles = { editor: false, publisher: true };
type Status = 'draft' | 'published' | 'archived';
type Action = 'import' | 'review' | 'publish' | 'withdraw' | 'discard';
const event = (action: Action, at: string, actor = editorActor) => ({
  action,
  actor,
  at,
  baselineId: action === 'withdraw' ? draftId : null,
  baselineRevision: action === 'withdraw' ? newRevision : revisionId,
});
const imported = event('import', '2026-12-13T10:00:00.000Z');
const reviewed = event('review', '2026-12-13T10:05:00.000Z');
const published = event('publish', '2026-12-13T10:10:00.000Z', publisherActor);
const withdrawn = event('withdraw', '2026-12-22T12:00:00.000Z', publisherActor);
function detailOf(
  options: {
    roles?: Roles;
    status?: Status;
    reviewed?: boolean;
    events?: ReturnType<typeof event>[];
  } = {},
) {
  return {
    roles: options.roles ?? both,
    draft: {
      id: draftId,
      label: testLabel,
      trackKey,
      status: options.status ?? 'draft',
    },
    baseline: null,
    baselineRevision: revisionId,
    source: {
      roadmap: {
        url: 'https://elzero.org/roadmap',
        sourceName: 'Roadmap page',
        retrievedOn: '2026-12-01',
        attributionNote: null,
      },
      snapshot: {
        snapshotOn: '2026-12-01',
        courseCount: 8,
        lessonCount: 437,
        assignmentCount: 326,
      },
      rights: { status: 'unknown' as const, attribution: null, note: null },
    },
    reviewed: options.reviewed ?? false,
    incompleteCourses: [],
    baselineIncompleteCourses: [],
    changes: [],
    events: options.events ?? [imported],
  };
}
const catalogOf = (roles: Roles) => ({
  roles,
  versions: [
    { id: draftId, label: testLabel, trackKey, status: 'draft' },
    {
      id: publishedId,
      label: 'Autumn baseline',
      trackKey,
      status: 'published',
    },
  ],
});
const meOf = (roles: Roles) => ({
  roles: { admin: false, reviewer: false, moderator: false, ...roles },
});

type Copy = Record<string, unknown> & {
  status: Record<Status, string>;
  events: Record<string, string>;
  errors: Record<string, string>;
};
async function copy(locale: Locale): Promise<Copy> {
  const { adminCopy } = await load('./admin/copy');
  assert.ok(adminCopy, 'adminCopy');
  return (adminCopy as Record<Locale, Copy>)[locale];
}
const text = (t: Copy, key: string) => {
  const value = t[key];
  assert.equal(typeof value, 'string', `copy.${key}`);
  return value as string;
};

// --- Fetch stub --------------------------------------------------------------

type Call = {
  url: string;
  method: string;
  body: string | null;
  headers: Record<string, string>;
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const realFetch = globalThis.fetch;
async function withFetch<T>(
  respond: (call: Call) => Response,
  run: () => Promise<T>,
) {
  const calls: Call[] = [];
  globalThis.fetch = (async (url: string | URL, init: RequestInit = {}) => {
    const headers: Record<string, string> = {};
    new Headers(init.headers).forEach((value, name) => {
      headers[name] = value;
    });
    const call = {
      url: String(url),
      method: (init.method ?? 'GET').toUpperCase(),
      body: typeof init.body === 'string' ? init.body : null,
      headers,
    };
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
  }
}

/** /admin?draft=<id> as a whole page. */
async function renderDetail(
  locale: Locale,
  detail: ReturnType<typeof detailOf>,
) {
  state.locale = locale;
  const { result } = await withFetch(
    (call) => {
      const path = new URL(call.url).pathname;
      if (path === '/v1/admin/content-versions')
        return json(200, catalogOf(detail.roles));
      if (path === `/v1/admin/content-versions/${draftId}`)
        return json(200, detail);
      if (path === '/v1/admin/me') return json(200, meOf(detail.roles));
      return json(404, { code: 'not_found' });
    },
    async () => {
      const mod = await load('./admin/page');
      const element = await (mod.default as (p: unknown) => Promise<ReactNode>)(
        { searchParams: Promise.resolve({ draft: draftId }) },
      );
      return wrap(await expand(element));
    },
  );
  return result;
}
const publishedDetail = (roles: Roles = both) =>
  detailOf({
    roles,
    status: 'published',
    reviewed: true,
    events: [imported, reviewed, published],
  });

function assertConfirm(form: Form, label: string, what: string) {
  const boxes = form.inputs.filter((tag) => /\sname="confirmed"/.test(tag));
  assert.equal(boxes.length, 1, `${what}: one confirmed checkbox`);
  for (const part of [/\stype="checkbox"/, /\svalue="yes"/, /\srequired\b/])
    assert.match(boxes[0]!, part, `${what}: ${part}`);
  const wrapping = form.labels.filter((l) => /name="confirmed"/.test(l.inner));
  assert.equal(wrapping.length, 1, `${what}: the checkbox sits in a label`);
  assert.equal(wrapping[0]!.text, label, `${what}: the confirmation text`);
  const submit = form.buttons.filter((b) => attr(b.attrs, 'type') === 'submit');
  assert.equal(submit.length, 1, `${what}: one submit button`);
  assert.doesNotMatch(form.inner, /\sstyle="/, `${what}: no inline style`);
  for (const m of form.inner.matchAll(/\stabindex="(-?\d+)"/gi))
    assert.ok(Number(m[1]) <= 0, `${what}: tabindex ${m[1]}`);
}

// --- A17: withdraw -------------------------------------------------------------

test('A17: a publisher sees the withdraw form on a published version: warning, required confirmation and button, in both languages', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    for (const roles of [both, publisherOnly]) {
      const html = await renderDetail(locale, publishedDetail(roles));
      const found = formWithButton(html, text(t, 'withdraw'));
      assert.equal(found.length, 1, `${locale}: one withdraw form`);
      const form = found[0]!;
      assertConfirm(form, text(t, 'confirmWithdraw'), `${locale} withdraw`);
      assert.ok(
        textOf(html).includes(text(t, 'withdrawNote')),
        `${locale}: the warning`,
      );
      assert.equal(
        formWithButton(html, text(t, 'discard')).length,
        0,
        `${locale}: no discard form on a published version`,
      );
    }
  }
});

test('A17: the withdraw form is not shown without the publisher grant, nor for a draft or an archived version', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const cases: [string, ReturnType<typeof detailOf>][] = [
      ['editor only, published', publishedDetail(editorOnly)],
      ['draft', detailOf({ roles: both })],
      [
        'reviewed draft',
        detailOf({ roles: both, reviewed: true, events: [imported, reviewed] }),
      ],
      [
        'archived by a replacement',
        detailOf({
          roles: both,
          status: 'archived',
          reviewed: true,
          events: [imported, reviewed, published],
        }),
      ],
      [
        'withdrawn',
        detailOf({
          roles: both,
          status: 'archived',
          reviewed: true,
          events: [imported, reviewed, published, withdrawn],
        }),
      ],
    ];
    for (const [name, detail] of cases) {
      const html = await renderDetail(locale, detail);
      assert.equal(
        formWithButton(html, text(t, 'withdraw')).length,
        0,
        `${locale} ${name}: no withdraw form`,
      );
      assert.ok(
        !textOf(html).includes(text(t, 'confirmWithdraw')),
        `${locale} ${name}: no withdraw confirmation`,
      );
    }
  }
});

test('A17/D4: a withdrawn version shows the archived badge, the withdrawn line and the withdraw event; one archived by a replacement shows no withdrawn line', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const html = await renderDetail(
      locale,
      detailOf({
        status: 'archived',
        reviewed: true,
        events: [imported, reviewed, published, withdrawn],
      }),
    );
    const page = textOf(html);
    assert.ok(page.includes(t.status.archived), `${locale}: archived badge`);
    assert.ok(page.includes(text(t, 'withdrawnNote')), `${locale}: the line`);
    assert.equal(
      page.split(text(t, 'withdrawnNote')).length - 1,
      1,
      `${locale}: one withdrawn line`,
    );
    assert.ok(page.includes(t.events.withdraw), `${locale}: the audit entry`);
    const replaced = textOf(
      await renderDetail(
        locale,
        detailOf({
          status: 'archived',
          reviewed: true,
          events: [imported, reviewed, published],
        }),
      ),
    );
    assert.ok(
      !replaced.includes(text(t, 'withdrawnNote')),
      `${locale}: no withdrawn line when replaced`,
    );
  }
});

// --- A18: discard --------------------------------------------------------------

test('A18: an editor sees the discard form on a draft, below the review or publish decision, with a required confirmation', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const cases: [string, ReturnType<typeof detailOf>, string][] = [
      ['not reviewed, editor', detailOf({ roles: editorOnly }), 'review'],
      ['not reviewed, both', detailOf({ roles: both }), 'review'],
      [
        'reviewed, both',
        detailOf({ roles: both, reviewed: true, events: [imported, reviewed] }),
        'publish',
      ],
    ];
    for (const [name, detail, decision] of cases) {
      const html = await renderDetail(locale, detail);
      const found = formWithButton(html, text(t, 'discard'));
      assert.equal(found.length, 1, `${locale} ${name}: one discard form`);
      assertConfirm(found[0]!, text(t, 'confirmDiscard'), `${locale} ${name}`);
      const decisionForm = formWithButton(html, text(t, decision));
      assert.equal(decisionForm.length, 1, `${locale} ${name}: ${decision}`);
      assert.ok(
        found[0]!.at > decisionForm[0]!.at,
        `${locale} ${name}: below the ${decision} form`,
      );
    }
  }
});

test('A18: the discard form is not shown without the editor grant or for a non-draft', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const cases: [string, ReturnType<typeof detailOf>][] = [
      ['publisher only, draft', detailOf({ roles: publisherOnly })],
      [
        'publisher only, reviewed draft',
        detailOf({
          roles: publisherOnly,
          reviewed: true,
          events: [imported, reviewed],
        }),
      ],
      ['published', publishedDetail(both)],
      [
        'archived',
        detailOf({
          status: 'archived',
          reviewed: true,
          events: [imported, reviewed, published],
        }),
      ],
    ];
    for (const [name, detail] of cases) {
      const html = await renderDetail(locale, detail);
      assert.equal(
        formWithButton(html, text(t, 'discard')).length,
        0,
        `${locale} ${name}: no discard form`,
      );
      assert.ok(
        !textOf(html).includes(text(t, 'confirmDiscard')),
        `${locale} ${name}: no discard confirmation`,
      );
    }
  }
});

test('A17/A18/A19: page.tsx binds removeContent for withdraw and discard with the version id, keyed forms, and keeps the label in <bdi>', () => {
  const src = read('./admin/page.tsx');
  assert.match(
    src,
    /import \{[^}]*\bremoveContent\b[^}]*\} from '\.\/actions'/,
  );
  for (const action of ['withdraw', 'discard'])
    assert.match(
      src,
      new RegExp(
        `removeContent\\.bind\\(\\s*null,\\s*'${action}',\\s*draft\\.id,?\\s*\\)`,
      ),
      action,
    );
  assert.equal((src.match(/removeContent\.bind\(/g) ?? []).length, 2);
  for (const key of [
    't.withdraw',
    't.confirmWithdraw',
    't.withdrawNote',
    't.withdrawnNote',
    't.discard',
    't.confirmDiscard',
  ])
    assert.ok(src.includes(`{${key}}`) || src.includes(`=${key}`), key);
  assert.match(src, /<bdi>\{draft\.label\}<\/bdi>/);
  assert.match(src, /<bdi dir="ltr">\{event\.actor\}<\/bdi>/);
  assert.doesNotMatch(src, /style=\{|#[0-9a-f]{3,8}\b/i);
});

// --- A19: server actions and the API client ------------------------------------

type Remove = (
  action: unknown,
  id: unknown,
  previous: unknown,
  form: FormData,
) => Promise<unknown>;
const confirmed = () => {
  const form = new FormData();
  form.set('confirmed', 'yes');
  return form;
};
const okEvent = (action: 'withdraw' | 'discard') => ({
  action,
  actor: publisherActor,
  at: '2026-12-22T12:00:00.000+00:00',
  baselineId: action === 'withdraw' ? draftId : null,
  baselineRevision: newRevision,
});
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

test('A19: removeContentVersion posts {} with the bearer to /:id/withdraw or /:id/discard and parses the event', async () => {
  const remove = await exported<
    (id: string, action: 'withdraw' | 'discard') => Promise<unknown>
  >('./api-client', 'removeContentVersion');
  for (const action of ['withdraw', 'discard'] as const) {
    const { result, calls } = await withFetch(
      () => json(200, okEvent(action)),
      () => remove(draftId, action),
    );
    assert.deepEqual(result, { ok: true, data: okEvent(action) });
    assert.equal(calls.length, 1);
    const call = calls[0]!;
    assert.equal(call.method, 'POST');
    assert.equal(
      call.url,
      `http://api.test/v1/admin/content-versions/${draftId}/${action}`,
    );
    assert.equal(call.body, '{}');
    assert.equal(call.headers['content-type'], 'application/json');
    assert.equal(call.headers.authorization, `Bearer ${sessionValue}`);
    const bad = await withFetch(
      () => json(200, { ...okEvent(action), action: 'delete' }),
      () => remove(draftId, action),
    );
    assert.deepEqual(bad.result, { ok: false, error: 'failed' });
  }
});

test('A19: removeContent validates the action, the id and the confirmation before any request', async () => {
  const removeContent = await exported<Remove>(
    './admin/actions',
    'removeContent',
  );
  const cases: [unknown, unknown, FormData, string][] = [
    ['withdraw', draftId, new FormData(), 'no confirmation'],
    ['discard', draftId, new FormData(), 'no confirmation'],
    [
      'withdraw',
      draftId,
      (() => {
        const form = new FormData();
        form.set('confirmed', 'on');
        return form;
      })(),
      'confirmed is not yes',
    ],
    ['withdraw', 'not-a-uuid', confirmed(), 'bad id'],
    ['discard', '', confirmed(), 'empty id'],
    ['publish', draftId, confirmed(), 'another action'],
    ['review', draftId, confirmed(), 'another action'],
    ['delete', draftId, confirmed(), 'unknown action'],
  ];
  for (const [action, id, form, why] of cases) {
    revalidated.length = 0;
    const { result, calls } = await withFetch(
      () => json(200, okEvent('withdraw')),
      () => removeContent(action, id, null, form),
    );
    assert.equal(result, 'invalid', why);
    assert.equal(calls.length, 0, `${why}: no request`);
    assert.deepEqual(revalidated, [], `${why}: nothing revalidated`);
  }
});

test('A19: a withdraw revalidates /admin and answers saved; a discard revalidates /admin and redirects there', async () => {
  const removeContent = await exported<Remove>(
    './admin/actions',
    'removeContent',
  );
  revalidated.length = 0;
  const done = await withFetch(
    () => json(200, okEvent('withdraw')),
    () => removeContent('withdraw', draftId, null, confirmed()),
  );
  assert.equal(done.result, 'saved');
  assert.deepEqual(
    done.calls.map((c) => `${c.method} ${new URL(c.url).pathname} ${c.body}`),
    [`POST /v1/admin/content-versions/${draftId}/withdraw {}`],
  );
  assert.deepEqual(revalidated, ['/admin']);

  revalidated.length = 0;
  const calls: Call[] = [];
  const href = await redirectOf(async () => {
    const out = await withFetch(
      (call) => {
        calls.push(call);
        return json(200, okEvent('discard'));
      },
      () => removeContent('discard', draftId, null, confirmed()),
    );
    return out.result;
  });
  assert.equal(href, '/admin');
  assert.deepEqual(
    calls.map((c) => `${c.method} ${new URL(c.url).pathname} ${c.body}`),
    [`POST /v1/admin/content-versions/${draftId}/discard {}`],
  );
  assert.deepEqual(revalidated, ['/admin']);
});

test('A19: API errors map through the AdminError keys, with nothing revalidated', async () => {
  const removeContent = await exported<Remove>(
    './admin/actions',
    'removeContent',
  );
  const t = await copy('en');
  for (const action of ['withdraw', 'discard'] as const) {
    for (const [status, error] of [
      [400, 'invalid'],
      [401, 'unauthenticated'],
      [403, 'denied'],
      [404, 'missing'],
      [409, 'conflict'],
      [413, 'tooLarge'],
      [500, 'failed'],
      [503, 'failed'],
    ] as [number, string][]) {
      revalidated.length = 0;
      const { result } = await withFetch(
        () => json(status, { code: 'error' }),
        () => removeContent(action, draftId, null, confirmed()),
      );
      assert.equal(result, error, `${action} ${status}`);
      assert.ok(t.errors[error], `copy.errors.${error}`);
      assert.deepEqual(revalidated, [], `${action} ${status}`);
    }
    state.signedIn = false;
    try {
      const { result, calls } = await withFetch(
        () => json(200, okEvent(action)),
        () => removeContent(action, draftId, null, confirmed()),
      );
      assert.equal(result, 'unauthenticated');
      assert.equal(calls.length, 0);
    } finally {
      state.signedIn = true;
    }
  }
});

test('A19: actions.ts validates with contentAdminTargetSchema and calls removeContentVersion', () => {
  const src = read('./admin/actions.ts');
  assert.match(src, /^'use server';/);
  assert.match(
    src,
    /export async function removeContent\(\s*action[^,]*,\s*id[^,]*,\s*_previous[^,]*,\s*form[^)]*\)/,
  );
  assert.match(src, /contentAdminTargetSchema\.safeParse\(/);
  assert.match(src, /removeContentVersion\(/);
  assert.match(src, /form\.get\('confirmed'\) !== 'yes'/);
  assert.equal(
    (src.match(/revalidatePath\('\/admin'\)/g) ?? []).length >= 2,
    true,
    'revalidatePath(/admin) for both outcomes',
  );
});

// --- A20: copy -----------------------------------------------------------------

const newKeys = [
  'withdraw',
  'confirmWithdraw',
  'withdrawNote',
  'withdrawnNote',
  'discard',
  'confirmDiscard',
];
const canon = (value: unknown): unknown =>
  value && typeof value === 'object'
    ? Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((k) => [k, canon((value as Record<string, unknown>)[k])]),
      )
    : value;
const keysOf = (value: unknown, prefix = ''): string[] =>
  value && typeof value === 'object'
    ? Object.entries(value).flatMap(([k, v]) => keysOf(v, `${prefix}${k}.`))
    : [prefix.slice(0, -1)];
const arabicOnly = (value: string, what: string) => {
  assert.match(value, /[؀-ۿ]/, `${what}: Arabic`);
  assert.doesNotMatch(value, /[A-Za-z]/, `${what}: no Latin letters`);
};
const noDeletionClaim = (locale: Locale, value: string, what: string) => {
  if (locale === 'en')
    assert.doesNotMatch(
      value.replace(/nothing is deleted/gi, ''),
      /delet|eras|permanent|destroy/i,
      what,
    );
  else
    assert.doesNotMatch(
      value.replace(/[\u064B-\u0652]/g, '').replace(/(لن|لا)\s+(ي|ت)حذف/g, ''),
      /حذف|مسح|نهائي|إتلاف/,
      what,
    );
};

test('A20: adminCopy gains the withdraw and discard keys and events in both languages, with the same keys', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    for (const key of newKeys) {
      const value = text(t, key);
      assert.ok(value.trim().length > 0, `${locale} ${key}`);
      if (locale === 'ar') arabicOnly(value, `ar ${key}`);
      noDeletionClaim(locale, value, `${locale} ${key}`);
    }
    for (const action of ['withdraw', 'discard']) {
      assert.equal(typeof t.events[action], 'string', `${locale} events`);
      if (locale === 'ar') arabicOnly(t.events[action]!, `ar events.${action}`);
      noDeletionClaim(locale, t.events[action]!, `${locale} events.${action}`);
    }
    assert.notEqual(text(t, 'withdraw'), text(t, 'discard'));
    assert.notEqual(t.events.withdraw, t.events.discard);
  }
  assert.deepEqual(
    keysOf(await copy('ar')).sort(),
    keysOf(await copy('en')).sort(),
  );
});

test('A20/D4: the withdraw copy says learners see no content until another version is published and that progress and notes are kept', async () => {
  const en = await copy('en');
  assert.match(text(en, 'confirmWithdraw'), /no content/i);
  assert.match(text(en, 'confirmWithdraw'), /until/i);
  assert.match(text(en, 'confirmWithdraw'), /publish/i);
  assert.match(text(en, 'withdrawNote'), /nothing is deleted/i);
  assert.match(text(en, 'withdrawNote'), /progress/i);
  assert.match(text(en, 'withdrawNote'), /notes/i);
  assert.match(text(en, 'withdrawnNote'), /withdrawn/i);
  const ar = await copy('ar');
  assert.match(text(ar, 'confirmWithdraw'), /حتى/);
  assert.match(text(ar, 'withdrawNote'), /تقدم/);
  assert.match(text(ar, 'withdrawNote'), /ملاحظات/);
});

test('A20: every existing adminCopy value is unchanged (additive only)', async () => {
  const { adminCopy } = await load('./admin/copy');
  const before = JSON.parse(JSON.stringify(adminCopy)) as Record<
    Locale,
    Record<string, unknown> & { events: Record<string, unknown> }
  >;
  for (const locale of locales) {
    delete before[locale].eyebrow;
    for (const key of newKeys) delete before[locale][key];
    delete before[locale].events.withdraw;
    delete before[locale].events.discard;
  }
  // The admin-restyle.test.ts AC24 hash: adminCopy without eyebrow.
  assert.equal(
    sha(JSON.stringify(canon(before))),
    adminUnpublish.adminCopyWithoutEyebrow,
  );
});

test('A20: roles-copy actions gain content.withdraw and content.discard in both languages; every other value is unchanged', async () => {
  const { adminRolesCopy } = await load('./admin/roles-copy');
  assert.ok(adminRolesCopy, 'adminRolesCopy');
  const all = JSON.parse(JSON.stringify(adminRolesCopy)) as Record<
    Locale,
    { actions: Record<string, unknown> }
  >;
  for (const locale of locales) {
    for (const action of ['content.withdraw', 'content.discard']) {
      const value = all[locale].actions[action];
      assert.equal(typeof value, 'string', `${locale} ${action}`);
      if (locale === 'ar') arabicOnly(String(value), `ar ${action}`);
      noDeletionClaim(locale, String(value), `${locale} ${action}`);
      delete all[locale].actions[action];
    }
    assert.notEqual(
      (adminRolesCopy as typeof all)[locale].actions['content.withdraw'],
      (adminRolesCopy as typeof all)[locale].actions['content.discard'],
    );
  }
  // The canonical JSON of adminRolesCopy on main (6de74c2).
  assert.equal(sha(JSON.stringify(canon(all))), adminUnpublish.adminRolesCopy);
});

// --- A21: accessibility and boundaries -------------------------------------------

const hidden = /[\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/u;

test('A21: the forms render in RTL and LTR with labelled controls, no hidden characters and the label in <bdi>', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    for (const [detail, button] of [
      [publishedDetail(both), 'withdraw'],
      [detailOf({ roles: both }), 'discard'],
    ] as [ReturnType<typeof detailOf>, string][]) {
      const html = await renderDetail(locale, detail);
      const form = formWithButton(html, text(t, button))[0];
      assert.ok(form, `${locale} ${button} form`);
      assert.equal(
        [...form.inner].findIndex((ch) => hidden.test(ch)),
        -1,
      );
      for (const input of form.inputs)
        assert.ok(
          form.labels.some((l) => l.inner.includes(input)) ||
            /type="hidden"/.test(input),
          `${locale} ${button}: every input is labelled`,
        );
      assert.ok(html.includes(`<bdi>${testLabel}</bdi>`), `${locale} label`);
    }
  }
});

test('A21: page.tsx, actions.ts and copy.ts add no import, inline style, hex colour, console, storage or direct fetch', () => {
  for (const path of ['./admin/page.tsx', './admin/actions.ts']) {
    const src = read(path);
    assert.doesNotMatch(
      src,
      /console\.|localStorage|sessionStorage|\bfetch\(|style=\{/,
      path,
    );
    assert.doesNotMatch(src, /#[0-9a-f]{3,8}\b/i, `${path}: no hex colour`);
    // 183d: the admin page also imports ./admin-waking.
    for (const m of src.matchAll(/from '([^']+)'/g))
      assert.match(
        m[1]!,
        /^(@elzero\/(ui|shared)|react|next\/(link|cache|navigation)|\.\.\/(api-client|server-preferences|preferences)|\.\/(action-form|admin-nav|actions|import-form|copy|admin-waking))$/,
        `${path}: ${m[1]}`,
      );
  }
  for (const path of [
    './admin/page.tsx',
    './admin/actions.ts',
    './admin/copy.ts',
    './admin/roles-copy.ts',
  ]) {
    const at = [...read(path)].findIndex((ch) => hidden.test(ch));
    assert.equal(at, -1, `${path}: hidden character at ${at}`);
  }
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
