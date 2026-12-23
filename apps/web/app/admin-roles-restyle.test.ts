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
import {
  adminMeResponseSchema,
  auditFeedResponseSchema,
  roleHoldersResponseSchema,
} from '@elzero/shared';

// #86c: the admin-only roles page /admin/roles and the admin-only audit
// feed /admin/audit, restyled to the 86a card language and the 86b table
// language (there is no Figma frame for either page). Spec:
// .abdy/jobs/86c/spec.md. Role management is security-critical: behaviour
// does not change. These tests pin the new markup (header, cards with an
// icon head, the page-level back link, the loading card), the long date
// style and the appended 86c CSS section, and they pin, as guard rails, the
// admin check, the refusal mapping and sign-in paths, the reads, the server
// action, every handler, ref and live region of the roles view, the change
// form, the confirmation dialog, the audit helpers, table and pager, and the
// server side that decides every permission and writes every audit row.
// admin-roles.test.ts (37a), admin-actions.test.ts (37c) and
// admin-reviews.test.ts (37b) keep pinning the views' behaviour, unedited.
// Contract (beyond the spec text):
// - The pages are rendered whole: getPreferences() and the Supabase session
//   are stubbed, and fetch answers /v1/admin/me, /v1/admin/roles and
//   /v1/admin/audit, so the admin check is read from the real page.
// - Cards are the shared `Card` (a <section class="ui-card ...">), labelled by
//   their h2 through aria-labelledby. Icons are recognised by their SVG
//   drawing, compared with AppIcon's own render of that name.
// - Attributes are read in any order and case-insensitively.
// - "Unchanged" code is pinned by sha256 slices of the 80a6e09 sources, cut
//   at markers outside the parts the spec allows to change.
// Modules are loaded lazily, so a broken module fails only its own tests.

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

type Locale = 'en' | 'ar';
const locales = ['en', 'ar'] as const;
const state: { locale: Locale; signedIn: boolean } = {
  locale: 'en',
  signedIn: true,
};
const sessionValue = 'session-value-86c';
const cache = createRequire(import.meta.url).cache;
const stub = (path: string, exports: Record<string, unknown>) => {
  const filename = fileURLToPath(new URL(path, import.meta.url));
  cache[filename] = {
    id: filename,
    filename,
    loaded: true,
    exports,
  } as never;
};
stub('./supabase-server.ts', {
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
stub('./server-preferences.ts', {
  getPreferences: async () => ({
    locale: state.locale,
    theme: 'light',
    motion: 'full',
  }),
});

type Mod = Record<string, unknown>;
const load = (path: string) => import(path) as Promise<Mod>;
const router = {
  back: () => undefined,
  forward: () => undefined,
  refresh: () => undefined,
  push: () => undefined,
  replace: () => undefined,
  prefetch: () => undefined,
};
const clean = (html: string) =>
  html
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
const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const sha = (text: string) => createHash('sha256').update(text).digest('hex');

/** The whole element that opens at `start`, nested same-name tags included. */
function outer(html: string, start: number): string {
  const tag = html.slice(start).match(/^<([a-zA-Z][\w-]*)/)?.[1];
  assert.ok(tag, 'no element at index');
  const re = new RegExp(`<${tag}\\b[^>]*>|</${tag}>`, 'gi');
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
const hasClass = (html: string, name: string) => classRe(name).test(html);
const indexOfClass = (html: string, name: string) =>
  html.search(new RegExp(classRe(name).source, 'i'));
/** The whole opening tag of an element (`html` starts with it). */
const tagOf = (element: string) => element.match(/^<[^>]*>/)?.[0] ?? '';
const tagName = (element: string) =>
  element.match(/^<([a-zA-Z][\w-]*)/)?.[1]?.toLowerCase();
const attr = (attrs: string, name: string) =>
  attrs.match(new RegExp(`\\s${escapeRe(name)}="([^"]*)"`, 'i'))?.[1];
const classesOf = (tag: string) => (attr(tag, 'class') ?? '').split(/\s+/);
const links = (html: string) =>
  [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)].map((m) => ({
    attrs: m[1]!,
    href: attr(m[1]!, 'href'),
    cls: attr(m[1]!, 'class') ?? '',
    inner: m[2]!,
    text: textOf(m[2]!),
  }));
const buttons = (html: string) =>
  [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)].map((m) => ({
    attrs: m[1]!,
    cls: attr(m[1]!, 'class') ?? '',
    type: attr(m[1]!, 'type'),
    disabled: /\sdisabled(?:=""|\s|$)/i.test(` ${m[1]!} `),
    text: textOf(m[2]!),
  }));
const tags = (html: string, name: string) =>
  [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, 'gi'))].map((m) => m[0]);
const headings = (html: string) =>
  [...html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)].map((m) =>
    Number(m[1]),
  );
/** The h2 whose id is `id`: its opening tag and inner HTML. */
function h2ById(html: string, id: string | undefined) {
  assert.ok(id, 'an aria-labelledby id');
  const m = new RegExp(
    `<h2\\b[^>]*\\sid="${escapeRe(id)}"[^>]*>([\\s\\S]*?)</h2>`,
    'i',
  ).exec(html);
  assert.ok(m, `an h2 with id ${id}`);
  return { at: m.index, inner: m[1]!, whole: m[0] };
}
const alerts = (html: string) =>
  [...html.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/gi)]
    .filter((m) => attr(m[1]!, 'role') === 'alert')
    .map((m) => ({ attrs: m[1]!, inner: m[2]!, text: textOf(m[2]!) }));
/** The dialog subtree, which the spec leaves untouched, removed. */
const withoutDialog = (html: string) => {
  const at = html.search(/<dialog\b/i);
  return at < 0 ? html : html.replace(outer(html, at), '');
};

// Icons: an SVG is matched by its drawing.
const svgs = (html: string) =>
  [...html.matchAll(/<svg\b([^>]*)>([\s\S]*?)<\/svg>/gi)].map((m) => ({
    at: m.index,
    attrs: m[1]!,
    drawing: m[2]!.replace(/ui-icon-[\w-]+/g, 'mask'),
  }));
async function iconDrawing(name: string) {
  const { AppIcon } = (await load('@elzero/ui')) as {
    AppIcon: (props: { name: string }) => ReactElement;
  };
  const drawing = svgs(wrap(createElement(AppIcon, { name })))[0]?.drawing;
  assert.ok(drawing, `AppIcon ${name} renders an svg`);
  return drawing;
}
const allIconsHidden = (html: string) =>
  svgs(html).every((svg) => /\saria-hidden="true"/i.test(` ${svg.attrs}`));

// --- Fixtures ----------------------------------------------------------------

const adminId = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
const editorId = 'b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e';
const moderatorId = 'c3d4e5f6-a7b8-4c9d-8e0f-2a3b4c5d6e7f';
const actorId = 'd4e5f6a7-b8c9-4d0e-9f1a-3b4c5d6e7f80';
const learnerId = 'e5f6a7b8-c9d0-4e1f-8a2b-4c5d6e7f8091';
const versionId = 'f6a7b8c9-d0e1-4f2a-9b3c-5d6e7f8091a2';
const reviewId = '0a7b8c9d-e1f2-4a3b-8c4d-6e7f8091a2b3';
const ledgerId = '1b8c9d0e-f2a3-4b4c-9d5e-7f8091a2b3c4';
const grantedAdmin = '2026-12-10T09:30:05.000Z';
const grantedModerator = '2026-11-02T23:59:59.000Z';
type Json = Record<string, unknown>;
const holdersBody = {
  holders: [
    { userId: adminId, role: 'admin', grantedAt: grantedAdmin },
    { userId: editorId, role: 'editor', grantedAt: null },
    { userId: moderatorId, role: 'moderator', grantedAt: grantedModerator },
  ],
};
const noHolders = { holders: [] };
const longReason = 'Granted for the spring content review cycle, see ticket. '
  .repeat(10)
  .slice(0, 500)
  .trim();
const actions = [
  'role.grant',
  'role.revoke',
  'content.import',
  'content.review',
  'content.publish',
  'review.created',
  'review.claimed',
  'review.scored',
  'review.finalized',
  'review.appeal_opened',
  'review.appeal_assigned',
  'xp.reverse',
  'certificate.revoke',
  'rubric.approve',
] as const;
// #115: event ids are `${src}-${uuid}` (uuid ids from 0030).
const event = (n: number, action: string, over: Json = {}): Json => ({
  id: `${(n % 4) + 1}-00000000-0000-4000-8000-${(1000 - n).toString(16).padStart(12, '0')}`,
  occurredAt: new Date(Date.UTC(2026, 11, 12, 21, 59, 30) - n * 3_600_000)
    .toISOString()
    .replace(/\.\d{3}Z$/, '.000Z'),
  action,
  actor: { kind: 'user', userId: actorId },
  targetUserId: null,
  role: null,
  contentVersionId: null,
  reason: null,
  reviewId: null,
  xpLedgerId: null,
  xpDelta: null,
  rubricVersion: null,
  ...over,
});
// One event per action, every actor kind and every detail, a 500-character
// reason and a uuid in every id column.
const events = [
  event(0, 'role.grant', {
    targetUserId: editorId,
    role: 'editor',
    reason: longReason,
  }),
  event(1, 'role.revoke', {
    actor: { kind: 'operator' },
    targetUserId: moderatorId,
    role: 'moderator',
    reason: 'غادر فريق الإشراف',
  }),
  event(2, 'content.import', { contentVersionId: versionId }),
  event(3, 'content.review', {
    contentVersionId: versionId,
    reason: 'Checked the diff',
  }),
  event(4, 'content.publish', { contentVersionId: versionId }),
  event(5, 'review.created', { actor: { kind: 'none' }, reviewId }),
  event(6, 'review.claimed', { reviewId }),
  event(7, 'review.scored', { reviewId }),
  event(8, 'review.finalized', { reviewId }),
  event(9, 'review.appeal_opened', { actor: { kind: 'none' }, reviewId }),
  event(10, 'review.appeal_assigned', { reviewId }),
  event(11, 'xp.reverse', {
    targetUserId: learnerId,
    xpLedgerId: ledgerId,
    xpDelta: -60,
    reason: 'Duplicate award',
  }),
  event(12, 'certificate.revoke', {
    targetUserId: learnerId,
    reason: 'Issued in error',
  }),
  event(13, 'rubric.approve', { rubricVersion: 3 }),
];
const nextCursor = 'MjAyNi0xMi0xMlQwOTozMDowNVo=|1-42/next';
const pageCursor = 'MjAyNi0xMi0xMlQxMDozMDowNVo=|2-77';
const feed = (more: Json = {}) => ({ events, nextCursor: null, ...more });
const emptyFeed = { events: [], nextCursor: null };

type AllRoles = Record<
  'admin' | 'editor' | 'publisher' | 'reviewer' | 'moderator',
  boolean
>;
const rolesOf = (over: Partial<AllRoles>): { roles: AllRoles } => ({
  roles: {
    admin: false,
    editor: false,
    publisher: false,
    reviewer: false,
    moderator: false,
    ...over,
  },
});
const admin = rolesOf({ admin: true });
const notAdmin = rolesOf({ editor: true, publisher: true, reviewer: true });
const eyebrow = { en: 'Admin workspace', ar: 'مساحة الإدارة' };

type RolesCopy = {
  roles: Record<string, string>;
  actions: Record<string, string>;
  errors: Record<string, string>;
  signIn: string;
  reload: string;
  rolesPage: Record<string, string>;
  auditPage: Record<string, string>;
};
async function copy(locale: Locale): Promise<RolesCopy> {
  const { adminRolesCopy } = await load('./admin/roles-copy');
  assert.ok(adminRolesCopy, 'adminRolesCopy');
  return (adminRolesCopy as Record<Locale, RolesCopy>)[locale];
}

// --- Fetch stub (the page reads) ---------------------------------------------

type Problem = { problem: { status: number; code: string } };
type Answer = number | Problem | object;
const problem = (status: number, code: string): Problem => ({
  problem: { status, code },
});
type Api = {
  /** The /v1/admin/me body, or an HTTP status / problem to fail with. */
  me: Answer;
  /** The /v1/admin/roles body, or a status / problem. */
  holders?: Answer;
  /** The /v1/admin/audit body, or a status / problem. */
  feed?: Answer;
  signedOut?: boolean;
};
type Call = { url: string; method: string };
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const answer = (value: Answer | undefined) =>
  value === undefined
    ? json(404, { code: 'not_found', message: 'x', requestId: 'r' })
    : typeof value === 'number'
      ? json(value, { code: 'error', message: 'x', requestId: 'r' })
      : 'problem' in value
        ? json(value.problem.status, {
            code: value.problem.code,
            message: 'x',
            requestId: 'r',
          })
        : json(200, value);
