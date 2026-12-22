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
  challengeVersionFor,
  friendChallengeKeys,
  friendChallengesResponseSchema,
} from '@elzero/shared';

// #123 Part B: friend challenges on /community (spec .abdy/jobs/123/spec.md,
// "Part B: web"). Lead picks: no extra XP, a side-by-side view; every
// verified pass in the inviter's period counts; a "Challenges" section inside
// the Friends card, between Requests and Your friends, and a "Challenge"
// button on each friend row.
// Contract (beyond the spec text):
// - api-client.ts: getFriendChallenges, sendFriendChallenge(alias, key),
//   acceptFriendChallenge(id), declineFriendChallenge(id),
//   cancelFriendChallenge(id), in the Community section.
// - community/actions.ts: loadChallengesAction, challengeAction(alias, key),
//   acceptChallengeAction(id), declineChallengeAction(id),
//   cancelChallengeAction(id); the view's action keys are loadChallenges,
//   challenge, acceptChallenge, declineChallenge and cancelChallenge.
// - CommunityView and FriendsCard take `challenges`: the GET
//   /v1/community/challenges body, or null when that read failed; left out
//   (undefined), no Challenges section shows, so the #34 renders that pass no
//   challenges stay as they were.
// - community/challenges-section.tsx exports ChallengesSection({ locale,
//   challenges, busy, onAction }) (onAction(kind, row), kind accept, decline,
//   cancel or leave), ChallengePicker({ locale, alias, busy, onSubmit,
//   onCancel }) (onSubmit(key)) and challengeCopy(locale, key, kind, target)
//   giving { title, description }.
// - Copy: communityText[locale].challenges, five notices (challengeSent,
//   challengeAccepted, challengeDeclined, challengeCancelled, challengeLeft)
//   and an errors key for each new API code.
// - Item markup: li.friend-challenge-item inside
//   section.friends-section.friend-challenges, one .friend-challenge-side per
//   shown side (yours first), a <time> for the end.
// Interactive facts (dialog open, Esc, focus) are read from the source, as
// in community-friends.test.ts: there is no DOM library here.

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
    cls: attr(m[1]!, 'class') ?? '',
    label: attr(m[1]!, 'aria-label'),
    text: textOf(m[2]!),
  }));
const numbers = (locale: Locale) => (locale === 'ar' ? 'ar-EG' : 'en');
const n = (value: number, locale: Locale) =>
  new Intl.NumberFormat(numbers(locale)).format(value);

// --- Fixtures ----------------------------------------------------------------

const ids = {
  active: '55555555-5555-4555-8555-555555555555',
  received: '33333333-3333-4333-8333-333333333333',
  sent: '44444444-4444-4444-8444-444444444444',
  finished: '66666666-6666-4666-8666-666666666666',
};
const weekly = 'weekly_verified_passes';
const monthly = 'monthly_verified_passes';
const challengeBody = friendChallengesResponseSchema.parse({
  challenges: [
    {
      challenge_id: ids.active,
      role: 'sent',
      alias: 'pal_one',
      key: weekly,
      kind: 'weekly',
      version: 1,
      target: 2,
      period_end: '2026-12-26',
      ends_at: '2026-12-25T22:00:00.000Z',
      state: 'active',
      my_progress: 2,
      friend_progress: 1,
    },
    {
      challenge_id: ids.received,
      role: 'received',
      alias: 'pal_two',
      key: monthly,
      kind: 'monthly',
      version: 1,
      target: 6,
      period_end: '2027-01-01',
      ends_at: '2026-12-31T22:00:00.000Z',
      state: 'pending',
      my_progress: 3,
      friend_progress: null,
    },
    {
      challenge_id: ids.sent,
      role: 'sent',
      alias: 'pal_one',
      key: monthly,
      kind: 'monthly',
      version: 1,
      target: 6,
      period_end: '2027-01-01',
      ends_at: '2026-12-31T22:00:00.000Z',
      state: 'pending',
      my_progress: 0,
      friend_progress: null,
    },
    {
      challenge_id: ids.finished,
      role: 'received',
      alias: 'pal_three',
      key: weekly,
      kind: 'weekly',
      version: 1,
      target: 2,
      period_end: '2026-12-19',
      ends_at: '2026-12-18T22:00:00.000Z',
      state: 'finished',
      my_progress: 1,
      friend_progress: 2,
    },
  ],
});
const activeRow = challengeBody.challenges[0]!;
const friends = {
  friends: [
    {
      alias: 'pal_one',
      full_track_pct: 66.7,
      since: '2026-12-01T10:00:00.000Z',
    },
    {
      alias: 'pal_two',
      full_track_pct: 70,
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
const member = { joined: true, alias: 'me_member' };
const invited = { joined: false, invitation_eligible: true as const };

type Copy = Record<string, unknown> & {
  friends: Record<string, string>;
  challenges: Record<string, unknown> & {
    states: Record<string, string>;
  } & Record<string, string>;
  notices: Record<string, string>;
  errors: Record<string, string>;
};
async function copy(locale: Locale): Promise<Copy> {
  const { communityText } = await load('./community/community-text');
  const t = (communityText as Record<Locale, Copy>)[locale];
  assert.ok(t.challenges, `${locale}: communityText.challenges`);
  return t;
}
const str = (value: unknown) => {
  assert.equal(typeof value, 'string', `copy value ${String(value)}`);
  return value as string;
};

async function renderView(
  locale: Locale,
  challenges: unknown,
  friendLists: unknown = friends,
) {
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
      friends: friendLists,
      challenges,
    }),
  );
}
async function renderSection(
  locale: Locale,
  challenges: unknown,
  busy = false,
) {
  const Section = await exported<React.FC<Record<string, unknown>>>(
    './community/challenges-section',
    'ChallengesSection',
  );
  return wrap(
    createElement(Section, {
      locale,
      challenges,
      busy,
      onAction: () => undefined,
    }),
  );
}
const items = (html: string) => allByClass(html, 'friend-challenge-item');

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
const problem = (status: number, code: string) =>
  json(status, { code, message: 'x', requestId: 'req-1' });
