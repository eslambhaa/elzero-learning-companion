import { test } from 'node:test';
import assert from 'node:assert/strict';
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
import {
  moderationHoldsResponseSchema,
  moderationQueueResponseSchema,
} from '@elzero/shared';

// #124 Part B: /admin/moderation and its tab (spec .abdy/jobs/124/spec.md,
// A21 and A25). The database decides who moderates (the moderator role;
// admin alone is not enough); the page only hides what the API refuses.
// Contract (beyond the spec text):
// - api-client.ts: getModerationQueue(offset = 0) (limit 20),
//   moderateReport(reportId, action, reason), getModerationHolds(),
//   restoreEntry(entryId, reason), liftSuspension(alias, reason). Errors are
//   ModerationError: unauthenticated, moderation_forbidden, moderation_self,
//   moderation_not_found, moderation_resolved, moderation_not_applicable,
//   invalid_request, rate_limited, unavailable. A non-uuid id is
//   moderation_not_found with no request.
// - admin/moderation/actions.ts: moderateAction(reportId, action, reason),
//   restoreEntryAction(entryId, reason), liftSuspensionAction(alias,
//   reason); each answers null on success or an error key, and checks the
//   body with the shared schemas first (invalid_request, no request). They
//   sit with their page, as reviews/actions.ts and rewards/actions.ts do.
// - admin/moderation-copy.ts exports adminModerationCopy.en / .ar with
//   `reasons` (the five report reasons), `errors` (every ModerationError) and
//   `effects` (remove, suspend); same keys in both languages.
// - admin/moderation/moderation-view.tsx exports ModerationView({ locale,
//   queue, holds, offset, actions }) (queue and holds: the GET bodies, or
//   null when that read failed) and ModerationConfirm({ locale, kind, step,
//   reason, invalid, busy, error, onReason, onCancel, onNext, onBack,
//   onConfirm }), the inline confirm of one action: kind dismiss, hide,
//   remove, suspend, restore or lift; step 'reason' or 'effect'.
// - admin/moderation/refusal.tsx exports ModerationRefusal({ locale, error,
//   next }), the existing admin refusal markup (p.alert role=alert, a
//   sign-in link back or a reload link).
// - Paging is a plain link: /admin/moderation?offset=<n>.
// Interactive facts (refresh, steps) are read from the source too: there is
// no DOM library here.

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
const jar = new Map<string, string>();
const nextHeaders = requireHere.resolve('next/headers');
requireHere.cache[nextHeaders] = {
  id: nextHeaders,
  filename: nextHeaders,
  loaded: true,
  exports: {
    cookies: async () => ({
      get: (name: string) =>
        jar.has(name) ? { name, value: jar.get(name)! } : undefined,
      set: () => undefined,
    }),
    headers: async () => new Headers(),
  },
} as never;
type Locale = 'en' | 'ar';
const locales = ['en', 'ar'] as const;
const setLocale = (locale: Locale) => {
  jar.clear();
  jar.set('elzero-locale', locale);
};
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
const actions = new Proxy(
  {},
  { get: (_target, name) => (name === 'then' ? undefined : async () => null) },
);
const clean = (html: string) =>
  html
    .replace(/<!-- -->/g, '')
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
const textOf = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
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
const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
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
const classRe = (name: string) =>
  new RegExp(
    `<[a-zA-Z][\\w-]*\\b[^>]*\\bclass="(?:[^"]*\\s)?${escapeRe(name)}(?:\\s[^"]*)?"`,
    'gi',
  );
function byClass(html: string, name: string): string {
  const match = classRe(name).exec(html);
  assert.ok(match, `no .${name}`);
  return outer(html, match.index);
}
const allByClass = (html: string, name: string) =>
  [...html.matchAll(classRe(name))].map((m) => outer(html, m.index));
const countClass = (html: string, name: string) =>
  [...html.matchAll(classRe(name))].length;
const attr = (attrs: string, name: string) =>
  attrs.match(new RegExp(`\\s${escapeRe(name)}="([^"]*)"`, 'i'))?.[1];
const buttons = (html: string) =>
  [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)].map((m) => ({
    attrs: m[1]!,
    label: attr(m[1]!, 'aria-label'),
    text: textOf(m[2]!),
  }));
const links = (html: string) =>
  [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)].map((m) => ({
    attrs: m[1]!,
    href: attr(m[1]!, 'href'),
    text: textOf(m[2]!),
  }));
const uuidRe = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const n = (value: number, locale: Locale) =>
  new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en').format(value);

// --- Fixtures ----------------------------------------------------------------