const realFetch = globalThis.fetch;
async function renderDefault(path: string, props: unknown = {}) {
  const mod = await load(path);
  assert.equal(typeof mod.default, 'function', `${path} default export`);
  const element = await (mod.default as (p: unknown) => Promise<ReactNode>)(
    props,
  );
  return wrap(await expand(element));
}
const rolesPath = './admin/roles/page';
const auditPath = './admin/audit/page';
async function renderWith(
  locale: Locale,
  api: Api,
  path: string,
  props: unknown = {},
) {
  state.locale = locale;
  state.signedIn = !api.signedOut;
  const calls: Call[] = [];
  globalThis.fetch = (async (url: string | URL, init: RequestInit = {}) => {
    calls.push({
      url: String(url),
      method: (init.method ?? 'GET').toUpperCase(),
    });
    const pathname = new URL(String(url)).pathname;
    if (pathname === '/v1/admin/me') return answer(api.me);
    if (pathname === '/v1/admin/roles') return answer(api.holders);
    if (pathname === '/v1/admin/audit') return answer(api.feed);
    return json(404, { code: 'not_found', message: 'x', requestId: 'r' });
  }) as typeof fetch;
  process.env.NEXT_PUBLIC_API_URL = 'http://api.test';
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://supabase.test';
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'publishable-test';
  try {
    const html = await renderDefault(path, props);
    return { html, calls };
  } finally {
    globalThis.fetch = realFetch;
    state.signedIn = true;
  }
}
const renderRoles = (locale: Locale, api: Api) =>
  renderWith(locale, api, rolesPath);
const rolesPage = async (locale: Locale, api: Api) =>
  (await renderRoles(locale, api)).html;
const renderAudit = (locale: Locale, api: Api, cursor?: string | string[]) =>
  renderWith(locale, api, auditPath, {
    searchParams: Promise.resolve(cursor === undefined ? {} : { cursor }),
  });
const auditPage = async (locale: Locale, api: Api, cursor?: string) =>
  (await renderAudit(locale, api, cursor)).html;
const callsOf = (calls: Call[]) =>
  calls
    .map((c) => {
      const url = new URL(c.url);
      return `${c.method} ${url.pathname}${url.search}`;
    })
    .sort();
async function renderLoading(locale: Locale, path: string) {
  state.locale = locale;
  return renderDefault(path);
}
const rolesApi = (holders: Answer, me: Answer = admin): Api => ({
  me,
  holders,
});
const auditApi = (value: Answer, me: Answer = admin): Api => ({
  me,
  feed: value,
});

type PageState = {
  name: string;
  kind: 'roles' | 'audit';
  api: Api;
  cursor?: string;
};
const rolesStates: PageState[] = [
  { name: 'roles 3 holders', kind: 'roles', api: rolesApi(holdersBody) },
  { name: 'roles no holders', kind: 'roles', api: rolesApi(noHolders) },
  { name: 'roles holders failed', kind: 'roles', api: rolesApi(500) },
  {
    name: 'roles not an admin',
    kind: 'roles',
    api: rolesApi(403, notAdmin),
  },
  { name: 'roles me forbidden', kind: 'roles', api: rolesApi(403, 403) },
  {
    name: 'roles me unauthenticated',
    kind: 'roles',
    api: rolesApi(holdersBody, 401),
  },
  {
    name: 'roles signed out',
    kind: 'roles',
    api: { ...rolesApi(holdersBody), signedOut: true },
  },
  {
    name: 'roles me unavailable',
    kind: 'roles',
    api: rolesApi(holdersBody, 500),
  },
];
const auditStates: PageState[] = [
  { name: 'audit 14 events', kind: 'audit', api: auditApi(feed()) },
  {
    name: 'audit show older',
    kind: 'audit',
    api: auditApi(feed({ nextCursor })),
  },
  {
    name: 'audit both pager links',
    kind: 'audit',
    api: auditApi(feed({ nextCursor })),
    cursor: pageCursor,
  },
  { name: 'audit empty', kind: 'audit', api: auditApi(emptyFeed) },
  {
    name: 'audit empty older page',
    kind: 'audit',
    api: auditApi(emptyFeed),
    cursor: pageCursor,
  },
  { name: 'audit feed failed', kind: 'audit', api: auditApi(500) },
  {
    name: 'audit expired cursor',
    kind: 'audit',
    api: auditApi(problem(400, 'invalid_request')),
    cursor: pageCursor,
  },
  {
    name: 'audit cursor read failed',
    kind: 'audit',
    api: auditApi(500),
    cursor: pageCursor,
  },
  {
    name: 'audit not an admin',
    kind: 'audit',
    api: auditApi(403, notAdmin),
  },
  { name: 'audit me forbidden', kind: 'audit', api: auditApi(403, 403) },
  {
    name: 'audit signed out',
    kind: 'audit',
    api: { ...auditApi(feed()), signedOut: true },
  },
  {
    name: 'audit me unavailable',
    kind: 'audit',
    api: auditApi(feed(), 500),
  },
];
const stateNamed = (name: string) => {
  const found = [...rolesStates, ...auditStates].find((s) => s.name === name);
  assert.ok(found, name);
  return found;
};
const pageOf = (locale: Locale, s: PageState) =>
  s.kind === 'roles'
    ? rolesPage(locale, s.api)
    : auditPage(locale, s.api, s.cursor);
const loadingPaths = [
  './admin/roles/loading',
  './admin/audit/loading',
] as const;

/** Every page state named in the spec, as whole pages, plus both loadings. */
async function everyState() {
  const out: { name: string; locale: Locale; html: string; kind: string }[] =
    [];
  for (const locale of locales) {
    for (const s of [...rolesStates, ...auditStates])
      out.push({
        name: s.name,
        kind: s.kind,
        locale,
        html: await pageOf(locale, s),
      });
    for (const path of loadingPaths)
      out.push({
        name: `loading ${path}`,
        kind: 'loading',
        locale,
        html: await renderLoading(locale, path),
      });
  }
  return out;
}

test('fixtures: every me, holders and feed body passes the shared schemas', () => {
  for (const me of [admin, notAdmin])
    assert.ok(adminMeResponseSchema.safeParse(me).success, 'me');
  for (const body of [holdersBody, noHolders])
    assert.ok(roleHoldersResponseSchema.safeParse(body).success, 'holders');
  for (const body of [feed(), feed({ nextCursor }), emptyFeed])
    assert.ok(
      auditFeedResponseSchema.safeParse(body).success,
      JSON.stringify(auditFeedResponseSchema.safeParse(body).error?.issues),
    );
  assert.deepEqual(
    [...new Set(events.map((e) => e.action))].sort(),
    [...actions].sort(),
    'every action once',
  );
  assert.equal(longReason.length, 500);
});

// --- AC 1-5: the pages and views keep their reads, checks and behaviour ------

/** The text from `from` to `to` (`to` excluded unless `inclusive`). */
function between(
  src: string,
  from: string,
  to: string | RegExp,
  inclusive = false,
) {
  const start = src.indexOf(from);
  assert.ok(start >= 0, `marker ${JSON.stringify(from.slice(0, 40))}`);
  assert.equal(
    src.indexOf(from, start + 1),
    -1,
    `marker ${JSON.stringify(from.slice(0, 40))} appears once`,
  );
  const rest = src.slice(start + from.length);
  const m =
    typeof to === 'string'
      ? { index: rest.indexOf(to), length: to.length }
      : (() => {
          const r = to.exec(rest);
          return r
            ? { index: r.index, length: r[0].length }
            : { index: -1, length: 0 };
        })();
  assert.ok(m.index >= 0, `end marker ${String(to).slice(0, 40)}`);
  return src.slice(
    start,
    start + from.length + m.index + (inclusive ? m.length : 0),
  );
}
type Piece = {
  path: string;
  from: string;
  to: string | RegExp;
  inclusive?: boolean;
  /** Undoes a change the spec allows before the digest is taken. */
  normal?: (text: string) => string;
  digest: string;
  what: string;
};
const rolesPageSrc = './admin/roles/page.tsx';
const auditPageSrc = './admin/audit/page.tsx';
const rolesView = './admin/roles/roles-view.tsx';
const auditView = './admin/audit/audit-view.tsx';
const pageEnd = /\n {4}<\/div>\n {2}\);\n\}\n?$/;
const longToMedium = (text: string) =>
  text.replaceAll("dateStyle: 'long'", "dateStyle: 'medium'");
// The page-level newest link may gain className="admin-back" (and prettier
// may then wrap it); the rest is compared with whitespace collapsed.
const withoutBack = (text: string) =>
  text
    .replace(/\s+className="admin-back"/g, '')
    .replace(/\s+/g, ' ')
    .replace(/> /g, '>')
    .replace(/ </g, '<');
// sha256 of each slice on abdy/86b (80a6e09).
const pieces: Piece[] = [
  {
    what: 'roles page: metadata, the one Promise.all, the admin check and holders',
    path: rolesPageSrc,
    from: 'export async function generateMetadata()',
    to: 'const holders = admin ? result : null;',
    inclusive: true,
    digest: 'c8656b04d8bd82fb9a89e78fcbe281e5a4fb3f3086b6aabb579d5130ba1f9b68',
  },
  {
    what: 'roles page: sub-nav, refusal mapping and next, the view and its props',
    path: rolesPageSrc,
    from: '{me.ok && (',
    to: pageEnd,
    digest: 'dcf3a817ab4448cae3eabc39011873232f0b8722a7868875c3ed7e39be9c40cb',
  },
  {
    what: 'audit page: metadata, searchParams, cursor, the one Promise.all, admin, feed and expired',
    path: auditPageSrc,
    from: 'export async function generateMetadata()',
    to: "cursor !== null && feed?.ok === false && feed.error === 'invalid_request';",
    inclusive: true,
    digest: '69ae7983b05abe0d4b0ae26f97def6e7d057d1fb52e55a1a90e2c20f15e0ef4c',
  },
  {
    what: 'audit page: sub-nav, refusal mapping and next, the view and its props',
    path: auditPageSrc,
    from: '{me.ok && (',
    to: '{!feed?.ok && cursor !== null && !expired && (',
    inclusive: true,
    digest: '8d977e945c9fdced9702abfd65b4668cbd65e6872e48e9dfef1b42f0798eb4fb',
  },
  {
    what: 'audit page: the page-level newest link (className aside) and the end',
    path: auditPageSrc,
    from: '{!feed?.ok && cursor !== null && !expired && (',
    to: pageEnd,
    normal: withoutBack,
    digest: '803cebcbf8589a4b9e0ace25b6cc15bacf8a3776064a4f3c80d12b0ddced0332',
  },
  {
    what: 'roles view: types, helpers, ReasonCounter, Unavailable, props, state, refs and effects',
    path: rolesView,
    from: 'export type RoleChangeResult',
    to: 'const dates = new Intl.DateTimeFormat(',
    digest: 'dc73dca87afca2332a7bec641084affeb37894e6ff7dd476f0ff989b0546fb0d',
  },
  {
    what: 'roles view: the granted date formatter (long date aside)',
    path: rolesView,
    from: 'const dates = new Intl.DateTimeFormat(',
    to: '});',
    inclusive: true,
    normal: longToMedium,
    digest: 'b1b4b35c575e5f5519e32685f343d3b74b62c4d9b8c707557696e9890f720545',
  },
  {
    what: 'roles view: the unavailable branch, review, revokeFromRow, confirm, ids and closeDialog',
    path: rolesView,
    from: 'if (!holders) return <Unavailable t={t} />;',
    to: '\n  return (\n',
    digest: '4e5e0e793a892db9fdec3e96272e601c56bf735ef10ce1851dd3937a68a49eb1',
  },
  {
    what: 'roles view: the holders table and empty text',
    path: rolesView,
    from: '{holders.length === 0 ? (',
    to: /\n {6}<\//,
    digest: 'eb4f96a5b37a1e465007bec32ee254a3dcd1841069b93503ad920cbdbe9d0434',
  },
  {
    what: 'roles view: the change form',
    path: rolesView,
    from: '<form',
    to: '</form>',
    inclusive: true,
    digest: '7827fdaa6d9c4dcc9f0ac5c8454643120527a249b1de75bc1d12b73668fe6d72',
  },
  {
    what: 'roles view: the result line',
    path: rolesView,
    from: 'ref={resultRef}',
    to: '</p>',
    inclusive: true,
    digest: 'dc53948c28485da8a346fd194feb15e66c5f0341f3a600074f7200ecdca056a9',
  },
  {
    what: 'roles view: the ModalDialog subtree and the end',
    path: rolesView,
    from: '<ModalDialog',
    to: /\n\}\n?$/,
    inclusive: true,
    digest: '54042a67aad1583ec64d0fd0f35da0137576e5cce54e402898b459bdd91c084d',
  },
  {
    what: 'audit view: props, the failed and expired alert',
    path: auditView,
    from: 'export function AuditView({',
    to: 'const times = new Intl.DateTimeFormat(',
    digest: '931e74a7695c51a392fd5960318ede619963b658510a03c9a576e5b62e884c5f',
  },
  {
    what: 'audit view: the time formatter (long date aside)',
    path: auditView,
    from: 'const times = new Intl.DateTimeFormat(',
    to: '});',
    inclusive: true,
    normal: longToMedium,
    digest: '0f881e348e0bb30ac9a6aa18c6ec2a8d312822b917108d7f8f691192286ca73f',
  },
  {
    what: 'audit view: none, id, by, numbers, signed, short, details and review',
    path: auditView,
    from: 'const none = (',
    to: '\n  return (\n',
    digest: 'ced89707dbf68e0323b141976bb70856aa43e693772c1c66b5def56c8311c096',
  },
  {
    what: 'audit view: the empty text and the table',
    path: auditView,
    from: '{feed.events.length === 0 ? (',
    to: '{(feed.nextCursor || older) && (',
    digest: 'cafef2aef573c30d370f04db7b52e3532025cef8fbf4a80959087149a54ac121',
  },
  {
    what: 'audit view: the pager',
    path: auditView,
    from: '{(feed.nextCursor || older) && (',
    to: '</p>\n      )}',
    inclusive: true,
    digest: '6efd202ad708e6c01aff9c6976a6e0c19fa57d4dfc83b6b52886b1c8c48ea678',
  },
];

