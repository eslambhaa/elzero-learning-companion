import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import Module from 'node:module';
import { fileURLToPath } from 'node:url';
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { isPublicRoute } from './shell-routes';

// #36 (36a) AC21-AC24: the public pages /certificates/verify and
// /certificates/verify/[code], the web per-visitor limit and verifyCertificate.
// Contract (beyond the spec):
// - certificates/verify/verify-view.tsx exports VerifyView({ locale, result })
//   where result is the GET /v1/certificates/verify/:code body
//   ({ status: 'active', printedName, issuedAt } | { status: 'revoked',
//   revokedAt }) or 'not_found' | 'rate_limited' | 'unavailable'.
// - api-client.ts verifyCertificate(code) resolves to that same `result`.
// - certificates/verify/verify-limit.ts exports VERIFY_PAGE_CHECKS_PER_WINDOW,
//   createVerifyLimit() -> { check(key, now?) -> { ok: true } |
//   { retryAfterSeconds } } and verifyClientKey(headers: Headers) -> string.
// Modules are loaded lazily by a computed path so each test fails alone.
const sample = '0123456789abcdefghjkmnpqrstvwxyz';
const issuedAt = '2026-12-10T09:30:00.000Z';
const revokedAt = '2026-12-11T10:00:00.000Z';
const unofficialEn =
  'Unofficial completion certificate, not issued by Elzero Web School.';
const unofficialAr = 'شهادة إكمال غير رسمية، وليست صادرة من أكاديمية الزيرو';
const privacyEn =
  'This page shows only the status, name and issue date. It never shows email, grades or other account details.';
const issuedBy =
  'Issued by Elzero Learning Companion for completing the Front-End Full Track.';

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
const load = (path: string) => import(path) as Promise<Record<string, unknown>>;
const source = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');
const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replaceAll('&#x27;', "'")
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&')
    .replace(/\s+/g, ' ');
const longDate = (iso: string, locale: string) =>
  new Intl.DateTimeFormat(locale, {
    dateStyle: 'long',
    timeZone: 'UTC',
  }).format(new Date(iso));

type Result =
  | { status: 'active'; printedName: string; issuedAt: string }
  | { status: 'revoked'; revokedAt: string }
  | 'not_found'
  | 'rate_limited'
  | 'unavailable';
async function render(result: Result, locale: 'en' | 'ar' = 'en') {
  const { VerifyView } = await load('./certificates/verify/verify-view');
  assert.equal(typeof VerifyView, 'function', 'VerifyView');
  const router = new Proxy(
    {},
    { get: (_target, name) => (name === 'then' ? undefined : () => undefined) },
  );
  return renderToStaticMarkup(
    createElement(
      AppRouterContext.Provider,
      { value: router as never },
      createElement(VerifyView as never, { locale, result } as never),
    ),
  );
}
const active: Result = {
  status: 'active',
  printedName: 'Eslam Bahaa',
  issuedAt,
};

// --- AC21: public routing ------------------------------------------------------

test('AC21: /certificates/verify and its children are public routes', () => {
  for (const path of [
    '/certificates/verify',
    `/certificates/verify/${sample}`,
    '/certificates/verify/anything',
  ])
    assert.equal(isPublicRoute(path), true, path);
  for (const path of [
    '/certificates',
    '/certificates/verifyx',
    '/certificate',
    '/certificates/other',
  ])
    assert.equal(isPublicRoute(path), false, path);
  // Existing public routes stay public.
  for (const path of ['/', '/login', '/onboarding'])
    assert.equal(isPublicRoute(path), true, path);
});

// --- AC21/AC23: the result states ------------------------------------------------

test('AC21: a valid certificate shows Valid, the name, the date and the fixed sentences only', async () => {
  const html = await render(active);
  const page = plain(html);
  assert.match(page, /\bValid\b/);
  assert.match(html, /<bdi[^>]*dir="auto"[^>]*>Eslam Bahaa<\/bdi>/);
  assert.ok(page.includes(longDate(issuedAt, 'en')));
  for (const s of [issuedBy, unofficialEn, privacyEn])
    assert.ok(page.includes(s), s);
  assert.doesNotMatch(page, /\bRevoked\b/);
  // Nothing beyond status, name, issue date and the fixed text.
  assert.doesNotMatch(html, /@|\bXP\b|grade:|user ?id|certificate id/i);
  assert.equal(html.includes(sample), false, 'no code echo');
});

