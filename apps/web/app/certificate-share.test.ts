import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { certificateShare } from './test-pins';

// #128 (36c) AC21-AC25, AC28, AC30: the share card on /certificate, the
// certificateShareAddress helper, setShareAction / setCertificateShare /
// viewSharedCertificate, the new text keys and the #128 CSS section.
// Spec: .abdy/jobs/128/spec.md. The public page /certificates/share/[code]
// and the shared per-visitor limit (AC26, AC27) are in
// certificate-share-page.test.ts.
// Contract (beyond the spec text):
// - CertificateView keeps its props ({ locale, me, actions }); the share
//   action is either `actions.setShare(enabled)` or setShareAction imported
//   from ./actions. Both are accepted here.
// - setShareAction(enabled) resolves to { share } or { error: <kind> }, where
//   kind is the api-client CertificateError (invalid_request when the input
//   is not a boolean).
// - setCertificateShare(enabled) resolves to the usual CertificateResult:
//   { ok: true, data: { share } } | { ok: false, error }.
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
const nextHeaders = requireHere.resolve('next/headers');
requireHere.cache[nextHeaders] = {
  id: nextHeaders,
  filename: nextHeaders,
  loaded: true,
  exports: {
    cookies: async () => ({ get: () => undefined, set: () => undefined }),
    headers: async () => new Headers(),
  },
} as never;

type Mod = Record<string, unknown>;
const load = (path: string) => import(path) as Promise<Mod>;
async function exported<T>(path: string, name: string): Promise<T> {
  const mod = await load(path);
  assert.equal(typeof mod[name], 'function', `${path} exports ${name}`);
  return mod[name] as T;
}
const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');
// Source facts, with short failure messages (no source dump).
const has = (src: string, re: RegExp, message = String(re)) =>
  assert.ok(re.test(src), message);
const lacks = (src: string, re: RegExp, message = `not ${String(re)}`) =>
  assert.ok(!re.test(src), message);
const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replaceAll('&#x27;', "'")
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&')
    .replace(/\s+/g, ' ');
const longDate = (iso: string, locale: 'en' | 'ar') =>
  new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en', {
    dateStyle: 'long',
    timeZone: 'UTC',
  }).format(new Date(iso));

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
    'g',
  );
const countClass = (html: string, name: string) =>
  [...html.matchAll(classRe(name))].length;
const hasClass = (html: string, name: string) => countClass(html, name) > 0;
function byClass(html: string, name: string): string {
  const match = classRe(name).exec(html);
  assert.ok(match, `no .${name}`);
  return outer(html, match.index);
}
const indexOfClass = (html: string, name: string) =>
  html.search(new RegExp(classRe(name).source));
const openTag = (html: string, name: string) => {
  const match = classRe(name).exec(html);
  if (!match) return '';
  return html.slice(match.index).match(/^<[^>]*>/)?.[0] ?? '';
};

// --- Fixtures ----------------------------------------------------------------

const sample = '0123456789abcdefghjkmnpqrstvwxyz';
const display = '0123-4567-89AB-CDEF-GHJK-MNPQ-RSTV-WXYZ';
const shareSample = 'abcdefghjkmnpqrstvwxyz01';
const issuedAt = '2026-12-10T09:30:00.000Z';
const revokedAt = '2026-12-11T10:00:00.000Z';
const sharedAt = '2026-12-12T08:00:00.000Z';
type Locale = 'en' | 'ar';
const locales: Locale[] = ['en', 'ar'];
type Share =
  { enabled: false } | { enabled: true; shareCode: string; sharedAt: string };
const off: Share = { enabled: false };
const on: Share = { enabled: true, shareCode: shareSample, sharedAt };
const issued = (status: 'active' | 'revoked', share?: Share) => ({
  state: 'issued' as const,
  certificate: {
    verificationCode: sample,
    printedName: 'Eslam Bahaa',
    status,
    issuedAt,
    revokedAt: status === 'revoked' ? revokedAt : null,
  },
  ...(share !== undefined && { share }),
});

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
async function render(me: unknown, locale: Locale = 'en') {
  const View = await exported<React.FC<Record<string, unknown>>>(
    './certificate/certificate-view',
    'CertificateView',
  );
  return renderToStaticMarkup(
    createElement(
      AppRouterContext.Provider,
      { value: router as never },
      createElement(View, { locale, me, actions }),
    ),
  )
    .replace(/<!-- -->/g, '')
    .replaceAll('&#x27;', "'")
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&');
}

// The new text keys, exactly as in spec §7.3 (dotted keys are nested).
const newText: [string, string, string][] = [
  ['shareTitle', 'Public link', 'الرابط العام'],
  ['shareLabel', 'Share a public link', 'مشاركة رابط عام'],
  [
    'shareDescription',
    'Off by default. Anyone with the link sees the status, your printed name and the issue date. Your verification code works whether the link is on or off.',
    'مُغلق افتراضيًا. يرى كل من لديه الرابط الحالة واسمك المطبوع وتاريخ الإصدار. يعمل رقم التحقق سواء كان الرابط مفعّلًا أم لا.',
  ],
  ['shareLinkLabel', 'Your public link', 'رابطك العام'],
  ['copyLink', 'Copy link', 'نسخ الرابط'],
  ['copyLinkLabel', 'Copy public link', 'نسخ الرابط العام'],
  ['linkCopied', 'Link copied.', 'تم نسخ الرابط.'],
  ['openLink', 'Open the public page', 'افتح الصفحة العامة'],
  [
    'shareOnHint',
    'Turning the link off stops it at once. Turning it on again makes a new link.',
    'إيقاف الرابط يوقفه فورًا، وتفعيله من جديد يُنشئ رابطًا جديدًا.',
  ],
  ['sharedOn', 'Link made on {date}.', 'أُنشئ الرابط في {date}.'],
  ['shareNowOn', 'Public link is on.', 'الرابط العام مفعّل.'],
  ['shareNowOff', 'Public link is off.', 'الرابط العام متوقف.'],
  [
    'shareRevoked',
    'A revoked certificate cannot be shared.',
    'لا يمكن مشاركة شهادة ملغاة.',
  ],
  [
    'offConfirmTitle',
    'Turn off the public link?',
    'هل تريد إيقاف الرابط العام؟',
  ],
  [
    'offConfirmBody',
    'The current link stops working at once and cannot be restored. If you turn sharing on again, you get a new link.',
    'سيتوقف الرابط الحالي فورًا ولا يمكن استعادته. إذا فعّلت المشاركة من جديد ستحصل على رابط جديد.',
  ],
  ['offConfirm', 'Turn off', 'إيقاف'],
  [
    'shareErrors.certificate_revoked',
    'A revoked certificate cannot be shared.',
    'لا يمكن مشاركة شهادة ملغاة.',
  ],
  [
    'shareErrors.certificate_not_issued',
    'Issue your certificate first.',
    'أصدِر شهادتك أولًا.',
  ],
  [
    'shareErrors.rate_limited',
    'Too many changes. Wait a minute and try again.',
    'تغييرات كثيرة. انتظر دقيقة ثم حاول مرة أخرى.',
  ],
  [
    'shareErrors.unavailable',
    'Sharing is not available right now.',
    'المشاركة غير متاحة حاليًا.',
  ],
  [
    'shareErrors.error',
    'Something went wrong. Try again.',
    'حدث خطأ. حاول مرة أخرى.',
  ],
  ['share.metaTitle', 'Shared certificate', 'شهادة مُشارَكة'],
  [
    'share.notFound',
    'This link does not work. It may have been turned off, or it may be wrong.',
    'هذا الرابط لا يعمل. ربما أُوقف أو أنه غير صحيح.',
  ],
  [
    'share.sharedBy',
    'Shared by the certificate holder, who can turn this link off at any time.',
    'شاركها صاحب الشهادة، ويمكنه إيقاف هذا الرابط في أي وقت.',
  ],
];
type Text = Record<string, unknown>;
async function text(locale: Locale): Promise<Text> {
  const { certificateText } = await load('./certificate/certificate-text');
  assert.ok(certificateText, 'certificateText');
  return (certificateText as Record<Locale, Text>)[locale];
}
const at = (t: Text, path: string): unknown =>
  path
    .split('.')
    .reduce<unknown>(
      (value, key) =>
        value && typeof value === 'object' ? (value as Text)[key] : undefined,
      t,
    );
const want = (key: string, locale: Locale) => {
  const row = newText.find(([k]) => k === key);
  assert.ok(row, `spec key ${key}`);
  return locale === 'en' ? row[1] : row[2];
};

// --- AC21: the share card, link off and on ----------------------------------

