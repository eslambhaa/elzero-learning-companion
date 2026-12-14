import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import Module from 'node:module';
import { fileURLToPath } from 'node:url';
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';

// #36 (36a) AC19, AC20, AC23, AC24 (static part): the learner page
// /certificate and the shared certificate text.
// Contract (beyond the spec): apps/web/app/certificate/certificate-view.tsx
// exports CertificateView({ locale, me, actions }) where `me` is the
// GET /v1/certificates/me body, or null when that fetch failed, and
// `actions.issue(printedName)` is the server action (resolves to an error
// key or null). The signed-out hint is rendered by page.tsx, as on
// /community. Strings live in certificate/certificate-text.ts
// (certificateText.en / .ar). Modules are loaded lazily, by a computed path,
// so each test fails on its own while they are missing. Interactive facts
// (dialog, focus) are read from the source, as in community-friends.test.ts.
const sample = '0123456789abcdefghjkmnpqrstvwxyz';
const display = '0123-4567-89AB-CDEF-GHJK-MNPQ-RSTV-WXYZ';
const issuedAt = '2026-12-10T09:30:00.000Z';
const revokedAt = '2026-12-11T10:00:00.000Z';
const unofficialEn =
  'Unofficial completion certificate, not issued by Elzero Web School.';
const unofficialAr = 'شهادة إكمال غير رسمية، وليست صادرة من أكاديمية الزيرو';
const deletionEn =
  'Deleting your account deletes your certificate; its verification code will stop working.';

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

// Test harness only: the .tsx files run as CommonJS under tsx with classic
// JSX, so provide React globally and resolve @elzero/ui (exports has only an
// "import" condition) to its built entry.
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

type Me =
  | { state: 'locked'; fullTrackPercent: number | null }
  | { state: 'eligible'; suggestedName: string | null }
  | {
      state: 'issued';
      certificate: {
        verificationCode: string;
        printedName: string;
        status: 'active' | 'revoked';
        issuedAt: string;
        revokedAt: string | null;
      };
    };

async function render(me: Me | null, locale: 'en' | 'ar' = 'en') {
  const { CertificateView } = await load('./certificate/certificate-view');
  assert.equal(typeof CertificateView, 'function', 'CertificateView');
  return renderToStaticMarkup(
    createElement(
      AppRouterContext.Provider,
      { value: router as never },
      createElement(CertificateView as never, { locale, me, actions } as never),
    ),
  );
}
async function text() {
  const { certificateText } = await load('./certificate/certificate-text');
  assert.ok(certificateText, 'certificateText');
  return certificateText as { en: object; ar: object };
}
const issued = (status: 'active' | 'revoked' = 'active'): Me => ({
  state: 'issued',
  certificate: {
    verificationCode: sample,
    printedName: 'Eslam Bahaa',
    status,
    issuedAt,
    revokedAt: status === 'revoked' ? revokedAt : null,
  },
});
const longDate = (iso: string, locale: string) =>
  new Intl.DateTimeFormat(locale, {
    dateStyle: 'long',
    timeZone: 'UTC',
  }).format(new Date(iso));
const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replaceAll('&#x27;', "'")
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&')
    .replace(/\s+/g, ' ');
// Attributes of the element whose text is exactly `inner`.
const attrsOf = (html: string, tag: string, inner: string) =>
  [...html.matchAll(new RegExp(`<${tag}(\\s[^>]*)?>([^<]*)</${tag}>`, 'g'))]
    .filter((m) => m[2] === inner)
    .map((m) => m[1] ?? '');

const source = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');
const sourcesIn = (dir: string): string => {
  const root = new URL(dir, import.meta.url);
  if (!existsSync(root)) return '';
  return readdirSync(root)
    .map((name) => {
      const path = `${dir}${name}`;
      if (statSync(new URL(path, import.meta.url)).isDirectory())
        return sourcesIn(`${path}/`);
      return /\.tsx?$/.test(name) ? source(path) : '';
    })
    .join('\n');
};
const keysOf = (value: unknown, prefix = ''): string[] =>
  value && typeof value === 'object'
    ? Object.entries(value).flatMap(([k, v]) => keysOf(v, `${prefix}${k}.`))
    : [prefix.slice(0, -1)];
const valuesOf = (value: unknown): string[] =>
  value && typeof value === 'object'
    ? Object.values(value).flatMap(valuesOf)
    : typeof value === 'string'
      ? [value]
      : [];

// --- Text ---------------------------------------------------------------------