test('AC1-AC4: the reads, admin check, refusal mapping, view props, every handler, ref, live region, the form, the dialog, the audit helpers, table and pager are unchanged', () => {
  for (const piece of pieces) {
    const slice = between(
      read(piece.path),
      piece.from,
      piece.to,
      piece.inclusive,
    );
    assert.equal(
      sha((piece.normal ?? ((t: string) => t))(slice)),
      piece.digest,
      `${piece.path}: ${piece.what}`,
    );
  }
});

test('AC1/AC2: the pages keep the reads, the admin check, the sign-in next paths and the view props (source)', () => {
  const roles = read(rolesPageSrc);
  for (const re of [
    /Promise\.all\(\[\s*getPreferences\(\),\s*getAdminMe\(\),\s*getRoleHolders\(\),?\s*\]\)/,
    /const admin = me\.ok && me\.data\.roles\.admin;/,
    /const holders = admin \? result : null;/,
    /\{admin && <p\b[^>]*>\{t\.rolesPage\.intro\}<\/p>\}/,
    /\{me\.ok && \(\s*<AdminNav locale=\{locale\} roles=\{me\.data\.roles\} current="roles" \/>\s*\)\}/,
    /next="\/admin\/roles"/,
    /holders=\{holders\?\.ok \? holders\.data\.holders : null\}/,
    /actions=\{\{ changeRole: changeRoleAction \}\}/,
  ])
    assert.match(roles, re, `roles page: ${re}`);
  assert.equal(roles.match(/Promise\.all\(/g)?.length, 1, 'one Promise.all');
  const audit = read(auditPageSrc);
  for (const re of [
    /const params = await searchParams;/,
    /const cursor = typeof params\.cursor === 'string' \? params\.cursor : null;/,
    /Promise\.all\(\[\s*getPreferences\(\),\s*getAdminMe\(\),\s*getAuditFeed\(cursor\),?\s*\]\)/,
    /const admin = me\.ok && me\.data\.roles\.admin;/,
    /const feed = admin \? result : null;/,
    /const expired =\s*cursor !== null && feed\?\.ok === false && feed\.error === 'invalid_request';/,
    /\{admin && <p\b[^>]*>\{t\.auditPage\.intro\}<\/p>\}/,
    /\{me\.ok && \(\s*<AdminNav locale=\{locale\} roles=\{me\.data\.roles\} current="audit" \/>\s*\)\}/,
    /next="\/admin\/audit"/,
    /feed=\{feed\?\.ok \? feed\.data : null\}/,
    /older=\{cursor !== null\}/,
    /expired=\{expired\}/,
    /\{!feed\?\.ok && cursor !== null && !expired && \(/,
  ])
    assert.match(audit, re, `audit page: ${re}`);
  assert.equal(audit.match(/Promise\.all\(/g)?.length, 1, 'one Promise.all');
  // The page-level newest link: one Link to /admin/audit with the newest
  // text and className="admin-back", attributes in any order.
  const newest = [
    ...audit.matchAll(/<Link\b([^>]*)>\s*\{t\.auditPage\.newest\}\s*<\/Link>/g),
  ];
  assert.equal(newest.length, 1, 'one page-level newest link');
  assert.match(newest[0]![1]!, /\shref="\/admin\/audit"/);
  assert.match(newest[0]![1]!, /\sclassName="admin-back"/);
  for (const src of [roles, audit]) {
    const mapping =
      /error=\{\s*me\.ok\s*\?\s*'forbidden'\s*:\s*me\.error === 'unauthenticated'\s*\?\s*'unauthenticated'\s*:\s*me\.error === 'forbidden'\s*\?\s*'forbidden'\s*:\s*'unavailable'\s*\}/;
    assert.match(src, mapping, 'the refusal mapping');
  }
});

test('AC3: the roles view keeps its exports, handlers, focus moves, live regions and the Review -> dialog -> Confirm flow', () => {
  const src = read(rolesView);
  for (const re of [
    /^'use client';/,
    /export type RoleChangeResult =/,
    /export type RolesActions = \{\s*changeRole: \(change: RoleChangeBody\) => Promise<RoleChangeResult>;\s*\};/,
    /export function RolesView\(\{\s*locale,\s*holders,\s*actions,?\s*\}/,
    /const retryable = \(error: AdminRoleError\) =>\s*error === 'rate_limited' \|\| error === 'unavailable';/,
    /const userErrors: AdminRoleError\[\] = \['user_not_found', 'self_change'\];/,
    /function review\(event: FormEvent<HTMLFormElement>\)/,
    /function revokeFromRow\(holder: RoleHolder\)/,
    /function confirm\(\)/,
    /const result = await actions\.changeRole\(change\.data\);/,
    /open=\{pending !== null\}/,
    /onClose=\{closeDialog\}/,
    /className="admin-modal"/,
    /onClick=\{\(\) => revokeFromRow\(holder\)\}/,
    /onSubmit=\{review\}/,
    /<Button\s+onClick=\{confirm\}/,
  ])
    assert.match(src, re, String(re));
  assert.equal(
    src.match(/<Card\b/g)?.length,
    2,
    'two Cards: holders and change',
  );
  assert.equal(src.match(/<ModalDialog\b/g)?.length, 1, 'one dialog');
  assert.equal(src.match(/onKeyDown=\{oneLine\}/g)?.length, 2);
  assert.equal(src.match(/<ReasonCounter\b/g)?.length, 2);
  // The dialog stays outside both cards: it follows the second </Card>.
  assert.ok(
    src.lastIndexOf('</Card>') < src.indexOf('<ModalDialog'),
    'the dialog follows the cards',
  );
});

test('AC4: the audit view keeps its export, props, the alert branch with no card, the helpers, the table and the pager', () => {
  const src = read(auditView);
  for (const re of [
    /export function AuditView\(\{\s*locale,\s*feed,\s*older = false,\s*expired = false,?\s*\}/,
    /if \(!feed\)\s*return \(\s*<p className="alert" role="alert">/,
    /signDisplay: 'exceptZero'/,
    /<table className="admin-table admin-audit-table">/,
    /<caption className="visually-hidden">\{a\.caption\}<\/caption>/,
  ])
    assert.match(src, re, String(re));
  assert.equal(src.match(/<Card\b/g)?.length, 1, 'one Card');
  assert.ok(
    src.indexOf('<Card') > src.indexOf('if (!feed)'),
    'the alert branch has no card',
  );
});

test('AC1/AC2: generateMetadata keeps the roles and audit titles', async () => {
  for (const locale of locales) {
    state.locale = locale;
    const t = await copy(locale);
    const roles = (await load(rolesPath)) as {
      generateMetadata: () => Promise<{ title: string }>;
    };
    assert.deepEqual(await roles.generateMetadata(), {
      title: t.rolesPage.title,
    });
    const audit = (await load(auditPath)) as {
      generateMetadata: () => Promise<{ title: string }>;
    };
    assert.deepEqual(await audit.generateMetadata(), {
      title: t.auditPage.title,
    });
  }
});

test('AC1/AC2: the roles page reads /v1/admin/me and /v1/admin/roles; the audit page reads /v1/admin/me and the feed with the string cursor only; nothing is written', async () => {
  const r = await renderRoles('en', rolesApi(holdersBody));
  assert.deepEqual(callsOf(r.calls), [
    'GET /v1/admin/me',
    'GET /v1/admin/roles',
  ]);
  const refused = await renderRoles('en', rolesApi(403, notAdmin));
  assert.deepEqual(callsOf(refused.calls), [
    'GET /v1/admin/me',
    'GET /v1/admin/roles',
  ]);
  const a = await renderAudit('en', auditApi(feed()));
  assert.deepEqual(callsOf(a.calls), [
    'GET /v1/admin/audit',
    'GET /v1/admin/me',
  ]);
  const older = await renderAudit('en', auditApi(feed()), pageCursor);
  assert.deepEqual(callsOf(older.calls), [
    `GET /v1/admin/audit?cursor=${encodeURIComponent(pageCursor)}`,
    'GET /v1/admin/me',
  ]);
  const twice = await renderAudit('en', auditApi(feed()), ['a', 'b']);
  assert.deepEqual(callsOf(twice.calls), [
    'GET /v1/admin/audit',
    'GET /v1/admin/me',
  ]);
  for (const call of [...r.calls, ...a.calls, ...older.calls])
    assert.equal(call.method, 'GET', 'the pages only read');
});

test('AC1/AC2/AC31: a non-admin, a signed-out visitor and an unavailable /v1/admin/me get one refusal, with its link, and no card, table, form, input, button or intro', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const cases: [string, string, string | null][] = [
      // [state, refusal text, link href]
      ['roles not an admin', t.errors.forbidden!, null],
      ['roles me forbidden', t.errors.forbidden!, null],
      [
        'roles me unauthenticated',
        t.errors.unauthenticated!,
        '/login?next=%2Fadmin%2Froles',
      ],
      [
        'roles signed out',
        t.errors.unauthenticated!,
        '/login?next=%2Fadmin%2Froles',
      ],
      ['roles me unavailable', t.errors.unavailable!, ''],
      ['audit not an admin', t.errors.forbidden!, null],
      ['audit me forbidden', t.errors.forbidden!, null],
      [
        'audit signed out',
        t.auditPage.signInNeeded!,
        '/login?next=%2Fadmin%2Faudit',
      ],
      ['audit me unavailable', t.auditPage.unavailable!, ''],
    ];
    for (const [name, text, href] of cases) {
      const html = await pageOf(locale, stateNamed(name));
      const what = `${locale} ${name}`;
      const list = alerts(html);
      assert.equal(list.length, 1, `${what}: one alert`);
      assert.ok(list[0]!.text.startsWith(text), `${what}: ${text}`);
      const alertLinks = links(list[0]!.inner);
      if (href === null) assert.equal(alertLinks.length, 0, `${what}: no link`);
      else {
        assert.equal(alertLinks.length, 1, `${what}: one link`);
        assert.equal(alertLinks[0]!.href, href, `${what}: ${href}`);
      }
      assert.equal(hasClass(html, 'admin-card'), false, `${what}: no card`);
      assert.doesNotMatch(
        html,
        /<section\b|<table\b|<form\b|<input\b|<select\b|<textarea\b|<dialog\b/i,
        `${what}: no card, table, form, field or dialog`,
      );
      assert.equal(buttons(html).length, 0, `${what}: no button`);
      assert.equal(
        hasClass(html, 'admin-header-intro'),
        false,
        `${what}: no intro`,
      );
      for (const intro of [t.rolesPage.intro!, t.auditPage.intro!])
        assert.equal(textOf(html).includes(intro), false, `${what}: intro`);
      assert.equal(
        links(html).some((a) => a.cls.split(/\s+/).includes('admin-back')),
        false,
        `${what}: no page-level newest link`,
      );
    }
  }
});

test('AC1/AC15: a failed holders read shows one alert with the reload link for an admin, and no card, table, form or button', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const html = await rolesPage(locale, rolesApi(500));
    const list = alerts(html);
    assert.equal(list.length, 1);
    assert.ok(list[0]!.text.startsWith(t.errors.unavailable!));
    const reload = links(list[0]!.inner);
    assert.equal(reload.length, 1);
    assert.equal(reload[0]!.href, '', 'reload link');
    assert.equal(hasClass(html, 'admin-card'), false);
    assert.doesNotMatch(html, /<section\b|<table\b|<form\b|<dialog\b/i);
    assert.equal(buttons(html).length, 0);
    assert.ok(hasClass(html, 'admin-header-intro'), 'an admin keeps the intro');
    assert.ok(hasClass(html, 'admin-subnav'), 'and the sub-nav');
  }
});

test('AC2/AC20: a failed feed shows one alert and no card; an expired cursor links to the newest events inside the alert; another cursor failure adds the page-level a.admin-back link', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const a = t.auditPage;
    const subnavLinks = (html: string) =>
      allByClass(html, 'admin-subnav').flatMap((nav) => links(nav));
    const outsideNav = (html: string) =>
      links(html).filter(
        (l) => !subnavLinks(html).some((n) => n.attrs === l.attrs),
      );
    // Failed without a cursor: unavailable + reload, nothing else.
    const failed = await auditPage(locale, auditApi(500));
    let list = alerts(failed);
    assert.equal(list.length, 1, `${locale} failed: one alert`);
    assert.ok(list[0]!.text.startsWith(a.unavailable!));
    assert.deepEqual(
      links(list[0]!.inner).map((l) => l.href),
      [''],
      `${locale} failed: the reload link`,
    );
    assert.equal(outsideNav(failed).length, 1, `${locale}: only the reload`);
    // Expired: the expired text with one Link to /admin/audit in the alert.
    const expired = await auditPage(
      locale,
      auditApi(problem(400, 'invalid_request')),
      pageCursor,
    );
    list = alerts(expired);
    assert.equal(list.length, 1, `${locale} expired: one alert`);
    assert.ok(list[0]!.text.startsWith(a.expired!));
    const inAlert = links(list[0]!.inner);
    assert.equal(inAlert.length, 1);
    assert.equal(inAlert[0]!.href, '/admin/audit');
    assert.equal(inAlert[0]!.text, a.newest);
    assert.equal(outsideNav(expired).length, 1, `${locale}: no second link`);
    // Another failure on an older page: unavailable + reload, then the
    // page-level newest link with the 86a back-link class.
    const cursorFailed = await auditPage(locale, auditApi(500), pageCursor);
    list = alerts(cursorFailed);
    assert.equal(list.length, 1);
    assert.ok(list[0]!.text.startsWith(a.unavailable!));
    const back = outsideNav(cursorFailed).filter((l) => l.text === a.newest);
    assert.equal(back.length, 1, `${locale}: one page-level newest link`);
    assert.equal(back[0]!.href, '/admin/audit');
    assert.ok(
      back[0]!.cls.split(/\s+/).includes('admin-back'),
      `${locale}: a.admin-back`,
    );
    assert.ok(
      cursorFailed.indexOf(back[0]!.attrs) >
        cursorFailed.indexOf(list[0]!.inner),
      `${locale}: after the alert`,
    );
    for (const html of [failed, expired, cursorFailed]) {
      assert.equal(hasClass(html, 'admin-card'), false, `${locale}: no card`);
      assert.doesNotMatch(html, /<section\b|<table\b/i);
      assert.equal(hasClass(html, 'admin-pager'), false, `${locale}: pager`);
      assert.ok(hasClass(html, 'admin-header-intro'), `${locale}: intro`);
    }
  }
});

// --- AC 7, 8, 9: page root and header ----------------------------------------

test('AC7/AC8: both pages are div.admin-page.admin-content whose header holds the eyebrow, then one h1, then the intro for an admin only', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const pages: [string, string, string, string | null][] = [];
    for (const s of [...rolesStates, ...auditStates]) {
      const isAdmin = s.api.me === admin && !s.api.signedOut;
      const page = s.kind === 'roles' ? t.rolesPage : t.auditPage;
      pages.push([
        s.name,
        await pageOf(locale, s),
        page.title!,
        isAdmin ? page.intro! : null,
      ]);
    }
    for (const [name, html, title, intro] of pages) {
      const what = `${locale} ${name}`;
      assert.equal(tagName(html), 'div', `${what}: the root is a div`);
      const root = classesOf(tagOf(html));
      for (const cls of ['admin-page', 'admin-content'])
        assert.ok(root.includes(cls), `${what}: root .${cls}`);
      const headerTags = tags(html, 'header');
      assert.equal(headerTags.length, 1, `${what}: one header`);
      assert.ok(
        classesOf(headerTags[0]!).includes('admin-header'),
        `${what}: header.admin-header`,
      );
      assert.ok(
        tagOf(html.slice(tagOf(html).length))
          .toLowerCase()
          .startsWith('<header'),
        `${what}: the header comes first`,
      );
      const header = outer(html, html.search(/<header\b/i));
      // The eyebrow: a hidden dot span, then the 86a text.
      const brow = byClass(header, 'eyebrow');
      assert.equal(tagName(brow), 'div', `${what}: div.eyebrow`);
      const dot = brow.slice(tagOf(brow).length).match(/^<span\b[^>]*>/i)?.[0];
      assert.ok(
        dot && attr(dot, 'aria-hidden') === 'true',
        `${what}: hidden dot`,
      );
      assert.equal(textOf(brow), eyebrow[locale], `${what}: eyebrow text`);
      const h1s = [...header.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)];
      assert.equal(h1s.length, 1, `${what}: one h1 in the header`);
      assert.equal(textOf(h1s[0]![1]!), title, `${what}: h1 text`);
      assert.ok(header.indexOf(brow) < h1s[0]!.index, `${what}: eyebrow first`);
      const paragraphs = [...header.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/gi)];
      if (intro !== null) {
        assert.equal(paragraphs.length, 1, `${what}: one intro`);
        assert.ok(
          classesOf(`<p${paragraphs[0]![1]}>`).includes('admin-header-intro'),
          `${what}: p.admin-header-intro`,
        );
        assert.equal(textOf(paragraphs[0]![2]!), intro, `${what}: intro`);
        assert.ok(paragraphs[0]!.index > h1s[0]!.index, `${what}: after h1`);
      } else
        assert.equal(paragraphs.length, 0, `${what}: no intro for a non-admin`);
      const rest = header
        .slice(tagOf(header).length, -'</header>'.length)
        .replace(brow, '')
        .replace(h1s[0]![0], '')
        .replace(paragraphs[0]?.[0] ?? '', '');
      assert.equal(rest.trim(), '', `${what}: nothing else in the header`);
    }
  }
});