test('AC21: active with the link off shows one share card after the download card, with an h3, an unchecked switch, its label and description, and no link', async () => {
  for (const locale of locales) {
    const html = await render(issued('active', off), locale);
    assert.equal(countClass(html, 'certificate-share'), 1, `${locale}: one`);
    const side = byClass(html, 'certificate-side');
    const downloadAt = indexOfClass(side, 'certificate-download');
    const shareAt = indexOfClass(side, 'certificate-share');
    assert.ok(downloadAt > 0, `${locale}: download card in the side`);
    assert.ok(shareAt > downloadAt, `${locale}: share card after download`);
    assert.match(openTag(side, 'certificate-share'), /\bcertificate-card\b/);
    // A sibling card, not inside the download card.
    assert.equal(
      hasClass(byClass(side, 'certificate-download'), 'certificate-share'),
      false,
    );
    const card = byClass(side, 'certificate-share');
    const h3 = card.match(/<h3\b[^>]*>([\s\S]*?)<\/h3>/);
    assert.ok(h3, `${locale}: h3`);
    assert.equal(plain(h3[1]!).trim(), want('shareTitle', locale));
    const switches = [...card.matchAll(/<button\b[^>]*role="switch"[^>]*>/g)];
    assert.equal(switches.length, 1, `${locale}: one switch`);
    assert.match(switches[0]![0], /aria-checked="false"/);
    assert.doesNotMatch(switches[0]![0], /\sdisabled=""/, 'enabled');
    const page = plain(card);
    assert.ok(page.includes(want('shareLabel', locale)), `${locale}: label`);
    assert.ok(
      page.includes(want('shareDescription', locale)),
      `${locale}: description`,
    );
    assert.doesNotMatch(card, /<a\b/, `${locale}: no link while off`);
    assert.equal(card.includes('/certificates/share/'), false);
    assert.equal(html.includes(shareSample), false, 'no share code anywhere');
  }
});

test('AC21: active with the link on shows the checked switch, the isolated link, Copy, a polite live region, the open link and the date', async () => {
  for (const locale of locales) {
    const html = await render(issued('active', on), locale);
    assert.equal(countClass(html, 'certificate-share'), 1);
    const card = byClass(html, 'certificate-share');
    const switches = [...card.matchAll(/<button\b[^>]*role="switch"[^>]*>/g)];
    assert.equal(switches.length, 1, `${locale}: one switch`);
    assert.match(switches[0]![0], /aria-checked="true"/);
    const path = `/certificates/share/${shareSample}`;
    // The server render has no origin, so the link reads as the path.
    const bdi = [...card.matchAll(/<bdi\b([^>]*)>([^<]*)<\/bdi>/g)].filter(
      (m) => m[2]!.endsWith(path),
    );
    assert.equal(bdi.length, 1, `${locale}: the link in one <bdi>`);
    assert.match(bdi[0]![1]!, /\bdir="ltr"/);
    assert.match(bdi[0]![1]!, /\bclass="(?:[^"]*\s)?mono(?:\s[^"]*)?"/);
    const page = plain(card);
    assert.ok(page.includes(want('shareLinkLabel', locale)), 'link label');
    const copy = [...card.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)]
      .filter((m) => !/role="switch"/.test(m[1]!))
      .filter((m) => plain(m[2]!).trim() === want('copyLink', locale));
    assert.equal(copy.length, 1, `${locale}: one Copy button`);
    assert.match(
      copy[0]![1]!,
      new RegExp(`aria-label="${escapeRe(want('copyLinkLabel', locale))}"`),
    );
    assert.match(card, /aria-live="polite"/, `${locale}: live region`);
    const open = [...card.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].filter(
      (m) => plain(m[2]!).trim() === want('openLink', locale),
    );
    assert.equal(open.length, 1, `${locale}: the open link`);
    assert.match(open[0]![1]!, new RegExp(`href="[^"]*${escapeRe(path)}"`));
    assert.ok(page.includes(want('shareOnHint', locale)), 'on hint');
    assert.ok(
      page.includes(
        want('sharedOn', locale).replace('{date}', longDate(sharedAt, locale)),
      ),
      `${locale}: Link made on <date>`,
    );
    // The verification code never appears in the card.
    for (const code of [sample, display, sample.toUpperCase()])
      assert.equal(card.includes(code), false, `${locale}: ${code}`);
    assert.equal(page.includes(want('shareRevoked', locale)), false);
  }
});

test('AC21: the switch is the @elzero/ui Switch, labelled and described by its own text', async () => {
  const html = await render(issued('active', off));
  const card = byClass(html, 'certificate-share');
  const button = card.match(/<button\b[^>]*role="switch"[^>]*>/)![0];
  assert.match(button, /\bclass="ui-switch"/);
  const label = button.match(/aria-labelledby="([^"]+)"/)?.[1];
  const description = button.match(/aria-describedby="([^"]+)"/)?.[1];
  assert.ok(label && description, 'labelled and described');
  assert.ok(
    card.includes(`id="${label}">${want('shareLabel', 'en')}<`),
    'label id',
  );
  assert.ok(
    card.includes(`id="${description}">${want('shareDescription', 'en')}<`),
    'description id',
  );
});

// --- AC22: revoked and missing share ----------------------------------------

test('AC22: revoked with the link off disables the switch and says why; still no document or download card', async () => {
  for (const locale of locales) {
    const html = await render(issued('revoked', off), locale);
    for (const name of [
      'certificate-document',
      'certificate-download',
      'certificate-layout',
    ])
      assert.equal(hasClass(html, name), false, `${locale}: no .${name}`);
    assert.equal(countClass(html, 'certificate-share'), 1, `${locale}: card`);
    const summaryAt = indexOfClass(html, 'certificate-summary');
    const shareAt = indexOfClass(html, 'certificate-share');
    assert.ok(summaryAt >= 0 && shareAt > summaryAt, 'after the summary card');
    // A sibling of the summary card, not inside it.
    assert.equal(
      hasClass(byClass(html, 'certificate-summary'), 'certificate-share'),
      false,
    );
    const card = byClass(html, 'certificate-share');
    const button = card.match(/<button\b[^>]*role="switch"[^>]*>/)?.[0];
    assert.ok(button, `${locale}: switch`);
    assert.match(button, /aria-checked="false"/);
    assert.match(button, /\sdisabled=""/, `${locale}: disabled`);
    assert.ok(plain(card).includes(want('shareRevoked', locale)));
    assert.doesNotMatch(card, /<a\b/);
  }
});

test('AC22: revoked with the link on keeps the switch enabled so the learner can turn it off', async () => {
  for (const locale of locales) {
    const html = await render(issued('revoked', on), locale);
    assert.equal(hasClass(html, 'certificate-document'), false);
    assert.equal(hasClass(html, 'certificate-download'), false);
    const card = byClass(html, 'certificate-share');
    const button = card.match(/<button\b[^>]*role="switch"[^>]*>/)?.[0];
    assert.ok(button, `${locale}: switch`);
    assert.match(button, /aria-checked="true"/);
    assert.doesNotMatch(button, /\sdisabled=""/, `${locale}: enabled`);
    assert.ok(card.includes(`/certificates/share/${shareSample}`));
    assert.equal(card.includes(sample), false, 'no verification code');
  }
});

test('AC22: without `share` in /me there is no share card (a web ahead of the API)', async () => {
  for (const status of ['active', 'revoked'] as const)
    for (const locale of locales) {
      const html = await render(issued(status), locale);
      assert.equal(
        hasClass(html, 'certificate-share'),
        false,
        `${status} ${locale}`,
      );
      assert.doesNotMatch(html, /role="switch"/, `${status} ${locale}`);
    }
  for (const me of [
    { state: 'locked', fullTrackPercent: 40 },
    { state: 'eligible', suggestedName: 'Eslam Bahaa' },
    null,
  ])
    assert.equal(
      hasClass(await render(me), 'certificate-share'),
      false,
      JSON.stringify(me),
    );
});

// --- AC23: interaction facts from the source ---------------------------------

/** `src` with every useEffect(...) call removed (balanced parentheses). */
function withoutEffects(src: string): string {
  let out = '';
  let i = 0;
  for (;;) {
    const start = src.indexOf('useEffect(', i);
    if (start < 0) return out + src.slice(i);
    out += src.slice(i, start);
    let depth = 0;
    let j = start + 'useEffect'.length;
    for (; j < src.length; j++) {
      if (src[j] === '(') depth++;
      else if (src[j] === ')' && --depth === 0) break;
    }
    i = j + 1;
  }
}

/** What lies between the bracket at `open` and its match (exclusive). */
function balanced(src: string, open: number): string {
  const pair: Record<string, string> = { '(': ')', '{': '}', '[': ']' };
  const start = src[open]!;
  const end = pair[start];
  assert.ok(end, `no bracket at ${open}`);
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === start) depth++;
    else if (src[i] === end && --depth === 0) return src.slice(open + 1, i);
  }
  return src.slice(open + 1);
}
/** The body of the catch block around `await run()` in applyShare. */
function catchBlock(view: string): string {
  const at = view.indexOf('catch (error) {', view.indexOf('await run()'));
  assert.ok(at > 0, 'catch (error) after await run()');
  return balanced(view, view.indexOf('{', at));
}
/** The string items of `const <name>...= [ ... ];`. */
function arrayOf(src: string, name: string): string[] {
  const at = src.search(new RegExp(`const ${name}\\b[^=]*= \\[`));
  assert.ok(at >= 0, `const ${name}`);
  return [
    ...balanced(src, src.indexOf('[', src.indexOf('=', at))).matchAll(
      /'([^']+)'/g,
    ),
  ].map((m) => m[1]!);
}

