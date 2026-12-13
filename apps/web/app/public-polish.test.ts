import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { PathnameContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';

// #89: visual polish of the public login and onboarding pages (follow-up to
// #79 / PR #87, whose copy the owner accepted). Contract (beyond the issue):
// - time-zone-label.ts exports utcOffset(zone, at) -> 'UTC+02:00' and
//   timeZoneLabel(zone, at) -> 'Africa/Cairo (UTC+02:00)', computed with Intl
//   for the instant `at`, so the offset follows daylight saving time. An
//   unknown zone yields its plain name.
// - The public header shows no "Sign in" link on /login itself.
// - The login privacy card is a short bold title plus a description.
// - The onboarding language options carry an ASCII RTL / LTR hint and their
//   own direction.
// Modules are loaded lazily, so each test fails on its own while missing.

// --- Harness -------------------------------------------------------------------

// Test harness only, as in admin-analytics.test.ts.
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
const state: { locale: Locale } = { locale: 'en' };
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
// Fixed preferences stand in for the cookies.
stub('./server-preferences.ts', {
  getPreferences: async () => ({
    locale: state.locale,
    theme: 'light',
    motion: 'full',
  }),
});

const load = (path: string) => import(path) as Promise<Record<string, unknown>>;
const router = new Proxy(
  {},
  { get: (_target, name) => (name === 'then' ? undefined : () => undefined) },
);
const withRouter = (element: React.ReactElement, pathname = '/') =>
  renderToStaticMarkup(
    createElement(
      AppRouterContext.Provider,
      { value: router as never },
      createElement(PathnameContext.Provider, { value: pathname }, element),
    ),
  );
async function component(path: string, name: string) {
  const loaded = (await load(path))[name];
  assert.equal(typeof loaded, 'function', name);
  return loaded as never;
}
const source = (path: string) => {
  const url = new URL(path, import.meta.url);
  return existsSync(url) ? readFileSync(url, 'utf8') : '';
};
const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replaceAll('&#x27;', "'")
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&')
    .replace(/\s+/g, ' ')
    .trim();
const rules = () =>
  [...source('./styles.css').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    selector: m[1].trim(),
    body: m[2],
  }));
const rulesFor = (selector: string) =>
  rules().filter((rule) =>
    rule.selector
      .split(',')
      .map((part) => part.trim())
      .includes(selector),
  );

// --- Item 3: header sign-in on /login --------------------------------------------

async function header(pathname: string, locale: Locale) {
  const Shell = await component('./shell', 'Shell');
  const html = withRouter(
    createElement(Shell, {
      locale,
      theme: 'light',
      motion: 'full',
      signedIn: false,
      children: createElement('p', null, 'page'),
    } as never),
    pathname,
  );
  const match = html.match(/<header[\s\S]*?<\/header>/);
  assert.ok(match, `${pathname}: a site header`);
  return match[0];
}

test('item 3: the public header hides its "Sign in" link on /login only', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const { content } = (await load('./content')) as {
      content: Record<Locale, { signIn: string }>;
    };
    const signIn = content[locale].signIn;
    const login = await header('/login', locale);
    assert.doesNotMatch(login, /href="\/login/, `${locale}: no link on /login`);
    assert.equal(plain(login).includes(signIn), false, `${locale}: /login`);
    for (const pathname of ['/', '/onboarding']) {
      const other = await header(pathname, locale);
      assert.match(other, /href="\/login"/, `${locale}: ${pathname}`);
    }
  }
});

test('item 3: a signed-out /login header renders no empty account area', async () => {
  // An empty .account still joins the .preferences flex row and adds a
  // trailing gap, so the theme and language buttons would sit off the edge.
  for (const locale of ['en', 'ar'] as const) {
    const login = await header('/login', locale);
    assert.doesNotMatch(
      login,
      /class="account"/,
      `${locale}: no account area on /login`,
    );
    for (const pathname of ['/', '/onboarding']) {
      const other = await header(pathname, locale);
      assert.match(
        other,
        /<div class="account"><a[^>]*href="\/login"/,
        `${locale}: ${pathname} keeps its account area`,
      );
    }
  }
});

// --- Items 1, 2: provider buttons ------------------------------------------------

