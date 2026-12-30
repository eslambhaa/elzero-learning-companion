import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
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
import { communityRestyle, fileText } from './test-pins';

// #85c: the community page /community restyled to the Figma Community frames.
// Spec: .abdy/jobs/85c/spec.md. Behaviour does not change; these tests pin the
// new markup, the new copy keys and the new 85c CSS section.
// community-friends.test.ts keeps pinning the #34 behaviour and stays unedited.
// Contract (beyond the spec text):
// - Cards are the shared `Card` (a <section class="ui-card …">), labelled by
//   their h2 through aria-labelledby.
// - Icons are recognised by their SVG drawing, compared with AppIcon's own
//   render of that name.
// - Attributes are read in any order and case-insensitively (React writes
//   some camelCase names, such as autoCapitalize, as they are).
// - Pages and loading files are async server components; they render here by
//   awaiting every async component in the tree first (no DOM library).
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
// A fixed session stands in for the Supabase one; null means signed out.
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
// next/headers outside a request: the locale cookie only.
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
// Any action name the view uses resolves to a no-op.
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

/** The whole element that opens at `start`, nested same-name tags included. */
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
const hasClass = (html: string, name: string) => classRe(name).test(html);
const countClass = (html: string, name: string) =>
  [...html.matchAll(classRe(name))].length;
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
    href: attr(m[1]!, 'href') ?? '',
    cls: attr(m[1]!, 'class') ?? '',
    text: textOf(m[2]!),
  }));
const buttons = (html: string) =>
  [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)].map((m) => ({
    attrs: m[1]!,
    cls: attr(m[1]!, 'class') ?? '',
    label: attr(m[1]!, 'aria-label'),
    text: textOf(m[2]!),
  }));
const withoutDialogs = (html: string) =>
  html.replace(/<dialog\b[\s\S]*?<\/dialog>/gi, '');
const headings = (html: string) =>
  [
    ...withoutDialogs(html).matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi),
  ].map((m) => Number(m[1]));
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
const assertOrder = (html: string, parts: string[], what: string) => {
  let last = -1;
  for (const part of parts) {
    const at = html.indexOf(part, last + 1);
    assert.ok(at > last, `${what}: "${part}" after the previous part`);
    last = at;
  }
};
/** The opening tag of the first element after the element at `start`. */
function nextTagAfter(html: string, element: string, start: number) {
  const rest = html.slice(start + element.length);
  const m = /<[a-zA-Z][^>]*>/.exec(rest);
  return m?.[0] ?? '';
}

// Icons: an SVG is matched by its drawing, so the tests can tell `user` from
// `community` without depending on how the view sizes it.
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
  svgs(html).every((svg) => /aria-hidden="true"/i.test(svg.attrs));
/** A card head: `icon` comes before the h2, outside it. */
async function assertHead(
  card: string,
  icon: string,
  h2: { at: number; inner: string },
  what: string,
) {
  const head = byClass(card, 'community-card-head');
  assert.ok(head.includes('<h2'), `${what}: the h2 is in the head`);
  const at = await iconAt(head, icon);
  assert.ok(at >= 0, `${what}: ${icon} icon in the head`);
  assert.ok(at < head.indexOf('<h2'), `${what}: the icon precedes the h2`);
  assert.doesNotMatch(h2.inner, /<svg/i, `${what}: no icon inside the h2`);
}

// --- Fixtures ----------------------------------------------------------------

type Locale = 'en' | 'ar';
const locales = ['en', 'ar'] as const;
const numbers = (locale: Locale) => (locale === 'ar' ? 'ar-EG' : 'en');
const pctOf = (value: number, locale: Locale) =>
  new Intl.NumberFormat(numbers(locale), {
    style: 'percent',
    maximumFractionDigits: 1,
  }).format(value / 100);
const rankOf = (value: number, locale: Locale) =>
  new Intl.NumberFormat(numbers(locale)).format(value);

const me = 'me_member';
type Row = { rank: number; alias: string; full_track_pct: number };
const boardRows: Row[] = [
  { rank: 1, alias: 'top_one', full_track_pct: 90 },
  { rank: 2, alias: me, full_track_pct: 54 },
  { rank: 3, alias: 'third_one', full_track_pct: 51.5 },
];
const longAlias = 'a2345678901234567890';
const member = { joined: true, alias: me };
const invited = { joined: false, invitation_eligible: true as const };
// The invited learner's reserved alias equals a row alias: never marked.
const invitedReserved = { ...invited, alias: 'top_one' };
const lockedStatus = { joined: false };
const fullFriends = {
  friends: [
    {
      alias: 'pal_one',
      full_track_pct: 66.7,
      since: '2026-12-01T10:00:00.000Z',
    },
  ],
  incoming: [
    {
      request_id: '11111111-1111-4111-8111-111111111111',
      alias: 'asker_one',
      full_track_pct: 55,
      sent_at: '2026-12-02T10:00:00.000Z',
    },
  ],
  outgoing: [
    {
      request_id: '22222222-2222-4222-8222-222222222222',
      alias: 'waiting_one',
      full_track_pct: 80,
      sent_at: '2026-12-03T10:00:00.000Z',
    },
  ],
  blocked: [{ alias: 'muted_one', blocked_at: '2026-12-04T10:00:00.000Z' }],
};
const emptyFriends = { friends: [], incoming: [], outgoing: [], blocked: [] };

// The spec's new keys (AC 25), word for word.
const added = {
  en: {
    signInLink: 'Sign in',
    loading: 'Loading the community…',
    lockedTitle: 'The community is not open yet',
    progressLink: 'See your progress',
    identityHidden: 'Your name, email and sign-in accounts are never shown.',
    pseudonymTitle: 'Your pseudonym',
    you: 'You',
    gateFrom: 'From',
    gateTrack: 'of the Full Track',
    scopeNote: 'The community has no study groups or lesson comments.',
  },
  ar: {
    signInLink: 'تسجيل الدخول',
    loading: 'جارٍ تحميل المجتمع…',
    lockedTitle: 'المجتمع غير متاح لك بعد',
    progressLink: 'اعرض تقدمك',
    identityHidden: 'لا يظهر اسمك أو بريدك أو حسابات تسجيل الدخول أبدًا.',
    pseudonymTitle: 'اسمك المستعار',
    you: 'أنت',
    gateFrom: 'من',
    gateTrack: 'من المسار الكامل',
    scopeNote: 'لا يضم المجتمع مجموعات دراسة أو تعليقات على الدروس.',
  },
} as const;
const topKeys = [
  'signInLink',
  'loading',
  'lockedTitle',
  'progressLink',
  'identityHidden',
  'pseudonymTitle',
  'you',
  'gateFrom',
  'gateTrack',
] as const;
type Copy = Record<string, string> & {
  friends: Record<string, string>;
};
async function copy(locale: Locale): Promise<Copy> {
  const { communityText } = await load('./community/community-text');
  assert.ok(communityText, 'communityText');
  return (communityText as Record<Locale, Copy>)[locale];
}
const pageTitle = { en: 'Community', ar: 'المجتمع' };

async function render(
  locale: Locale,
  status: object,
  rows: Row[] | null = boardRows,
  friends: unknown = fullFriends,
) {
  const View = await exported<React.FC<Record<string, unknown>>>(
    './community/community-view',
    'CommunityView',
  );
  return wrap(createElement(View, { locale, status, rows, actions, friends }));
}

// --- Fetch stub (the page reads) ---------------------------------------------

type Call = { url: string; method: string };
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
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const down = () => json(503, { code: 'unavailable' });
async function renderDefault(path: string, props: unknown = {}) {
  const mod = await load(path);
  assert.equal(typeof mod.default, 'function', `${path} default export`);
  const element = await (mod.default as (p: unknown) => Promise<ReactNode>)(
    props,
  );
  return wrap(await expand(element));
}
type Api = {
  status: object | null;
  rows?: Row[] | null;
  friends?: unknown;
};
/** /community as a whole page; null answers fail with 503. */
async function renderPage(locale: Locale, api: Api | null) {
  setLocale(locale);
  if (!api) session.value = null;
  return withFetch(
    (call) => {
      const path = new URL(call.url).pathname;
      // A failed status read is a 500 (183d: a 503 or a timeout is a cold
      // start, which shows the waking panel; pages-wake.test.ts D1).
      if (path === '/v1/community')
        return api?.status
          ? json(200, api.status)
          : json(500, { code: 'internal' });
      if (path === '/v1/community/leaderboard')
        return api?.rows === null
          ? down()
          : json(200, { rows: api?.rows ?? boardRows });
      if (path === '/v1/community/friends')
        return api?.friends === null
          ? down()
          : json(200, api?.friends ?? fullFriends);
      return json(404, { code: 'not_found' });
    },
    () => renderDefault('./community/page'),
  );
}
const callsOf = (calls: Call[]) =>
  calls.map((c) => `${c.method} ${new URL(c.url).pathname}`).sort();

/** Every page state in a locale, as whole pages. */
async function everyState() {
  const out: { name: string; locale: Locale; html: string }[] = [];
  const states: [string, Api | null][] = [
    ['signed out', null],
    ['failed', { status: null }],
    ['locked', { status: lockedStatus }],
    ['invited', { status: invited }],
    ['invited reserved', { status: invitedReserved }],
    ['member', { status: member }],
    ['member empty friends', { status: member, friends: emptyFriends }],
    ['member failed friends', { status: member, friends: null }],
    ['member board failed', { status: member, rows: null }],
    ['member board empty', { status: member, rows: [] }],
    [
      'member long alias',
      {
        status: { joined: true, alias: longAlias },
        rows: [{ rank: 1, alias: longAlias, full_track_pct: 60 }],
      },
    ],
  ];
  for (const locale of locales) {
    for (const [name, api] of states)
      out.push({
        name,
        locale,
        html: (await renderPage(locale, api)).result,
      });
    setLocale(locale);
    out.push({
      name: 'loading',
      locale,
      html: await renderDefault('./community/loading'),
    });
  }
  return out;
}

// --- AC 25: copy -----------------------------------------------------------------