const down = () => json(503, { code: 'unavailable' });
const pathOf = (call: Call) => new URL(call.url).pathname;
const callsOf = (calls: Call[]) =>
  calls.map((c) => `${c.method} ${pathOf(c)}`).sort();

type Api = { status: object; challenges?: unknown };
async function renderPage(locale: Locale, api: Api) {
  setLocale(locale);
  return withFetch(
    (call) => {
      const path = pathOf(call);
      if (path === '/v1/community') return json(200, api.status);
      if (path === '/v1/community/leaderboard') return json(200, { rows: [] });
      if (path === '/v1/community/friends') return json(200, friends);
      if (path === '/v1/community/challenges')
        return api.challenges === null
          ? down()
          : json(200, api.challenges ?? challengeBody);
      return json(404, { code: 'not_found' });
    },
    async () => {
      const mod = await load('./community/page');
      const element = await (mod.default as () => Promise<ReactNode>)();
      return wrap(await expand(element));
    },
  );
}

// --- B1: page ----------------------------------------------------------------

test('B1: the page reads the challenges in the same Promise.all as the leaderboard and friends, members only, and passes them to the view', () => {
  const page = read('./community/page.tsx');
  assert.match(
    page,
    // Re-taken for #124: the showcase and the mine list follow in the batch.
    /Promise\.all\(\[\s*getLeaderboard\(\),\s*status\.data\.joined \? getFriends\(\) : Promise\.resolve\(null\),\s*status\.data\.joined \? getFriendChallenges\(\) : Promise\.resolve\(null\),\s*status\.data\.joined \? getShowcase\(offset\) : Promise\.resolve\(null\),\s*status\.data\.joined \? getMyShowcase\(\) : Promise\.resolve\(null\),?\s*\]\)/,
  );
  assert.equal(
    [...page.matchAll(/getFriendChallenges\(\)/g)].length,
    1,
    'one challenges read',
  );
  assert.match(
    page,
    /challenges=\{\s*challenges\?\.ok && challenges\.data \? challenges\.data : null\s*\}/,
  );
});

