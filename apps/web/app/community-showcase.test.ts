import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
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
  showcaseListResponseSchema,
  showcaseMineResponseSchema,
} from '@elzero/shared';

// #124 Part B: the project showcase on /community (spec
// .abdy/jobs/124/spec.md, "Part B: web", A21-A24 and A27). Part A's round-2
// states are surfaced in plain words: a hidden project keeps a hold after
// unpublish (409 showcase_on_hold), a removed one is barred even once its
// entry is gone (removed: true), and a suspended learner can always
// unpublish.
// Contract (beyond the spec text):
// - api-client.ts, Community section: getShowcase(offset = 0) (limit 20),
//   getMyShowcase(), publishShowcase(submissionId),
//   unpublishShowcase(entryId), reportShowcaseEntry(entryId, reason,
//   details?); the seven new codes pass through as CommunityError.
// - community/actions.ts: publishShowcaseAction(submissionId),
//   unpublishShowcaseAction(entryId), reportShowcaseAction(entryId, reason,
//   details); the view's action keys are publishShowcase, unpublishShowcase
//   and reportShowcase.
// - CommunityView takes `showcase` (the list, or null when the read failed),
//   `showcaseOffset` and `myShowcase` (the mine list, or null). Left out
//   (undefined), no showcase card shows, so the older renders stay as they
//   were. A failed read is a muted hint inside its own card, as the
//   leaderboard does, never a banner.
// - community/showcase-card.tsx exports ShowcaseCard({ locale, showcase,
//   offset, actions, onOutcome }); community/my-showcase-card.tsx exports
//   MyShowcaseCard({ locale, mine, actions, onOutcome, suspended? }).
// - Copy: communityText[locale].showcase, .myShowcase and .suspended; notices
//   showcasePublished, showcaseUnpublished, showcaseReported; an errors key
//   for every new code.
// - Paging is a plain link: /community?showcase=<offset>#showcase.
// - Suspended: the view shows the messages region and one
//   .community-suspended card with the sentence. When the mine read answers,
//   the card also lists the learner's shared projects, each with only a
//   Remove button, so a suspended learner can still unpublish (owner Q3).
//   The page reads only the status and the mine list for a suspended
//   learner: no leaderboard, friends or showcase.
// Interactive facts (dialogs, refresh) are read from the source, as in
// community-friends.test.ts: there is no DOM library here.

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
    inner: m[2]!,
  }));
const uuidRe = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

// --- Fixtures ----------------------------------------------------------------

const ids = {
  other: '7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
  own: '8b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e',
  subNone: '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f',
  subVisible: '2d3e4f5a-6b7c-4d8e-9f0a-1b2c3d4e5f6a',
  subHidden: '3e4f5a6b-7c8d-4e9f-8a1b-2c3d4e5f6a7b',
  subRemoved: '4f5a6b7c-8d9e-4f0a-9b2c-3d4e5f6a7b8c',
  entryVisible: '5a6b7c8d-9e0f-4a1b-8c3d-4e5f6a7b8c9d',
  entryHidden: '6b7c8d9e-0f1a-4b2c-9d4e-5f6a7b8c9d0e',
};
const listBody = showcaseListResponseSchema.parse({
  items: [
    {
      id: ids.other,
      alias: 'maker_one',
      title: { ar: 'مشروع المتجر', en: 'Store project' },
      url: 'https://github.com/maker-one/store',
      publishedAt: '2026-12-20T10:00:00.000Z',
      mine: false,
    },
    {
      id: ids.own,
      alias: 'me_member',
      title: { ar: null, en: 'Portfolio' },
      url: 'https://github.com/me-member/portfolio/tree/main',
      publishedAt: '2026-12-18T10:00:00.000Z',
      mine: true,
    },
  ],
  hasMore: true,
});
const lastPage = { ...listBody, hasMore: false };
const mineBody = showcaseMineResponseSchema.parse({
  items: [
    {
      submissionId: ids.subNone,
      title: { ar: 'مشروع المدونة', en: 'Blog project' },
      reviewedAt: '2026-12-10T10:00:00.000Z',
      entry: null,
      removed: false,
    },
    {
      submissionId: ids.subVisible,
      title: { ar: 'مشروع المتجر', en: 'Store project' },
      reviewedAt: '2026-12-09T10:00:00.000Z',
      entry: {
        id: ids.entryVisible,
        state: 'visible',
        publishedAt: '2026-12-11T10:00:00.000Z',
      },
      removed: false,
    },
    {
      submissionId: ids.subHidden,
      title: { ar: 'مشروع الألعاب', en: 'Games project' },
      reviewedAt: '2026-12-08T10:00:00.000Z',
      entry: {
        id: ids.entryHidden,
        state: 'hidden',
        publishedAt: '2026-12-12T10:00:00.000Z',
      },
      removed: false,
    },
    {
      submissionId: ids.subRemoved,
      title: { ar: 'مشروع الصور', en: 'Photos project' },
      reviewedAt: '2026-12-07T10:00:00.000Z',
      entry: null,
      removed: true,
    },
  ],
});
const member = { joined: true, alias: 'me_member' };
const invited = { joined: false, invitation_eligible: true as const };
const suspended = { joined: true, alias: 'me_member', suspended: true };
const friends = { friends: [], incoming: [], outgoing: [], blocked: [] };