test('AC25: the new keys hold the spec text in both languages', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const want = added[locale];
    for (const key of topKeys)
      assert.equal(t[key], want[key], `${locale} ${key}`);
    assert.equal(
      t.friends.scopeNote,
      want.scopeNote,
      `${locale} friends.scopeNote`,
    );
  }
});

const keysOf = (value: unknown, prefix = ''): string[] =>
  value && typeof value === 'object'
    ? Object.entries(value).flatMap(([k, v]) => keysOf(v, `${prefix}${k}.`))
    : [prefix.slice(0, -1)];

test('AC25: both languages have the same keys; the new Arabic strings are Arabic', async () => {
  const en = await copy('en');
  const ar = await copy('ar');
  assert.deepEqual(keysOf(ar).sort(), keysOf(en).sort());
  for (const key of topKeys) {
    assert.match(ar[key] ?? '', /[\u0600-\u06FF]/, `ar ${key}`);
    assert.doesNotMatch(ar[key] ?? '', /[A-Za-z]/, `ar ${key}`);
  }
  assert.match(ar.friends.scopeNote ?? '', /[\u0600-\u06FF]/);
  assert.doesNotMatch(ar.friends.scopeNote ?? '', /[A-Za-z]/);
});

test('AC25: the new strings hold no number, XP, level, project, provider, PRD or feature code, and claim nothing official', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const values = [...topKeys.map((k) => t[k]), t.friends.scopeNote];
    for (const value of values) {
      assert.equal(typeof value, 'string', `${locale}: ${value}`);
      assert.doesNotMatch(
        value!,
        /[0-9٠-٩۰-۹]|XP|Level|Lv|project|مشروع|OAuth|Google|GitHub|PRD|F35|profile|ملف|official|Elzero|رسمي|الزيرو/i,
        `${locale}: ${value}`,
      );
    }
  }
});

const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const canon = (value: unknown): unknown =>
  value && typeof value === 'object'
    ? Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((k) => [k, canon((value as Record<string, unknown>)[k])]),
      )
    : value;

test('AC25: every existing key keeps its value (the copy change is additive only)', async () => {
  const { communityText } = await load('./community/community-text');
  const before = JSON.parse(JSON.stringify(communityText)) as Record<
    Locale,
    Copy
  >;
  for (const locale of locales) {
    for (const key of topKeys) delete before[locale][key];
    delete before[locale].friends.scopeNote;
    // Re-taken for #124: the showcase keys are additive too; the hash below
    // is unchanged.
    const added = before[locale] as unknown as Record<
      string,
      Record<string, string>
    >;
    for (const key of ['showcase', 'myShowcase', 'suspended'])
      delete added[key];
    for (const key of [
      'showcasePublished',
      'showcaseUnpublished',
      'showcaseReported',
    ])
      delete added.notices![key];
    for (const key of [
      'community_not_joined',
      'community_suspended',
      'showcase_not_eligible',
      'showcase_entry_not_found',
      'showcase_removed',
      'showcase_hidden',
      'showcase_on_hold',
    ])
      delete added.errors![key];
    // #123 Part B: the challenge copy is new too.
    const added123 = before[locale] as unknown as Record<string, unknown> & {
      notices: Record<string, string>;
      errors: Record<string, string>;
    };
    delete added123.challenges;
    for (const key of [
      'challengeSent',
      'challengeAccepted',
      'challengeDeclined',
      'challengeCancelled',
      'challengeLeft',
    ])
      delete added123.notices[key];
    for (const key of [
      'not_friends',
      'challenge_exists',
      'incoming_challenge_exists',
      'challenge_limit',
      'challenge_not_found',
    ])
      delete added123.errors[key];
  }
  // The canonical (sorted-key) JSON of communityText on abdy/85b (4eaabc5).
  assert.equal(
    sha(JSON.stringify(canon(before))),
    communityRestyle.communityText,
  );
});

// --- AC 1, AC 4, AC 5: page, header, signed out ------------------------------------

test('AC1: the page source keeps its reads, branches, actions and friends wiring', () => {
  const page = read('./community/page.tsx');
  assert.match(
    page,
    /Promise\.all\(\[\s*getPreferences\(\),\s*getSignedIn\(\),?\s*\]\)/,
  );
  const signedOut = page.search(/if \(!signedIn\)/);
  const reads = [...page.matchAll(/getCommunity\(/g)];
  assert.ok(signedOut >= 0, 'signed-out branch');
  assert.equal(reads.length, 1, 'one getCommunity() call');
  assert.ok(reads[0]!.index! > signedOut, 'the read comes after the branch');
  assert.match(page, /if \(!status\.ok \|\| !status\.data\)/);
  assert.match(
    page,
    /if \(!status\.data\.invitation_eligible && !status\.data\.joined\)/,
  );
  // Re-taken for #124: the showcase and the mine list join the members' reads.
  assert.match(
    page,
    // #123 Part B: the challenges read joins the same batch.
    /Promise\.all\(\[\s*getLeaderboard\(\),\s*status\.data\.joined \? getFriends\(\) : Promise\.resolve\(null\),\s*status\.data\.joined \? getFriendChallenges\(\) : Promise\.resolve\(null\),\s*status\.data\.joined \? getShowcase\(offset\) : Promise\.resolve\(null\),\s*status\.data\.joined \? getMyShowcase\(\) : Promise\.resolve\(null\),?\s*\]\)/,
  );
  for (const [key, action] of [
    ['join', 'joinAction'],
    ['alias', 'aliasAction'],
    ['withdraw', 'withdrawAction'],
    ['findMember', 'findMemberAction'],
    ['loadFriends', 'loadFriendsAction'],
    ['requestFriend', 'requestFriendAction'],
    ['acceptRequest', 'acceptRequestAction'],
    ['declineRequest', 'declineRequestAction'],
    ['cancelRequest', 'cancelRequestAction'],
    ['removeFriend', 'removeFriendAction'],
    ['block', 'blockAction'],
    ['unblock', 'unblockAction'],
    ['report', 'reportAction'],
    // #124
    ['publishShowcase', 'publishShowcaseAction'],
    ['unpublishShowcase', 'unpublishShowcaseAction'],
    ['reportShowcase', 'reportShowcaseAction'],
    // #123 Part B.
    ['loadChallenges', 'loadChallengesAction'],
    ['challenge', 'challengeAction'],
    ['acceptChallenge', 'acceptChallengeAction'],
    ['declineChallenge', 'declineChallengeAction'],
    ['cancelChallenge', 'cancelChallengeAction'],
  ])
    assert.match(page, new RegExp(`\\b${key}: ${action},`), key);
  assert.match(
    page,
    /friends=\{friends\?\.ok && friends\.data \? friends\.data : null\}/,
  );
  assert.match(page, /<PageContent page="community">/);
  assert.match(
    page,
    /<p className="hint community-attribution">\{t\.attribution\}<\/p>\s*<\/PageContent>/,
  );
  assert.match(page, /signInLink/);
  assert.match(
    page,
    /\/login\?next=%2Fcommunity|encodeURIComponent\('\/community'\)/,
  );
});

test('AC1: signed in, the page reads the status, then the leaderboard and (members only) the friends', async () => {
  const cases: [Api, string[]][] = [
    [
      { status: member },
      // Re-taken for #124: members also read the showcase and the mine list.
      [
        'GET /v1/community',
        // #123 Part B.
        'GET /v1/community/challenges',
        'GET /v1/community/friends',
        'GET /v1/community/leaderboard',
        'GET /v1/community/showcase',
        'GET /v1/community/showcase/mine',
      ],
    ],
    [
      { status: invited },
      ['GET /v1/community', 'GET /v1/community/leaderboard'],
    ],
    [{ status: lockedStatus }, ['GET /v1/community']],
    [{ status: null }, ['GET /v1/community']],
  ];
  for (const [api, want] of cases) {
    const { calls } = await renderPage('en', api);
    assert.deepEqual(callsOf(calls), want);
  }
});

test('AC4/AC5: signed out shows the header, a tonal block with the sign-in text and one filled pill link to /login, with no API call', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const { result: html, calls } = await renderPage(locale, null);
    assert.equal(calls.length, 0, `${locale}: no API call when signed out`);
    assert.equal((html.match(/<h1\b/gi) ?? []).length, 1, 'one h1');
    assert.ok(html.includes(pageTitle[locale]), `${locale}: page title`);
    const block = byClass(html, 'community-signed-out');
    assert.match(block, /^<div\b/i, 'the block is a <div>');
    assert.ok(textOf(block).includes(t.signIn), `${locale}: sign-in text`);
    const signIn = links(html).filter(
      (l) => l.href === '/login?next=%2Fcommunity',
    );
    assert.equal(signIn.length, 1, `${locale}: one sign-in link`);
    assert.equal(signIn[0]!.text, added[locale].signInLink);
    assert.match(signIn[0]!.cls, /(^|\s)community-action(\s|$)/);
    assert.match(signIn[0]!.cls, /(^|\s)community-action-primary(\s|$)/);
    assert.ok(
      block.includes('href="/login?next=%2Fcommunity"'),
      'link in the block',
    );
    assert.doesNotMatch(html, /<form|<input|<table|ui-card/i);
  }
});

// --- AC 6: loading ----------------------------------------------------------------

test('AC6: /community loading renders PageContent and a loading card with the status text, no spinner', async () => {
  for (const locale of locales) {
    setLocale(locale);
    const html = await renderDefault('./community/loading');
    assert.ok(hasClass(html, 'page-content'), `${locale}: PageContent`);
    assert.equal((html.match(/<h1\b/gi) ?? []).length, 1);
    assert.ok(html.includes(pageTitle[locale]), `${locale}: page title`);
    const card = byClass(html, 'community-loading');
    const tag = tagOf(card);
    assert.match(tag, /^<div\b/i, 'a <div>');
    assert.ok(classesOf(tag).includes('community-card'), 'a community-card');
    assert.match(
      card,
      new RegExp(
        `<p role="status">${escapeRe(added[locale].loading)}</p>`,
        'i',
      ),
    );
    assert.doesNotMatch(html, /<svg|ui-progress|spinner/i);
  }
  const source = read('./community/loading.tsx');
  assert.match(source, /<PageContent page="community">/);
  assert.match(source, /getPreferences\(\)/);
  assert.doesNotMatch(source, /animation|spinner|transition/i);
});