test('B1: a member page calls the status, then friends, challenges and leaderboard; an invited learner makes no challenges call', async () => {
  const { calls } = await renderPage('en', { status: member });
  assert.deepEqual(callsOf(calls), [
    'GET /v1/community',
    'GET /v1/community/challenges',
    'GET /v1/community/friends',
    'GET /v1/community/leaderboard',
    // #124: members also read the showcase and the mine list.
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

test('B1: a failed challenges read shows one warning Banner inside the Challenges section only', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const { result: html } = await renderPage(locale, {
      status: member,
      challenges: null,
    });
    const section = byClass(html, 'friend-challenges');
    assert.equal(countClass(section, 'ui-banner'), 1, `${locale}: one banner`);
    assert.equal(countClass(section, 'ui-tone-warning'), 1, `${locale}`);
    assert.ok(
      textOf(section).includes(str(t.challenges.loadError)),
      `${locale}: load error text`,
    );
    assert.equal(items(section).length, 0, `${locale}: no items`);
    assert.equal(
      countClass(html, 'ui-banner'),
      1,
      `${locale}: no other banner on the page`,
    );
    // The friends lists still render.
    assert.ok(html.includes('pal_one') && html.includes('asker_one'));
  }
  const ok = (await renderPage('en', { status: member })).result;
  assert.equal(countClass(ok, 'ui-banner'), 0, 'no banner when the read works');
  assert.equal(items(byClass(ok, 'friend-challenges')).length, 4);
});

// --- B2: the Challenge button and the picker ---------------------------------

test('B2: each friend row (and only a friend row) gains a Challenge button labelled with the alias', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const html = await renderView(locale, challengeBody);
    const label = str(t.challenges.challenge);
    const found = buttons(html).filter((b) => b.text === label);
    assert.deepEqual(
      found.map((b) => b.label),
      [`${label} pal_one`, `${label} pal_two`],
      `${locale}: one per friend`,
    );
    const friendRows = allByClass(html, 'friends-row').filter(
      (row) => row.includes('pal_one') || row.includes('pal_two'),
    );
    assert.ok(friendRows.length >= 2);
    for (const row of allByClass(html, 'friends-row'))
      if (/asker_one|waiting_one|muted_one/.test(row))
        assert.ok(
          !buttons(row).some((b) => b.text === label),
          `${locale}: no Challenge button on a request or blocked row`,
        );
  }
});

test('B2: the picker is a form with a radio fieldset of every challenge key, the dashboard title and description, and the verified-only, no-extra-XP line', async () => {
  const Picker = await exported<React.FC<Record<string, unknown>>>(
    './community/challenges-section',
    'ChallengePicker',
  );
  const challengeCopy = await exported<
    (
      locale: Locale,
      key: string,
      kind: string,
      target: number,
    ) => { title: string; description: string | null }
  >('./community/challenges-section', 'challengeCopy');
  const { challengeTitle, challengeDescription } = (await load(
    './dashboard/dashboard-copy',
  )) as {
    challengeTitle: (locale: Locale, key: string) => string;
    challengeDescription: (
      locale: Locale,
      key: string,
      target: number,
    ) => string | null;
  };
  const today = new Date().toISOString().slice(0, 10);
  for (const locale of locales) {
    const t = await copy(locale);
    const html = wrap(
      createElement(Picker, {
        locale,
        alias: 'pal_one',
        busy: false,
        onSubmit: () => undefined,
        onCancel: () => undefined,
      }),
    );
    assert.match(html, /^<form\b/i, `${locale}: a form`);
    const fieldset = html.match(/<fieldset\b[\s\S]*?<\/fieldset>/i)?.[0] ?? '';
    assert.ok(fieldset, `${locale}: a fieldset`);
    assert.ok(
      /<legend\b[^>]*>[\s\S]*?<\/legend>/i.test(fieldset) &&
        textOf(fieldset.match(/<legend\b[\s\S]*?<\/legend>/i)![0]) ===
          str(t.challenges.pickLegend),
      `${locale}: legend`,
    );
    const radios = [...fieldset.matchAll(/<input\b([^>]*)>/gi)].map(
      (m) => m[1]!,
    );
    assert.equal(radios.length, friendChallengeKeys.length);
    assert.deepEqual(
      radios.map((r) => attr(r, 'value')),
      [...friendChallengeKeys],
    );
    for (const r of radios) {
      assert.equal(attr(r, 'type'), 'radio');
      assert.match(r, /\srequired=""/i);
    }
    assert.equal(new Set(radios.map((r) => attr(r, 'name'))).size, 1);
    const labels = [...fieldset.matchAll(/<label\b[\s\S]*?<\/label>/gi)].map(
      (m) => textOf(m[0]),
    );
    friendChallengeKeys.forEach((key, i) => {
      const seed = challengeVersionFor(key, today);
      assert.ok(seed, key);
      const name = challengeCopy(locale, key, seed.kind, seed.target);
      assert.ok(labels[i]!.includes(name.title), `${locale} ${key} title`);
      assert.ok(name.description, `${locale} ${key} has a description`);
      assert.ok(labels[i]!.includes(name.description), `${locale} ${key}`);
      // The dashboard's own copy wherever it knows the key.
      const known = challengeDescription(locale, key, seed.target);
      if (known) {
        assert.equal(name.title, challengeTitle(locale, key));
        assert.equal(name.description, known);
      }
    });
    assert.ok(
      textOf(html).includes(str(t.challenges.verifiedOnly)),
      `${locale}: verified-only line`,
    );
    const all = buttons(html);
    const submit = all.filter((b) => /type="submit"/i.test(b.attrs));
    assert.equal(submit.length, 1);
    assert.equal(submit[0]!.text, str(t.challenges.send));
    assert.match(submit[0]!.attrs, /\sdisabled=""/i, 'nothing chosen yet');
    assert.ok(
      all.some((b) => b.text === t.friends.cancel),
      'a cancel button',
    );
  }
});

