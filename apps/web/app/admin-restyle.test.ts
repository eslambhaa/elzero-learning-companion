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
  contentAdminCatalogSchema,
  contentAdminDetailSchema,
} from '@elzero/shared';

// #86a: the admin content workspace /admin and the shared admin
// sub-navigation, restyled to the Figma Admin frames.
// Spec: .abdy/jobs/86/spec.md (86a). Behaviour does not change; these tests
// pin the new markup, the one new copy key, the new date format and the new
// 86a CSS section, and they pin the role gating (page and server) as it is.
// admin-roles.test.ts, admin-actions.test.ts, admin-reviews.test.ts and
// admin-analytics.test.ts keep pinning the other admin pages, unedited.
// Contract (beyond the spec text):
// - The page is rendered whole: getPreferences() and the Supabase session are
//   stubbed, and fetch answers /v1/admin/content-versions(/:id) and
//   /v1/admin/me, so the role gating is read from the real page.
// - Cards are the shared `Card` (a <section class="ui-card …">), labelled by
//   their h2 through aria-labelledby. Icons are recognised by their SVG
//   drawing, compared with AppIcon's own render of that name.
// - Attributes are read in any order and case-insensitively (React writes
//   some camelCase names, such as dateTime, as they are).
// - Nothing is looked up inside a subtree the spec removes; removed things are
//   only asserted absent.
// Modules are loaded lazily, so a broken module fails only its own tests.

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
// A fixed session and fixed preferences stand in for the cookies.
const sessionValue = 'session-value-86a';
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
const statusLines = (html: string) =>
  [...html.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/gi)]
    .filter((m) => attr(m[1]!, 'role') === 'status')
    .map((m) => ({ attrs: m[1]!, inner: m[2]!, text: textOf(m[2]!) }));

// Icons: an SVG is matched by its drawing, so the tests can tell `menu` from
// `tune` without depending on how the page sizes it.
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
/** Index of the first `name` icon in `html`, or -1. */
async function iconAt(html: string, name: string) {
  const drawing = await iconDrawing(name);
  return svgs(html).find((svg) => svg.drawing === drawing)?.at ?? -1;
}
const allIconsHidden = (html: string) =>
  svgs(html).every((svg) => /\saria-hidden="true"/i.test(` ${svg.attrs}`));

// --- Fixtures ----------------------------------------------------------------

const draftId = '1d2c3b4a-5f6e-4d7c-8b9a-0a1b2c3d4e5f';
const publishedId = '2e3d4c5b-6a7f-4e8d-9c0b-1b2c3d4e5f60';
const archivedId = '3f4e5d6c-7b8a-4f9e-8d1c-2c3d4e5f6071';
const missingId = '4a5f6e7d-8c9b-4a0f-9e2d-3d4e5f607182';
const revisionId = '5b6a7f8e-9d0c-4b1a-8f3e-4e5f60718293';
const editorActor = '6c7b8a9f-0e1d-4c2b-9a4f-5f60718293a4';
const publisherActor = '7d8c9b0a-1f2e-4d3c-8b5a-60718293a4b5';
const trackKey = 'front-end-development';
const labels = {
  draft: 'Spring content refresh',
  published: 'Autumn baseline',
  archived: 'Summer archive',
};
const longLabel = `${'Long version label '.repeat(5)}wraps`.slice(0, 100);
type Roles = { editor: boolean; publisher: boolean };
type AllRoles = Roles & {
  admin: boolean;
  reviewer: boolean;
  moderator: boolean;
};
const both: Roles = { editor: true, publisher: true };
const editorOnly: Roles = { editor: true, publisher: false };
const publisherOnly: Roles = { editor: false, publisher: true };
const neither: Roles = { editor: false, publisher: false };
const meOf = (roles: Roles): { roles: AllRoles } => ({
  roles: { admin: false, reviewer: false, moderator: false, ...roles },
});
type Status = 'draft' | 'published' | 'archived';
const versionsAll = [
  { id: draftId, label: labels.draft, trackKey, status: 'draft' as Status },
  {
    id: publishedId,
    label: labels.published,
    trackKey,
    status: 'published' as Status,
  },
  {
    id: archivedId,
    label: labels.archived,
    trackKey,
    status: 'archived' as Status,
  },
];
const versionsLong = [
  ...versionsAll,
  {
    id: missingId,
    label: longLabel,
    trackKey: 'a-very-long-track-key-that-must-wrap-anywhere-on-small-screens',
    status: 'draft' as Status,
  },
  {
    id: revisionId,
    label: 'Fifth version',
    trackKey,
    status: 'archived' as Status,
  },
];
const catalogOf = (roles: Roles, versions = versionsAll) => ({
  roles,
  versions,
});
const at = {
  import: '2026-11-20T14:02:05.000Z',
  review: '2026-11-21T09:15:30.000Z',
};
const importEvent = {
  action: 'import' as const,
  actor: editorActor,
  at: at.import,
  baselineId: publishedId,
  baselineRevision: revisionId,
};
const reviewEvent = {
  action: 'review' as const,
  actor: publisherActor,
  at: at.review,
  baselineId: publishedId,
  baselineRevision: revisionId,
};
const changes = [
  {
    entity: 'course' as const,
    key: 'html-basics',
    change: 'added' as const,
    before: null,
    after: { courseKey: 'html-basics', position: 1, titleEn: 'HTML Basics' },
  },
  {
    entity: 'course' as const,
    key: 'css-layout',
    change: 'changed' as const,
    before: { courseKey: 'css-layout', lessonCount: 12 },
    after: { courseKey: 'css-layout', lessonCount: 14 },
  },
  {
    entity: 'item' as const,
    key: 'css-layout.flexbox-and-grid-in-depth-with-a-very-long-key',
    change: 'moved' as const,
    before: { position: 3 },
    after: { position: 4 },
  },
  {
    entity: 'group' as const,
    key: 'js-intro.group-a',
    change: 'removed' as const,
    before: { assignmentGroupKey: 'js-intro.group-a' },
    after: null,
  },
  {
    entity: 'prerequisite' as const,
    key: 'js-intro',
    change: 'unknown' as const,
    before: null,
    after: { requiresCourseKey: 'html-basics', status: 'pending' },
  },
];
const kinds = ['added', 'changed', 'moved', 'removed', 'unknown'] as const;
type Detail = ReturnType<typeof detailOf>;
function detailOf(
  options: {
    roles?: Roles;
    status?: Status;
    reviewed?: boolean;
    events?: (typeof importEvent | typeof reviewEvent)[];
    baseline?: 'normal' | 'none' | 'legacy';
    incomplete?: boolean;
    changes?: typeof changes;
  } = {},
) {
  const baseline = options.baseline ?? 'normal';
  return {
    roles: options.roles ?? both,
    draft: {
      id: draftId,
      label: labels.draft,
      trackKey,
      status: options.status ?? 'draft',
    },
    baseline:
      baseline === 'none'
        ? null
        : {
            id: publishedId,
            label: labels.published,
            legacy: baseline === 'legacy',
          },
    baselineRevision: baseline === 'none' ? null : revisionId,
    source: {
      roadmap: {
        url: 'https://example.com/roadmap',
        sourceName: 'Roadmap page',
        retrievedOn: '2026-11-01',
        attributionNote: null,
      },
      snapshot: {
        snapshotOn: '2026-11-01',
        courseCount: 3,
        lessonCount: 40,
        assignmentCount: 5,
      },
      rights: { status: 'unknown' as const, attribution: null, note: null },
    },
    reviewed: options.reviewed ?? false,
    incompleteCourses: options.incomplete ? ['css-layout'] : [],
    baselineIncompleteCourses: options.incomplete ? ['js-intro'] : [],
    changes: options.changes ?? changes,
    events: (options.events ?? [importEvent]).map((event) =>
      baseline === 'none'
        ? { ...event, baselineId: null, baselineRevision: null }
        : event,
    ),
  };
}
const tones: Record<Status, string> = {
  draft: 'warning',
  published: 'success',
  archived: 'neutral',
};

type Copy = Record<string, string> & {
  roles: Record<string, string>;
  status: Record<Status, string>;
  errors: Record<string, string>;
  events: Record<string, string>;
  changed: Record<string, string>;
  entity: Record<string, string>;
};
async function copy(locale: Locale): Promise<Copy> {
  const { adminCopy } = await load('./admin/copy');
  assert.ok(adminCopy, 'adminCopy');
  return (adminCopy as Record<Locale, Copy>)[locale];
}
const eyebrow = { en: 'Admin workspace', ar: 'مساحة الإدارة' };

// --- Fetch stub (the page reads) ---------------------------------------------