const ids = {
  memberReport: '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
  entryReport: '1b2c3d4e-5f6a-4b7c-8d8e-0f1a2b3c4d5e',
  goneReport: '2c3d4e5f-6a7b-4c8d-9e9f-1a2b3c4d5e6f',
  entry: '3d4e5f6a-7b8c-4d9e-8f0a-2b3c4d5e6f7a',
  goneEntry: '4e5f6a7b-8c9d-4e0f-9a1b-3c4d5e6f7a8b',
  heldEntry: '5f6a7b8c-9d0e-4f1a-8b2c-4d5e6f7a8b9c',
};
const queueBody = moderationQueueResponseSchema.parse({
  items: [
    {
      reportId: ids.memberReport,
      createdAt: '2026-12-15T09:00:00.000Z',
      target: 'member',
      reason: 'harassment',
      details: 'Line one\nLine two <b>not bold</b>',
      reportedAlias: 'old_name',
      currentAlias: 'new_name',
      entry: null,
      openReports: 3,
      memberSuspended: false,
    },
    {
      reportId: ids.entryReport,
      createdAt: '2026-12-16T09:00:00.000Z',
      target: 'showcase_entry',
      reason: 'spam',
      details: null,
      reportedAlias: 'maker_one',
      currentAlias: 'maker_one',
      entry: {
        id: ids.entry,
        title: { ar: 'مشروع المتجر', en: 'Store project' },
        url: 'https://github.com/maker-one/store',
        state: 'visible',
      },
      openReports: 1,
      memberSuspended: false,
    },
    {
      reportId: ids.goneReport,
      createdAt: '2026-12-17T09:00:00.000Z',
      target: 'showcase_entry',
      reason: 'inappropriate',
      details: 'Gone already',
      reportedAlias: 'held_one',
      currentAlias: null,
      entry: {
        id: ids.goneEntry,
        title: { ar: null, en: 'Games project' },
        url: null,
        state: 'gone',
      },
      openReports: 2,
      memberSuspended: true,
    },
  ],
  hasMore: true,
});
const holdsBody = moderationHoldsResponseSchema.parse({
  entries: [
    {
      id: ids.heldEntry,
      alias: 'hidden_one',
      title: { ar: 'مشروع مخفي', en: 'Hidden project' },
      since: '2026-12-18T09:00:00.000Z',
    },
  ],
  members: [{ alias: 'paused_one', since: '2026-12-19T09:00:00.000Z' }],
});
type Roles = Record<
  'admin' | 'editor' | 'publisher' | 'reviewer' | 'moderator',
  boolean
>;
const none: Roles = {
  admin: false,
  editor: false,
  publisher: false,
  reviewer: false,
  moderator: false,
};

type Copy = Record<string, unknown> & {
  title: string;
  reasons: Record<string, string>;
  errors: Record<string, string>;
  effects: Record<string, string>;
};
async function copy(locale: Locale): Promise<Copy> {
  const { adminModerationCopy } = await load('./admin/moderation-copy');
  assert.ok(adminModerationCopy, 'adminModerationCopy');
  return (adminModerationCopy as Record<Locale, Copy>)[locale];
}
const keysOf = (value: unknown, prefix = ''): string[] =>
  value && typeof value === 'object'
    ? Object.entries(value).flatMap(([k, v]) => keysOf(v, `${prefix}${k}.`))
    : [prefix.slice(0, -1)];
const at = (value: unknown, path: string): unknown =>
  path
    .split('.')
    .reduce<unknown>(
      (v, k) =>
        v && typeof v === 'object'
          ? (v as Record<string, unknown>)[k]
          : undefined,
      value,
    );
// The string at a key path of the copy, in a language.
async function c(locale: Locale, path: string) {
  const value = at(await copy(locale), path);
  assert.equal(typeof value, 'string', `copy ${path}`);
  return value as string;
}
const spec = {
  en: {
    tab: 'Moderation',
    removeEffect: 'The learner cannot share this project again.',
    suspendEffect:
      'The member is hidden from the whole community until lifted.',
    resolved: 'This report was already handled.',
  },
  ar: {
    tab: 'الإشراف',
    removeEffect: 'لا يمكن للمتعلم نشر هذا المشروع مرة أخرى.',
    suspendEffect: 'يُخفى العضو من المجتمع كله حتى يُرفع الإيقاف.',
    resolved: 'تمت معالجة هذا البلاغ بالفعل.',
  },
} as const;

async function nav(roles: Roles, current: string, locale: Locale = 'en') {
  const AdminNav = await exported<React.FC<Record<string, unknown>>>(
    './admin/admin-nav',
    'AdminNav',
  );
  return wrap(createElement(AdminNav, { locale, roles, current }));
}
async function view(
  locale: Locale,
  queue: unknown = queueBody,
  holds: unknown = holdsBody,
  offset = 0,
) {
  const View = await exported<React.FC<Record<string, unknown>>>(
    './admin/moderation/moderation-view',
    'ModerationView',
  );
  return wrap(createElement(View, { locale, queue, holds, offset, actions }));
}
async function confirmPanel(
  locale: Locale,
  kind: string,
  step: 'reason' | 'effect',
  extra: Record<string, unknown> = {},
) {
  const Confirm = await exported<React.FC<Record<string, unknown>>>(
    './admin/moderation/moderation-view',
    'ModerationConfirm',
  );
  const noop = () => undefined;
  return wrap(
    createElement(Confirm, {
      locale,
      kind,
      step,
      reason: '',
      invalid: false,
      busy: false,
      error: null,
      onReason: noop,
      onCancel: noop,
      onNext: noop,
      onBack: noop,
      onConfirm: noop,
      ...extra,
    }),
  );
}
const items = (html: string) => allByClass(html, 'moderation-item');