test('AC23: turning off goes through a ModalDialog; turning on needs none; the switch is busy while saving', () => {
  const view = read('./certificate/certificate-view.tsx');
  // Round 5 (owner): the call also names the shown certificate (and, when
  // turning off, the shown link), so arguments may follow the switch value.
  const call = (value: boolean) =>
    new RegExp(
      `(?:setShareAction|actions\\.setShare)(?:!|\\?\\.)?\\(\\s*${value}\\b[^)]*\\)`,
    );
  has(view, call(true), 'setShareAction(true)');
  has(view, call(false), 'setShareAction(false)');
  has(view, /<ModalDialog[\s\S]*?title=\{t\.offConfirmTitle\}/);
  has(view, /\bt\.offConfirmBody\b/);
  has(view, /\bt\.offConfirm\b/);
  has(view, /<Switch\b[\s\S]*?\bbusy=\{/, 'Switch busy');
  has(view, /<Switch\b[\s\S]*?\bdisabled=\{/, 'Switch disabled');
  has(view, /import \{[^}]*\bSwitch\b[^}]*\} from '@elzero\/ui'/);
  // Only one dialog asks before turning off: setShare(false) is never the
  // switch's own handler.
  const switchTag = view.match(/<Switch\b[\s\S]*?\/>/)?.[0] ?? '';
  assert.ok(switchTag, '<Switch ... />');
  lacks(switchTag, call(false), 'no direct turn-off');
  // The view keeps its props (36b/85b pin them).
  has(
    view,
    /export function CertificateView\(\{\s*locale,\s*me,\s*actions,\s*\}/,
  );
  // The page or the view wires the server action.
  assert.ok(
    /setShareAction/.test(read('./certificate/page.tsx')) ||
      /import \{[^}]*\bsetShareAction\b[^}]*\} from '\.\/actions'/.test(view),
    'setShareAction is wired',
  );
});

test('AC23: window.location.origin is read only inside an effect, and Copy uses certificateShareAddress', () => {
  const view = read('./certificate/certificate-view.tsx');
  lacks(
    withoutEffects(view),
    /window\.location/,
    'no window.location during render or in handlers',
  );
  has(
    view,
    /import \{[^}]*\bcertificateShareAddress\b[^}]*\} from '\.\/share'/,
  );
  has(view, /certificateShareAddress\(/);
  // The 36a copy of the verification code stays, plus a copy of the link.
  const writes = [...view.matchAll(/navigator\.clipboard\.writeText\(/g)];
  assert.ok(writes.length >= 2, 'a second clipboard write for the link');
  has(view, /await navigator\.clipboard\.writeText\(display\);/);
  lacks(view, /console\.|localStorage|sessionStorage/);
});

// --- Round 2: fresh /me after issuing, focus after a disabling change -------

type ShownShare = (me: unknown, local: unknown) => Share | undefined;
type SwitchDisabled = (active: boolean, share: Share | undefined) => boolean;

test('AC21 (round 2): eligible then issued on the same page shows the share card from the fresh /me, without a reload', async () => {
  const shownShare = await exported<ShownShare>(
    './certificate/share',
    'shownShare',
  );
  // The page opens eligible: no share state, no card.
  const eligible = { state: 'eligible' as const, suggestedName: 'Eslam' };
  assert.equal(shownShare(eligible, null), undefined);
  // router.refresh() after issuing brings an issued /me with `share`.
  const fresh = issued('active', off);
  assert.deepEqual(shownShare(fresh, null), off);
  // Even if a change had been recorded over the eligible /me, the fresh /me
  // wins.
  assert.deepEqual(shownShare(fresh, { me: eligible, share: on }), off);
  // A /me without `share` (an API behind the web) still shows no card.
  assert.equal(shownShare(issued('active'), null), undefined);
  assert.equal(shownShare(null, null), undefined);
  // And the card renders for that fresh /me.
  for (const locale of locales) {
    const html = await render(fresh, locale);
    assert.equal(countClass(html, 'certificate-share'), 1, `${locale}: card`);
  }
});

test('AC21 (round 2): a change made on the page stays while /me is the same, and a later fresh /me replaces it', async () => {
  const shownShare = await exported<ShownShare>(
    './certificate/share',
    'shownShare',
  );
  const first = issued('active', off);
  // The learner turned the link on over `first`: re-renders keep it.
  assert.deepEqual(shownShare(first, { me: first, share: on }), on);
  // An equal-looking but newer /me from the server replaces it.
  const later = issued('active', off);
  assert.deepEqual(shownShare(later, { me: first, share: on }), off);
  const laterOn = issued('active', on);
  assert.deepEqual(shownShare(laterOn, { me: first, share: off }), on);
});

test('AC21 (round 2): the view derives the card from shownShare, ties a change to the /me shown when it returns, and never seeds state from me.share', () => {
  const view = read('./certificate/certificate-view.tsx');
  has(
    view,
    /import \{[^}]*\bshownShare\b[^}]*\} from '\.\/share'/,
    'imports shownShare',
  );
  has(view, /const share = shownShare\(me, localShare\);/);
  has(
    view,
    /useEffect\(\(\) => \{\s*shownMe\.current = me;\s*\}, \[me\]\);/,
    'the /me ref follows the prop',
  );
  has(
    view,
    /setLocalShare\(\{ me: shownMe\.current, share: result\.share \}\)/,
    'a change is tied to the /me shown when it came back',
  );
  lacks(
    view,
    /useState<[^>]*CertificateShare[^>]*>\(\s*me\?\.state === 'issued'/,
    'no state seeded once from me.share',
  );
});

test('spec 7.1 (round 3, round 6): a share action that rejects shows the unknown Banner, refreshes and keeps the switch', () => {
  const view = read('./certificate/certificate-view.tsx');
  has(
    view,
    /import \{[^}]*\bunstable_rethrow\b[^}]*\} from 'next\/navigation'/,
    'imports unstable_rethrow',
  );
  // #176: the catch may first check that the answer still applies (AC2) and
  // records the intent with the unknown error (AC4), so only the order is
  // pinned here: rethrow Next errors, else the unknown Banner and a fresh
  // /me, no state change.
  has(view, /try \{\s*result = await run\(\);\s*\} catch \(error\) \{/);
  const caught = catchBlock(view);
  has(caught, /^\s*unstable_rethrow\(error\);/, 'rethrow Next errors first');
  has(caught, /'unknown'/, 'the unknown Banner');
  has(caught, /router\.refresh\(\);/, 'a fresh /me');
  has(caught, /return;\s*$/, 'and nothing else');
  lacks(
    caught,
    /setLocalShare/,
    'a rejected action does not change the switch',
  );
});

test('AC22 (round 2): shareSwitchDisabled is true only for a revoked certificate whose link is off', async () => {
  const disabled = await exported<SwitchDisabled>(
    './certificate/share',
    'shareSwitchDisabled',
  );
  assert.equal(disabled(true, off), false);
  assert.equal(disabled(true, on), false);
  assert.equal(disabled(false, on), false);
  assert.equal(disabled(false, off), true);
});