type Call = { url: string; method: string };
type Answer = number | object;
type Api = {
  /** The catalog body, or an HTTP status to fail with. */
  catalog: Answer;
  /** The /v1/admin/me body, or an HTTP status to fail with. */
  me?: Answer;
  /** The detail body, or an HTTP status to fail with. */
  detail?: Answer;
  /** The ?draft search parameter. */
  draft?: string;
  signedOut?: boolean;
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const answer = (value: Answer | undefined) =>
  value === undefined
    ? json(404, { code: 'not_found' })
    : typeof value === 'number'
      ? json(value, { code: 'error' })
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
/** /admin as a whole page, with the API answering from `api`. */
async function renderPage(locale: Locale, api: Api) {
  state.locale = locale;
  state.signedIn = !api.signedOut;
  const calls: Call[] = [];
  globalThis.fetch = (async (url: string | URL, init: RequestInit = {}) => {
    calls.push({
      url: String(url),
      method: (init.method ?? 'GET').toUpperCase(),
    });
    const path = new URL(String(url)).pathname;
    if (path === '/v1/admin/content-versions') return answer(api.catalog);
    if (path.startsWith('/v1/admin/content-versions/'))
      return answer(api.detail);
    if (path === '/v1/admin/me') return answer(api.me ?? 503);
    return json(404, { code: 'not_found' });
  }) as typeof fetch;
  process.env.NEXT_PUBLIC_API_URL = 'http://api.test';
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://supabase.test';
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'publishable-test';
  try {
    const html = await renderDefault('./admin/page', {
      searchParams: Promise.resolve(
        api.draft === undefined ? {} : { draft: api.draft },
      ),
    });
    return { html, calls };
  } finally {
    globalThis.fetch = realFetch;
    state.signedIn = true;
  }
}
const page = async (locale: Locale, api: Api) =>
  (await renderPage(locale, api)).html;
const callsOf = (calls: Call[]) =>
  calls.map((c) => `${c.method} ${new URL(c.url).pathname}`).sort();
async function renderLoading(locale: Locale) {
  state.locale = locale;
  return renderDefault('./admin/loading');
}
const catalogApi = (roles: Roles, versions = versionsAll): Api => ({
  catalog: catalogOf(roles, versions),
  me: meOf(roles),
});
const detailApi = (detail: Detail, roles: Roles = detail.roles): Api => ({
  catalog: catalogOf(roles),
  me: meOf(roles),
  detail,
  draft: draftId,
});
const notReviewed = detailOf();
const reviewedDetail = detailOf({
  reviewed: true,
  events: [importEvent, reviewEvent],
});
const staleDetail = detailOf({
  reviewed: false,
  events: [importEvent, reviewEvent],
});

/** Every page state named in the spec, as whole pages, plus loading. */
async function everyState() {
  const states: [string, Api][] = [
    ['catalog editor and publisher', catalogApi(both)],
    ['catalog editor empty', catalogApi(editorOnly, [])],
    [
      'catalog editor five versions, long label',
      catalogApi(both, versionsLong),
    ],
    ['catalog publisher only', catalogApi(publisherOnly)],
    ['catalog neither, empty', catalogApi(neither, [])],
    ['me failed', { catalog: catalogOf(both), me: 503 }],
    ['missing (invalid draft)', { ...catalogApi(both), draft: 'not-a-uuid' }],
    ['signed out', { catalog: 401, me: 401, signedOut: true }],
    ['catalog 401', { catalog: 401, me: 401 }],
    ['catalog 403', { catalog: 403, me: meOf(neither) }],
    ['catalog 500', { catalog: 500, me: 503 }],
    [
      'detail not reviewed (editor)',
      detailApi(detailOf({ roles: editorOnly })),
    ],
    [
      'detail reviewed (publisher)',
      detailApi({ ...reviewedDetail, roles: publisherOnly }),
    ],
    ['detail stale', detailApi(staleDetail)],
    ['detail no baseline', detailApi(detailOf({ baseline: 'none' }))],
    [
      'detail legacy and incomplete',
      detailApi(detailOf({ baseline: 'legacy', incomplete: true })),
    ],
    ['detail no changes', detailApi(detailOf({ changes: [] }))],
    [
      'detail published',
      detailApi(
        detailOf({
          status: 'published',
          reviewed: true,
          events: [importEvent, reviewEvent],
        }),
      ),
    ],
    ['detail 404', { ...catalogApi(both), detail: 404, draft: draftId }],
    ['detail 500', { ...catalogApi(both), detail: 500, draft: draftId }],
  ];
  const out: { name: string; locale: Locale; html: string }[] = [];
  for (const locale of locales) {
    for (const [name, api] of states)
      out.push({ name, locale, html: await page(locale, api) });
    out.push({ name: 'loading', locale, html: await renderLoading(locale) });
  }
  return out;
}

// --- Guard rail: the fixtures are what the API sends ---------------------------

test('fixtures: every catalog, detail and me body passes the shared schemas', () => {
  for (const versions of [versionsAll, versionsLong, []])
    for (const roles of [both, editorOnly, publisherOnly, neither]) {
      contentAdminCatalogSchema.parse(catalogOf(roles, versions));
      adminMeResponseSchema.parse(meOf(roles));
    }
  for (const detail of [
    notReviewed,
    reviewedDetail,
    staleDetail,
    detailOf({ baseline: 'none' }),
    detailOf({ baseline: 'legacy', incomplete: true }),
    detailOf({ status: 'published', reviewed: true }),
    detailOf({ changes: [] }),
  ])
    contentAdminDetailSchema.parse(detail);
});

// --- AC 1, AC 29: role gating and reads (source and renders) ---------------------

test('AC1: page.tsx keeps its metadata, its one Promise.all of four reads, the draft check and the detail read', async () => {
  const src = read('./admin/page.tsx');
  assert.equal(
    (src.match(/Promise\.all\(/g) ?? []).length,
    1,
    'one Promise.all',
  );
  assert.match(
    src,
    /Promise\.all\(\[\s*getPreferences\(\),\s*searchParams,\s*getContentAdmin\(\),\s*getAdminMe\(\),?\s*\]\)/,
  );
  assert.match(src, /contentAdminTargetSchema\.safeParse\(\{ id: draft \}\)/);
  assert.match(
    src,
    /result\.ok && selected\.success\s*\?\s*await getContentDraft\(selected\.data\.id\)\s*:\s*null/,
  );
  assert.equal((src.match(/getContentDraft\(/g) ?? []).length, 1);
  assert.match(src, /export async function generateMetadata\(\)/);
  for (const locale of locales) {
    state.locale = locale;
    const generate = (await load('./admin/page'))
      .generateMetadata as () => Promise<{
      title: string;
    }>;
    const meta = await generate();
    assert.equal(meta.title, (await copy(locale)).title, locale);
  }
});

test('AC1: page.tsx keeps every role condition, both changeDraft bindings, the form keys and the required confirmation', () => {
  const src = read('./admin/page.tsx');
  assert.match(
    src,
    /me\.ok && \(?\s*<AdminNav\s+locale=\{locale\}\s+roles=\{me\.data\.roles\}\s+current="content"\s*\/>/,
  );
  assert.match(src, /result\.ok && !me\.ok &&/);
  assert.match(
    src,
    /result\.data\.roles\.editor && <ImportForm locale=\{locale\} \/>/,
  );
  assert.match(src, /draft !== undefined && <ErrorMessage error="missing"/);
  assert.match(src, /draft\.status === 'draft' &&/);
  assert.match(src, /!reviewed && roles\.editor &&/);
  assert.match(src, /[^!]reviewed && roles\.publisher &&/);
  for (const step of ['review', 'publish']) {
    assert.match(
      src,
      new RegExp(
        `changeDraft\\.bind\\(\\s*null,\\s*'${step}',\\s*draft\\.id,\\s*baseline\\?\\.id \\?\\? null,\\s*baselineRevision,?\\s*\\)`,
      ),
      step,
    );
    assert.ok(
      src.includes(`key={\`${step}/\${draft.id}/\${baselineRevision}\`}`),
      `${step} form key`,
    );
  }
  assert.equal((src.match(/changeDraft\.bind\(/g) ?? []).length, 2);
  const checkbox = tags(src, 'input').filter((tag) =>
    /\sname="confirmed"/.test(tag),
  );
  assert.equal(checkbox.length, 1, 'one confirmed checkbox');
  for (const part of [/\stype="checkbox"/, /\svalue="yes"/, /\srequired\b/])
    assert.match(checkbox[0]!, part);
  assert.match(src, /\{t\.confirmPublish\}/);
  // The error lines keep their texts and links.
  assert.match(src, /\{t\.errors\[error\]\}/);
  assert.match(src, /<Link href="\/login\?next=\/admin">\{t\.signIn\}<\/Link>/);
  assert.match(src, /<a href="">\{t\.reload\}<\/a>/);
  assert.match(
    src,
    /error === 'missing' && <Link href="\/admin">\{t\.back\}<\/Link>/,
  );
});

test('AC1/AC29: the page reads the catalog and /v1/admin/me, and the detail only for a valid ?draft', async () => {
  const cases: [Api, string[]][] = [
    [catalogApi(both), ['GET /v1/admin/content-versions', 'GET /v1/admin/me']],
    [
      { ...catalogApi(both), draft: 'not-a-uuid' },
      ['GET /v1/admin/content-versions', 'GET /v1/admin/me'],
    ],
    [
      detailApi(notReviewed),
      [
        'GET /v1/admin/content-versions',
        `GET /v1/admin/content-versions/${draftId}`,
        'GET /v1/admin/me',
      ],
    ],
    [
      { catalog: 403, me: meOf(neither), draft: draftId },
      ['GET /v1/admin/content-versions', 'GET /v1/admin/me'],
    ],
  ];
  for (const [api, want] of cases) {
    const { calls } = await renderPage('en', api);
    assert.deepEqual(callsOf(calls), want);
  }
});

test('AC1/AC29: the import card shows for editors only, and the versions card for every granted catalog', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    for (const [roles, editor] of [
      [both, true],
      [editorOnly, true],
      [publisherOnly, false],
      [neither, false],
    ] as const) {
      const html = await page(locale, catalogApi(roles));
      const what = `${locale} ${JSON.stringify(roles)}`;
      assert.equal(
        hasClass(html, 'admin-import'),
        editor,
        `${what}: import card`,
      );
      assert.equal(/<form\b/i.test(html), editor, `${what}: a form`);
      assert.equal(/\sname="inventory"/i.test(html), editor, what);
      assert.equal(textOf(html).includes(t.importTitle), editor, what);
      assert.ok(hasClass(html, 'admin-versions-card'), `${what}: versions`);
    }
  }
});

test('AC1/AC29: on a draft, Review shows only for an editor before review and Publish only for a publisher after it', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const cases: [string, Detail, boolean, boolean][] = [
      ['not reviewed, both', notReviewed, true, false],
      [
        'not reviewed, editor',
        { ...notReviewed, roles: editorOnly },
        true,
        false,
      ],
      [
        'not reviewed, publisher',
        { ...notReviewed, roles: publisherOnly },
        false,
        false,
      ],
      ['reviewed, both', reviewedDetail, false, true],
      [
        'reviewed, editor',
        { ...reviewedDetail, roles: editorOnly },
        false,
        false,
      ],
      [
        'reviewed, publisher',
        { ...reviewedDetail, roles: publisherOnly },
        false,
        true,
      ],
      ['stale, editor', { ...staleDetail, roles: editorOnly }, true, false],
      [
        'reviewed, neither',
        { ...reviewedDetail, roles: neither },
        false,
        false,
      ],
    ];
    for (const [name, detail, review, publish] of cases) {
      const html = await page(locale, detailApi(detail));
      const what = `${locale} ${name}`;
      const labels = buttons(html).map((b) => b.text);
      assert.equal(labels.includes(t.review), review, `${what}: Review`);
      assert.equal(labels.includes(t.publish), publish, `${what}: Publish`);
      assert.equal(
        (html.match(/<form\b/gi) ?? []).length,
        review || publish ? 1 : 0,
        `${what}: forms`,
      );
      const confirm = tags(html, 'input').filter(
        (tag) => attr(tag, 'name') === 'confirmed',
      );
      assert.equal(confirm.length, publish ? 1 : 0, `${what}: confirm`);
      if (publish) {
        assert.equal(attr(confirm[0]!, 'type'), 'checkbox');
        assert.equal(attr(confirm[0]!, 'value'), 'yes');
        assert.match(confirm[0]!, /\srequired(=""|\s|>|\/)/i);
        assert.ok(textOf(html).includes(t.confirmPublish), what);
      }
      assert.equal(hasClass(html, 'admin-import'), false, `${what}: no import`);
      assert.equal(hasClass(html, 'admin-versions'), false, `${what}: no list`);
    }
  }
});

test('AC1/AC17: the review state sentence is the existing text, and a published version has no decisions and no form', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    for (const [detail, text] of [
      [notReviewed, t.awaitingReview],
      [staleDetail, t.staleReview],
      [reviewedDetail, t.reviewed],
    ] as const) {
      const html = await page(locale, detailApi(detail));
      const decisions = byClass(html, 'admin-decisions');
      assert.ok(
        statusLines(decisions).some((line) => line.text === text),
        `${locale}: "${text}" as a status line`,
      );
    }
    const published = await page(
      locale,
      detailApi(
        detailOf({
          status: 'published',
          reviewed: true,
          events: [importEvent, reviewEvent],
        }),
      ),
    );
    assert.equal(hasClass(published, 'admin-decisions'), false, locale);
    assert.doesNotMatch(published, /<form\b|<button\b/i, locale);
  }
});