test('B2: the copy for an unknown key or kind never shows the raw key, and the monthly title is not a weekly one', async () => {
  const challengeCopy = await exported<
    (
      locale: Locale,
      key: string,
      kind: string,
      target: number,
    ) => { title: string; description: string | null }
  >('./community/challenges-section', 'challengeCopy');
  for (const locale of locales) {
    const m = challengeCopy(locale, monthly, 'monthly', 6);
    assert.doesNotMatch(m.title, /week|أسبوع/i, `${locale}: monthly title`);
    assert.match(m.description ?? '', /month|شهر/i, `${locale}: per month`);
    assert.ok(m.description!.includes(n(6, locale)), `${locale}: target`);
    const odd = challengeCopy(locale, 'odd_key', 'weekly', 3);
    assert.doesNotMatch(`${odd.title} ${odd.description}`, /odd_key/);
  }
});

test('B2: the dialog goes through the one shared ModalDialog, sends alias and key only, and reports through the live outcome', () => {
  const card = read('./community/friends-card.tsx');
  assert.equal([...card.matchAll(/<ModalDialog\b/g)].length, 1);
  assert.match(card, /kind: 'challenge'/);
  assert.match(card, /<ChallengePicker\b/);
  assert.match(card, /actions\.challenge\(alias, key\)/);
  assert.match(card, /'challengeSent'/);
  const section = read('./community/challenges-section.tsx');
  assert.match(section, /onSubmit\(chosen\)|onSubmit\(key\)/);
  assert.doesNotMatch(section, /ModalDialog|<dialog/, 'no second dialog');
  // The outcome goes to the page's message region (focus moves there).
  const view = read('./community/community-view.tsx');
  assert.match(
    view,
    /if \(error \|\| notice\) messages\.current\?\.focus\(\);/,
  );
});

test('B2: challengeAction posts only the lower-cased alias and the key; anything else is refused before a request', async () => {
  const mod = await load('./community/actions');
  const challenge = mod.challengeAction as (
    alias: unknown,
    key: unknown,
  ) => Promise<string | null>;
  assert.equal(typeof challenge, 'function', 'challengeAction');
  const created = { challenge_id: ids.sent };
  const { result, calls } = await withFetch(
    () => json(201, created),
    () => challenge('Pal_One', weekly),
  );
  assert.equal(result, null);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.method, 'POST');
  assert.equal(pathOf(calls[0]!), '/v1/community/challenges');
  assert.deepEqual(JSON.parse(calls[0]!.body ?? 'null'), {
    alias: 'pal_one',
    key: weekly,
  });
  for (const [alias, key, want] of [
    ['x', weekly, 'member_not_found'],
    [42, weekly, 'member_not_found'],
    ['pal_one', 'unknown_key', 'failed'],
    ['pal_one', 7, 'failed'],
  ] as const) {
    const out = await withFetch(
      () => json(201, created),
      () => challenge(alias, key),
    );
    assert.equal(out.result, want, `${String(alias)} ${String(key)}`);
    assert.equal(out.calls.length, 0, 'no request');
  }
});

// --- B3: the items -----------------------------------------------------------