type Copy = Record<string, unknown> & {
  friends: Record<string, unknown>;
  showcase: Record<string, string>;
  myShowcase: Record<string, string>;
  suspended: string;
  notices: Record<string, string>;
  errors: Record<string, string>;
};
async function copy(locale: Locale): Promise<Copy> {
  const { communityText } = await load('./community/community-text');
  const t = (communityText as Record<Locale, Copy>)[locale];
  assert.ok(t.showcase, `${locale}: communityText.showcase`);
  assert.ok(t.myShowcase, `${locale}: communityText.myShowcase`);
  return t;
}
const str = (value: unknown) => {
  assert.equal(typeof value, 'string', `copy value ${String(value)}`);
  return value as string;
};
const spec = {
  en: {
    title: 'Project showcase',
    lead: 'Projects that passed review, shared by their owners by choice. Only community members see them.',
    open: 'Open on GitHub',
    report: 'Report',
    reported: 'Thanks, the moderators will review it.',
    yours: 'Yours',
    more: 'Show more',
    empty: 'No projects shared yet.',
    publish: 'Share in showcase',
    unpublish: 'Remove from showcase',
    hidden: 'Hidden by a moderator',
    removed: 'Removed by a moderator',
    none: 'When a project passes review you can share it here.',
    suspended: 'A moderator has paused your community access.',
  },
  ar: {
    title: 'معرض المشاريع',
    lead: 'مشاريع اجتازت المراجعة، ينشرها أصحابها باختيارهم. يراها أعضاء المجتمع فقط.',
    open: 'افتح على GitHub',
    report: 'إبلاغ',
    reported: 'شكرًا، وصل البلاغ للمشرفين.',
    yours: 'مشروعك',
    more: 'عرض المزيد',
    empty: 'لا توجد مشاريع منشورة بعد.',
    publish: 'انشر في المعرض',
    unpublish: 'إزالة من المعرض',
    hidden: 'أخفاه مشرف',
    removed: 'أزاله مشرف',
    none: 'عندما يجتاز مشروعك المراجعة يمكنك نشره هنا.',
    suspended: 'تم إيقاف وصولك إلى المجتمع من قبل المشرفين.',
  },
} as const;

async function renderShowcase(locale: Locale, showcase: unknown, offset = 0) {
  const Card = await exported<React.FC<Record<string, unknown>>>(
    './community/showcase-card',
    'ShowcaseCard',
  );
  return wrap(
    createElement(Card, {
      locale,
      showcase,
      offset,
      actions,
      onOutcome: () => undefined,
    }),
  );
}
async function renderMine(locale: Locale, mine: unknown, extra = {}) {
  const Card = await exported<React.FC<Record<string, unknown>>>(
    './community/my-showcase-card',
    'MyShowcaseCard',
  );
  return wrap(
    createElement(Card, {
      locale,
      mine,
      actions,
      onOutcome: () => undefined,
      ...extra,
    }),
  );
}
async function renderView(locale: Locale, props: Record<string, unknown>) {
  const View = await exported<React.FC<Record<string, unknown>>>(
    './community/community-view',
    'CommunityView',
  );
  return wrap(
    createElement(View, {
      locale,
      status: member,
      rows: [],
      actions,
      friends,
      ...props,
    }),
  );
}
const rowsOf = (html: string) => allByClass(html, 'my-showcase-item');
const rowFor = (html: string, title: string) => {
  const row = rowsOf(html).find((r) => textOf(r).includes(title));
  assert.ok(row, `a row for ${title}`);
  return row;
};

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
const down = () => json(503, { code: 'unavailable' });
const pathOf = (call: Call) => new URL(call.url).pathname;
const callsOf = (calls: Call[]) =>
  calls.map((c) => `${c.method} ${pathOf(c)}`).sort();

type Api = {
  status: object;
  showcase?: unknown;
  mine?: Response | unknown;
  search?: Record<string, string>;
};
async function renderPage(locale: Locale, api: Api) {
  setLocale(locale);
  return withFetch(
    (call) => {
      const path = pathOf(call);
      if (path === '/v1/community') return json(200, api.status);
      if (path === '/v1/community/leaderboard') return json(200, { rows: [] });
      if (path === '/v1/community/friends') return json(200, friends);
      if (path === '/v1/community/showcase')
        return api.showcase === null
          ? down()
          : json(200, api.showcase ?? listBody);
      if (path === '/v1/community/showcase/mine')
        return api.mine instanceof Response
          ? api.mine
          : api.mine === null
            ? down()
            : json(200, api.mine ?? mineBody);
      return json(404, { code: 'not_found' });
    },
    async () => {
      const mod = await load('./community/page');
      const element = await (
        mod.default as (props: unknown) => Promise<ReactNode>
      )({ searchParams: Promise.resolve(api.search ?? {}) });
      return wrap(await expand(element));
    },
  );
}

// --- A21: api-client ---------------------------------------------------------

type ClientFn = (...args: unknown[]) => Promise<{
  ok: boolean;
  data?: unknown;
  error?: string;
}>;
async function client(name: string) {
  return exported<ClientFn>('./api-client', name);
}