// --- Fetch stub --------------------------------------------------------------

type Call = { url: string; method: string; body?: string };
const realFetch = globalThis.fetch;
async function withFetch<T>(
  respond: (call: Call) => Response,
  run: () => Promise<T>,
): Promise<{ result: T; calls: Call[] }> {
  const calls: Call[] = [];
  globalThis.fetch = (async (url: string | URL, init: RequestInit = {}) => {
    const call = {
      url: String(url),
      method: (init.method ?? 'GET').toUpperCase(),
      body: typeof init.body === 'string' ? init.body : undefined,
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
    session.value = sessionValue;
  }
}
const json = (status: number, body: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const empty = (status: number) => new Response(null, { status });
const problem = (status: number, code: string) =>
  json(status, { code, message: 'x', requestId: 'req-1' });
const pathOf = (call: Call) => new URL(call.url).pathname;

type Api = {
  roles?: Roles | null;
  me?: Response;
  queue?: unknown;
  holds?: unknown;
  search?: Record<string, string>;
};
async function renderPage(locale: Locale, api: Api) {
  setLocale(locale);
  return withFetch(
    (call) => {
      const path = pathOf(call);
      if (path === '/v1/admin/me')
        return (
          api.me ??
          json(200, { roles: api.roles ?? { ...none, moderator: true } })
        );
      if (path === '/v1/admin/moderation/queue')
        return api.queue === null
          ? json(503, { code: 'service_unavailable' })
          : api.queue instanceof Response
            ? api.queue
            : json(200, api.queue ?? queueBody);
      if (path === '/v1/admin/moderation/holds')
        return api.holds === null
          ? json(503, { code: 'service_unavailable' })
          : json(200, api.holds ?? holdsBody);
      return json(404, { code: 'not_found' });
    },
    async () => {
      const mod = await load('./admin/moderation/page');
      const element = await (
        mod.default as (props: unknown) => Promise<ReactNode>
      )({ searchParams: Promise.resolve(api.search ?? {}) });
      return wrap(await expand(element));
    },
  );
}

// --- A25: the tab ------------------------------------------------------------

test('A25: a moderator gets the Moderation tab, after the grading queue; nobody else does', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    assert.equal(t.title, spec[locale].tab);
    const html = await nav({ ...none, moderator: true }, 'moderation', locale);
    const tab = links(html).filter((l) => l.href === '/admin/moderation');
    assert.equal(tab.length, 1, `${locale}: one tab`);
    assert.equal(tab[0]!.text, spec[locale].tab);
    assert.match(tab[0]!.attrs, /aria-current="page"/);
  }
  for (const roles of [
    { ...none, admin: true },
    { ...none, editor: true, publisher: true },
    { ...none, reviewer: true },
    { ...none, admin: true, reviewer: true, editor: true },
  ])
    assert.equal(
      links(await nav(roles, 'content')).filter(
        (l) => l.href === '/admin/moderation',
      ).length,
      0,
      JSON.stringify(roles),
    );
  const all = await nav(
    {
      admin: true,
      editor: true,
      publisher: true,
      reviewer: true,
      moderator: true,
    },
    'roles',
  );
  const hrefs = links(all).map((l) => l.href);
  assert.equal(
    hrefs.at(-1),
    '/admin/moderation',
    'last, after the reviews tab',
  );
  assert.equal(hrefs.at(-2), '/admin/reviews');
  assert.doesNotMatch(
    links(all).find((l) => l.href === '/admin/moderation')!.attrs,
    /aria-current/,
  );
  assert.match(read('./admin/admin-nav.tsx'), /\|\s*'moderation'/);
});

// --- A25: the page and its refusal -------------------------------------------

test('A25: the page reads the roles, the queue and the holds in one Promise.all, and takes the queue offset from ?offset=', async () => {
  const page = read('./admin/moderation/page.tsx');
  assert.match(
    page,
    /Promise\.all\(\[\s*getPreferences\(\),\s*getAdminMe\(\),\s*getModerationQueue\(offset\),\s*getModerationHolds\(\),?\s*\]\)/,
  );
  assert.match(page, /me\.ok && me\.data\.roles\.moderator/);
  assert.match(page, /current="moderation"/);
  for (const [value, want] of [
    ['20', '20'],
    ['-1', '0'],
    ['x', '0'],
    ['1.5', '0'],
    ['100001', '0'],
  ]) {
    const { calls } = await renderPage('en', { search: { offset: value } });
    const call = calls.find((c) => pathOf(c) === '/v1/admin/moderation/queue');
    assert.ok(call, 'a queue read');
    assert.equal(new URL(call.url).searchParams.get('offset'), want, value);
    assert.equal(new URL(call.url).searchParams.get('limit'), '20');
  }
});

test('A25: a non-moderator (an admin included) gets the admin refusal; signed out gets a sign-in link back; a failed role read gets a reload link', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    for (const roles of [
      { ...none, admin: true },
      { ...none, reviewer: true },
      none,
    ]) {
      const { result: html } = await renderPage(locale, { roles });
      const alert = byClass(html, 'alert');
      assert.match(alert, /role="alert"/);
      assert.ok(textOf(alert).includes(await c(locale, 'refusal.forbidden')));
      assert.equal(countClass(html, 'moderation-queue'), 0, 'no queue');
      assert.equal(countClass(html, 'moderation-holds'), 0, 'no holds');
      assert.doesNotMatch(html, /old_name|maker_one|hidden_one/);
    }
    assert.match(
      await c(locale, 'refusal.forbidden'),
      locale === 'en' ? /moderator/i : /مشرف/,
    );
    const out = (
      await renderPage(locale, { me: problem(401, 'unauthenticated') })
    ).result;
    const signIn = links(out).find((l) => l.text === str(t.signIn));
    assert.equal(signIn?.href, '/login?next=%2Fadmin%2Fmoderation');
    const failed = (await renderPage(locale, { me: json(503, {}) })).result;
    assert.ok(textOf(failed).includes(await c(locale, 'refusal.unavailable')));
    assert.ok(
      links(failed).some((l) => l.href === '' && l.text === str(t.reload)),
    );
  }
  assert.match(
    read('./admin/moderation/refusal.tsx'),
    /className="alert" role="alert"/,
  );
});
const str = (value: unknown) => {
  assert.equal(typeof value, 'string');
  return value as string;
};