test('B3: each item shows the title, the alias in <bdi dir="ltr">, a state chip, your progress and the last day in a <time>', async () => {
  const challengeCopy = await exported<
    (
      locale: Locale,
      key: string,
      kind: string,
      target: number,
    ) => { title: string; description: string | null }
  >('./community/challenges-section', 'challengeCopy');
  for (const locale of locales) {
    const t = await copy(locale);
    const html = await renderSection(locale, challengeBody);
    const list = items(html);
    assert.equal(list.length, 4);
    challengeBody.challenges.forEach((row, i) => {
      const item = list[i]!;
      const text = textOf(item);
      const { title } = challengeCopy(locale, row.key, row.kind, row.target);
      assert.ok(text.includes(title), `${locale} ${row.state}: title`);
      assert.match(
        item,
        new RegExp(`<bdi dir="ltr">${escapeRe(row.alias)}</bdi>`),
        `${locale}: alias isolated`,
      );
      const chip = allByClass(item, 'ui-status-badge').map(textOf);
      assert.ok(
        chip.includes(str(t.challenges.states[row.state])),
        `${locale} ${row.state}: state chip`,
      );
      const sides = allByClass(item, 'friend-challenge-side');
      const yours = textOf(sides[0] ?? '');
      assert.ok(yours.startsWith(str(t.challenges.you)), `${locale}: You`);
      assert.ok(
        yours.includes(
          `${n(row.my_progress, locale)} / ${n(row.target, locale)}`,
        ),
        `${locale}: your numbers in ${numbers(locale)}`,
      );
      const time = item.match(/<time\b([^>]*)>([\s\S]*?)<\/time>/i);
      assert.ok(time, `${locale}: a <time>`);
      assert.equal(attr(time[1]!, 'datetime'), row.ends_at);
      const [y, mo, d] = row.period_end.split('-').map(Number);
      const lastDay = new Intl.DateTimeFormat(numbers(locale), {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        timeZone: 'UTC',
      }).format(new Date(Date.UTC(y!, mo! - 1, d! - 1)));
      assert.ok(
        textOf(time[2]!).includes(lastDay),
        `${locale}: last day ${lastDay} in ${textOf(time[2]!)}`,
      );
    });
  }
});

test('B3: active and finished items show the friend side with a progress bar each and a Completed chip per side at target; pending shows neither', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const list = items(await renderSection(locale, challengeBody));
    const completed = str(t.challenges.completed);
    for (const [i, row] of challengeBody.challenges.entries()) {
      const item = list[i]!;
      const sides = allByClass(item, 'friend-challenge-side');
      const bars = [...item.matchAll(/<div\b([^>]*)role="progressbar"/gi)];
      if (row.state === 'pending') {
        assert.equal(sides.length, 1, `${locale}: only your side`);
        assert.equal(bars.length, 0, `${locale}: no bar while pending`);
        continue;
      }
      assert.equal(sides.length, 2, `${locale} ${row.state}: two sides`);
      const friend = sides[1]!;
      assert.match(friend, new RegExp(`<bdi dir="ltr">${row.alias}</bdi>`));
      assert.ok(
        textOf(friend).includes(
          `${n(row.friend_progress!, locale)} / ${n(row.target, locale)}`,
        ),
        `${locale}: friend numbers`,
      );
      assert.equal(bars.length, 2, `${locale}: a bar per side`);
      const values = [...item.matchAll(/aria-valuenow="(\d+)"/g)].map((m) =>
        Number(m[1]),
      );
      assert.deepEqual(values, [
        Math.round(Math.min(100, (row.my_progress * 100) / row.target)),
        Math.round(Math.min(100, (row.friend_progress! * 100) / row.target)),
      ]);
      [row.my_progress, row.friend_progress!].forEach((p, s) => {
        const chips = allByClass(sides[s]!, 'ui-status-badge').map(textOf);
        assert.equal(
          chips.includes(completed),
          p >= row.target,
          `${locale} ${row.state} side ${s}: Completed at target`,
        );
      });
    }
  }
});

test('B3: no winner wording anywhere in the challenge copy or markup', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const all = [
      JSON.stringify(t.challenges),
      textOf(await renderSection(locale, challengeBody)),
    ].join(' ');
    assert.doesNotMatch(
      all,
      /\bwin|winner|winning|loser|\blost\b|\bbeat|ahead|leading|فائز|فاز|فوز|خاسر|خسر|متقدّم|متصدّر/i,
      locale,
    );
  }
});

// --- B4: actions by state ----------------------------------------------------