test('A21: the Community section of api-client gains the five showcase functions', () => {
  const src = read('./api-client.ts');
  const from = src.indexOf('// Community (B033)');
  const to = src.indexOf('// In-app notifications', from);
  assert.ok(from >= 0 && to > from);
  const names = [
    ...src
      .slice(from, to)
      .matchAll(/^export (?:const|async function|function) (\w+)/gm),
  ].map((m) => m[1]);
  for (const name of [
    'getShowcase',
    'getMyShowcase',
    'publishShowcase',
    'unpublishShowcase',
    'reportShowcaseEntry',
  ])
    assert.ok(names.includes(name), name);
  for (const schema of [
    'showcaseListResponseSchema',
    'showcaseMineResponseSchema',
    'showcasePublishResponseSchema',
  ])
    assert.match(src.slice(from, to), new RegExp(`\\b${schema}\\b`), schema);
});

test('A21: the reads call their routes with the session token, and the list pages by 20 from an offset', async () => {
  const getShowcase = await client('getShowcase');
  const getMyShowcase = await client('getMyShowcase');
  const { result, calls } = await withFetch(
    (call) =>
      json(
        200,
        pathOf(call) === '/v1/community/showcase' ? listBody : mineBody,
      ),
    async () => [
      await getShowcase(),
      await getShowcase(40),
      await getMyShowcase(),
    ],
  );
  assert.deepEqual(
    calls.map(
      (c) => `${c.method} ${new URL(c.url).pathname}${new URL(c.url).search}`,
    ),
    [
      'GET /v1/community/showcase?limit=20&offset=0',
      'GET /v1/community/showcase?limit=20&offset=40',
      'GET /v1/community/showcase/mine',
    ],
  );
  assert.deepEqual(result[0], { ok: true, data: listBody });
  assert.deepEqual(result[2], { ok: true, data: mineBody });
  // A body that breaks the strict schema is a failure, never shown.
  const bad = await withFetch(
    () =>
      json(200, {
        ...listBody,
        items: [{ ...listBody.items[0], userId: 'x' }],
      }),
    () => getShowcase(),
  );
  assert.deepEqual(bad.result, { ok: false, error: 'failed' });
});

test('A21: publish, unpublish and report send only the learner choice to their routes', async () => {
  const publish = await client('publishShowcase');
  const unpublish = await client('unpublishShowcase');
  const report = await client('reportShowcaseEntry');
  const { result, calls } = await withFetch(
    (call) =>
      call.method === 'POST' && pathOf(call) === '/v1/community/showcase'
        ? json(201, { id: ids.own })
        : empty(204),
    async () => [
      await publish(ids.subNone),
      await unpublish(ids.entryVisible),
      await report(ids.other, 'spam', 'Copied from another repo'),
      await report(ids.other, 'other'),
    ],
  );
  assert.deepEqual(
    calls.map((c) => [c.method, pathOf(c), c.body ? JSON.parse(c.body) : null]),
    [
      ['POST', '/v1/community/showcase', { submissionId: ids.subNone }],
      ['DELETE', `/v1/community/showcase/${ids.entryVisible}`, null],
      [
        'POST',
        `/v1/community/showcase/${ids.other}/report`,
        { reason: 'spam', details: 'Copied from another repo' },
      ],
      [
        'POST',
        `/v1/community/showcase/${ids.other}/report`,
        { reason: 'other' },
      ],
    ],
  );
  assert.deepEqual(result[0], { ok: true, data: { id: ids.own } });
  for (const r of result.slice(1)) assert.equal(r.ok, true);
});

test('A21: every new API code passes through, and an unknown failure keeps the existing kinds', async () => {
  const publish = await client('publishShowcase');
  for (const [status, code] of [
    [403, 'community_not_joined'],
    [403, 'community_suspended'],
    [404, 'showcase_not_eligible'],
    [404, 'showcase_entry_not_found'],
    [409, 'showcase_removed'],
    [409, 'showcase_hidden'],
    [409, 'showcase_on_hold'],
    [429, 'rate_limited'],
  ] as const) {
    const { result } = await withFetch(
      () => problem(status, code),
      () => publish(ids.subNone),
    );
    assert.deepEqual(result, { ok: false, error: code }, code);
  }
  const { result } = await withFetch(
    () => problem(503, 'service_unavailable'),
    () => publish(ids.subNone),
  );
  assert.deepEqual(result, { ok: false, error: 'unavailable' });
});

// --- A21: server actions -----------------------------------------------------

type ActionFn = (...args: unknown[]) => Promise<string | null>;
async function action(name: string) {
  return exported<ActionFn>('./community/actions', name);
}

test('A21: the server actions refuse a malformed id or reason without a request', async () => {
  const publish = await action('publishShowcaseAction');
  const unpublish = await action('unpublishShowcaseAction');
  const report = await action('reportShowcaseAction');
  const { result, calls } = await withFetch(
    () => empty(204),
    async () => [
      await publish('not-an-id'),
      await publish(42),
      await unpublish('../friends'),
      await report('x', 'spam', ''),
      await report(ids.other, 'rude', ''),
    ],
  );
  assert.deepEqual(result, [
    'showcase_not_eligible',
    'showcase_not_eligible',
    'showcase_entry_not_found',
    'showcase_entry_not_found',
    'failed',
  ]);
  assert.equal(calls.length, 0, 'no request');
});

