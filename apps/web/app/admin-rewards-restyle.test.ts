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
  adminCertificateResponseSchema,
  adminMeResponseSchema,
  adminXpResponseSchema,
  rewardsConfigViewSchema,
  rubricVersionsResponseSchema,
} from '@elzero/shared';
import { adminRewardsRestyle, fileText } from './test-pins';

// #86d: the admin-only action pages /admin/rewards, /admin/certificates and
// /admin/rubrics, restyled to the 86a card language, the 86b table, tile
// and note language and the 86c stacked rows (there is no Figma frame for
// these pages). Spec: .abdy/jobs/86d/spec.md. Behaviour does not change.
// These tests pin the new markup (header, cards with an icon head, the fact
// tiles, the loading card), the long date style and the appended 86d CSS
// section, and they pin, as guard rails, the reads, the admin check, the
// refusal mapping and sign-in paths, every handler, ref, live region, form,
// table, cell and both dialogs of the views (each view and page must equal
// its abdy/86c text once the allowed edits are undone), and the server side
// that decides every permission and writes every audit row.
// admin-actions.test.ts (37c) keeps pinning the views' behaviour, unedited.
// Contract (beyond the spec text):
// - The pages are rendered whole: getPreferences() and the Supabase session
//   are stubbed, and fetch answers /v1/admin/me, /v1/admin/rewards-config
//   and /v1/admin/rubrics. The client views are also rendered directly with
//   `initial`, for the ledger and found-certificate states.
// - Cards are the shared `Card` (a <section class="ui-card ...">), labelled by
//   their h2 through aria-labelledby. Icons are recognised by their SVG
//   drawing, compared with AppIcon's own render of that name.
// - Attributes are read in any order and case-insensitively.
// - "Unchanged" code: each source is normalised (whitespace collapsed, no
//   space next to brackets, tags or separators, no trailing comma), the
//   allowed edits are undone, and the sha256 must equal the normalised
//   abdy/86c (0082aef) text. A Card's attributes may come in any order.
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
const adminId = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
const state: { locale: Locale; signedIn: boolean; userId: string | null } = {
  locale: 'en',
  signedIn: true,
  userId: adminId,
};
const sessionValue = 'session-value-86d';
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
        data: { user: state.signedIn ? { id: state.userId } : null },
        error: null,
      }),
    },
  }),
  getSignedIn: async () => state.signedIn,
  getSignedInUserId: async () => (state.signedIn ? state.userId : null),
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
const innerOf = (element: string) =>
  element.slice(tagOf(element).length, element.lastIndexOf('</'));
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
/** The direct child nodes of `html`: elements, and text runs as text. */
function nodes(html: string) {
  const out: { kind: 'element' | 'text'; html: string }[] = [];
  let rest = html;
  while (rest) {
    if (rest.startsWith('<')) {
      const el = outer(rest, 0);
      out.push({ kind: 'element', html: el });
      rest = rest.slice(el.length);
    } else {
      const at = rest.indexOf('<');
      const text = at < 0 ? rest : rest.slice(0, at);
      if (text.trim()) out.push({ kind: 'text', html: text });
      rest = at < 0 ? '' : rest.slice(at);
    }
  }
  return out;
}
/** The direct children of `html`, as whole elements (no text allowed). */
function children(html: string) {
  return nodes(html.trim()).map((n) => {
    assert.equal(n.kind, 'element', `an element, not text: ${n.html}`);
    return n.html;
  });
}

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

const learnerId = 'e5f6a7b8-c9d0-4e1f-8a2b-4c5d6e7f8091';
const versionId = 'f6a7b8c9-d0e1-4f2a-9b3c-5d6e7f8091a2';
const sourceUuid = '0a7b8c9d-e1f2-4a3b-8c4d-6e7f8091a2b3';
const ledgerA = '1b8c9d0e-f2a3-4b4c-9d5e-7f8091a2b3c4';
const ledgerB = '2c9d0e1f-a3b4-4c5d-8e6f-8091a2b3c4d5';
const ledgerC = '3d0e1f2a-b4c5-4d6e-9f70-91a2b3c4d5e6';
const ledgerD = '4e1f2a3b-c5d6-4e7f-8a81-a2b3c4d5e6f7';
const ledgerE = '5f2a3b4c-d6e7-4f80-9b92-b3c4d5e6f708';
const canonical = '0123456789abcdefghjkmnpqrstvwxyz';
type Json = Record<string, unknown>;
// A 60-character challenge key.
const longKey =
  'weekly_verified_passes_for_the_front_end_track_spring_cohort'.slice(0, 60);
const config = {
  version: 3,
  xp: { assignment_pass: 20, project_accepted: 60, placement_pass: 30 },
  levels: [0, 50, 120, 220, 350, 520, 740, 1000],
  challenges: [
    {
      key: longKey,
      kind: 'weekly',
      version: 2,
      xp: 25,
      target: 2,
      effectiveFrom: '2026-12-14',
    },
    {
      key: 'monthly_verified_passes',
      kind: 'monthly',
      version: 1,
      xp: 75,
      target: 6,
      effectiveFrom: '2026-01-01',
    },
  ],
};
const row = (id: string, extra: Json = {}) => ({
  id,
  entryKind: 'award',
  eventKind: 'project_accepted',
  sourceId: 'css.grid-project',
  awardVersion: 1,
  xp: 60,
  createdAt: '2026-12-14T09:30:00.000Z',
  reversesId: null,
  reversedAt: null,
  reversible: true,
  ...extra,
});
// Five rows: a reversal, the award it reversed, a challenge award (the long
// status), an active award with a uuid source and an active placement.
const ledger = (more: Json = {}) => ({
  userId: learnerId,
  balance: 1105,
  level: 7,
  nextLevelAt: 1240 - 240,
  rows: [
    row(ledgerE, {
      entryKind: 'reversal',
      eventKind: 'assignment_pass',
      sourceId: 'html.task-1',
      xp: -20,
      reversesId: ledgerD,
      reversible: false,
      createdAt: '2026-12-14T09:30:00.000Z',
    }),
    row(ledgerD, {
      eventKind: 'assignment_pass',
      sourceId: 'html.task-1',
      xp: 20,
      reversedAt: '2026-12-14T09:30:00.000Z',
      reversible: false,
      createdAt: '2026-12-10T23:59:00.000Z',
    }),
    row(ledgerC, {
      eventKind: 'challenge_verified',
      sourceId: `${longKey}:2026-12-07`,
      xp: 25,
      reversible: false,
      createdAt: '2026-12-08T00:00:00.000Z',
    }),
    row(ledgerB, {
      sourceId: sourceUuid,
      createdAt: '2026-12-01T12:05:00.000Z',
    }),
    row(ledgerA, {
      eventKind: 'placement_pass',
      sourceId: 'placement.front-end',
      xp: 30,
      createdAt: '2026-11-02T06:00:00.000Z',
    }),
  ],
  more: false,
  ...more,
});
const emptyLedger = {
  userId: learnerId,
  balance: 0,
  level: 1,
  nextLevelAt: 50,
  rows: [],
  more: false,
};
const topLedger = ledger({ nextLevelAt: null, more: true });
// The schema caps a printed name at 80 characters (the spec's 100 cannot be
// returned by the API).
const longName = 'Zainab Ahmed Abdelrahman Mostafa El-Sayed '
  .repeat(3)
  .slice(0, 80)
  .trim();
const certificate = (extra: Json = {}) => ({
  userId: learnerId,
  verificationCode: canonical,
  printedName: longName,
  status: 'active',
  issuedAt: '2026-11-20T08:00:00.000Z',
  revokedAt: null,
  contentVersionId: versionId,
  ...extra,
});
const activeCert = certificate();
const revokedCert = certificate({
  status: 'revoked',
  revokedAt: '2026-12-14T09:30:00.000Z',
  printedName: 'زينب أحمد',
});
const ownCert = certificate({ userId: adminId });
const longReason = 'Approved for the spring cohort after the calibration. '
  .repeat(10)
  .slice(0, 500)
  .trim();
const rubricsBody = {
  versions: [
    {
      version: 1,
      status: 'approved',
      createdAt: '2026-11-01T08:00:00.000Z',
      total: 100,
      criteria: [
        { key: 'correctness', maxPoints: 40, position: 1 },
        { key: 'structure_semantics', maxPoints: 25, position: 2 },
        { key: 'styling_responsive', maxPoints: 20, position: 3 },
        { key: 'code_quality', maxPoints: 15, position: 4 },
      ],
      approval: null,
    },
    {
      version: 3,
      status: 'draft',
      createdAt: '2026-12-14T09:30:00.000Z',
      total: 90,
      criteria: [
        { key: 'correctness', maxPoints: 50, position: 1 },
        { key: 'accessibility_extra_checks', maxPoints: 40, position: 2 },
      ],
      approval: null,
    },
    {
      version: 2,
      status: 'approved',
      createdAt: '2026-12-01T08:00:00.000Z',
      total: 100,
      criteria: [{ key: 'correctness', maxPoints: 100, position: 1 }],
      approval: {
        occurredAt: '2026-12-02T08:00:00.000Z',
        by: 'admin',
        reason: longReason,
      },
    },
  ],
};
const noRubrics = { versions: [] };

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

type PageCopy = Record<string, string> & Json;
type ActionsCopy = {
  signIn: string;
  reload: string;
  xpUnit: string;
  refusal: Record<'unauthenticated' | 'forbidden' | 'unavailable', string>;
  form: Record<string, string>;
  rewards: PageCopy & {
    config: Record<string, string> & { periods: Record<string, string> };
    events: Record<string, string>;
    lookup: Record<string, string>;
  };
  certificates: PageCopy & {
    lookup: Record<string, string>;
    card: Record<string, string>;
  };
  rubrics: PageCopy & { statuses: Record<string, string> };
};
async function copy(locale: Locale): Promise<ActionsCopy> {
  const { adminActionsCopy } = await load('./admin/actions-copy');
  assert.ok(adminActionsCopy, 'adminActionsCopy');
  return (adminActionsCopy as Record<Locale, ActionsCopy>)[locale];
}
const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? '');

// --- Fetch stub (the page reads) ---------------------------------------------