test('B4: received pending gets Accept (filled) and Decline, sent pending Cancel, active Leave, finished nothing; labels name the alias and the challenge', async () => {
  const challengeCopy = await exported<
    (
      locale: Locale,
      key: string,
      kind: string,
      target: number,
    ) => { title: string; description: string | null }
  >('./community/challenges-section', 'challengeCopy');
  for (const locale of locales) {
    const t = await copy(locale);
    const list = items(await renderSection(locale, challengeBody));
    const want: Record<string, string[]> = {
      [ids.active]: [str(t.challenges.leave)],
      [ids.received]: [str(t.challenges.accept), str(t.challenges.decline)],
      [ids.sent]: [str(t.challenges.cancel)],
      [ids.finished]: [],
    };
    challengeBody.challenges.forEach((row, i) => {
      const found = buttons(list[i]!);
      assert.deepEqual(
        found.map((b) => b.text),
        want[row.challenge_id],
        `${locale} ${row.state} ${row.role}`,
      );
      const { title } = challengeCopy(locale, row.key, row.kind, row.target);
      for (const b of found) {
        assert.ok(b.label?.startsWith(b.text), `${locale}: label ${b.label}`);
        assert.ok(b.label?.includes(row.alias), `${locale}: alias in label`);
        assert.ok(b.label?.includes(title), `${locale}: title in label`);
        assert.doesNotMatch(b.attrs, /\sdisabled=""|aria-busy/i, 'idle');
      }
      if (row.challenge_id === ids.received) {
        assert.match(found[0]!.cls, /(^|\s)ui-button-filled(\s|$)/);
        assert.doesNotMatch(found[1]!.cls, /(^|\s)ui-button-filled(\s|$)/);
      }
    });
    for (const b of buttons(await renderSection(locale, challengeBody, true))) {
      assert.match(b.attrs, /\sdisabled=""/i, `${locale}: busy disables`);
      assert.match(b.attrs, /\saria-busy="true"/i, `${locale}: aria-busy`);
    }
  }
});

test('B4: the card maps each action to its server action, Leave sits behind a short confirm dialog, and every action clears the last outcome first', () => {
  const card = read('./community/friends-card.tsx');
  for (const fact of [
    'actions.acceptChallenge(',
    'actions.declineChallenge(',
    'actions.cancelChallenge(',
    'actions.loadChallenges()',
    "kind: 'leave'",
    "'challengeAccepted'",
    "'challengeDeclined'",
    "'challengeCancelled'",
    "'challengeLeft'",
  ])
    assert.ok(card.includes(fact), fact);
  // Leave opens the dialog; the cancel call for it runs only from its confirm.
  const leave = card.indexOf("kind: 'leave'");
  assert.ok(leave >= 0);
  assert.match(card, /<ChallengesSection\b/);
  // act() keeps clearing the outcome before each action (34a).
  const act = card.slice(card.indexOf('const act = ('));
  assert.match(act.slice(0, 400), /onOutcome\(null, null, false\);/);
  const section = read('./community/challenges-section.tsx');
  assert.match(section, /onAction\('accept', row\)/);
  assert.match(section, /onAction\('decline', row\)/);
  assert.match(section, /onAction\('cancel', row\)/);
  assert.match(section, /onAction\('leave', row\)/);
});

test('B4: the four id actions call their routes; a non-uuid id is challenge_not_found with no request; a failed reload is null', async () => {
  const mod = await load('./community/actions');
  const cases: [string, string, string][] = [
    [
      'acceptChallengeAction',
      'POST',
      `/v1/community/challenges/${ids.received}/accept`,
    ],
    [
      'declineChallengeAction',
      'POST',
      `/v1/community/challenges/${ids.received}/decline`,
    ],
    [
      'cancelChallengeAction',
      'DELETE',
      `/v1/community/challenges/${ids.received}`,
    ],
  ];
  for (const [name, method, path] of cases) {
    const fn = mod[name] as (id: unknown) => Promise<string | null>;
    assert.equal(typeof fn, 'function', name);
    const ok = await withFetch(
      () => new Response(null, { status: 204 }),
      () => fn(ids.received),
    );
    assert.equal(ok.result, null, name);
    assert.deepEqual(
      ok.calls.map((c) => `${c.method} ${pathOf(c)}`),
      [`${method} ${path}`],
    );
    assert.equal(ok.calls[0]!.body, undefined, `${name}: no body`);
    for (const bad of ['nope', 42, null, `${ids.received}/x`]) {
      const out = await withFetch(
        () => new Response(null, { status: 204 }),
        () => fn(bad),
      );
      assert.equal(out.result, 'challenge_not_found', `${name} ${String(bad)}`);
      assert.equal(out.calls.length, 0);
    }
  }
  const loadChallenges = mod.loadChallengesAction as () => Promise<unknown>;
  assert.equal(typeof loadChallenges, 'function', 'loadChallengesAction');
  const fresh = await withFetch(() => json(200, challengeBody), loadChallenges);
  assert.deepEqual(fresh.result, challengeBody);
  assert.deepEqual(callsOf(fresh.calls), ['GET /v1/community/challenges']);
  assert.equal((await withFetch(down, loadChallenges)).result, null);
  // A body that breaks the contract is not shown.
  const broken = await withFetch(
    () => json(200, { challenges: [{ ...activeRow, user_id: 'x' }] }),
    loadChallenges,
  );
  assert.equal(broken.result, null);
});