// --- AC 7: failed read --------------------------------------------------------------

test('AC7: a failed read shows exactly one warning banner and the attribution, nothing else', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const { result: html } = await renderPage(locale, { status: null });
    assert.equal((html.match(/ui-banner ui-tone-warning/g) ?? []).length, 1);
    assert.ok(textOf(html).includes(t.error), `${locale}: error text`);
    assert.ok(
      indexOfClass(html, 'community-attribution') >
        indexOfClass(html, 'ui-banner'),
      'the attribution follows the banner',
    );
    assert.doesNotMatch(
      html,
      /<form|<input|<table|ui-card|community-card|<a\b/i,
      locale,
    );
  }
});

// --- AC 8: locked -------------------------------------------------------------------

test('AC8: locked is a labelled locked card with a lock icon tile, lockedTitle, the locked text and an outlined pill link to /progress', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const { result: html } = await renderPage(locale, {
      status: lockedStatus,
    });
    const card = byClass(html, 'community-locked');
    const tag = tagOf(card);
    for (const name of ['community-card', 'ui-card'])
      assert.ok(classesOf(tag).includes(name), `${locale}: ${name}`);
    assert.equal(attr(tag, 'aria-label'), undefined, 'no aria-label');
    const h2 = h2ById(card, attr(tag, 'aria-labelledby'));
    assert.equal(textOf(h2.inner), added[locale].lockedTitle);
    const tile = byClass(card, 'community-icon-tile');
    assert.ok((await iconAt(tile, 'lock')) >= 0, 'lock icon in the tile');
    assert.ok(
      indexOfClass(card, 'community-icon-tile') < h2.at,
      'the tile precedes the h2',
    );
    assert.ok(allIconsHidden(card), 'icons hidden');
    const progress = links(card).filter((l) => l.href === '/progress');
    assert.equal(progress.length, 1, 'one link to /progress');
    assert.equal(progress[0]!.text, added[locale].progressLink);
    assert.match(progress[0]!.cls, /(^|\s)community-action(\s|$)/);
    assert.doesNotMatch(progress[0]!.cls, /community-action-primary/);
    assertOrder(
      textOf(card),
      [added[locale].lockedTitle, t.locked, added[locale].progressLink],
      locale,
    );
    assert.doesNotMatch(
      html,
      /<table|<progress|role="progressbar"|ui-progress|<form/i,
    );
    assert.ok(
      indexOfClass(html, 'community-attribution') >
        indexOfClass(html, 'community-locked'),
      'the attribution follows the card',
    );
  }
});

// --- AC 9, AC 11, AC 13, AC 21: member layout and banner ---------------------------

test('AC11/AC21: a member sees the messages, then the layout: banner, then columns with the leaderboard main and the Friends then pseudonym side', async () => {
  for (const locale of locales) {
    const html = await render(locale, member);
    const messages = byClass(html, 'community-messages');
    assert.equal(
      html.indexOf(messages),
      0,
      `${locale}: messages first in the view`,
    );
    assert.match(tagOf(messages), /\btabindex="-1"/i, 'messages focusable');
    assert.equal(textOf(messages), '', 'messages empty');
    const layout = nextTagAfter(html, messages, 0);
    assert.match(layout, /^<div\b/i, 'the layout is a <div>');
    assert.ok(
      classesOf(layout).includes('community-layout'),
      `${locale}: .community-layout follows the messages`,
    );
    const layoutEl = byClass(html, 'community-layout');
    const first = nextTagAfter(layoutEl, tagOf(layoutEl), 0);
    assert.ok(
      classesOf(first).includes('community-banner'),
      `${locale}: the banner is the layout's first child`,
    );
    const columns = byClass(layoutEl, 'community-columns');
    assert.match(columns, /^<div\b/i);
    const main = byClass(columns, 'community-main');
    const side = byClass(columns, 'community-side');
    assert.ok(columns.indexOf(main) < columns.indexOf(side), 'main first');
    assert.ok(hasClass(main, 'community-board'), 'leaderboard in main');
    assert.equal(hasClass(main, 'friends-card'), false);
    assert.ok(
      indexOfClass(side, 'friends-card') >= 0 &&
        indexOfClass(side, 'friends-card') <
          indexOfClass(side, 'community-pseudonym'),
      'Friends then pseudonym in the side column',
    );
    assert.ok(
      indexOfClass(layoutEl, 'community-banner') <
        indexOfClass(layoutEl, 'community-columns'),
      'banner before the columns',
    );
    assert.doesNotMatch(html, /habits-grid|habits-card/);
  }
});

test('AC9: the banner holds the user-icon head with the alias h2, identityHidden, the withdraw hint and then the withdraw button described by it', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const html = await render(locale, member);
    const banner = byClass(html, 'community-banner');
    const tag = tagOf(banner);
    for (const name of ['community-card', 'ui-card'])
      assert.ok(classesOf(tag).includes(name), `${locale}: ${name}`);
    const h2 = h2ById(banner, attr(tag, 'aria-labelledby'));
    assert.ok(textOf(h2.inner).startsWith(t.memberAs), `${locale}: memberAs`);
    assert.ok(
      h2.inner.includes(`<bdi dir="ltr">${me}</bdi>`),
      `${locale}: alias isolated LTR, no class`,
    );
    await assertHead(banner, 'user', h2, `${locale} banner`);
    const identity = banner.match(/<p\b[^>]*>([\s\S]*?)<\/p>/gi) ?? [];
    assert.ok(
      identity.some((p) => textOf(p) === added[locale].identityHidden),
      `${locale}: identityHidden paragraph`,
    );
    const hint = new RegExp(
      `<p\\b[^>]*\\sid="([^"]+)"[^>]*>${escapeRe(t.withdrawHint)}</p>`,
      'i',
    ).exec(banner);
    assert.ok(hint, `${locale}: the withdraw hint paragraph has an id`);
    const withdraw = buttons(banner).filter((b) =>
      /(^|\s)community-withdraw(\s|$)/.test(b.cls),
    );
    assert.equal(withdraw.length, 1, 'one withdraw button');
    assert.equal(withdraw[0]!.text, t.withdraw);
    assert.ok(
      (attr(withdraw[0]!.attrs, 'aria-describedby') ?? '')
        .split(/\s+/)
        .includes(hint[1]!),
      'the button is described by the hint',
    );
    assertOrder(
      banner,
      [
        '<h2',
        added[locale].identityHidden,
        t.withdrawHint,
        'community-withdraw',
      ],
      locale,
    );
    assert.doesNotMatch(banner, /<form|<input/i, 'the alias form moved out');
    assert.ok(allIconsHidden(banner));
  }
});

test('AC13: every card is the shared Card with community-card, and the community sources no longer use habits-*', async () => {
  const sources = readdirSync(new URL('./community/', import.meta.url))
    .filter((f) => /\.tsx?$/.test(f))
    .map((f) => read(`./community/${f}`))
    .join('\n');
  assert.doesNotMatch(sources, /habits-grid|habits-card/);
  for (const html of [
    await render('en', member),
    await render('en', invited),
    (await renderPage('en', { status: lockedStatus })).result,
  ]) {
    const cards = allByClass(html, 'ui-card');
    assert.ok(cards.length > 0);
    for (const card of cards) {
      const tag = tagOf(card);
      assert.ok(classesOf(tag).includes('community-card'), tag);
      // Each card is labelled by its own h2.
      h2ById(card, attr(tag, 'aria-labelledby'));
    }
  }
});

// --- AC 12, AC 20: invited -----------------------------------------------------------

test('AC12: an invited learner sees the layout with the invite card then the leaderboard, and no banner, side column or Friends card', async () => {
  for (const locale of locales) {
    const html = await render(locale, invited);
    const messages = byClass(html, 'community-messages');
    assert.equal(html.indexOf(messages), 0);
    const layout = nextTagAfter(html, messages, 0);
    assert.ok(classesOf(layout).includes('community-layout'), locale);
    const layoutEl = byClass(html, 'community-layout');
    const first = nextTagAfter(layoutEl, tagOf(layoutEl), 0);
    assert.ok(
      classesOf(first).includes('community-invite'),
      'the invite card first',
    );
    assert.ok(
      indexOfClass(layoutEl, 'community-invite') <
        indexOfClass(layoutEl, 'community-board'),
    );
    for (const name of [
      'community-banner',
      'community-side',
      'friends-card',
      'community-pseudonym',
    ])
      assert.equal(hasClass(html, name), false, `${locale}: no .${name}`);
  }
});

test('AC20: the invite card has a community icon tile before its h2, the body, the consent step and the disabled alias step, with a filled submit', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    for (const status of [invited, invitedReserved]) {
      const html = await render(locale, status);
      const card = byClass(html, 'community-invite');
      const tag = tagOf(card);
      for (const name of ['community-card', 'ui-card'])
        assert.ok(classesOf(tag).includes(name), `${locale}: ${name}`);
      const h2 = h2ById(card, attr(tag, 'aria-labelledby'));
      assert.equal(textOf(h2.inner), t.inviteTitle);
      const tile = byClass(card, 'community-icon-tile');
      assert.ok(
        (await iconAt(tile, 'community')) >= 0,
        'community icon in the tile',
      );
      assert.ok(indexOfClass(card, 'community-icon-tile') < h2.at);
      assert.ok(textOf(card).includes(t.inviteBody), 'invite body');
      if ('alias' in status)
        assert.ok(
          card.includes(`<bdi dir="ltr">${status.alias}</bdi>`),
          'reserved alias isolated',
        );
      const h3 = [...card.matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>/gi)].map((m) =>
        textOf(m[1]!),
      );
      assert.deepEqual(h3, [t.stepConsent, t.stepAlias]);
      const consent = byClass(card, 'community-consent');
      assert.match(consent, /^<label\b/i);
      const box = consent.match(/<input\b[^>]*>/i)?.[0] ?? '';
      assert.match(box, /type="checkbox"/i);
      assert.doesNotMatch(box, /\schecked\b/i, 'unticked');
      const step = byClass(card, 'community-step');
      assert.match(tagOf(step), /^<fieldset\b[^>]*\sdisabled\b/i);
      assert.match(step, /<legend\b[^>]*>\s*<h3\b/i, 'legend > h3');
      const submit = buttons(step).filter((b) =>
        /type="submit"/i.test(b.attrs),
      );
      assert.equal(submit.length, 1);
      assert.equal(submit[0]!.text, t.join);
      assert.match(submit[0]!.cls, /(^|\s)ui-button-filled(\s|$)/);
      assert.ok(allIconsHidden(card));
    }
  }
});