type Answer = number | object;
type Api = {
  /** The /v1/admin/me body, or an HTTP status to fail with. */
  me: Answer;
  /** The /v1/admin/rewards-config body, or a status. */
  config?: Answer;
  /** The /v1/admin/rubrics body, or a status. */
  rubrics?: Answer;
  signedOut?: boolean;
  userId?: string | null;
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
type Kind = 'rewards' | 'certificates' | 'rubrics';
const pagePath: Record<Kind, string> = {
  rewards: './admin/rewards/page',
  certificates: './admin/certificates/page',
  rubrics: './admin/rubrics/page',
};
async function renderWith(locale: Locale, api: Api, kind: Kind) {
  state.locale = locale;
  state.signedIn = !api.signedOut;
  state.userId = api.userId === undefined ? adminId : api.userId;
  const calls: Call[] = [];
  globalThis.fetch = (async (url: string | URL, init: RequestInit = {}) => {
    calls.push({
      url: String(url),
      method: (init.method ?? 'GET').toUpperCase(),
    });
    const pathname = new URL(String(url)).pathname;
    if (pathname === '/v1/admin/me') return answer(api.me);
    if (pathname === '/v1/admin/rewards-config') return answer(api.config);
    if (pathname === '/v1/admin/rubrics') return answer(api.rubrics);
    return json(404, { code: 'not_found', message: 'x', requestId: 'r' });
  }) as typeof fetch;
  process.env.NEXT_PUBLIC_API_URL = 'http://api.test';
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://supabase.test';
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'publishable-test';
  try {
    const html = await renderDefault(pagePath[kind]);
    return { html, calls };
  } finally {
    globalThis.fetch = realFetch;
    state.signedIn = true;
    state.userId = adminId;
  }
}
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

type PageState = { name: string; kind: Kind; api: Api };
const refusalStates = (kind: Kind, ok: Api): PageState[] => [
  { name: `${kind} not an admin`, kind, api: { ...ok, me: notAdmin } },
  { name: `${kind} me forbidden`, kind, api: { ...ok, me: 403 } },
  { name: `${kind} me unauthenticated`, kind, api: { ...ok, me: 401 } },
  { name: `${kind} signed out`, kind, api: { ...ok, signedOut: true } },
  // 183d: /v1/admin/me is the only read of /admin/certificates, so its
  // failing there is a cold start: the waking panel (pages-wake.test.ts D2,
  // and below), not a refusal.
  ...(kind === 'certificates'
    ? []
    : [{ name: `${kind} me unavailable`, kind, api: { ...ok, me: 500 } }]),
];
const rewardsOk: Api = { me: admin, config };
const certificatesOk: Api = { me: admin };
const rubricsOk: Api = { me: admin, rubrics: rubricsBody };
const pageStates: PageState[] = [
  { name: 'rewards ok', kind: 'rewards', api: rewardsOk },
  {
    name: 'rewards config failed',
    kind: 'rewards',
    api: { me: admin, config: 500 },
  },
  ...refusalStates('rewards', rewardsOk),
  { name: 'certificates ok', kind: 'certificates', api: certificatesOk },
  {
    name: 'certificates signed-in id unknown',
    kind: 'certificates',
    api: { me: admin, userId: null },
  },
  ...refusalStates('certificates', certificatesOk),
  { name: 'rubrics ok', kind: 'rubrics', api: rubricsOk },
  {
    name: 'rubrics empty',
    kind: 'rubrics',
    api: { me: admin, rubrics: noRubrics },
  },
  {
    name: 'rubrics failed',
    kind: 'rubrics',
    api: { me: admin, rubrics: 500 },
  },
  ...refusalStates('rubrics', rubricsOk),
];
const stateNamed = (name: string) => {
  const found = pageStates.find((s) => s.name === name);
  assert.ok(found, name);
  return found;
};
const pageOf = async (locale: Locale, s: PageState) =>
  (await renderWith(locale, s.api, s.kind)).html;
const isAdminState = (s: PageState) => s.api.me === admin && !s.api.signedOut;
const loadingPaths: Record<Kind, string> = {
  rewards: './admin/rewards/loading',
  certificates: './admin/certificates/loading',
  rubrics: './admin/rubrics/loading',
};

// The client views, rendered directly: every action resolves to nothing.
const noActions = new Proxy(
  {},
  { get: (_target, name) => (name === 'then' ? undefined : async () => null) },
);
async function component(path: string, name: string) {
  const loaded = (await load(path))[name];
  assert.equal(typeof loaded, 'function', name);
  return loaded as never;
}
const rewardsView = async (locale: Locale, props: Json = {}) =>
  wrap(
    createElement(
      await component('./admin/rewards/rewards-view', 'RewardsView'),
      { locale, config, actions: noActions, ...props } as never,
    ),
  );
const certificatesView = async (locale: Locale, props: Json = {}) =>
  wrap(
    createElement(
      await component(
        './admin/certificates/certificates-view',
        'CertificatesView',
      ),
      { locale, actions: noActions, adminId, ...props } as never,
    ),
  );
type ViewState = {
  name: string;
  render: (locale: Locale) => Promise<string>;
};
const viewStates: ViewState[] = [
  {
    name: 'view ledger 5 rows',
    render: (l) => rewardsView(l, { initial: ledger() }),
  },
  {
    name: 'view ledger top level, newest 100',
    render: (l) => rewardsView(l, { initial: topLedger }),
  },
  {
    name: 'view ledger empty',
    render: (l) => rewardsView(l, { initial: emptyLedger }),
  },
  {
    name: 'view ledger, config failed',
    render: (l) => rewardsView(l, { config: null, initial: ledger() }),
  },
  {
    name: 'view certificate active',
    render: (l) => certificatesView(l, { initial: activeCert }),
  },
  {
    name: 'view certificate revoked',
    render: (l) => certificatesView(l, { initial: revokedCert }),
  },
  {
    name: 'view certificate own',
    render: (l) => certificatesView(l, { initial: ownCert }),
  },
  {
    name: 'view certificate none found',
    render: (l) => certificatesView(l, { initial: null }),
  },
];

/** Every page state named in the spec, the view states and the loadings. */
async function everyState() {
  const out: { name: string; locale: Locale; html: string; kind: string }[] =
    [];
  for (const locale of locales) {
    for (const s of pageStates)
      out.push({
        name: s.name,
        kind: 'page',
        locale,
        html: await pageOf(locale, s),
      });
    for (const v of viewStates)
      out.push({
        name: v.name,
        kind: 'view',
        locale,
        html: await v.render(locale),
      });
    for (const [kind, path] of Object.entries(loadingPaths))
      out.push({
        name: `loading ${kind}`,
        kind: 'loading',
        locale,
        html: await renderLoading(locale, path),
      });
  }
  return out;
}

test('fixtures: every me, configuration, ledger, certificate and rubrics body passes the shared schemas', () => {
  const ok = (schema: { safeParse: (v: unknown) => unknown }, v: unknown) => {
    const result = schema.safeParse(v) as {
      success: boolean;
      error?: { issues: unknown };
    };
    assert.ok(result.success, JSON.stringify(result.error?.issues));
  };
  for (const me of [admin, notAdmin]) ok(adminMeResponseSchema, me);
  ok(rewardsConfigViewSchema, config);
  for (const body of [ledger(), emptyLedger, topLedger])
    ok(adminXpResponseSchema, body);
  for (const certificate of [activeCert, revokedCert, ownCert])
    ok(adminCertificateResponseSchema, { certificate });
  for (const body of [rubricsBody, noRubrics])
    ok(rubricVersionsResponseSchema, body);
  assert.equal(longKey.length, 60);
  assert.equal(longReason.length, 500);
  assert.equal(ledger().rows.length, 5);
  assert.equal(ledger().rows.filter((r) => r.reversible).length, 2);
});

// --- AC 1-8: the pages and views keep their reads, checks and behaviour ------

/**
 * A source normalised for comparison: whitespace collapsed, no space next to
 * a bracket, a tag bracket or a separator, no trailing comma. Prettier's
 * re-wrapping of moved lines therefore changes nothing.
 */
const norm = (text: string) =>
  text
    .replace(/\s+/g, ' ')
    .replace(/ ?([<>{}()[\],;]) ?/g, '$1')
    .replace(/,([)\]}])/g, '$1');
const permutations = (items: string[]): string[][] =>
  items.length <= 1
    ? [items]
    : items.flatMap((item, i) =>
        permutations([...items.slice(0, i), ...items.slice(i + 1)]).map(
          (rest) => [item, ...rest],
        ),
      );
/** One allowed edit: any of `now` (normalised) goes back to `then`. */
type Edit = { now: string[]; then: string; count: number; what: string };
const edit = (
  now: string | string[],
  then: string,
  count: number,
  what: string,
): Edit => ({
  now: [...new Set((Array.isArray(now) ? now : [now]).map(norm))],
  then: norm(then),
  count,
  what,
});
/** A Card whose attributes come in any order, followed by `rest`. */
const cardOpen = (attrs: string[], rest = '') =>
  permutations(attrs).map((p) => `<Card ${p.join(' ')}>${rest}`);
const head = (icon: string, h2: string) =>
  `<div className="admin-card-head"><AppIcon name="${icon}" />${h2}</div>`;
/** Undoes every edit (each must occur exactly `count` times). */
function restore(src: string, edits: Edit[], path: string) {
  let text = norm(src);
  for (const e of edits) {
    const found = e.now.reduce((n, s) => n + text.split(s).length - 1, 0);
    assert.equal(found, e.count, `${path}: ${e.what} (${found} found)`);
    for (const s of e.now) text = text.split(s).join(e.then);
  }
  return text;
}
const rewardsPageSrc = './admin/rewards/page.tsx';
const certificatesPageSrc = './admin/certificates/page.tsx';
const rubricsPageSrc = './admin/rubrics/page.tsx';
const rewardsViewSrc = './admin/rewards/rewards-view.tsx';
const certificatesViewSrc = './admin/certificates/certificates-view.tsx';
const rubricsViewSrc = './admin/rubrics/rubrics-view.tsx';
const loadingSrc: Record<Kind, string> = {
  rewards: './admin/rewards/loading.tsx',
  certificates: './admin/certificates/loading.tsx',
  rubrics: './admin/rubrics/loading.tsx',
};
const pageEdits = (intro: boolean, reads: string): Edit[] => [
  edit("import { adminCopy } from '../copy';", '', 1, 'the ../copy import'),
  // 183d: the waking gate right after the reads, and its import.
  edit(
    "import { adminWaking } from '../admin-waking';",
    '',
    1,
    'the 183d ../admin-waking import',
  ),
  edit(
    `const waking = await adminWaking(locale, t.title, ${reads}); if (waking) return waking;`,
    '',
    1,
    'the 183d waking gate',
  ),
  edit(
    [
      '<div className="admin-page admin-content">',
      '<div className="admin-content admin-page">',
    ],
    '<div className="admin-page">',
    1,
    'the admin-page admin-content root',
  ),
  edit(
    intro
      ? [
          '<header className="admin-header"><div className="eyebrow"><span aria-hidden="true" />{adminCopy[locale].eyebrow}</div><h1>{t.title}</h1>{!refusal && <p className="admin-header-intro">{t.intro}</p>}</header>',
          '<header className="admin-header"><div className="eyebrow"><span aria-hidden="true" />{adminCopy[locale].eyebrow}</div><h1>{t.title}</h1>{!refusal && (<p className="admin-header-intro">{t.intro}</p>)}</header>',
        ]
      : '<header className="admin-header"><div className="eyebrow"><span aria-hidden="true" />{adminCopy[locale].eyebrow}</div><h1>{t.title}</h1></header>',
    intro
      ? '<header><h1>{t.title}</h1>{!refusal && <p>{t.intro}</p>}</header>'
      : '<header><h1>{t.title}</h1></header>',
    1,
    'the header: eyebrow, h1' + (intro ? ', p.admin-header-intro' : ''),
  ),
];
const longDate = (count: number) =>
  edit("dateStyle: 'long'", "dateStyle: 'medium'", count, 'long dates');
const factsTiles = (count: number) =>
  edit(
    '<dl className="admin-facts admin-review-facts">',
    '<dl className="admin-review-facts">',
    count,
    'the facts dl gains admin-facts',
  );
const closeCards = (count: number) =>
  edit('</Card>', '</section>', count, 'every Card closes');