// --- B5: empty state, errors, no ids -------------------------------------------

test('B5: the empty state says how to start a challenge', async () => {
  const en = await copy('en');
  assert.equal(
    en.challenges.empty,
    'No challenges yet. Challenge a friend from your friends list.',
  );
  for (const locale of locales) {
    const t = await copy(locale);
    const html = await renderSection(locale, { challenges: [] });
    assert.equal(items(html).length, 0);
    assert.ok(textOf(html).includes(str(t.challenges.empty)), locale);
    assert.equal(countClass(html, 'ui-banner'), 0, `${locale}: no banner`);
  }
});

const newCodes = [
  'not_friends',
  'challenge_exists',
  'incoming_challenge_exists',
  'challenge_limit',
  'challenge_not_found',
] as const;
test('B5: every new API error code has copy in both languages, and api-client passes each code through', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    for (const code of newCodes) {
      const value = str(t.errors[code]);
      if (locale === 'ar') assert.match(value, /[\u0600-\u06FF]/, code);
    }
    for (const notice of [
      'challengeSent',
      'challengeAccepted',
      'challengeDeclined',
      'challengeCancelled',
      'challengeLeft',
    ])
      str(t.notices[notice]);
  }
  const mod = await load('./community/actions');
  const challenge = mod.challengeAction as (
    a: unknown,
    k: unknown,
  ) => Promise<string | null>;
  const accept = mod.acceptChallengeAction as (
    id: unknown,
  ) => Promise<string | null>;
  for (const code of newCodes) {
    const status = code === 'challenge_not_found' ? 404 : 409;
    const run =
      code === 'challenge_not_found'
        ? () => accept(ids.received)
        : () => challenge('pal_one', weekly);
    const out = await withFetch(() => problem(status, code), run);
    assert.equal(out.result, code, code);
  }
  const limited = await withFetch(
    () => problem(429, 'rate_limited'),
    () => challenge('pal_one', weekly),
  );
  assert.equal(limited.result, 'rate_limited');
});

test('B5: no challenge id or user id appears in the markup', async () => {
  for (const locale of locales) {
    const html = await renderView(locale, challengeBody);
    assert.equal(items(html).length, 4, `${locale}: the items render`);
    for (const id of Object.values(ids))
      assert.equal(html.includes(id), false, `${locale}: ${id}`);
    assert.doesNotMatch(html, /user_id|challenger|challenged_id/i);
  }
});

// --- Placement (lead pick Q3) ------------------------------------------------

test('Q3: the Challenges section sits in the Friends card between Requests and Your friends, with an h3 and item h4 titles', async () => {
  for (const locale of locales) {
    const t = await copy(locale);
    const html = await renderView(locale, challengeBody);
    const card = byClass(html, 'friends-card');
    const section = byClass(card, 'friend-challenges');
    const h3s = [...card.matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>/gi)].map((m) =>
      textOf(m[1]!),
    );
    const at = h3s.indexOf(str(t.challenges.title));
    assert.ok(at > 0, `${locale}: a Challenges h3`);
    assert.equal(h3s[at - 1], t.friends.requestsTitle, `${locale}: after`);
    assert.equal(h3s[at + 1], t.friends.friendsTitle, `${locale}: before`);
    assert.match(section, /^<section\b[^>]*aria-labelledby="/i);
    assert.equal(
      [...section.matchAll(/<h4\b/gi)].length,
      items(section).length,
      `${locale}: an h4 per item`,
    );
    assert.doesNotMatch(section, /<h[56]\b/i);
  }
});

// --- B6: RTL, digits, CSS ----------------------------------------------------