test('AC7/AC8: the sub-navigation follows the header, before the content, only when /v1/admin/me succeeds, with the current tab', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    for (const [s, current] of [
      [stateNamed('roles 3 holders'), t.rolesPage.title],
      [stateNamed('roles holders failed'), t.rolesPage.title],
      [stateNamed('roles not an admin'), t.rolesPage.title],
      [stateNamed('audit 14 events'), t.auditPage.title],
      [stateNamed('audit feed failed'), t.auditPage.title],
      [stateNamed('audit not an admin'), t.auditPage.title],
    ] as const) {
      const html = await pageOf(locale, s);
      const what = `${locale} ${s.name}`;
      const end = html.search(/<\/header>/i);
      const nav = indexOfClass(html, 'admin-subnav');
      assert.ok(nav > end, `${what}: sub-nav after the header`);
      const content = Math.min(
        ...[
          indexOfClass(html, 'admin-card'),
          html.search(/role="alert"/i),
        ].filter((i) => i >= 0),
      );
      assert.ok(nav < content, `${what}: sub-nav before the content`);
      if (s.api.me !== admin) continue;
      const tab = links(byClass(html, 'admin-subnav')).find(
        (l) => attr(l.attrs, 'aria-current') === 'page',
      );
      assert.ok(tab, `${what}: a current tab`);
      assert.ok(
        current === t.rolesPage.title
          ? tab.href === '/admin/roles'
          : tab.href === '/admin/audit',
        `${what}: the current tab`,
      );
    }
    for (const name of [
      'roles me forbidden',
      'roles me unauthenticated',
      'roles signed out',
      'roles me unavailable',
      'audit me forbidden',
      'audit signed out',
      'audit me unavailable',
    ])
      assert.equal(
        hasClass(await pageOf(locale, stateNamed(name)), 'admin-subnav'),
        false,
        `${locale} ${name}: no sub-nav`,
      );
  }
});

// --- AC 10, 11, 12: cards -----------------------------------------------------

type CardSpec = { kind: string; icon: string };
const holdersCard: CardSpec = { kind: 'admin-holders-card', icon: 'user' };
const roleCard: CardSpec = { kind: 'admin-role-card', icon: 'lock' };
const feedCard: CardSpec = { kind: 'admin-feed-card', icon: 'info' };
/** The card `section` of `spec.kind` labelled by an h2 holding `title`. */
async function checkCard(
  html: string,
  spec: CardSpec,
  title: string,
  what: string,
) {
  const cards = allByClass(html, 'admin-card').filter((c) =>
    classesOf(tagOf(c)).includes(spec.kind),
  );
  assert.equal(cards.length, 1, `${what}: one .${spec.kind}`);
  const card = cards[0]!;
  const open = tagOf(card);
  assert.equal(tagName(card), 'section', `${what}: a section`);
  for (const cls of ['ui-card', 'admin-card', spec.kind])
    assert.ok(classesOf(open).includes(cls), `${what}: .${cls}`);
  const h2 = h2ById(card, attr(open, 'aria-labelledby'));
  assert.equal(textOf(h2.inner), title, `${what}: h2 "${title}"`);
  assert.equal((card.match(/<h2\b/gi) ?? []).length, 1, `${what}: one h2`);
  // The head is the card's first child: the icon, then the h2.
  const inner = card.slice(open.length);
  assert.match(inner, /^<div\b/i, `${what}: the card starts with its head`);
  const head = outer(inner, 0);
  assert.ok(
    classesOf(tagOf(head)).includes('admin-card-head'),
    `${what}: div.admin-card-head`,
  );
  assert.ok(head.includes(h2.whole), `${what}: the h2 is in the head`);
  const icons = svgs(head);
  assert.equal(icons.length, 1, `${what}: one icon in the head`);
  assert.equal(
    icons[0]!.drawing,
    await iconDrawing(spec.icon),
    `${what}: ${spec.icon} icon`,
  );
  assert.ok(
    icons[0]!.at < head.indexOf(h2.whole),
    `${what}: icon before the h2`,
  );
  assert.doesNotMatch(h2.inner, /<svg\b/i, `${what}: icon outside the h2`);
  assert.ok(allIconsHidden(head), `${what}: icon hidden`);
  assert.equal(
    hasClass(head, 'ui-status-badge'),
    false,
    `${what}: no chip in the head`,
  );
  assert.equal(
    textOf(head.replace(h2.whole, '')),
    '',
    `${what}: nothing else in the head`,
  );
  return {
    card,
    head,
    body: inner.slice(head.length, -'</section>'.length),
  };
}
/** The direct children of `html`, as whole elements. */
function children(html: string) {
  const out: string[] = [];
  let rest = html.trim();
  while (rest) {
    assert.match(rest, /^</, `an element, not text: ${rest.slice(0, 40)}`);
    const el = outer(rest, 0);
    out.push(el);
    rest = rest.slice(el.length).trim();
  }
  return out;
}