test('AC19/AC21: the English strings from the spec are in certificate-text', async () => {
  const en = valuesOf((await text()).en);
  for (const s of [
    'Certificate requires 100% of the Full Track',
    'Finishing the Core Track alone does not issue a certificate.',
    'Name to print',
    "Letters, spaces, . ' - only. 2–80 characters.",
    'This name is printed exactly as you write it and cannot be changed later.',
    'Issue certificate',
    'Copy verification code',
    'Open public verification page',
    deletionEn,
    unofficialEn,
    'Verification code',
    'This is not a valid verification code.',
    'Issued by Elzero Learning Companion for completing the Front-End Full Track.',
    'No certificate matches this code. Check the code and try again.',
    'Too many checks. Try again in a minute.',
    'Verification is not available right now.',
    'This page shows only the status, name and issue date. It never shows email, grades or other account details.',
  ])
    assert.ok(en.includes(s), s);
});

test('AC19: error keys exist in both languages; Arabic has every English key and is translated', async () => {
  const t = (await text()) as Record<
    'en' | 'ar',
    { errors?: Record<string, string> }
  >;
  for (const locale of ['en', 'ar'] as const)
    for (const key of [
      'not_eligible',
      'invalid_request',
      'rate_limited',
      'unavailable',
      'error',
    ])
      assert.ok(t[locale].errors?.[key], `${locale} errors.${key}`);
  assert.deepEqual(keysOf(t.ar).sort(), keysOf(t.en).sort());
  const ar = valuesOf(t.ar);
  assert.ok(ar.includes(unofficialAr), 'Arabic unofficial sentence');
  const en = valuesOf(t.en);
  for (const value of ar)
    assert.ok(
      /[\u0600-\u06ff]/.test(value) ||
        !en.includes(value) ||
        /^[\d%\s.\u2013-]*$/.test(value),
      `untranslated Arabic: ${value}`,
    );
});

test('AC23: no certificate string claims to be official or accredited', async () => {
  const t = await text();
  for (const value of valuesOf(t.en))
    assert.doesNotMatch(
      value.replace(unofficialEn, ''),
      /(?<!un)official|accredit|certified by|seal/i,
      value,
    );
  for (const value of valuesOf(t.ar))
    assert.doesNotMatch(value, /(?<!غير )رسمي|معتمد|اعتماد|ختم/, value);
});

// --- AC19: the learner page states ---------------------------------------------

test('AC19: locked shows the 100% requirement, the percent, the Core-only sentence and a link to /progress', async () => {
  const html = await render({ state: 'locked', fullTrackPercent: 50 });
  const page = plain(html);
  assert.ok(page.includes('Certificate requires 100% of the Full Track'));
  assert.ok(
    page.includes(
      new Intl.NumberFormat('en', { style: 'percent' }).format(0.5),
    ),
    '50%',
  );
  assert.ok(
    page.includes(
      'Finishing the Core Track alone does not issue a certificate.',
    ),
  );
  assert.match(html, /href="\/progress"/);
  assert.ok(page.includes(unofficialEn));
  assert.doesNotMatch(html, /<input|<form/, 'no issue form when locked');
  assert.doesNotMatch(page, /Issue certificate/);
});

test('AC19: the locked percent is rounded down, so 99.96% never shows as 100%', async () => {
  for (const [percent, shown] of [
    [99.96, '99.9%'],
    [99.99, '99.9%'],
    [92.5, '92.5%'],
    [100 / 3, '33.3%'],
  ] as const) {
    const html = await render({ state: 'locked', fullTrackPercent: percent });
    assert.ok(
      html.includes(`<strong>${shown}</strong>`),
      `${percent}: ${shown}`,
    );
    assert.equal(
      html.includes('<strong>100%</strong>'),
      false,
      String(percent),
    );
  }
});

test('AC19: locked explains that quizzes count and open later', async () => {
  const page = plain(await render({ state: 'locked', fullTrackPercent: 92 }));
  assert.ok(
    page.includes(
      'Quizzes count toward the Full Track and open in a later update.',
    ),
  );
});