test('A25: a moderator sees the header, the nav, the queue card and the holds card', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const { result: html } = await renderPage(locale, {});
    assert.match(html, new RegExp(`<h1>${escapeRe(t.title)}</h1>`));
    assert.equal(countClass(html, 'admin-subnav'), 1);
    assert.equal(countClass(html, 'moderation-queue'), 1);
    assert.equal(countClass(html, 'moderation-holds'), 1);
    assert.equal(items(html).length, 3);
    assert.equal(countClass(html, 'alert'), 0);
  }
});

test('A25: a failed queue or holds read is an alert inside its own card only; an empty queue and empty holds say so', async () => {
  for (const locale of locales) {
    const failed = await view(locale, null, null);
    assert.ok(
      textOf(byClass(failed, 'moderation-queue')).includes(
        await c(locale, 'queue.unavailable'),
      ),
    );
    assert.ok(
      textOf(byClass(failed, 'moderation-holds')).includes(
        await c(locale, 'holds.unavailable'),
      ),
    );
    assert.equal(countClass(failed, 'alert'), 2);
    const quiet = await view(
      locale,
      { items: [], hasMore: false },
      { entries: [], members: [] },
    );
    for (const key of ['queue.empty', 'holds.noEntries', 'holds.noMembers'])
      assert.ok(textOf(quiet).includes(await c(locale, key)), key);
    assert.equal(items(quiet).length, 0);
  }
});

// --- A25: queue cards --------------------------------------------------------

test('A25: each report card shows the reason, the details as isolated plain text, the alias then and now, the open count and the suspended chip', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const html = await view(locale);
    const [memberItem, entryItem, goneItem] = items(html) as [
      string,
      string,
      string,
    ];
    assert.match(memberItem, /^<li\b/);
    assert.ok(textOf(memberItem).includes(t.reasons.harassment));
    const details = byClass(memberItem, 'moderation-details');
    assert.match(
      details,
      /<bdi>Line one\nLine two &lt;b&gt;not bold&lt;\/b&gt;<\/bdi>/,
    );
    assert.doesNotMatch(memberItem, /<b>not bold<\/b>/, 'never as HTML');
    assert.match(memberItem, /<bdi dir="ltr">@old_name<\/bdi>/);
    assert.match(memberItem, /<bdi dir="ltr">@new_name<\/bdi>/);
    assert.ok(textOf(memberItem).includes(await c(locale, 'queue.now')));
    assert.ok(
      textOf(byClass(memberItem, 'moderation-count')).includes(n(3, locale)),
    );
    assert.ok(
      textOf(byClass(memberItem, 'moderation-count')).includes(
        await c(locale, 'queue.openReports'),
      ),
    );
    assert.equal(countClass(memberItem, 'moderation-chip-suspended'), 0);
    assert.match(
      memberItem,
      /<time\b[^>]*dateTime="2026-12-15T09:00:00.000Z"/i,
    );
    // The same alias then and now shows once; no current alias says so.
    assert.equal((entryItem.match(/@maker_one/g) ?? []).length, 1);
    assert.equal(
      textOf(entryItem).includes(await c(locale, 'queue.now')),
      false,
    );
    assert.ok(textOf(entryItem).includes(await c(locale, 'queue.noDetails')));
    assert.ok(textOf(goneItem).includes(await c(locale, 'queue.noAlias')));
    assert.equal(
      textOf(byClass(goneItem, 'moderation-chip-suspended')),
      await c(locale, 'queue.suspended'),
    );
    assert.ok(
      textOf(memberItem).includes(await c(locale, 'queue.memberTarget')),
    );
    assert.ok(textOf(entryItem).includes(await c(locale, 'queue.entryTarget')));
  }
});

