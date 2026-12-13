import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import Module from 'node:module';
import { fileURLToPath } from 'node:url';
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';

// #127 (36b): the print-styled certificate document and Download PDF on
// /certificate. Contract (spec §2):
// - certificate/certificate-document.tsx exports
//   CertificateDocument({ locale, certificate, verifyAddress }), a plain
//   component (no hooks) whose `certificate` is the 36a CertificateView.
// - certificate/print.ts exports printCertificate(target) and
//   certificateVerifyAddress(origin), pure and without React.
// - CertificateView renders the §3 layout for an issued, active certificate.
// - styles.css holds one section starting with
//   "/* Certificate document and print (#127, 36b)"; it ends at the next
//   top-level section comment that names another issue ("/* ... (#<n>"), or
//   at the end of the file.
// Modules are loaded lazily by a computed path, and a missing module fails
// its own tests with a clear message while the other tests still run.
const sample = '0123456789abcdefghjkmnpqrstvwxyz';
const display = '0123-4567-89AB-CDEF-GHJK-MNPQ-RSTV-WXYZ';
const issuedAt = '2026-12-10T09:30:00.000Z';
const revokedAt = '2026-12-11T10:00:00.000Z';
const printedName = 'Eslam Bahaa';
const product = 'Elzero Learning Companion';
const verifyPath = '/certificates/verify';
const unofficialEn =
  'Unofficial completion certificate, not issued by Elzero Web School.';
const unofficialAr = 'شهادة إكمال غير رسمية، وليست صادرة من أكاديمية الزيرو';
const deletionEn =
  'Deleting your account deletes your certificate; its verification code will stop working.';

// Spec §5, verbatim.
const en = {
  documentTitle: 'Full Track Completion Certificate',
  documentPresented: 'This certificate is presented to',
  documentReason:
    'for completing every required lesson, assignment and quiz of the Front-End Full Track (Core and Extra) on Elzero Learning Companion.',
  documentVerifyAt: 'Check this certificate at {url}',
  downloadTitle: 'Download',
  download: 'Download PDF',
  downloadHint:
    'Opens your browser\'s print window. Choose "Save as PDF" as the destination.',
  downloadUnsupported:
    'This browser cannot open the print window. Use its menu to print the page or save it as PDF.',
  downloadRevoked: 'A revoked certificate cannot be downloaded.',
};
const ar = {
  documentTitle: 'شهادة إتمام المسار الكامل',
  documentPresented: 'تُمنح هذه الشهادة إلى',
  documentReason:
    'لإتمام جميع الدروس والتكليفات والاختبارات المطلوبة في المسار الكامل لتطوير الواجهات الأمامية (الأساسي والإضافي) على Elzero Learning Companion.',
  documentVerifyAt: 'تحقق من هذه الشهادة على {url}',
  downloadTitle: 'التنزيل',
  download: 'تنزيل الشهادة PDF',
  downloadHint:
    'يفتح نافذة الطباعة في متصفحك. اختر «حفظ بتنسيق PDF» (Save as PDF) وجهةً للطباعة.',
  downloadUnsupported:
    'لا يستطيع هذا المتصفح فتح نافذة الطباعة. استخدم قائمة المتصفح لطباعة الصفحة أو حفظها بتنسيق PDF.',
  downloadRevoked: 'لا يمكن تنزيل شهادة ملغاة.',
};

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

// Test harness only, as in certificate.test.ts: React global for classic JSX
// and @elzero/ui resolved to its built entry.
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
// A module that does not exist yet fails the test that needs it with a
// message about the missing feature, not an unhandled import error.
const load = async (path: string) => {
  try {
    return (await import(path)) as Record<string, unknown>;
  } catch (error) {
    if (
      /Cannot find module|ERR_MODULE_NOT_FOUND/.test(String(error)) &&
      String(error).includes(path.replace('./', ''))
    )
      assert.fail(`${path} is missing (#127 not implemented yet)`);
    throw error;
  }
};