test('items 1-2: provider buttons span the form column and centre icon and label', () => {
  const options = rulesFor('.sign-in-options');
  assert.ok(options.length > 0, 'a .sign-in-options rule');
  for (const rule of options)
    assert.doesNotMatch(
      rule.body,
      /max-(width|inline-size)\s*:\s*(?!none)/,
      'the provider list is not capped narrower than the form column',
    );
  const buttons = rulesFor('.provider-button').map((rule) => rule.body);
  assert.ok(
    buttons.some((body) => /(inline-size|width)\s*:\s*100%/.test(body)),
    'provider buttons are full width',
  );
  assert.ok(
    buttons.some((body) => /display\s*:\s*(inline-)?flex/.test(body)),
    'provider buttons lay out icon and label as flex items',
  );
  assert.ok(
    buttons.some((body) => /align-items\s*:\s*center/.test(body)),
    'the icon is vertically centred with the label',
  );
  assert.ok(
    buttons.some((body) => /justify-content\s*:\s*center/.test(body)),
    'icon and label stay centred in the wide button',
  );
});

// --- Item 4: privacy card ---------------------------------------------------------

async function loginPage(locale: Locale) {
  state.locale = locale;
  const Login = (await load('./login/page')).default as (props: {
    searchParams: Promise<Record<string, string>>;
  }) => Promise<React.ReactElement>;
  assert.equal(typeof Login, 'function', 'Login');
  return withRouter(
    await Login({ searchParams: Promise.resolve({}) }),
    '/login',
  );
}

test('item 4: the privacy card is a bold title plus the current honest description', async () => {
  const expected = {
    en: ['Private preferences', 'Your account preferences are private.'],
    ar: ['تفضيلات خاصة', 'تفضيلات حسابك خاصة بك.'],
  } as const;
  for (const locale of ['en', 'ar'] as const) {
    const html = await loginPage(locale);
    const card = html.match(
      /<div class="privacy-note"[\s\S]*?<\/div>\s*<\/div>/,
    );
    assert.ok(card, `${locale}: a privacy card`);
    const [title, description] = expected[locale];
    assert.match(
      card[0],
      new RegExp(`<strong class="privacy-title">${title}</strong>`),
      `${locale}: title`,
    );
    assert.match(
      card[0],
      new RegExp(`<p class="privacy-description">${description}</p>`),
      `${locale}: description`,
    );
    assert.match(card[0], /<img[^>]*alt=""/, `${locale}: decorative icon`);
  }
});

test('items 1-2: no dead provider span rule and no narrower local sign-in form', () => {
  assert.equal(
    rulesFor('.provider-button span').length,
    0,
    'the provider label has no span, so no rule targets one',
  );
  const local = rulesFor('.local-sign-in');
  assert.ok(local.length > 0, 'a .local-sign-in rule');
  for (const rule of local)
    assert.doesNotMatch(
      rule.body,
      /max-(width|inline-size)\s*:\s*(?!none)/,
      'the local sign-in form spans the column like the provider buttons',
    );
});

test('item 4: the privacy card icon sits level with the title', () => {
  const note = rulesFor('.privacy-note').map((rule) => rule.body);
  assert.ok(
    note.some((body) => /align-items\s*:\s*(flex-)?start/.test(body)),
    'icon is start-aligned with the title',
  );
  assert.equal(
    note.some((body) => /align-items\s*:\s*center/.test(body)),
    false,
    'icon is not centred on the whole card',
  );
});

test('item 1: the provider buttons put no text space between icon and label', async () => {
  const html = await loginPage('ar');
  for (const button of html.match(
    /<button class="provider-button"[\s\S]*?<\/button>/g,
  ) ?? [])
    assert.doesNotMatch(button, /\/>\s+\S/, 'the gap comes from CSS');
});

// --- Item 5: time zone offset -----------------------------------------------------

type Labels = {
  utcOffset: (zone: string, at: Date) => string;
  timeZoneLabel: (zone: string, at: Date) => string;
};
const labels = async () => (await load('./time-zone-label')) as Labels;

test('item 5: the time zone label shows the UTC offset at the given instant', async () => {
  const { timeZoneLabel, utcOffset } = await labels();
  const winter = new Date('2026-01-15T12:00:00Z');
  assert.equal(
    timeZoneLabel('Africa/Cairo', winter),
    'Africa/Cairo (UTC+02:00)',
  );
  assert.equal(utcOffset('UTC', winter), 'UTC+00:00');
  assert.equal(utcOffset('Asia/Kolkata', winter), 'UTC+05:30');
  assert.equal(utcOffset('Asia/Kathmandu', winter), 'UTC+05:45');
  assert.equal(utcOffset('America/St_Johns', winter), 'UTC-03:30');
  assert.equal(utcOffset('Pacific/Kiritimati', winter), 'UTC+14:00');
  assert.equal(utcOffset('Pacific/Pago_Pago', winter), 'UTC-11:00');
});

