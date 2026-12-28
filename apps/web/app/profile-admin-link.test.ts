import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as React from 'react';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import {
  certificateMeResponseSchema,
  communityStatusSchema,
  progressResponseSchema,
  rewardsResponseSchema,
} from '@elzero/shared';

// #181: the profile page's link to the admin workspace, for admin accounts
// only. Spec: .abdy/jobs/181/spec.md. The page reads GET /v1/admin/me with
// the other reads; profile-copy.ts exports adminWorkspaceHref(me) and
// ProfileView takes the answer as an optional `admin` prop.

// --- Harness (as in profile-view.test.ts) ------------------------------------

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
const session: { value: string | null } = { value: 'session-value' };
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
    getSignedInIdentity: async () => null,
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
      set: (name: string, value: string) => {
        jar.set(name, value);
      },
    }),
    headers: async () => new Headers(),
  },
} as never;
const resetCookies = (locale: Locale) => {
  jar.clear();
  jar.set('elzero-locale', locale);
};

type Mod = Record<string, unknown>;
const load = (path: string) => import(path) as Promise<Mod>;
const DIR = './profile/';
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
    .replace(/\s+/g, ' ')
    .replace(/\s+([).,:،؛;…])/g, '$1')
    .trim();
const wrap = (element: ReactElement) =>
  clean(
    renderToStaticMarkup(
      createElement(
        AppRouterContext.Provider,
        { value: router as never },
        element,
      ),
    ),
  );
const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');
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
const byClass = (html: string, name: string) => {
  const at = html.search(
    new RegExp(
      `<[a-zA-Z][\\w-]*\\b[^>]*\\bclass="(?:[^"]*\\s)?${name}(?:\\s[^"]*)?"`,
    ),
  );
  assert.ok(at >= 0, `no .${name}`);
  return outer(html, at);
};
/** The direct child elements of `element` (its opening tag skipped). */
function children(element: string): string[] {
  const open = element.indexOf('>') + 1;
  const close = element.lastIndexOf('</');
  const inner = element.slice(open, close);
  const out: string[] = [];
  let at = 0;
  while (at < inner.length) {
    const next = inner.indexOf('<', at);
    if (next < 0) break;
    const child = outer(inner, next);
    out.push(child);
    at = next + child.length;
  }
  return out;
}
const links = (html: string) =>
  [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map((m) => ({
    attrs: m[1]!,
    href: m[1]!.match(/\bhref="([^"]*)"/)?.[1] ?? '',
    text: textOf(m[2]!),
  }));
const headings = (html: string) =>
  [...html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/g)].map(
    (m) => `h${m[1]} ${textOf(m[2]!)}`,
  );

// --- Fixtures ----------------------------------------------------------------

type Locale = 'en' | 'ar';
const locales = ['en', 'ar'] as const;
const ok = <T>(data: T) => ({ ok: true as const, data });
const failed = (error: string) => ({ ok: false as const, error });
type Roles = {
  admin: boolean;
  editor: boolean;
  publisher: boolean;
  reviewer: boolean;
  moderator: boolean;
};
const none: Roles = {
  admin: false,
  editor: false,
  publisher: false,
  reviewer: false,
  moderator: false,
};
const me = (over: Partial<Roles>) => ok({ roles: { ...none, ...over } });

const rewards = () =>
  ok(
    rewardsResponseSchema.parse({
      configVersion: 1,
      balance: 400,
      level: 5,
      nextLevelAt: 520,
      badges: [],
      ledger: [],
    }),
  );
const progress = () =>
  ok(
    progressResponseSchema.parse({
      version: { label: 'Front-End spring release' },
      completion: {
        core: null,
        full: {
          completed: 3,
          required: 10,
          percent: 30,
          lessons: { completed: 2, required: 6 },
          assignments: { completed: 1, required: 3 },
          quizzes: { completed: 0, required: 1 },
        },
      },
      weighted: {
        weightSource: 'default',
        core: null,
        full: { completedWeight: 3, requiredWeight: 10, percent: 30 },
      },
      stageUnlock: {
        total: 4,
        unlocked: 2,
        percent: 50,
        states: { completed: 1, available: 1, locked: 2, unknown: 0 },
      },
      evidence: {
        bySource: { selfReport: 12, githubUrl: 3 },
        byVerification: { unverified: 13, verified: 2 },
      },
      unclassifiedStageCount: 0,
    }),
  );