type Certificate = {
  verificationCode: string;
  printedName: string;
  status: 'active' | 'revoked';
  issuedAt: string;
  revokedAt: string | null;
};
type Me =
  | { state: 'locked'; fullTrackPercent: number | null }
  | { state: 'eligible'; suggestedName: string | null }
  | { state: 'issued'; certificate: Certificate };

const certificate = (status: 'active' | 'revoked' = 'active'): Certificate => ({
  verificationCode: sample,
  printedName,
  status,
  issuedAt,
  revokedAt: status === 'revoked' ? revokedAt : null,
});
const issued = (status: 'active' | 'revoked' = 'active'): Me => ({
  state: 'issued',
  certificate: certificate(status),
});

async function renderDoc(
  locale: 'en' | 'ar' = 'en',
  verifyAddress = verifyPath,
) {
  const { CertificateDocument } = await load(
    './certificate/certificate-document',
  );
  assert.equal(
    typeof CertificateDocument,
    'function',
    'CertificateDocument export',
  );
  return renderToStaticMarkup(
    createElement(
      CertificateDocument as never,
      { locale, certificate: certificate(), verifyAddress } as never,
    ),
  );
}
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
async function printModule() {
  const mod = await load('./certificate/print');
  assert.equal(typeof mod.printCertificate, 'function', 'printCertificate');
  assert.equal(
    typeof mod.certificateVerifyAddress,
    'function',
    'certificateVerifyAddress',
  );
  return mod as {
    printCertificate: (target: unknown) => string;
    certificateVerifyAddress: (origin: string | null) => string;
  };
}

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
const escapeRe = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Each string appears, and the first occurrences are in this order.
const assertOrder = (text: string, parts: string[]) => {
  let last = -1;
  for (const part of parts) {
    const at = text.indexOf(part, last + 1);
    assert.ok(at > last, `"${part}" after the previous part`);
    last = at;
  }
};
const fill = (template: string, url: string) => template.replace('{url}', url);

const source = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');
const sourcesIn = (dir: string): string => {
  const root = new URL(dir, import.meta.url);
  if (!existsSync(root)) return '';
  return readdirSync(root)
    .map((name) => {
      const path = `${dir}${name}`;
      if (name === 'node_modules' || name.startsWith('.')) return '';
      if (statSync(new URL(path, import.meta.url)).isDirectory())
        return sourcesIn(`${path}/`);
      return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)
        ? source(path)
        : '';
    })
    .join('\n');
};
const valuesOf = (value: unknown): string[] =>
  value && typeof value === 'object'
    ? Object.values(value).flatMap(valuesOf)
    : typeof value === 'string'
      ? [value]
      : [];

// --- Text keys (spec §5) ----------------------------------------------------------

test('§5 (AC1/AC3/AC6/AC7): the new keys exist in en and ar with the spec text', async () => {
  const { certificateText } = await load('./certificate/certificate-text');
  const t = certificateText as Record<'en' | 'ar', Record<string, unknown>>;
  for (const [key, value] of Object.entries(en))
    assert.equal(t.en[key], value, `en.${key}`);
  for (const [key, value] of Object.entries(ar))
    assert.equal(t.ar[key], value, `ar.${key}`);
  for (const locale of ['en', 'ar'] as const)
    assert.match(String(t[locale].documentVerifyAt), /\{url\}/);
  // The product name is a constant in the component, not a text key.
  assert.equal(
    valuesOf(t.en).includes(product),
    false,
    'no product-name-only key',
  );
});

// --- AC1-AC4: the document -----------------------------------------------------------