test('AC1/AC29: a failed catalog read shows one alert with its link, and no list, card or form', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const cases: [string, Api, string, string | null][] = [
      [
        'signed out',
        { catalog: 401, me: 401, signedOut: true },
        'unauthenticated',
        '/login?next=/admin',
      ],
      [
        '401',
        { catalog: 401, me: 401 },
        'unauthenticated',
        '/login?next=/admin',
      ],
      ['403', { catalog: 403, me: meOf(neither) }, 'denied', null],
      ['500', { catalog: 500, me: 503 }, 'failed', ''],
    ];
    for (const [name, api, error, href] of cases) {
      const html = await page(locale, api);
      const what = `${locale} ${name}`;
      const found = alerts(html);
      assert.equal(found.length, 1, `${what}: one alert`);
      assert.ok(found[0]!.text.includes(t.errors[error]!), `${what}: text`);
      const inAlert = links(found[0]!.inner);
      if (href === null) assert.equal(inAlert.length, 0, `${what}: no link`);
      else {
        assert.equal(inAlert.length, 1, `${what}: one link`);
        assert.equal(inAlert[0]!.href, href, `${what}: href`);
        assert.equal(
          inAlert[0]!.text,
          href === '' ? t.reload : t.signIn,
          `${what}: link text`,
        );
      }
      assert.doesNotMatch(
        html,
        /<form\b|<input\b|<button\b|admin-versions|admin-card|ui-card/i,
        what,
      );
    }
  }
});

test('AC1: an invalid ?draft shows the missing alert above the catalog; a missing or failed detail shows the back link and one alert', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const invalid = await page(locale, { ...catalogApi(both), draft: 'nope' });
    const missing = alerts(invalid);
    assert.equal(missing.length, 1, `${locale}: one alert`);
    assert.ok(missing[0]!.text.includes(t.errors.missing!));
    assert.deepEqual(
      links(missing[0]!.inner).map((l) => l.href),
      ['/admin'],
    );
    assert.ok(
      invalid.indexOf(missing[0]!.inner) <
        indexOfClass(invalid, 'admin-catalog'),
      `${locale}: the alert precedes the catalog`,
    );
    assert.ok(hasClass(invalid, 'admin-versions-card'));
    for (const [status, error] of [
      [404, 'missing'],
      [500, 'failed'],
    ] as const) {
      const html = await page(locale, {
        ...catalogApi(both),
        detail: status,
        draft: draftId,
      });
      const what = `${locale} detail ${status}`;
      const found = alerts(html);
      assert.equal(found.length, 1, `${what}: one alert`);
      assert.ok(found[0]!.text.includes(t.errors[error]!), what);
      const back = links(html).filter((l) =>
        /(^|\s)admin-back(\s|$)/.test(l.cls),
      );
      assert.equal(back.length, 1, `${what}: one .admin-back link`);
      assert.equal(back[0]!.href, '/admin');
      assert.equal(back[0]!.text, t.back);
      for (const name of ['admin-diff', 'admin-audit-card', 'admin-catalog'])
        assert.equal(hasClass(html, name), false, `${what}: no ${name}`);
      assert.doesNotMatch(html, /<form\b/i, what);
    }
  }
});

test('AC29: no email address or learner data in any state', async () => {
  for (const { name, locale, html } of await everyState())
    assert.doesNotMatch(
      textOf(html),
      /[\w.+-]+@[\w-]+\.[\w.]+/,
      `${locale} ${name}`,
    );
});

// --- AC 2, AC 13: behaviour kept in the forms (source and render) ----------------

test('AC2/AC13: AdminActionForm keeps its state, size check, focus, fieldset, status and alert lines; its submit is the filled Button', () => {
  const src = read('./admin/action-form.tsx');
  for (const re of [
    /export function AdminActionForm\(\{\s*action,\s*children,\s*locale,\s*label,\s*\}/,
    /useActionState\(action, null\)/,
    /contentImportMaxBytes/,
    /querySelector<HTMLElement>\('\[aria-invalid="true"\]'\)\s*\?\.focus\(\)/,
    /<fieldset disabled=\{pending\}>/,
    /\{pending \? t\.pending : label\}/,
    /\{state === 'saved' && <p role="status">\{t\.saved\}<\/p>\}/,
    /<p className="alert" role="alert">/,
    /state === 'unauthenticated' && \(\s*<Link href="\/login\?next=\/admin">\{t\.signIn\}<\/Link>/,
    /state === 'conflict' && <a href="">\{t\.reload\}<\/a>/,
    /import \{[^}]*\bButton\b[^}]*\} from '@elzero\/ui'/,
  ])
    assert.match(src, re);
  const button = /<Button\b[^>]*>/.exec(src)?.[0] ?? '';
  assert.match(button, /\stype="submit"/, 'submit Button');
  assert.match(button, /\svariant="filled"/, 'filled Button');
  assert.doesNotMatch(src, /className="button"|<button\b/, 'no raw button');
});

test('AC2/AC12: ImportForm keeps every field, name, id, limit, accept, hint and error wiring', () => {
  const src = read('./admin/import-form.tsx');
  for (const re of [
    /const id = `import-\$\{name\}`;/,
    /const errorId = `\$\{id\}-error`;/,
    /'aria-invalid': error \? true : undefined/,
    /'aria-describedby':\s*\[hint, error && errorId\]\.filter\(Boolean\)\.join\(' '\) \|\| undefined/,
    /<p className="admin-field-error" id=\{errorId\}>/,
    /const uploadHint = 'snapshot-upload-hint';/,
    /<p id=\{uploadHint\}>\{t\.importHint\}<\/p>/,
    /accept="\.json,application\/json"/,
    /type="file"/,
    /action=\{importSnapshot\}/,
    /label=\{t\.importButton\}/,
  ])
    assert.match(src, re);
});

test('AC12/AC13: the rendered import card holds the hint, every field and a filled submit pill', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const card = byClass(await page(locale, catalogApi(both)), 'admin-import');
    assert.match(card, /<p\b[^>]*\sid="snapshot-upload-hint"/i);
    for (const [tag, name] of [
      ['input', 'label'],
      ['input', 'inventory'],
      ['input', 'prerequisites'],
      ['select', 'rights'],
      ['input', 'attribution'],
      ['textarea', 'note'],
    ])
      assert.ok(
        tags(card, tag).some(
          (el) =>
            attr(el, 'name') === name && attr(el, 'id') === `import-${name}`,
        ),
        `${locale}: ${tag} ${name}`,
      );
    const field = (tag: string, name: string) =>
      tags(card, tag).find((el) => attr(el, 'name') === name) ?? '';
    const required = /\srequired(=""|\s|>|\/)/i;
    for (const name of ['inventory', 'prerequisites']) {
      const input = field('input', name);
      assert.equal(attr(input, 'type'), 'file');
      assert.equal(attr(input, 'accept'), '.json,application/json');
      assert.equal(attr(input, 'aria-describedby'), 'snapshot-upload-hint');
      assert.match(input, required, `${name} required`);
    }
    const label = field('input', 'label');
    assert.equal(attr(label, 'dir'), 'auto');
    assert.equal(attr(label, 'maxlength'), '100');
    assert.match(label, required, 'label required');
    assert.match(field('select', 'rights'), required, 'rights required');
    assert.equal(attr(field('input', 'attribution'), 'maxlength'), '2000');
    assert.equal(attr(field('input', 'attribution'), 'dir'), 'auto');
    const note = field('textarea', 'note');
    assert.equal(attr(note, 'maxlength'), '2000');
    assert.equal(attr(note, 'rows'), '2');
    assert.equal(attr(note, 'dir'), 'auto');
    const submit = buttons(card).filter((b) => b.type === 'submit');
    assert.equal(submit.length, 1, `${locale}: one submit`);
    assert.equal(submit[0]!.text, t.importButton);
    assert.match(submit[0]!.cls, /(^|\s)ui-button(\s|$)/);
    assert.match(
      submit[0]!.cls,
      /(^|\s)ui-button-filled(\s|$)/,
      `${locale}: filled`,
    );
  }
});

test('AC13: the Review and Publish submits are filled Button pills too', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    for (const [detail, label] of [
      [notReviewed, t.review],
      [reviewedDetail, t.publish],
    ] as const) {
      const html = await page(locale, detailApi(detail));
      const submit = buttons(html).filter((b) => b.text === label);
      assert.equal(submit.length, 1, `${locale}: ${label}`);
      assert.equal(submit[0]!.type, 'submit');
      assert.match(submit[0]!.cls, /(^|\s)ui-button(\s|$)/);
      assert.match(submit[0]!.cls, /(^|\s)ui-button-filled(\s|$)/);
    }
  }
});

// --- AC 4: header and sub-navigation position -------------------------------------

test('AC4: the root is div.admin-page.admin-content and the header holds the eyebrow, then one h1 with the title', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    for (const api of [
      catalogApi(both),
      detailApi(notReviewed),
      { catalog: 500, me: 503 } as Api,
    ]) {
      const html = await page(locale, api);
      const root = tagOf(html);
      assert.match(root, /^<div\b/i, `${locale}: the root is a div`);
      for (const name of ['admin-page', 'admin-content'])
        assert.ok(classesOf(root).includes(name), `${locale}: root ${name}`);
      const header = byClass(html, 'admin-header');
      assert.match(header, /^<header\b/i, 'a <header>');
      assert.equal((html.match(/<h1\b/gi) ?? []).length, 1, 'one h1');
      const brow = byClass(header, 'eyebrow');
      assert.match(brow, /^<div\b/i, 'the eyebrow is a div');
      assert.match(
        brow,
        /^<div\b[^>]*><span\b[^>]*\saria-hidden="true"[^>]*><\/span>/i,
        'the eyebrow opens with a hidden dot',
      );
      assert.equal(textOf(brow), eyebrow[locale]);
      const h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(header);
      assert.ok(h1, 'the h1 is in the header');
      assert.equal(textOf(h1[1]!), t.title);
      assert.ok(header.indexOf(brow) < h1.index, 'the eyebrow precedes the h1');
    }
  }
});

test('AC4: the sub-navigation follows the header; the fallback role line shows only when /v1/admin/me fails and the catalog read succeeds', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const withMe = await page(locale, catalogApi(both));
    assert.ok(
      indexOfClass(withMe, 'admin-subnav') >
        withMe.indexOf(byClass(withMe, 'admin-header')),
      `${locale}: the sub-navigation follows the header`,
    );
    assert.equal(hasClass(withMe, 'admin-header-roles'), false);
    const noMe = await page(locale, { catalog: catalogOf(both), me: 503 });
    assert.equal(hasClass(noMe, 'admin-subnav'), false, 'no sub-navigation');
    const header = byClass(noMe, 'admin-header');
    const line = byClass(header, 'admin-header-roles');
    assert.match(line, /^<p\b/i, 'the role line is a <p>');
    assert.equal(
      textOf(line),
      `${t.roles.editor} · ${t.roles.publisher}`,
      `${locale}: the role line text`,
    );
    assert.ok(header.indexOf(line) > header.indexOf('</h1>'), 'after the h1');
    const failed = await page(locale, { catalog: 500, me: 503 });
    assert.equal(hasClass(failed, 'admin-header-roles'), false, 'no line');
  }
});