const community = () =>
  ok(communityStatusSchema.parse({ joined: true, alias: 'quiet-falcon' }));
const certificate = () =>
  ok(
    certificateMeResponseSchema.parse({
      state: 'locked',
      fullTrackPercent: 42,
    }),
  );

async function render(locale: Locale, admin?: unknown, omit = false) {
  const mod = await load(`${DIR}profile-view`);
  const View = mod.ProfileView as React.FC<Record<string, unknown>>;
  assert.equal(typeof View, 'function', 'ProfileView');
  const props: Record<string, unknown> = {
    locale,
    rewards: rewards(),
    progress: progress(),
    community: community(),
    certificate: certificate(),
    timeZone: null,
  };
  if (!omit) props.admin = admin;
  return wrap(createElement(View, props));
}

// The D6 copy, typed here from the spec.
const copy = {
  en: {
    adminTitle: 'Admin workspace',
    adminLead:
      'Your account holds the admin role. Each admin page checks it again.',
    adminOpen: 'Open the admin workspace',
    h1: 'Profile and skill evidence',
    identity: 'Your private profile',
    portfolio: 'Your projects',
    reviewed: 'Projects accepted after review',
    github: 'Assignment submissions',
    evidence: 'Verified evidence',
    visibility: 'What others can see',
  },
  ar: {
    adminTitle: 'مساحة الإدارة',
    adminLead: 'يحمل حسابك دور المسؤول، وتتحقق كل صفحة إدارة منه مرة أخرى.',
    adminOpen: 'افتح مساحة الإدارة',
    h1: 'الملف الشخصي وأدلة المهارات',
    identity: 'ملفك الخاص',
    portfolio: 'مشاريعك',
    reviewed: 'مشاريع مقبولة بعد المراجعة',
    github: 'تسليمات التكليفات',
    evidence: 'الأدلة الموثّقة',
    visibility: 'ما الذي يراه الآخرون',
  },
};

// --- AC 2: the helper ----------------------------------------------------------

type Href = (me: unknown) => '/admin' | '/admin/roles' | null;
async function helper(): Promise<Href> {
  const mod = await load(`${DIR}profile-copy`);
  assert.equal(typeof mod.adminWorkspaceHref, 'function', 'exported');
  return mod.adminWorkspaceHref as Href;
}

const staffOnly: Partial<Roles>[] = [
  {},
  { editor: true },
  { publisher: true },
  { reviewer: true },
  { moderator: true },
  { editor: true, publisher: true },
  { reviewer: true, moderator: true },
  { editor: true, reviewer: true },
  { editor: true, publisher: true, reviewer: true, moderator: true },
];
const nullCases: unknown[] = [
  undefined,
  failed('unauthenticated'),
  failed('forbidden'),
  failed('unavailable'),
  ...staffOnly.map(me),
];
const table: [Partial<Roles>, '/admin' | '/admin/roles'][] = [
  [{ admin: true }, '/admin/roles'],
  [{ admin: true, reviewer: true }, '/admin/roles'],
  [{ admin: true, moderator: true }, '/admin/roles'],
  [{ admin: true, reviewer: true, moderator: true }, '/admin/roles'],
  [{ admin: true, editor: true }, '/admin'],
  [{ admin: true, publisher: true }, '/admin'],
  [{ admin: true, editor: true, publisher: true }, '/admin'],
  [
    {
      admin: true,
      editor: true,
      publisher: true,
      reviewer: true,
      moderator: true,
    },
    '/admin',
  ],
];

test('AC2: adminWorkspaceHref gives no link without the admin role or on any failure', async () => {
  const href = await helper();
  for (const input of nullCases)
    assert.equal(href(input), null, JSON.stringify(input) ?? 'undefined');
});