test('item 5: the offset follows daylight saving time, both hemispheres', async () => {
  const { utcOffset } = await labels();
  const winter = new Date('2026-01-15T12:00:00Z');
  const summer = new Date('2026-07-15T12:00:00Z');
  assert.equal(utcOffset('America/New_York', winter), 'UTC-05:00');
  assert.equal(utcOffset('America/New_York', summer), 'UTC-04:00');
  assert.equal(utcOffset('Europe/London', winter), 'UTC+00:00');
  assert.equal(utcOffset('Europe/London', summer), 'UTC+01:00');
  assert.equal(utcOffset('Australia/Sydney', winter), 'UTC+11:00');
  assert.equal(utcOffset('Australia/Sydney', summer), 'UTC+10:00');
  // The 2026 US switch is at 07:00 UTC on 8 March; the offset changes exactly there.
  assert.equal(
    utcOffset('America/New_York', new Date('2026-03-08T06:59:59Z')),
    'UTC-05:00',
  );
  assert.equal(
    utcOffset('America/New_York', new Date('2026-03-08T07:00:00Z')),
    'UTC-04:00',
  );
});

test('item 5: an unknown zone keeps its plain name', async () => {
  const { timeZoneLabel } = await labels();
  assert.equal(timeZoneLabel('Not/AZone', new Date()), 'Not/AZone');
});

test('item 5: the onboarding select labels the selected zone with its offset', () => {
  const form = source('./onboarding/onboarding-form.tsx');
  assert.match(form, /from '\.\.\/time-zone-label'/);
  assert.match(form, /timeZoneLabel\(/);
});

test('item 5: the server render shows the plain zone name, so hydration matches', async () => {
  const OnboardingForm = await component(
    './onboarding/onboarding-form',
    'OnboardingForm',
  );
  const { content } = (await load('./content')) as {
    content: Record<Locale, unknown>;
  };
  for (const locale of ['en', 'ar'] as const) {
    const html = withRouter(
      createElement(OnboardingForm, {
        t: content[locale],
        saved: {
          locale: null,
          theme: null,
          timeZone: 'Africa/Cairo',
          dailyMinutesGoal: null,
          dailyTasksGoal: null,
          onboardingCompletedAt: null,
        },
        locale,
        theme: 'light',
        timeZones: ['Africa/Cairo', 'Europe/London'],
      } as never),
      '/onboarding',
    );
    const option = html.match(
      /<option[^>]*value="Africa\/Cairo"[^>]*>([^<]*)<\/option>/,
    );
    assert.ok(option, `${locale}: a Cairo option`);
    assert.equal(
      option[1],
      'Africa/Cairo',
      `${locale}: no offset before mount`,
    );
    assert.doesNotMatch(html, /UTC[+-]/, `${locale}: no offset in SSR markup`);
  }
});

// --- Item 5: language direction hints --------------------------------------------

test('item 5: the language options carry an RTL / LTR hint in their own direction', async () => {
  const OnboardingForm = await component(
    './onboarding/onboarding-form',
    'OnboardingForm',
  );
  const { content } = (await load('./content')) as {
    content: Record<Locale, unknown>;
  };
  for (const locale of ['en', 'ar'] as const) {
    const html = withRouter(
      createElement(OnboardingForm, {
        t: content[locale],
        saved: {
          locale: null,
          theme: null,
          timeZone: 'Africa/Cairo',
          dailyMinutesGoal: null,
          dailyTasksGoal: null,
          onboardingCompletedAt: null,
        },
        locale,
        theme: 'light',
        timeZones: ['Africa/Cairo', 'Europe/London'],
      } as never),
      '/onboarding',
    );
    assert.match(
      html,
      /<span lang="ar" dir="rtl">العربية \(RTL\)<\/span>/,
      `${locale}: Arabic option`,
    );
    assert.match(
      html,
      /<span lang="en" dir="ltr">English \(LTR\)<\/span>/,
      `${locale}: English option`,
    );
  }
});

test('item 5: the new hints and labels use no raw bidi control characters', () => {
  for (const path of [
    './onboarding/onboarding-form.tsx',
    './time-zone-label.ts',
    './login/page.tsx',
  ])
    assert.doesNotMatch(
      source(path),
      /[\u061C\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/,
      path,
    );
});