// The normalised abdy/86c (0082aef) text of each file, as sha256.
const restored: { path: string; edits: Edit[]; digest: string }[] = [
  {
    path: rewardsPageSrc,
    edits: pageEdits(true, '[me, config]'),
    digest: adminRewardsRestyle.restored.rewardsPage,
  },
  {
    path: certificatesPageSrc,
    edits: pageEdits(true, '[me]'),
    digest: adminRewardsRestyle.restored.certificatesPage,
  },
  {
    path: rubricsPageSrc,
    edits: pageEdits(false, '[me, rubrics]'),
    digest: adminRewardsRestyle.restored.rubricsPage,
  },
  {
    path: rewardsViewSrc,
    edits: [
      edit(
        "import { AppIcon, Button, Card, ModalDialog } from '@elzero/ui';",
        "import { Button, ModalDialog } from '@elzero/ui';",
        1,
        'the @elzero/ui import',
      ),
      longDate(2),
      edit(
        cardOpen(
          [
            'className="admin-card admin-config-card"',
            'aria-labelledby={`${id}-title`}',
          ],
          head('settings', '<h2 id={`${id}-title`}>{c.title}</h2>'),
        ),
        '<section className="admin-card" aria-labelledby={`${id}-title`}><h2 id={`${id}-title`}>{c.title}</h2>',
        1,
        'the config Card and its head',
      ),
      edit(
        cardOpen(
          [
            'className="admin-card admin-xp-card"',
            'aria-labelledby={`${id}-lookup`}',
          ],
          head('progress', '<h2 id={`${id}-lookup`}>{l.title}</h2>'),
        ),
        '<section className="admin-card" aria-labelledby={`${id}-lookup`}><h2 id={`${id}-lookup`}>{l.title}</h2>',
        1,
        'the XP Card and its head',
      ),
      closeCards(2),
      factsTiles(1),
    ],
    digest: adminRewardsRestyle.restored.rewardsView,
  },
  {
    path: certificatesViewSrc,
    edits: [
      edit(
        "import { AppIcon, Button, Card, ModalDialog } from '@elzero/ui';",
        "import { Button, ModalDialog } from '@elzero/ui';",
        1,
        'the @elzero/ui import',
      ),
      longDate(1),
      edit(
        cardOpen(
          [
            'className="admin-card admin-cert-lookup-card"',
            'aria-labelledby={`${id}-lookup`}',
          ],
          head('search', '<h2 id={`${id}-lookup`}>{c.lookup.title}</h2>'),
        ),
        '<section className="admin-card" aria-labelledby={`${id}-lookup`}><h2 id={`${id}-lookup`}>{c.lookup.title}</h2>',
        1,
        'the lookup Card and its head',
      ),
      edit(
        cardOpen(
          [
            'className="admin-card admin-cert-card"',
            'aria-labelledby={`${id}-card`}',
          ],
          head(
            'info',
            '<h2 id={`${id}-card`} ref={cardRef} tabIndex={-1}>{k.title}</h2>',
          ),
        ),
        '<section className="admin-card" aria-labelledby={`${id}-card`}><h2 id={`${id}-card`} ref={cardRef} tabIndex={-1}>{k.title}</h2>',
        1,
        'the found Card and its head (the focusable h2 unchanged)',
      ),
      closeCards(2),
      factsTiles(1),
    ],
    digest: adminRewardsRestyle.restored.certificatesView,
  },
  {
    path: rubricsViewSrc,
    edits: [
      edit(
        "import { AppIcon, Card } from '@elzero/ui';",
        '',
        1,
        'the @elzero/ui import',
      ),
      longDate(1),
      edit(
        cardOpen(
          [
            'key={version.version}',
            'className="admin-card admin-rubric-card"',
            'aria-labelledby={headingId}',
          ],
          head('tune', '<h2 id={headingId}>{name}</h2>'),
        ),
        '<section key={version.version} className="admin-card" aria-labelledby={headingId}><h2 id={headingId}>{name}</h2>',
        1,
        'the rubric Card and its head',
      ),
      closeCards(1),
      factsTiles(1),
    ],
    digest: adminRewardsRestyle.restored.rubricsView,
  },
];

test('AC1-AC6/AC9: each page and view equals its abdy/86c text once the allowed edits are undone (root, header, copy import, Cards with their heads, long dates, fact tiles)', () => {
  for (const { path, edits, digest } of restored)
    assert.equal(
      sha(restore(read(path), edits, path)),
      digest,
      `${path}: only the allowed edits (every handler, ref, live region, form, table, cell and the dialog unchanged)`,
    );
});

test('AC1-AC3: the pages keep one Promise.all, refusalOf, the intro condition, AdminNav current, the ActionsRefusal next paths and the view props (source)', () => {
  const pages: [string, RegExp[], string][] = [
    [
      rewardsPageSrc,
      [
        /Promise\.all\(\[\s*getPreferences\(\),\s*getAdminMe\(\),\s*getRewardsConfig\(\),?\s*\]\)/,
        /const t = adminActionsCopy\[locale\]\.rewards;/,
        /\{!refusal && \(?\s*<p className="admin-header-intro">\{t\.intro\}<\/p>\s*\)?\}/,
        /\{me\.ok && \(\s*<AdminNav locale=\{locale\} roles=\{me\.data\.roles\} current="rewards" \/>\s*\)\}/,
        /<ActionsRefusal locale=\{locale\} error=\{refusal\} next="\/admin\/rewards" \/>/,
        /config=\{config\.ok \? config\.data : null\}/,
        /actions=\{\{ lookup: lookupXpAction, reverse: reverseXpAction \}\}/,
      ],
      'rewards',
    ],
    [
      certificatesPageSrc,
      [
        /Promise\.all\(\[\s*getPreferences\(\),\s*getAdminMe\(\),\s*getSignedInUserId\(\),?\s*\]\)/,
        /const t = adminActionsCopy\[locale\]\.certificates;/,
        /\{!refusal && \(?\s*<p className="admin-header-intro">\{t\.intro\}<\/p>\s*\)?\}/,
        /<AdminNav\s+locale=\{locale\}\s+roles=\{me\.data\.roles\}\s+current="certificates"\s+\/>/,
        /<ActionsRefusal\s+locale=\{locale\}\s+error=\{refusal\}\s+next="\/admin\/certificates"\s+\/>/,
        /adminId=\{adminId \?\? ''\}/,
        /find: findCertificateAction,\s*revoke: revokeCertificateAction,?/,
      ],
      'certificates',
    ],
    [
      rubricsPageSrc,
      [
        /Promise\.all\(\[\s*getPreferences\(\),\s*getAdminMe\(\),\s*getRubricVersions\(\),?\s*\]\)/,
        /const t = adminActionsCopy\[locale\]\.rubrics;/,
        /\{me\.ok && \(\s*<AdminNav locale=\{locale\} roles=\{me\.data\.roles\} current="rubrics" \/>\s*\)\}/,
        /<ActionsRefusal locale=\{locale\} error=\{refusal\} next="\/admin\/rubrics" \/>/,
        /rubrics=\{rubrics\.ok \? rubrics\.data : null\}/,
      ],
      'rubrics',
    ],
  ];
  for (const [path, res, kind] of pages) {
    const src = read(path);
    for (const re of res) assert.match(src, re, `${path}: ${re}`);
    assert.equal(src.match(/Promise\.all\(/g)?.length, 1, `${path}: one`);
    assert.match(src, /const refusal = refusalOf\(me\);/, path);
    assert.match(
      src,
      new RegExp(`title: adminActionsCopy\\[locale\\]\\.${kind}\\.title`),
      `${path}: metadata title`,
    );
    assert.match(src, /import \{ adminCopy \} from '\.\.\/copy';/, path);
    assert.match(src, /\{adminCopy\[locale\]\.eyebrow\}/, path);
  }
  assert.doesNotMatch(
    read(rubricsPageSrc),
    /t\.intro|admin-header-intro/,
    'the rubrics header has no intro (owner Q8)',
  );
});

test('AC4-AC6: the views keep their exports, handlers, focus moves, live regions and both dialogs; the dialogs follow the cards', () => {
  const rewards = read(rewardsViewSrc);
  for (const re of [
    /^'use client';/,
    /export type RewardsActions = \{/,
    /export function RewardsView\(\{\s*locale,\s*config,\s*actions,\s*initial,?\s*\}/,
    /signDisplay: 'exceptZero'/,
    /function lookup\(event: FormEvent<HTMLFormElement>\)/,
    /function openReverse\(row: AdminXpRow\)/,
    /function confirm\(\)/,
    /<ConfigSection locale=\{locale\} config=\{config\} \/>/,
    /<h3 id=\{`\$\{id\}-ledger`\} ref=\{ledgerRef\} tabIndex=\{-1\}>/,
    /<dl className="admin-facts">/,
  ])
    assert.match(rewards, re, `rewards view: ${re}`);
  assert.equal(rewards.match(/<Card\b/g)?.length, 2, 'two Cards');
  assert.equal(rewards.match(/<ModalDialog\b/g)?.length, 1, 'one dialog');
  assert.ok(
    rewards.lastIndexOf('</Card>') < rewards.indexOf('<ModalDialog'),
    'the dialog follows the cards',
  );
  const certificates = read(certificatesViewSrc);
  for (const re of [
    /^'use client';/,
    /export type CertificateLookup = /,
    /export type CertificatesActions = \{/,
    /export function CertificatesView\(\{\s*locale,\s*actions,\s*adminId,\s*initial,?\s*\}/,
    /function find\(event: FormEvent<HTMLFormElement>\)/,
    /function openRevoke\(\)/,
    /function confirm\(\)/,
    /const canRevoke = found\?\.status === 'active' && !own;/,
    /<dl className="admin-facts">\{facts\(found\)\}<\/dl>/,
    /className="admin-danger"/,
  ])
    assert.match(certificates, re, `certificates view: ${re}`);
  assert.equal(certificates.match(/<Card\b/g)?.length, 2, 'two Cards');
  assert.equal(certificates.match(/<ModalDialog\b/g)?.length, 1);
  assert.ok(
    certificates.lastIndexOf('</Card>') < certificates.indexOf('<ModalDialog'),
    'the dialog follows the cards',
  );
  // Revoke stays a direct child of the found card, after the dl.
  const found = certificates.slice(
    certificates.lastIndexOf('<Card'),
    certificates.lastIndexOf('</Card>'),
  );
  assert.ok(
    found.indexOf('</dl>') < found.indexOf('<Button variant="outlined"'),
    'Revoke after the facts',
  );
  const rubrics = read(rubricsViewSrc);
  assert.doesNotMatch(rubrics, /'use client'/, 'the rubrics view stays server');
  assert.match(
    rubrics,
    /export function RubricsView\(\{\s*locale,\s*rubrics,?\s*\}/,
  );
  assert.equal(rubrics.match(/<Card\b/g)?.length, 1, 'one Card per version');
  assert.ok(
    rubrics.indexOf('<Card') > rubrics.indexOf('if (versions.length === 0)'),
    'the empty and failed branches have no card',
  );
});

test('AC1-AC3: generateMetadata keeps the rewards, certificates and rubrics titles', async () => {
  for (const locale of locales) {
    state.locale = locale;
    const t = await copy(locale);
    for (const kind of ['rewards', 'certificates', 'rubrics'] as const) {
      const mod = (await load(pagePath[kind])) as {
        generateMetadata: () => Promise<{ title: string }>;
      };
      assert.deepEqual(await mod.generateMetadata(), { title: t[kind].title });
    }
  }
});

test('AC1-AC3: the pages read /v1/admin/me and, for rewards and rubrics, their configuration; nothing is written', async () => {
  const expected: Record<Kind, string[]> = {
    rewards: ['GET /v1/admin/me', 'GET /v1/admin/rewards-config'],
    certificates: ['GET /v1/admin/me'],
    rubrics: ['GET /v1/admin/me', 'GET /v1/admin/rubrics'],
  };
  for (const s of pageStates) {
    if (s.api.signedOut) continue;
    const { calls } = await renderWith('en', s.api, s.kind);
    assert.deepEqual(callsOf(calls), expected[s.kind], s.name);
    for (const call of calls) assert.equal(call.method, 'GET', s.name);
  }
});

// --- AC 1-3, 36: refusals and failures ------------------------------------------

test('AC1-AC3/AC36: a non-admin, a signed-out visitor and an unavailable /v1/admin/me get one refusal, with its link, and no card, table, form, input, button or intro', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    for (const kind of ['rewards', 'certificates', 'rubrics'] as const) {
      const login = `/login?next=${encodeURIComponent(`/admin/${kind}`)}`;
      const cases: [string, string, string | null][] = [
        [`${kind} not an admin`, t.refusal.forbidden, null],
        [`${kind} me forbidden`, t.refusal.forbidden, null],
        [`${kind} me unauthenticated`, t.refusal.unauthenticated, login],
        [`${kind} signed out`, t.refusal.unauthenticated, login],
        ...(kind === 'certificates'
          ? []
          : [
              [`${kind} me unavailable`, t.refusal.unavailable, ''] as [
                string,
                string,
                string,
              ],
            ]),
      ];
      for (const [name, text, href] of cases) {
        const html = await pageOf(locale, stateNamed(name));
        const what = `${locale} ${name}`;
        const list = alerts(html);
        assert.equal(list.length, 1, `${what}: one alert`);
        assert.ok(list[0]!.text.startsWith(text), `${what}: ${text}`);
        const alertLinks = links(list[0]!.inner);
        if (href === null)
          assert.equal(alertLinks.length, 0, `${what}: no link`);
        else {
          assert.equal(alertLinks.length, 1, `${what}: one link`);
          assert.equal(alertLinks[0]!.href, href, `${what}: ${href}`);
        }
        assert.equal(hasClass(html, 'admin-card'), false, `${what}: card`);
        assert.doesNotMatch(
          html,
          /<section\b|<table\b|<form\b|<input\b|<select\b|<textarea\b|<dialog\b|<dl\b/i,
          `${what}: no card, table, form, field, facts or dialog`,
        );
        assert.equal(buttons(html).length, 0, `${what}: no button`);
        assert.equal(hasClass(html, 'admin-header-intro'), false, what);
        assert.equal(hasClass(html, 'admin-note'), false, `${what}: note`);
        assert.equal(
          textOf(html).includes(t[kind].intro!),
          false,
          `${what}: intro`,
        );
      }
    }
    // 183d: on /admin/certificates an unavailable /v1/admin/me is its only
    // read failing, so the page shows the waking panel, with no alert.
    const waking = (
      await renderWith(locale, { ...certificatesOk, me: 500 }, 'certificates')
    ).html;
    assert.equal(alerts(waking).length, 0, `${locale}: no refusal`);
    assert.ok(hasClass(waking, 'dashboard-waking'), `${locale}: the panel`);
  }
});

test('AC11/AC24: a failed configuration read keeps its alert, with the reload link, inside the config card; the XP card and its form stay', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const html = await pageOf(locale, stateNamed('rewards config failed'));
    const list = alerts(html);
    assert.equal(list.length, 1, `${locale}: one alert`);
    assert.ok(list[0]!.text.startsWith(t.rewards.config.unavailable!));
    assert.deepEqual(
      links(list[0]!.inner).map((l) => l.href),
      [''],
      'the reload link',
    );
    const card = await checkCard(
      html,
      configCard,
      t.rewards.config.title!,
      `${locale} config failed`,
    );
    const body = children(card.body);
    assert.equal(body.length, 1, `${locale}: only the alert in the card`);
    assert.equal(attr(tagOf(body[0]!), 'role'), 'alert');
    assert.doesNotMatch(card.card, /<table\b/i);
    const xp = await checkCard(
      html,
      xpCard,
      t.rewards.lookup.title!,
      `${locale} xp`,
    );
    assert.match(xp.body, /^\s*<form\b/i, `${locale}: the lookup form stays`);
    assert.ok(hasClass(html, 'admin-header-intro'), `${locale}: intro`);
  }
});

test('AC6/AC13: a failed rubrics read shows one alert with the reload link and no note or card; no versions shows the note and the empty line, no card', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const failed = await pageOf(locale, stateNamed('rubrics failed'));
    const list = alerts(failed);
    assert.equal(list.length, 1, `${locale}: one alert`);
    assert.ok(list[0]!.text.startsWith(t.rubrics.unavailable!));
    assert.deepEqual(
      links(list[0]!.inner).map((l) => l.href),
      [''],
    );
    assert.equal(hasClass(failed, 'admin-card'), false, `${locale}: card`);
    assert.equal(hasClass(failed, 'admin-note'), false, `${locale}: note`);
    assert.doesNotMatch(failed, /<section\b|<table\b|<button\b/i);
    const empty = await pageOf(locale, stateNamed('rubrics empty'));
    assert.equal(hasClass(empty, 'admin-card'), false, `${locale}: card`);
    assert.doesNotMatch(empty, /<section\b|<table\b|<button\b/i);
    const view = viewArea(empty);
    const parts = children(view);
    assert.equal(parts.length, 2, `${locale}: the note, then the empty line`);
    assert.deepEqual(classesOf(tagOf(parts[0]!)), ['admin-note']);
    assert.equal(textOf(parts[0]!), t.rubrics.intro);
    assert.equal(tagOf(parts[1]!), '<p>');
    assert.equal(textOf(parts[1]!), t.rubrics.empty);
  }
});