test('AC1: the English document renders brand, title, statement, name, reason, date, code and verify line in order', async () => {
  const html = await renderDoc('en');
  const article = /<article([^>]*)>/.exec(html);
  assert.ok(article, 'an <article>');
  assert.match(article[1], /class="[^"]*\bcertificate-document\b/);
  const labelledBy = /aria-labelledby="([^"]+)"/.exec(article[1])?.[1];
  assert.ok(labelledBy, 'the article is labelled');
  const h2 = /<h2([^>]*)>([\s\S]*?)<\/h2>/.exec(html);
  assert.ok(h2, 'an <h2>');
  assert.equal(plain(h2[2]).trim(), en.documentTitle);
  assert.ok(
    labelledBy.split(' ').some((id) => h2[1].includes(`id="${id}"`)),
    'aria-labelledby points at the title',
  );
  assert.ok(
    attrsOf(html, 'bdi', printedName).some((a) => /dir="auto"/.test(a)),
    'name in <bdi dir="auto">',
  );
  assert.ok(
    attrsOf(html, 'bdi', display).some(
      (a) => /dir="ltr"/.test(a) && /class="[^"]*\bmono\b/.test(a),
    ),
    'display code in <bdi dir="ltr" class="mono">',
  );
  assert.ok(
    attrsOf(html, 'bdi', verifyPath).some((a) => /dir="ltr"/.test(a)),
    'verify address in <bdi dir="ltr">',
  );
  const page = plain(html);
  assertOrder(page, [
    product,
    en.documentTitle,
    en.documentPresented,
    printedName,
    en.documentReason,
    'Issue date',
    longDate(issuedAt, 'en'),
    'Verification code',
    display,
    fill(en.documentVerifyAt, verifyPath),
  ]);
});

test('AC1/§4: the verify line shows the absolute address it is given, as text and not a link', async () => {
  const address = 'https://elc.example/certificates/verify';
  const html = await renderDoc('en', address);
  assert.ok(plain(html).includes(fill(en.documentVerifyAt, address)));
  assert.ok(attrsOf(html, 'bdi', address).some((a) => /dir="ltr"/.test(a)));
  assert.doesNotMatch(html, /href=/);
  assert.equal(html.includes(sample), false, 'no raw code in an address');
});

test('AC2: the document always holds both attribution sentences, page locale first', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await renderDoc(locale);
    assert.match(html, /class="[^"]*\bcertificate-attribution\b/);
    assert.ok(
      attrsOf(html, 'p', unofficialAr).some(
        (a) => /lang="ar"/.test(a) && /dir="rtl"/.test(a),
      ),
      `${locale}: <p lang="ar" dir="rtl"> Arabic sentence`,
    );
    assert.ok(
      attrsOf(html, 'p', unofficialEn).some(
        (a) => /lang="en"/.test(a) && /dir="ltr"/.test(a),
      ),
      `${locale}: <p lang="en" dir="ltr"> English sentence`,
    );
    const arAt = html.indexOf(unofficialAr);
    const enAt = html.indexOf(unofficialEn);
    if (locale === 'en') assert.ok(enAt < arAt, 'en: English first');
    else assert.ok(arAt < enAt, 'ar: Arabic first');
  }
});

test('AC3: the Arabic document is Arabic apart from the product name, the English sentence, the name and the code', async () => {
  const html = await renderDoc('ar');
  const page = plain(html);
  assertOrder(page, [
    ar.documentTitle,
    ar.documentPresented,
    printedName,
    ar.documentReason,
    'تاريخ الإصدار',
    longDate(issuedAt, 'ar-EG'),
    'رقم التحقق',
    display,
    fill(ar.documentVerifyAt, verifyPath),
  ]);
  for (const s of [
    en.documentTitle,
    en.documentPresented,
    'for completing',
    'Check this certificate',
    'Issue date',
    'Verification code',
  ])
    assert.equal(page.includes(s), false, `no English "${s}"`);
  assert.ok(
    attrsOf(html, 'bdi', printedName).some((a) => /dir="auto"/.test(a)),
  );
  assert.ok(
    attrsOf(html, 'bdi', display).some(
      (a) => /dir="ltr"/.test(a) && /class="[^"]*\bmono\b/.test(a),
    ),
  );
  // Whatever Latin text is left must be one of the allowed parts.
  const rest = plain(
    html.replace(/(<([a-z]+)[^>]*\bbrand-mark\b[^>]*>)[^<]*(<\/\2>)/, '$1$3'),
  )
    .replaceAll(product, ' ')
    .replaceAll(unofficialEn, ' ')
    .replaceAll(printedName, ' ')
    .replaceAll(display, ' ')
    .replaceAll(verifyPath, ' ');
  assert.doesNotMatch(rest, /[A-Za-z]/, 'no other English text');
});