// --- AC 7, AC 8: cards and heads ---------------------------------------------------

const cardKinds = [
  {
    name: 'admin-import',
    id: 'admin-import-title',
    icon: 'roadmap',
    title: 'importTitle',
  },
  {
    name: 'admin-versions-card',
    id: 'admin-versions-title',
    icon: 'menu',
    title: 'versions',
  },
  {
    name: 'admin-diff',
    id: 'admin-diff-title',
    icon: 'tune',
    title: 'diffTitle',
  },
  {
    name: 'admin-audit-card',
    id: 'admin-audit-title',
    icon: 'info',
    title: 'audit',
  },
] as const;

test('AC7/AC8: every card is a labelled Card with an icon head before an h2 that holds only its title', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const catalog = await page(locale, catalogApi(both));
    const detail = await page(locale, detailApi(notReviewed));
    for (const kind of cardKinds) {
      const html =
        kind.name.startsWith('admin-diff') || kind.name === 'admin-audit-card'
          ? detail
          : catalog;
      const what = `${locale} ${kind.name}`;
      const card = byClass(html, kind.name);
      const tag = tagOf(card);
      assert.match(tag, /^<section\b/i, `${what}: a <section>`);
      for (const name of ['ui-card', 'admin-card'])
        assert.ok(classesOf(tag).includes(name), `${what}: ${name}`);
      assert.equal(attr(tag, 'aria-labelledby'), kind.id, `${what}: label`);
      const h2 = h2ById(card, kind.id);
      assert.equal(textOf(h2.inner), t[kind.title], `${what}: title`);
      assert.doesNotMatch(
        h2.inner,
        /<[a-z]/i,
        `${what}: the h2 holds text only`,
      );
      const head = byClass(card, 'admin-card-head');
      assert.ok(head.includes(h2.whole), `${what}: the h2 is in the head`);
      const icon = await iconAt(head, kind.icon);
      assert.ok(icon >= 0, `${what}: ${kind.icon} icon in the head`);
      assert.ok(
        icon < head.indexOf('<h2'),
        `${what}: the icon precedes the h2`,
      );
      assert.equal((card.match(/<h2\b/gi) ?? []).length, 1, `${what}: one h2`);
    }
  }
});

test('AC7: every .admin-card on /admin is a ui-card section; page.tsx and import-form.tsx have no <section className="admin-card">', async () => {
  for (const { name, locale, html } of await everyState())
    for (const card of allByClass(html, 'admin-card')) {
      const tag = tagOf(card);
      assert.match(tag, /^<section\b/i, `${locale} ${name}`);
      assert.ok(classesOf(tag).includes('ui-card'), `${locale} ${name}`);
    }
  for (const path of ['./admin/page.tsx', './admin/import-form.tsx']) {
    const src = read(path);
    assert.doesNotMatch(src, /<section className="admin-card"/, path);
    assert.match(src, /<Card\b/, `${path} uses Card`);
  }
});

// --- AC 10, AC 11: catalog -----------------------------------------------------------

test('AC10: the catalog wraps the import card (editors) then the versions card in div.admin-catalog', async () => {
  for (const locale of locales) {
    const editor = await page(locale, catalogApi(both));
    const catalog = byClass(editor, 'admin-catalog');
    assert.match(catalog, /^<div\b/i, `${locale}: a div`);
    const imp = indexOfClass(catalog, 'admin-import');
    const versions = indexOfClass(catalog, 'admin-versions-card');
    assert.ok(imp >= 0 && versions > imp, `${locale}: import, then versions`);
    const viewer = byClass(
      await page(locale, catalogApi(publisherOnly)),
      'admin-catalog',
    );
    assert.equal(hasClass(viewer, 'admin-import'), false);
    assert.ok(hasClass(viewer, 'admin-versions-card'));
  }
});

test('AC11: versions are tiles with the label link, then the ltr track key and a status chip with the status word', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const card = byClass(
      await page(locale, catalogApi(both)),
      'admin-versions-card',
    );
    assert.ok(textOf(card).includes(t.pick), `${locale}: pick line`);
    const list = byClass(card, 'admin-versions');
    assert.match(list, /^<ul\b/i);
    assert.equal(attr(tagOf(list), 'role'), 'list');
    const items = [...list.matchAll(/<li\b/gi)].map((m) =>
      outer(list, m.index),
    );
    assert.equal(items.length, versionsAll.length, `${locale}: one tile each`);
    for (const [i, version] of versionsAll.entries()) {
      const li = items[i]!;
      const what = `${locale} ${version.status}`;
      const link = links(li);
      assert.equal(link.length, 1, `${what}: one link`);
      assert.equal(link[0]!.href, `/admin?draft=${version.id}`);
      assert.match(
        link[0]!.inner,
        /^<bdi>[^<]*<\/bdi>$/i,
        `${what}: <bdi> label`,
      );
      assert.equal(link[0]!.text, version.label);
      const meta = byClass(li, 'admin-version-meta');
      assert.match(meta, /^<span\b/i, `${what}: meta is a span`);
      assert.ok(
        li.indexOf(meta) > li.indexOf('</a>'),
        `${what}: meta after link`,
      );
      const key = /<bdi\b([^>]*)>([^<]*)<\/bdi>/i.exec(meta);
      assert.ok(key, `${what}: track key <bdi>`);
      assert.equal(attr(key[1]!, 'dir'), 'ltr');
      assert.equal(key[2], version.trackKey);
      const chip = byClass(meta, 'ui-status-badge');
      assert.ok(
        classesOf(tagOf(chip)).includes(`ui-tone-${tones[version.status]}`),
        `${what}: ${tones[version.status]} tone`,
      );
      assert.equal(textOf(chip), t.status[version.status], `${what}: word`);
      assert.doesNotMatch(textOf(li), / · /, `${what}: no separator`);
    }
  }
});

test('AC11: an empty catalog says empty in the versions card, with no list', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const card = byClass(
      await page(locale, catalogApi(editorOnly, [])),
      'admin-versions-card',
    );
    assert.ok(
      [...card.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].some(
        (m) => textOf(m[1]!) === t.empty,
      ),
      `${locale}: empty line`,
    );
    assert.equal(hasClass(card, 'admin-versions'), false);
    assert.doesNotMatch(card, /<ul\b/i);
  }
});

// --- AC 14-18: detail ---------------------------------------------------------------

test('AC14: the detail shows the .admin-back link, then .admin-comparison with the comparison card before the audit card', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const html = await page(locale, detailApi(notReviewed));
    const back = links(html).filter((l) =>
      /(^|\s)admin-back(\s|$)/.test(l.cls),
    );
    assert.equal(back.length, 1, `${locale}: one back link`);
    assert.equal(back[0]!.href, '/admin');
    assert.equal(back[0]!.text, t.back);
    const comparison = byClass(html, 'admin-comparison');
    assert.match(comparison, /^<div\b/i);
    assert.ok(
      html.indexOf(back[0]!.attrs) < html.indexOf(comparison),
      'back link first',
    );
    const diff = indexOfClass(comparison, 'admin-diff');
    const audit = indexOfClass(comparison, 'admin-audit-card');
    assert.ok(diff >= 0 && audit > diff, `${locale}: comparison, then audit`);
    for (const name of ['admin-import', 'admin-versions', 'admin-catalog'])
      assert.equal(hasClass(html, name), false, `${locale}: no ${name}`);
  }
});

test('AC15: the comparison head has the draft status chip; the label status line holds only the label', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    for (const status of ['draft', 'published', 'archived'] as const) {
      const html = await page(
        locale,
        detailApi(detailOf({ status, reviewed: status !== 'draft' })),
      );
      const card = byClass(html, 'admin-diff');
      const head = byClass(card, 'admin-card-head');
      const chip = byClass(head, 'ui-status-badge');
      assert.ok(head.indexOf(chip) > head.indexOf('</h2>'), 'chip after h2');
      assert.ok(classesOf(tagOf(chip)).includes(`ui-tone-${tones[status]}`));
      assert.equal(textOf(chip), t.status[status], `${locale} ${status}`);
      const first = statusLines(card)[0];
      assert.ok(first, 'a status line');
      assert.match(first.inner, /^<strong><bdi>[^<]*<\/bdi><\/strong>$/i);
      assert.equal(first.text, labels.draft, `${locale}: only the label`);
    }
  }
});

test('AC15: baseline, legacy and incomplete lines, the source details and the notes keep their texts', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const normal = byClass(
      await page(locale, detailApi(notReviewed)),
      'admin-diff',
    );
    assert.ok(textOf(normal).includes(`${t.baseline} ${labels.published}`));
    assert.match(
      normal,
      new RegExp(`<bdi>${escapeRe(labels.published)}</bdi>`),
    );
    assert.ok(textOf(normal).includes(t.candidateNote));
    assert.ok(textOf(normal).includes(t.contentSource));
    const none = byClass(
      await page(locale, detailApi(detailOf({ baseline: 'none' }))),
      'admin-diff',
    );
    assert.ok(textOf(none).includes(t.noBaseline), `${locale}: no baseline`);
    const odd = byClass(
      await page(
        locale,
        detailApi(detailOf({ baseline: 'legacy', incomplete: true })),
      ),
      'admin-diff',
    );
    const warnings = [...odd.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/gi)].filter(
      (m) => /(^|\s)alert(\s|$)/.test(attr(m[1]!, 'class') ?? ''),
    );
    assert.equal(warnings.length, 3, `${locale}: three warnings`);
    for (const m of warnings)
      assert.equal(attr(m[1]!, 'role'), undefined, 'warnings are not alerts');
    assert.equal(textOf(warnings[0]![2]!), t.legacy);
    assert.equal(textOf(warnings[1]![2]!), `${t.incomplete} css-layout`);
    assert.equal(textOf(warnings[2]![2]!), `${t.baselineIncomplete} js-intro`);
    const empty = byClass(
      await page(locale, detailApi(detailOf({ changes: [] }))),
      'admin-diff',
    );
    assert.ok(textOf(empty).includes(t.noChanges), `${locale}: no changes`);
  }
});

test('AC16: each change row keeps data-change, the visible kind word, the entity and the key in <bdi>, and its before/after facts', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const card = byClass(
      await page(locale, detailApi(notReviewed)),
      'admin-diff',
    );
    const rows = [...card.matchAll(/<details\b[^>]*\sdata-change="/gi)].map(
      (m) => outer(card, m.index),
    );
    assert.equal(rows.length, changes.length, `${locale}: one row per change`);
    for (const [i, change] of changes.entries()) {
      const row = rows[i]!;
      const tag = tagOf(row);
      assert.ok(classesOf(tag).includes('admin-change'));
      assert.equal(attr(tag, 'data-change'), change.change);
      const summary =
        /<summary\b[^>]*>([\s\S]*?)<\/summary>/i.exec(row)?.[1] ?? '';
      assert.match(
        summary,
        new RegExp(`^<strong>${escapeRe(t.changed[change.change]!)}</strong>`),
        `${locale}: the kind word`,
      );
      assert.ok(textOf(summary).includes(t.entity[change.entity]!));
      assert.match(summary, new RegExp(`<bdi>${escapeRe(change.key)}</bdi>`));
      assert.ok(
        textOf(row).includes(t.before) && textOf(row).includes(t.after),
      );
    }
    assert.deepEqual(
      rows.map((row) => attr(tagOf(row), 'data-change')),
      [...kinds],
    );
  }
});