test('AC10/AC13: the roles page shows the holders Card (user icon) with only the table, then the change Card (lock icon) with the form then the result line; the dialog follows, closed and empty', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const p = t.rolesPage;
    const html = await rolesPage(locale, rolesApi(holdersBody));
    const holders = await checkCard(
      html,
      holdersCard,
      p.holdersTitle!,
      `${locale} holders`,
    );
    const change = await checkCard(
      html,
      roleCard,
      p.changeTitle!,
      `${locale} change`,
    );
    assert.equal(allByClass(html, 'admin-card').length, 2, `${locale}: 2`);
    assert.ok(html.indexOf(holders.card) < html.indexOf(change.card));
    // The cards stack: the change card follows the holders card directly.
    assert.match(
      html.slice(html.indexOf(holders.card) + holders.card.length),
      /^\s*<section\b/i,
    );
    const hb = children(holders.body);
    assert.equal(hb.length, 1, `${locale}: holders card holds the table`);
    assert.ok(classesOf(tagOf(hb[0]!)).includes('admin-table-wrap'));
    assert.match(hb[0]!, /<caption class="visually-hidden">/);
    assert.ok(textOf(hb[0]!).includes(p.holdersTitle!), 'caption text');
    const cb = children(change.body);
    assert.equal(cb.length, 2, `${locale}: form, then the result line`);
    assert.equal(tagName(cb[0]!), 'form');
    for (const cls of ['admin-form', 'admin-role-form'])
      assert.ok(classesOf(tagOf(cb[0]!)).includes(cls), `form.${cls}`);
    assert.match(tagOf(cb[0]!), /\snovalidate=""/i, 'noValidate');
    const result = tagOf(cb[1]!);
    assert.equal(tagName(cb[1]!), 'p');
    assert.equal(attr(result, 'role'), 'status');
    assert.equal(attr(result, 'aria-live'), 'polite');
    assert.equal(attr(result, 'tabindex'), '-1');
    assert.deepEqual(classesOf(result), ['admin-result'], 'no error yet');
    assert.equal(textOf(cb[1]!), '', 'empty result line');
    // The confirmation dialog: after the cards, closed, with no content.
    const at = html.search(/<dialog\b/i);
    assert.ok(at > html.indexOf(change.card), `${locale}: dialog after`);
    const dialog = outer(html, at);
    assert.doesNotMatch(tagOf(dialog), /\sopen(=|\s|>)/i, 'closed');
    assert.ok(classesOf(tagOf(dialog)).includes('admin-modal'));
    assert.doesNotMatch(dialog, /<dl\b|<textarea\b|admin-dialog-actions/i);
    assert.equal(
      buttons(dialog).some((b) => b.text === p.confirm),
      false,
      'no Confirm while closed',
    );
  }
});

test('AC10: no holders says so in the holders card, with no table and no Revoke; the change form stays', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const p = t.rolesPage;
    const html = await rolesPage(locale, rolesApi(noHolders));
    const holders = await checkCard(
      html,
      holdersCard,
      p.holdersTitle!,
      `${locale} holders`,
    );
    const hb = children(holders.body);
    assert.equal(hb.length, 1);
    assert.equal(tagName(hb[0]!), 'p');
    assert.equal(textOf(hb[0]!), p.noHolders);
    assert.doesNotMatch(html, /<table\b/i);
    const change = await checkCard(
      html,
      roleCard,
      p.changeTitle!,
      `${locale} change`,
    );
    assert.match(change.body, /^\s*<form\b/i);
    assert.equal(
      buttons(withoutDialog(html)).filter((b) => b.text.startsWith(p.revoke!))
        .length,
      0,
    );
  }
});

test('AC11/AC19: the audit page shows one feed Card (info icon) titled "Audit events" with the table, then the pager when there is one', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const a = t.auditPage;
    for (const [name, pager] of [
      ['audit 14 events', 0],
      ['audit show older', 1],
      ['audit both pager links', 2],
    ] as const) {
      const html = await pageOf(locale, stateNamed(name));
      const what = `${locale} ${name}`;
      const card = await checkCard(html, feedCard, a.caption!, what);
      assert.equal(allByClass(html, 'admin-card').length, 1, `${what}: 1`);
      const body = children(card.body);
      assert.equal(body.length, pager ? 2 : 1, `${what}: table (+ pager)`);
      assert.ok(classesOf(tagOf(body[0]!)).includes('admin-table-wrap'));
      const table = outer(body[0]!, body[0]!.search(/<table\b/i));
      for (const cls of ['admin-table', 'admin-audit-table'])
        assert.ok(classesOf(tagOf(table)).includes(cls), `${what}: ${cls}`);
      assert.match(
        table,
        new RegExp(
          `<caption class="visually-hidden">${escapeRe(a.caption!)}</caption>`,
        ),
        `${what}: the caption stays`,
      );
      if (pager) {
        assert.equal(tagName(body[1]!), 'p');
        assert.deepEqual(classesOf(tagOf(body[1]!)), ['admin-pager']);
      }
    }
  }
});

test('AC11: an empty feed says so in the feed card; on an older page the pager keeps "Back to the newest events"', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const a = t.auditPage;
    const empty = await auditPage(locale, auditApi(emptyFeed));
    const card = await checkCard(empty, feedCard, a.caption!, `${locale}`);
    const body = children(card.body);
    assert.equal(body.length, 1);
    assert.equal(tagName(body[0]!), 'p');
    assert.equal(textOf(body[0]!), a.empty);
    assert.doesNotMatch(empty, /<table\b/i);
    const older = await auditPage(locale, auditApi(emptyFeed), pageCursor);
    const olderCard = await checkCard(older, feedCard, a.caption!, locale);
    const olderBody = children(olderCard.body);
    assert.equal(olderBody.length, 2);
    assert.equal(textOf(olderBody[0]!), a.empty);
    assert.deepEqual(
      links(olderBody[1]!).map((l) => [l.href, l.text]),
      [['/admin/audit', a.newest]],
    );
  }
});

test('AC11/AC23: no section.admin-card without ui-card in any state, and no <section in the roles and audit sources; the views import AppIcon and Card', async () => {
  for (const { name, locale, html } of await everyState())
    for (const section of tags(html, 'section'))
      if (classesOf(section).includes('admin-card'))
        assert.ok(
          classesOf(section).includes('ui-card'),
          `${locale} ${name}: ${section}`,
        );
  for (const path of changedSources.slice(0, 6))
    assert.doesNotMatch(read(path), /<section\b/, `${path}: no raw section`);
  for (const path of [rolesView, auditView])
    assert.match(
      read(path),
      /import \{[^}]*\bAppIcon\b[^}]*\bCard\b[^}]*\} from '@elzero\/ui'|import \{[^}]*\bCard\b[^}]*\bAppIcon\b[^}]*\} from '@elzero\/ui'/,
      `${path} imports AppIcon and Card`,
    );
});

// --- AC 13, 14: roles details ---------------------------------------------------

test('AC13: the holders table keeps four columns, mono ids, plain-text roles, the date or "not recorded", and an outlined Revoke only on grantable rows', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const p = t.rolesPage;
    const html = withoutDialog(await rolesPage(locale, rolesApi(holdersBody)));
    const table = outer(html, html.search(/<table\b/i));
    assert.deepEqual(
      [...table.matchAll(/<th\b([^>]*)>([\s\S]*?)<\/th>/gi)].map((m) => [
        attr(m[1]!, 'scope'),
        textOf(m[2]!),
      ]),
      [p.userColumn, p.roleColumn, p.grantedColumn, p.actionColumn].map(
        (label) => ['col', label],
      ),
    );
    const rows = [...table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].slice(1);
    assert.equal(rows.length, 3, `${locale}: three holders`);
    const fmt = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en', {
      dateStyle: 'long',
      timeZone: 'UTC',
    });
    holdersBody.holders.forEach((holder, i) => {
      const what = `${locale} ${holder.role}`;
      const cells = [
        ...rows[i]![1]!.matchAll(/<td\b([^>]*)>([\s\S]*?)<\/td>/gi),
      ];
      assert.deepEqual(
        cells.map((c) => attr(c[1]!, 'data-label')),
        [p.userColumn, p.roleColumn, p.grantedColumn, p.actionColumn],
        `${what}: data-label on every cell`,
      );
      const bdi = /^<bdi\b([^>]*)>([^<]*)<\/bdi>$/i.exec(cells[0]![2]!);
      assert.ok(bdi, `${what}: the id is one bdi`);
      assert.equal(attr(bdi[1]!, 'dir'), 'ltr');
      assert.deepEqual(classesOf(`<b${bdi[1]}>`), ['mono']);
      assert.equal(bdi[2], holder.userId);
      assert.equal(cells[1]![2], t.roles[holder.role], `${what}: plain role`);
      if (holder.grantedAt) {
        const time = /^<time\b([^>]*)>([^<]*)<\/time>$/i.exec(cells[2]![2]!);
        assert.ok(time, `${what}: a time`);
        assert.equal(attr(time[1]!, 'datetime'), holder.grantedAt);
        assert.equal(time[2], fmt.format(new Date(holder.grantedAt)));
      } else
        assert.match(
          cells[2]![2]!,
          new RegExp(`^<span class="hint">${escapeRe(p.notRecorded!)}</span>$`),
          `${what}: not recorded`,
        );
      const action = buttons(cells[3]![2]!);
      if (holder.role === 'admin') {
        assert.equal(action.length, 0, `${what}: no Revoke`);
        assert.match(
          cells[3]![2]!,
          new RegExp(
            `^<span class="hint">${escapeRe(p.ownerManaged!)}</span>$`,
          ),
        );
      } else {
        assert.equal(action.length, 1, `${what}: one Revoke`);
        const cls = action[0]!.cls.split(/\s+/);
        assert.ok(
          cls.includes('ui-button') && cls.includes('ui-button-outlined'),
          `${what}: outlined`,
        );
        assert.equal(cls.includes('ui-button-filled'), false);
        assert.equal(action[0]!.disabled, false);
        assert.equal(
          action[0]!.text,
          `${p.revoke} ${t.roles[holder.role]}, ${holder.userId}`,
          `${what}: Revoke names the role and id`,
        );
        assert.match(
          cells[3]![2]!,
          /<span class="visually-hidden">/,
          `${what}: hidden role and id`,
        );
      }
    });
  }
});

test('AC14: the change form keeps the mono User ID, the four grantable roles, two radios, the one-line reason and a filled "Review the change"', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const p = t.rolesPage;
    const html = await rolesPage(locale, rolesApi(holdersBody));
    const form = outer(html, html.search(/<form\b/i));
    const inputs = tags(form, 'input');
    const user = inputs.find((i) => attr(i, 'name') === 'userId');
    assert.ok(user, `${locale}: the User ID input`);
    assert.deepEqual(classesOf(user), ['mono']);
    assert.equal(attr(user, 'dir'), 'ltr');
    assert.equal(attr(user, 'maxlength'), '36');
    assert.match(user, /\srequired=""/i);
    const radios = inputs.filter((i) => attr(i, 'type') === 'radio');
    assert.deepEqual(
      radios.map((r) => [attr(r, 'name'), attr(r, 'value')]),
      [
        ['enabled', 'grant'],
        ['enabled', 'revoke'],
      ],
    );
    assert.match(form, /<fieldset class="admin-choice">/);
    const options = [...form.matchAll(/<option\b([^>]*)>([^<]*)<\/option>/gi)];
    assert.deepEqual(
      options.map((o) => attr(o[1]!, 'value')),
      ['', 'editor', 'publisher', 'reviewer', 'moderator'],
    );
    const reason = tags(form, 'textarea');
    assert.equal(reason.length, 1);
    assert.equal(attr(reason[0]!, 'dir'), 'auto');
    assert.equal(attr(reason[0]!, 'maxlength'), '1000');
    const submit = buttons(form);
    assert.equal(submit.length, 1, `${locale}: one button in the form`);
    assert.equal(submit[0]!.text, p.review);
    assert.equal(submit[0]!.type, 'submit');
    const cls = submit[0]!.cls.split(/\s+/);
    assert.ok(cls.includes('ui-button') && cls.includes('ui-button-filled'));
  }
});