// --- AC 9, 10: page root and header -------------------------------------------

/** The part of a page after the header and the sub-nav. */
function viewArea(html: string) {
  const inner = html.slice(tagOf(html).length, -'</div>'.length);
  let rest = inner.slice(outer(inner, 0).length);
  if (hasClass(tagOf(rest), 'admin-subnav'))
    rest = rest.slice(outer(rest, 0).length);
  return rest;
}

test('AC9/AC10: the three pages are div.admin-page.admin-content whose header holds the eyebrow, then one h1, then the intro for an admin on rewards and certificates only', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    for (const s of pageStates) {
      const html = await pageOf(locale, s);
      const what = `${locale} ${s.name}`;
      const intro =
        isAdminState(s) && s.kind !== 'rubrics' ? t[s.kind].intro! : null;
      assert.equal(tagName(html), 'div', `${what}: the root is a div`);
      const root = classesOf(tagOf(html));
      for (const cls of ['admin-page', 'admin-content'])
        assert.ok(root.includes(cls), `${what}: root .${cls}`);
      const headerTags = tags(html, 'header');
      assert.equal(headerTags.length, 1, `${what}: one header`);
      assert.deepEqual(
        classesOf(headerTags[0]!),
        ['admin-header'],
        `${what}: header.admin-header`,
      );
      assert.ok(
        tagOf(html.slice(tagOf(html).length))
          .toLowerCase()
          .startsWith('<header'),
        `${what}: the header comes first`,
      );
      const header = outer(html, html.search(/<header\b/i));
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
      assert.equal(textOf(h1s[0]![1]!), t[s.kind].title, `${what}: h1`);
      assert.equal(tagOf(h1s[0]![0]), '<h1>', `${what}: a plain h1`);
      assert.ok(header.indexOf(brow) < h1s[0]!.index, `${what}: eyebrow first`);
      const paragraphs = [...header.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/gi)];
      if (intro !== null) {
        assert.equal(paragraphs.length, 1, `${what}: one intro`);
        assert.deepEqual(
          classesOf(`<p${paragraphs[0]![1]}>`),
          ['admin-header-intro'],
          `${what}: p.admin-header-intro`,
        );
        assert.equal(textOf(paragraphs[0]![2]!), intro, `${what}: intro`);
        assert.ok(paragraphs[0]!.index > h1s[0]!.index, `${what}: after h1`);
      } else assert.equal(paragraphs.length, 0, `${what}: no intro`);
      const rest = header
        .slice(tagOf(header).length, -'</header>'.length)
        .replace(brow, '')
        .replace(h1s[0]![0], '')
        .replace(paragraphs[0]?.[0] ?? '', '');
      assert.equal(rest.trim(), '', `${what}: nothing else in the header`);
    }
  }
});

test('AC9: the sub-navigation follows the header, before the content, only when /v1/admin/me succeeds, with the current tab', async () => {
  for (const locale of locales) {
    for (const s of pageStates) {
      const html = await pageOf(locale, s);
      const what = `${locale} ${s.name}`;
      const meOk = typeof s.api.me === 'object' && !s.api.signedOut;
      if (!meOk) {
        assert.equal(hasClass(html, 'admin-subnav'), false, `${what}: nav`);
        continue;
      }
      const end = html.search(/<\/header>/i);
      const nav = indexOfClass(html, 'admin-subnav');
      assert.ok(nav > end, `${what}: sub-nav after the header`);
      const content = Math.min(
        ...[
          indexOfClass(html, 'admin-card'),
          indexOfClass(html, 'admin-note'),
          html.search(/role="alert"/i),
        ].filter((i) => i >= 0),
      );
      assert.ok(nav < content, `${what}: sub-nav before the content`);
      if (!isAdminState(s)) continue;
      const tab = links(byClass(html, 'admin-subnav')).find(
        (l) => attr(l.attrs, 'aria-current') === 'page',
      );
      assert.equal(tab?.href, `/admin/${s.kind}`, `${what}: current tab`);
    }
  }
});

// --- AC 11-15: cards ------------------------------------------------------------

type CardSpec = { kind: string; icon: string };
const configCard: CardSpec = { kind: 'admin-config-card', icon: 'settings' };
const xpCard: CardSpec = { kind: 'admin-xp-card', icon: 'progress' };
const lookupCard: CardSpec = { kind: 'admin-cert-lookup-card', icon: 'search' };
const certCard: CardSpec = { kind: 'admin-cert-card', icon: 'info' };
const rubricCard: CardSpec = { kind: 'admin-rubric-card', icon: 'tune' };
/** The card `section` of `spec.kind` labelled by an h2 holding `title`. */
async function checkCard(
  html: string,
  spec: CardSpec,
  title: string,
  what: string,
  index = 0,
) {
  const cards = allByClass(html, 'admin-card').filter((c) =>
    classesOf(tagOf(c)).includes(spec.kind),
  );
  assert.ok(cards.length > index, `${what}: a .${spec.kind}`);
  const card = cards[index]!;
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
  assert.deepEqual(
    classesOf(tagOf(head)),
    ['admin-card-head'],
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
    h2,
    body: inner.slice(head.length, -'</section>'.length),
  };
}
/** The result line `p[role=status]`, checked unchanged and empty. */
function checkResult(element: string, what: string, text = '') {
  assert.equal(tagName(element), 'p', `${what}: a p`);
  const tag = tagOf(element);
  assert.equal(attr(tag, 'role'), 'status', `${what}: role=status`);
  assert.equal(attr(tag, 'aria-live'), 'polite', `${what}: polite`);
  assert.equal(attr(tag, 'tabindex'), '-1', `${what}: tabindex -1`);
  assert.deepEqual(classesOf(tag), ['admin-result'], `${what}: class`);
  assert.equal(textOf(element), text, `${what}: text`);
}
/** The closed dialog: after the cards, with no content. */
function checkClosedDialog(html: string, after: string, what: string) {
  const at = html.search(/<dialog\b/i);
  assert.ok(at > html.indexOf(after), `${what}: the dialog follows`);
  const dialog = outer(html, at);
  assert.doesNotMatch(tagOf(dialog), /\sopen(=|\s|>)/i, `${what}: closed`);
  assert.ok(classesOf(tagOf(dialog)).includes('admin-modal'), what);
  assert.doesNotMatch(dialog, /<dl\b|<textarea\b|admin-dialog-actions/i, what);
  assert.match(
    html.slice(at + dialog.length),
    /^\s*(<\/div>)?\s*$/,
    `${what}: nothing after the dialog but the end of the page`,
  );
}

test('AC11/AC14: the rewards page shows the config Card (settings icon: note, version, three titled tables) then the XP Card (progress icon: form, result line); the dialog follows, closed', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const c = t.rewards.config;
    const html = await pageOf(locale, stateNamed('rewards ok'));
    const cfg = await checkCard(html, configCard, c.title!, `${locale} config`);
    const xp = await checkCard(
      html,
      xpCard,
      t.rewards.lookup.title!,
      `${locale} xp`,
    );
    assert.equal(allByClass(html, 'admin-card').length, 2, `${locale}: two`);
    assert.ok(html.indexOf(cfg.card) < html.indexOf(xp.card), 'config first');
    assert.match(
      html.slice(html.indexOf(cfg.card) + cfg.card.length),
      /^\s*<section\b/i,
      'the cards stack',
    );
    assert.equal(viewArea(html).indexOf(cfg.card), 0, 'the view starts');
    const body = children(cfg.body);
    assert.deepEqual(
      body.map((b) => `${tagName(b)}.${classesOf(tagOf(b)).join('.')}`),
      [
        'p.admin-note',
        'p.',
        'h3.',
        'div.admin-table-wrap',
        'h3.',
        'div.admin-table-wrap',
        'h3.',
        'div.admin-table-wrap',
      ],
      `${locale}: the config content`,
    );
    assert.deepEqual(
      [body[2], body[4], body[6]].map((h) => textOf(h!)),
      [c.xpTitle, c.levelsTitle, c.challengesTitle],
    );
    assert.equal(textOf(body[0]!), `${c.placeholder} ${c.codeOnly}`);
    const xb = children(xp.body);
    assert.equal(xb.length, 2, `${locale}: form, then the result line`);
    assert.equal(tagName(xb[0]!), 'form');
    for (const cls of ['admin-form', 'admin-role-form'])
      assert.ok(classesOf(tagOf(xb[0]!)).includes(cls), `form.${cls}`);
    assert.match(tagOf(xb[0]!), /\snovalidate=""/i, 'noValidate');
    checkResult(xb[1]!, `${locale} result`);
    checkClosedDialog(html, xp.card, locale);
  }
});