test('AC17: the publish confirmation stays inside label.admin-confirm in the decisions block', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const decisions = byClass(
      await page(locale, detailApi(reviewedDetail)),
      'admin-decisions',
    );
    const confirm = byClass(decisions, 'admin-confirm');
    assert.match(confirm, /^<label\b/i);
    assert.match(confirm, /<input\b[^>]*\sname="confirmed"/i);
    assert.ok(textOf(confirm).includes(t.confirmPublish));
  }
});

test('AC18/AC19: the audit list keeps one li per event: the event word, a <time> with the long UTC date in <bdi> and UTC, and the actor in <bdi dir="ltr">', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const formatter = new Intl.DateTimeFormat(
      locale === 'ar' ? 'ar-EG' : 'en',
      {
        dateStyle: 'long',
        timeStyle: 'medium',
        timeZone: 'UTC',
      },
    );
    const card = byClass(
      await page(locale, detailApi(staleDetail)),
      'admin-audit-card',
    );
    const list = byClass(card, 'admin-audit');
    assert.match(list, /^<ol\b/i);
    assert.equal(attr(tagOf(list), 'role'), 'list');
    const items = [...list.matchAll(/<li\b/gi)].map((m) =>
      outer(list, m.index),
    );
    assert.equal(items.length, 2, `${locale}: one li per event`);
    for (const [i, event] of [importEvent, reviewEvent].entries()) {
      const li = items[i]!;
      const what = `${locale} ${event.action}`;
      assert.match(
        li,
        new RegExp(`<strong>${escapeRe(t.events[event.action]!)}</strong>`),
        what,
      );
      const time = /<time\b([^>]*)>([\s\S]*?)<\/time>/i.exec(li);
      assert.ok(time, `${what}: a <time>`);
      assert.equal(attr(time[1]!, 'datetime'), event.at, `${what}: datetime`);
      const parts = [...time[2]!.matchAll(/<bdi\b[^>]*>([^<]*)<\/bdi>/gi)].map(
        (m) => m[1],
      );
      assert.deepEqual(
        parts,
        [formatter.format(new Date(event.at)), 'UTC'],
        `${what}: <bdi>date</bdi> <bdi>UTC</bdi>`,
      );
      const actor = [...li.matchAll(/<bdi\b([^>]*)>([^<]*)<\/bdi>/gi)].filter(
        (m) => m[2] === event.actor,
      );
      assert.equal(actor.length, 1, `${what}: the actor once`);
      assert.equal(attr(actor[0]![1]!, 'dir'), 'ltr', `${what}: actor ltr`);
      assert.ok(
        li.indexOf(actor[0]![0]) > li.indexOf('</time>'),
        `${what}: actor after the time`,
      );
    }
    if (locale === 'ar')
      assert.match(textOf(list), /[٠-٩]/, 'Arabic-Indic digits');
  }
});

test('AC19: page.tsx formats dates with ar-EG or en, long date, medium time, UTC; no medium date and no signDisplay', () => {
  const src = read('./admin/page.tsx');
  assert.match(
    src,
    /new Intl\.DateTimeFormat\(locale === 'ar' \? 'ar-EG' : 'en', \{\s*dateStyle: 'long',\s*timeStyle: 'medium',\s*timeZone: 'UTC',?\s*\}\)/,
  );
  assert.doesNotMatch(src, /dateStyle: 'medium'/);
  assert.doesNotMatch(src, /signDisplay/);
});

// --- AC 21: loading ----------------------------------------------------------------------

test('AC21: loading renders the admin-content wrapper with one loading card holding the status line, no h2, label or spinner', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const html = await renderLoading(locale);
    const root = tagOf(html);
    assert.match(root, /^<div\b/i);
    for (const name of ['admin-page', 'admin-content'])
      assert.ok(classesOf(root).includes(name), `${locale}: ${name}`);
    const card = byClass(html, 'admin-loading');
    const tag = tagOf(card);
    assert.match(tag, /^<section\b/i);
    for (const name of ['ui-card', 'admin-card'])
      assert.ok(classesOf(tag).includes(name), `${locale}: ${name}`);
    assert.equal(attr(tag, 'aria-labelledby'), undefined);
    assert.equal(attr(tag, 'aria-label'), undefined);
    assert.deepEqual(
      statusLines(card).map((line) => line.text),
      [t.loading],
    );
    assert.doesNotMatch(html, /<h[1-6]\b|<svg|spinner|skeleton|ui-progress/i);
  }
  const src = read('./admin/loading.tsx');
  assert.match(src, /getPreferences\(\)/);
  assert.doesNotMatch(src, /animation|spinner|skeleton|transition/i);
});

// --- AC 24: copy ---------------------------------------------------------------------------

const keysOf = (value: unknown, prefix = ''): string[] =>
  value && typeof value === 'object'
    ? Object.entries(value).flatMap(([k, v]) => keysOf(v, `${prefix}${k}.`))
    : [prefix.slice(0, -1)];
const canon = (value: unknown): unknown =>
  value && typeof value === 'object'
    ? Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((k) => [k, canon((value as Record<string, unknown>)[k])]),
      )
    : value;

test('AC24: the eyebrow key holds the spec text in both languages, and both languages keep the same keys', async () => {
  for (const locale of locales)
    assert.equal((await copy(locale)).eyebrow, eyebrow[locale], locale);
  assert.deepEqual(
    keysOf(await copy('ar')).sort(),
    keysOf(await copy('en')).sort(),
  );
  assert.match((await copy('ar')).eyebrow ?? '', /[؀-ۿ]/);
  assert.doesNotMatch((await copy('ar')).eyebrow ?? '', /[A-Za-z]/);
});

test('AC24: every existing key keeps its value (the copy change is additive only)', async () => {
  const { adminCopy } = await load('./admin/copy');
  const before = JSON.parse(JSON.stringify(adminCopy)) as Record<
    Locale,
    Record<string, unknown>
  >;
  for (const locale of locales) delete before[locale].eyebrow;
  // The canonical (sorted-key) JSON of adminCopy on abdy/85c (ac23d1b).
  assert.equal(
    sha(JSON.stringify(canon(before))),
    '4ad25ceaaf03525aeede71c6b9ca6ca04f930699b72d118dfbc37ee9bc0b0ea7',
  );
});

test('AC24: the new string holds no number, PRD, section sign, prototype word or official claim', async () => {
  for (const locale of locales)
    assert.doesNotMatch(
      (await copy(locale)).eyebrow ?? '',
      /[0-9٠-٩۰-۹]|PRD|§|Role-Gated|Rollback|تراجع|Diff Review|Verified|Copyright|Privileged|SLA|XP|v1\.|official|Elzero|رسمي|الزيرو/i,
      locale,
    );
});

// --- AC 25, AC 27, AC 28: every state ---------------------------------------------------------