test('A21: the server actions forward the choice, clean pasted details as the member report does, and return the error key', async () => {
  const publish = await action('publishShowcaseAction');
  const unpublish = await action('unpublishShowcaseAction');
  const report = await action('reportShowcaseAction');
  const { result, calls } = await withFetch(
    (call) =>
      pathOf(call).endsWith(`/showcase/${ids.entryHidden}`)
        ? empty(204)
        : call.method === 'POST' && pathOf(call) === '/v1/community/showcase'
          ? problem(409, 'showcase_on_hold')
          : empty(204),
    async () => [
      await publish(ids.subHidden),
      await unpublish(ids.entryHidden),
      await report(ids.other, 'spam', '\tSee\u200b the\u202e repo\t'),
      await report(ids.other, 'other', '  \u200b  '),
    ],
  );
  assert.deepEqual(result, ['showcase_on_hold', null, null, null]);
  assert.deepEqual(JSON.parse(calls[2]!.body!), {
    reason: 'spam',
    details: 'See the repo',
  });
  assert.deepEqual(JSON.parse(calls[3]!.body!), { reason: 'other' });
});

// --- Page --------------------------------------------------------------------

test('A22: the page reads the showcase and the mine list with the leaderboard and friends, members only, and passes them on', () => {
  const page = read('./community/page.tsx');
  assert.match(
    page,
    // Merged with #123: the challenges read sits between friends and the showcase.
    /Promise\.all\(\[\s*getLeaderboard\(\),\s*status\.data\.joined \? getFriends\(\) : Promise\.resolve\(null\),\s*status\.data\.joined \? getFriendChallenges\(\) : Promise\.resolve\(null\),\s*status\.data\.joined \? getShowcase\(offset\) : Promise\.resolve\(null\),\s*status\.data\.joined \? getMyShowcase\(\) : Promise\.resolve\(null\),?\s*\]\)/,
  );
  assert.match(
    page,
    /showcase=\{showcase\?\.ok && showcase\.data \? showcase\.data : null\}/,
  );
  assert.match(
    page,
    /myShowcase=\{mine\?\.ok && mine\.data \? mine\.data : null\}/,
  );
  for (const [key, fn] of [
    ['publishShowcase', 'publishShowcaseAction'],
    ['unpublishShowcase', 'unpublishShowcaseAction'],
    ['reportShowcase', 'reportShowcaseAction'],
  ])
    assert.match(page, new RegExp(`\\b${key}: ${fn},`), key);
});

test('A22: a member page reads status, friends, leaderboard, showcase and mine; an invited learner reads no showcase', async () => {
  const { calls } = await renderPage('en', { status: member });
  assert.deepEqual(callsOf(calls), [
    'GET /v1/community',
    // #123: members also read their friend challenges.
    'GET /v1/community/challenges',
    'GET /v1/community/friends',
    'GET /v1/community/leaderboard',
    'GET /v1/community/showcase',
    'GET /v1/community/showcase/mine',
  ]);
  assert.equal(pathOf(calls[0]!), '/v1/community', 'the status comes first');
  const invitedCalls = (await renderPage('en', { status: invited })).calls;
  assert.deepEqual(callsOf(invitedCalls), [
    'GET /v1/community',
    'GET /v1/community/leaderboard',
  ]);
});

test('A22: the showcase offset comes from ?showcase=, and anything but a whole number from 0 to 100000 reads from 0', async () => {
  for (const [value, want] of [
    ['20', '20'],
    ['40', '40'],
    ['-20', '0'],
    ['2.5', '0'],
    ['abc', '0'],
    ['100001', '0'],
    ['', '0'],
  ]) {
    const { calls } = await renderPage('en', {
      status: member,
      search: { showcase: value },
    });
    const call = calls.find((c) => pathOf(c) === '/v1/community/showcase');
    assert.equal(new URL(call!.url).searchParams.get('offset'), want, value);
  }
});

test('A24: a suspended learner page reads only the status and the mine list, and shows only the header, the sentence and the attribution', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const { result: html, calls } = await renderPage(locale, {
      status: suspended,
      mine: problem(403, 'community_suspended'),
    });
    assert.deepEqual(callsOf(calls), [
      'GET /v1/community',
      'GET /v1/community/showcase/mine',
    ]);
    assert.equal(t.suspended, spec[locale].suspended, `${locale}: spec text`);
    assert.equal(countClass(html, 'community-suspended'), 1);
    assert.ok(textOf(html).includes(spec[locale].suspended));
    for (const name of [
      'community-board',
      'friends-card',
      'community-pseudonym',
      'community-banner',
      'community-invite',
      'showcase-card',
      'my-showcase-card',
      'ui-banner',
    ])
      assert.equal(countClass(html, name), 0, `${locale}: no .${name}`);
    assert.equal((html.match(/<form\b/g) ?? []).length, 0, 'no form');
    assert.equal((html.match(/<table\b/g) ?? []).length, 0, 'no table');
    assert.equal(buttons(html).length, 0, 'no button');
    assert.ok(html.includes('community-attribution'));
  }
});