test('AC21: a revoked certificate shows Revoked and the revocation date, without a name', async () => {
  const page = plain(await render({ status: 'revoked', revokedAt }));
  assert.match(page, /\bRevoked\b/);
  assert.ok(
    page.includes(
      `This certificate was revoked on ${longDate(revokedAt, 'en')}.`,
    ),
  );
  assert.doesNotMatch(page, /\bValid\b/);
  assert.ok(page.includes(unofficialEn));
  assert.ok(page.includes(privacyEn));
});

test('AC21: not found, rate limited and unavailable each show their message and the fixed sentences', async () => {
  const expected: [Result, string][] = [
    [
      'not_found',
      'No certificate matches this code. Check the code and try again.',
    ],
    ['rate_limited', 'Too many checks. Try again in a minute.'],
    ['unavailable', 'Verification is not available right now.'],
  ];
  for (const [result, message] of expected) {
    const html = await render(result);
    const page = plain(html);
    assert.ok(page.includes(message), message);
    assert.ok(page.includes(unofficialEn), `${result}: unofficial`);
    assert.ok(page.includes(privacyEn), `${result}: privacy`);
    assert.doesNotMatch(page, /\bValid\b|\bRevoked\b/, String(result));
  }
  assert.match(await render('not_found'), /href="\/certificates\/verify"/);
});

test('AC21: rate limited and unavailable offer a retry of the same code, and every result links to another check', async () => {
  const { VerifyView } = await load('./certificates/verify/verify-view');
  const withCode = (result: Result) =>
    renderToStaticMarkup(
      createElement(
        VerifyView as never,
        { locale: 'en', result, code: sample } as never,
      ),
    );
  for (const result of ['rate_limited', 'unavailable'] as Result[]) {
    const html = withCode(result);
    assert.ok(
      html.includes(`href="/certificates/verify/${sample}"`),
      String(result),
    );
    assert.ok(plain(html).includes('Try again'), String(result));
    // The cold-start hint fits an outage only, never the visitor's own limit.
    assert.equal(
      plain(html).includes(
        'The service may be starting up. Try again in a minute.',
      ),
      result === 'unavailable',
      String(result),
    );
  }
  for (const locale of ['en', 'ar'] as const) {
    const { certificateText } = (await load(
      './certificate/certificate-text',
    )) as {
      certificateText: Record<'en' | 'ar', { verify: { retryHint: string } }>;
    };
    const hint = certificateText[locale].verify.retryHint;
    const limited = plain(
      renderToStaticMarkup(
        createElement(
          VerifyView as never,
          { locale, result: 'rate_limited', code: sample } as never,
        ),
      ),
    );
    assert.equal(limited.includes(hint), false, `${locale} rate limited`);
  }
  for (const result of [active, 'not_found', 'rate_limited'] as Result[]) {
    const html = await render(result);
    assert.match(html, /href="\/certificates\/verify"/, JSON.stringify(result));
    assert.match(html, /aria-labelledby="certificate-verify-result"/);
    assert.match(html, /<h2 id="certificate-verify-result"/);
    assert.doesNotMatch(html, /aria-label="Result"/);
  }
  assert.ok(
    existsSync(
      new URL('./certificates/verify/[code]/loading.tsx', import.meta.url),
    ),
    'loading state while the lookup runs',
  );
});

test('AC21: an invalid code keeps what was typed in the field', async () => {
  const { verifyFormAction } = (await load(
    './certificates/verify/actions',
  )) as {
    verifyFormAction: (
      previous: unknown,
      form: FormData,
    ) => Promise<{ error: string; value: string; attempt: number } | null>;
  };
  const form = new FormData();
  form.set('code', `${sample.slice(1)}-`);
  const first = await verifyFormAction(null, form);
  assert.deepEqual(first, {
    error: 'invalid',
    value: `${sample.slice(1)}-`,
    attempt: 1,
  });
  const second = await verifyFormAction(first, form);
  assert.equal(second?.attempt, 2);
  const view = source('./certificates/verify/verify-form.tsx');
  assert.match(view, /defaultValue=\{state\?\.value \?\? ''\}/);
  assert.match(view, /key=\{state\?\.attempt \?\? 0\}/);
  // The remounted field gets focus back after each invalid attempt.
  assert.match(view, /ref=\{input\}/);
  assert.match(
    view,
    /useEffect\(\(\) => \{\s*if \(state\?\.error === 'invalid'\) input\.current\?\.focus\(\);\s*\}, \[state\?\.error, state\?\.attempt\]\)/,
  );
});