test('AC22 (round 2): turning off a revoked link moves focus to the focusable revoked note, not the page body', async () => {
  // The note is in the card and can take focus by script only.
  for (const locale of locales) {
    const card = byClass(
      await render(issued('revoked', off), locale),
      'certificate-share',
    );
    const note = [...card.matchAll(/<p\b[^>]*>([^<]*)<\/p>/g)].find(
      (m) => m[1] === want('shareRevoked', locale),
    );
    assert.ok(note, `${locale}: revoked note`);
    assert.match(note[0], /\btabindex="-1"/, `${locale}: tabindex -1`);
  }
  // An active card has no such note.
  assert.doesNotMatch(
    byClass(await render(issued('active', off)), 'certificate-share'),
    /tabindex="-1"/,
  );
  const view = read('./certificate/certificate-view.tsx');
  // The switch and the note follow the same rule.
  has(view, /disabled=\{shareSwitchDisabled\(active, share\)\}/);
  has(
    view,
    /\{shareSwitchDisabled\(active, share\) && \(\s*<p className="hint" ref=\{shareNote\} tabIndex=\{-1\}>\s*\{t\.shareRevoked\}/,
  );
  // A change whose answer disables the switch asks for the move, and an
  // effect on the new share state makes it once.
  has(
    view,
    /focusShareNote\.current = shareSwitchDisabled\(active, result\.share\);/,
  );
  has(
    view,
    /useEffect\(\(\) => \{\s*if \(!focusShareNote\.current\) return;\s*focusShareNote\.current = false;\s*shareNote\.current\?\.focus\(\);\s*\}, \[share\]\);/,
  );
});

// --- AC24: certificateShareAddress --------------------------------------------

test('AC24: certificateShareAddress makes the absolute link from a bare origin, else the path', async () => {
  const address = await exported<(o: string | null, c: string) => string>(
    './certificate/share',
    'certificateShareAddress',
  );
  const path = `/certificates/share/${shareSample}`;
  assert.equal(
    address('https://elc.example', shareSample),
    `https://elc.example${path}`,
  );
  assert.equal(
    address('http://localhost:3000', shareSample),
    `http://localhost:3000${path}`,
  );
  for (const origin of [
    null,
    '',
    'javascript:alert(1)',
    'https://a.example/x',
    'https://u:p@a.example',
    'https://a.example?x=1',
    'https://a.example#x',
    'ftp://a.example',
    'not a url',
  ])
    assert.equal(address(origin, shareSample), path, String(origin));
  for (const origin of [null, 'https://elc.example', 'https://a.example/x'])
    assert.doesNotMatch(
      address(origin, shareSample),
      /[0-9a-z]{32}/i,
      'never a 32-character code',
    );
});

// --- AC25: the server action and the api-client calls ----------------------------

type Call = { url: string; init: RequestInit };
const realFetch = globalThis.fetch;
after(() => {
  globalThis.fetch = realFetch;
});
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
    session.value = sessionValue;
  }
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const problem = (code: string) => ({ code, message: 'x', requestId: 'r' });
const onBody = { share: on };
const offBody = { share: off };

test('AC25: setShareAction refuses anything but a boolean with invalid_request and no API call', async () => {
  const action = await exported<(v: unknown) => Promise<unknown>>(
    './certificate/actions',
    'setShareAction',
  );
  for (const value of ['true', 1, 0, null, undefined, {}, [], 'on']) {
    const { result, calls } = await withFetch(
      () => json(200, onBody),
      () => action(value),
    );
    assert.deepEqual(result, { error: 'invalid_request' }, String(value));
    assert.equal(calls.length, 0, `${String(value)}: no API call`);
    // Round 5: also with a valid certificate and link named.
    const named = await withFetch(
      () => json(200, onBody),
      () =>
        (action as (...v: unknown[]) => Promise<unknown>)(
          value,
          sample,
          shareSample,
        ),
    );
    assert.deepEqual(named.result, { error: 'invalid_request' });
    assert.equal(named.calls.length, 0);
  }
});

test('AC25: setShareAction(true) and (false) send one PUT with a JSON body and the learner token, and return the share', async () => {
  const action = await exported<
    (e: unknown, v: unknown, s?: unknown) => Promise<unknown>
  >('./certificate/actions', 'setShareAction');
  for (const [enabled, body] of [
    [true, onBody],
    [false, offBody],
  ] as const) {
    const { result, calls } = await withFetch(
      () => json(200, body),
      () => action(enabled, sample, shareSample),
    );
    assert.equal(calls.length, 1, `${enabled}: one call`);
    const [call] = calls;
    assert.equal(call!.url, 'http://api.test/v1/certificates/me/share');
    assert.equal(call!.init.method, 'PUT');
    const headers = new Headers(call!.init.headers);
    assert.equal(headers.get('authorization'), `Bearer ${sessionValue}`);
    assert.match(headers.get('content-type') ?? '', /^application\/json/);
    // Round 5 (owner): the shown certificate, and the shown link when off.
    assert.deepEqual(
      JSON.parse(String(call!.init.body)),
      enabled
        ? { enabled, verificationCode: sample }
        : { enabled, verificationCode: sample, shareCode: shareSample },
    );
    assert.equal(call!.init.cache, 'no-store');
    assert.ok(call!.init.signal, 'timeout signal');
    assert.deepEqual(result, body, `${enabled}: the share`);
  }
});

test('AC25: setCertificateShare maps certificate_revoked, certificate_not_issued, limits, outages and bad bodies', async () => {
  const setShare = await exported<(u: unknown) => Promise<unknown>>(
    './api-client',
    'setCertificateShare',
  );
  const update = { enabled: true, verificationCode: sample };
  const cases: [() => Response | Promise<Response>, unknown][] = [
    [() => json(200, onBody), { ok: true, data: onBody }],
    [
      () => json(409, problem('certificate_revoked')),
      { ok: false, error: 'certificate_revoked' },
    ],
    [
      () => json(409, problem('certificate_not_issued')),
      { ok: false, error: 'certificate_not_issued' },
    ],
    [
      () => json(429, problem('rate_limited')),
      { ok: false, error: 'rate_limited' },
    ],
    [
      () => json(400, problem('invalid_request')),
      { ok: false, error: 'invalid_request' },
    ],
    [
      () => json(503, problem('service_unavailable')),
      { ok: false, error: 'unavailable' },
    ],
    // A body that is not the strict { share } shape: the write may have
    // committed, so the outcome is unknown (round 6).
    [
      () => json(200, { share: on, verificationCode: sample }),
      { ok: false, error: 'unknown' },
    ],
    [
      () =>
        json(200, { share: { enabled: true, shareCode: sample, sharedAt } }),
      { ok: false, error: 'unknown' },
    ],
    [
      () => {
        throw new Error('network down');
      },
      { ok: false, error: 'unknown' },
    ],
  ];
  for (const [respond, expected] of cases)
    assert.deepEqual(
      (await withFetch(respond, () => setShare(update))).result,
      expected,
    );
  session.value = null;
  const signedOut = await withFetch(
    () => json(200, onBody),
    () => {
      session.value = null;
      return setShare(update);
    },
  );
  assert.deepEqual(signedOut.result, { ok: false, error: 'unauthenticated' });
  assert.equal(signedOut.calls.length, 0, 'no call without a session');
});

test('AC25: setShareAction passes the API error kinds on', async () => {
  const action = await exported<
    (e: unknown, v: unknown, s?: unknown) => Promise<unknown>
  >('./certificate/actions', 'setShareAction');
  for (const code of [
    'certificate_revoked',
    'certificate_not_issued',
    'rate_limited',
  ]) {
    const { result } = await withFetch(
      () => json(code === 'rate_limited' ? 429 : 409, problem(code)),
      () => action(true, sample),
    );
    assert.deepEqual(result, { error: code }, code);
  }
  const { result } = await withFetch(
    () => json(503, problem('service_unavailable')),
    () => action(false, sample, shareSample),
  );
  assert.deepEqual(result, { error: 'unavailable' });
});

test('AC25: viewSharedCertificate calls the public share route without the visitor token', async () => {
  const view = await exported<(code: string) => Promise<unknown>>(
    './api-client',
    'viewSharedCertificate',
  );
  const active = { status: 'active', printedName: 'Eslam Bahaa', issuedAt };
  const { result, calls } = await withFetch(
    () => json(200, active),
    () => view(shareSample),
  );
  assert.equal(calls.length, 1);
  assert.equal(
    calls[0]!.url,
    `http://api.test/v1/certificates/share/${shareSample}`,
  );
  assert.equal(new Headers(calls[0]!.init.headers).has('authorization'), false);
  assert.equal((calls[0]!.init.method ?? 'GET').toUpperCase(), 'GET');
  assert.equal(calls[0]!.init.cache, 'no-store');
  assert.ok(calls[0]!.init.signal, 'timeout signal');
  assert.deepEqual(result, active);
  const cases: [() => Response | Promise<Response>, unknown][] = [
    [
      () => json(200, { status: 'revoked', revokedAt }),
      { status: 'revoked', revokedAt },
    ],
    [() => json(404, problem('certificate_not_found')), 'not_found'],
    [() => json(429, problem('rate_limited')), 'rate_limited'],
    [() => json(503, problem('service_unavailable')), 'unavailable'],
    [() => json(500, problem('internal_error')), 'unavailable'],
    [() => json(200, { ...active, verificationCode: sample }), 'unavailable'],
    [
      () => {
        throw new Error('network down');
      },
      'unavailable',
    ],
  ];
  for (const [respond, expected] of cases)
    assert.deepEqual(
      (await withFetch(respond, () => view(shareSample))).result,
      expected,
    );
});

test('AC25: the api-client share calls log nothing and the PUT goes through certificateRequest', () => {
  const client = read('./api-client.ts');
  const from = client.indexOf('// Unofficial Full Track certificate (#36');
  assert.ok(from >= 0, 'certificate section');
  const section = client.slice(from);
  has(section, /export (?:const|async function) setCertificateShare/);
  has(section, /export async function viewSharedCertificate\(/);
  has(section, /certificateShareResponseSchema/);
  has(section, /'certificate_revoked'/);
  has(section, /'certificate_not_issued'/);
  has(section, /method: 'PUT'/);
  lacks(section, /console\./);
});

// --- AC28: text -----------------------------------------------------------------

test('AC28: every new key holds the spec text in both languages', async () => {
  assert.equal(newText.length, 24, 'the 24 rows of spec §7.3');
  for (const locale of locales) {
    const t = await text(locale);
    for (const [key, en, ar] of newText)
      assert.equal(at(t, key), locale === 'en' ? en : ar, `${locale} ${key}`);
  }
});

test('AC28: share and shareErrors hold exactly the new keys, the same in both languages', async () => {
  for (const locale of locales) {
    const t = await text(locale);
    assert.deepEqual(
      Object.keys((t.share ?? {}) as Text).sort(),
      ['metaTitle', 'notFound', 'sharedBy'],
      `${locale} share`,
    );
    assert.deepEqual(
      Object.keys((t.shareErrors ?? {}) as Text).sort(),
      [
        'certificate_not_issued',
        'certificate_revoked',
        // Round 5 (owner): a stale page and a changed link.
        'certificate_share_changed',
        'certificate_share_stale',
        'error',
        'rate_limited',
        'unavailable',
        // Round 6: a lost answer.
        'unknown',
        // #176 AC6: a lost answer the fresh /me does not confirm yet.
        'unknown_unconfirmed',
      ],
      `${locale} shareErrors`,
    );
  }
});

test('AC28: the new strings are not empty, claim nothing official, and the Arabic has no English', async () => {
  const en = await text('en');
  const ar = await text('ar');
  for (const [key] of newText) {
    const e = at(en, key);
    const a = at(ar, key);
    assert.ok(typeof e === 'string' && e.trim(), `en ${key}`);
    assert.ok(typeof a === 'string' && a.trim(), `ar ${key}`);
    assert.doesNotMatch(
      e as string,
      /official|accredit|seal|certified|Elzero Web School/i,
      `en ${key}`,
    );
    assert.doesNotMatch(
      a as string,
      /(?<!غير )رسمي|معتمد|اعتماد|ختم|أكاديمية الزيرو/,
      `ar ${key}`,
    );
    assert.doesNotMatch(
      (a as string).replace('{date}', ''),
      /[A-Za-z]/,
      `ar ${key}: no Latin letters`,
    );
    assert.match(a as string, /[\u0600-\u06ff]/, `ar ${key}: Arabic`);
    // {date} placeholders match.
    assert.equal(
      (e as string).includes('{date}'),
      (a as string).includes('{date}'),
      `${key}: {date}`,
    );
  }
});

// Every key and value of certificateText before #128, as on main 3bcfc9e:
// sha256 of JSON.stringify of the sorted [dotted path, value] pairs, with the
// #128 keys left out.
const newTopKeys = new Set([
  'shareTitle',
  'shareLabel',
  'shareDescription',
  'shareLinkLabel',
  'copyLink',
  'copyLinkLabel',
  'linkCopied',
  'openLink',
  'shareOnHint',
  'sharedOn',
  'shareNowOn',
  'shareNowOff',
  'shareRevoked',
  'offConfirmTitle',
  'offConfirmBody',
  'offConfirm',
  'shareErrors',
  'share',
]);
const existingDigest: Record<Locale, { count: number; digest: string }> = {
  en: {
    count: 76,
    digest: certificateShare.existingCopy.en,
  },
  ar: {
    count: 76,
    digest: certificateShare.existingCopy.ar,
  },
};
const pairs = (value: unknown, prefix = ''): [string, string][] =>
  value && typeof value === 'object'
    ? Object.entries(value).flatMap(([k, v]) => pairs(v, `${prefix}${k}.`))
    : [[prefix.slice(0, -1), String(value)]];

test('AC28: publicShows, publicAlways and every other existing key keep their exact text', async () => {
  for (const locale of locales) {
    const t = await text(locale);
    const old = pairs(t)
      .filter(([path]) => !newTopKeys.has(path.split('.')[0]!))
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    assert.equal(old.length, existingDigest[locale].count, `${locale} count`);
    assert.equal(
      createHash('sha256').update(JSON.stringify(old)).digest('hex'),
      existingDigest[locale].digest,
      `${locale}: existing keys unchanged`,
    );
    // And the #128 keys are all there.
    for (const key of newTopKeys) assert.ok(key in t, `${locale} ${key}`);
  }
});

// --- AC30: styles, dependencies, hidden characters ---------------------------------

const header128 = '/* Certificate share link (#128, 36c)';
const header86e = '/* Analytics restyle (86e of #86),';
const withoutComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
function section() {
  const all = read('./styles.css');
  const start = all.indexOf(header128);
  assert.ok(start >= 0, `styles.css has "${header128}"`);
  const rest = all.slice(start + header128.length);
  const next = rest.search(/\n\/\* [^\n]*\(#\d+/);
  return {
    all,
    start,
    text: next < 0 ? rest : rest.slice(0, next),
  };
}

test('AC30: the #128 CSS section exists once, after the 86e section, and styles the share card', () => {
  const { all, start, text: css } = section();
  assert.equal(all.split(header128).length, 2, 'one #128 section');
  const at86e = all.indexOf(header86e);
  assert.ok(at86e >= 0 && start > at86e, 'appended after the 86e section');
  const rules = withoutComments(css);
  assert.match(rules, /\.certificate-share\b/);
  assert.match(rules, /overflow-wrap:\s*anywhere/, 'the link wraps');
});

test('AC30: the #128 section uses only :root variables for colour and no literal colour', () => {
  const { all, text: css } = section();
  const rules = withoutComments(css);
  assert.doesNotMatch(rules, /#[0-9a-f]{3,8}\b/i, 'no hex colour');
  assert.doesNotMatch(rules, /\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/i);
  const named =
    /\b(white|black|red|green|blue|yellow|orange|purple|pink|gray|grey|silver|navy|teal|maroon|olive|lime|aqua|fuchsia|brown|gold|beige|ivory|azure|coral|crimson|indigo|khaki|lavender|magenta|cyan|tan|violet|snow|linen|whitesmoke|ghostwhite)\b/i;
  for (const m of rules.matchAll(/([a-z-]+)\s*:\s*([^;{}]+)/g)) {
    if (!/color|background|border|outline|fill|stroke|shadow/.test(m[1]!))
      continue;
    assert.doesNotMatch(m[2]!, named, `${m[1]}: ${m[2]}`);
  }
  const root = /(?:^|\n):root\s*\{([^}]*)\}/.exec(all)?.[1] ?? '';
  for (const m of rules.matchAll(/var\(\s*(--[\w-]+)/g))
    assert.match(root, new RegExp(`${m[1]}\\s*:`), `${m[1]} is in :root`);
});

test('AC30: the #128 section uses logical properties only', () => {
  const rules = withoutComments(section().text);
  const physical =
    /(?:^|[;{\s])(margin-(?:left|right|top|bottom)|padding-(?:left|right|top|bottom)|border-(?:left|right|top|bottom)(?:-[a-z]+)?|left|right|top|bottom|(?:min-|max-)?(?:width|height))\s*:/;
  for (const line of rules.split('\n'))
    assert.doesNotMatch(line, physical, line.trim());
  assert.doesNotMatch(rules, /float:\s*(left|right)/);
  assert.doesNotMatch(rules, /text-align:\s*(left|right)/);
});

test('AC30: no raw bidi or zero-width character in the new and changed web files', () => {
  const hidden = /[\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/u;
  for (const path of [
    './certificate/share.ts',
    './certificate/certificate-view.tsx',
    './certificate/certificate-text.ts',
    './certificate/actions.ts',
    './certificate/page.tsx',
    './certificates/share/[code]/page.tsx',
    './certificates/share/[code]/loading.tsx',
    './certificates/verify/verify-view.tsx',
    './api-client.ts',
    './shell-routes.ts',
    './content.ts',
    './styles.css',
    './certificate-share.test.ts',
    './certificate-share-page.test.ts',
  ]) {
    assert.ok(existsSync(new URL(path, import.meta.url)), `${path} exists`);
    const index = [...read(path)].findIndex((ch) => hidden.test(ch));
    assert.equal(index, -1, `${path}: hidden character at code point ${index}`);
  }
});

test('AC30: no new web dependency', () => {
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
  const share = existsSync(new URL('./certificate/share.ts', import.meta.url))
    ? read('./certificate/share.ts')
    : '';
  assert.ok(share, 'certificate/share.ts');
  for (const m of share.matchAll(/from '([^']+)'/g))
    assert.match(m[1]!, /^(@elzero\/shared|\.{1,2}\/.*)$/, m[1]);
  assert.doesNotMatch(share, /console\.|window|document/);
});

// --- Round 5 (owner): the switch is bound to the shown certificate and link ----

test('round 5: setShareAction needs the shown verification code, and the shown share code when turning off', async () => {
  const action = await exported<
    (e: unknown, v: unknown, s?: unknown) => Promise<unknown>
  >('./certificate/actions', 'setShareAction');
  for (const [label, run] of [
    ['on, no certificate', () => action(true, undefined)],
    ['on, a share code as certificate', () => action(true, shareSample)],
    ['on, display form', () => action(true, display)],
    ['off, no link', () => action(false, sample)],
    ['off, null link', () => action(false, sample, null)],
    ['off, a verification code as link', () => action(false, sample, sample)],
    ['off, no certificate', () => action(false, undefined, shareSample)],
  ] as const) {
    const { result, calls } = await withFetch(() => json(200, offBody), run);
    assert.deepEqual(result, { error: 'invalid_request' }, label);
    assert.equal(calls.length, 0, `${label}: no API call`);
  }
  // Turning on ignores a share code passed along.
  const { calls } = await withFetch(
    () => json(200, onBody),
    () => action(true, sample, shareSample),
  );
  assert.deepEqual(JSON.parse(String(calls[0]!.init.body)), {
    enabled: true,
    verificationCode: sample,
  });
});

test('round 5: certificate_share_stale and certificate_share_changed reach the view as their own kinds', async () => {
  const setShare = await exported<(u: unknown) => Promise<unknown>>(
    './api-client',
    'setCertificateShare',
  );
  const action = await exported<
    (e: unknown, v: unknown, s?: unknown) => Promise<unknown>
  >('./certificate/actions', 'setShareAction');
  for (const code of ['certificate_share_stale', 'certificate_share_changed']) {
    assert.deepEqual(
      (
        await withFetch(
          () => json(409, problem(code)),
          () => setShare({ enabled: true, verificationCode: sample }),
        )
      ).result,
      { ok: false, error: code },
    );
    assert.deepEqual(
      (
        await withFetch(
          () => json(409, problem(code)),
          () => action(false, sample, shareSample),
        )
      ).result,
      { error: code },
    );
  }
  const client = read('./api-client.ts');
  has(client, /'certificate_share_stale'/);
  has(client, /'certificate_share_changed'/);
});

test('round 5: the view sends the shown certificate and link, refreshes on a stale answer and applies nothing', () => {
  const view = read('./certificate/certificate-view.tsx');
  has(view, /const shownCode = certificate\.verificationCode;/);
  has(view, /setShareAction\(true, shownCode\)/);
  has(
    view,
    /const shownLink = share\?\.enabled \? share\.shareCode : null;/,
    'off names the shown link',
  );
  has(view, /setShareAction\(false, shownCode, shownLink\)/);
  // Never the share code as the certificate identifier.
  lacks(view, /setShareAction\(\s*(?:true|false),\s*share/);
  // Stale and changed answers: a warning Banner, a fresh /me, no new state.
  has(view, /'certificate_share_stale',\s*'certificate_share_changed',/);
  has(
    view,
    /if \(refreshShareKeys\.includes\(kind\)\) router\.refresh\(\);/,
    'refresh on a stale answer',
  );
  has(
    view,
    /tone=\{staleShareKeys\.includes\(shareError\) \? 'warning' : 'danger'\}/,
  );
  const errorBranch = view.slice(
    view.indexOf('const kind = shareErrorKeyOf('),
    view.indexOf(
      'router.refresh();',
      view.indexOf('const kind = shareErrorKeyOf('),
    ),
  );
  assert.ok(errorBranch.length > 0, 'error branch');
  lacks(errorBranch, /setLocalShare|setShareNotice/, 'nothing applied');
});

test('round 5: the stale and changed messages exist in both languages and claim nothing official', async () => {
  const keys = [
    'shareErrors.certificate_share_stale',
    'shareErrors.certificate_share_changed',
  ];
  const en = await text('en');
  const ar = await text('ar');
  for (const key of keys) {
    const e = at(en, key);
    const a = at(ar, key);
    assert.ok(typeof e === 'string' && e.trim(), `en ${key}`);
    assert.ok(typeof a === 'string' && a.trim(), `ar ${key}`);
    assert.match(e as string, /Nothing was changed/, `en ${key}`);
    assert.match(a as string, /لم يتغيّر شيء/, `ar ${key}`);
    assert.match(e as string, /refreshing/, `en ${key}: says it refreshes`);
    assert.doesNotMatch(
      e as string,
      /official|accredit|seal|certified|Elzero Web School/i,
    );
    assert.doesNotMatch(
      a as string,
      /(?<!غير )رسمي|معتمد|اعتماد|ختم|أكاديمية الزيرو/,
    );
    assert.doesNotMatch(a as string, /[A-Za-z]/, `ar ${key}: no Latin`);
    assert.doesNotMatch(
      `${e}${a}`,
      /[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/,
      'no hidden characters',
    );
  }
  assert.match(at(en, keys[0]!) as string, /another account/);
  assert.match(at(en, keys[1]!) as string, /another tab or device/);
});

// --- Round 6: a refresh warning goes with fresh data; a lost answer is unknown ---

type ShownShareError = (me: unknown, local: unknown) => string | null;

test('round 6: shownShareError keeps a refresh warning while the refresh is pending and drops it on fresh data', async () => {
  const shownShareError = await exported<ShownShareError>(
    './certificate/share',
    'shownShareError',
  );
  const shown = issued('active', on);
  assert.equal(shownShareError(shown, null), null, 'no error');
  for (const kind of [
    'certificate_share_stale',
    'certificate_share_changed',
    'certificate_not_issued',
    // #176 AC5: 'unknown' no longer drops on any fresh /me; its rules are in
    // the #176 section below.
  ]) {
    const local = { me: shown, kind, refresh: true };
    // The page still shows the /me the error came back over: pending.
    assert.equal(shownShareError(shown, local), kind, `${kind}: pending`);
    // router.refresh() brings a new /me object, even with the same data.
    assert.equal(
      shownShareError(issued('active', on), local),
      null,
      `${kind}: same data, fresh object`,
    );
    assert.equal(
      shownShareError(issued('active', off), local),
      null,
      `${kind}: changed link`,
    );
    assert.equal(
      shownShareError({ state: 'locked', fullTrackPercent: 10 }, local),
      null,
      `${kind}: another account`,
    );
    assert.equal(shownShareError(null, local), null, `${kind}: /me failed`);
  }
});

test('round 6: shownShareError never drops an unrelated error when fresh data arrives', async () => {
  const shownShareError = await exported<ShownShareError>(
    './certificate/share',
    'shownShareError',
  );
  const shown = issued('active', on);
  for (const kind of [
    'certificate_revoked',
    'rate_limited',
    'unavailable',
    'invalid_request',
    'error',
  ]) {
    const local = { me: shown, kind, refresh: false };
    assert.equal(shownShareError(shown, local), kind, `${kind}: same /me`);
    assert.equal(
      shownShareError(issued('active', on), local),
      kind,
      `${kind}: fresh /me`,
    );
    assert.equal(
      shownShareError(issued('revoked', off), local),
      kind,
      `${kind}: changed /me`,
    );
  }
});

test('round 6: the view derives the Banner from shownShareError and ties each error to the shown /me', () => {
  const view = read('./certificate/certificate-view.tsx');
  has(
    view,
    /import \{[^}]*\bshownShareError\b[^}]*\} from '\.\/share'/,
    'imports shownShareError',
  );
  has(view, /const shareError = shownShareError\(me, localShareError\);/);
  // #176 AC4: an unknown error may carry more fields after these.
  has(
    view,
    /setShareError\(\{\s*me: shownMe\.current,\s*kind,\s*refresh: refreshShareKeys\.includes\(kind\),/,
    'an error records the /me it came back over and whether it refreshes',
  );
  // The warning kinds: stale, changed, unknown and (#176 AC6) unknown but
  // not yet confirmed.
  assert.deepEqual(
    arrayOf(view, 'staleShareKeys').sort(),
    [
      'certificate_share_changed',
      'certificate_share_stale',
      'unknown',
      'unknown_unconfirmed',
    ],
    'staleShareKeys',
  );
  has(
    view,
    /const refreshShareKeys: CertificateShareErrorKey\[\] = \[\s*\.\.\.staleShareKeys,\s*'certificate_not_issued',\s*\];/,
  );
  // No effect clears the error; it is derived, so nothing else is cleared.
  lacks(view, /useEffect\(\(\) => \{[^}]*setShareError/);
  // The Banner shows only the derived error.
  has(view, /\{shareError && \(\s*<Banner/);
  has(view, /\{t\.shareErrors\[shareError\]\}/);
});

test('round 6: a share change whose answer is lost is unknown; definite refusals keep their kinds', async () => {
  const setShare = await exported<(u: unknown) => Promise<unknown>>(
    './api-client',
    'setCertificateShare',
  );
  const update = {
    enabled: false,
    verificationCode: sample,
    shareCode: shareSample,
  };
  const unknown: [string, () => Response | Promise<Response>][] = [
    [
      'network error',
      () => {
        throw new TypeError('fetch failed');
      },
    ],
    [
      'timeout',
      () => {
        throw new DOMException('The operation timed out.', 'TimeoutError');
      },
    ],
    ['500 internal_error', () => json(500, problem('internal_error'))],
    ['500 with no body', () => new Response(null, { status: 500 })],
    ['502 from a gateway', () => new Response('bad gateway', { status: 502 })],
    ['504 from a gateway', () => new Response(null, { status: 504 })],
    ['503 that is not the API', () => new Response(null, { status: 503 })],
    ['200 with no body', () => new Response(null, { status: 200 })],
    ['200 with another shape', () => json(200, { enabled: false })],
  ];
  for (const [label, respond] of unknown)
    assert.deepEqual(
      (await withFetch(respond, () => setShare(update))).result,
      { ok: false, error: 'unknown' },
      label,
    );
  const definite: [string, () => Response | Promise<Response>, string][] = [
    [
      'store not configured',
      () => json(503, problem('service_unavailable')),
      'unavailable',
    ],
    ['400', () => json(400, problem('invalid_request')), 'invalid_request'],
    ['401', () => json(401, problem('unauthorized')), 'unauthenticated'],
    ['404 without a code', () => new Response(null, { status: 404 }), 'failed'],
    [
      '409 revoked',
      () => json(409, problem('certificate_revoked')),
      'certificate_revoked',
    ],
    [
      '409 not issued',
      () => json(409, problem('certificate_not_issued')),
      'certificate_not_issued',
    ],
    [
      '409 stale',
      () => json(409, problem('certificate_share_stale')),
      'certificate_share_stale',
    ],
    [
      '409 changed',
      () => json(409, problem('certificate_share_changed')),
      'certificate_share_changed',
    ],
    ['429', () => json(429, problem('rate_limited')), 'rate_limited'],
  ];
  for (const [label, respond, error] of definite)
    assert.deepEqual(
      (await withFetch(respond, () => setShare(update))).result,
      { ok: false, error },
      label,
    );
});

test('round 6: getCertificate and issueCertificate keep their kinds for lost answers', async () => {
  const getCertificate = await exported<() => Promise<unknown>>(
    './api-client',
    'getCertificate',
  );
  const issueCertificate = await exported<(n: string) => Promise<unknown>>(
    './api-client',
    'issueCertificate',
  );
  const cases: [string, () => Response | Promise<Response>, string][] = [
    [
      'network error',
      () => {
        throw new TypeError('fetch failed');
      },
      'unavailable',
    ],
    ['500', () => json(500, problem('internal_error')), 'failed'],
    ['502', () => new Response(null, { status: 502 }), 'failed'],
    ['503', () => json(503, problem('service_unavailable')), 'unavailable'],
    ['200 with another shape', () => json(200, { state: 'x' }), 'failed'],
  ];
  for (const [label, respond, error] of cases) {
    assert.deepEqual(
      (await withFetch(respond, () => getCertificate())).result,
      { ok: false, error },
      `GET ${label}`,
    );
    assert.deepEqual(
      (await withFetch(respond, () => issueCertificate('Eslam Bahaa'))).result,
      { ok: false, error },
      `POST ${label}`,
    );
  }
});

test('round 6: setShareAction passes unknown on, and the view answers it with the warning and a fresh /me', async () => {
  const action = await exported<
    (e: unknown, v: unknown, s?: unknown) => Promise<unknown>
  >('./certificate/actions', 'setShareAction');
  for (const [enabled, respond] of [
    [
      true,
      () => {
        throw new TypeError('fetch failed');
      },
    ],
    [false, () => json(500, problem('internal_error'))],
  ] as const) {
    const { result } = await withFetch(respond, () =>
      enabled ? action(true, sample) : action(false, sample, shareSample),
    );
    assert.deepEqual(result, { error: 'unknown' }, `enabled ${enabled}`);
  }
  // A definite refusal is not unknown.
  const { result } = await withFetch(
    () => json(503, problem('service_unavailable')),
    () => action(true, sample),
  );
  assert.deepEqual(result, { error: 'unavailable' });
  const view = read('./certificate/certificate-view.tsx');
  // 'unknown' is a known share error kind (not folded into 'error').
  has(
    view,
    /const shareErrorKeys: CertificateShareErrorKey\[\] = \[[^\]]*'unknown',[^\]]*\];/,
  );
  // Neither the unknown nor any other error branch guesses a state.
  const errorBranch = view.slice(
    view.indexOf('const kind = shareErrorKeyOf('),
    view.indexOf('});', view.indexOf('const kind = shareErrorKeyOf(')),
  );
  assert.ok(errorBranch.length > 0, 'error branch');
  lacks(errorBranch, /setLocalShare|setShareNotice/, 'nothing applied');
});

test('round 6: the unknown message exists in both languages, says it refreshes and claims nothing official', async () => {
  const en = await text('en');
  const ar = await text('ar');
  const e = at(en, 'shareErrors.unknown');
  const a = at(ar, 'shareErrors.unknown');
  assert.equal(
    e,
    'The change may or may not have gone through. The page is refreshing to show the current state.',
  );
  assert.equal(
    a,
    'قد يكون التغيير تمّ وقد لا يكون. يجري تحديث الصفحة لعرض الحالة الحالية.',
  );
  assert.doesNotMatch(
    e as string,
    /official|accredit|seal|certified|Elzero Web School/i,
  );
  assert.doesNotMatch(
    a as string,
    /(?<!غير )رسمي|معتمد|اعتماد|ختم|أكاديمية الزيرو/,
  );
  assert.doesNotMatch(a as string, /[A-Za-z]/, 'ar: no Latin');
  assert.doesNotMatch(
    `${e}${a}`,
    /[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/,
    'no hidden characters',
  );
});

// --- #176: certificate share race cases -----------------------------------------
// Spec: .abdy/jobs/176/spec.md, AC1-AC8 (web).
// Contract (beyond the spec text):
// - share.ts exports answerApplies(sentCode, me) -> boolean.
// - The `unknown` LocalShareError carries `intent: 'on' | 'off'` and
//   `shareCode: string | null` (the share code the page showed when the
//   request was sent, or null). shownShareError keeps its (me, local)
//   signature.
// - The single recheck delay is a named constant whose name contains
//   RECHECK (for example SHARE_RECHECK_MS), in certificate-view.tsx or
//   share.ts.

type AnswerApplies = (sentCode: unknown, me: unknown) => boolean;
const otherCode = 'zyxwvtsrqpnmkjhgfedcba9876543210';
// An issued /me for another certificate (another account, or a new one).
const issuedOther = (share: Share = off) => {
  const me = issued('active', share);
  return {
    ...me,
    certificate: { ...me.certificate, verificationCode: otherCode },
  };
};
/** applyShare's body (the startSharing callback). */
function applyShareBody(view: string): string {
  const at = view.indexOf('const applyShare =');
  assert.ok(at >= 0, 'const applyShare');
  return balanced(view, view.indexOf('(', view.indexOf('startSharing', at)));
}

test('#176 AC1: answerApplies is true only for an issued /me naming the sent certificate', async () => {
  const answerApplies = await exported<AnswerApplies>(
    './certificate/share',
    'answerApplies',
  );
  assert.equal(answerApplies(sample, issued('active', off)), true, 'active');
  assert.equal(answerApplies(sample, issued('active', on)), true, 'link on');
  assert.equal(answerApplies(sample, issued('revoked', on)), true, 'revoked');
  assert.equal(answerApplies(sample, issued('active')), true, 'no share');
  assert.equal(answerApplies(sample, issuedOther()), false, 'another code');
  assert.equal(answerApplies(otherCode, issued('active', off)), false);
  assert.equal(
    answerApplies(sample, { state: 'locked', fullTrackPercent: 10 }),
    false,
    'locked',
  );
  assert.equal(
    answerApplies(sample, { state: 'eligible', suggestedName: 'Eslam' }),
    false,
    'eligible',
  );
  assert.equal(answerApplies(sample, null), false, '/me failed');
  // Never matched loosely.
  assert.equal(answerApplies(display, issued('active', off)), false, 'display');
  assert.equal(
    answerApplies(sample.toUpperCase(), issued('active', off)),
    false,
  );
  assert.equal(answerApplies(undefined, issued('active', off)), false);
  const src = read('./certificate/share.ts');
  has(src, /export (?:function answerApplies\(|const answerApplies\b)/);
});

test('#176 AC2: applyShare checks the answer against the certificate it was sent for before it applies anything', () => {
  const view = read('./certificate/certificate-view.tsx');
  has(
    view,
    /import \{[^}]*\banswerApplies\b[^}]*\} from '\.\/share'/,
    'imports answerApplies',
  );
  const body = applyShareBody(view);
  const sent = body.indexOf('await run()');
  assert.ok(sent > 0, 'await run() in applyShare');
  // Checked against the /me shown when the answer comes back, with the code
  // recorded when the request was sent (never the answer-time /me).
  const calls = [
    ...body.matchAll(/answerApplies\(\s*([\w.?]+)\s*,\s*([\w.?]+)\s*\)/g),
  ];
  assert.ok(calls.length > 0, 'answerApplies(sentCode, shownMe.current)');
  for (const [, code, me] of calls) {
    assert.equal(me, 'shownMe.current', 'checked against the shown /me');
    assert.doesNotMatch(code!, /^shownMe\b/, 'the sent code, not the shown');
  }
  // A false check returns at once.
  const guarded = (text: string) =>
    /if \(\s*!answerApplies\([^)]*\)\s*\)\s*(?:\{\s*)?return;/.test(text) ||
    [...text.matchAll(/const (\w+) = answerApplies\(/g)].some(([, name]) =>
      new RegExp(`if \\(\\s*!${name}\\s*\\)\\s*(?:\\{\\s*)?return;`).test(text),
    );
  const effect =
    /setLocalShare\(|setShareNotice\(|showShareError\(|setShareError\(|router\.refresh\(\)|focusShareNote\.current =/;
  const first = (text: string, re: RegExp) => {
    const m = re.exec(text);
    return m ? m.index : -1;
  };
  // The rejection: nothing before the check (the unknown Banner, refresh).
  const caught = catchBlock(body);
  const caughtEffect = first(caught, effect);
  if (caughtEffect >= 0) {
    const before = caught.slice(0, caughtEffect);
    assert.ok(guarded(before), 'a rejection is checked before it is shown');
  }
  // An answer ({ share } or { error }): nothing before the check.
  const afterCatch = body.slice(body.indexOf(caught) + caught.length + 1);
  const answerEffect = first(afterCatch, effect);
  assert.ok(answerEffect > 0, 'the answer branches');
  assert.ok(
    guarded(afterCatch.slice(0, answerEffect)),
    'an answer is checked before setLocalShare, the notice, the Banner, focus or refresh',
  );
  // The check comes before the success branch reads the answer.
  const check = first(afterCatch, /answerApplies\(|if \(\s*!\w+\s*\)/);
  assert.ok(
    check >= 0 && check < afterCatch.indexOf('result.share'),
    'checked before result.share is used',
  );
});

test('#176 AC3: when the answer applies it is still tied to the /me shown when it came back', () => {
  const view = read('./certificate/certificate-view.tsx');
  const body = applyShareBody(view);
  has(
    body,
    /setLocalShare\(\{ me: shownMe\.current, share: result\.share \}\)/,
    'a change is tied to the shown /me',
  );
  has(body, /setShareError\(\{\s*me: shownMe\.current,/, 'an error too');
  has(body, /setShareNotice\(result\.share\.enabled \? 'on' : 'off'\)/);
  has(
    body,
    /focusShareNote\.current = shareSwitchDisabled\(active, result\.share\)/,
  );
  has(body, /if \(refreshShareKeys\.includes\(kind\)\) router\.refresh\(\);/);
});

test('#176 AC4: an unknown error records the intent and the share code the page showed when it sent', () => {
  const src = read('./certificate/share.ts');
  const at = src.indexOf('export type LocalShareError');
  assert.ok(at >= 0, 'LocalShareError');
  const type = src.slice(at, src.indexOf(';\n\n', at) + 1 || undefined);
  has(type, /\bintent\??:\s*'on'\s*\|\s*'off'/, 'intent: on | off');
  has(type, /\bshareCode\??:\s*string\s*\|\s*null/, 'shareCode: string | null');
  const body = applyShareBody(read('./certificate/certificate-view.tsx'));
  const sent = body.indexOf('await run()');
  has(body, /\bintent\b/, 'applyShare records the intent');
  // The shown link is read before the request goes, not after the answer.
  const before = body.slice(0, sent);
  const outer = read('./certificate/certificate-view.tsx');
  assert.ok(
    /share\?\.enabled \? share\.shareCode : null/.test(before) ||
      /const applyShare = \([^)]*\b(?:intent|link|shareCode|sent)/.test(outer),
    'the shown share code is captured at send time',
  );
});

test('#176 AC5: shownShareError keeps unknown until a newer /me shows the outcome, else unknown_unconfirmed', async () => {
  const shownShareError = await exported<ShownShareError>(
    './certificate/share',
    'shownShareError',
  );
  // Turning on from a page that showed the link off.
  const sentOff = issued('active', off);
  const enable = {
    me: sentOff,
    kind: 'unknown',
    refresh: true,
    intent: 'on',
    shareCode: null,
  };
  assert.equal(shownShareError(sentOff, enable), 'unknown', 'same /me');
  assert.equal(
    shownShareError(issued('active', on), enable),
    null,
    'on: outcome shown',
  );
  assert.equal(
    shownShareError(issued('active', off), enable),
    'unknown_unconfirmed',
    'on: a fresh /me still off',
  );
  // Turning off from a page that showed the link on.
  const sentOn = issued('active', on);
  const disable = {
    me: sentOn,
    kind: 'unknown',
    refresh: true,
    intent: 'off',
    shareCode: shareSample,
  };
  assert.equal(shownShareError(sentOn, disable), 'unknown', 'same /me');
  assert.equal(
    shownShareError(issued('active', off), disable),
    null,
    'off: link off',
  );
  const another: Share = {
    enabled: true,
    shareCode: 'mnpqrstvwxyz0123456789ab',
    sharedAt,
  };
  assert.equal(
    shownShareError(issued('active', another), disable),
    null,
    'off: another link (the shown one is gone)',
  );
  assert.equal(
    shownShareError(issued('active', on), disable),
    'unknown_unconfirmed',
    'off: a fresh /me with the same link',
  );
  // A newer /me that is not issued, or names another certificate: gone.
  for (const local of [enable, disable]) {
    const label = `intent ${local.intent}`;
    assert.equal(shownShareError(null, local), null, `${label}: /me failed`);
    assert.equal(
      shownShareError({ state: 'locked', fullTrackPercent: 10 }, local),
      null,
      `${label}: locked`,
    );
    assert.equal(
      shownShareError({ state: 'eligible', suggestedName: 'Eslam' }, local),
      null,
      `${label}: eligible`,
    );
    assert.equal(
      shownShareError(issuedOther(off), local),
      null,
      `${label}: another certificate, off`,
    );
    assert.equal(
      shownShareError(issuedOther(on), local),
      null,
      `${label}: another certificate, on`,
    );
  }
  // The recheck: a first fresh /me without the outcome, then one with it.
  assert.equal(
    shownShareError(issued('active', off), enable),
    'unknown_unconfirmed',
  );
  assert.equal(shownShareError(issued('active', on), enable), null);
  // Every other kind keeps its rules (round 6).
  for (const kind of [
    'certificate_share_stale',
    'certificate_share_changed',
    'certificate_not_issued',
  ])
    assert.equal(
      shownShareError(issued('active', on), {
        me: sentOn,
        kind,
        refresh: true,
      }),
      null,
      `${kind}: fresh /me`,
    );
  for (const kind of ['certificate_revoked', 'rate_limited', 'unavailable'])
    assert.equal(
      shownShareError(issued('active', on), {
        me: sentOn,
        kind,
        refresh: false,
      }),
      kind,
      `${kind}: kept`,
    );
});

test('#176 AC6: unknown_unconfirmed exists in both languages, is a warning, and does not claim a refresh', async () => {
  const en = await text('en');
  const ar = await text('ar');
  const e = at(en, 'shareErrors.unknown_unconfirmed');
  const a = at(ar, 'shareErrors.unknown_unconfirmed');
  assert.ok(typeof e === 'string' && e.trim(), 'en');
  assert.ok(typeof a === 'string' && a.trim(), 'ar');
  assert.match(e as string, /confirm/i, 'en: could not be confirmed');
  assert.match(e as string, /may still/i, 'en: may still take effect');
  assert.match(e as string, /reload/i, 'en: a reload shows the state');
  assert.doesNotMatch(e as string, /refreshing/i, 'en: no refresh claim');
  assert.doesNotMatch(a as string, /يجري تحديث/, 'ar: no refresh claim');
  assert.notEqual(e, at(en, 'shareErrors.unknown'), 'en: its own text');
  assert.notEqual(a, at(ar, 'shareErrors.unknown'), 'ar: its own text');
  assert.doesNotMatch(
    e as string,
    /official|accredit|seal|certified|Elzero Web School/i,
  );
  assert.doesNotMatch(
    a as string,
    /(?<!غير )رسمي|معتمد|اعتماد|ختم|أكاديمية الزيرو/,
  );
  assert.doesNotMatch(a as string, /[A-Za-z]/, 'ar: no Latin');
  assert.match(a as string, /[؀-ۿ]/, 'ar: Arabic');
  assert.doesNotMatch(
    `${e}${a}`,
    /[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/,
    'no hidden characters',
  );
  // The key type grows with it.
  has(
    read('./certificate/certificate-text.ts'),
    /'unknown_unconfirmed'|unknown_unconfirmed:/,
  );
  // A warning, like the other refresh notices.
  assert.ok(
    arrayOf(
      read('./certificate/certificate-view.tsx'),
      'staleShareKeys',
    ).includes('unknown_unconfirmed'),
    'staleShareKeys',
  );
});

test('#176 AC7: one recheck after a named delay longer than the web timeout, cleared on unmount and on the next change, no loop', () => {
  const view = read('./certificate/certificate-view.tsx');
  const share = read('./certificate/share.ts');
  const timeout = Number(
    read('./api-client.ts')
      .match(/const timeoutMs = ([\d_]+);/)?.[1]
      ?.replace(/_/g, ''),
  );
  assert.ok(timeout > 0, 'the web timeout');
  const named = `${view}\n${share}`.match(
    /(?:export )?const (\w*RECHECK\w*) = ([\d_]+);/,
  );
  assert.ok(named, 'a named recheck delay');
  const [, name, value] = named;
  assert.ok(Number(value!.replace(/_/g, '')) > timeout, `${name} > ${timeout}`);
  // Exactly one timer, with that delay, and it only refreshes.
  const timers = [...view.matchAll(/setTimeout\(/g)];
  assert.equal(timers.length, 1, 'one setTimeout');
  lacks(view, /setInterval\(/, 'no interval');
  const args = balanced(view, view.indexOf('(', timers[0]!.index));
  has(args, new RegExp(`,\\s*${name}\\s*,?\\s*$`), `delay ${name}`);
  has(args, /router\.refresh\(\)/, 'the timer refreshes /me');
  lacks(
    args,
    /setTimeout|setShareError|setLocalShare/,
    'and does nothing else',
  );
  // It is set in an effect that reacts to unknown_unconfirmed and clears the
  // timer on cleanup (unmount).
  const effects = [...view.matchAll(/useEffect\(/g)].map((m) =>
    balanced(view, view.indexOf('(', m.index)),
  );
  const effect = effects.find((e) => e.includes('setTimeout('));
  assert.ok(effect, 'the timer lives in an effect');
  has(effect, /unknown_unconfirmed/, 'only for unknown_unconfirmed');
  has(effect, /return \(\) => (?:\{\s*)?clearTimeout\(/, 'cleared on unmount');
  // Once per unknown result: the effect does not re-run on every fresh /me
  // unless a ref guards it.
  const deps = effect.slice(effect.lastIndexOf('['));
  assert.ok(
    !/\bme\b/.test(deps) ||
      /if \([^)]*\.current\b[^)]*\)\s*return/.test(effect),
    'no repeat on every fresh /me',
  );
  // A new change clears it: either applyShare clears the timer before it
  // sends, or the effect depends on the shown error (which a change resets).
  const body = applyShareBody(view);
  assert.ok(
    /clearTimeout\(/.test(body.slice(0, body.indexOf('await run()'))) ||
      /\bshareError\b/.test(deps),
    'cleared when the learner starts another change',
  );
});

test('#176 AC8: the switch stays usable while unknown_unconfirmed shows', async () => {
  const view = read('./certificate/certificate-view.tsx');
  const switchTag = view.match(/<Switch\b[\s\S]*?\/>/)?.[0] ?? '';
  assert.ok(switchTag, '<Switch ... />');
  has(switchTag, /disabled=\{shareSwitchDisabled\(active, share\)\}/);
  lacks(switchTag, /shareError/, 'the switch does not depend on the error');
  const disabled = await exported<SwitchDisabled>(
    './certificate/share',
    'shareSwitchDisabled',
  );
  assert.equal(disabled(true, off), false, 'on from OFF stays possible');
  assert.equal(disabled(true, on), false);
});