test('A24 (round 2): a suspended learner still finds each shared project and can remove it, and nothing else', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const html = await renderView(locale, {
      status: suspended,
      rows: null,
      friends: undefined,
      myShowcase: mineBody,
    });
    const card = byClass(html, 'community-suspended');
    assert.ok(textOf(card).includes(spec[locale].suspended));
    const rows = rowsOf(card);
    assert.equal(rows.length, 2, `${locale}: the two projects with an entry`);
    const unpublish = spec[locale].unpublish;
    for (const row of rows) {
      const found = buttons(row);
      assert.equal(found.length, 1, `${locale}: one button per row`);
      assert.equal(found[0]!.text, unpublish);
    }
    assert.ok(textOf(rows[1]!).includes(spec[locale].hidden), 'hidden chip');
    assert.ok(textOf(card).includes(str(t.myShowcase.suspendedNote)));
    for (const text of [spec[locale].publish, spec[locale].removed])
      assert.equal(textOf(html).includes(text), false, `${locale}: ${text}`);
    for (const name of ['community-board', 'friends-card', 'showcase-card'])
      assert.equal(countClass(html, name), 0, `${locale}: no .${name}`);
    assert.doesNotMatch(html, uuidRe, 'no id in the markup');
  }
  // With nothing shared, or a failed read, only the sentence.
  for (const mine of [{ items: [] }, null, undefined]) {
    const html = await renderView('en', {
      status: suspended,
      rows: null,
      myShowcase: mine,
    });
    assert.equal(rowsOf(html).length, 0);
    assert.equal(buttons(html).length, 0);
    assert.equal(countClass(html, 'ui-banner'), 0);
  }
});

// --- A22: the showcase card --------------------------------------------------

test('A22: the member layout shows the showcase card after the leaderboard and the mine card in the main column; nothing for an invited learner or when not read', async () => {
  for (const locale of locales) {
    const html = await renderView(locale, {
      showcase: listBody,
      myShowcase: mineBody,
    });
    const main = byClass(html, 'community-main');
    const board = main.search(classRe('community-board'));
    const show = main.search(classRe('showcase-card'));
    const mine = main.search(classRe('my-showcase-card'));
    assert.ok(board >= 0 && show > board && mine > show, `${locale}: order`);
    assert.equal(
      countClass(byClass(html, 'community-side'), 'showcase-card'),
      0,
    );
    const invitedHtml = await renderView(locale, {
      status: invited,
      showcase: listBody,
      myShowcase: mineBody,
    });
    assert.equal(countClass(invitedHtml, 'showcase-card'), 0);
    assert.equal(countClass(invitedHtml, 'my-showcase-card'), 0);
    const unread = await renderView(locale, {});
    assert.equal(countClass(unread, 'showcase-card'), 0);
    assert.equal(countClass(unread, 'my-showcase-card'), 0);
  }
});

test('A22: the card has the h2, the muted lead and one list item per entry with the title, @alias, date and GitHub link', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    assert.equal(t.showcase.title, spec[locale].title);
    assert.equal(t.showcase.lead, spec[locale].lead);
    assert.equal(t.showcase.open, spec[locale].open);
    const html = await renderShowcase(locale, listBody);
    const card = byClass(html, 'showcase-card');
    assert.match(card, /^<section\b[^>]*class="[^"]*\bcommunity-card\b/);
    assert.match(card, /\bid="showcase"/, 'the paging anchor');
    const h2 = /<h2\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/h2>/.exec(card);
    assert.ok(h2, 'an h2');
    assert.equal(textOf(h2[2]!), spec[locale].title);
    assert.equal(
      attr(card.slice(0, card.indexOf('>')), 'aria-labelledby'),
      h2[1],
    );
    assert.ok(
      textOf(byClass(card, 'showcase-lead')).includes(spec[locale].lead),
    );
    assert.match(byClass(card, 'showcase-lead'), /class="[^"]*\bhint\b/);
    const list = byClass(card, 'showcase-list');
    assert.match(list, /^<ul\b/);
    const items = allByClass(list, 'showcase-item');
    assert.equal(items.length, 2);
    const [other, own] = items as [string, string];
    // Title in <bdi>; Arabic falls back to the English title, marked as such.
    assert.match(
      other,
      new RegExp(
        `<bdi>${escapeRe(locale === 'ar' ? 'مشروع المتجر' : 'Store project')}</bdi>`,
      ),
    );
    if (locale === 'ar') assert.match(own, /<bdi lang="en">Portfolio<\/bdi>/);
    else assert.match(own, /<bdi>Portfolio<\/bdi>/);
    assert.match(other, /<bdi dir="ltr">@maker_one<\/bdi>/);
    assert.match(other, /<time\b[^>]*dateTime="2026-12-20T10:00:00.000Z"/i);
    const link = links(other).find((l) => l.text.includes(spec[locale].open));
    assert.ok(link, 'the GitHub link');
    assert.equal(link.href, 'https://github.com/maker-one/store');
    assert.equal(attr(link.attrs, 'target'), '_blank');
    assert.equal(attr(link.attrs, 'rel'), 'noopener noreferrer nofollow ugc');
    assert.match(
      link.inner,
      new RegExp(
        `class="ui-visually-hidden">\\s*${escapeRe(str(t.showcase.newTab))}`,
      ),
    );
    assert.match(str(t.showcase.newTab), locale === 'en' ? /new tab/ : /جديدة/);
  }
});