test('AC23/AC24: Arabic renders the Arabic sentences and no English text', async () => {
  for (const result of [active, 'not_found'] as Result[]) {
    const page = plain(await render(result, 'ar'));
    assert.ok(page.includes(unofficialAr), 'Arabic unofficial sentence');
    assert.equal(page.includes(unofficialEn), false);
    assert.equal(page.includes(privacyEn), false);
  }
  const page = plain(await render(active, 'ar'));
  assert.ok(page.includes(longDate(issuedAt, 'ar-EG')));
  assert.equal(page.includes(issuedBy), false);
});

// --- AC22: per-visitor limit -----------------------------------------------------

type Limit = {
  check(
    key: string,
    now?: number,
  ): { ok: true } | { retryAfterSeconds: number };
};
async function limitModule() {
  const module = await load('./certificates/verify/verify-limit');
  assert.equal(
    typeof module.createVerifyLimit,
    'function',
    'createVerifyLimit',
  );
  return module as {
    VERIFY_PAGE_CHECKS_PER_WINDOW: number;
    createVerifyLimit: () => Limit;
    verifyClientKey: (headers: Headers) => string;
  };
}

test('AC22: 20 lookups per minute per client address, then limited until the window ends', async () => {
  const { VERIFY_PAGE_CHECKS_PER_WINDOW, createVerifyLimit } =
    await limitModule();
  assert.equal(VERIFY_PAGE_CHECKS_PER_WINDOW, 20);
  const limit = createVerifyLimit();
  const now = 1_000_000;
  for (let n = 0; n < 20; n++)
    assert.deepEqual(
      limit.check('203.0.113.5', now + n),
      { ok: true },
      String(n),
    );
  const over = limit.check('203.0.113.5', now + 20);
  assert.ok('retryAfterSeconds' in over && over.retryAfterSeconds >= 1);
  assert.deepEqual(limit.check('203.0.113.6', now + 21), { ok: true });
  assert.deepEqual(limit.check('203.0.113.5', now + 60_000), { ok: true });
});

test('AC22: the limit holds at most 10 000 addresses', async () => {
  const { createVerifyLimit } = await limitModule();
  const limit = createVerifyLimit();
  const now = 5_000_000;
  for (let n = 0; n < 10_000; n++)
    assert.deepEqual(limit.check(`k${n}`, now), { ok: true });
  assert.ok('retryAfterSeconds' in limit.check('one-more', now + 1));
  assert.deepEqual(
    limit.check('k1', now + 2),
    { ok: true },
    'known keys go on',
  );
});

test('AC22: the client key is the first x-forwarded-for entry, else x-real-ip, else unknown', async () => {
  const { verifyClientKey } = await limitModule();
  assert.equal(
    verifyClientKey(
      new Headers({ 'x-forwarded-for': ' 198.51.100.7 , 10.0.0.1' }),
    ),
    '198.51.100.7',
  );
  assert.equal(
    verifyClientKey(new Headers({ 'x-real-ip': '198.51.100.8' })),
    '198.51.100.8',
  );
  assert.equal(verifyClientKey(new Headers()), 'unknown');
});

// --- AC21: verifyCertificate sends no Authorization header ----------------------