test('AC11/AC23: a looked-up ledger sits in the XP Card after the result line: div.admin-ledger with the focusable h3, the fact tiles, the table and the "newest 100" hint', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const l = t.rewards.lookup;
    for (const [name, initial, more] of [
      ['five rows', ledger(), false],
      ['newest 100', topLedger, true],
    ] as const) {
      const html = await rewardsView(locale, { initial });
      const what = `${locale} ${name}`;
      const xp = await checkCard(html, xpCard, l.title!, what);
      const xb = children(xp.body);
      assert.equal(xb.length, 3, `${what}: form, result line, ledger`);
      checkResult(xb[1]!, `${what} result`);
      assert.equal(tagName(xb[2]!), 'div');
      assert.deepEqual(classesOf(tagOf(xb[2]!)), ['admin-ledger']);
      const parts = children(innerOf(xb[2]!));
      assert.equal(parts.length, more ? 4 : 3, `${what}: ledger parts`);
      assert.equal(tagName(parts[0]!), 'h3');
      assert.equal(attr(tagOf(parts[0]!), 'tabindex'), '-1');
      assert.equal(textOf(parts[0]!), l.ledgerTitle);
      assert.equal(tagName(parts[1]!), 'dl');
      assert.deepEqual(classesOf(tagOf(parts[1]!)).sort(), [
        'admin-facts',
        'admin-review-facts',
      ]);
      assert.deepEqual(classesOf(tagOf(parts[2]!)), ['admin-table-wrap']);
      if (more) {
        assert.deepEqual(classesOf(tagOf(parts[3]!)), ['hint']);
        assert.equal(textOf(parts[3]!), l.more);
      }
      const facts = children(innerOf(parts[1]!));
      assert.equal(facts.length, 4, `${what}: four fact tiles`);
      for (const f of facts) assert.match(f, /^<div><dt>[^<]+<\/dt><dd>/);
      assert.ok(
        textOf(facts[3]!).includes(more ? l.topLevel! : l.nextLevel!),
        `${what}: next level`,
      );
    }
    const empty = await rewardsView(locale, { initial: emptyLedger });
    const xp = await checkCard(empty, xpCard, l.title!, `${locale} empty`);
    const xb = children(xp.body);
    checkResult(xb[1]!, `${locale} empty result`, l.empty);
    const parts = children(innerOf(xb[2]!));
    assert.deepEqual(
      parts.map((p) => tagName(p)),
      ['h3', 'dl'],
      `${locale}: an empty ledger has no table`,
    );
  }
});

test('AC12: the certificates page shows the lookup Card (search icon) with the form then the result line; no found card yet; the dialog follows, closed', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    for (const name of [
      'certificates ok',
      'certificates signed-in id unknown',
    ]) {
      const html = await pageOf(locale, stateNamed(name));
      const what = `${locale} ${name}`;
      const card = await checkCard(
        html,
        lookupCard,
        t.certificates.lookup.title!,
        what,
      );
      assert.equal(allByClass(html, 'admin-card').length, 1, `${what}: 1`);
      assert.equal(viewArea(html).indexOf(card.card), 0, `${what}: first`);
      const body = children(card.body);
      assert.equal(body.length, 2, `${what}: form, result line`);
      assert.equal(tagName(body[0]!), 'form');
      for (const cls of ['admin-form', 'admin-role-form'])
        assert.ok(classesOf(tagOf(body[0]!)).includes(cls), `form.${cls}`);
      checkResult(body[1]!, `${what} result`);
      checkClosedDialog(html, card.card, what);
    }
  }
});

test('AC12/AC22: a found certificate is a Card (info icon) with the focusable h2, the fact tiles, then an outlined Revoke at the end only when active and not the admin own; the own note otherwise', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const k = t.certificates.card;
    for (const [name, initial, revoke, own] of [
      ['active', activeCert, true, false],
      ['revoked', revokedCert, false, false],
      ['own', ownCert, false, true],
    ] as const) {
      const html = await certificatesView(locale, { initial });
      const what = `${locale} ${name}`;
      const lookup = await checkCard(
        html,
        lookupCard,
        t.certificates.lookup.title!,
        what,
      );
      const card = await checkCard(html, certCard, k.title!, what);
      assert.ok(html.indexOf(lookup.card) < html.indexOf(card.card), what);
      assert.equal(attr(tagOf(card.h2.whole), 'tabindex'), '-1', what);
      const body = children(card.body);
      const expected = [
        'dl',
        ...(revoke ? ['button'] : []),
        ...(own ? ['p'] : []),
      ];
      assert.deepEqual(
        body.map((b) => tagName(b)),
        expected,
        what,
      );
      assert.deepEqual(classesOf(tagOf(body[0]!)).sort(), [
        'admin-facts',
        'admin-review-facts',
      ]);
      assert.equal(children(innerOf(body[0]!)).length, 6, `${what}: 6 tiles`);
      if (revoke) {
        const b = buttons(body[1]!)[0]!;
        assert.deepEqual(b.cls.split(/\s+/).sort(), [
          'ui-button',
          'ui-button-outlined',
        ]);
        assert.equal(b.text, k.revoke);
        assert.equal(b.type, 'button');
      }
      if (own) {
        assert.deepEqual(classesOf(tagOf(body[1]!)), ['hint']);
        assert.equal(textOf(body[1]!), k.own);
      }
      assert.equal(
        buttons(withoutDialog(html)).filter((b) => b.text === k.revoke).length,
        revoke ? 1 : 0,
        `${what}: Revoke count`,
      );
      checkClosedDialog(html, card.card, what);
    }
    const none = await certificatesView(locale, { initial: null });
    assert.equal(hasClass(none, 'admin-cert-card'), false, `${locale}: none`);
    const lookup = await checkCard(
      none,
      lookupCard,
      t.certificates.lookup.title!,
      `${locale} none`,
    );
    checkResult(children(lookup.body)[1]!, `${locale} none`, k.none);
  }
});

test('AC13: the rubrics page shows the intro note outside every card, then one Card per version newest first (tune icon): fact tiles, the criteria table, the approval lines, the draft note; no button', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const r = t.rubrics;
    const number = new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en');
    const html = await pageOf(locale, stateNamed('rubrics ok'));
    const parts = children(viewArea(html));
    assert.equal(parts.length, 4, `${locale}: the note and three cards`);
    assert.deepEqual(classesOf(tagOf(parts[0]!)), ['admin-note']);
    assert.equal(textOf(parts[0]!), r.intro);
    const shapes: Record<number, string[]> = {
      3: ['dl', 'div', 'p'],
      2: ['dl', 'div', 'p', 'p'],
      1: ['dl', 'div', 'p'],
    };
    for (const [i, version] of [3, 2, 1].entries()) {
      const what = `${locale} version ${version}`;
      const name = fill(r.version!, { version: number.format(version) });
      const card = await checkCard(html, rubricCard, name, what, i);
      assert.equal(card.card, parts[i + 1], `${what}: in order`);
      assert.equal(
        attr(tagOf(card.card), 'aria-labelledby'),
        `rubric-${version}`,
        `${what}: rubric-${version}`,
      );
      const body = children(card.body);
      assert.deepEqual(
        body.map((b) => tagName(b)),
        shapes[version],
        what,
      );
      assert.deepEqual(classesOf(tagOf(body[0]!)).sort(), [
        'admin-facts',
        'admin-review-facts',
      ]);
      assert.equal(children(innerOf(body[0]!)).length, 2, `${what}: 2 tiles`);
      assert.deepEqual(classesOf(tagOf(body[1]!)), ['admin-table-wrap']);
      if (version === 3) {
        assert.deepEqual(classesOf(tagOf(body[2]!)), ['admin-note']);
        assert.equal(
          textOf(body[2]!),
          fill(r.notApprovable!, { total: number.format(90) }),
        );
      }
      if (version === 1) assert.equal(textOf(body[2]!), r.setUp);
    }
    assert.equal(allByClass(html, 'admin-card').length, 3, `${locale}: 3`);
    assert.doesNotMatch(html, /<button\b/i, `${locale}: no button`);
    assert.doesNotMatch(html, /<dialog\b|<form\b/i, `${locale}: read-only`);
  }
});

test('AC14: every admin-card is a section.ui-card in every state; no <section in the nine route files; the views import AppIcon and Card from @elzero/ui', async () => {
  for (const { name, locale, html } of await everyState())
    for (const section of tags(html, 'section'))
      assert.ok(
        classesOf(section).includes('ui-card') &&
          classesOf(section).includes('admin-card'),
        `${locale} ${name}: ${section}`,
      );
  for (const path of [...changedSources.slice(0, 9)])
    assert.doesNotMatch(read(path), /<section\b/, `${path}: no raw section`);
  for (const path of [rewardsViewSrc, certificatesViewSrc])
    assert.match(
      read(path),
      /import \{ AppIcon, Button, Card, ModalDialog \} from '@elzero\/ui';/,
      path,
    );
  assert.match(
    read(rubricsViewSrc),
    /import \{ AppIcon, Card \} from '@elzero\/ui';/,
  );
});

// --- AC 16-22: facts, tables, actions, forms ---------------------------------

test('AC16/AC25: the ledger, found-certificate and rubric dls carry admin-facts and admin-review-facts; the dialog facts stay dl.admin-facts outside every card', () => {
  for (const path of [rewardsViewSrc, certificatesViewSrc, rubricsViewSrc]) {
    const src = read(path);
    assert.equal(
      src.match(/<dl className="admin-facts admin-review-facts">/g)?.length,
      1,
      `${path}: one tile dl`,
    );
    assert.doesNotMatch(src, /<dl className="admin-review-facts">/, path);
  }
  for (const path of [rewardsViewSrc, certificatesViewSrc]) {
    const src = read(path);
    assert.equal(
      src.match(/<dl className="admin-facts">/g)?.length,
      1,
      `${path}: the dialog facts`,
    );
    assert.ok(
      src.indexOf('<dl className="admin-facts">') > src.indexOf('<ModalDialog'),
      `${path}: inside the dialog`,
    );
  }
});

type Table = {
  caption: string;
  heads: string[];
  rows: { cells: string[]; labels: (string | undefined)[] }[];
  foot: string;
};
function tablesOf(html: string): Table[] {
  return [...html.matchAll(/<table\b/gi)].map((m) => {
    const table = outer(html, m.index);
    assert.deepEqual(classesOf(tagOf(table)), ['admin-table'], 'table class');
    const caption =
      /<caption class="visually-hidden">([\s\S]*?)<\/caption>/i.exec(table);
    assert.ok(caption, 'a visually-hidden caption');
    const thead = outer(table, table.search(/<thead\b/i));
    const heads = [...thead.matchAll(/<th\b([^>]*)>([\s\S]*?)<\/th>/gi)].map(
      (h) => {
        assert.equal(attr(h[1]!, 'scope'), 'col', 'th scope=col');
        return textOf(h[2]!);
      },
    );
    const tbody = outer(table, table.search(/<tbody\b/i));
    const rows = [...tbody.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(
      (r) => {
        const tds = [...r[1]!.matchAll(/<td\b[^>]*>/gi)].map((td) =>
          outer(r[1]!, td.index),
        );
        return {
          cells: tds,
          labels: tds.map((td) => attr(tagOf(td), 'data-label')),
        };
      },
    );
    const footAt = table.search(/<tfoot\b/i);
    return {
      caption: textOf(caption[1]!),
      heads,
      rows,
      foot: footAt < 0 ? '' : outer(table, footAt),
    };
  });
}

test('AC17: every table keeps its wrapper, visually-hidden caption, th scope=col, column order and a data-label equal to its column on every cell', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const c = t.rewards.config;
    const l = t.rewards.lookup;
    const r = t.rubrics;
    const number = new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en');
    const check = (table: Table, caption: string, heads: string[]) => {
      assert.equal(table.caption, caption, `${locale}: caption ${caption}`);
      assert.deepEqual(table.heads, heads, `${locale}: ${caption} columns`);
      assert.ok(table.rows.length > 0, `${locale}: ${caption} rows`);
      for (const row of table.rows)
        assert.deepEqual(row.labels, heads, `${locale}: ${caption} labels`);
    };
    const rewards = tablesOf(await rewardsView(locale, { initial: ledger() }));
    assert.equal(rewards.length, 4, `${locale}: config 3 + ledger`);
    check(rewards[0]!, c.xpTitle!, [c.eventColumn!, c.xpColumn!]);
    check(rewards[1]!, c.levelsTitle!, [c.levelColumn!, c.neededColumn!]);
    check(rewards[2]!, c.challengesTitle!, [
      c.nameColumn!,
      c.periodColumn!,
      c.targetColumn!,
      c.xpColumn!,
      c.versionColumn!,
      c.effectiveColumn!,
    ]);
    check(rewards[3]!, l.caption!, [
      l.timeColumn!,
      l.eventColumn!,
      l.sourceColumn!,
      l.versionColumn!,
      l.xpColumn!,
      l.statusColumn!,
      l.actionColumn!,
    ]);
    assert.equal(rewards[3]!.rows.length, 5, `${locale}: five ledger rows`);
    assert.equal(rewards[1]!.rows.length, config.levels.length);
    const rubrics = tablesOf(await pageOf(locale, stateNamed('rubrics ok')));
    assert.equal(rubrics.length, 3);
    for (const [i, version] of [3, 2, 1].entries()) {
      check(
        rubrics[i]!,
        fill(r.caption!, { version: number.format(version) }),
        [r.criterionColumn!, r.pointsColumn!],
      );
      const foot = rubrics[i]!.foot;
      assert.match(
        foot,
        /^<tfoot><tr><th scope="row">[^<]+<\/th><td>[^<]+<\/td><\/tr><\/tfoot>$/,
        `${locale} v${version}: the Total row, its td without data-label`,
      );
      assert.equal(textOf(foot.match(/<th\b[^>]*>([^<]*)/)![1]!), r.total);
    }
    assert.equal(
      tablesOf(await pageOf(locale, stateNamed('rewards config failed')))
        .length,
      0,
    );
  }
});