test('A22: others\u2019 entries carry Report (labelled with the alias); the learner\u2019s own entry carries the Yours chip instead', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    assert.equal(t.showcase.report, spec[locale].report);
    assert.equal(t.showcase.yours, spec[locale].yours);
    const html = await renderShowcase(locale, listBody);
    const [other, own] = allByClass(html, 'showcase-item') as [string, string];
    const reports = buttons(other).filter(
      (b) => b.text === spec[locale].report,
    );
    assert.equal(reports.length, 1);
    assert.match(reports[0]!.label ?? '', /maker_one/);
    assert.equal(
      buttons(own).filter((b) => b.text === spec[locale].report).length,
      0,
    );
    assert.equal(textOf(byClass(own, 'showcase-yours')), spec[locale].yours);
    assert.equal(countClass(other, 'showcase-yours'), 0);
  }
});

test('A22: Show more is a plain link to the next offset while hasMore; past the first page a link goes back to the newest', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    assert.equal(t.showcase.more, spec[locale].more);
    const first = links(await renderShowcase(locale, listBody, 0));
    const more = first.filter((l) => l.text === spec[locale].more);
    assert.equal(more.length, 1);
    assert.equal(more[0]!.href, '/community?showcase=20#showcase');
    assert.equal(
      first.filter((l) => l.text === str(t.showcase.newest)).length,
      0,
      'no newest link on the first page',
    );
    const second = links(await renderShowcase(locale, listBody, 20));
    assert.equal(
      second.find((l) => l.text === spec[locale].more)?.href,
      '/community?showcase=40#showcase',
    );
    assert.equal(
      second.find((l) => l.text === str(t.showcase.newest))?.href,
      '/community#showcase',
    );
    const last = links(await renderShowcase(locale, lastPage, 0));
    assert.equal(last.filter((l) => l.text === spec[locale].more).length, 0);
  }
});

test('A22: the empty state and a failed read are muted lines inside the card, with no list and no banner', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    assert.equal(t.showcase.empty, spec[locale].empty);
    const none = await renderShowcase(locale, { items: [], hasMore: false });
    assert.equal(countClass(none, 'showcase-list'), 0);
    assert.match(
      none,
      new RegExp(`<p class="hint">${escapeRe(spec[locale].empty)}</p>`),
    );
    const failed = await renderShowcase(locale, null);
    assert.equal(countClass(failed, 'showcase-list'), 0);
    assert.equal(countClass(failed, 'ui-banner'), 0);
    assert.match(
      failed,
      new RegExp(`<p class="hint">${escapeRe(str(t.showcase.loadError))}</p>`),
    );
  }
});

test('A22: an empty page past the first says nothing more is on it and links back to the newest (round 2)', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const html = await renderShowcase(
      locale,
      { items: [], hasMore: false },
      20,
    );
    assert.equal(countClass(html, 'showcase-list'), 0);
    assert.match(
      html,
      new RegExp(`<p class="hint">${escapeRe(str(t.showcase.emptyPage))}</p>`),
    );
    assert.equal(textOf(html).includes(spec[locale].empty), false);
    const back = links(html).filter((l) => l.text === str(t.showcase.newest));
    assert.equal(back.length, 1);
    assert.equal(back[0]!.href, '/community#showcase');
    assert.equal(
      links(html).filter((l) => l.text === spec[locale].more).length,
      0,
    );
  }
});

test('A22: the report dialog reuses the member report form (five reasons, optional details, the note) and thanks the reporter', async () => {
  const src = read('./community/showcase-card.tsx');
  assert.match(src, /ModalDialog/);
  assert.match(
    src,
    /actions\.reportShowcase\(\s*entry\.id,\s*chosen,\s*details\s*\)/,
  );
  assert.match(src, /'showcaseReported'/);
  assert.match(src, /reportReasons/);
  assert.match(src, /text\.friends\.reasons\[/);
  assert.match(src, /text\.friends\.reportNote/);
  assert.match(src, /maxLength=\{detailsMax\}/);
  assert.match(src, /type="radio"[\s\S]*?required/);
  for (const locale of locales) {
    const t = await copy(locale);
    assert.equal(t.notices.showcaseReported, spec[locale].reported);
  }
});

test('A22/A27: no entry id, user id or submission id appears in the markup', async () => {
  for (const locale of locales) {
    assert.doesNotMatch(await renderShowcase(locale, listBody), uuidRe);
    assert.doesNotMatch(await renderMine(locale, mineBody), uuidRe);
  }
});

// --- A23: my projects --------------------------------------------------------

test('A23: one row per passed project: Share when not shared, Remove when shared, chips for hidden and removed', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    for (const key of [
      'publish',
      'unpublish',
      'hidden',
      'removed',
      'none',
    ] as const)
      assert.equal(t.myShowcase[key], spec[locale][key], `${locale} ${key}`);
    const html = await renderMine(locale, mineBody);
    const card = byClass(html, 'my-showcase-card');
    assert.match(card, /^<section\b[^>]*class="[^"]*\bcommunity-card\b/);
    assert.ok(/<h2\b/.test(card));
    assert.equal(rowsOf(card).length, 4);
    const title = (en: string, ar: string) => (locale === 'ar' ? ar : en);
    const none = rowFor(card, title('Blog project', 'مشروع المدونة'));
    assert.deepEqual(
      buttons(none).map((b) => b.text),
      [spec[locale].publish],
    );
    const visible = rowFor(card, title('Store project', 'مشروع المتجر'));
    assert.deepEqual(
      buttons(visible).map((b) => b.text),
      [spec[locale].unpublish],
    );
    assert.ok(
      textOf(visible).includes(str(t.myShowcase.shared)),
      'shared chip',
    );
    const hidden = rowFor(card, title('Games project', 'مشروع الألعاب'));
    assert.deepEqual(
      buttons(hidden).map((b) => b.text),
      [spec[locale].unpublish],
    );
    const hiddenChip = byClass(hidden, 'showcase-chip-warning');
    assert.equal(textOf(hiddenChip), spec[locale].hidden);
    assert.ok(textOf(hidden).includes(str(t.myShowcase.hiddenNote)));
    const removed = rowFor(card, title('Photos project', 'مشروع الصور'));
    assert.equal(buttons(removed).length, 0, 'no button once removed');
    assert.equal(
      textOf(byClass(removed, 'showcase-chip-warning')),
      spec[locale].removed,
    );
    assert.ok(textOf(removed).includes(str(t.myShowcase.removedNote)));
    // Every button names its project for a screen reader.
    for (const b of buttons(card))
      assert.ok((b.label ?? '').startsWith(b.text));
  }
});