const realFetch = globalThis.fetch;
const publishable = 'publishable-test';
after(() => {
  globalThis.fetch = realFetch;
});
async function withFetch(respond: () => Response | Promise<Response>): Promise<{
  result: unknown;
  requests: { url: string; init: RequestInit }[];
}> {
  const requests: { url: string; init: RequestInit }[] = [];
  globalThis.fetch = (async (url: string | URL, init: RequestInit = {}) => {
    requests.push({ url: String(url), init });
    return respond();
  }) as typeof fetch;
  // Supabase is configured, so any session lookup would be attempted.
  process.env.NEXT_PUBLIC_API_URL = 'http://api.test';
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://supabase.test';
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = publishable;
  try {
    const { verifyCertificate } = await load('./api-client');
    assert.equal(typeof verifyCertificate, 'function', 'verifyCertificate');
    const result = await (
      verifyCertificate as (code: string) => Promise<unknown>
    )(sample);
    return { result, requests };
  } finally {
    globalThis.fetch = realFetch;
  }
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

test('AC21: verifyCertificate calls the public route without the visitor token', async () => {
  const { result, requests } = await withFetch(() =>
    json(200, { status: 'active', printedName: 'Eslam Bahaa', issuedAt }),
  );
  assert.equal(requests.length, 1);
  assert.equal(
    requests[0].url,
    `http://api.test/v1/certificates/verify/${sample}`,
  );
  const headers = new Headers(requests[0].init.headers);
  assert.equal(headers.has('authorization'), false);
  assert.equal(requests[0].init.cache, 'no-store');
  assert.ok(requests[0].init.signal, 'timeout signal');
  assert.deepEqual(result, {
    status: 'active',
    printedName: 'Eslam Bahaa',
    issuedAt,
  });
});

test('AC21: verifyCertificate maps 404, 429, 5xx, bad bodies and network errors', async () => {
  const problem = (code: string) => ({ code, message: 'x', requestId: 'r' });
  const cases: [() => Response | Promise<Response>, unknown][] = [
    [
      () => json(200, { status: 'revoked', revokedAt }),
      { status: 'revoked', revokedAt },
    ],
    [() => json(404, problem('certificate_not_found')), 'not_found'],
    [() => json(429, problem('rate_limited')), 'rate_limited'],
    [() => json(503, problem('service_unavailable')), 'unavailable'],
    [() => json(500, problem('internal_error')), 'unavailable'],
    [
      () =>
        json(200, {
          status: 'active',
          printedName: 'Eslam Bahaa',
          issuedAt,
          verificationCode: sample,
        }),
      'unavailable',
    ],
    [
      () => {
        throw new Error('network down');
      },
      'unavailable',
    ],
  ];
  for (const [respond, expected] of cases)
    assert.deepEqual((await withFetch(respond)).result, expected);
});

// --- AC21: page wiring (source facts; live check by Hana) ------------------------

test('AC21: the [code] page is dynamic, noindex, no-referrer, limited and canonicalising', () => {
  const page = source('./certificates/verify/[code]/page.tsx');
  assert.match(page, /export const dynamic = 'force-dynamic'/);
  assert.match(page, /index: false/);
  assert.match(page, /follow: false/);
  assert.match(page, /referrer: 'no-referrer'/);
  assert.match(page, /normalizeVerificationCode/);
  assert.match(page, /redirect\(/);
  assert.match(page, /verifyCertificate\(/);
  assert.match(page, /verify-limit/);
  assert.match(page, /headers\(\)/);
  assert.match(page, /<VerifyView/);
  assert.doesNotMatch(page, /getSignedIn|sessionToken|console\./);
});

test('AC21: the form page normalises the code in a server action and redirects without a lookup', () => {
  const dir = './certificates/verify/';
  assert.ok(existsSync(new URL(`${dir}page.tsx`, import.meta.url)), 'page.tsx');
  // The form page and any form or action module next to it.
  const files = ['page.tsx', 'actions.ts', 'verify-form.tsx']
    .filter((f) => existsSync(new URL(`${dir}${f}`, import.meta.url)))
    .map((f) => source(`${dir}${f}`))
    .join('\n');
  assert.match(files, /dir="ltr"/);
  assert.match(files, /autoCapitalize="characters"/);
  assert.match(files, /maxLength=\{64\}/);
  assert.match(files, /'use server'/);
  assert.match(files, /normalizeVerificationCode/);
  assert.match(files, /redirect\(/);
  assert.doesNotMatch(files, /verifyCertificate\(/, 'no lookup from the form');
});