test('A25: an entry report shows the title, the GitHub link and a state chip in words; a gone entry has no link', async () => {
  for (const locale of locales) {
    const html = await view(locale);
    const [, entryItem, goneItem] = items(html) as [string, string, string];
    const entry = byClass(entryItem, 'moderation-entry');
    assert.ok(
      textOf(entry).includes(
        locale === 'ar' ? 'مشروع المتجر' : 'Store project',
      ),
    );
    const link = links(entry)[0];
    assert.equal(link?.href, 'https://github.com/maker-one/store');
    assert.equal(attr(link!.attrs, 'target'), '_blank');
    assert.equal(attr(link!.attrs, 'rel'), 'noopener noreferrer nofollow ugc');
    assert.equal(
      textOf(byClass(entry, 'moderation-chip')),
      await c(locale, 'states.visible'),
    );
    const gone = byClass(goneItem, 'moderation-entry');
    assert.equal(links(gone).length, 0);
    assert.ok(textOf(gone).includes('Games project'));
    assert.equal(
      textOf(byClass(gone, 'moderation-chip')),
      await c(locale, 'states.gone'),
    );
    assert.equal(
      countClass(items(html)[0]!, 'moderation-entry'),
      0,
      'member report',
    );
  }
});

test('A25: actions per card: Hide only for a visible entry, Remove only for an entry report, Suspend unless suspended, Dismiss always', async () => {
  for (const locale of locales) {
    const label = async (key: string) => c(locale, `actions.${key}`);
    const [d, h, r, s] = [
      await label('dismiss'),
      await label('hide'),
      await label('remove'),
      await label('suspend'),
    ];
    const html = await view(locale);
    const [memberItem, entryItem, goneItem] = items(html) as [
      string,
      string,
      string,
    ];
    const texts = (item: string) =>
      buttons(byClass(item, 'moderation-actions')).map((b) => b.text);
    assert.deepEqual(texts(memberItem), [d, s]);
    assert.deepEqual(texts(entryItem), [d, h, r, s]);
    assert.deepEqual(texts(goneItem), [d, r]);
    for (const b of buttons(byClass(entryItem, 'moderation-actions')))
      assert.match(b.label ?? '', /maker_one/, 'labelled with the alias');
  }
});

test('A25: the holds list hidden projects with Restore and suspended members with Lift', async () => {
  for (const locale of locales) {
    const html = await view(locale);
    const holds = byClass(html, 'moderation-holds');
    const rows = allByClass(holds, 'moderation-hold');
    assert.equal(rows.length, 2);
    assert.ok(
      textOf(rows[0]!).includes(
        locale === 'ar' ? 'مشروع مخفي' : 'Hidden project',
      ),
    );
    assert.match(rows[0]!, /<bdi dir="ltr">@hidden_one<\/bdi>/);
    assert.match(rows[0]!, /<time\b[^>]*dateTime="2026-12-18T09:00:00.000Z"/i);
    assert.deepEqual(
      buttons(rows[0]!).map((b) => b.text),
      [await c(locale, 'actions.restore')],
    );
    assert.match(rows[1]!, /<bdi dir="ltr">@paused_one<\/bdi>/);
    assert.deepEqual(
      buttons(rows[1]!).map((b) => b.text),
      [await c(locale, 'actions.lift')],
    );
    assert.match(buttons(rows[1]!)[0]!.label ?? '', /paused_one/);
  }
});

test('A25: the page never shows a reporter, a user id, an entry or report id, or an email', async () => {
  for (const locale of locales) {
    const { result: html } = await renderPage(locale, {});
    assert.doesNotMatch(html, uuidRe);
    assert.doesNotMatch(html, /@[\w.-]+\.\w+/, 'no email');
    assert.doesNotMatch(textOf(html), /reporter|المُبلِّغ|المبلغ:/i);
  }
  for (const path of [
    './admin/moderation/moderation-view.tsx',
    './admin/moderation/page.tsx',
  ])
    assert.doesNotMatch(
      read(path),
      /reporter|userId|user_id|email|dangerouslySetInnerHTML/i,
      path,
    );
});

test('A25: paging links go to the next offset while hasMore, and back to the first page past it', async () => {
  for (const locale of locales) {
    const more = await c(locale, 'queue.more');
    const firstPage = await c(locale, 'queue.first');
    const first = links(await view(locale, queueBody, holdsBody, 0));
    assert.ok(
      first.some(
        (l) => l.href === '/admin/moderation?offset=20' && l.text === more,
      ),
    );
    assert.equal(first.filter((l) => l.href === '/admin/moderation').length, 0);
    const second = links(await view(locale, queueBody, holdsBody, 20));
    assert.ok(second.some((l) => l.href === '/admin/moderation?offset=40'));
    assert.ok(
      second.some(
        (l) => l.href === '/admin/moderation' && l.text === firstPage,
      ),
    );
    const last = links(await view(locale, { ...queueBody, hasMore: false }));
    assert.equal(last.filter((l) => /offset=/.test(l.href ?? '')).length, 0);
  }
});