test('AC18: in every rendered state every td[data-label] holds exactly one in-flow child (one text run or one element), ignoring span.visually-hidden', async () => {
  let cells = 0;
  for (const { name, locale, html } of await everyState())
    for (const m of html.matchAll(/<td\b[^>]*\sdata-label="[^"]*"[^>]*>/gi)) {
      const td = outer(html, m.index);
      const inFlow = nodes(innerOf(td)).filter(
        (n) =>
          n.kind === 'text' ||
          !classesOf(tagOf(n.html)).includes('visually-hidden'),
      );
      assert.equal(
        inFlow.length,
        1,
        `${locale} ${name}: one in-flow child in ${td.slice(0, 160)}`,
      );
      cells += 1;
    }
  assert.ok(cells > 100, `cells checked: ${cells}`);
});

test('AC18/AC22/AC27: the ledger cells: <time>, the event word, the source and signed XP in <bdi dir="ltr">, the status word, an outlined Reverse per reversible row or the dash with a hidden "None"', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const l = t.rewards.lookup;
    const html = withoutDialog(
      await rewardsView(locale, { initial: ledger() }),
    );
    const table = tablesOf(byClass(html, 'admin-xp-card'))[0]!;
    const signed = new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en', {
      signDisplay: 'exceptZero',
    });
    ledger().rows.forEach((row, i) => {
      const what = `${locale} row ${i}`;
      const cells = table.rows[i]!.cells.map((td) => innerOf(td));
      assert.match(cells[0]!, /^<time\b[^>]*>[^<]+<\/time>$/, `${what}: time`);
      assert.equal(cells[1], t.rewards.events[row.eventKind], `${what}: event`);
      assert.equal(
        cells[2],
        `<bdi dir="ltr" class="mono">${row.sourceId}</bdi>`,
        `${what}: source`,
      );
      assert.equal(
        cells[4],
        `<bdi dir="ltr">${signed.format(row.xp)}</bdi>`,
        `${what}: signed XP`,
      );
      assert.doesNotMatch(cells[5]!, /</, `${what}: status is text`);
      if (row.reversible) {
        const b = buttons(cells[6]!);
        assert.equal(b.length, 1, `${what}: Reverse`);
        assert.equal(b[0]!.text, l.reverse);
        assert.deepEqual(b[0]!.cls.split(/\s+/).sort(), [
          'ui-button',
          'ui-button-outlined',
        ]);
        const ids = (attr(b[0]!.attrs, 'aria-describedby') ?? '').split(' ');
        assert.equal(ids.length, 2, `${what}: event and time ids`);
        for (const id of ids)
          assert.match(html, new RegExp(`<td\\b[^>]*\\sid="${escapeRe(id)}"`));
      } else
        assert.equal(
          cells[6],
          `<span aria-hidden="true">\u2013</span><span class="visually-hidden">${l.none}</span>`,
          `${what}: the dash and None`,
        );
    });
    assert.equal(
      buttons(html).filter((b) => b.text === l.reverse).length,
      2,
      `${locale}: one Reverse per reversible row`,
    );
  }
});

test('AC21/AC22: "Show XP" and "Find" are filled submit buttons; the User ID and code fields are mono, ltr and labelled; the certificate radios sit in fieldset.admin-choice; rubrics render no button', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const rewards = withoutDialog(
      await pageOf(locale, stateNamed('rewards ok')),
    );
    const certificates = withoutDialog(
      await pageOf(locale, stateNamed('certificates ok')),
    );
    for (const [html, text, name] of [
      [rewards, t.rewards.lookup.submit, 'userId'],
      [certificates, t.certificates.lookup.submit, 'userId'],
    ] as const) {
      const form = outer(html, html.search(/<form\b/i));
      const list = buttons(form);
      assert.equal(list.length, 1, `${locale}: one button in the form`);
      assert.equal(list[0]!.text, text);
      assert.equal(list[0]!.type, 'submit');
      assert.deepEqual(list[0]!.cls.split(/\s+/).sort(), [
        'ui-button',
        'ui-button-filled',
      ]);
      const input = tags(form, 'input').find((i) => attr(i, 'name') === name);
      assert.ok(input, `${locale}: input ${name}`);
      assert.equal(attr(input, 'dir'), 'ltr');
      assert.deepEqual(classesOf(input), ['mono']);
      assert.match(
        form,
        new RegExp(`<label for="${escapeRe(attr(input, 'id')!)}"`),
      );
      assert.ok(hasClass(form, 'field'), `${locale}: div.field`);
    }
    const fieldset = byClass(certificates, 'admin-choice');
    assert.equal(tagName(fieldset), 'fieldset');
    assert.match(fieldset, /<legend>[^<]+<\/legend>/);
    const radios = tags(fieldset, 'input');
    assert.equal(radios.length, 2);
    for (const radio of radios) {
      assert.equal(attr(radio, 'type'), 'radio');
      assert.equal(attr(radio, 'name'), 'by');
    }
    assert.equal(
      buttons(await pageOf(locale, stateNamed('rubrics ok'))).length,
      0,
    );
  }
});

// --- AC 26, 27: dates and numbers ---------------------------------------------

test('AC26/AC27: the views format dates with ar-EG or en, a long date in UTC (the ledger time with a short time); no medium date; signDisplay only in the rewards formats', () => {
  for (const path of [rewardsViewSrc, certificatesViewSrc, rubricsViewSrc]) {
    const src = read(path);
    assert.match(src, /dateStyle: 'long'/, `${path}: long date`);
    assert.doesNotMatch(src, /dateStyle: 'medium'/, `${path}: no medium`);
    assert.match(src, /timeZone: 'UTC'/, `${path}: UTC`);
    assert.match(src, /locale === 'ar' \? 'ar-EG' : 'en'/, `${path}: locales`);
  }
  const rewards = read(rewardsViewSrc);
  assert.equal(rewards.match(/dateStyle: 'long'/g)?.length, 2);
  assert.equal(rewards.match(/timeStyle: 'short'/g)?.length, 1);
  assert.equal(rewards.match(/signDisplay: 'exceptZero'/g)?.length, 1);
  assert.equal(rewards.match(/signDisplay/g)?.length, 1);
  for (const path of [
    certificatesViewSrc,
    rubricsViewSrc,
    rewardsPageSrc,
    certificatesPageSrc,
    rubricsPageSrc,
    ...Object.values(loadingSrc),
  ]) {
    assert.doesNotMatch(read(path), /signDisplay|timeStyle/, path);
  }
  assert.equal(read(certificatesViewSrc).match(/dateStyle/g)?.length, 1);
  assert.equal(read(rubricsViewSrc).match(/dateStyle/g)?.length, 1);
});

test('AC26: every rendered date is the long UTC date and every ledger time the long date with a short time (Arabic-Indic digits, no U+200F); "Reversed on" and "Revoked on" carry the long date', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const tag = locale === 'ar' ? 'ar-EG' : 'en';
    const date = new Intl.DateTimeFormat(tag, {
      dateStyle: 'long',
      timeZone: 'UTC',
    });
    const time = new Intl.DateTimeFormat(tag, {
      dateStyle: 'long',
      timeStyle: 'short',
      timeZone: 'UTC',
    });
    const l = t.rewards.lookup;
    const pages = [
      await rewardsView(locale, { initial: ledger() }),
      await certificatesView(locale, { initial: activeCert }),
      await certificatesView(locale, { initial: revokedCert }),
      await pageOf(locale, stateNamed('rubrics ok')),
    ];
    let count = 0;
    for (const html of pages) {
      const timeCells = new Set(
        [
          ...html.matchAll(
            new RegExp(
              `<td\\b[^>]*data-label="${escapeRe(l.timeColumn!)}"[^>]*>(<time\\b[^>]*>[^<]*</time>)`,
              'gi',
            ),
          ),
        ].map((m) => m[1]),
      );
      for (const m of html.matchAll(/<time\b([^>]*)>([\s\S]*?)<\/time>/gi)) {
        const value = attr(m[1]!, 'datetime');
        assert.ok(value, 'dateTime');
        const format = timeCells.has(m[0]) ? time : date;
        assert.equal(
          m[2],
          format.format(new Date(value)),
          `${locale} ${value}`,
        );
        if (locale === 'ar') {
          assert.match(m[2]!, /[٠-٩]/, 'Arabic-Indic digits');
          assert.doesNotMatch(m[2]!, /[0-9]/, 'no Western digits');
        }
        assert.doesNotMatch(m[2]!, /\u200F/, 'no U+200F');
        count += 1;
      }
    }
    assert.ok(count >= 12, `${locale}: dates rendered (${count})`);
    const ledgerHtml = pages[0]!;
    assert.ok(
      textOf(ledgerHtml).includes(
        fill(l.reversedOn!, {
          date: date.format(new Date('2026-12-14T09:30:00.000Z')),
        }),
      ),
      `${locale}: Reversed on the long date`,
    );
    assert.ok(
      textOf(pages[2]!).includes(
        fill(t.certificates.card.revokedOn!, {
          date: date.format(new Date('2026-12-14T09:30:00.000Z')),
        }),
      ),
      `${locale}: Revoked on the long date`,
    );
    if (locale === 'ar') {
      assert.ok(
        textOf(pages[3]!).includes('١٤ ديسمبر ٢٠٢٦'),
        'the measured Arabic long date',
      );
      assert.ok(
        textOf(ledgerHtml).includes('١٤ ديسمبر ٢٠٢٦ في ٩:٣٠ ص'),
        'the measured Arabic long time',
      );
    } else {
      assert.ok(textOf(pages[3]!).includes('December 14, 2026'));
      assert.ok(textOf(ledgerHtml).includes('December 14, 2026 at 9:30 AM'));
    }
  }
});