test('A23: the hold and removal notes say in plain words what the learner can and cannot do', async () => {
  const en = await copy('en');
  const ar = await copy('ar');
  assert.match(str(en.myShowcase.hiddenNote), /moderator/i);
  assert.match(str(en.myShowcase.hiddenNote), /restore/i);
  assert.match(str(ar.myShowcase.hiddenNote), /مشرف/);
  assert.match(str(en.myShowcase.removedNote), /cannot be shared again/i);
  assert.match(str(ar.myShowcase.removedNote), /مرة أخرى/);
  // A hidden project's confirm warns that it cannot come back by itself.
  assert.match(str(en.myShowcase.confirmHiddenBody), /moderator/i);
  assert.match(str(ar.myShowcase.confirmHiddenBody), /مشرف/);
  assert.notEqual(en.myShowcase.confirmBody, en.myShowcase.confirmHiddenBody);
});

test('A23: no passed project and a failed read are muted lines', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const none = await renderMine(locale, { items: [] });
    assert.equal(rowsOf(none).length, 0);
    assert.match(
      none,
      new RegExp(`<p class="hint">${escapeRe(spec[locale].none)}</p>`),
    );
    const failed = await renderMine(locale, null);
    assert.equal(countClass(failed, 'ui-banner'), 0);
    assert.match(
      failed,
      new RegExp(
        `<p class="hint">${escapeRe(str(t.myShowcase.loadError))}</p>`,
      ),
    );
  }
});

test('A23: Share publishes the row\u2019s submission; Remove asks first, then unpublishes the entry; both refresh on success', () => {
  const src = read('./community/my-showcase-card.tsx');
  assert.match(src, /actions\.publishShowcase\(item\.submissionId\)/);
  assert.match(src, /actions\.unpublishShowcase\(confirming\.entryId\)/);
  assert.match(src, /'showcasePublished'/);
  assert.match(src, /'showcaseUnpublished'/);
  assert.match(src, /ModalDialog/);
  // The confirm opens on the safe choice.
  assert.match(src, /<Button variant="text"[^>]*data-autofocus/);
  // Success reloads the page (router.refresh in the view); errors do not.
  assert.match(src, /onOutcome\(null, '\w+', true\)/);
  assert.match(src, /onOutcome\(error, null, false\)/);
  const view = read('./community/community-view.tsx');
  assert.match(view, /if \(refresh\) router\.refresh\(\);/);
});

test('A23: every new error code has its own sentence in both languages, Arabic in Arabic; the hold says the project waits for a moderator', async () => {
  const codes = [
    'community_not_joined',
    'community_suspended',
    'showcase_not_eligible',
    'showcase_entry_not_found',
    'showcase_removed',
    'showcase_hidden',
    'showcase_on_hold',
  ];
  const en = await copy('en');
  const ar = await copy('ar');
  for (const code of codes) {
    assert.ok(str(en.errors[code]).length > 10, `en ${code}`);
    assert.match(str(ar.errors[code]), /[\u0600-\u06FF]/, `ar ${code}`);
    assert.notEqual(en.errors[code], en.errors.failed, `en ${code} is its own`);
  }
  assert.equal(en.errors.community_suspended, spec.en.suspended);
  assert.equal(ar.errors.community_suspended, spec.ar.suspended);
  assert.match(str(en.errors.showcase_on_hold), /on hold/i);
  assert.match(str(en.errors.showcase_on_hold), /moderator/i);
  assert.match(str(ar.errors.showcase_on_hold), /متوقف/);
  assert.match(str(ar.errors.showcase_on_hold), /المشرف/);
  for (const notice of [
    'showcasePublished',
    'showcaseUnpublished',
    'showcaseReported',
  ]) {
    assert.ok(str(en.notices[notice]).length > 5, notice);
    assert.match(str(ar.notices[notice]), /[\u0600-\u06FF]/, notice);
  }
});