// --- A25: confirming ---------------------------------------------------------

test('A25: Dismiss, Hide, Restore and Lift confirm in one step: the required reason and the confirm button', async () => {
  for (const locale of locales) {
    for (const kind of ['dismiss', 'hide', 'restore', 'lift']) {
      const html = await confirmPanel(locale, kind, 'reason');
      assert.match(html, /<textarea\b[^>]*name="reason"[^>]*required/);
      assert.deepEqual(
        buttons(html).map((b) => b.text),
        [await c(locale, 'form.cancel'), await c(locale, `confirm.${kind}`)],
      );
      assert.equal(textOf(html).includes(spec[locale].removeEffect), false);
    }
  }
});

test('A25: Remove and Suspend take a second step that states the effect before the final confirm', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    assert.equal(t.effects.remove, spec[locale].removeEffect);
    assert.equal(t.effects.suspend, spec[locale].suspendEffect);
    for (const kind of ['remove', 'suspend'] as const) {
      const first = await confirmPanel(locale, kind, 'reason');
      assert.match(first, /<textarea\b[^>]*name="reason"/);
      assert.deepEqual(
        buttons(first).map((b) => b.text),
        [await c(locale, 'form.cancel'), await c(locale, 'form.next')],
      );
      const second = await confirmPanel(locale, kind, 'effect', {
        reason: 'Spam link',
      });
      assert.ok(textOf(second).includes(t.effects[kind]));
      assert.equal((second.match(/<textarea\b/g) ?? []).length, 0);
      assert.deepEqual(
        buttons(second).map((b) => b.text),
        [await c(locale, 'form.back'), await c(locale, `confirm.${kind}`)],
      );
    }
  }
});

test('A25: the second step cannot be skipped: Continue and the final button are distinct nodes, and focus moves to the announced effect sentence (round 2)', async () => {
  // No DOM library here: the node identity is read from the source keys,
  // the focus target and its description from the markup.
  const src = read('./admin/moderation/moderation-view.tsx');
  for (const key of ['next', 'final', 'cancel', 'back'])
    assert.equal(
      (src.match(new RegExp(`key="${key}"`, 'g')) ?? []).length,
      1,
      `one button keyed ${key}`,
    );
  // The effect step focuses the sentence, never the final button.
  assert.match(src, /if \(effect\) effectRef\.current\?\.focus\(\)/);
  assert.equal(/autoFocus/.test(src), false);
  for (const locale of locales) {
    const t = await copy(locale);
    for (const kind of ['remove', 'suspend'] as const) {
      const second = await confirmPanel(locale, kind, 'effect', {
        reason: 'Spam link',
      });
      const effect = byClass(second, 'moderation-effect');
      const open = effect.match(/^<p\b([^>]*)>/)![1]!;
      assert.equal(attr(open, 'tabindex'), '-1');
      const effectId = attr(open, 'id');
      assert.ok(effectId, 'the effect sentence has an id');
      assert.ok(textOf(effect).includes(t.effects[kind]));
      const final = buttons(second).find(
        (b) => b.text === (t.confirm as Record<string, string>)[kind],
      );
      assert.equal(attr(final!.attrs, 'aria-describedby'), effectId);
      assert.equal(/autofocus/i.test(second), false);
      const first = await confirmPanel(locale, kind, 'reason');
      for (const b of buttons(first))
        assert.equal(attr(b.attrs, 'aria-describedby'), undefined);
    }
  }
});