// --- AC 14-17: leaderboard -----------------------------------------------------------

test('AC14: the leaderboard card has an achievements-icon head with the h2 holding only the title, and the gate chip from communityConfig', async () => {
  const { communityConfig } = (await load('@elzero/shared')) as {
    communityConfig: { joinThresholdPct: number };
  };
  for (const locale of locales) {
    const t = await copy(locale);
    for (const status of [member, invited]) {
      const html = await render(locale, status);
      const card = byClass(html, 'community-board');
      const tag = tagOf(card);
      for (const name of ['community-card', 'ui-card'])
        assert.ok(classesOf(tag).includes(name), `${locale}: ${name}`);
      const h2 = h2ById(card, attr(tag, 'aria-labelledby'));
      assert.equal(h2.inner, t.board, 'the text is directly in the h2');
      await assertHead(card, 'achievements', h2, `${locale} board`);
      const head = byClass(card, 'community-card-head');
      const chip = byClass(head, 'community-chip');
      assert.match(chip, /^<span\b/i);
      assert.ok(head.indexOf(chip) > head.indexOf('</h2>'), 'chip after h2');
      const gate = pctOf(communityConfig.joinThresholdPct, locale);
      assert.match(
        chip,
        new RegExp(
          `^<span\\b[^>]*>\\s*${escapeRe(added[locale].gateFrom)}\\s*<bdi\\b[^>]*>${escapeRe(gate)}</bdi>\\s*${escapeRe(added[locale].gateTrack)}\\s*</span>$`,
        ),
        `${locale}: chip text`,
      );
    }
  }
  const view = read('./community/community-view.tsx');
  assert.match(
    view,
    /import \{[^}]*\bcommunityConfig\b[^}]*\} from '@elzero\/shared'/,
  );
  assert.match(view, /communityConfig\.joinThresholdPct/);
});

test('AC15: the table keeps three header columns in a bordered wrapper; rank and percent in <bdi>, aliases isolated LTR', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const html = await render(locale, member);
    const card = byClass(html, 'community-board');
    const id = attr(tagOf(card), 'aria-labelledby');
    const wrapEl = byClass(card, 'community-table-wrap');
    const table = wrapEl.match(/<table\b[^>]*>[\s\S]*<\/table>/i)?.[0] ?? '';
    assert.ok(table, 'a table inside .community-table-wrap');
    assert.equal(attr(tagOf(table), 'aria-labelledby'), id);
    const th = [...table.matchAll(/<th\b([^>]*)>([\s\S]*?)<\/th>/gi)];
    assert.equal(th.length, 3, 'three header cells');
    for (const m of th) assert.equal(attr(m[1]!, 'scope'), 'col');
    assert.deepEqual(
      th.map((m) => textOf(m[2]!)),
      [t.rank, t.alias, t.pct],
    );
    const body = table.slice(table.search(/<tbody\b/i));
    const trs = [...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)];
    assert.equal(trs.length, boardRows.length);
    trs.forEach((tr, i) => {
      const row = boardRows[i]!;
      const tds = [...tr[1]!.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(
        (m) => m[1]!.trim(),
      );
      assert.equal(tds.length, 3, 'three cells');
      assert.match(
        tds[0]!,
        new RegExp(
          `^<bdi\\b[^>]*>${escapeRe(rankOf(row.rank, locale))}</bdi>$`,
        ),
        `${locale}: rank ${row.rank}`,
      );
      assert.ok(
        tds[1]!.startsWith(`<bdi dir="ltr">${row.alias}</bdi>`),
        `${locale}: alias ${row.alias}`,
      );
      assert.match(
        tds[2]!,
        new RegExp(
          `^<bdi\\b[^>]*>${escapeRe(pctOf(row.full_track_pct, locale))}</bdi>$`,
        ),
        `${locale}: percent ${row.full_track_pct}`,
      );
    });
  }
});

test('AC15: a failed leaderboard says boardError and an empty one says empty, with no table', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    for (const [rows, text] of [
      [null, t.boardError],
      [[], t.empty],
    ] as const) {
      const card = byClass(
        await render(locale, member, rows as Row[] | null),
        'community-board',
      );
      assert.ok(textOf(card).includes(text), `${locale}: ${text}`);
      assert.doesNotMatch(card, /<table/i);
      assert.ok(hasClass(card, 'community-chip'), 'the chip stays');
    }
  }
});

test('AC16: only the joined learner\'s own row is marked, with a "You" chip after the alias', async () => {
  for (const locale of locales) {
    const html = await render(locale, member);
    const self = [...html.matchAll(/<tr\b[^>]*>/gi)].filter((m) =>
      classesOf(m[0]).includes('community-row-self'),
    );
    assert.equal(self.length, 1, `${locale}: one marked row`);
    const row = outer(html, self[0]!.index);
    assert.ok(row.includes(`<bdi dir="ltr">${me}</bdi>`), 'it is the own row');
    const you = allByClass(html, 'community-you');
    assert.equal(you.length, 1, 'one You chip');
    assert.match(you[0]!, /^<span\b/i);
    assert.equal(textOf(you[0]!), added[locale].you);
    assert.ok(
      row.indexOf(you[0]!) > row.indexOf(`<bdi dir="ltr">${me}</bdi>`),
      'the chip follows the alias',
    );
    const aliasCell = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)][1];
    assert.ok(
      aliasCell?.[1]!.includes(you[0]!),
      'the chip is in the alias cell',
    );
  }
  // Invited with a reserved alias that is on the board: never marked.
  for (const locale of locales) {
    for (const html of [
      await render(locale, invitedReserved),
      await render(locale, invited),
      await render(locale, { joined: true, alias: 'not_listed' }),
    ]) {
      assert.equal(hasClass(html, 'community-row-self'), false, locale);
      assert.equal(hasClass(html, 'community-you'), false, locale);
    }
  }
});

test('AC17: no Level or XP column, no # or Lv. prefix, no pagination', async () => {
  for (const locale of locales) {
    const card = byClass(await render(locale, member), 'community-board');
    assert.doesNotMatch(
      textOf(card),
      /Level|XP|Lv\.|#\s*[0-9٠-٩]|المستوى|نقاط الخبرة/,
    );
    assert.doesNotMatch(card, /<nav\b|aria-label="[^"]*(page|صفحة)/i);
  }
});

// --- AC 18: Friends card --------------------------------------------------------------

test('AC18: the Friends card is a community card with a community-icon head before its h2, which opens on its text', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const html = await render(locale, member);
    const card = byClass(html, 'friends-card');
    const tag = tagOf(card);
    for (const name of ['community-card', 'ui-card'])
      assert.ok(classesOf(tag).includes(name), `${locale}: ${name}`);
    assert.equal(classesOf(tag).includes('habits-card'), false);
    const h2 = h2ById(card, attr(tag, 'aria-labelledby'));
    assert.equal(h2.inner, t.friends.title);
    await assertHead(card, 'community', h2, `${locale} friends`);
  }
});

test('AC18: friend rows are li tiles; Accept is filled and every other row action is outlined, with text labels', async () => {
  for (const locale of locales) {
    const t = (await copy(locale)).friends;
    const html = await render(locale, member);
    const card = byClass(html, 'friends-card');
    const rowEls = allByClass(card, 'friends-row');
    assert.equal(rowEls.length, 4, 'incoming, outgoing, friend, blocked');
    for (const row of rowEls) assert.match(row, /^<li\b/i);
    const all = buttons(withoutDialogs(card));
    const find = (label: string, alias: string) => {
      const found = all.filter((b) => b.label === `${label} ${alias}`);
      assert.equal(found.length, 1, `${locale}: ${label} ${alias}`);
      assert.equal(found[0]!.text, label, 'text label');
      return found[0]!.cls;
    };
    assert.match(find(t.accept, 'asker_one'), /(^|\s)ui-button-filled(\s|$)/);
    for (const [label, alias] of [
      [t.decline, 'asker_one'],
      [t.block, 'asker_one'],
      [t.report, 'asker_one'],
      [t.cancel, 'waiting_one'],
      [t.remove, 'pal_one'],
      [t.block, 'pal_one'],
      [t.report, 'pal_one'],
      [t.unblock, 'muted_one'],
      [t.report, 'muted_one'],
    ])
      assert.match(
        find(label!, alias!),
        /(^|\s)ui-button-outlined(\s|$)/,
        `${locale}: ${label} ${alias} outlined`,
      );
    for (const b of all) assert.doesNotMatch(b.text, /✓|✔/);
  }
  // Add friend (the search result, shown after a search) is filled; the row
  // helper's default variant is outlined.
  const card = read('./community/friends-card.tsx');
  assert.match(
    card,
    /const button = \(\s*label: string,[\s\S]*?variant:[^=\n]*= 'outlined',?\s*\) =>/,
  );
  const add = card.slice(card.indexOf('t.addFriend'));
  assert.match(add.slice(0, add.indexOf('{relation ===')), /'filled'/);
});

test('AC18/AC26: the friend percent sits in a <bdi> inside .friends-pct', async () => {
  for (const locale of locales) {
    const card = byClass(await render(locale, member), 'friends-card');
    const pcts = allByClass(card, 'friends-pct');
    assert.equal(pcts.length, 3, 'incoming, outgoing and friend percents');
    for (const [p, value] of [
      [pcts[0]!, 55],
      [pcts[1]!, 80],
      [pcts[2]!, 66.7],
    ] as const)
      assert.match(
        p,
        new RegExp(`<bdi\\b[^>]*>${escapeRe(pctOf(value, locale))}</bdi>`),
        `${locale}: ${value}`,
      );
  }
});