// --- AC 17, 19: audit details ---------------------------------------------------

test('AC17: the feed keeps nine column headers, a data-label on every cell, ids in bdi[dir=ltr].mono, reasons in bdi[dir=auto], the action labels and the dash for empty cells', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const a = t.auditPage;
    const html = await auditPage(locale, auditApi(feed()));
    const table = outer(html, html.search(/<table\b/i));
    const columns = [
      a.timeColumn,
      a.actionColumn,
      a.byColumn,
      a.targetColumn,
      a.roleColumn,
      a.versionColumn,
      a.reasonColumn,
      a.reviewColumn,
      a.detailsColumn,
    ];
    assert.deepEqual(
      [...table.matchAll(/<th\b([^>]*)>([\s\S]*?)<\/th>/gi)].map((m) => [
        attr(m[1]!, 'scope'),
        textOf(m[2]!),
      ]),
      columns.map((c) => ['col', c]),
    );
    const rows = [...table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].slice(1);
    assert.equal(rows.length, events.length, `${locale}: one row per event`);
    rows.forEach((row, i) => {
      const e = events[i]! as Json & { action: string };
      const what = `${locale} ${e.action}`;
      const cells = [...row[1]!.matchAll(/<td\b([^>]*)>([\s\S]*?)<\/td>/gi)];
      assert.deepEqual(
        cells.map((c) => attr(c[1]!, 'data-label')),
        columns,
        `${what}: data-label on every cell`,
      );
      assert.equal(textOf(cells[1]![2]!), t.actions[e.action], what);
    });
    // Every full id sits alone in a bdi[dir=ltr].mono; the review and XP
    // entry ids are 8-character short ids with the full id as the title.
    const bdis = [...table.matchAll(/<bdi\b([^>]*)>([^<]*)<\/bdi>/gi)].map(
      (m) => ({ attrs: m[1]!, text: m[2]! }),
    );
    for (const id of [actorId, editorId, moderatorId, learnerId, versionId]) {
      const found = bdis.filter((b) => b.text === id);
      assert.ok(found.length > 0, `${locale}: ${id} shown`);
      for (const b of found) {
        assert.equal(attr(b.attrs, 'dir'), 'ltr', id);
        assert.deepEqual(classesOf(`<b${b.attrs}>`), ['mono'], id);
      }
    }
    for (const id of [reviewId, ledgerId]) {
      const found = bdis.filter((b) => attr(b.attrs, 'title') === id);
      assert.ok(found.length > 0, `${locale}: ${id} as a short id`);
      for (const b of found) {
        assert.equal(attr(b.attrs, 'dir'), 'ltr');
        assert.deepEqual(classesOf(`<b${b.attrs}>`), ['mono']);
        assert.equal(b.text, `${id.slice(0, 8)}\u2026`);
      }
    }
    for (const reason of events.map((e) => e.reason).filter(Boolean)) {
      const found = bdis.filter((b) => b.text === reason);
      assert.equal(found.length, 1, `${locale}: reason ${String(reason)}`);
      assert.equal(attr(found[0]!.attrs, 'dir'), 'auto');
    }
    assert.ok(
      textOf(table).includes(a.owner!) && textOf(table).includes(a.noAccount!),
      `${locale}: owner and no-account actors`,
    );
    assert.match(
      table,
      new RegExp(
        `<span aria-hidden="true">\u2013</span><span class="visually-hidden">${escapeRe(a.none!)}</span>`,
      ),
      `${locale}: the dash and hidden "None"`,
    );
  }
});

test('AC19: the pager keeps its links, order and hrefs: newest at the start on an older page, then "Show older" with the encoded cursor', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const a = t.auditPage;
    const pagerLinks = async (s: PageState) =>
      links(byClass(await pageOf(locale, s), 'admin-pager')).map((l) => [
        l.href,
        l.text,
      ]);
    const olderHref = `/admin/audit?cursor=${encodeURIComponent(nextCursor)}`;
    assert.deepEqual(await pagerLinks(stateNamed('audit show older')), [
      [olderHref, a.older],
    ]);
    assert.deepEqual(await pagerLinks(stateNamed('audit both pager links')), [
      ['/admin/audit', a.newest],
      [olderHref, a.older],
    ]);
    assert.equal(
      hasClass(
        await pageOf(locale, stateNamed('audit 14 events')),
        'admin-pager',
      ),
      false,
      `${locale}: no pager on a single newest page`,
    );
  }
});

// --- AC 21, 22: dates and numbers -----------------------------------------------

test('AC21/AC22: the views format dates with ar-EG or en, a long date in UTC (the feed with a medium time); no medium date; the signed XP format is the only signDisplay', () => {
  const roles = read(rolesView);
  const audit = read(auditView);
  for (const [path, src] of [
    [rolesView, roles],
    [auditView, audit],
  ] as const) {
    assert.match(src, /dateStyle: 'long'/, `${path}: long date`);
    assert.doesNotMatch(src, /dateStyle: 'medium'/, `${path}: no medium date`);
    assert.match(src, /timeZone: 'UTC'/, `${path}: UTC`);
    assert.match(src, /locale === 'ar' \? 'ar-EG' : 'en'/, `${path}: locales`);
  }
  assert.doesNotMatch(roles, /timeStyle/, 'the granted date has no time');
  assert.equal(audit.match(/timeStyle: 'medium'/g)?.length, 1);
  assert.equal(audit.match(/signDisplay/g)?.length, 1);
  assert.doesNotMatch(roles, /signDisplay/);
  for (const path of changedSources.slice(0, 6))
    if (path !== auditView)
      assert.doesNotMatch(read(path), /signDisplay/, path);
  assert.match(
    roles,
    /new Intl\.NumberFormat\(locale === 'ar' \? 'ar-EG' : 'en'\)/,
    'the reason counter',
  );
});

test('AC21: every granted date and audit time is the long UTC date (Arabic-Indic digits, no U+200F); audit times keep their <bdi>UTC</bdi> label', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const tag = locale === 'ar' ? 'ar-EG' : 'en';
    const roleDates = new Intl.DateTimeFormat(tag, {
      dateStyle: 'long',
      timeZone: 'UTC',
    });
    const auditTimes = new Intl.DateTimeFormat(tag, {
      dateStyle: 'long',
      timeStyle: 'medium',
      timeZone: 'UTC',
    });
    const pages: [string, (d: Date) => string][] = [
      [
        await rolesPage(locale, rolesApi(holdersBody)),
        (d) => roleDates.format(d),
      ],
      [
        await auditPage(locale, auditApi(feed())),
        (d) => `${auditTimes.format(d)} <bdi>${t.auditPage.utc}</bdi>`,
      ],
    ];
    for (const [html, expected] of pages) {
      const times = [...html.matchAll(/<time\b([^>]*)>([\s\S]*?)<\/time>/gi)];
      assert.ok(times.length >= 2, `${locale}: dates rendered`);
      for (const m of times) {
        const value = attr(m[1]!, 'datetime');
        assert.ok(value, 'dateTime');
        assert.equal(m[2], expected(new Date(value)), `${locale}: ${value}`);
        if (locale === 'ar') {
          assert.match(m[2]!, /[\u0660-\u0669]/, 'Arabic-Indic digits');
          assert.doesNotMatch(m[2]!, /[0-9]/, 'no Western digits');
        }
        assert.doesNotMatch(m[2]!, /\u200F/, 'no U+200F');
      }
    }
  }
});

// --- AC 23: loading ----------------------------------------------------------

test('AC23: both loading states render the admin-content wrapper with one loading card holding the status line, no h2, label or spinner', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    for (const [path, text] of [
      [loadingPaths[0], t.rolesPage.loading],
      [loadingPaths[1], t.auditPage.loading],
    ] as const) {
      const html = await renderLoading(locale, path);
      const what = `${locale} ${path}`;
      assert.equal(tagName(html), 'div', what);
      const root = classesOf(tagOf(html));
      assert.ok(
        root.includes('admin-page') && root.includes('admin-content'),
        `${what}: root`,
      );
      const inner = html.slice(tagOf(html).length, -'</div>'.length);
      assert.match(inner, /^<section\b/i, `${what}: one card inside the root`);
      const card = outer(inner, 0);
      assert.equal(card, inner, `${what}: only the card`);
      for (const cls of ['ui-card', 'admin-card', 'admin-loading'])
        assert.ok(classesOf(tagOf(card)).includes(cls), `${what}: .${cls}`);
      assert.equal(attr(tagOf(card), 'aria-labelledby'), undefined, what);
      assert.equal(attr(tagOf(card), 'aria-label'), undefined, what);
      const body = card.slice(tagOf(card).length, -'</section>'.length);
      const p = /^<p\b([^>]*)>([^<]*)<\/p>$/i.exec(body);
      assert.ok(p, `${what}: one status paragraph`);
      assert.equal(attr(p[1]!, 'role'), 'status', `${what}: role=status`);
      assert.equal(p[2], text, `${what}: loading text`);
      assert.doesNotMatch(
        html,
        /<h\d\b|<svg\b/i,
        `${what}: no heading or spinner`,
      );
    }
  }
});

// --- AC 28, 30, 31: every state ---------------------------------------------