test('A25: the final button ignores the second click of a double click; a single click and the keyboard (detail 0) still confirm (round 3)', () => {
  // No DOM library here: the guard is read from the final button's handler.
  const src = read('./admin/moderation/moderation-view.tsx');
  const final = src.match(/<Button\s+key="final"([\s\S]*?)>\s*\{busy/)?.[1];
  assert.ok(final, 'the final button');
  assert.equal(/onClick=\{onConfirm\}/.test(final), false);
  const handler = final.match(/onClick=\{\(event\) => \{([\s\S]*?)\}\}/)?.[1];
  assert.ok(handler, 'the final button has its own click handler');
  // Only a click count above one is dropped: 1 (a single click) and 0 (Enter
  // or Space) reach onConfirm.
  assert.match(handler, /if \(event\.detail > 1\) return;\s*onConfirm\(\);/);
  // Continue keeps its plain handler: the guard is on the confirming node.
  assert.match(src, /key="next"[\s\S]*?onClick=\{onNext\}/);
  // The comment no longer claims focus alone stops a double click.
  assert.equal(/a double click or a held Enter/.test(src), false);
});

test('A25: Cancel returns focus to the action button that opened the confirm (round 2)', () => {
  const src = read('./admin/moderation/moderation-view.tsx');
  assert.match(src, /opener\.current = event\.currentTarget;/);
  const cancel = src.match(/const cancel = \(\) => \{([\s\S]*?)\n {2}\};/)?.[1];
  assert.ok(cancel, 'cancel handler');
  assert.match(cancel, /setOpen\(null\)/);
  assert.match(cancel, /opener\.current\?\.focus\(\)/);
});

test('A25: an entry with no title in either language falls back to the word Project in the title and the action labels (round 2)', async () => {
  const untitledQueue = moderationQueueResponseSchema.parse({
    items: [
      {
        ...queueBody.items[1]!,
        entry: { ...queueBody.items[1]!.entry!, title: { ar: null, en: null } },
      },
    ],
    hasMore: false,
  });
  const untitledHolds = moderationHoldsResponseSchema.parse({
    entries: [{ ...holdsBody.entries[0]!, title: { ar: null, en: null } }],
    members: [],
  });
  for (const locale of locales) {
    const word = await c(locale, 'untitled');
    assert.equal(word, locale === 'ar' ? 'مشروع' : 'Project');
    const html = await view(locale, untitledQueue, untitledHolds);
    const [item] = items(html) as [string];
    assert.equal(textOf(byClass(item, 'moderation-entry-title')), word);
    for (const b of buttons(item))
      assert.ok(b.label?.endsWith(`maker_one, ${word}`), b.label);
    const hold = byClass(html, 'moderation-hold');
    assert.equal(textOf(byClass(hold, 'moderation-entry-title')), word);
    assert.ok(buttons(hold)[0]!.label?.endsWith(`hidden_one, ${word}`));
  }
});

test('A25: a confirm shows its error as an alert and marks busy; an invalid reason is flagged on the field', async () => {
  const html = await confirmPanel('en', 'dismiss', 'reason', {
    error: 'moderation_self',
    invalid: true,
    busy: true,
  });
  assert.ok(textOf(html).includes(await c('en', 'errors.moderation_self')));
  assert.match(html, /role="alert"/);
  assert.match(html, /aria-invalid="true"/);
  assert.ok(buttons(html).some((b) => /aria-busy="true"/.test(b.attrs)));
});

test('A25: the view validates the reason with the shared rule, refreshes after a success or a stale report, and says the report was already handled', async () => {
  const src = read('./admin/moderation/moderation-view.tsx');
  assert.match(src, /adminReasonSchema\.safeParse\(/);
  assert.match(src, /router\.refresh\(\)/);
  assert.match(src, /'moderation_resolved'/);
  assert.match(src, /ReasonField/);
  for (const locale of locales)
    assert.equal(
      await c(locale, 'errors.moderation_resolved'),
      spec[locale].resolved,
    );
});

// --- A21: api-client and server actions --------------------------------------

type Fn = (...args: unknown[]) => Promise<unknown>;

test('A21: the moderation reads call their routes and parse the strict bodies', async () => {
  const getQueue = await exported<Fn>('./api-client', 'getModerationQueue');
  const getHolds = await exported<Fn>('./api-client', 'getModerationHolds');
  const { result, calls } = await withFetch(
    (call) =>
      json(200, pathOf(call).endsWith('/queue') ? queueBody : holdsBody),
    async () => [await getQueue(), await getQueue(40), await getHolds()],
  );
  assert.deepEqual(
    calls.map(
      (call) => `${call.method} ${pathOf(call)}${new URL(call.url).search}`,
    ),
    [
      'GET /v1/admin/moderation/queue?limit=20&offset=0',
      'GET /v1/admin/moderation/queue?limit=20&offset=40',
      'GET /v1/admin/moderation/holds',
    ],
  );
  assert.deepEqual(result[0], { ok: true, data: queueBody });
  assert.deepEqual(result[2], { ok: true, data: holdsBody });
  const bad = await withFetch(
    () =>
      json(200, {
        ...holdsBody,
        members: [
          { alias: 'x', since: holdsBody.members[0]!.since, userId: 'u' },
        ],
      }),
    () => getHolds(),
  );
  assert.deepEqual(bad.result, { ok: false, error: 'unavailable' });
});

test('A21: the moderation writes send exactly their bodies; a malformed id makes no request', async () => {
  const moderate = await exported<Fn>('./api-client', 'moderateReport');
  const restore = await exported<Fn>('./api-client', 'restoreEntry');
  const lift = await exported<Fn>('./api-client', 'liftSuspension');
  const { result, calls } = await withFetch(
    (call) =>
      pathOf(call).includes('/reports/')
        ? json(200, { state: 'actioned' })
        : empty(204),
    async () => [
      await moderate(ids.entryReport, 'hide', 'Spam link'),
      await restore(ids.heldEntry, 'Reviewed again'),
      await lift('paused_one', 'Appeal accepted'),
      await moderate('../queue', 'hide', 'Spam link'),
      await restore('nope', 'Reviewed again'),
    ],
  );
  assert.deepEqual(
    calls.map((call) => [
      call.method,
      pathOf(call),
      JSON.parse(call.body ?? 'null'),
    ]),
    [
      [
        'POST',
        `/v1/admin/moderation/reports/${ids.entryReport}`,
        { action: 'hide', reason: 'Spam link' },
      ],
      [
        'POST',
        `/v1/admin/moderation/entries/${ids.heldEntry}/restore`,
        { reason: 'Reviewed again' },
      ],
      [
        'POST',
        '/v1/admin/moderation/suspensions/lift',
        { alias: 'paused_one', reason: 'Appeal accepted' },
      ],
    ],
  );
  assert.deepEqual(result[0], { ok: true, data: { state: 'actioned' } });
  assert.equal((result[1] as { ok: boolean }).ok, true);
  assert.equal((result[2] as { ok: boolean }).ok, true);
  assert.deepEqual(result[3], { ok: false, error: 'moderation_not_found' });
  assert.deepEqual(result[4], { ok: false, error: 'moderation_not_found' });
});

test('A21: every moderation code passes through; 401 is unauthenticated and anything else unavailable', async () => {
  const moderate = await exported<Fn>('./api-client', 'moderateReport');
  for (const [status, code] of [
    [403, 'moderation_forbidden'],
    [403, 'moderation_self'],
    [404, 'moderation_not_found'],
    [409, 'moderation_resolved'],
    [409, 'moderation_not_applicable'],
    [400, 'invalid_request'],
    [429, 'rate_limited'],
  ] as const) {
    const { result } = await withFetch(
      () => problem(status, code),
      () => moderate(ids.entryReport, 'dismiss', 'Not a problem'),
    );
    assert.deepEqual(result, { ok: false, error: code }, code);
  }
  for (const [response, want] of [
    [problem(401, 'unauthenticated'), 'unauthenticated'],
    [problem(503, 'service_unavailable'), 'unavailable'],
    [problem(500, 'internal_error'), 'unavailable'],
  ] as const) {
    const { result } = await withFetch(
      () => response.clone(),
      () => moderate(ids.entryReport, 'dismiss', 'Not a problem'),
    );
    assert.deepEqual(result, { ok: false, error: want });
  }
});

test('A21: the server actions check the action and the reason with the shared schemas before any request, and answer null on success', async () => {
  const moderate = await exported<Fn>(
    './admin/moderation/actions',
    'moderateAction',
  );
  const restore = await exported<Fn>(
    './admin/moderation/actions',
    'restoreEntryAction',
  );
  const lift = await exported<Fn>(
    './admin/moderation/actions',
    'liftSuspensionAction',
  );
  const refused = await withFetch(
    () => empty(204),
    async () => [
      await moderate(ids.entryReport, 'ban', 'Spam link'),
      await moderate(ids.entryReport, 'hide', 'no'),
      await moderate(ids.entryReport, 'hide', 'two\nlines'),
      await restore(ids.heldEntry, ''),
      await lift('Bad Alias!', 'Appeal accepted'),
    ],
  );
  assert.deepEqual(refused.result, Array(5).fill('invalid_request'));
  assert.equal(refused.calls.length, 0);
  const done = await withFetch(
    (call) =>
      pathOf(call).includes('/reports/')
        ? json(200, { state: 'dismissed' })
        : call.url.includes('/lift')
          ? problem(404, 'moderation_not_found')
          : empty(204),
    async () => [
      await moderate(ids.entryReport, 'dismiss', '  Not a problem  '),
      await restore(ids.heldEntry, 'Reviewed again'),
      await lift('paused_one', 'Appeal accepted'),
    ],
  );
  assert.deepEqual(done.result, [null, null, 'moderation_not_found']);
  assert.deepEqual(JSON.parse(done.calls[0]!.body!), {
    action: 'dismiss',
    reason: 'Not a problem',
  });
});

// --- Copy and loading --------------------------------------------------------

test('A25: the copy has the same keys in both languages, every Arabic string is Arabic, and every error and reason has text', async () => {
  const en = await copy('en');
  const ar = await copy('ar');
  assert.deepEqual(keysOf(ar).sort(), keysOf(en).sort());
  for (const key of keysOf(ar)) {
    const value = at(ar, key);
    assert.equal(typeof value, 'string', key);
    assert.match(value as string, /[\u0600-\u06FF]/, `ar ${key}`);
  }
  for (const reason of [
    'harassment',
    'spam',
    'inappropriate',
    'impersonation',
    'other',
  ])
    assert.ok(en.reasons[reason], reason);
  for (const code of [
    'unauthenticated',
    'moderation_forbidden',
    'moderation_self',
    'moderation_not_found',
    'moderation_resolved',
    'moderation_not_applicable',
    'invalid_request',
    'rate_limited',
    'unavailable',
  ])
    assert.ok(en.errors[code], code);
});

test('A25: /admin/moderation has a loading card with the status text', async () => {
  for (const locale of locales) {
    setLocale(locale);
    const mod = await load('./admin/moderation/loading');
    const element = await (mod.default as () => Promise<ReactNode>)();
    const html = wrap(await expand(element));
    assert.match(html, /role="status"/);
    assert.ok(textOf(html).includes(await c(locale, 'loading')));
  }
});