test('AC18: the Friends card ends with a divider and the muted info-icon scope line', async () => {
  for (const locale of locales) {
    for (const friends of [fullFriends, emptyFriends]) {
      const card = withoutDialogs(
        byClass(
          await render(locale, member, boardRows, friends),
          'friends-card',
        ),
      );
      const divider = indexOfClass(card, 'community-divider');
      const scope = byClass(card, 'community-scope');
      assert.match(scope, /^<p\b/i);
      assert.equal(textOf(scope), added[locale].scopeNote);
      assert.ok((await iconAt(scope, 'info')) >= 0, 'info icon');
      assert.ok(allIconsHidden(scope));
      assert.ok(divider >= 0, 'a divider');
      assert.ok(divider < card.indexOf(scope), 'the divider precedes the line');
      assert.ok(
        indexOfClass(card, 'friends-blocked') < divider,
        'after the blocked list',
      );
    }
  }
});

test('AC18: a failed friends read still shows exactly one warning banner', async () => {
  for (const locale of locales) {
    const html = await render(locale, member, boardRows, null);
    assert.equal((html.match(/ui-banner ui-tone-warning/g) ?? []).length, 1);
    assert.ok(hasClass(html, 'friends-card'));
  }
});

// --- AC 19: pseudonym card ---------------------------------------------------------------

test('AC19: the pseudonym card has a user-icon head, the alias form and a tonal Change button; memberTitle is not shown', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const html = await render(locale, member);
    const card = byClass(html, 'community-pseudonym');
    const tag = tagOf(card);
    for (const name of ['community-card', 'ui-card'])
      assert.ok(classesOf(tag).includes(name), `${locale}: ${name}`);
    const h2 = h2ById(card, attr(tag, 'aria-labelledby'));
    assert.equal(textOf(h2.inner), added[locale].pseudonymTitle);
    await assertHead(card, 'user', h2, `${locale} pseudonym`);
    const input = card.match(/<input\b[^>]*>/i)?.[0] ?? '';
    assert.match(input, /\sid="[^"]*-alias"/i);
    assert.match(input, /\sdir="ltr"/i);
    assert.match(input, /\smaxlength="20"/i);
    const submit = buttons(card).filter((b) => /type="submit"/i.test(b.attrs));
    assert.equal(submit.length, 1);
    assert.equal(submit[0]!.text, t.change);
    assert.match(submit[0]!.cls, /(^|\s)ui-button-tonal(\s|$)/);
    assert.equal(textOf(html).includes(t.memberTitle), false, 'no memberTitle');
  }
});

// --- AC 2: behaviour kept (source) ---------------------------------------------------------