test('AC27: ids, source and challenge keys, unknown criteria and codes stay in <bdi dir="ltr" class="mono">, names and reasons in <bdi dir="auto">; counts in ar-EG digits', async () => {
  for (const locale of locales) {
    const ledgerHtml = await rewardsView(locale, { initial: ledger() });
    for (const id of [learnerId, sourceUuid, longKey])
      assert.match(
        ledgerHtml,
        new RegExp(`<bdi dir="ltr" class="mono">${escapeRe(id)}</bdi>`),
        `${locale}: ${id}`,
      );
    const cert = await certificatesView(locale, { initial: activeCert });
    for (const id of [
      learnerId,
      versionId,
      '0123-4567-89AB-CDEF-GHJK-MNPQ-RSTV-WXYZ',
    ])
      assert.match(
        cert,
        new RegExp(`<bdi dir="ltr" class="mono">${escapeRe(id)}</bdi>`),
        `${locale}: ${id}`,
      );
    assert.match(
      cert,
      new RegExp(`<bdi dir="auto">${escapeRe(longName)}</bdi>`),
    );
    const rubrics = await pageOf(locale, stateNamed('rubrics ok'));
    assert.match(
      rubrics,
      /<bdi dir="ltr" class="mono">accessibility_extra_checks<\/bdi>/,
    );
    assert.match(
      rubrics,
      new RegExp(`<bdi dir="auto">${escapeRe(longReason)}</bdi>`),
    );
    if (locale === 'ar') {
      assert.match(textOf(ledgerHtml), /١٬١٠٥/, 'the balance in ar-EG');
      assert.doesNotMatch(
        textOf(rubrics).replace(/<[^>]*>/g, ''),
        /\b(40|25|20|15|100|90)\b/,
        'no Western points',
      );
    }
  }
});

// --- AC 28: loading ----------------------------------------------------------

test('AC28: the three loading states render the admin-content wrapper with one loading card holding the status line, no h2, label or spinner', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    for (const kind of ['rewards', 'certificates', 'rubrics'] as const) {
      const html = await renderLoading(locale, loadingPaths[kind]);
      const what = `${locale} ${kind} loading`;
      assert.equal(tagName(html), 'div', what);
      assert.deepEqual(
        classesOf(tagOf(html)).sort(),
        ['admin-content', 'admin-page'],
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
      assert.equal(p[2], t[kind].loading, `${what}: loading text`);
      assert.doesNotMatch(html, /<h\d\b|<svg\b/i, `${what}: no heading`);
      const src = read(loadingSrc[kind]);
      assert.match(src, /import \{ Card \} from '@elzero\/ui';/, what);
      assert.match(src, /await getPreferences\(\)/, what);
      assert.match(
        src,
        new RegExp(`adminActionsCopy\\[locale\\]\\.${kind}\\.loading`),
        what,
      );
    }
  }
});

// --- AC 33, 35, 36: every state ---------------------------------------------