test('AC4: the document shows no private or official-looking data and has no controls', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await renderDoc(locale);
    const page = plain(html);
    assert.equal(html.includes('@'), false, `${locale}: no email or @`);
    assert.doesNotMatch(
      html,
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
      `${locale}: no uuid`,
    );
    assert.equal(page.includes('%'), false, `${locale}: no percent`);
    assert.equal(page.includes('٪'), false, `${locale}: no Arabic percent`);
    assert.doesNotMatch(page, /\bXP\b/, `${locale}: no XP`);
    assert.doesNotMatch(
      page.replace(unofficialEn, ''),
      /edition|(?<!un)official|accredit|\bseal\b|certified by/i,
      locale,
    );
    assert.doesNotMatch(page, /(?<!غير )رسمي|معتمد|اعتماد|ختم/, locale);
    assert.doesNotMatch(
      html,
      /<a[\s>]|<button|<input|<form/,
      `${locale}: no controls`,
    );
    const mark = /<[a-z]+[^>]*\bclass="[^"]*\bbrand-mark\b[^"]*"[^>]*>/.exec(
      html,
    );
    assert.ok(mark, `${locale}: the brand mark`);
    assert.match(mark[0], /aria-hidden="true"/);
  }
});

// --- AC5-AC7: the page --------------------------------------------------------------

test('AC5: issued active renders the layout with the document before the side card, which keeps the 36a summary', async () => {
  const html = await render(issued());
  const layout = html.indexOf('certificate-layout');
  const documentAt = html.indexOf('certificate-document');
  const sideAt = html.indexOf('certificate-side');
  assert.ok(layout >= 0, '.certificate-layout');
  assert.ok(documentAt > layout, 'document inside the layout');
  assert.ok(sideAt > documentAt, 'side card after the document');
  const side = html.slice(sideAt);
  const sidePage = plain(side);
  assert.match(sidePage, /\bValid\b/);
  assert.ok(
    attrsOf(side, 'bdi', printedName).some((a) => /dir="auto"/.test(a)),
  );
  assert.ok(sidePage.includes(longDate(issuedAt, 'en')));
  assert.ok(
    attrsOf(side, 'bdi', display).some(
      (a) => /dir="ltr"/.test(a) && /class="[^"]*\bmono\b/.test(a),
    ),
  );
  assert.match(side, /aria-label="Copy verification code"/);
  assert.match(side, new RegExp(`href="/certificates/verify/${sample}"`));
  assert.ok(sidePage.includes(unofficialEn));
  assert.ok(sidePage.includes(deletionEn));
  // §4: the server render prints the path, the origin comes after mount.
  assert.ok(
    plain(html.slice(documentAt, sideAt)).includes(
      fill(en.documentVerifyAt, verifyPath),
    ),
  );
});

test('AC6: issued active has one Download PDF button described by the hint, a live region and no share control', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const t = locale === 'en' ? en : ar;
    const html = await render(issued(), locale);
    const page = plain(html);
    assert.ok(page.includes(t.downloadTitle), `${locale}: download heading`);
    assert.match(
      html,
      new RegExp(`<h3[^>]*>\\s*${escapeRe(t.downloadTitle)}\\s*</h3>`),
    );
    const buttons = [
      ...html.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g),
    ].filter((m) => plain(m[2]).trim() === t.download);
    assert.equal(buttons.length, 1, `${locale}: one "${t.download}" button`);
    const attrs = buttons[0]?.[1] ?? '';
    assert.match(attrs, /type="button"/);
    assert.match(attrs, /class="[^"]*\bui-button\b/, '@elzero/ui Button');
    const described = /aria-describedby="([^"]+)"/.exec(attrs)?.[1];
    assert.ok(described, `${locale}: aria-describedby`);
    const hints = described.split(' ').map((id) => {
      const m = new RegExp(
        `<([a-z]+)[^>]*\\sid="${escapeRe(id)}"[^>]*>([\\s\\S]*?)</\\1>`,
      ).exec(html);
      return m ? plain(m[2]).trim() : '';
    });
    assert.ok(
      hints.includes(plain(t.downloadHint).trim()),
      `${locale}: described by the hint`,
    );
    assert.ok(
      (html.match(/aria-live="polite"/g) ?? []).length >= 2,
      `${locale}: a polite live region for the download, besides Copy`,
    );
    assert.equal(page.includes(t.downloadUnsupported), false, 'empty at first');
    assert.doesNotMatch(page, /\bshare\b|مشاركة/i, `${locale}: no share`);
    assert.doesNotMatch(html, /role="switch"|type="checkbox"/);
  }
});