test('AC2: the views keep their props, run/act logic, focus effect and alias field contract', () => {
  const view = read('./community/community-view.tsx');
  assert.match(
    view,
    // #123 Part B adds challenges (no default: left out, no Challenges
    // section, so the #34 renders without it stay as they were).
    // Re-taken for #124: the showcase props follow challenges.
    /export function CommunityView\(\{\s*locale,\s*status,\s*rows,\s*actions,\s*friends = null,\s*challenges,\s*showcase,\s*showcaseOffset = 0,\s*myShowcase,?\s*\}/,
  );
  assert.match(
    view,
    /const run = \(action: Action, done: Notice, value\?: string\) =>/,
  );
  assert.match(view, /if \(!result\) router\.refresh\(\);/);
  assert.match(
    view,
    /if \(error \|\| notice\) messages\.current\?\.focus\(\);/,
  );
  assert.match(
    view,
    /<div className="community-messages" ref=\{messages\} tabIndex=\{-1\}>/,
  );
  assert.match(view, /run\(actions\.withdraw, 'left'\)/);
  assert.match(view, /run\(actions\.alias, 'aliasChanged', alias\)/);
  assert.match(view, /if \(consent\) run\(actions\.join, 'joined', alias\)/);
  assert.match(view, /disabled=\{pending \|\| !consent \|\| !alias\}/);
  assert.match(
    view,
    /<fieldset className="community-step" disabled=\{!consent\}>/,
  );
  for (const fact of [
    'maxLength={20}',
    'autoComplete="off"',
    'autoCapitalize="none"',
    'autoCorrect="off"',
    'spellCheck={false}',
    'aria-invalid={aliasError || undefined}',
  ])
    assert.ok(view.includes(fact), fact);
  assert.doesNotMatch(view, /ModalDialog|confirm\(/, 'no withdraw dialog');
  const card = read('./community/friends-card.tsx');
  assert.match(
    card,
    // #123 Part B adds challenges.
    /export function FriendsCard\(\{\s*locale,\s*friends,\s*challenges,\s*actions,\s*onOutcome,?\s*\}/,
  );
  for (const fact of [
    'const act = (',
    'const sendReport = (alias: string, chosen: ReportReason) =>',
    'aria-label={`${label} ${alias}`}',
    'aria-busy={busy || undefined}',
    '\\u2068${alias}\\u2069',
  ])
    assert.ok(card.includes(fact), fact);
});

// --- AC 28-30: every state -------------------------------------------------------------------

test('AC28: one h1, an h2 per card, no skipped heading level, every icon hidden, no positive tabindex', async () => {
  for (const { name, locale, html } of await everyState()) {
    const levels = headings(html);
    assert.equal(levels.filter((l) => l === 1).length, 1, `${locale} ${name}`);
    for (let i = 1; i < levels.length; i += 1)
      assert.ok(
        levels[i]! <= levels[i - 1]! + 1,
        `${locale} ${name}: ${levels}`,
      );
    assert.ok(allIconsHidden(html), `${locale} ${name}: icons hidden`);
    assert.doesNotMatch(html, /\btabindex="[1-9]/i, `${locale} ${name}`);
  }
  const h2s = (html: string) => headings(html).filter((l) => l === 2).length;
  // Re-taken for #124: a member page adds the showcase and the
  // your-projects cards.
  assert.equal(h2s((await renderPage('en', { status: member })).result), 6);
  assert.equal(h2s((await renderPage('en', { status: invited })).result), 2);
  assert.equal(
    h2s((await renderPage('en', { status: lockedStatus })).result),
    1,
  );
});

test('AC21/AC29: the attribution is last on every page state', async () => {
  for (const { name, locale, html } of await everyState()) {
    if (name === 'loading') continue;
    const t = await copy(locale);
    const note = byClass(html, 'community-attribution');
    assert.match(note, /^<p\b/i);
    assert.equal(textOf(note), t.attribution, `${locale} ${name}`);
    const after = html.slice(html.indexOf(note) + note.length);
    assert.match(after, /^(\s*<\/div>)*\s*$/, `${locale} ${name}: last`);
  }
});

test('AC29: no user id, uuid, email or @alias in any state; "You" only on the own row', async () => {
  for (const { name, locale, html } of await everyState()) {
    assert.doesNotMatch(
      html,
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
      `${locale} ${name}: uuid`,
    );
    assert.doesNotMatch(textOf(html), /@/, `${locale} ${name}: @ or email`);
    const you = countClass(html, 'community-you');
    assert.ok(you <= 1, `${locale} ${name}: at most one You`);
    if (you === 1) {
      const self = byClass(html, 'community-row-self');
      assert.ok(self.includes('community-you'), `${locale} ${name}`);
    }
  }
});

test('AC30: no state renders the Figma prototype text', async () => {
  const banned = [
    'PRD',
    '§22.3',
    'AC-22',
    'Before 50%',
    'After 50%',
    'Leaderboard & Project Showcase',
    'Project Showcase',
    'Share Project',
    'Reviewed & Passed',
    'Self-Reported',
    'Lv.',
    ' XP',
    'Level',
    'OAuth',
    'Hide Profile',
    '(Request & Accept)',
    'Incoming request',
    'F35',
    'ⓘ',
    '✓',
    '≥',
    '#1',
    '9 Days',
    '1,240',
    'معرض مشاريع',
    'نشر مشروع',
    'معتمد بعد المراجعة',
    'إقرار ذاتي',
    'بيانات Google/GitHub',
    'انسحاب وإخفاء ظهوري',
    'طلب وقبول',
  ];
  for (const { name, locale, html } of await everyState()) {
    const text = ` ${textOf(withoutDialogs(html))} ${[
      ...html.matchAll(/\saria-label="([^"]*)"/gi),
    ]
      .map((m) => m[1])
      .join(' ')}`;
    for (const word of banned)
      assert.equal(text.includes(word), false, `${locale} ${name}: ${word}`);
  }
});

// --- AC 26: bidi and isolation ------------------------------------------------------------------

const changedSources = [
  './community/page.tsx',
  './community/loading.tsx',
  './community/community-view.tsx',
  './community/friends-card.tsx',
  './community/community-text.ts',
  './community-restyle.test.ts',
];

test('AC26: no bidi or invisible character in the changed sources, this test or the 85c CSS section', () => {
  const hidden = /[\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/u;
  for (const path of changedSources) {
    const at = [...read(path)].findIndex((ch) => hidden.test(ch));
    assert.equal(at, -1, `${path}: hidden character at code point ${at}`);
  }
  const at = [...section85c().text].findIndex((ch) => hidden.test(ch));
  assert.equal(at, -1, `85c section: hidden character at code point ${at}`);
});

test('AC26: aliases stay in a classless <bdi dir="ltr">, numbers keep Intl without signDisplay', () => {
  for (const path of [
    './community/community-view.tsx',
    './community/friends-card.tsx',
  ]) {
    const src = read(path);
    assert.doesNotMatch(src, /signDisplay|toLocaleDateString|DateTimeFormat/);
    assert.doesNotMatch(src, /<bdi dir="ltr" className=/, path);
    assert.match(src, /<bdi dir="ltr">/, path);
    assert.match(src, /locale === 'ar' \? 'ar-EG' : 'en'/, path);
  }
});

// --- AC 31: boundaries ---------------------------------------------------------------------------

// Digests of files AC 2 and AC 31 keep unedited, as on abdy/85b (4eaabc5).
const unchanged: Record<string, string> = {
  // re-taken for #123 (friend challenges web) and #124
  './community/actions.ts': fileText['./community/actions.ts'],
  // re-taken for admin-unpublish and #123 web, then for #84c (planner web) and #124
  './api-client.ts': fileText['./api-client.ts'],
  './content.ts': fileText['./content.ts'],
  './page-content.tsx': fileText['./page-content.tsx'],
};

test('AC31: actions.ts, api-client.ts, content.ts and page-content.tsx are unchanged', () => {
  for (const [path, digest] of Object.entries(unchanged))
    assert.equal(sha(read(path)), digest, path);
});

test('AC31: actions.ts keeps its 13 actions plus the 5 #123 challenge actions, api-client gains only the 5 challenge functions, and no dependency is added', () => {
  const acts = read('./community/actions.ts');
  assert.deepEqual(
    [...acts.matchAll(/^export async function (\w+)/gm)]
      .map((m) => m[1])
      .sort(),
    [
      'acceptChallengeAction',
      'acceptRequestAction',
      'aliasAction',
      'blockAction',
      'cancelChallengeAction',
      'cancelRequestAction',
      'challengeAction',
      'declineChallengeAction',
      'declineRequestAction',
      'findMemberAction',
      'joinAction',
      'loadChallengesAction',
      'loadFriendsAction',
      // #124
      'publishShowcaseAction',
      'removeFriendAction',
      'reportAction',
      // #124
      'reportShowcaseAction',
      'requestFriendAction',
      'unblockAction',
      // #124
      'unpublishShowcaseAction',
      'withdrawAction',
    ],
  );
  const client = read('./api-client.ts');
  const from = client.indexOf('// Community (B033)');
  const to = client.indexOf('// In-app notifications', from);
  assert.ok(from >= 0 && to > from, 'the community section of api-client');
  assert.deepEqual(
    [
      ...client
        .slice(from, to)
        .matchAll(/^export (?:const|async function|function) (\w+)/gm),
    ]
      .map((m) => m[1])
      .sort(),
    [
      'acceptFriendChallenge',
      'answerFriendRequest',
      'blockMember',
      'cancelFriendChallenge',
      'cancelFriendRequest',
      'changeCommunityAlias',
      'declineFriendChallenge',
      'findCommunityMember',
      'getCommunity',
      'getFriendChallenges',
      'getFriends',
      'getLeaderboard',
      // #124
      'getMyShowcase',
      // #124
      'getShowcase',
      'joinCommunity',
      // #124
      'publishShowcase',
      'removeFriend',
      'reportMember',
      // #124
      'reportShowcaseEntry',
      'sendFriendChallenge',
      'sendFriendRequest',
      'unblockMember',
      // #124
      'unpublishShowcase',
      'withdrawCommunity',
    ],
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
    'sucrase',
  ]);
  assert.deepEqual(Object.keys(pkg.devDependencies).sort(), [
    '@types/react',
    '@types/react-dom',
    'react-router',
    'tsx',
  ]);
});

test('AC31: the changed sources log nothing, fetch nothing new, use no storage and import only the allowed modules', () => {
  for (const path of changedSources.filter(
    (p) => /\.tsx?$/.test(p) && !p.includes('restyle'),
  )) {
    const src = read(path);
    assert.doesNotMatch(
      src,
      /console\.|localStorage|sessionStorage|\bfetch\(/,
      path,
    );
    for (const m of src.matchAll(/from '([^']+)'/g))
      assert.match(
        m[1]!,
        // 183d: the page also imports the shared waking pieces.
        /^(@elzero\/(ui|shared)|react|next\/navigation|\.\.\/(api-client|page-content|server-preferences|supabase-server|preferences|api-reachability|server-waking|waking-copy)|\.\/[\w-]+)$/,
        `${path}: ${m[1]}`,
      );
  }
});

// --- AC 22-24, AC 27, AC 28: styles.css ----------------------------------------------------------

const header85c =
  '/* Community restyle (85c of #85), from the Figma Community frames.';
const header85b = '/* Certificate and verification restyle (#85b)';
const header86e = '/* Analytics restyle (86e of #86),';
const css = () => read('./styles.css');
const withoutComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '');
function section85c() {
  const all = css();
  const start = all.indexOf(header85c);
  assert.ok(start >= 0, `styles.css has a section "${header85c}"`);
  assert.equal(all.indexOf(header85c, start + 1), -1, 'only one 85c section');
  const end = all.indexOf(header86e, start);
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
        selectors: head.split(',').map((s) => s.trim().replace(/\s+/g, ' ')),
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
      value: m[2]!.trim().replace(/\s+/g, ' '),
    })),
  );
type Sel = string | RegExp;
const selMatch = (selectors: string[], sel: Sel) =>
  typeof sel === 'string'
    ? selectors.includes(sel)
    : selectors.some((s) => sel.test(s));
const base = (at: string) => at === '';
/** Width in px from a media query's max-width or min-width, if any. */
const mediaPx = (at: string, kind: 'max' | 'min') => {
  const m =
    kind === 'max'
      ? /max-width:\s*([\d.]+)(px|rem|em)|width\s*<=?\s*([\d.]+)(px|rem|em)/.exec(
          at,
        )
      : /min-width:\s*([\d.]+)(px|rem|em)|width\s*>=?\s*([\d.]+)(px|rem|em)/.exec(
          at,
        );
  if (!m) return null;
  const n = Number(m[1] ?? m[3]);
  return (m[2] ?? m[4]) === 'px' ? n : n * 16;
};
/** Applies at widths <= 920px: base, or a max-width query of at least 920px. */
const narrow = (at: string) =>
  at === '' || (/^@media/.test(at) && (mediaPx(at, 'max') ?? 0) >= 920);
/** The last declaration of any of `props` for `sel` (file order). */
function lastDecl(
  decls: Decl[],
  sel: Sel,
  props: string[],
  at: (at: string) => boolean = base,
) {
  return decls
    .filter(
      (d) => at(d.at) && selMatch(d.selectors, sel) && props.includes(d.prop),
    )
    .at(-1);
}
const last = (
  decls: Decl[],
  sel: Sel,
  prop: string,
  at: (at: string) => boolean = base,
) => lastDecl(decls, sel, [prop], at)?.value;
const px = (length: string | undefined) => {
  const m = /^([\d.]+)(rem|px)$/.exec(length ?? '');
  return m ? Number(m[1]) * (m[2] === 'rem' ? 16 : 1) : 0;
};
const radius = (value: string | undefined, ...ok: string[]) =>
  assert.ok(ok.includes(value ?? ''), `radius ${value} in ${ok}`);
/** Some rule for `sel` that applies at <= 920px has min-block-size >= 44px. */
const tall = (decls: Decl[], sel: Sel, minPx = 44) =>
  decls.some(
    (d) =>
      narrow(d.at) &&
      selMatch(d.selectors, sel) &&
      d.prop === 'min-block-size' &&
      px(d.value) >= minPx,
  );
const sectionDecls = () => declsOf(parse(section85c().rules));
const fileDecls = () => declsOf(parse(withoutComments(css())));
/** The last value of a border side, from `border`, the axis or the side. */
const borderSide = (
  decls: Decl[],
  sel: Sel,
  side: 'block-start' | 'block-end' | 'inline-start' | 'inline-end',
) => {
  const axis = side.startsWith('block') ? 'border-block' : 'border-inline';
  return lastDecl(decls, sel, ['border', axis, `border-${side}`])?.value;
};

const newClasses = [
  'community-card',
  'community-card-head',
  'community-banner',
  'community-withdraw',
  'community-layout',
  'community-columns',
  'community-main',
  'community-side',
  'community-board',
  'community-chip',
  'community-row-self',
  'community-you',
  'community-invite',
  'community-pseudonym',
  'community-locked',
  'community-icon-tile',
  'community-signed-out',
  'community-loading',
  'community-action',
  'community-action-primary',
  'community-divider',
  'community-scope',
];

test('AC22: one 85c section, last in styles.css, after the #85b section, with a header the #85b test does not see as a section', () => {
  const { all, start, text } = section85c();
  assert.ok(all.indexOf(header85b) >= 0 && all.indexOf(header85b) < start);
  assert.equal(
    /\n\/\* [^\n]*\(#\d+/.exec(text),
    null,
    'no numbered section header after the 85c header',
  );
  const headerLine = text.slice(0, text.indexOf('\n'));
  assert.doesNotMatch(headerLine, /\(#\d/, 'no "(#" + digit in the header');
  // The #85b AC22 check still finds no later section.
  const after85b = all.slice(all.indexOf(header85b) + header85b.length);
  assert.equal(
    /\n\/\* [^\n]*\(#(?!85b\b|128\b|83c\b|179\b)\d+/.exec(after85b),
    null,
  );
});

test('AC22: the 85c section styles every new class (and only it does), overrides the table, consent and friends rows, and has no habits- selector', () => {
  const { all, start, rules } = section85c();
  for (const name of newClasses)
    assert.match(rules, new RegExp(`\\.${escapeRe(name)}(?![\\w-])`), name);
  const before = withoutComments(all.slice(0, start));
  for (const name of newClasses)
    assert.doesNotMatch(
      before,
      new RegExp(`\\.${escapeRe(name)}(?![\\w-])`),
      `${name} is styled only in the 85c section`,
    );
  // The overrides AC 15, AC 18 and AC 20 need (a .community-step override is
  // allowed there too, but not required).
  for (const name of ['.community-table', '.community-consent', '.friends-row'])
    assert.match(rules, new RegExp(`${escapeRe(name)}(?![\\w-])`), name);
  assert.doesNotMatch(rules, /habits-/);
});

test('AC22: every community-* class the community TSX uses has a CSS rule', () => {
  const all = withoutComments(css());
  const sources = readdirSync(new URL('./community/', import.meta.url))
    .filter((f) => /\.tsx$/.test(f))
    .map((f) => read(`./community/${f}`))
    .join('\n');
  const used = new Set(
    [...sources.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\})/g)].flatMap(
      (m) => (m[1] ?? m[2] ?? '').split(/\s+/),
    ),
  );
  const community = [...used].filter((c) => /^community-[\w-]+$/.test(c));
  assert.ok(community.length > 0);
  for (const name of community)
    assert.match(all, new RegExp(`\\.${escapeRe(name)}(?![\\w-])`), name);
});

// Lines outside the #34 community and friends rules are unchanged; inside
// them, declarations may only be removed (AC 22), never added or changed.
const regionStart =
  ".notifications-card [aria-busy='true'] {\n  cursor: progress;\n}\n";
const regionEnd = '/* Companion mascot (F41)';
// Digests on abdy/85b (4eaabc5): the file up to the region, the rest of the
// file from the region's end (trimmed), and each region declaration.
const prefixDigest = communityRestyle.stylesPrefix;
const suffixDigest = communityRestyle.stylesSuffix;
const regionDecls = new Set(
  `01d904fd9c 0240b4d42c 038b7dbd4c 05abb3752f 073d9b50e4 0c70bae1da 0ebdd19544
0fcf34b270 11d023033f 1243aa7841 12a938862d 13f76581ea 14831af497 148ada5c12
15640c4c92 169798dcfa 16d7926cc8 17a25868ba 19821ab0f4 1ca43768d2 1fcb6f86fb
2258b227bf 26c83e3d37 295dc076fb 29f25aad80 2a4e11ab25 2bc75b2b7c 2cc192d87a
2fe57d49cc 321fa641e9 325918f802 3401aae598 38efeb5364 3c1c6114f3 41dc4864b1
474e9818e0 491963fd8d 4a02517758 4e0ead23f6 5b7e8a8eda 5bc2c0f6e3 5eb55b542f
5eb5ee475d 61ed4785da 6343c2ad10 689311f2b8 68a0aa9a6a 6c6d9b777c 6d807ae6bc
6ff18293f6 6ffdd4de44 70d7d0c333 719ff134f4 743c67c026 7c16925ffd 7fc2b2304e
80b9662ec1 80d6c9ed67 81986d7a59 86318e4279 8d42450079 8dc3b2e5f2 8e9c13730c
8fe122b50c 909056ad3f 9aa8cdb754 9c06303b2e a0266be92d a34d4053f3 a638df6c21
a7ebf45784 a88c23a4ba aafa5a99c9 aca6989958 b150d00b5c b48eed31f9 b5e5362fdf
b68c7d24ba b7018905ea b77e1d77a2 bc8c09b7c5 bf8088720f c5769bd3a6 c6448fee22
c6b199845d c86220d26d ccf74b7b7e ce9b15e26c cea0fe00cd db7a256b21 db86908550
dbab352130 dc48ebd1ec de44d4b810 e16d701903 e685871244 e8223678d1 e9864158d9
ee5245bb64 f220e1ca74 f60070c3b2 f66f5ef3b6 fb6546c52a fbc91af704 fd3bef2635
fea3b934d6`.split(/\s+/),
);

test('AC22: outside the 85c section, styles.css changes only by removing #34 community or friends declarations', () => {
  const { all, start } = section85c();
  const from = all.indexOf(regionStart);
  const to = all.indexOf(regionEnd);
  assert.ok(from >= 0 && to > from, 'the #34 region anchors');
  assert.equal(sha(all.slice(0, from + regionStart.length)), prefixDigest);
  assert.equal(sha(all.slice(to, start).trimEnd()), suffixDigest);
  const region = parse(
    withoutComments(all.slice(from + regionStart.length, to)),
  );
  for (const r of region)
    for (const m of r.body.matchAll(/([a-z-]+)\s*:\s*([^;]+)/g)) {
      const key = sha(
        `${r.at}|${r.selectors.join(',')}|${m[1]}:${m[2]!.trim().replace(/\s+/g, ' ')}`,
      ).slice(0, 10);
      assert.ok(
        regionDecls.has(key),
        `new or changed in the #34 region: ${r.selectors.join(',')} { ${m[1]}: ${m[2]!.trim()} }`,
      );
    }
});

test('AC23: cards, heads, chips, icon tiles, pills and the signed-out block follow the Figma card language', () => {
  const d = sectionDecls();
  const card = '.community-card';
  assert.equal(last(d, card, 'box-sizing'), 'border-box');
  assert.equal(last(d, card, 'min-inline-size'), '0');
  assert.equal(last(d, card, 'display'), 'grid');
  assert.equal(last(d, card, 'gap'), '0.75rem');
  assert.equal(last(d, card, 'padding'), 'clamp(1rem, 3vw, 1.4rem)');
  assert.equal(last(d, card, 'border'), '1px solid var(--border)');
  radius(last(d, card, 'border-radius'), '1rem', '16px');
  assert.equal(last(d, card, 'background'), 'var(--surface)');
  assert.equal(last(d, card, 'box-shadow'), 'none');
  // h2, h3 and p margins 0, as habits-card gave.
  const rules = parse(section85c().rules);
  for (const tag of ['h2', 'h3', 'p'])
    assert.ok(
      rules.some(
        (r) =>
          r.at === '' &&
          r.selectors.join(',').includes('.community-card') &&
          new RegExp(`\\b${tag}\\b`).test(r.selectors.join(',')) &&
          /(^|[;{\s])margin(-block)?\s*:\s*0\s*(;|$)/.test(r.body),
      ),
      `.community-card ${tag} margin 0`,
    );
  const head = '.community-card-head';
  assert.equal(last(d, head, 'display'), 'flex');
  assert.equal(last(d, head, 'align-items'), 'center');
  assert.equal(last(d, head, 'gap'), '0.5rem');
  assert.equal(last(d, head, 'flex-wrap'), 'wrap');
  const icon = /^\.community-card-head (>\s*)?(svg|\.ui-icon)$/;
  assert.equal(last(d, icon, 'inline-size'), '1.125rem');
  assert.equal(last(d, icon, 'color'), 'var(--accent)');
  const h2 = /^\.community-card-head (>\s*)?h2$/;
  assert.equal(last(d, h2, 'font-size'), '1.05rem');
  assert.equal(last(d, h2, 'font-weight'), '700');
  assert.equal(last(d, h2, 'margin'), '0');
  const chip = '.community-chip';
  assert.equal(last(d, chip, 'margin-inline-start'), 'auto');
  radius(last(d, chip, 'border-radius'), '8px', '0.5rem');
  assert.equal(last(d, chip, 'background'), 'var(--surface-container-high)');
  assert.equal(last(d, chip, 'font-size'), '0.75rem');
  assert.equal(last(d, chip, 'font-weight'), '700');
  assert.equal(last(d, chip, 'color'), 'var(--muted)');
  const tile = '.community-icon-tile';
  assert.equal(last(d, tile, 'inline-size'), '3rem');
  assert.equal(last(d, tile, 'block-size'), '3rem');
  assert.equal(last(d, tile, 'background'), 'var(--accent-soft)');
  radius(last(d, tile, 'border-radius'), '50%', '9999px');
  const action = '.community-action';
  radius(last(d, action, 'border-radius'), '9999px');
  assert.equal(last(d, action, 'border'), '1px solid var(--outline)');
  const primary = /\.community-action-primary$/;
  assert.equal(last(d, primary, 'background'), 'var(--accent)');
  assert.equal(last(d, primary, 'color'), 'var(--surface)');
  const signedOut = '.community-signed-out';
  assert.equal(
    last(d, signedOut, 'background'),
    'var(--surface-container-low)',
  );
  radius(last(d, signedOut, 'border-radius'), '1rem', '16px');
  assert.match(
    d
      .filter((x) => selMatch(x.selectors, '.community-divider'))
      .map((x) => x.value)
      .join(';'),
    /var\(--border\)/,
    'divider uses --border',
  );
  const scope = '.community-scope';
  assert.equal(last(d, scope, 'font-size'), '0.75rem');
  assert.equal(last(d, scope, 'color'), 'var(--muted)');
});

test('AC10: the banner is accent-soft with --text, one wrapping row, and a danger-soft pill withdraw', () => {
  const d = sectionDecls();
  const banner = '.community-banner';
  assert.equal(last(d, banner, 'background'), 'var(--accent-soft)');
  radius(last(d, banner, 'border-radius'), '1rem', '16px');
  assert.ok(
    ['none', '0'].includes(last(d, banner, 'border') ?? ''),
    'no border',
  );
  assert.equal(last(d, banner, 'color'), 'var(--text)');
  const row = (at: string) => at === '' || (mediaPx(at, 'min') ?? 9999) <= 720;
  assert.equal(last(d, banner, 'display', row), 'flex');
  assert.equal(last(d, banner, 'flex-wrap', row), 'wrap');
  assert.equal(last(d, banner, 'justify-content', row), 'space-between');
  // All banner text is --text (the withdraw pill aside).
  for (const x of d.filter(
    (x) =>
      x.prop === 'color' &&
      x.selectors.some(
        (s) => s.includes('community-banner') && !s.includes('withdraw'),
      ),
  ))
    assert.equal(x.value, 'var(--text)', x.selectors.join(','));
  assert.equal(
    last(d, /community-banner[^,]*\bh2\b/, 'font-weight'),
    '700',
    'banner h2 bold',
  );
  assert.equal(
    last(d, /community-banner[^,]*\bp\b/, 'font-size'),
    '0.875rem',
    'banner lines',
  );
  const withdraw = /community-withdraw/;
  assert.equal(last(d, withdraw, 'background'), 'var(--danger-soft)');
  assert.equal(last(d, withdraw, 'color'), 'var(--danger)');
  assert.ok(['none', '0'].includes(last(d, withdraw, 'border') ?? ''));
  radius(last(d, withdraw, 'border-radius'), '9999px');
  assert.ok(
    d.some(
      (x) =>
        x.at === '' &&
        selMatch(x.selectors, withdraw) &&
        x.prop === 'min-block-size' &&
        px(x.value) >= 32,
    ),
    'withdraw >= 2rem at every width',
  );
  assert.ok(tall(d, withdraw), 'withdraw >= 2.75rem at <= 920px');
});

test('AC11: the columns are 65/35 from 1050px with a 1.25rem gap, one column below, and nothing reorders', () => {
  const d = sectionDecls();
  const wide = (at: string) =>
    /^@media/.test(at) && mediaPx(at, 'min') === 1050;
  assert.equal(
    last(d, '.community-columns', 'grid-template-columns', wide)?.replace(
      /\s+/g,
      ' ',
    ),
    'minmax(0, 65fr) minmax(0, 35fr)',
  );
  assert.equal(
    last(d, '.community-columns', 'gap', (at) => at === '' || wide(at)),
    '1.25rem',
  );
  assert.equal(
    last(d, '.community-columns', 'display', (at) => at === '' || wide(at)),
    'grid',
  );
  const twoColumnsBelow = d.some(
    (x) =>
      selMatch(x.selectors, /community-columns/) &&
      x.prop === 'grid-template-columns' &&
      !wide(x.at) &&
      /fr.*fr/.test(x.value),
  );
  assert.equal(twoColumnsBelow, false, 'one column below 1050px');
});

test('AC15/AC16: the table wrapper, header and body cells, the own row and the You chip', () => {
  const d = fileDecls();
  const wrapSel = '.community-table-wrap';
  radius(last(d, wrapSel, 'border-radius'), '12px', '0.75rem');
  assert.equal(last(d, wrapSel, 'border'), '1px solid var(--border)');
  assert.equal(last(d, wrapSel, 'overflow-x'), 'auto');
  const th = /^\.community-table (thead )?(tr )?th$/;
  assert.equal(last(d, th, 'background'), 'var(--surface-container)');
  assert.equal(last(d, th, 'font-size'), '0.8rem');
  assert.equal(last(d, th, 'font-weight'), '700');
  assert.equal(last(d, th, 'color'), 'var(--muted)');
  const td = /^\.community-table (tbody )?(tr )?td$/;
  assert.equal(last(d, td, 'font-size'), '0.875rem');
  assert.equal(borderSide(d, td, 'block-end'), '1px solid var(--border)');
  const pad = (axis: 'block' | 'inline', at: (a: string) => boolean = base) => {
    const x = lastDecl(d, td, ['padding', `padding-${axis}`], at);
    if (!x || x.prop !== 'padding') return x?.value;
    const parts = x.value.split(' ');
    return axis === 'block' ? parts[0] : (parts[1] ?? parts[0]);
  };
  assert.equal(pad('block'), '0.75rem');
  assert.equal(pad('inline'), '1rem');
  assert.equal(
    pad('inline', (at) => {
      const n = mediaPx(at, 'max');
      return n !== null && n >= 480 && n < 720;
    }),
    '0.5rem',
    'padding-inline 0.5rem at <= 480px',
  );
  assert.ok(
    d.some(
      (x) =>
        x.at === '' &&
        x.selectors.some((s) =>
          /community-table[^,]*:last-child[^,]*td/.test(s),
        ) &&
        ['border-block-end', 'border-block', 'border'].includes(x.prop) &&
        /^(0|none)$/.test(x.value),
    ),
    'no border on the last row',
  );
  const mono = /^\.community-table\b[^,]*\bbdi\b/;
  assert.match(last(d, mono, 'font-family') ?? '', /monospace/);
  assert.ok(
    last(d, mono, 'overflow-wrap') === 'anywhere' ||
      last(d, td, 'overflow-wrap') === 'anywhere',
    'aliases wrap anywhere',
  );
  const self = /community-row-self/;
  assert.ok(
    d.some(
      (x) =>
        selMatch(x.selectors, self) &&
        x.prop === 'background' &&
        x.value === 'var(--accent-soft)',
    ),
    'own row accent-soft',
  );
  assert.equal(last(d, self, 'font-weight'), '700');
  assert.equal(last(d, self, 'color'), 'var(--text)');
  const you = '.community-you';
  radius(last(d, you, 'border-radius'), '8px', '0.5rem');
  assert.equal(last(d, you, 'margin-inline-start'), '0.5rem');
  assert.equal(last(d, you, 'border'), '1px solid var(--accent)');
  assert.equal(last(d, you, 'color'), 'var(--text)');
  assert.equal(last(d, you, 'font-size'), '0.75rem');
  assert.equal(last(d, you, 'font-weight'), '700');
});

test('AC18: friend rows are bordered tiles; aliases mono and bold over a small muted percent', () => {
  const d = fileDecls();
  const row = '.friends-row';
  for (const side of [
    'block-start',
    'block-end',
    'inline-start',
    'inline-end',
  ] as const)
    assert.equal(
      borderSide(d, row, side),
      '1px solid var(--border)',
      `border ${side}`,
    );
  radius(last(d, row, 'border-radius'), '12px', '0.75rem');
  const pad = (axis: 'block' | 'inline') => {
    const x = lastDecl(d, row, ['padding', `padding-${axis}`]);
    if (!x || x.prop !== 'padding') return x?.value;
    const parts = x.value.split(' ');
    return axis === 'block' ? parts[0] : (parts[1] ?? parts[0]);
  };
  assert.equal(pad('block'), '0.625rem');
  assert.equal(pad('inline'), '0.75rem');
  assert.match(last(d, row, 'gap') ?? '', /^0\.5rem/);
  // The last tile keeps its bottom border.
  const lastChild = lastDecl(d, /^\.friends-row:last-child$/, [
    'border',
    'border-block',
    'border-block-end',
  ]);
  assert.ok(
    !lastChild || !/^(0|none)$/.test(lastChild.value),
    'the last row keeps its border',
  );
  const who = /^\.friends-who\b[^,]*\bbdi\b/;
  assert.match(last(d, who, 'font-family') ?? '', /monospace/);
  assert.ok(['700', 'bold'].includes(last(d, who, 'font-weight') ?? ''));
  assert.equal(last(d, '.friends-pct', 'font-size'), '0.75rem');
  assert.equal(last(d, '.friends-pct', 'color'), 'var(--muted)');
  assert.equal(last(d, '.friends-actions', 'flex-wrap'), 'wrap');
  assert.equal(
    last(d, /friends-search\b[^,]*(input|\.field)/, 'max-inline-size'),
    '28rem',
  );
});

test('AC20: the invite card is at most 42rem; steps read as a list; the checkbox and its label are large', () => {
  const d = sectionDecls();
  assert.equal(last(d, '.community-invite', 'max-inline-size'), '42rem');
  const h3 = /community-(invite|step|card)\b[^,]*\bh3\b/;
  assert.equal(last(d, h3, 'font-size'), '0.95rem');
  assert.equal(last(d, h3, 'font-weight'), '700');
  const box = /community-consent\b[^,]*input/;
  assert.ok(px(last(d, box, 'inline-size')) >= 20, 'checkbox inline-size');
  assert.ok(px(last(d, box, 'block-size')) >= 20, 'checkbox block-size');
  assert.ok(tall(d, /^\.community-consent$/), 'label row >= 2.75rem');
});

test('AC27/AC28: every button, pill link and input on the page is at least 44px tall at <= 920px, and the focus ring stays', () => {
  const d = fileDecls();
  assert.ok(tall(d, /\.community-action\b/), 'pill links');
  assert.ok(
    tall(d, /community-withdraw|community-(banner|card)[^,]*\.ui-button/),
    'withdraw',
  );
  assert.ok(
    tall(d, /(friends-[\w-]+|community-card)[^,]*\.ui-button/),
    'friend row buttons',
  );
  assert.ok(
    tall(d, /community-(invite|pseudonym|card|layout|step)[^,]*\.ui-button/),
    'join and change buttons',
  );
  assert.ok(
    tall(d, /(friends-search|community-card|community-pseudonym)[^,]*input/),
    'search and alias inputs',
  );
  assert.doesNotMatch(
    section85c().rules,
    /outline:\s*(none|0)\b/,
    'focus ring kept',
  );
  assert.equal(
    last(d, 'button:focus-visible', 'outline'),
    '3px solid var(--focus)',
  );
  assert.equal(
    last(d, 'input:focus-visible', 'outline'),
    '3px solid var(--focus)',
  );
});

test('AC24: the 85c section uses logical properties, :root tokens, scale radii and no order, motion, opacity or new token', () => {
  const { all, rules: text } = section85c();
  const physical =
    /(?:^|[;{\s])(margin-(?:left|right|top|bottom)|padding-(?:left|right|top|bottom)|border-(?:left|right|top|bottom)(?:-[a-z]+)?|left|right|top|bottom|(?:min-|max-)?(?:width|height))\s*:/;
  for (const line of text.split('\n'))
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
      if (m[1] === 'border-radius')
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
            `radius ${part}`,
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
  assert.doesNotMatch(text, /(^|[;{\s])--[\w-]+\s*:/, 'no new token');
  const root = /(?:^|\n):root\s*\{([^}]*)\}/.exec(all)?.[1] ?? '';
  const used = new Set(
    [...text.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1]!),
  );
  assert.ok(used.size > 0, 'uses theme variables');
  for (const name of used)
    assert.match(root, new RegExp(`${name}\\s*:`), `${name} is in :root`);
});

test('AC24: every rule whose selector names a friend class stays logical and hex-free (the #34 AC20 check)', () => {
  const blocks = [
    ...section85c().rules.matchAll(/([^{}]+)\{([^{}]*)\}/g),
  ].filter(([, selector]) => /friend/.test(selector!));
  assert.ok(blocks.length > 0, 'the 85c section restyles the friends rows');
  for (const [, selector, body] of blocks) {
    assert.doesNotMatch(body!, /#[0-9a-f]{3,8}\b/i, `hex in ${selector}`);
    assert.doesNotMatch(
      body!,
      /(^|[\s;])(margin|padding|border)-(left|right)\s*:|(^|[\s;])(left|right)\s*:|text-align\s*:\s*(left|right)/,
      `physical property in ${selector}`,
    );
  }
});