test('AC2: adminWorkspaceHref opens Content with a content grant, else Roles', async () => {
  const href = await helper();
  for (const [roles, expected] of table) {
    const input = me(roles);
    const before = JSON.stringify(input);
    assert.equal(href(input), expected, JSON.stringify(roles));
    assert.equal(href(input), expected, 'same answer twice (pure)');
    assert.equal(JSON.stringify(input), before, 'input not changed');
  }
});

// --- AC 3, 6, 11: the card ------------------------------------------------------

const cardOf = (html: string) => {
  const at = html.indexOf('aria-labelledby="profile-admin-title"');
  assert.ok(at >= 0, 'admin card present');
  return outer(html, html.lastIndexOf('<', at));
};

test('AC3 and AC11: an admin gets one small card, first in the side column, in both languages', async () => {
  for (const locale of locales)
    for (const [roles, expected] of table) {
      const html = await render(locale, me(roles));
      const side = children(byClass(html, 'profile-side'));
      // A reviewer also gets the grading queue card, after the admin card.
      if (roles.reviewer)
        assert.match(
          side.splice(1, 1)[0]!,
          /aria-labelledby="profile-reviewer-title"/,
        );
      assert.equal(side.length, 3, `${locale}: admin, evidence, visibility`);
      const card = side[0]!;
      assert.equal(card, cardOf(html), 'the first side child is the card');
      assert.match(side[1]!, /aria-labelledby="profile-evidence-title"/);
      const open = card.slice(0, card.indexOf('>') + 1);
      assert.match(open, /^<section\b/);
      // Card's own classes, as on every profile card, plus profile-card alone.
      const classes = (open.match(/\bclass="([^"]*)"/)?.[1] ?? '').split(' ');
      assert.deepEqual(
        classes.filter((c) => c.startsWith('profile-')),
        ['profile-card'],
      );
      assert.deepEqual(
        classes.filter((c) => !c.startsWith('profile-')),
        (side[1]!.match(/\bclass="([^"]*)"/)?.[1] ?? '')
          .split(' ')
          .filter((c) => !c.startsWith('profile-')),
        'the same ui-card classes as the evidence card',
      );
      assert.ok(classes.includes('ui-card'));
      assert.doesNotMatch(card, /\bdir="/, 'no dir attribute in the card');
      const parts = children(card);
      assert.equal(parts.length, 3, 'head, lead, link');
      const [head, lead, link] = parts as [string, string, string];
      assert.match(head, /^<div class="profile-card-head">/);
      const headParts = children(head);
      assert.equal(headParts.length, 2);
      assert.match(headParts[0]!, /^<svg\b[^>]*aria-hidden="true"/);
      assert.equal(
        headParts[1],
        `<h2 id="profile-admin-title">${copy[locale].adminTitle}</h2>`,
      );
      assert.equal(
        lead,
        `<p class="profile-muted">${copy[locale].adminLead}</p>`,
      );
      assert.match(link, /^<a\b/);
      assert.equal(link.match(/\bclass="([^"]*)"/)?.[1], 'profile-action');
      assert.equal(link.match(/\bhref="([^"]*)"/)?.[1], expected);
      assert.equal(textOf(link), copy[locale].adminOpen);
      assert.doesNotMatch(
        link,
        /<svg\b|[\u2190-\u21FF\u2794-\u27BF\u2B05-\u2B07]/,
      );
      assert.doesNotMatch(
        card,
        /[\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/,
      );
    }
});

test('AC6: an admin render keeps the heading order, link order and accessible markup', async () => {
  for (const locale of locales) {
    const c = copy[locale];
    for (const [roles, expected] of table
      .slice(0, 1)
      .concat(table.slice(4, 5))) {
      const html = await render(locale, me(roles));
      assert.deepEqual(headings(html), [
        `h1 ${c.h1}`,
        `h2 ${c.identity}`,
        `h2 ${c.portfolio}`,
        `h3 ${c.reviewed}`,
        `h3 ${c.github}`,
        `h2 ${c.adminTitle}`,
        `h2 ${c.evidence}`,
        `h2 ${c.visibility}`,
      ]);
      assert.deepEqual(
        links(html).map((l) => l.href),
        [
          '/settings',
          expected,
          '/achievements',
          '/progress',
          '/community',
          '/certificate',
        ],
      );
      for (const svg of html.match(/<svg\b[^>]*>/g) ?? [])
        assert.match(svg, /aria-hidden="true"/, `${locale}: ${svg}`);
      for (const tab of html.matchAll(/tabindex="(-?\d+)"/gi))
        assert.ok(Number(tab[1]) <= 0, 'no positive tabindex');
      assert.doesNotMatch(html, /<button\b|<form\b|<input\b|<select\b/);
      assert.doesNotMatch(html, /role="alert"/);
    }
  }
});

// --- AC 4: no admin, no card ------------------------------------------------------

test('AC4: without the admin role, on any failure or with no prop, the render equals the plain one', async () => {
  for (const locale of locales) {
    const plain = await render(locale, undefined, true);
    const c = copy[locale];
    for (const input of nullCases) {
      const roles = (input as ReturnType<typeof me> | undefined)?.data?.roles;
      if (roles?.reviewer) continue; // the grading queue card, below
      const html = await render(locale, input);
      assert.equal(html, plain, `${locale}: ${JSON.stringify(input)}`);
    }
    const text = textOf(plain);
    for (const s of [c.adminTitle, c.adminLead, c.adminOpen])
      assert.ok(!text.includes(s), `${locale}: no "${s}"`);
    assert.doesNotMatch(plain, /href="\/admin/);
    assert.doesNotMatch(plain, /profile-admin-title/);
    assert.doesNotMatch(plain, /role="alert"/);
  }
});

test('a reviewer gets one card with the way to the grading queue, in both languages', async () => {
  const words = {
    en: ['Assignment reviews', 'Open the grading queue'],
    ar: ['مراجعة التكليفات', 'افتح قائمة المراجعة'],
  } as const;
  for (const locale of locales)
    for (const roles of staffOnly.filter((r) => r.reviewer)) {
      const html = await render(locale, me(roles));
      const side = children(byClass(html, 'profile-side'));
      assert.equal(side.length, 3, 'reviews, evidence, visibility');
      const [title, open] = words[locale];
      assert.ok(
        side[0]!.includes(`<h2 id="profile-reviewer-title">${title}</h2>`),
      );
      assert.deepEqual(
        links(side[0]!).map((l) => [l.href, l.text]),
        [['/admin/reviews', open]],
      );
      assert.doesNotMatch(html, /profile-admin-title/);
    }
});

// --- AC 5: copy ----------------------------------------------------------------

test('AC5: profileText holds the admin copy in both languages with equal keys', async () => {
  const profileText = (await load(`${DIR}profile-copy`)).profileText as Record<
    Locale,
    Record<string, unknown>
  >;
  assert.deepEqual(
    Object.keys(profileText.ar).sort(),
    Object.keys(profileText.en).sort(),
  );
  for (const locale of locales)
    for (const key of ['adminTitle', 'adminLead', 'adminOpen'] as const)
      assert.equal(
        profileText[locale][key],
        copy[locale][key],
        `${locale} ${key}`,
      );
});

test('AC5: an admin render has no bidi or hidden mark, emoji, banned name or Western digit in Arabic', async () => {
  for (const locale of locales) {
    const html = await render(locale, me({ admin: true, editor: true }));
    const text = textOf(cardOf(html));
    assert.doesNotMatch(html, /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/);
    assert.doesNotMatch(html, /[\u200B-\u200D\u2060-\u2065\uFEFF]/);
    assert.doesNotMatch(html, /\p{Extended_Pictographic}/u);
    for (const banned of ['Eslam', 'إسلام', '@', 'Admin console', 'Dashboard'])
      assert.ok(!text.includes(banned), `${locale}: "${banned}"`);
    if (locale === 'ar') assert.doesNotMatch(text, /\d/);
  }
});

// --- AC 1: the page ------------------------------------------------------------

type Call = { url: string; method: string };
const realFetch = globalThis.fetch;
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
async function runPage(roles: Roles | null, signedIn = true) {
  const calls: Call[] = [];
  globalThis.fetch = (async (url: string | URL, init: RequestInit = {}) => {
    const call = {
      url: String(url),
      method: (init.method ?? 'GET').toUpperCase(),
    };
    calls.push(call);
    const path = new URL(call.url).pathname;
    if (path === '/v1/admin/me')
      return roles
        ? json(200, { roles })
        : json(403, { code: 'forbidden', message: 'x', requestId: 'r' });
    return json(503, { code: 'unavailable', message: 'x', requestId: 'r' });
  }) as typeof fetch;
  process.env.NEXT_PUBLIC_API_URL = 'http://api.test';
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://supabase.test';
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'publishable-test';
  session.value = signedIn ? 'session-value' : null;
  try {
    const mod = await load(`${DIR}page`);
    const Page = mod.default as () => Promise<ReactElement>;
    return { html: wrap(await Page()), calls };
  } finally {
    globalThis.fetch = realFetch;
    session.value = 'session-value';
  }
}

test('AC1: the page source reads the admin roles with the others, after the sign-in check', () => {
  const page = read('./profile/page.tsx');
  const out = page.search(/return\s*<ProfileSignedOut\b/);
  assert.ok(out >= 0);
  assert.equal(page.split('getAdminMe(').length - 1, 1, 'getAdminMe( once');
  assert.ok(page.indexOf('getAdminMe(') > out, 'after the signed-out return');
  const all = [...page.matchAll(/Promise\.all\(\[([\s\S]*?)\]\)/g)];
  assert.equal(all.length, 2);
  assert.match(all[1]![1]!, /getAdminMe\(\)/, 'in the reads Promise.all');
  assert.match(page, /<ProfileView\b[\s\S]*\badmin=\{\w+\}/);
});

test('AC1: signed out, the page never asks for the admin roles', async () => {
  resetCookies('en');
  const { calls } = await runPage({ ...none, admin: true }, false);
  assert.equal(calls.length, 0);
});

test('AC1: signed in, the server answer of GET /v1/admin/me decides the link', async () => {
  for (const locale of locales) {
    resetCookies(locale);
    const admin = await runPage({ ...none, admin: true, publisher: true });
    assert.ok(
      admin.calls.some(
        (c) => c.method === 'GET' && new URL(c.url).pathname === '/v1/admin/me',
      ),
    );
    assert.equal(admin.calls.length, 6, 'five reads and the admin roles read');
    assert.equal(
      cardOf(admin.html).match(/<a\b[^>]*\bhref="([^"]*)"/)?.[1],
      '/admin',
    );
    const rolesOnly = await runPage({ ...none, admin: true });
    assert.match(cardOf(rolesOnly.html), /href="\/admin\/roles"/);
    for (const roles of [{ ...none, moderator: true, editor: true }, null]) {
      const { html } = await runPage(roles);
      assert.doesNotMatch(html, /profile-admin-title|href="\/admin/);
      assert.ok(!textOf(html).includes(copy[locale].adminTitle));
    }
  }
});

// --- AC 7: sources --------------------------------------------------------------

test('AC7: only page.tsx reads the admin roles; the view and copy import types only', () => {
  const view = read('./profile/profile-view.tsx');
  const copySource = read('./profile/profile-copy.ts');
  assert.ok(!view.includes('getAdminMe('), 'the view never calls getAdminMe');
  assert.ok(!copySource.includes('getAdminMe'), 'the copy never names it');
  for (const source of [view, copySource]) {
    assert.doesNotMatch(
      source,
      /import\s*\{[^}]*\}\s*from\s*'\.\.\/api-client'/,
    );
    assert.match(
      source,
      /import type \{[^}]*AdminRoleResult[^}]*\} from '\.\.\/api-client'/,
    );
  }
  assert.match(view, /icon: 'roadmap' \| 'check' \| 'lock' \| 'tune'/);
});