test('AC7: revoked, locked, eligible and failed states render no document and no Download PDF', async () => {
  const states: [string, Me | null][] = [
    ['revoked', issued('revoked')],
    ['locked 50', { state: 'locked', fullTrackPercent: 50 }],
    ['locked null', { state: 'locked', fullTrackPercent: null }],
    ['eligible', { state: 'eligible', suggestedName: null }],
    ['me null', null],
  ];
  for (const [name, me] of states)
    for (const locale of ['en', 'ar'] as const) {
      const html = await render(me, locale);
      assert.equal(
        html.includes('certificate-document'),
        false,
        `${name} ${locale}: no document`,
      );
      assert.equal(
        plain(html).includes(locale === 'en' ? en.download : ar.download),
        false,
        `${name} ${locale}: no Download PDF`,
      );
    }
  const revoked = plain(await render(issued('revoked')));
  assert.ok(revoked.includes(en.downloadRevoked), 'revoked download sentence');
  assert.ok(
    revoked.includes(
      `This certificate was revoked on ${longDate(revokedAt, 'en')}.`,
    ),
  );
  const revokedAr = plain(await render(issued('revoked'), 'ar'));
  assert.ok(revokedAr.includes(ar.downloadRevoked), 'Arabic revoked sentence');
  // Only the revoked state gets the sentence.
  const locked = plain(await render({ state: 'locked', fullTrackPercent: 50 }));
  assert.equal(locked.includes(en.downloadRevoked), false);
});

// --- AC8-AC10: print helpers and wiring -------------------------------------------------

test('AC8: printCertificate opens the print window when it can and reports unsupported otherwise', async () => {
  const { printCertificate } = await printModule();
  let calls = 0;
  let onTarget = false;
  const target = {
    print(this: unknown) {
      calls += 1;
      onTarget = this === target;
    },
  };
  assert.equal(printCertificate(target), 'opened');
  assert.equal(calls, 1);
  // window.print throws "Illegal invocation" when detached from window.
  assert.ok(onTarget, 'called as target.print()');
  for (const value of [{}, { print: 'x' }, undefined])
    assert.equal(
      printCertificate(value),
      'unsupported',
      JSON.stringify(value) ?? 'undefined',
    );
  assert.equal(
    printCertificate({
      print: () => {
        throw new Error('blocked');
      },
    }),
    'unsupported',
  );
});

test('AC9: certificateVerifyAddress builds the form address only from a bare http(s) origin', async () => {
  const { certificateVerifyAddress } = await printModule();
  const cases: [string | null, string][] = [
    [null, verifyPath],
    ['https://elc.example', 'https://elc.example/certificates/verify'],
    ['http://localhost:3000', 'http://localhost:3000/certificates/verify'],
    ['javascript:alert(1)', verifyPath],
    ['https://a.example/x', verifyPath],
    ['https://u:p@a.example', verifyPath],
    ['https://a.example?x=1', verifyPath],
    ['ftp://a.example', verifyPath],
    ['', verifyPath],
  ];
  for (const [origin, expected] of cases) {
    const result = certificateVerifyAddress(origin);
    assert.equal(result, expected, String(origin));
    assert.equal(result.includes(sample), false);
  }
  assert.doesNotMatch(
    source('./certificate/print.ts'),
    /verificationCode|from 'react'/,
    'no code in the address and no React',
  );
});