const hidden = /[\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/u;

test('AC25: no bidi or invisible character in the rendered /admin, in any state', async () => {
  for (const { name, locale, html } of await everyState()) {
    const at = [...html].findIndex((ch) => hidden.test(ch));
    assert.equal(at, -1, `${locale} ${name}: hidden character at ${at}`);
  }
});

test('AC27: one h1, one h2 per card, no skipped heading level, every icon hidden, no positive tabindex', async () => {
  for (const { name, locale, html } of await everyState()) {
    const what = `${locale} ${name}`;
    const levels = headings(html);
    if (name !== 'loading')
      assert.equal(levels.filter((l) => l === 1).length, 1, `${what}: one h1`);
    levels.forEach((level, i) => {
      const previous = i === 0 ? (name === 'loading' ? 1 : 0) : levels[i - 1]!;
      assert.ok(level <= previous + 1, `${what}: h${level} after h${previous}`);
    });
    for (const card of allByClass(html, 'admin-card'))
      assert.equal(
        (card.match(/<h2\b/gi) ?? []).length,
        hasClass(card, 'admin-loading') ? 0 : 1,
        `${what}: one h2 per card`,
      );
    assert.ok(allIconsHidden(html), `${what}: icons hidden`);
    for (const m of html.matchAll(/\stabindex="(-?\d+)"/gi))
      assert.ok(Number(m[1]) <= 0, `${what}: tabindex ${m[1]}`);
  }
});

const banned = [
  'PRD',
  '§9.2',
  'Role-Gated',
  'Content Versioning',
  'Manual Review Queue',
  'Diff Review',
  'Draft Content Release',
  'Verified Link',
  'Copyright Checked',
  'Approve & Publish',
  'IC(',
  'rocket',
  'Rollback',
  'تراجع',
  'Privileged',
  'SLA',
  'editor_01',
  'v1.3',
  'XP',
  '✓',
  '↺',
  '9 Days',
  '1,240',
];

test('AC28: no state renders the Figma prototype text', async () => {
  for (const { name, locale, html } of await everyState()) {
    const text = textOf(html);
    for (const word of banned)
      assert.equal(text.includes(word), false, `${locale} ${name}: "${word}"`);
  }
});

// --- AC 25, AC 30, AC 31: boundaries and server-side gating ----------------------------------

const changedSources = [
  './admin/page.tsx',
  './admin/loading.tsx',
  './admin/import-form.tsx',
  './admin/action-form.tsx',
  './admin/copy.ts',
  './admin-restyle.test.ts',
];

test('AC25: no bidi or invisible character in the changed sources, this test or the 86a CSS section', () => {
  for (const path of changedSources) {
    const at = [...read(path)].findIndex((ch) => hidden.test(ch));
    assert.equal(at, -1, `${path}: hidden character at code point ${at}`);
  }
  const at = [...section86().text].findIndex((ch) => hidden.test(ch));
  assert.equal(at, -1, `86a section: hidden character at code point ${at}`);
});

test('AC25: labels stay in <bdi>; the track key and the actor in <bdi dir="ltr">', () => {
  const src = read('./admin/page.tsx');
  assert.match(src, /<bdi>\{version\.label\}<\/bdi>/);
  assert.match(src, /<bdi dir="ltr">\{version\.trackKey\}<\/bdi>/);
  assert.match(src, /<bdi dir="ltr">\{event\.actor\}<\/bdi>/);
  assert.match(src, /<bdi>\{draft\.label\}<\/bdi>/);
  assert.match(src, /<bdi>\{change\.key\}<\/bdi>/);
});

// Digests on abdy/85c (ac23d1b) of the files AC 2 and AC 31 keep unedited:
// the gating and wiring the restyle must not touch.
const gating: Record<string, string> = {
  './admin/actions.ts':
    'b505ac3e331aa264553f44795da5743c24a7d90a11c27f8a68dd2bf4d28ad291',
  './admin/admin-nav.tsx':
    '67f55726e6414ecf3e50af1656a66be11ebffd761fb9eac2486e6d5a4731208d',
  './admin/actions-refusal.tsx':
    'beb0f4140bd9537fe209816488fef77859ac9988fce7ae288b39c19cb67ab06a',
  './admin/reason-field.tsx':
    '6252fcc4e5609fce75c6d9569121b922a5fdb22d2b7a1ed325828b6f1e4d343a',
  './api-client.ts':
    'a3af8981d1df9a15a6e6063f88119e021f06ff249ad11ef31ec5da841de62b4a',
  './content.ts':
    '1bb220f82ccbb044564c007dc02e691b1eed59d1994cd21aef06187174626420',
  './page-content.tsx':
    'd32f1ae20873a0e5fd46d3e710dfa4ce9ea09a2d8060c6fc16a16225ca20be67',
  './shell.tsx':
    'b4df7e639e55ea77e1a77c89ccc861a6c2c8778dac79e4620c0ae332d93dc367',
};
// The server side decides every permission: the web middleware, the API
// routes and role checks, the database store and the shared schemas.
const server: Record<string, string> = {
  '../middleware.ts':
    '7d910667cf994c6ca03d1a8eba3208897433c063d0fb15b8268787b5a5427d47',
  '../../api/src/content-admin.ts':
    'fb957312124865ff3c806324842583fdd351ae2e4da52ef1dd685786dd3ff0b5',
  '../../api/src/admin-roles.ts':
    'b2e1193b5b51665fe0ab20321dc81ea9e5176d8e4b93eae0ba0daa0d6fc51d11',
  '../../../packages/database/src/content-admin.ts':
    '70d31891c7a165b60b949fda0c67996f46a49cdef865c24862c1715999805b5e',
  '../../../packages/database/src/admin-roles.ts':
    '8ceb88755cb9c9f443214237faea39b580c7d357e4c5987ab716471318650c14',
  '../../../packages/shared/src/content-admin.ts':
    '245f5775321a4f04f69b827807ed5c7118eb86f4b1e68524a2ad2de9be1ed4d2',
  '../../../packages/shared/src/admin-roles.ts':
    '014c2461e65bf4d01150f3b40ee25818cc00a777ece34554967a96061eba62c7',
};
// Every other file under admin/ (the other pages, views, copy and actions),
// as on abdy/85c (ac23d1b). Parts 86b-86e restyle them, not 86a.
const otherAdmin: Record<string, string> = {
  './admin/actions-copy.ts':
    '8031560ec9ad7b7854d07b7ccd9fac0b45eab5981cdcbc2e976494ce38e2c843',
  './admin/analytics-copy.ts':
    'a3775b10c7f91170a84a0c6b4b0b145e6b17a4a8a46c44a2acfdebdfb73dcbe5',
  './admin/analytics/analytics-view.tsx':
    '371b4b40e61af66db67de27ffcd8338521758d8ea7244684ea67fb540660a4ba',
  './admin/analytics/loading.tsx':
    'eb0907d78d30e5c9668ac0b9b2f79fab68cce93c07a8e560cc5bd2c4b549bd9d',
  './admin/analytics/page.tsx':
    '0b3023546826f3209be6037632e4238de3cce1941a27431d94154bbd59bb6d74',
  './admin/audit/audit-view.tsx':
    '5fe6678fe71eaba441739682fac93d2895e0f457a7a615c5ad0876c4839b3f35',
  './admin/audit/loading.tsx':
    '948424e51584188ce9ff690e00869aa5077927cfad31d3a0ff334aa38620e77a',
  './admin/audit/page.tsx':
    '4ef1e77430a9baba4ac7fe83be45dbf568cf22900c9c46e2089065161121b761',
  './admin/certificates/actions.ts':
    '7ac3c35984d36f5c337939349c7acda49cb655f5ab256a98f33b1f3c3780c6b4',
  './admin/certificates/certificates-view.tsx':
    '7f652dd4e5a9eacccd2606a50649414be4f6a99379c0e740a04b9e0502be77a1',
  './admin/certificates/loading.tsx':
    '69c1f449a40dc52ab402d039b404e33d3bdd0645a48c48897d780159b2d05bea',
  './admin/certificates/page.tsx':
    '0c639b5e09839ded8fc687023836a3d02ffe10aaff10f86083b48dab396ba6a9',
  './admin/reviews-copy.ts':
    'c0523cb906974dcfd09f06e693ce0c78f51edc689bbf5a171e9d5704c3af30ca',
  './admin/reviews/[id]/loading.tsx':
    'c82bf7d70c31997e90df792dc796c4272d7c057778f6d063c923ba65a076da5c',
  './admin/reviews/[id]/page.tsx':
    '6c2702a1fb3f96d2e589f4b00218ad124fa33051bdd5b4644ed9153b563eaaea',
  './admin/reviews/[id]/review-view.tsx':
    'e89136fc1e6ac6f19303811a3b912162cf411f41c754d6eacf8b0ae6bf8c0919',
  './admin/reviews/actions.ts':
    'fa66a6b11717a3dfeb3162bba08ed46b449e36584fd13a28c1bbae91da1ba0a5',
  './admin/reviews/loading.tsx':
    '8fdaf03b162e65b8c385b1c428331d734f50159226f89390af339d24ae588e51',
  './admin/reviews/page.tsx':
    '3d19980b267fd54641ffef5bf7599b581b877065cc9057041e6cdce938e481dd',
  './admin/reviews/queue-view.tsx':
    '0ea62bc53f8f875266037f4ad76c737897178cf182eb76795fc565c829691b6e',
  './admin/reviews/refusal.tsx':
    '277befdd65dbfe70cd4df1e035abc26f73bfa9cfd6264c3f11e76f6e20bc7fe8',
  './admin/rewards/actions.ts':
    '3c2b3b618ab7fdca63f10a39acc9c6dc6394194eb1fc57d518c9c6675c1e9a0b',
  './admin/rewards/loading.tsx':
    'fc01bf418f2df692830eb22119fe8e1e373442c3224c4b4df380ca306de1e4fb',
  './admin/rewards/page.tsx':
    '4621a89edf717ee4cd012baefa200c6b6a9e6d68f85b994a774019d2d37a3b2d',
  './admin/rewards/rewards-view.tsx':
    '785406219fc1dc13be6eb89fd73d032b37dfb70974c72191d1d61a7a82fe8857',
  './admin/roles-copy.ts':
    '7c3ffac3a384d6f48f3a9da37aa48b014c9367e3ef0cafef44c92fbb3b697383',
  './admin/roles/actions.ts':
    '091300acb1ec0202e27342277b684da42d93623cf8ad01d6b5343a39a567d2dd',
  './admin/roles/loading.tsx':
    'd9659e88d946b2a76476a0ad0b8c62b6a88192c6ec6726f2e948d1dd4b2501b5',
  './admin/roles/page.tsx':
    'daa711b8944490a13678b935800b88ed5153e1a824cbe4dc04e3d1f069097a7e',
  './admin/roles/roles-view.tsx':
    '61300a0c35cd9c1b0b3433478df6bf7e7edee41d4f39abf191d1c21d8b29b704',
  './admin/rubrics/loading.tsx':
    'f46800f45e31e43d8398c6ee3a4bd4d149ca055d7f60c39c2d1c86ebf8ea4b87',
  './admin/rubrics/page.tsx':
    '1947394011192245ab8574edd9176db8d8238a52aaf41ca456fcfe45b3d07945',
  './admin/rubrics/rubrics-view.tsx':
    '8cf0c2e5664d06d3b9e53f851c9be88f18b23f0e9f9132b592aa81627075898d',
};

test('AC2/AC31: actions.ts, admin-nav.tsx, the refusal and reason pieces, api-client, content, page-content and shell are unchanged', () => {
  for (const [path, digest] of Object.entries(gating))
    assert.equal(sha(read(path)), digest, path);
});

test('AC29/AC31: server-side gating is unchanged: middleware, API routes and role checks, database store and shared schemas', () => {
  for (const [path, digest] of Object.entries(server))
    assert.equal(sha(read(path)), digest, path);
});

test('AC2/AC31: every other admin page, view, copy and action file is unchanged', () => {
  for (const [path, digest] of Object.entries(otherAdmin))
    assert.equal(sha(read(path)), digest, path);
});

test('AC30/AC31: the changed sources log nothing, fetch nothing, use no storage or inline style, and import only the allowed modules; no dependency is added', () => {
  for (const path of changedSources.filter((p) => !p.includes('restyle'))) {
    const src = read(path);
    assert.doesNotMatch(
      src,
      /console\.|localStorage|sessionStorage|\bfetch\(|style=\{/,
      path,
    );
    assert.doesNotMatch(src, /#[0-9a-f]{3,8}\b/i, `${path}: no hex colour`);
    for (const m of src.matchAll(/from '([^']+)'/g))
      assert.match(
        m[1]!,
        /^(@elzero\/(ui|shared)|react|next\/link|\.\.\/(api-client|server-preferences|preferences)|\.\/(action-form|admin-nav|actions|import-form|copy))$/,
        `${path}: ${m[1]}`,
      );
  }
  for (const path of ['./admin/page.tsx', './admin/import-form.tsx'])
    assert.match(
      read(path),
      /import \{[^}]*\bCard\b[^}]*\} from '@elzero\/ui'/,
      `${path} imports Card`,
    );
  assert.match(read('./admin/loading.tsx'), /\bCard\b/);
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

// --- AC 5, 6, 9-23, 26, 27: styles.css ------------------------------------------------------

const header86 =
  '/* Admin workspace restyle (86a of #86), from the Figma Admin frames.';
const header85c =
  '/* Community restyle (85c of #85), from the Figma Community frames.';
const header85b = '/* Certificate and verification restyle (#85b)';
const css = () => read('./styles.css');
const withoutComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '');
function section86() {
  const all = css();
  const start = all.indexOf(header86);
  assert.ok(start >= 0, `styles.css has a section "${header86}"`);
  assert.equal(all.indexOf(header86, start + 1), -1, 'only one 86a section');
  const text = all.slice(start);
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
const declsOf = (rules: Rule[]): Decl[] =>
  rules.flatMap((r) =>
    [...r.body.matchAll(/([a-z-]+)\s*:\s*([^;]+)/g)].map((m) => ({
      at: r.at,
      selectors: r.selectors,
      prop: m[1]!,
      value: m[2]!.trim().replace(/\s+/g, ' ').replace(/"/g, "'"),
    })),
  );
const selMatch = (selectors: string[], sel: RegExp) =>
  selectors.some((s) => sel.test(s));
const base = (at: string) => at === '';
/** Width in px from a media query's max-width or min-width, if any. */
const mediaPx = (at: string, kind: 'max' | 'min') => {
  const m = new RegExp(`${kind}-width:\\s*([\\d.]+)(px|rem|em)`).exec(at);
  if (!m) return null;
  return m[2] === 'px' ? Number(m[1]) : Number(m[1]) * 16;
};
/** Applies at widths <= 920px: base, or a max-width query of at least 920px. */
const narrow = (at: string) =>
  at === '' || (/^@media/.test(at) && (mediaPx(at, 'max') ?? 0) >= 920);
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
const px = (length: string | undefined) => {
  const m = /^([\d.]+)(rem|px)$/.exec(length ?? '');
  return m ? Number(m[1]) * (m[2] === 'rem' ? 16 : 1) : 0;
};
const oneOf = (value: string | undefined, ok: string[], what: string) =>
  assert.ok(ok.includes(value ?? ''), `${what}: ${value} is not one of ${ok}`);
/** Some rule for `sel` that applies at <= 920px has min-block-size >= minPx. */
const tall = (decls: Decl[], sel: RegExp, minPx = 44) =>
  decls.some(
    (d) =>
      narrow(d.at) &&
      selMatch(d.selectors, sel) &&
      d.prop === 'min-block-size' &&
      px(d.value) >= minPx,
  );
const sectionDecls = () => declsOf(parse(section86().rules));
const fileDecls = () => declsOf(parse(withoutComments(css())));
/** Asserts each `prop: value` (value or list of accepted values). */
function assertDecls(
  decls: Decl[],
  sel: RegExp,
  want: Record<string, string | string[]>,
  when: (at: string) => boolean = base,
) {
  for (const [prop, value] of Object.entries(want))
    oneOf(
      last(decls, sel, prop, when),
      Array.isArray(value) ? value : [value],
      `${sel} { ${prop} }`,
    );
}
// Selectors scoped to the content page.
const scoped = (tail: string) =>
  new RegExp(`\\.admin-content\\b[^,]*\\s${tail}$`);

const newClasses = [
  'admin-content',
  'admin-header',
  'admin-header-roles',
  'admin-card-head',
  'admin-import',
  'admin-versions-card',
  'admin-version-meta',
  'admin-catalog',
  'admin-diff',
  'admin-back',
  'admin-audit-card',
  'admin-loading',
];

test('AC22: one 86a section, last in styles.css, after the 85b and 85c sections, with a header no other section test sees as a section', () => {
  const { all, start, text } = section86();
  for (const earlier of [header85b, header85c])
    assert.ok(
      all.indexOf(earlier) >= 0 && all.indexOf(earlier) < start,
      `${earlier} comes first`,
    );
  assert.equal(
    /\n\/\* [^\n]*\(#\d+/.exec(text),
    null,
    'no numbered section header after the 86a header',
  );
  const headerLine = text.slice(0, text.indexOf('\n'));
  assert.doesNotMatch(headerLine, /\(#\d/, 'no "(#" + digit in the header');
  // The 85b and 85c "last section" checks still hold.
  const after85b = all.slice(all.indexOf(header85b) + header85b.length);
  assert.equal(/\n\/\* [^\n]*\(#(?!85b\b)\d+/.exec(after85b), null);
  const after85c = all.slice(all.indexOf(header85c));
  assert.equal(/\n\/\* [^\n]*\(#\d+/.exec(after85c), null);
});

test('AC22: styles.css before the 86a section is byte for byte the abdy/85c file (append only)', () => {
  const { all, start } = section86();
  // sha256 of styles.css on abdy/85c (ac23d1b), trailing whitespace trimmed.
  assert.equal(
    sha(all.slice(0, start).trimEnd()),
    'fba21d6ac7c6f4a45d5baf90765a747cc0184af0928068cd966f326cc9d44863',
  );
});

test('AC22: the 86a section styles every new class, and only it does', () => {
  const { all, start, rules } = section86();
  const before = withoutComments(all.slice(0, start));
  for (const name of newClasses) {
    assert.match(rules, new RegExp(`\\.${escapeRe(name)}(?![\\w-])`), name);
    assert.doesNotMatch(
      before,
      new RegExp(`\\.${escapeRe(name)}(?![\\w-])`),
      `${name} is styled only in the 86a section`,
    );
  }
  for (const name of ['admin-subnav', 'admin-badge'])
    assert.match(rules, new RegExp(`\\.${name}(?![\\w-])`), `${name} override`);
});

test('AC9/AC22: the shared admin classes are overridden only under .admin-content, so the other admin pages keep their look', () => {
  const rules = parse(section86().rules);
  const shared = [
    'admin-card',
    'admin-comparison',
    'admin-versions',
    'admin-change',
    'admin-audit',
    'admin-decisions',
    'admin-confirm',
    'admin-form',
    'field',
    'alert',
  ];
  for (const rule of rules)
    for (const selector of rule.selectors)
      for (const name of shared)
        if (new RegExp(`\\.${name}(?![\\w-])`).test(selector))
          assert.match(
            selector,
            /\.admin-content\b/,
            `${selector} is scoped under .admin-content`,
          );
  for (const name of shared.slice(0, 8))
    assert.ok(
      rules.some((r) =>
        r.selectors.some((s) => new RegExp(`\\.${name}(?![\\w-])`).test(s)),
      ),
      `the section overrides .${name}`,
    );
});

test('AC22: /admin is capped at 80rem; other admin pages keep 72rem', () => {
  const d = fileDecls();
  oneOf(
    last(
      d,
      /^(\.admin-page\.admin-content|\.admin-content\.admin-page)$/,
      'max-inline-size',
    ),
    ['80rem'],
    '.admin-page.admin-content',
  );
  oneOf(last(d, /^\.admin-page$/, 'max-inline-size'), ['72rem'], '.admin-page');
});

test('AC23: the 86a section uses logical properties, :root tokens, scale radii and no order, motion, opacity, custom property, foreign selector or 719px query', () => {
  const { all, rules: text } = section86();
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
    /\b(white|black|red|green|blue|yellow|orange|purple|pink|gray|grey|silver|navy|teal|maroon|olive|lime|aqua|fuchsia|brown|gold|beige|ivory|azure|coral|crimson|indigo|khaki|lavender|magenta|cyan|tan|violet)\b/i;
  for (const rule of parse(text))
    for (const m of rule.body.matchAll(/([a-z-]+)\s*:\s*([^;]+)/g)) {
      if (/color|background|border|outline|fill|stroke|shadow/.test(m[1]!))
        assert.doesNotMatch(m[2]!, named, `${m[1]}: ${m[2]}`);
      if (/^border(-[a-z]+)*-radius$/.test(m[1]!))
        for (const part of m[2]!.trim().split(/\s+/))
          oneOf(
            part,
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
            ],
            `radius in ${rule.selectors}`,
          );
      if (m[1] === 'opacity')
        assert.ok(
          rule.selectors.every((s) =>
            /:disabled|\[disabled\]|\[aria-disabled/.test(s),
          ),
          `opacity only on disabled controls: ${rule.selectors}`,
        );
    }
  assert.doesNotMatch(text, /(^|[;{\s])order\s*:/, 'no order');
  assert.doesNotMatch(text, /transition|animation|@keyframes/, 'no motion');
  assert.doesNotMatch(text, /(^|[;{\s])--[\w-]+\s*:/, 'no custom property');
  assert.doesNotMatch(text, /--change-/, 'no --change-* property');
  assert.doesNotMatch(text, /outline:\s*(none|0)\b/, 'focus ring kept');
  for (const rule of parse(text))
    for (const selector of rule.selectors)
      assert.doesNotMatch(selector, /analytics|achievements-/, selector);
  for (const m of text.matchAll(/@media[^{]*/g)) {
    assert.doesNotMatch(m[0], /max-width:\s*719px/, 'no 719px query');
    assert.doesNotMatch(m[0], /width\s*[<>]/, 'min-width / max-width only');
  }
  const root = /(?:^|\n):root\s*\{([^}]*)\}/.exec(all)?.[1] ?? '';
  const used = new Set(
    [...text.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1]!),
  );
  assert.ok(used.size > 0, 'uses theme variables');
  for (const name of used)
    assert.match(root, new RegExp(`${name}\\s*:`), `${name} is in :root`);
});

test('AC5: the header is a tight grid; the h1 is 2rem at most, 800 and wraps; the role line is small and muted', () => {
  const d = sectionDecls();
  assertDecls(d, /^\.admin-header$/, { display: 'grid', gap: '0.25rem' });
  assertDecls(d, /\.admin-header(?: >)? h1$/, {
    margin: '0',
    'font-size': 'clamp(1.5rem, 1rem + 2vw, 2rem)',
    'line-height': '1.25',
    'font-weight': '800',
    'overflow-wrap': 'anywhere',
  });
  assertDecls(d, /\.admin-header-roles$/, {
    'font-size': '0.875rem',
    color: 'var(--muted)',
  });
});

test('AC6: tabs are 44px pills; the current tab keeps its fill and underline; every tab has the focus ring', () => {
  const d = fileDecls();
  const tab = /^\.admin-subnav\b[^,:[]* a$/;
  assertDecls(d, tab, {
    'border-radius': ['9999px'],
    'padding-inline': '1rem',
    'font-weight': '600',
    color: 'var(--text)',
  });
  assert.ok(tall(d, tab), 'tabs are at least 44px tall');
  assertDecls(d, /^\.admin-subnav\b[^,]* a:hover$/, {
    background: 'var(--surface-container-high)',
  });
  const current = /^\.admin-subnav\b[^,]* a\[aria-current='page'\]$/;
  assertDecls(d, current, {
    background: 'var(--secondary-container)',
    color: 'var(--on-secondary-container)',
  });
  assert.match(last(d, current, 'text-decoration') ?? '', /underline/);
  assertDecls(d, /^\.admin-subnav\b[^,]* a:focus-visible$/, {
    outline: '3px solid var(--focus)',
  });
  assert.equal(last(d, /^\.admin-subnav$/, 'justify-content'), 'space-between');
});

test('AC6: role badges are radius-8 accent-soft chips with bold small text and no border', () => {
  const d = fileDecls();
  assertDecls(d, /\.admin-badge$/, {
    border: ['0', 'none'],
    'border-radius': ['8px', '0.5rem'],
    background: 'var(--accent-soft)',
    color: 'var(--text)',
    'font-size': '0.75rem',
    'font-weight': '700',
    'padding-block': '0.25rem',
    'padding-inline': '0.625rem',
  });
});

test('AC9: content cards are bordered radius-16 surface cards with a 0.75rem grid gap, no shadow, and flush text', () => {
  const d = sectionDecls();
  const card = scoped('\\.admin-card');
  assertDecls(d, card, {
    'box-sizing': 'border-box',
    'min-inline-size': '0',
    display: 'grid',
    gap: '0.75rem',
    padding: 'clamp(1rem, 3vw, 1.4rem)',
    border: '1px solid var(--border)',
    'border-radius': ['16px', '1rem'],
    background: 'var(--surface)',
    'box-shadow': 'none',
  });
  for (const tag of ['p', 'h2', 'h3']) {
    const sel = scoped(`\\.admin-card(?: >)? ${tag}`);
    oneOf(
      last(d, sel, 'margin') ?? last(d, sel, 'margin-block'),
      ['0'],
      `.admin-card ${tag}`,
    );
  }
});

test('AC8/AC9: the card head is a wrapping row; its icon is 1.125rem accent, its h2 1.05rem bold, and its chip sits at the inline end', () => {
  const d = sectionDecls();
  assertDecls(d, /\.admin-card-head$/, {
    display: 'flex',
    'align-items': 'center',
    gap: '0.5rem',
    'flex-wrap': 'wrap',
  });
  assertDecls(d, /\.admin-card-head(?: >)? svg$/, {
    'inline-size': '1.125rem',
    'block-size': '1.125rem',
    color: 'var(--accent)',
  });
  assertDecls(d, /\.admin-card-head(?: >)? h2$/, {
    'font-size': '1.05rem',
    'font-weight': '700',
  });
  assertDecls(d, /\.admin-card-head(?: >)? \.ui-status-badge$/, {
    'margin-inline-start': 'auto',
  });
});

test('AC10: the catalog is an auto-fit grid of 30rem columns that falls to one column', () => {
  assertDecls(sectionDecls(), /\.admin-catalog$/, {
    display: 'grid',
    gap: '1.15rem',
    'grid-template-columns': 'repeat(auto-fit, minmax(min(100%, 30rem), 1fr))',
    'align-items': 'start',
  });
});

test('AC11: version tiles are bordered radius-12 tonal rows; the link is bold and tall; the track key is mono and muted', () => {
  const d = sectionDecls();
  assertDecls(d, scoped('\\.admin-versions(?: >)? li'), {
    border: '1px solid var(--border)',
    'border-radius': ['12px', '0.75rem'],
    'padding-block': '0.625rem',
    'padding-inline': '0.75rem',
    background: 'var(--surface-container-low)',
    display: 'flex',
    'flex-wrap': 'wrap',
    gap: '0.5rem',
  });
  const link = /\.admin-content\b[^,]*\.admin-versions\b[^,]* a$/;
  assertDecls(d, link, { 'font-weight': '700' });
  assert.ok(tall(fileDecls(), link), 'version links are at least 44px tall');
  assert.match(
    last(d, /\.admin-version-meta bdi$/, 'font-family') ?? '',
    /monospace/,
  );
  assert.equal(
    last(d, /\.admin-version-meta(?: bdi)?$/, 'color'),
    'var(--muted)',
  );
});

test('AC12: text inputs, the select and the textarea are full-width radius-12 outlined fields; file inputs fit; errors show in danger', () => {
  const d = sectionDecls();
  const want = {
    'min-block-size': '2.75rem',
    'padding-inline': '0.75rem',
    border: '1px solid var(--outline)',
    'border-radius': ['12px', '0.75rem'],
    background: 'var(--surface)',
    color: 'var(--text)',
    font: 'inherit',
  };
  const controls: [string, RegExp][] = [
    // Text inputs; the file inputs and the publish checkbox are apart.
    [
      'input',
      /^(?!.*(?:confirm|checkbox))\.admin-content\b[^,]*(?:^|[\s>])input(?::not\(\[type='file'\]\)|\[type='text'\])?$/,
    ],
    ['select', /\.admin-content\b[^,]*(?:^|[\s>])select$/],
    ['textarea', /\.admin-content\b[^,]*(?:^|[\s>])textarea$/],
  ];
  for (const [, sel] of controls)
    assertDecls(d, sel, { ...want, 'inline-size': '100%' });
  const file = /\.admin-content\b[^,]*input\[type='file'\]$/;
  assertDecls(d, file, { 'max-inline-size': '100%' });
  assert.ok(
    tall(d, file) || tall(d, controls[0]![1]),
    'file inputs are at least 44px tall',
  );
  assert.ok(
    d.some(
      (decl) =>
        decl.selectors.some((s) =>
          /\.admin-content\b[^,]*\[aria-invalid='true'\]/.test(s),
        ) &&
        /^border(-color)?$/.test(decl.prop) &&
        decl.value.includes('var(--danger)'),
    ),
    'invalid controls get a danger border in the section',
  );
});

test('AC12/AC27: every link, button, field, checkbox and summary on /admin shows the 3px focus ring with a 2px offset', () => {
  const d = sectionDecls();
  for (const target of [
    'a',
    '(?:button|\\.ui-button)',
    'input',
    'select',
    'textarea',
    'summary',
  ]) {
    const sel = new RegExp(
      `\\.admin-content\\b[^,]*(?:^|[\\s>])${target}(?:\\[[^\\]]*\\])?:focus-visible$`,
    );
    assertDecls(d, sel, {
      outline: '3px solid var(--focus)',
      'outline-offset': '2px',
    });
  }
});

test('AC13/AC27: the form pills fit their text and are at least 44px tall at <= 920px and 40px above', () => {
  const d = fileDecls();
  const pill = /\.admin-content\b[^,]*\.ui-button$/;
  assert.ok(tall(d, pill), 'at least 44px at <= 920px');
  assert.ok(px(last(d, pill, 'min-block-size')) >= 40, 'at least 40px');
  assert.equal(last(sectionDecls(), pill, 'inline-size'), 'fit-content');
});

test('AC14: the back link is a tall inline-flex link; the comparison is two equal columns from 1100px', () => {
  const d = sectionDecls();
  assertDecls(d, /\.admin-back$/, { display: 'inline-flex' });
  assert.ok(tall(d, /\.admin-back$/), 'back link at least 44px tall');
  const comparison = scoped('\\.admin-comparison');
  const wide = (at: string) => mediaPx(at, 'min') === 1100;
  assertDecls(
    d,
    comparison,
    { 'grid-template-columns': 'repeat(2, minmax(0, 1fr))' },
    wide,
  );
  const any = () => true;
  assertDecls(d, comparison, { gap: '1.15rem', 'align-items': 'start' }, any);
  assert.notEqual(
    last(d, comparison, 'grid-template-columns'),
    'repeat(2, minmax(0, 1fr))',
    'one column below 1100px',
  );
});

test('AC16: change rows are radius 8 with tall summaries, a mono key and a tonal background per kind in --text, without --change-*', () => {
  const d = sectionDecls();
  oneOf(
    last(d, scoped('\\.admin-change'), 'border-radius'),
    ['8px', '0.5rem'],
    '.admin-change radius',
  );
  const summary = /\.admin-content\b[^,]*\.admin-change\b[^,]*summary$/;
  assert.ok(tall(d, summary, 36), 'summary at least 2.25rem');
  assert.ok(tall(fileDecls(), summary), 'summary at least 44px at <= 920px');
  const key = /\.admin-change\b[^,]* summary bdi$/;
  assert.match(last(d, key, 'font-family') ?? '', /monospace/);
  assert.equal(last(d, key, 'font-size'), '0.8rem');
  const surfaces: [string, string][] = [
    ['added', 'var(--success-soft)'],
    ['changed', 'var(--warning-soft)'],
    ['moved', 'var(--warning-soft)'],
    ['removed', 'var(--danger-soft)'],
    ['unknown', 'var(--surface-container-high)'],
  ];
  for (const [kind, surface] of surfaces) {
    // On the row or on its summary.
    const sel = new RegExp(
      `\\.admin-content\\b[^,]*\\[data-change='${kind}'\\](?:\\s*>?\\s*summary)?$`,
    );
    const value =
      last(d, sel, 'background') ?? last(d, sel, 'background-color');
    assert.equal(value, surface, kind);
  }
  assert.equal(
    last(d, /\.admin-content\b[^,]*\.admin-change\b[^,]*summary$/, 'color'),
    'var(--text)',
  );
  // An open row keeps square end corners on its summary.
  if (d.some((x) => selMatch(x.selectors, summary) && /radius/.test(x.prop))) {
    const open = /\.admin-content\b[^,]*\[open\][^,]*summary$/;
    assert.equal(last(d, open, 'border-end-start-radius'), '0');
    assert.equal(last(d, open, 'border-end-end-radius'), '0');
  }
});

test('AC17: the decisions block has a border above; the confirm label is 44px tall with a 1.25rem checkbox', () => {
  const d = fileDecls();
  const decisions = /\.admin-decisions$/;
  assert.equal(
    last(d, decisions, 'border-block-start'),
    '1px solid var(--border)',
  );
  assert.ok(tall(d, /\.admin-confirm$/), 'confirm label at least 44px');
  const box =
    /\.admin-content\b[^,]*\.admin-confirm\b[^,]*input(?:\[type='checkbox'\])?$/;
  assert.ok(px(last(d, box, 'inline-size')) >= 20, 'checkbox inline size');
  assert.ok(px(last(d, box, 'block-size')) >= 20, 'checkbox block size');
});

test('AC18: audit rows are bordered radius-12 tonal tiles; the time and actor are small and muted, the actor mono and wrapping', () => {
  const d = sectionDecls();
  const li = scoped('\\.admin-audit(?: >)? li');
  assertDecls(d, li, {
    border: '1px solid var(--border)',
    'border-radius': ['12px', '0.75rem'],
    background: 'var(--surface-container-low)',
    'padding-block': '0.625rem',
    'padding-inline': '0.75rem',
    display: 'flex',
    'flex-wrap': 'wrap',
    gap: '0.25rem 0.75rem',
  });
  assert.equal(last(d, li, 'border-block-start'), undefined, 'a full border');
  for (const sel of [
    /\.admin-content\b[^,]*\.admin-audit\b[^,]* time$/,
    /\.admin-content\b[^,]*\.admin-audit\b[^,]* li > bdi$/,
  ])
    assertDecls(d, sel, { color: 'var(--muted)', 'font-size': '0.8rem' });
  const actor = /\.admin-audit\b[^,]* li > bdi$/;
  assert.match(last(d, actor, 'font-family') ?? '', /monospace/);
  assert.equal(last(d, actor, 'overflow-wrap'), 'anywhere');
});

test('AC20: alerts are full-width radius-12 lines: errors danger-soft with a danger edge, warnings warning-soft with a warning edge', () => {
  const d = sectionDecls();
  const all = /\.admin-content\b[^,]*\.alert$/;
  assertDecls(d, all, {
    'max-inline-size': 'none',
    'border-radius': ['12px', '0.75rem'],
    border: '1px solid var(--border)',
    color: 'var(--text)',
  });
  const error = /\.admin-content\b[^,]*\.alert\[role='alert'\]$/;
  const warning = /\.admin-content\b[^,]*\.alert(?::not\(\[role='alert'\]\))?$/;
  assertDecls(d, error, {
    background: 'var(--danger-soft)',
    'border-inline-start': '4px solid var(--danger)',
  });
  assertDecls(d, warning, {
    background: 'var(--warning-soft)',
    'border-inline-start': '4px solid var(--warning)',
  });
});

test('AC26: long labels, keys, ids and URLs wrap anywhere, and grid tracks can shrink', () => {
  const d = fileDecls();
  assert.equal(last(d, /^\.admin-page$/, 'overflow-wrap'), 'anywhere');
  const section = section86().rules;
  assert.match(section, /minmax\(0, 1fr\)/);
  assert.match(section, /min\(100%, 30rem\)/);
  assert.equal(
    last(sectionDecls(), scoped('\\.admin-card'), 'min-inline-size'),
    '0',
  );
});