test('A27: both languages have the same showcase keys, every Arabic string is Arabic, and the sources keep Intl dates and isolated aliases', async () => {
  const en = await copy('en');
  const ar = await copy('ar');
  for (const block of ['showcase', 'myShowcase'] as const) {
    assert.deepEqual(
      Object.keys(ar[block]).sort(),
      Object.keys(en[block]).sort(),
    );
    for (const [key, value] of Object.entries(ar[block]))
      assert.match(str(value), /[\u0600-\u06FF]/, `ar ${block}.${key}`);
  }
  for (const path of [
    './community/showcase-card.tsx',
    './community/my-showcase-card.tsx',
  ]) {
    const src = read(path);
    assert.match(src, /locale === 'ar' \? 'ar-EG' : 'en'/, path);
    assert.match(src, /Intl\.DateTimeFormat/, path);
    assert.doesNotMatch(
      src,
      /dangerouslySetInnerHTML|toLocaleDateString/,
      path,
    );
    assert.doesNotMatch(
      src,
      /console\.|localStorage|sessionStorage|\bfetch\(/,
      path,
    );
  }
  const ara = await renderShowcase('ar', listBody);
  assert.doesNotMatch(
    textOf(ara).replace(/@\w+|GitHub|Portfolio/g, ''),
    /[0-9]/,
    'no Western digit in Arabic',
  );
});

// --- A27: CSS ----------------------------------------------------------------

const header = '/* Project showcase and moderation, issue 124';
function showcaseCss() {
  const all = read('./styles.css');
  const start = all.indexOf(header);
  assert.ok(start >= 0, `styles.css has "${header}"`);
  assert.equal(all.indexOf(header, start + 1), -1, 'one section');
  return { all, start, text: all.slice(start) };
}
const usedClasses = (dirs: string[], prefix: RegExp) => {
  const sources = dirs
    .flatMap((dir) =>
      readdirSync(new URL(dir, import.meta.url))
        .filter((f) => /\.tsx$/.test(f))
        .map((f) => read(`${dir}${f}`)),
    )
    .join('\n');
  return new Set(
    [
      ...sources.matchAll(
        /className=(?:"([^"]*)"|\{`([^`]*)`\}|\{'([^']*)'\})/g,
      ),
    ]
      .flatMap((m) => (m[1] ?? m[2] ?? m[3] ?? '').split(/\s+/))
      .filter((c) => prefix.test(c)),
  );
};

test('A27: one showcase section after Assignments live, with a header no older section counter reads as numbered', () => {
  const { all, start } = showcaseCss();
  assert.ok(all.indexOf('/* Assignments live (issue 41)') < start);
  const line = all.slice(start, all.indexOf('\n', start));
  assert.doesNotMatch(line, /\((?:#|issue)\s?\d/);
});

test('A27: the section styles every showcase and moderation class the TSX uses (and only it does), with tokens and logical properties only', () => {
  const { all, start, text } = showcaseCss();
  const end = text.indexOf('\n/* ', header.length);
  const own = end < 0 ? text : text.slice(0, end);
  const rules = own.replace(/\/\*[\s\S]*?\*\//g, '');
  const used = usedClasses(
    ['./community/', './admin/moderation/'],
    /^(my-showcase|showcase|moderation|community-suspended)[\w-]*$/,
  );
  assert.ok(used.size >= 10, `classes used: ${[...used]}`);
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
      /(^|[\s;])(margin|padding|border)-(left|right|top|bottom)\s*:|(^|[\s;])(left|right|top|bottom|width|height|min-width|min-height)\s*:|text-align\s*:\s*(left|right)|float\s*:/,
      `physical property in ${selector}`,
    );
    for (const color of body!.matchAll(
      /(?:^|[\s;])(?:color|background|background-color|border-color|outline-color)\s*:\s*([^;]+)/g,
    ))
      assert.match(color[1]!.trim(), /^var\(--[\w-]+\)$/, `${selector}`);
  }
});

test('A27: controls are at least 44px at <= 920px, links keep a 3px focus ring, and details keep their line breaks', () => {
  const { text } = showcaseCss();
  const rules = text.replace(/\/\*[\s\S]*?\*\//g, '');
  const media = [
    ...rules.matchAll(
      /@media\s*\(max-width:\s*(\d+)px\)\s*\{([\s\S]*?\})\s*\}/g,
    ),
  ]
    .filter((m) => Number(m[1]) >= 920)
    .map((m) => m[2]!)
    .join('\n');
  for (const scope of ['showcase', 'my-showcase', 'moderation'])
    assert.match(
      media,
      new RegExp(
        `\\.${scope}-[\\w-]* \\.ui-button[^{]*\\{[^}]*min-block-size:\\s*44px`,
      ),
      `${scope}: a 44px button rule at <= 920px`,
    );
  assert.match(rules, /\.showcase-link[^{]*\{[^}]*min-block-size:\s*44px/);
  assert.match(
    rules,
    /\.showcase-link:focus-visible[^{]*\{[^}]*outline:\s*3px solid var\(--focus\)/,
  );
  assert.match(
    rules,
    /\.moderation-details[^{]*\{[^}]*white-space:\s*pre-wrap/,
  );
  assert.match(rules, /\.showcase-item[^{]*\{[^}]*overflow-wrap:\s*anywhere/);
});
