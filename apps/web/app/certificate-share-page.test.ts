import { after, test } from 'node:test';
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
import { isPublicRoute } from './shell-routes';

// #128 (36c) AC26, AC27: the public page /certificates/share/[code] and the
// per-visitor limit it shares with /certificates/verify/[code].
// Spec: .abdy/jobs/128/spec.md §7.2. The share card on /certificate is in
// certificate-share.test.ts.
// Contract (beyond the spec text):
// - The page's default export takes { params: Promise<{ code }> } like the
//   verify page, and generateMetadata may take the same props.
// - The page answers through viewSharedCertificate, so the API is stubbed at
//   fetch; next/headers gives the client address, and each test uses its own
//   address because the limit is one instance per process.
// - VerifyView takes the optional props `kind` ('verify' | 'share') and
//   `retryHref`.
// Modules are loaded lazily, by a computed path, so each test fails on its own
// while they are missing.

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
// A visitor who happens to be signed in: the share page must still send no
// token.
const sessionValue = 'session-value';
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
          data: { session: { access_token: sessionValue } },
        }),
        getUser: async () => ({ data: { user: null }, error: null }),
      },
    }),
    getSignedIn: async () => true,
    getSignedInUserId: async () => null,
  },
} as never;
// next/headers outside a request: the locale cookie and the client address.
const jar = new Map<string, string>();
const visitor = { address: '203.0.113.1' };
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
    headers: async () => new Headers({ 'x-forwarded-for': visitor.address }),
  },
} as never;
type Locale = 'en' | 'ar';
const locales: Locale[] = ['en', 'ar'];
const setLocale = (locale: Locale) => {
  jar.clear();
  jar.set('elzero-locale', locale);
};
let nextAddress = 10;
const newVisitor = () => {
  visitor.address = `198.51.100.${nextAddress++}`;
};

type Mod = Record<string, unknown>;
const load = (path: string) => import(path) as Promise<Mod>;
const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');
const sourceFacts = (src: string, re: RegExp, message = String(re)) =>
  assert.ok(re.test(src), message);
const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replaceAll('&#x27;', "'")
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&')
    .replace(/\s+/g, ' ');
const longDate = (iso: string, locale: Locale) =>
  new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en', {
    dateStyle: 'long',
    timeZone: 'UTC',
  }).format(new Date(iso));

const router = {
  back: () => undefined,
  forward: () => undefined,
  refresh: () => undefined,
  push: () => undefined,
  replace: () => undefined,
  prefetch: () => undefined,
};
const wrap = (element: ReactNode) =>
  renderToStaticMarkup(
    createElement(
      AppRouterContext.Provider,
      { value: router as never },
      element,
    ),
  ).replace(/<!-- -->/g, '');
// Awaits every async (server) component in the tree, as in
// certificate-restyle.test.ts.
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

// --- Fixtures and fetch stub ----------------------------------------------------

const sample = '0123456789abcdefghjkmnpqrstvwxyz';
const shareSample = 'abcdefghjkmnpqrstvwxyz01';
const issuedAt = '2026-12-10T09:30:00.000Z';
const revokedAt = '2026-12-11T10:00:00.000Z';
const active = { status: 'active', printedName: 'Eslam Bahaa', issuedAt };
const sharePage = './certificates/share/[code]/page';
const verifyPage = './certificates/verify/[code]/page';