const hidden = /[\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/u;

test('AC28: no bidi or invisible character in the rendered pages, in any state, except the U+061C of the signed XP number inside its <bdi dir="ltr">', async () => {
  for (const { name, locale, html } of await everyState()) {
    // The one allowed mark: the ar-EG signed XP before its sign, inside the
    // xp.reverse detail's <bdi dir="ltr">, in a Details cell.
    let marks = 0;
    const cleaned = html.replace(/<td\b[^>]*>[\s\S]*?<\/td>/gi, (td) =>
      td.replace(
        /(<bdi dir="ltr">)\u061C(?=[-+\u2212][\u0660-\u06690-9])/g,
        (_, open: string) => {
          marks += 1;
          return open;
        },
      ),
    );
    assert.ok(marks <= 1, `${locale} ${name}: one signed XP at most`);
    const at = [...cleaned].findIndex((ch) => hidden.test(ch));
    assert.equal(at, -1, `${locale} ${name}: hidden character at ${at}`);
  }
});

test('AC30: one h1, one h2 per card, no skipped heading level, every icon hidden, no positive tabindex', async () => {
  for (const { name, locale, html, kind } of await everyState()) {
    const what = `${locale} ${name}`;
    const page = withoutDialog(html);
    const levels = headings(page);
    if (kind !== 'loading')
      assert.equal(levels.filter((l) => l === 1).length, 1, `${what}: one h1`);
    levels.forEach((level, i) => {
      const previous = i === 0 ? 0 : levels[i - 1]!;
      assert.ok(level <= previous + 1, `${what}: h${level} after h${previous}`);
    });
    for (const card of allByClass(page, 'admin-card'))
      assert.equal(
        (card.match(/<h2\b/gi) ?? []).length,
        hasClass(card, 'admin-loading') ? 0 : 1,
        `${what}: one h2 per card`,
      );
    assert.equal(
      levels.filter((l) => l === 2).length,
      allByClass(page, 'admin-card').filter(
        (c) => !hasClass(c, 'admin-loading'),
      ).length,
      `${what}: no h2 outside a card`,
    );
    assert.ok(allIconsHidden(html), `${what}: icons hidden`);
    for (const m of html.matchAll(/\stabindex="(-?\d+)"/gi))
      assert.ok(Number(m[1]) <= 0, `${what}: tabindex ${m[1]}`);
  }
});

const banned = [
  'PRD',
  '\u00A7',
  'Role-Gated',
  'Privileged',
  'Role: Publisher & Reviewer',
  'Publisher & Reviewer',
  'editor_01',
  'SUB-410',
  'XP-901',
  'content.diff.reviewed',
  'submission.rubric.approved',
  'xp.ledger.reversal',
  'Rollback',
  'تراجع',
  'SLA',
  '\u2713',
  '\u21BA',
  '9 Days',
  '1,240',
  ...actions,
];

test('AC31: no state renders the Figma prototype text, a raw action key or an email', async () => {
  for (const { name, locale, html } of await everyState()) {
    const text = textOf(html);
    for (const word of banned)
      assert.equal(text.includes(word), false, `${locale} ${name}: "${word}"`);
    assert.doesNotMatch(
      text,
      /[\w.+-]+@[\w-]+\.[a-z]{2,}/i,
      `${locale} ${name}: email`,
    );
  }
});

// --- AC 5, 27, 28, 32, 33: boundaries and server-side gating -------------------

const changedSources = [
  rolesPageSrc,
  './admin/roles/loading.tsx',
  rolesView,
  auditPageSrc,
  './admin/audit/loading.tsx',
  auditView,
  './admin-roles-restyle.test.ts',
];

test('AC28: no bidi or invisible character in the six changed sources, this test or the 86c CSS section', () => {
  for (const path of changedSources) {
    const at = [...read(path)].findIndex((ch) => hidden.test(ch));
    assert.equal(at, -1, `${path}: hidden character at code point ${at}`);
  }
  const at = [...section86c().text].findIndex((ch) => hidden.test(ch));
  assert.equal(at, -1, `86c section: hidden character at code point ${at}`);
});

test('AC27/AC28: the eyebrow comes from adminCopy, every other string from adminRolesCopy; ids stay in <bdi dir="ltr" className="mono">, reasons in <bdi dir="auto">', () => {
  for (const path of [rolesPageSrc, auditPageSrc]) {
    const src = read(path);
    assert.match(src, /import \{ adminCopy \} from '\.\.\/copy';/, path);
    assert.match(src, /\{adminCopy\[locale\]\.eyebrow\}/, path);
  }
  assert.match(
    read(rolesView),
    /<bdi dir="ltr" className="mono">\s*\{holder\.userId\}\s*<\/bdi>/,
  );
  const audit = read(auditView);
  assert.match(audit, /<bdi dir="ltr" className="mono">\s*\{value\}\s*<\/bdi>/);
  assert.match(audit, /<bdi dir="auto">\{event\.reason\}<\/bdi>/);
  assert.match(audit, /<bdi>\{a\.utc\}<\/bdi>/);
});

// sha256 on abdy/86b (80a6e09) of the files 86c keeps unedited: the server
// action, the roles and admin copy, the sub-navigation and refusal, the
// reason field, the audit detail helper and the API client.
const unchanged: Record<string, string> = {
  './admin/roles/actions.ts':
    '091300acb1ec0202e27342277b684da42d93623cf8ad01d6b5343a39a567d2dd',
  // re-taken for admin-unpublish
  './admin/roles-copy.ts':
    '0a9070f0ed5a6c3e7fbcd8615050339d448b6d703b4d301fd88d4a2f8e03023d',
  // re-taken for admin-unpublish
  './admin/copy.ts':
    'e72eadbddfa718a00780f75add6d2c6071dd07f4a37622fe78a8ff3f0a1c7925',
  // re-taken for #124
  './admin/admin-nav.tsx':
    '4de034cbe14f08a5633c74756ebe206f821c003b736632383f934bcdf32eb3c4',
  './admin/reason-field.tsx':
    '6252fcc4e5609fce75c6d9569121b922a5fdb22d2b7a1ed325828b6f1e4d343a',
  './admin/actions-copy.ts':
    '8031560ec9ad7b7854d07b7ccd9fac0b45eab5981cdcbc2e976494ce38e2c843',
  // re-taken for admin-unpublish and #123 web, then for #84c (planner web) and #124
  './api-client.ts':
    'c1f67283d9cd00cca201435ac9786380a74ede03e96cc9b20d75e9b7171c2080',
};
// The server side that decides every permission and writes every audit row.
const server: Record<string, string> = {
  '../middleware.ts':
    '7d910667cf994c6ca03d1a8eba3208897433c063d0fb15b8268787b5a5427d47',
  '../../api/src/admin-roles.ts':
    'b2e1193b5b51665fe0ab20321dc81ea9e5176d8e4b93eae0ba0daa0d6fc51d11',
  // Re-taken for #115 (uuid audit ids): the feed call casts the cursor id
  // to uuid.
  '../../../packages/database/src/admin-roles.ts':
    '84ff5462e594f162566060f47ff25524330732a96419289892d8b424ca67e475',
  // Re-taken for #115 (uuid audit ids): event and cursor ids are uuids.
  // re-taken for admin-unpublish
  '../../../packages/shared/src/admin-roles.ts':
    '1d82e14e49930570052e1deb23a6ba4ebb1bd09cc9f2de9dd8e272609fe4dcca',
};

test('AC5/AC27: the server action, the roles and admin copy, the sub-navigation and refusal, the reason field and the API client are unchanged', () => {
  for (const [path, digest] of Object.entries(unchanged))
    assert.equal(sha(read(path)), digest, path);
});

test('AC5/AC31: server-side gating and audit writes are unchanged: middleware, the admin-roles API routes, database store and shared schemas', () => {
  for (const [path, digest] of Object.entries(server))
    assert.equal(sha(read(path)), digest, path);
});

test('AC5: the server action re-parses the change, forwards it and revalidates both pages', () => {
  const src = read('./admin/roles/actions.ts');
  assert.match(src, /^'use server';/);
  assert.match(src, /roleChangeBodySchema\.safeParse\(change\)/);
  assert.match(src, /const result = await changeRole\(parsed\.data\);/);
  assert.match(src, /revalidatePath\('\/admin\/roles'\);/);
  assert.match(src, /revalidatePath\('\/admin\/audit'\);/);
});

test('AC32: admin-restyle.test.ts no longer pins the six changed files and still pins the roles action and copy', () => {
  const src = read('./admin-restyle.test.ts');
  const block = between(
    src,
    'const otherAdmin: Record<string, string> = {',
    '\n};',
  );
  for (const path of changedSources.slice(0, 6))
    assert.equal(block.includes(`'${path}'`), false, `${path} unpinned`);
  for (const path of ['./admin/roles/actions.ts', './admin/roles-copy.ts'])
    assert.match(
      block,
      new RegExp(`'${escapeRe(path)}':\\s*'${unchanged[path]}'`),
      `${path} still pinned`,
    );
});

test('AC33: the changed sources log nothing, fetch nothing, use no storage, inline style, hex colour or physical side, and import only the allowed modules; no dependency is added', () => {
  const allowed: Record<string, string[]> = {
    [rolesPageSrc]: [
      '../../api-client',
      '../../server-preferences',
      '../admin-nav',
      '../copy',
      '../roles-copy',
      './actions',
      './roles-view',
    ],
    './admin/roles/loading.tsx': ['../../server-preferences', '../roles-copy'],
    [rolesView]: ['../../api-client', '../../preferences', '../roles-copy'],
    [auditPageSrc]: [
      '../../api-client',
      '../../server-preferences',
      '../admin-nav',
      '../copy',
      '../roles-copy',
      './audit-view',
    ],
    './admin/audit/loading.tsx': ['../../server-preferences', '../roles-copy'],
    [auditView]: ['../../preferences', '../actions-copy', '../roles-copy'],
  };
  const packages = ['@elzero/ui', '@elzero/shared', 'react', 'next/link'];
  for (const [path, relative] of Object.entries(allowed)) {
    const src = read(path);
    assert.doesNotMatch(
      src,
      /console\.|localStorage|sessionStorage|\bfetch\(|style=\{/,
      path,
    );
    assert.doesNotMatch(src, /#[0-9a-f]{3,8}\b/i, `${path}: no hex colour`);
    assert.doesNotMatch(
      src,
      /(?<![\w-])(left|right|marginLeft|marginRight)\s*:/,
      `${path}: no physical side`,
    );
    for (const m of src.matchAll(/from '([^']+)'/g))
      assert.ok([...packages, ...relative].includes(m[1]!), `${path}: ${m[1]}`);
  }
  for (const path of ['./admin/roles/loading.tsx', './admin/audit/loading.tsx'])
    assert.match(
      read(path),
      /import \{[^}]*\bCard\b[^}]*\} from '@elzero\/ui'/,
      `${path} imports Card`,
    );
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
  ]);
  assert.deepEqual(Object.keys(pkg.devDependencies).sort(), [
    '@types/react',
    '@types/react-dom',
    'tsx',
  ]);
});

// --- AC 9, 12-19, 24-26: styles.css --------------------------------------------

const header86c =
  '/* Roles and audit restyle (86c of #86), from the 86a and 86b admin card and table language.';
const header86b =
  '/* Grading queue restyle (86b of #86), from the Figma Admin review queue table.';
const header86a =
  '/* Admin workspace restyle (86a of #86), from the Figma Admin frames.';
const header85c =
  '/* Community restyle (85c of #85), from the Figma Community frames.';