test('B6: Arabic renders ar-EG digits and isolates every alias; the sources keep Intl formatting', async () => {
  const html = await renderSection('ar', challengeBody);
  assert.doesNotMatch(
    textOf(html).replace(/pal_\w+/g, ''),
    /[0-9]/,
    'no Western digit in Arabic',
  );
  assert.ok(textOf(html).includes('٢ / ٢'));
  const src = read('./community/challenges-section.tsx');
  assert.match(src, /locale === 'ar' \? 'ar-EG' : 'en'/);
  assert.doesNotMatch(src, /<bdi dir="ltr" className=/);
  assert.doesNotMatch(src, /signDisplay|toLocaleDateString/);
  assert.doesNotMatch(src, /dangerouslySetInnerHTML/);
});

const header = '/* Friend challenges (issue 123)';
function challengeCss() {
  const all = read('./styles.css');
  const start = all.indexOf(header);
  assert.ok(start >= 0, `styles.css has "${header}"`);
  assert.equal(all.indexOf(header, start + 1), -1, 'one section');
  return { all, start, text: all.slice(start) };
}
test('B6: one Friend challenges section, last in styles.css, after Assignments live, with no "(#" header the older tests would count', () => {
  const { all, start, text } = challengeCss();
  assert.ok(all.indexOf('/* Assignments live (issue 41)') < start);
  assert.equal(/\n\/\* [^\n]*\(#\d+/.exec(text), null);
  assert.doesNotMatch(text.slice(0, text.indexOf('\n')), /\(#\d/);
  // Nothing after it but its own rules and comments.
  assert.equal(
    /\n\/\* [A-Z][^\n]*\((?:issue|#)\s?\d+/.exec(text.slice(header.length)),
    null,
    'no later numbered section',
  );
});

test('B6: the section styles every friend-challenge class the TSX uses (and only it does), with M3 variables and logical properties only', () => {
  const { all, start, text } = challengeCss();
  const rules = text.replace(/\/\*[\s\S]*?\*\//g, '');
  const sources = readdirSync(new URL('./community/', import.meta.url))
    .filter((f) => /\.tsx$/.test(f))
    .map((f) => read(`./community/${f}`))
    .join('\n');
  const used = new Set(
    [
      ...sources.matchAll(
        /className=(?:"([^"]*)"|\{`([^`]*)`\}|\{'([^']*)'\})/g,
      ),
    ]
      .flatMap((m) => (m[1] ?? m[2] ?? m[3] ?? '').split(/\s+/))
      .filter((c) => /^friend-challenge[\w-]*$/.test(c)),
  );
  assert.ok(used.size >= 5, `classes used: ${[...used]}`);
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

test('B6: buttons are at least 44px at <= 920px and the picker radios keep a visible focus ring', () => {
  const { text } = challengeCss();
  const rules = text.replace(/\/\*[\s\S]*?\*\//g, '');
  const media = [
    ...rules.matchAll(
      /@media\s*\(max-width:\s*(\d+)px\)\s*\{([\s\S]*?\})\s*\}/g,
    ),
  ]
    .filter((m) => Number(m[1]) >= 920)
    .map((m) => m[2]!)
    .join('\n');
  assert.match(
    media,
    /\.friend-challenge[\w-]* \.ui-button[^{]*\{[^}]*min-block-size:\s*44px/,
    'a 44px rule at <= 920px',
  );
  assert.match(
    rules,
    /\.friend-challenge[\w-]* input:focus-visible[^{]*\{[^}]*outline:\s*3px solid var\(--focus\)/,
  );
});

test('B6: every challenge copy string is Arabic in Arabic, and both languages have the same challenge keys', async () => {
  const en = await copy('en');
  const ar = await copy('ar');
  const keysOf = (value: unknown, prefix = ''): string[] =>
    value && typeof value === 'object'
      ? Object.entries(value).flatMap(([k, v]) => keysOf(v, `${prefix}${k}.`))
      : [prefix.slice(0, -1)];
  assert.deepEqual(keysOf(ar.challenges).sort(), keysOf(en.challenges).sort());
  for (const key of keysOf(ar.challenges)) {
    const value = key
      .split('.')
      .reduce<unknown>(
        (v, k) => (v as Record<string, unknown>)[k],
        ar.challenges,
      );
    assert.match(str(value), /[\u0600-\u06FF]/, `ar ${key}`);
  }
  // The verified-only line says no extra XP is given, in both languages.
  assert.match(str(en.challenges.verifiedOnly), /verified/i);
  assert.match(str(en.challenges.verifiedOnly), /no extra XP/i);
  assert.match(str(ar.challenges.verifiedOnly), /الموثّقة|موثّق/);
});