test('AC20: the confirm dialog is described by the printed name and the cannot-change sentence', async () => {
  const html = await render({ state: 'eligible', suggestedName: null });
  const dialog = /<dialog[^>]*>/.exec(html)?.[0] ?? '';
  const described = /aria-describedby="([^"]+)"/.exec(dialog)?.[1] ?? '';
  const ids = described.split(' ');
  assert.equal(ids.length, 2, dialog);
  assert.match(ids[0] ?? '', /-confirm-name$/);
  assert.match(ids[1] ?? '', /-confirm-final$/);
  const src = sourcesIn('./certificate/');
  assert.match(src, /id=\{`\$\{id\}-confirm-name`\}/);
  assert.match(src, /<p id=\{`\$\{id\}-confirm-final`\}>\{t\.nameFinal\}<\/p>/);
});

test('AC19: locked with no percent says not available', async () => {
  const page = plain(await render({ state: 'locked', fullTrackPercent: null }));
  assert.match(page, /not available/i);
  assert.doesNotMatch(page, /NaN|null|undefined/);
});

test('AC19: eligible shows a labelled empty name field with hints and the issue button', async () => {
  const html = await render({ state: 'eligible', suggestedName: null });
  const page = plain(html);
  const input = html
    .match(/<input[^>]*>/g)
    ?.find((i) => /autocomplete="name"/i.test(i));
  assert.ok(input, 'name input with autocomplete="name"');
  assert.match(input, /maxlength="80"/i);
  assert.match(input, /dir="auto"/);
  assert.doesNotMatch(input, /value="[^"]+"/, 'empty when no suggestion');
  const id = input.match(/id="([^"]+)"/)?.[1];
  assert.ok(id, 'input has an id');
  const labels = [...html.matchAll(/<label([^>]*)>([\s\S]*?)<\/label>/g)];
  assert.ok(
    labels.some(
      (m) =>
        m[1].includes(`for="${id}"`) && plain(m[2]).includes('Name to print'),
    ),
    'the input is labelled "Name to print"',
  );
  for (const s of [
    "Letters, spaces, . ' - only. 2–80 characters.",
    'This name is printed exactly as you write it and cannot be changed later.',
    'Issue certificate',
    unofficialEn,
  ])
    assert.ok(page.includes(s), s);
  // The token name never appears: the API sends suggestedName null.
  assert.doesNotMatch(html, /Mona Provider/);
});

test('AC19: eligible prefills suggestedName when the API sends one', async () => {
  const html = await render({ state: 'eligible', suggestedName: 'Sara Ali' });
  assert.match(html, /<input[^>]*value="Sara Ali"/);
});

test('AC19: issued shows name, long date, display code, copy, verify link and the sentences', async () => {
  const html = await render(issued());
  const page = plain(html);
  assert.ok(
    attrsOf(html, 'bdi', 'Eslam Bahaa').some((a) => /dir="auto"/.test(a)),
    'name in <bdi dir="auto">',
  );
  assert.ok(
    attrsOf(html, 'bdi', display).some(
      (a) => /dir="ltr"/.test(a) && /class="[^"]*\bmono\b/.test(a),
    ),
    'display code in <bdi dir="ltr" class="mono">',
  );
  assert.ok(page.includes(longDate(issuedAt, 'en')), 'long UTC date');
  assert.match(html, /aria-label="Copy verification code"/);
  assert.match(html, /aria-live="polite"|role="status"/);
  assert.match(html, new RegExp(`href="/certificates/verify/${sample}"`));
  assert.ok(page.includes('Open public verification page'));
  assert.match(page, /\bValid\b/);
  assert.ok(page.includes(unofficialEn));
  assert.ok(page.includes(deletionEn));
  assert.doesNotMatch(page, /\bRevoked\b/);
  // #127 (36b) adds Download PDF; the 36c share control is still absent.
  assert.ok(page.includes('Download PDF'), 'Download PDF present');
  assert.doesNotMatch(page, /\bShare\b/i, 'no 36c share control');
  assert.doesNotMatch(html, /<input[^>]*autocomplete="name"/i, 'no form');
});

test('AC19: revoked shows the revoked status in text and the revocation date', async () => {
  const page = plain(await render(issued('revoked')));
  assert.match(page, /\bRevoked\b/);
  assert.ok(
    page.includes(
      `This certificate was revoked on ${longDate(revokedAt, 'en')}.`,
    ),
  );
  assert.ok(page.includes(unofficialEn));
});

test('AC19: a failed /me fetch shows one warning banner', async () => {
  const html = await render(null);
  assert.equal((html.match(/ui-banner ui-tone-warning/g) ?? []).length, 1);
  assert.doesNotMatch(html, /<input/);
});