const header85b = '/* Certificate and verification restyle (#85b)';
const header86d = '/* Rewards, certificates and rubrics restyle (86d of #86),';
const css = () => read('./styles.css');
const withoutComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '');
function section86c() {
  const all = css();
  const start = all.indexOf(header86c);
  assert.ok(start >= 0, `styles.css has a section "${header86c}"`);
  assert.equal(all.indexOf(header86c, start + 1), -1, 'only one 86c section');
  const end = all.indexOf(header86d, start);
  const text = end < 0 ? all.slice(start) : all.slice(start, end);
  return { all, start, text, rules: withoutComments(text) };
}
type Rule = { selectors: string[]; body: string; at: string };
function parse(text: string, at = ''): Rule[] {
  const out: Rule[] = [];
  let i = 0;
  while (i < text.length) {
    const open = text.indexOf('{', i);
    if (open < 0) break;
    const head = text.slice(i, open).trim();
    let depth = 0;
    let j = open;
    for (; j < text.length; j += 1) {
      if (text[j] === '{') depth += 1;
      else if (text[j] === '}' && (depth -= 1) === 0) break;
    }
    const inner = text.slice(open + 1, j);
    if (head.startsWith('@')) out.push(...parse(inner, head));
    else
      out.push({
        // Quotes are read as single quotes, spaces collapsed.
        selectors: head
          .split(',')
          .map((s) => s.trim().replace(/\s+/g, ' ').replace(/"/g, "'")),
        body: inner,
        at,
      });
    i = j + 1;
  }
  return out;
}
type Decl = { at: string; selectors: string[]; prop: string; value: string };
const normValue = (value: string) =>
  value
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/"/g, "'")
    .replace(/\s*,\s*/g, ', ');
const declsOf = (rules: Rule[]): Decl[] =>
  rules.flatMap((r) =>
    [...r.body.matchAll(/([a-z-]+)\s*:\s*([^;]+)/g)].map((m) => ({
      at: r.at,
      selectors: r.selectors,
      prop: m[1]!,
      value: normValue(m[2]!),
    })),
  );
const selMatch = (selectors: string[], sel: RegExp) =>
  selectors.some((s) => sel.test(s));
const base = (at: string) => at === '';
/** The last value of `prop` for a selector matching `sel` (file order). */
const last = (
  decls: Decl[],
  sel: RegExp,
  prop: string,
  when: (at: string) => boolean = base,
) =>
  decls
    .filter((d) => when(d.at) && selMatch(d.selectors, sel) && d.prop === prop)
    .at(-1)?.value;
const fileDecls = () => declsOf(parse(withoutComments(css())));
const newClasses86c = [
  'admin-holders-card',
  'admin-role-card',
  'admin-feed-card',
];

test('AC24: one 86c section, last in styles.css, after the 86b, 86a, 85c and 85b sections, with a header no other section test sees as a section', () => {
  const { all, start, text } = section86c();
  for (const earlier of [header85b, header85c, header86a, header86b])
    assert.ok(
      all.indexOf(earlier) >= 0 && all.indexOf(earlier) < start,
      `${earlier} comes first`,
    );
  assert.equal(
    /\n\/\* [^\n]*\(#\d+/.exec(text),
    null,
    'no numbered section header after the 86c header',
  );
  const headerLine = text.slice(0, text.indexOf('\n'));
  assert.doesNotMatch(headerLine, /\(#\d/, 'no "(#" + digit in the header');
  // The 85b, 85c, 86a and 86b "last section" checks still hold.
  const after85b = all.slice(all.indexOf(header85b) + header85b.length);
  assert.equal(
    /\n\/\* [^\n]*\(#(?!85b\b|128\b|83c\b|179\b)\d+/.exec(after85b),
    null,
  );
  for (const earlier of [header85c, header86a, header86b])
    assert.equal(
      /\n\/\* [^\n]*\(#(?!128\b|83c\b|179\b)\d+/.exec(
        all.slice(all.indexOf(earlier)),
      ),
      null,
    );
});

test('AC24: styles.css before the 86c section is byte for byte the abdy/86b file (append only)', () => {
  const { all, start } = section86c();
  // sha256 of styles.css on abdy/86b (80a6e09), trailing whitespace trimmed.
  assert.equal(
    sha(all.slice(0, start).trimEnd()),
    'a58b45027283703d8a4ee5b43ff73eaafb0c901b334cef287a8485ec3807db6b',
  );
});

test('AC24: the 86c section styles every new class, and only it does', () => {
  const { all, start, rules } = section86c();
  const before = withoutComments(all.slice(0, start));
  for (const name of newClasses86c) {
    assert.match(rules, new RegExp(`\\.${escapeRe(name)}(?![\\w-])`), name);
    assert.doesNotMatch(
      before,
      new RegExp(`\\.${escapeRe(name)}(?![\\w-])`),
      `${name} is styled only in the 86c section`,
    );
  }
});

test('AC25: the 86c section uses logical properties, :root tokens, scale radii and no order, motion, opacity, outline, custom property, white-space, print rule or other query', () => {
  const { all, rules: text } = section86c();
  const physical =
    /(?:^|[;{\s])(margin-(?:left|right|top|bottom)|padding-(?:left|right|top|bottom)|border-(?:left|right|top|bottom)(?:-[a-z]+)?|left|right|top|bottom|(?:min-|max-)?(?:width|height))\s*:/;
  for (const rule of parse(text))
    for (const line of rule.body.split('\n'))
      assert.doesNotMatch(line, physical, line.trim());
  assert.doesNotMatch(text, /float:\s*(left|right)|text-align:\s*(left|right)/);
  assert.doesNotMatch(text, /#[0-9a-f]{3,8}\b/i, 'no hex colour');
  assert.doesNotMatch(
    text,
    /\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix)\(/i,
  );
  const named =
    /\b(white|black|red|green|blue|yellow|orange|purple|pink|gray|grey|silver|navy|teal|maroon|olive|lime|aqua|fuchsia|brown|gold|beige|ivory|azure|coral|crimson|indigo|khaki|lavender|magenta|cyan|tan|violet|transparent|currentcolor)\b/i;
  for (const rule of parse(text))
    for (const m of rule.body.matchAll(/([a-z-]+)\s*:\s*([^;]+)/g)) {
      if (/color|background|border|fill|stroke|shadow/.test(m[1]!))
        assert.doesNotMatch(
          m[2]!.replace(/var\(--[\w-]+\)/g, ''),
          named,
          `${m[1]}: ${m[2]}`,
        );
      if (/^border(-[a-z]+)*-radius$/.test(m[1]!))
        for (const part of m[2]!.trim().split(/\s+/))
          assert.ok(
            [
              '0',
              '50%',
              '8px',
              '12px',
              '16px',
              '28px',
              '9999px',
              '0.5rem',
              '0.75rem',
              '1rem',
              '1.75rem',
            ].includes(part),
            `radius ${part} in ${rule.selectors}`,
          );
    }
  assert.doesNotMatch(text, /(^|[;{\s])order\s*:/, 'no order');
  assert.doesNotMatch(text, /transition|animation|@keyframes/, 'no motion');
  assert.doesNotMatch(text, /(^|[;{\s])opacity\s*:/, 'no opacity');
  assert.doesNotMatch(text, /(^|[;{\s])outline(-[a-z]+)?\s*:/, 'no outline');
  assert.doesNotMatch(text, /(^|[;{\s])--[\w-]+\s*:/, 'no custom property');
  assert.doesNotMatch(text, /white-space/, 'no white-space');
  assert.doesNotMatch(text, /@media print|@page|@supports|@container/);
  const queries = [...text.matchAll(/@media[^{]*/g)].map((m) => m[0].trim());
  assert.deepEqual(queries, ['@media (max-width: 68.6875rem)'], 'one query');
  const root = /(?:^|\n):root\s*\{([^}]*)\}/.exec(all)?.[1] ?? '';
  const used = new Set(
    [...text.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1]!),
  );
  assert.ok(used.size > 0, 'uses theme variables');
  for (const name of used)
    assert.match(root, new RegExp(`${name}\\s*:`), `${name} is in :root`);
});

// The compounds of a selector, combinators dropped.
const compounds = (selector: string) =>
  selector
    .replace(/\s*[>+~]\s*/g, ' ')
    .trim()
    .split(' ');
test('AC25: every 86c selector is under .admin-content and names nothing the 86a and 86b tests pin, nor the dialog, the alerts, the buttons or another page', () => {
  const anywhere =
    /dialog|ui-modal|admin-modal|admin-dialog|admin-facts|\.admin-table(?![\w-])|admin-table-wrap|\.admin-audit|eyebrow|admin-header|admin-subnav|admin-badge|admin-card-head|admin-back|admin-result|alert|ui-button|admin-link-button|:focus-visible|analytics|achievements-|habits-|friend|certificate-|community-/;
  const lastExact = new Set([
    '.admin-card',
    'h1',
    'input',
    'select',
    'textarea',
    '.admin-page',
    '.admin-page.admin-content',
    '.admin-content.admin-page',
  ]);
  for (const rule of parse(section86c().rules))
    for (const selector of rule.selectors) {
      assert.match(selector, /(^|\s)\.admin-content\b/, `${selector} scoped`);
      assert.doesNotMatch(selector, anywhere, selector);
      const lastPart = compounds(selector).at(-1)!;
      assert.equal(lastExact.has(lastPart), false, `${selector}: last part`);
    }
});

// The rules of AC 26, in order: [media, selectors, declarations].
type Expected = [string, string[], Record<string, string>];
const narrowFeed = '@media (max-width: 68.6875rem)';
const expectedRules: Expected[] = [
  [
    '',
    [
      '.admin-content .admin-holders-card',
      '.admin-content .admin-role-card',
      '.admin-content .admin-feed-card',
    ],
    { 'min-inline-size': '0' },
  ],
  [
    '',
    ['.admin-content .admin-role-form .field input.mono'],
    { 'font-family': "ui-monospace, 'SF Mono', Menlo, Consolas, monospace" },
  ],
  [
    '',
    [".admin-content .admin-choice input[type='radio']"],
    { 'inline-size': '1.25rem', 'block-size': '1.25rem', margin: '0' },
  ],
  [
    '',
    ['.admin-content .admin-pager a'],
    {
      display: 'inline-flex',
      'align-items': 'center',
      'min-block-size': '2.75rem',
      'padding-inline': '1rem',
      border: '1px solid var(--outline)',
      'border-radius': '9999px',
      color: 'var(--text)',
      'font-weight': '600',
    },
  ],
  [
    '',
    ['.admin-content .admin-pager a:hover'],
    { background: 'var(--surface-container-high)' },
  ],
  [
    narrowFeed,
    ['.admin-content .admin-feed-card thead'],
    {
      position: 'absolute',
      'inline-size': '1px',
      'block-size': '1px',
      overflow: 'hidden',
      'clip-path': 'inset(50%)',
    },
  ],
  [
    narrowFeed,
    [
      '.admin-content .admin-feed-card table',
      '.admin-content .admin-feed-card tbody',
      '.admin-content .admin-feed-card tr',
      '.admin-content .admin-feed-card td',
    ],
    { display: 'block' },
  ],
  [
    narrowFeed,
    ['.admin-content .admin-feed-card tr'],
    {
      'padding-block': '0.5rem',
      'padding-inline': '1rem',
      'border-block-end': '1px solid var(--border)',
    },
  ],
  [
    narrowFeed,
    ['.admin-content .admin-feed-card tbody tr:last-child'],
    { 'border-block-end': '0' },
  ],
  [
    narrowFeed,
    ['.admin-content .admin-feed-card td'],
    {
      display: 'grid',
      'grid-template-columns': 'minmax(6.5rem, 35%) minmax(0, 1fr)',
      gap: '0.5rem',
      'padding-block': '0.25rem',
      'padding-inline': '0',
      border: '0',
    },
  ],
  [
    narrowFeed,
    ['.admin-content .admin-feed-card td::before'],
    {
      content: 'attr(data-label)',
      color: 'var(--muted)',
      'font-size': '0.875rem',
    },
  ],
];
// `0` and `none` are the same border.
const sameBorder = (prop: string, value: string) =>
  /^border/.test(prop) && value === 'none' ? '0' : value;

test('AC12/AC18/AC19/AC26: the 86c section holds exactly the listed rules: card min-inline-size, mono User ID, 1.25rem radios, outlined pager pills, and the stacked feed rows below 1100px', () => {
  const actual = parse(section86c().rules).map((rule) => {
    const decls: Record<string, string> = {};
    for (const m of rule.body.matchAll(/([a-z-]+)\s*:\s*([^;]+)/g)) {
      assert.equal(
        decls[m[1]!],
        undefined,
        `${rule.selectors}: ${m[1]} declared once`,
      );
      decls[m[1]!] = sameBorder(m[1]!, normValue(m[2]!));
    }
    return {
      at: rule.at.replace(/\s+/g, ' ').trim(),
      selectors: [...rule.selectors].sort(),
      decls,
    };
  });
  assert.deepEqual(
    actual,
    expectedRules.map(([at, selectors, decls]) => ({
      at,
      selectors: [...selectors].sort(),
      decls,
    })),
  );
});

/** [ids, classes/attributes/pseudo-classes, elements] of one selector. */
function specificity(selector: string): [number, number, number] {
  const s = selector
    .replace(/::[\w-]+/g, ' ')
    .replace(/:not\(([^)]*)\)/g, ' $1');
  const ids = (s.match(/#[\w-]+/g) ?? []).length;
  const classes =
    (s.match(/\.[\w-]+/g) ?? []).length +
    (s.match(/\[[^\]]*\]/g) ?? []).length +
    (s.match(/:[\w-]+/g) ?? []).length;
  const elements = (
    s.replace(/\[[^\]]*\]/g, '').match(/(?:^|[\s>+~])[a-z][\w-]*/gi) ?? []
  ).length;
  return [ids, classes, elements];
}
const atLeast = (a: number[], b: number[]) => {
  for (let i = 0; i < 3; i += 1) if (a[i] !== b[i]) return a[i]! > b[i]!;
  return true;
};

test('AC14: the mono User ID rule wins over every earlier admin field rule that resets the font', () => {
  const { all, start } = section86c();
  const mine = '.admin-content .admin-role-form .field input.mono';
  const earlier = declsOf(parse(withoutComments(all.slice(0, start)))).filter(
    (d) =>
      (d.prop === 'font' || d.prop === 'font-family') &&
      d.selectors.some((s) => /\.field\b[^,]*\sinput\b/.test(s)),
  );
  assert.ok(earlier.length > 0, 'the 86a field rule sets font');
  for (const d of earlier)
    for (const s of d.selectors.filter((x) =>
      /\.field\b[^,]*\sinput\b/.test(x),
    ))
      assert.ok(
        atLeast(specificity(mine), specificity(s)),
        `${mine} wins over ${s}`,
      );
});

test('AC13/AC14/AC15/AC19/AC30: the inherited 86a and 86b looks stay: table buttons and radio labels 2.75rem, the back link, the focus ring, alerts, and the empty result line', () => {
  const d = fileDecls();
  assert.equal(
    last(d, /^\.admin-table \.ui-button$/, 'min-block-size'),
    '2.75rem',
  );
  assert.equal(last(d, /^\.admin-choice label$/, 'min-block-size'), '2.75rem');
  assert.equal(last(d, /^\.admin-back$/, 'display'), 'inline-flex');
  assert.equal(last(d, /^\.admin-back$/, 'min-block-size'), '2.75rem');
  assert.equal(
    last(d, /^\.admin-content a:focus-visible$/, 'outline'),
    '3px solid var(--focus)',
  );
  assert.equal(last(d, /^\.admin-result:empty$/, 'border'), '0');
  assert.equal(last(d, /^\.admin-result:empty$/, 'padding'), '0');
  assert.ok(
    /\.admin-content \.admin-table bdi\.mono/.test(css()),
    'the 86b mono id rule',
  );
  // The result line is never hidden by CSS (37a).
  for (const rule of parse(withoutComments(css())))
    if (rule.selectors.some((s) => /\.admin-result(?![\w-])/.test(s)))
      assert.doesNotMatch(rule.body, /display:\s*none|visibility:\s*hidden/);
});