const hidden = /[\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/u;

test('AC33: no bidi or invisible character in the rendered pages, in any state, except the U+061C of a signed XP number right inside its <bdi dir="ltr"> in a ledger cell', async () => {
  for (const { name, locale, html } of await everyState()) {
    const cleaned = html.replace(/<td\b[^>]*>[\s\S]*?<\/td>/gi, (td) =>
      td.replace(
        /^(<td\b[^>]*><bdi dir="ltr">)\u061C(?=[-+\u2212][٠-٩]+<\/bdi><\/td>$)/,
        '$1',
      ),
    );
    const at = [...cleaned].findIndex((ch) => hidden.test(ch));
    assert.equal(at, -1, `${locale} ${name}: hidden character at ${at}`);
  }
});

test('AC35: one h1 on a page, one h2 per card and none outside, no skipped heading level, every icon hidden, no positive tabindex', async () => {
  for (const { name, locale, html, kind } of await everyState()) {
    const what = `${locale} ${name}`;
    const page = withoutDialog(html);
    const levels = headings(page);
    if (kind === 'page')
      assert.equal(levels.filter((l) => l === 1).length, 1, `${what}: one h1`);
    levels.forEach((level, i) => {
      const previous = i === 0 ? (kind === 'page' ? 0 : 1) : levels[i - 1]!;
      assert.ok(level <= previous + 1, `${what}: h${level} after h${previous}`);
    });
    const cards = allByClass(page, 'admin-card');
    for (const card of cards)
      assert.equal(
        (card.match(/<h2\b/gi) ?? []).length,
        hasClass(card, 'admin-loading') ? 0 : 1,
        `${what}: one h2 per card`,
      );
    assert.equal(
      levels.filter((l) => l === 2).length,
      cards.filter((c) => !hasClass(c, 'admin-loading')).length,
      `${what}: no h2 outside a card`,
    );
    for (const card of cards)
      for (const h3 of card.matchAll(/<h3\b/gi))
        assert.ok(h3.index! > card.search(/<h2\b/i), `${what}: h3 after h2`);
    assert.ok(allIconsHidden(html), `${what}: icons hidden`);
    for (const m of html.matchAll(/\stabindex="(-?\d+)"/gi))
      assert.ok(Number(m[1]) <= 0, `${what}: tabindex ${m[1]}`);
  }
});

const banned = [
  'PRD',
  '§',
  'Role-Gated',
  'Privileged',
  'Role: Publisher & Reviewer',
  'editor_01',
  'SUB-',
  'XP-901',
  'SLA',
  'Auto Check',
  'Alias',
  'Rollback',
  '✓',
  '↺',
  '9 Days',
  '1,240',
  'assignment_pass',
  'project_accepted',
  'placement_pass',
  'challenge_verified',
  'xp.reverse',
  'certificate.revoke',
  'rubric.approve',
  'role.grant',
  'role.revoke',
];

test('AC36: no state renders the Figma prototype text, a raw event or audit action key, or an email', async () => {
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

// --- AC 7, 8, 32, 33, 37, 38: boundaries and server-side gating ----------------

const changedSources = [
  rewardsPageSrc,
  loadingSrc.rewards,
  rewardsViewSrc,
  certificatesPageSrc,
  loadingSrc.certificates,
  certificatesViewSrc,
  rubricsPageSrc,
  loadingSrc.rubrics,
  rubricsViewSrc,
  './admin-rewards-restyle.test.ts',
];

test('AC33: no bidi or invisible character in the nine changed sources, this test or the 86d CSS section', () => {
  for (const path of changedSources) {
    const at = [...read(path)].findIndex((ch) => hidden.test(ch));
    assert.equal(at, -1, `${path}: hidden character at code point ${at}`);
  }
  const at = [...section86d().text].findIndex((ch) => hidden.test(ch));
  assert.equal(at, -1, `86d section: hidden character at code point ${at}`);
});

// sha256 on abdy/86c (0082aef) of the files 86d keeps unedited.
const unchanged: Record<string, string> = {
  './admin/rewards/actions.ts': fileText['./admin/rewards/actions.ts'],
  './admin/certificates/actions.ts':
    fileText['./admin/certificates/actions.ts'],
  './admin/actions-copy.ts': fileText['./admin/actions-copy.ts'],
  './admin/actions-refusal.tsx': fileText['./admin/actions-refusal.tsx'],
  './admin/reason-field.tsx': fileText['./admin/reason-field.tsx'],
  // re-taken for #124
  './admin/admin-nav.tsx': fileText['./admin/admin-nav.tsx'],
  // re-taken for admin-unpublish
  './admin/copy.ts': fileText['./admin/copy.ts'],
  './admin/reviews-copy.ts': fileText['./admin/reviews-copy.ts'],
  // re-taken for admin-unpublish and #123 web, then for #84c (planner web) and #124
  './api-client.ts': fileText['./api-client.ts'],
  './supabase-server.ts': fileText['./supabase-server.ts'],
  './server-preferences.ts': fileText['./server-preferences.ts'],
  './shell.tsx': fileText['./shell.tsx'],
};
// The server side that decides every permission and writes every audit row.
const server: Record<string, string> = {
  '../middleware.ts': fileText['../middleware.ts'],
  '../../api/src/admin-actions.ts': fileText['../../api/src/admin-actions.ts'],
  '../../../packages/database/src/admin-actions.ts':
    fileText['../../../packages/database/src/admin-actions.ts'],
  '../../../packages/database/src/xp.ts':
    fileText['../../../packages/database/src/xp.ts'],
  // #176: setShare runs set_share in a transaction with local timeouts.
  '../../../packages/database/src/certificates.ts':
    fileText['../../../packages/database/src/certificates.ts'],
  '../../../packages/shared/src/admin-actions.ts':
    fileText['../../../packages/shared/src/admin-actions.ts'],
};

test('AC7/AC32: the server actions, the actions, admin and reviews copy, the sub-navigation and refusal, the reason field, the API client, the Supabase and preferences helpers and the shell are unchanged', () => {
  for (const [path, digest] of Object.entries(unchanged))
    assert.equal(sha(read(path)), digest, path);
});

test('AC7/AC36: server-side gating and audit writes are unchanged: middleware, the admin-actions API routes, the database functions and the shared schemas', () => {
  for (const [path, digest] of Object.entries(server))
    assert.equal(sha(read(path)), digest, path);
});

test('AC7: both server actions re-parse with the shared schemas and only forward', () => {
  const rewards = read('./admin/rewards/actions.ts');
  assert.match(rewards, /^'use server';/);
  assert.match(rewards, /adminXpQuerySchema\.safeParse\(\{ userId \}\)/);
  assert.match(rewards, /xpReversalBodySchema\.safeParse\(body\)/);
  const certificates = read('./admin/certificates/actions.ts');
  assert.match(certificates, /^'use server';/);
  assert.match(
    certificates,
    /adminCertificateQuerySchema\.safeParse\(lookup\)/,
  );
  assert.match(
    certificates,
    /certificateRevocationBodySchema\.safeParse\(body\)/,
  );
});

test('AC37: admin-restyle.test.ts no longer pins the nine changed files and still pins the actions copy and both server actions', () => {
  const src = read('./admin-restyle.test.ts');
  const start = src.indexOf('const otherAdmin: Record<string, string> = {');
  assert.ok(start >= 0, 'the otherAdmin map');
  const block = src.slice(start, src.indexOf('\n};', start));
  for (const path of changedSources.slice(0, 9))
    assert.equal(block.includes(`'${path}'`), false, `${path} unpinned`);
  for (const path of [
    './admin/actions-copy.ts',
    './admin/certificates/actions.ts',
    './admin/rewards/actions.ts',
  ]) {
    // The pin lives in test-pins.ts: admin-restyle maps the path to the
    // shared fileText entry, which is the digest this test pins too.
    assert.match(
      block,
      new RegExp(`'${escapeRe(path)}':\\s*fileText\\['${escapeRe(path)}'\\]`),
      `${path} still pinned`,
    );
    assert.equal(
      fileText[path as keyof typeof fileText],
      unchanged[path],
      `${path} pinned at this test's digest`,
    );
  }
});

test('AC37: admin-roles-restyle.test.ts bounds its 86c section at the 86d header', () => {
  const src = read('./admin-roles-restyle.test.ts');
  assert.ok(
    src.includes(
      "const header86d = '/* Rewards, certificates and rubrics restyle (86d of #86),';",
    ),
    'the 86d header constant',
  );
  assert.ok(
    src.includes(
      '  const end = all.indexOf(header86d, start);\n  const text = end < 0 ? all.slice(start) : all.slice(start, end);\n',
    ),
    'section86c() stops at the 86d header',
  );
  assert.ok(
    header86d.startsWith(src.match(/const header86d = '([^']*)'/)![1]!),
  );
});

test('AC32/AC38: the changed sources log nothing, fetch nothing, use no storage, inline style, raw HTML, hex colour or physical side, and import only the allowed modules; no dependency is added', () => {
  const pageImports = (view: string, extra: string[] = []) => [
    '../../api-client',
    '../../server-preferences',
    '../actions-copy',
    '../actions-refusal',
    // 183d: the waking panel on a cold start.
    '../admin-waking',
    '../admin-nav',
    '../copy',
    view,
    ...extra,
  ];
  const allowed: Record<string, string[]> = {
    [rewardsPageSrc]: pageImports('./rewards-view', ['./actions']),
    [certificatesPageSrc]: pageImports('./certificates-view', [
      './actions',
      '../../supabase-server',
    ]),
    [rubricsPageSrc]: pageImports('./rubrics-view'),
    [loadingSrc.rewards]: ['../../server-preferences', '../actions-copy'],
    [loadingSrc.certificates]: ['../../server-preferences', '../actions-copy'],
    [loadingSrc.rubrics]: ['../../server-preferences', '../actions-copy'],
    [rewardsViewSrc]: [
      '../../api-client',
      '../../preferences',
      '../actions-copy',
      '../reason-field',
    ],
    [certificatesViewSrc]: [
      '../../api-client',
      '../../preferences',
      '../actions-copy',
      '../reason-field',
    ],
    [rubricsViewSrc]: [
      '../../preferences',
      '../actions-copy',
      '../reviews-copy',
    ],
  };
  const packages = ['@elzero/ui', '@elzero/shared', 'react', 'next/link'];
  for (const [path, relative] of Object.entries(allowed)) {
    const src = read(path);
    assert.doesNotMatch(
      src,
      /console\.|localStorage|sessionStorage|\bfetch\(|style=\{|dangerouslySetInnerHTML/,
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

// --- AC 10, 15-25, 29-31: styles.css --------------------------------------------

const header86d =
  '/* Rewards, certificates and rubrics restyle (86d of #86), from the 86a, 86b and 86c admin card and table language.';
const header86c =
  '/* Roles and audit restyle (86c of #86), from the 86a and 86b admin card and table language.';
const header86b =
  '/* Grading queue restyle (86b of #86), from the Figma Admin review queue table.';
const header86a =
  '/* Admin workspace restyle (86a of #86), from the Figma Admin frames.';
const header85c =
  '/* Community restyle (85c of #85), from the Figma Community frames.';
const header85b = '/* Certificate and verification restyle (#85b)';
const css = () => read('./styles.css');
const withoutComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '');
/** From the 86d header to the end, or to a later (86e of #86) header. */
function section86d() {
  const all = css();
  const start = all.indexOf(header86d);
  assert.ok(start >= 0, `styles.css has a section "${header86d}"`);
  assert.equal(all.indexOf(header86d, start + 1), -1, 'only one 86d section');
  const later = /\n\/\*[^\n]*\(86e of #86\)/.exec(all.slice(start));
  const text = later
    ? all.slice(start, start + later.index + 1)
    : all.slice(start);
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
const newClasses86d = [
  'admin-config-card',
  'admin-xp-card',
  'admin-cert-lookup-card',
  'admin-cert-card',
  'admin-rubric-card',
];

test('AC29: one 86d section, after the 85b, 85c, 86a, 86b and 86c sections and last, with a header no other section test sees as a section', () => {
  const { all, start, text } = section86d();
  for (const earlier of [header85b, header85c, header86a, header86b, header86c])
    assert.ok(
      all.indexOf(earlier) >= 0 && all.indexOf(earlier) < start,
      `${earlier} comes first`,
    );
  assert.equal(
    all.slice(start, all.indexOf('\n', start)),
    header86d,
    'the header line is exactly the 86d header',
  );
  assert.doesNotMatch(text, /\(#\d/, 'no "(#" and a digit in the section');
  assert.equal(
    /\n\/\* [^\n]*\(#\d+/.exec(text),
    null,
    'no numbered section header after the 86d header',
  );
  const headerLine = text.slice(0, text.indexOf('\n'));
  assert.doesNotMatch(headerLine, /\(#\d/, 'no "(#" + digit in the header');
  assert.ok(
    text.length === all.length - start ||
      /\(86e of #86\)/.test(all.slice(start + text.length).split('\n')[0]!),
    'the 86d section reads to the end, or to the 86e header',
  );
  // The 85b, 85c, 86a, 86b and 86c "last section" checks still hold.
  const after85b = all.slice(all.indexOf(header85b) + header85b.length);
  assert.equal(
    /\n\/\* [^\n]*\(#(?!85b\b|128\b|83c\b|179\b)\d+/.exec(after85b),
    null,
  );
  for (const earlier of [header85c, header86a, header86b, header86c])
    assert.equal(
      /\n\/\* [^\n]*\(#(?!128\b|83c\b|179\b)\d+/.exec(
        all.slice(all.indexOf(earlier)),
      ),
      null,
    );
});

test('AC29: styles.css before the 86d section is byte for byte the abdy/86c file (append only)', () => {
  const { all, start } = section86d();
  // sha256 of styles.css on abdy/86c (0082aef), trailing whitespace trimmed.
  assert.equal(
    sha(all.slice(0, start).trimEnd()),
    adminRewardsRestyle.stylesBefore86d,
  );
});

test('AC15/AC29: the 86d section styles every new card class, and only it does', () => {
  const { all, start, rules } = section86d();
  const before = withoutComments(all.slice(0, start));
  for (const name of newClasses86d) {
    assert.match(rules, new RegExp(`\\.${escapeRe(name)}(?![\\w-])`), name);
    assert.doesNotMatch(
      before,
      new RegExp(`\\.${escapeRe(name)}(?![\\w-])`),
      `${name} is styled only in the 86d section`,
    );
  }
});

test('AC30: the 86d section uses logical properties, :root tokens, scale radii and no order, motion, opacity, outline, custom property, white-space, print rule or other query', () => {
  const { all, rules: text } = section86d();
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
  assert.doesNotMatch(
    section86d().text,
    /transition|animation|@keyframes|white-space/,
    'no motion or white-space, even in a comment',
  );
  assert.doesNotMatch(text, /(^|[;{\s])opacity\s*:/, 'no opacity');
  assert.doesNotMatch(text, /(^|[;{\s])outline(-[a-z]+)?\s*:/, 'no outline');
  assert.doesNotMatch(text, /(^|[;{\s])--[\w-]+\s*:/, 'no custom property');
  assert.doesNotMatch(text, /@media print|@page|@supports|@container/);
  const queries = [...text.matchAll(/@media[^{]*/g)].map((m) => m[0].trim());
  assert.deepEqual(queries, ['@media (max-width: 68.6875rem)'], 'one query');
  assert.doesNotMatch(text, /719px/);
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
test('AC10/AC17/AC25/AC30: every 86d selector is under .admin-content and names neither the header, the tables, the facts, the notes, the dialogs, the alerts, the buttons nor another page', () => {
  const anywhere =
    /dialog|ui-modal|admin-modal|admin-dialog|admin-facts|admin-review-facts|admin-note|admin-field-error|\.admin-table(?![\w-])|admin-table-wrap|\.admin-audit|eyebrow|admin-header|admin-subnav|admin-badge|admin-card-head|admin-back|admin-result|alert|ui-button|admin-link-button|:focus-visible|analytics|achievements-|habits-|friend|certificate-|community-/;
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
  for (const rule of parse(section86d().rules))
    for (const selector of rule.selectors) {
      assert.match(selector, /(^|\s)\.admin-content\b/, `${selector} scoped`);
      assert.doesNotMatch(selector, anywhere, selector);
      const lastPart = compounds(selector).at(-1)!;
      assert.equal(lastExact.has(lastPart), false, `${selector}: last part`);
    }
});

// The rules of AC 31, in order: [media, selectors, declarations].
type Expected = [string, string[], Record<string, string>];
const narrowLedger = '@media (max-width: 68.6875rem)';
const expectedRules: Expected[] = [
  [
    '',
    newClasses86d.map((c) => `.admin-content .${c}`),
    { 'min-inline-size': '0' },
  ],
  [
    '',
    ['.admin-content .admin-xp-card .admin-ledger'],
    { display: 'grid', gap: '0.75rem', 'min-inline-size': '0', margin: '0' },
  ],
  [
    '',
    ['.admin-content .admin-cert-card > button'],
    { 'justify-self': 'start' },
  ],
  [
    '',
    ['.admin-content .admin-rubric-card tfoot tr'],
    {
      'border-block-start': '1px solid var(--border)',
      'border-block-end': '0',
      background: 'var(--surface-container-low)',
    },
  ],
  [
    '',
    [
      '.admin-content .admin-rubric-card tfoot th',
      '.admin-content .admin-rubric-card tfoot td',
    ],
    {
      'border-block-end': '0',
      background: 'var(--surface-container-low)',
      color: 'var(--text)',
      'font-size': '0.875rem',
      'font-weight': '700',
    },
  ],
  [
    narrowLedger,
    ['.admin-content .admin-xp-card thead'],
    {
      position: 'absolute',
      'inline-size': '1px',
      'block-size': '1px',
      overflow: 'hidden',
      'clip-path': 'inset(50%)',
    },
  ],
  [
    narrowLedger,
    [
      '.admin-content .admin-xp-card table',
      '.admin-content .admin-xp-card tbody',
      '.admin-content .admin-xp-card tr',
      '.admin-content .admin-xp-card td',
    ],
    { display: 'block' },
  ],
  [
    narrowLedger,
    ['.admin-content .admin-xp-card tr'],
    {
      'padding-block': '0.5rem',
      'padding-inline': '1rem',
      'border-block-end': '1px solid var(--border)',
    },
  ],
  [
    narrowLedger,
    ['.admin-content .admin-xp-card tbody tr:last-child'],
    { 'border-block-end': '0' },
  ],
  [
    narrowLedger,
    ['.admin-content .admin-xp-card td'],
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
    narrowLedger,
    ['.admin-content .admin-xp-card td::before'],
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

test('AC15/AC19/AC20/AC22/AC23/AC31: the 86d section holds exactly rules A-K: card min-inline-size, the ledger grid, Revoke at its own width, the tonal rubric Total row and the stacked ledger rows below 1100px', () => {
  const actual = parse(section86d().rules).map((rule) => {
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
const above = (a: number[], b: number[]) =>
  atLeast(a, b) && a.join() !== b.join();

test('AC20: the rubric Total rules outrank the 86b .admin-content .admin-table th / td rules, and every earlier table cell rule that sets the same property to another value', () => {
  const { all, start } = section86d();
  const mine = [
    '.admin-content .admin-rubric-card tfoot th',
    '.admin-content .admin-rubric-card tfoot td',
  ];
  for (const s of mine) {
    assert.deepEqual(specificity(s), [0, 2, 2], s);
    for (const theirs of [
      '.admin-content .admin-table th',
      '.admin-content .admin-table td',
    ])
      assert.ok(above(specificity(s), specificity(theirs)), `${s} > ${theirs}`);
  }
  const expected = expectedRules[4]![2];
  const earlier = declsOf(parse(withoutComments(all.slice(0, start)))).filter(
    (d) =>
      d.prop in expected &&
      d.value !== expected[d.prop] &&
      d.selectors.some((s) => /admin-table\b.*\s(th|td)(\[[^\]]*\])?$/.test(s)),
  );
  assert.ok(earlier.length > 0, 'the 86b th rule sets these properties');
  for (const d of earlier)
    for (const s of d.selectors.filter((x) =>
      /admin-table\b.*\s(th|td)(\[[^\]]*\])?$/.test(x),
    ))
      for (const m of mine.filter((x) =>
        x.endsWith(s.match(/(th|td)/g)!.at(-1)!),
      ))
        assert.ok(
          atLeast(specificity(m), specificity(s)),
          `${m} wins over ${s} (${d.prop})`,
        );
});

test('AC16/AC21/AC22/AC24/AC35: the inherited looks stay: fact tiles, the note tile, the mono User ID, 1.25rem radios, 2.75rem table and card buttons and radio labels, the focus ring, alerts, and the result line never hidden', () => {
  const d = fileDecls();
  const has = (selector: string) =>
    parse(withoutComments(css())).some((r) => r.selectors.includes(selector));
  for (const selector of [
    '.admin-content .admin-card .admin-facts',
    '.admin-content .admin-card .admin-facts > div',
    '.admin-content .admin-note',
    '.admin-content .admin-role-form .field input.mono',
    ".admin-content .admin-choice input[type='radio']",
    '.admin-content .admin-table th',
    '.admin-content .admin-table-wrap',
  ])
    assert.ok(has(selector), `the inherited rule ${selector}`);
  assert.equal(
    last(d, /^\.admin-table \.ui-button$/, 'min-block-size'),
    '2.75rem',
  );
  assert.equal(
    last(d, /^\.admin-card > \.ui-button$/, 'min-block-size'),
    '2.75rem',
  );
  assert.equal(last(d, /^\.admin-choice label$/, 'min-block-size'), '2.75rem');
  assert.equal(
    last(d, /^\.admin-content a:focus-visible$/, 'outline'),
    '3px solid var(--focus)',
  );
  assert.equal(last(d, /^\.admin-result:empty$/, 'border'), '0');
  for (const rule of parse(withoutComments(css())))
    if (rule.selectors.some((s) => /\.admin-result(?![\w-])/.test(s)))
      assert.doesNotMatch(rule.body, /display:\s*none|visibility:\s*hidden/);
});