// Ranges [start, end) of every useEffect(...) call in a source.
const effectRanges = (src: string) =>
  [...src.matchAll(/useEffect\(/g)].map((m) => {
    let depth = 0;
    let i = (m.index ?? 0) + 'useEffect'.length;
    for (; i < src.length; i += 1) {
      if (src[i] === '(') depth += 1;
      else if (src[i] === ')' && (depth -= 1) === 0) break;
    }
    return [m.index ?? 0, i] as const;
  });

test('AC10: the button calls printCertificate(window), shows the unsupported text, and the origin is read in an effect', () => {
  assert.ok(
    existsSync(new URL('./certificate/print.ts', import.meta.url)),
    'certificate/print.ts is missing (#127 not implemented yet)',
  );
  const view = source('./certificate/certificate-view.tsx');
  assert.match(
    view,
    /import \{[^}]*\bprintCertificate\b[^}]*\} from '\.\/print'/,
  );
  assert.match(
    view,
    /import \{[^}]*\bcertificateVerifyAddress\b[^}]*\} from '\.\/print'/,
  );
  assert.match(view, /printCertificate\(window\)/);
  assert.match(view, /'unsupported'/);
  assert.match(view, /t\.downloadUnsupported/);
  assert.match(view, /certificateVerifyAddress\(/);
  const origins = [...view.matchAll(/window\.location\.origin/g)];
  assert.ok(origins.length > 0, 'reads window.location.origin');
  const effects = effectRanges(view);
  for (const m of origins)
    assert.ok(
      effects.some(([s, e]) => (m.index ?? 0) > s && (m.index ?? 0) < e),
      'window.location.origin only inside useEffect',
    );
});