test('AC24: Arabic renders Arabic text, the Arabic sentence, ar-EG digits and isolated name and code', async () => {
  const html = await render(issued(), 'ar');
  const page = plain(html);
  assert.ok(page.includes(unofficialAr));
  // #127 (36b): the certificate document always holds both sentences (spec
  // §3); outside it the Arabic page shows only the Arabic one.
  const outsideDocument = plain(
    html.replace(/<article[^>]*certificate-document[\s\S]*?<\/article>/, ''),
  );
  assert.equal(outsideDocument.includes(unofficialEn), false);
  assert.equal(page.includes('Open public verification page'), false);
  assert.ok(page.includes(longDate(issuedAt, 'ar-EG')), 'ar-EG date');
  assert.ok(
    attrsOf(html, 'bdi', 'Eslam Bahaa').some((a) => /dir="auto"/.test(a)),
  );
  assert.ok(attrsOf(html, 'bdi', display).some((a) => /dir="ltr"/.test(a)));
  const locked = plain(
    await render({ state: 'locked', fullTrackPercent: 50 }, 'ar'),
  );
  assert.ok(
    locked.includes(
      new Intl.NumberFormat('ar-EG', { style: 'percent' }).format(0.5),
    ),
  );
  assert.equal(locked.includes('Certificate requires 100%'), false);
});

// --- AC19/AC20: page wiring and the confirm dialog (source facts) ------------------

test('AC19: the page renders a sign-in hint when signed out and uses the API client', () => {
  const page = source('./certificate/page.tsx');
  assert.match(page, /getSignedIn/);
  assert.match(page, /\.signIn\b/);
  assert.match(page, /getCertificate\(/);
  assert.match(page, /<CertificateView/);
  assert.ok(existsSync(new URL('./certificate/loading.tsx', import.meta.url)));
  const actionsSource = source('./certificate/actions.ts');
  assert.match(actionsSource, /^'use server';/);
  assert.match(actionsSource, /issueCertificate\(/);
});

test('AC20: an unavailable issue that went through lands focus on the issued heading', () => {
  const view = source('./certificate/certificate-view.tsx');
  assert.match(
    view,
    /if \(result === 'unavailable'\) \{\s*setJustIssued\(true\);\s*router\.refresh\(\);\s*\}/,
  );
  assert.match(
    view,
    /if \(justIssued && me\?\.state === 'issued'\) statusHeading\.current\?\.focus\(\)/,
  );
});

test('AC20: the confirm step is a modal dialog showing the name, with busy state and linked errors', () => {
  const src = sourcesIn('./certificate/');
  assert.match(
    src,
    /import \{[^}]*\bModalDialog\b[^}]*\} from '@elzero\/ui'|showModal\(\)/,
    'modal dialog (Esc closes, focus returns to the opener)',
  );
  assert.match(src, /aria-busy/);
  assert.match(src, /aria-describedby/);
  assert.match(src, /aria-invalid/);
  // Client validation mirrors the shared schema.
  assert.match(src, /printedNameSchema/);
  assert.match(src, /autoComplete="name"/);
  assert.match(src, /maxLength=\{80\}|maxLength=\{printedNameMax\}/);
});

test('AC19: /certificate is reachable from the rail or the progress page', () => {
  const shell = source('./shell.tsx');
  // #82b: the page renders ProgressView, so read the page and the view.
  const progress = `${source('./progress/page.tsx')}\n${source('./progress/progress-view.tsx')}`;
  assert.ok(
    /href: '\/certificate'/.test(shell) ||
      /href="\/certificate"/.test(progress),
    'a link to /certificate',
  );
});

test('AC18/AC23: certificate sources never log and never claim to be official', () => {
  const src = `${sourcesIn('./certificate/')}\n${sourcesIn('./certificates/')}`;
  assert.ok(src.trim().length > 0, 'sources exist');
  assert.doesNotMatch(src, /console\.(log|info|warn|error|debug)/);
  assert.doesNotMatch(src, /elzero-logo|elzero\.org\/.*logo|accredit/i);
  // Only theme variables in inline styles, no hex colours.
  assert.doesNotMatch(src, /#(?:[0-9a-f]{6}|[0-9a-f]{8})\b/i);
});

test('AC19: the API client has the learner certificate functions', () => {
  const client = source('./api-client.ts');
  assert.match(
    client,
    /export (const|async function|function) getCertificate\b/,
  );
  assert.match(
    client,
    /export (const|async function|function) issueCertificate\b/,
  );
  assert.match(client, /\/v1\/certificates\/me/);
});