type Call = { url: string; init: RequestInit };
const realFetch = globalThis.fetch;
after(() => {
  globalThis.fetch = realFetch;
});
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const problem = (code: string) => ({ code, message: 'x', requestId: 'r' });
async function withFetch<T>(
  respond: (call: Call) => Response | Promise<Response>,
  run: () => Promise<T>,
): Promise<{ result: T; calls: Call[] }> {
  const calls: Call[] = [];
  globalThis.fetch = (async (url: string | URL, init: RequestInit = {}) => {
    const call = { url: String(url), init };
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
async function renderSegment(path: string, segment: string) {
  const mod = await load(path);
  assert.equal(typeof mod.default, 'function', `${path} default export`);
  const element = await (mod.default as (p: unknown) => Promise<ReactNode>)({
    params: Promise.resolve({ code: segment }),
  });
  return wrap(await expand(element));
}
/** The share page for `segment`, with the API answering `respond`. */
const share = (
  segment: string,
  respond: (call: Call) => Response | Promise<Response> = () =>
    json(200, active),
) => withFetch(respond, () => renderSegment(sharePage, segment));
/** The redirect target of Next's redirect error; rethrows any other error. */
function redirectTarget(error: unknown) {
  const digest = (error as { digest?: unknown }).digest;
  if (typeof digest !== 'string') throw error;
  assert.match(digest, /^NEXT_REDIRECT;/);
  return digest.split(';')[2] ?? '';
}
/** The redirect target when rendering throws Next's redirect, else null. */
async function redirectOf(segment: string) {
  try {
    await share(segment);
    return null;
  } catch (error) {
    return redirectTarget(error);
  }
}
type Text = {
  unofficial: string;
  verify: Record<string, string>;
  share: Record<string, string>;
};
async function text(locale: Locale): Promise<Text> {
  const { certificateText } = await load('./certificate/certificate-text');
  return (certificateText as Record<Locale, Text>)[locale];
}

// --- AC26: routing ---------------------------------------------------------------

test('AC26: /certificates/share/ and its children are public routes; nothing else new is', () => {
  for (const path of [
    `/certificates/share/${shareSample}`,
    '/certificates/share/anything',
    '/certificates/share/',
  ])
    assert.equal(isPublicRoute(path), true, path);
  for (const path of [
    '/certificates/sharex',
    '/certificates/shared/x',
    '/certificate/share/x',
    '/certificates',
    '/certificate',
  ])
    assert.equal(isPublicRoute(path), false, path);
  for (const path of [
    '/',
    '/login',
    '/onboarding',
    '/certificates/verify',
    `/certificates/verify/${sample}`,
  ])
    assert.equal(isPublicRoute(path), true, path);
});

test('AC26: content.ts has a certificateShare page key in both languages', async () => {
  const { content } = (await load('./content')) as {
    content: Record<Locale, Record<string, string>>;
  };
  for (const locale of locales)
    for (const key of [
      'certificateShare',
      'certificateShareLabel',
      'certificateShareDescription',
    ]) {
      const value = content[locale][key];
      assert.ok(typeof value === 'string' && value.trim(), `${locale} ${key}`);
      if (locale === 'ar')
        assert.match(value, /[\u0600-\u06ff]/, `ar ${key} is Arabic`);
      assert.doesNotMatch(
        value,
        /(?<!un)official|accredit|seal|certified|(?<!غير )رسمي|معتمد|ختم/i,
        `${locale} ${key}`,
      );
    }
  sourceFacts(read('./content.ts'), /\|\s*'certificateShare'/, 'PageKey');
});

// --- AC26: metadata ----------------------------------------------------------------

test('AC26: the metadata is generic: title, noindex, no-referrer and preview text with no name, date, status, code, og:url or og:image', async () => {
  for (const locale of locales) {
    setLocale(locale);
    const t = await text(locale);
    const mod = await load(sharePage);
    assert.equal(
      typeof mod.generateMetadata,
      'function',
      'generateMetadata export',
    );
    const { result: meta, calls } = await withFetch(
      () => json(200, active),
      () =>
        (
          mod.generateMetadata as (
            p: unknown,
          ) => Promise<Record<string, unknown>>
        )({ params: Promise.resolve({ code: shareSample }) }),
    );
    assert.equal(calls.length, 0, `${locale}: metadata makes no lookup`);
    const title = `${t.share.metaTitle} | Elzero Learning Companion`;
    assert.equal(meta.title, title, `${locale}: title`);
    assert.deepEqual(meta.robots, { index: false, follow: false });
    assert.equal(meta.referrer, 'no-referrer');
    assert.deepEqual(
      meta.openGraph,
      { title, description: t.unofficial, type: 'website' },
      `${locale}: openGraph`,
    );
    assert.deepEqual(
      meta.twitter,
      { card: 'summary', title, description: t.unofficial },
      `${locale}: twitter`,
    );
    for (const key of Object.keys(meta))
      assert.ok(
        [
          'title',
          'description',
          'robots',
          'referrer',
          'openGraph',
          'twitter',
        ].includes(key),
        `${locale}: unexpected metadata key ${key}`,
      );
    const all = JSON.stringify(meta);
    for (const leak of [
      shareSample,
      sample,
      'Eslam',
      'Bahaa',
      longDate(issuedAt, locale),
      t.verify.valid,
      t.verify.revoked,
    ])
      assert.equal(all.includes(leak), false, `${locale}: ${leak}`);
    assert.doesNotMatch(all, /"url"|"images?"|og:url|og:image/);
  }
  assert.equal(
    (await text('en')).share.metaTitle,
    'Shared certificate',
    'en metaTitle',
  );
});

// --- AC26: segments ----------------------------------------------------------------

test('AC26: a valid but non-canonical segment redirects to the canonical URL before any lookup', async () => {
  newVisitor();
  setLocale('en');
  const canonical = `/certificates/share/${shareSample}`;
  for (const segment of [
    shareSample.toUpperCase(),
    encodeURIComponent(` ${shareSample} `),
    `${shareSample.slice(0, 12).toUpperCase()}${shareSample.slice(12)}`,
  ])
    assert.equal(await redirectOf(segment), canonical, segment);
  assert.equal(await redirectOf(shareSample), null, 'canonical: no redirect');
  // Round 3 (review): count calls on the stub that renders the page, and
  // catch the redirect inside it so those calls are not lost.
  const { result: target, calls } = await withFetch(
    () => json(200, active),
    async () => {
      try {
        await renderSegment(sharePage, shareSample.toUpperCase());
        return null;
      } catch (error) {
        return redirectTarget(error);
      }
    },
  );
  assert.equal(target, canonical, 'redirects to the canonical URL');
  assert.equal(calls.length, 0, 'no lookup before the redirect');
});

test('AC26: an invalid segment shows share.notFound with no lookup and no limit count', async () => {
  newVisitor();
  for (const locale of locales) {
    setLocale(locale);
    const t = await text(locale);
    for (const segment of [
      'not-a-code',
      sample,
      shareSample.slice(1),
      `${shareSample}0`,
      shareSample.replace('j', 'i'),
      shareSample.replace('0', 'o'),
      '%E0%A4%A',
      'a'.repeat(65),
    ]) {
      const { result: html, calls } = await share(segment);
      assert.equal(calls.length, 0, `${locale} ${segment}: no lookup`);
      const page = plain(html);
      assert.ok(page.includes(t.share.notFound), `${locale} ${segment}`);
      assert.equal(
        page.includes(t.verify.notFound),
        false,
        'not the verify text',
      );
      assert.equal(page.includes(t.share.sharedBy), false);
    }
  }
  // 16 invalid visits above, and more here: none counted toward the 20.
  for (let n = 0; n < 10; n++) await share('not-a-code');
  setLocale('en');
  const { calls } = await share(shareSample);
  assert.equal(calls.length, 1, 'a valid lookup still runs');
});

// --- AC26: result states ------------------------------------------------------------

test('AC26: an active shared certificate shows Valid, the name, the issue date and the shared-by line, with one public lookup', async () => {
  newVisitor();
  for (const locale of locales) {
    setLocale(locale);
    const t = await text(locale);
    const { result: html, calls } = await share(shareSample);
    assert.equal(calls.length, 1);
    assert.equal(
      calls[0]!.url,
      `http://api.test/v1/certificates/share/${shareSample}`,
    );
    assert.equal(
      new Headers(calls[0]!.init.headers).has('authorization'),
      false,
    );
    assert.equal(calls[0]!.init.cache, 'no-store');
    const page = plain(html);
    assert.ok(page.includes(t.verify.valid), `${locale}: Valid`);
    assert.match(html, /<bdi[^>]*dir="auto"[^>]*>Eslam Bahaa<\/bdi>/);
    assert.ok(page.includes(longDate(issuedAt, locale)), `${locale}: date`);
    assert.ok(page.includes(t.share.sharedBy), `${locale}: shared by`);
    assert.ok(page.includes(t.unofficial), `${locale}: unofficial`);
    assert.ok(page.includes(t.verify.privacy), `${locale}: privacy`);
    assert.match(html, /href="\/certificates\/verify"/, 'check another code');
    assert.equal(page.includes(t.verify.revoked), false);
    assert.equal(html.includes(sample), false, 'no verification code');
    assert.doesNotMatch(html, /@|\bXP\b|user ?id|certificate id/i);
  }
  assert.equal(
    (await text('en')).share.sharedBy,
    'Shared by the certificate holder, who can turn this link off at any time.',
  );
});

test('AC26: a revoked shared certificate shows Revoked, the revocation date and the shared-by line, without a name', async () => {
  newVisitor();
  for (const locale of locales) {
    setLocale(locale);
    const t = await text(locale);
    const { result: html } = await share(shareSample, () =>
      json(200, { status: 'revoked', revokedAt }),
    );
    const page = plain(html);
    assert.ok(page.includes(t.verify.revoked), `${locale}: Revoked`);
    assert.ok(page.includes(longDate(revokedAt, locale)), `${locale}: date`);
    assert.ok(page.includes(t.share.sharedBy), `${locale}: shared by`);
    assert.equal(page.includes(t.verify.valid), false);
    assert.equal(page.includes('Eslam'), false, 'no name');
  }
});

test('AC26: not found, rate limited and unavailable show their states; Try again points at the share URL', async () => {
  newVisitor();
  setLocale('en');
  const t = await text('en');
  const notFound = await share(shareSample, () =>
    json(404, problem('certificate_not_found')),
  );
  const page = plain(notFound.result);
  assert.ok(
    page.includes(
      'This link does not work. It may have been turned off, or it may be wrong.',
    ),
  );
  assert.equal(page.includes(t.verify.notFound), false);
  assert.equal(page.includes(t.share.sharedBy), false);
  for (const [status, code, message] of [
    [429, 'rate_limited', t.verify.rateLimited],
    [503, 'service_unavailable', t.verify.unavailable],
    [500, 'internal_error', t.verify.unavailable],
  ] as const) {
    const { result: html } = await share(shareSample, () =>
      json(status, problem(code)),
    );
    const text = plain(html);
    assert.ok(text.includes(message), `${status}: message`);
    assert.ok(text.includes(t.verify.retry), `${status}: Try again`);
    assert.ok(
      html.includes(`href="/certificates/share/${shareSample}"`),
      `${status}: retry at the share URL`,
    );
    assert.equal(
      html.includes(`href="/certificates/verify/${shareSample}"`),
      false,
      `${status}: never the verify URL`,
    );
    assert.equal(text.includes(t.share.sharedBy), false);
  }
  // A body carrying the verification code is refused as unavailable.
  const leaky = await share(shareSample, () =>
    json(200, { ...active, verificationCode: sample }),
  );
  assert.equal(leaky.result.includes(sample), false);
  assert.ok(plain(leaky.result).includes(t.verify.unavailable));
});

test('AC26: VerifyView takes kind and retryHref; its defaults stay the verify page', async () => {
  const { VerifyView } = await load('./certificates/verify/verify-view');
  assert.equal(typeof VerifyView, 'function');
  const t = await text('en');
  const view = (props: Record<string, unknown>) =>
    wrap(
      createElement(VerifyView as never, { locale: 'en', ...props } as never),
    );
  const shareNotFound = plain(view({ result: 'not_found', kind: 'share' }));
  assert.ok(shareNotFound.includes(t.share.notFound));
  assert.equal(shareNotFound.includes(t.verify.notFound), false);
  const verifyNotFound = plain(view({ result: 'not_found' }));
  assert.ok(verifyNotFound.includes(t.verify.notFound));
  assert.equal(verifyNotFound.includes(t.share.notFound), false);
  const retry = view({
    result: 'unavailable',
    code: shareSample,
    kind: 'share',
    retryHref: `/certificates/share/${shareSample}`,
  });
  assert.ok(retry.includes(`href="/certificates/share/${shareSample}"`));
  assert.ok(
    view({ result: 'unavailable', code: sample }).includes(
      `href="/certificates/verify/${sample}"`,
    ),
    'default retry stays the verify URL',
  );
  assert.ok(
    plain(view({ result: active, kind: 'share' })).includes(t.share.sharedBy),
  );
  assert.equal(
    plain(view({ result: active })).includes(t.share.sharedBy),
    false,
  );
});

test('AC26: the page source is dynamic, uses the shared limit, sends no session and logs nothing; loading exists', async () => {
  const page = read('./certificates/share/[code]/page.tsx');
  sourceFacts(page, /export const dynamic = 'force-dynamic'/);
  sourceFacts(page, /normalizeShareCode/);
  sourceFacts(page, /decodeURIComponent\(/);
  sourceFacts(page, /redirect\(/);
  sourceFacts(page, /viewSharedCertificate\(/);
  sourceFacts(page, /verifyPageLimit/);
  sourceFacts(page, /verifyClientKey/);
  sourceFacts(page, /from '\.\.\/\.\.\/verify\/verify-limit'/);
  sourceFacts(page, /<PageContent page="certificateShare">/);
  sourceFacts(page, /<VerifyView\b[\s\S]*?kind="share"/);
  assert.ok(
    !/getSignedIn|sessionToken|console\.|verifyCertificate\(/.test(page),
    'no session, no log, no verify lookup',
  );
  assert.ok(
    existsSync(
      new URL('./certificates/share/[code]/loading.tsx', import.meta.url),
    ),
    'loading.tsx',
  );
  for (const locale of locales) {
    setLocale(locale);
    const mod = await load('./certificates/share/[code]/loading');
    const element = await (mod.default as () => Promise<ReactNode>)();
    const html = wrap(await expand(element));
    assert.ok(
      html.includes(
        `<p role="status">${(await text(locale)).verify.loading}</p>`,
      ),
      `${locale}: loading status`,
    );
  }
});

// --- AC27: one per-visitor limit for verify and share ---------------------------------

test('AC27: 20 lookups per visitor across the verify and share pages, then the rate-limited state with no API call', async () => {
  newVisitor();
  setLocale('en');
  const t = await text('en');
  const verify = () =>
    withFetch(
      () => json(200, active),
      () => renderSegment(verifyPage, sample),
    );
  for (let n = 0; n < 10; n++) {
    assert.equal((await verify()).calls.length, 1, `verify ${n}`);
    assert.equal((await share(shareSample)).calls.length, 1, `share ${n}`);
  }
  const overShare = await share(shareSample);
  assert.equal(overShare.calls.length, 0, 'share 21st: no API call');
  assert.ok(plain(overShare.result).includes(t.verify.rateLimited));
  assert.ok(
    overShare.result.includes(`href="/certificates/share/${shareSample}"`),
  );
  const overVerify = await verify();
  assert.equal(overVerify.calls.length, 0, 'verify 22nd: no API call');
  assert.ok(plain(overVerify.result).includes(t.verify.rateLimited));
  // Another visitor is not affected.
  newVisitor();
  assert.equal((await share(shareSample)).calls.length, 1, 'other visitor');
});

test('AC27: the share page alone also stops at 20 lookups per visitor', async () => {
  newVisitor();
  setLocale('ar');
  for (let n = 0; n < 20; n++)
    assert.equal((await share(shareSample)).calls.length, 1, `share ${n}`);
  const over = await share(shareSample);
  assert.equal(over.calls.length, 0, 'no API call over the limit');
  assert.ok(plain(over.result).includes((await text('ar')).verify.rateLimited));
});