test('AC10 (round 2): each unsupported Download press announces the message again', () => {
  const view = source('./certificate/certificate-view.tsx');
  // A counter goes up on each unsupported result and back to 0 otherwise.
  assert.match(
    view,
    /setPrintNotice\(\(count\) =>\s*\(?result === 'unsupported' \? count \+ 1 : 0\)?\)/,
  );
  // The message is keyed by that counter inside the stable live region, so
  // each press replaces the node and the region announces it again.
  assert.match(
    view,
    /<p className="hint" aria-live="polite">\s*\{printNotice > 0 \? \(\s*<span key=\{printNotice\}>\{t\.downloadUnsupported\}<\/span>/,
  );
  // printCertificate is called once per press, outside the state updater.
  assert.match(
    view,
    /const result = printCertificate\(window\);\s*setPrintNotice\(/,
  );
});

// --- AC11: no dependency, no PDF library, no PWA ------------------------------------------

test('AC11: no new dependency, no PDF library and no PWA files', () => {
  const pkg = JSON.parse(source('../package.json')) as {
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
  const certificateSources = `${sourcesIn('./certificate/')}\n${sourcesIn('./certificates/')}`;
  assert.doesNotMatch(
    certificateSources,
    /pdf-lib|jspdf|html2canvas|puppeteer|pdfmake|react-pdf/i,
  );
  for (const path of [
    './manifest.json',
    './manifest.webmanifest',
    './manifest.ts',
    './manifest.js',
    './sw.js',
    '../public/manifest.json',
    '../public/manifest.webmanifest',
    '../public/sw.js',
  ])
    assert.equal(existsSync(new URL(path, import.meta.url)), false, path);
  assert.doesNotMatch(
    sourcesIn('./'),
    new RegExp(['serviceWorker', 'register'].join('\\s*\\.\\s*')),
  );
});

// --- AC12-AC15: styles.css -----------------------------------------------------------

const header = '/* Certificate document and print (#127, 36b)';
const css = () => source('./styles.css');
const section = () => {
  const all = css();
  const start = all.indexOf(header);
  assert.ok(start >= 0, `styles.css has a section "${header}"`);
  assert.equal(all.indexOf(header, start + 1), -1, 'only one #127 section');
  const after = all.slice(start + header.length);
  const next = /\n\/\* [^\n]*\(#(?!127\b)\d+/.exec(after);
  const end = next ? start + header.length + next.index : all.length;
  return { all, start, end, text: all.slice(start, end) };
};
const withoutComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '');
// The text of the block opened by the first match of `opener`.
const blockAfter = (text: string, opener: RegExp) => {
  const m = opener.exec(text);
  if (!m) return null;
  const open = text.indexOf('{', m.index);
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1;
    else if (text[i] === '}' && (depth -= 1) === 0)
      return text.slice(open + 1, i);
  }
  return null;
};

test('AC12: the #127 section holds the screen layout and the print rules', () => {
  const { all, start, end, text } = section();
  const rules = withoutComments(text);
  // Every new selector and at-rule lives in this one section.
  for (const needle of [
    '.certificate-layout',
    '.certificate-document',
    '.certificate-side',
    '.certificate-attribution',
    '@media print',
    '@page',
  ]) {
    assert.ok(rules.includes(needle), `${needle} in the #127 section`);
    const outside = withoutComments(all.slice(0, start) + all.slice(end));
    assert.equal(outside.includes(needle), false, `${needle} only there`);
  }
  // Screen: two columns from 1050px, the double border, the name wraps.
  const wide = blockAfter(rules, /@media \(min-width:\s*1050px\)/);
  assert.ok(wide, '@media (min-width: 1050px) in the section');
  assert.match(wide, /\.certificate-layout[^{]*\{[^}]*grid-template-columns/);
  assert.match(rules, /border:\s*6px double var\(--accent\)/);
  assert.match(rules, /overflow-wrap:\s*anywhere/);
  // The verify address has no spaces, so its own rule lets it wrap (round 2).
  assert.match(
    rules,
    /\.certificate-document-verify(\s+bdi)?\s*\{[^}]*overflow-wrap:\s*anywhere/,
    'the verify address wraps',
  );
  // Print.
  const print = blockAfter(rules, /@media print/);
  assert.ok(print, '@media print block');
  assert.match(rules, /@page certificate\s*\{[^}]*size:\s*A4 landscape/);
  assert.match(rules, /@page certificate\s*\{[^}]*margin:\s*10mm/);
  assert.match(print, /page:\s*certificate/);
  // The body is on the named page too, so a node appended after the shell
  // (Next.js's route announcer) cannot force a blank second page (round 2).
  assert.match(
    print,
    /html:has\(\.certificate-document\) body\s*\{[^}]*page:\s*certificate/,
  );
  assert.match(print, /break-inside:\s*avoid/);
  assert.match(print, /(^|[^-])print-color-adjust:\s*exact/);
  assert.match(print, /-webkit-print-color-adjust:\s*exact/);
  assert.match(print, /display:\s*none/);
  assert.match(print, /:has\([^)]*\.certificate-document/);
  assert.match(print, /\.certificate-side[^{]*\{[^}]*display:\s*none/);
  assert.match(print, /\.certificate-document[^{]*\{[^}]*inline-size:\s*100%/);
  assert.doesNotMatch(
    print,
    /visibility:\s*hidden/,
    'display: none, not hidden',
  );
});

test('AC13: the #127 section uses only defined theme variables for colour', () => {
  const { all, text } = section();
  const rules = withoutComments(text);
  assert.doesNotMatch(rules, /#[0-9a-f]{3,8}\b/i, 'no hex colour');
  assert.doesNotMatch(rules, /\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/i);
  const named =
    /\b(white|black|red|green|blue|yellow|orange|purple|pink|gray|grey|silver|navy|teal|maroon|olive|lime|aqua|fuchsia|brown|gold|beige|ivory|azure|coral|crimson|indigo|khaki|lavender|magenta|cyan|tan|violet|snow|linen|whitesmoke|ghostwhite)\b/i;
  for (const m of rules.matchAll(/([a-z-]+)\s*:\s*([^;{}]+)/g)) {
    if (!/color|background|border|outline|fill|stroke|shadow/.test(m[1]))
      continue;
    assert.doesNotMatch(m[2], named, `${m[1]}: ${m[2]}`);
  }
  const root = /(?:^|\n):root\s*\{([^}]*)\}/.exec(all)?.[1] ?? '';
  const used = new Set(
    [...rules.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1]),
  );
  assert.ok(used.size > 0, 'uses theme variables');
  for (const name of used)
    assert.match(root, new RegExp(`${name}\\s*:`), `${name} is in :root`);
});

test('AC14: the #127 section uses logical properties only', () => {
  const rules = withoutComments(section().text);
  const physical =
    /(?:^|[;{\s])(margin-(?:left|right|top|bottom)|padding-(?:left|right|top|bottom)|border-(?:left|right|top|bottom)(?:-[a-z]+)?|left|right|top|bottom|(?:min-|max-)?(?:width|height))\s*:/;
  for (const line of rules.split('\n'))
    assert.doesNotMatch(line, physical, line.trim());
  assert.doesNotMatch(rules, /float:\s*(left|right)/);
  assert.doesNotMatch(rules, /text-align:\s*(left|right)/);
});

// Normalised `name:value` lines of a token block. #80 (AC23) adds the
// --skill-* course colours to both blocks; their values are pinned by
// roadmap-stage-model.test.ts. #81 (Q3) adds --player-stage and
// --on-player-stage; their values are pinned by lesson-workspace.test.ts.
// Only those are left out here and every other token stays pinned by the
// #127 digests.
const tokens = (body: string) =>
  [...body.matchAll(/(color-scheme|--[\w-]+)\s*:\s*([^;]+);/g)]
    .filter((m) => !/^--(?:skill-|player-stage$|on-player-stage$)/.test(m[1]))
    .map((m) => `${m[1]}:${m[2].trim()}`);
const digest = (lines: string[]) =>
  createHash('sha256').update(lines.join('\n')).digest('hex');
// Digests of the :root and dark token blocks on main a6fea5a (values
// unchanged; the reviewer also reads the diff).
const lightThemeDigest =
  'f9f243acde5533735dad5a497a01f09f65ddb1ad8cfc931fb5489aa314de3dea';
const darkThemeDigest =
  '8a09d518a8e0a33b9c8a0cc0933dceccf47309aef2ee9edf64d67d97a35037bd';

test('AC15: the dark token block is wrapped in @media screen with the same tokens, and :root is unchanged', () => {
  const all = css();
  const bare = all.match(/html\[data-theme=['"]dark['"]\]\s*\{/g) ?? [];
  assert.equal(bare.length, 1, 'one dark token block');
  const wrapped =
    /@media screen\s*\{\s*html\[data-theme=['"]dark['"]\]\s*\{([^}]*)\}\s*\}/.exec(
      all,
    );
  assert.ok(wrapped, 'html[data-theme=dark] { ... } inside @media screen');
  const dark = tokens(wrapped[1]);
  assert.deepEqual(
    dark.map((line) => line.slice(0, line.indexOf(':'))),
    [
      'color-scheme',
      '--bg',
      '--surface',
      '--surface-container-low',
      '--surface-container',
      '--surface-container-high',
      '--text',
      '--muted',
      '--border',
      '--accent',
      '--accent-hover',
      '--accent-soft',
      '--secondary-container',
      '--on-secondary-container',
      '--outline',
      '--warning',
      '--warning-soft',
      '--success',
      '--success-soft',
      '--danger',
      '--danger-soft',
      '--focus',
    ],
  );
  assert.equal(digest(dark), darkThemeDigest, 'dark token values unchanged');
  const root = /(?:^|\n):root\s*\{([^}]*)\}/.exec(all);
  assert.ok(root, ':root block');
  assert.equal(digest(tokens(root[1])), lightThemeDigest, ':root unchanged');
});

// --- AC16: no hidden or bidi control characters --------------------------------------------

test('AC16: the new and changed files have no invisible or bidi control characters', () => {
  const hidden = /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/u;
  for (const path of [
    './certificate/certificate-document.tsx',
    './certificate/print.ts',
    './certificate/certificate-view.tsx',
    './certificate/certificate-text.ts',
    './styles.css',
    './certificate-print.test.ts',
  ]) {
    assert.ok(
      existsSync(new URL(path, import.meta.url)),
      `${path} is missing (#127 not implemented yet)`,
    );
    const at = [...source(path)].findIndex((ch) => hidden.test(ch));
    assert.equal(at, -1, `${path}: hidden character at code point ${at}`);
  }
});
