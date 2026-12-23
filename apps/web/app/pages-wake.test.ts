import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as React from 'react';
import {
  createElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import {
  etaResponseSchema,
  lessonNoteResponseSchema,
  lessonResponseSchema,
  milestonesResponseSchema,
  preferencesResponseSchema,
  progressResponseSchema,
  reviewQueueResponseSchema,
  rewardsResponseSchema,
  roadmapResponseSchema,
  streakResponseSchema,
  weeklySummaryResponseSchema,
} from '@elzero/shared';
import { fileBytes, pagesWake } from './test-pins';

// #183b (the waking panel on /progress, /achievements and a signed-in
// /learn/[lesson]), round 1. Spec: .abdy/jobs/183b/spec.md (one PR, ACs 1-20;
// ACs 21-23 are the live check and the gate). Contract the tests read:
//
// - progress/page.tsx and achievements/page.tsx: after their sign-in gate and
//   their one data Promise.all, `if (allUnavailable([...all reads]))` returns
//   <ServerWaking> with the page section class, <ProgressHeader locale> or
//   <AchievementsHeader locale>, the eight WakingText keys (six from
//   wakingText[locale], loadFailedTitle/loadFailedBody from the page copy)
//   and the layout of AC 2 / AC 5, with no placeholders.
// - progressText and achievementsText gain loadFailedTitle and loadFailedBody.
// - learn/[lesson]/lesson-view.tsx: a module-local
//   `function LessonPageHeader({ t }: { t: Text })` (the error branch's
//   header, now rendered by the error branch) and a hook-free
//   `export function LessonWaking({ locale }: { locale: Locale })` returning
//   <ServerWaking pageClassName="lesson-page" header={<LessonPageHeader
//   t={text[locale]} />} text={…8 keys} layout={{}} />. `text` gains
//   loadFailedTitle and loadFailedBody.
// - learn/[lesson]/page.tsx: right after its one Promise.all,
//   `if (scope !== null && allUnavailable([result])) return <LessonWaking
//   locale={locale} />;`.
// Class names read: page-content, progress-page, progress-header,
// progress-release-chip, achievements-page, achievements-header,
// achievements-level, lesson-page, lesson-header, lesson-heading,
// lesson-breadcrumb, lesson-title, lesson-message, lesson-grid,
// dashboard-hero, is-muted, dashboard-waking, dashboard-waking-alone,
// dashboard-pill, dashboard-pill-primary, ui-banner.
// Digests marked "main" were taken on 6de74c2 before any change; those the
// base moved were re-pinned on a2a47f8 (#189).

// --- Harness (as profile-wake.test.ts) -----------------------------------------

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
// The session token (getSession) and the verified user (getUser) are kept
// apart, so a stale cookie (a token, no user) can be tested (AC 12).
const state: { locale: Locale; token: boolean; user: boolean } = {
  locale: 'en',
  token: true,
  user: true,
};
const cache = createRequire(import.meta.url).cache;
const stub = (path: string, exports: Record<string, unknown>) => {
  const filename = fileURLToPath(new URL(path, import.meta.url));
  cache[filename] = { id: filename, filename, loaded: true, exports } as never;
};
stub('./supabase-server.ts', {
  createSupabaseServerClient: async () => ({
    auth: {
      getSession: async () => ({
        data: {
          session: state.token ? { access_token: 'session-value-183b' } : null,
        },
      }),
      getUser: async () => ({
        data: { user: state.user ? { id: 'user-183b' } : null },
        error: null,
      }),
    },
  }),
  getSignedIn: async () => state.user,
  getSignedInUserId: async () => (state.user ? 'user-183b' : null),
});
stub('./server-preferences.ts', {
  getPreferences: async () => ({
    locale: state.locale,
    theme: 'light',
    motion: 'full',
  }),
});

type Mod = Record<string, unknown>;
// Modules are loaded lazily, so a missing export fails one test alone.
const load = (path: string) => import(path) as Promise<Mod>;
async function exported<T>(path: string, name: string): Promise<T> {
  const mod = await load(path);
  assert.ok(name in mod, `${path} exports ${name}`);
  return mod[name] as T;
}
const read = (path: string) => {
  const url = new URL(path, import.meta.url);
  assert.ok(existsSync(url), `${path} exists`);
  return readFileSync(url, 'utf8');
};
const sha = (text: string | Buffer) =>
  createHash('sha256').update(text).digest('hex');
const fileSha = (path: string) =>
  sha(readFileSync(new URL(path, import.meta.url)));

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
/**
 * React's useId output, in any of its forms and wherever it stands in an
 * attribute (the lesson workspace derives "-title" and "-list" ids from it),
 * replaced by ID. Wider than profile-wake.test.ts, which only meets whole ids.
 */
const normaliseIds = (html: string) =>
  html.replace(/_[Rr]_[0-9A-Za-z]*_|«[^»"]*»|:r[0-9a-z]*:/g, 'ID');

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
    `<[a-zA-Z][\\w-]*\\b[^>]*\\bclass="(?:[^"]*\\s)?${name}(?:\\s[^"]*)?"`,
    'g',
  );
const hasClass = (html: string, name: string) => classRe(name).test(html);
const allByClass = (html: string, name: string) =>
  [...html.matchAll(classRe(name))].map((m) => outer(html, m.index));
function byClass(html: string, name: string): string {
  const all = allByClass(html, name);
  assert.ok(all.length > 0, `no .${name}`);
  return all[0]!;
}
const openTag = (element: string) => element.slice(0, element.indexOf('>') + 1);
const classes = (element: string) =>
  (openTag(element).match(/\bclass="([^"]*)"/)?.[1] ?? '').split(/\s+/);
const attr = (element: string, name: string) =>
  openTag(element).match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
const h1s = (html: string) =>
  [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/g)].map((m) => textOf(m[1]!));
/** Direct children of an element (its markup), in order. */
function children(element: string): string[] {
  const inner = element.slice(
    openTag(element).length,
    element.lastIndexOf('</'),
  );
  const out: string[] = [];
  let i = 0;
  while (i < inner.length) {
    const at = inner.indexOf('<', i);
    if (at < 0) break;
    if (inner[at + 1] === '/') break;
    const child = /^<[a-zA-Z][\w-]*\b[^>]*\/>/.test(inner.slice(at))
      ? inner.slice(at).match(/^<[^>]*\/>/)![0]
      : outer(inner, at);
    out.push(child);
    i = at + child.length;
  }
  return out;
}

/** The one panel's parts: the h2, the status line and the button. */
function panelParts(panel: string) {
  const h2 = /<h2\b([^>]*)>([\s\S]*?)<\/h2>/.exec(panel);
  assert.ok(h2, 'an h2');
  const id = h2[1]!.match(/\bid="([^"]+)"/)?.[1];
  assert.ok(id, 'the h2 has an id');
  assert.equal(attr(panel, 'aria-labelledby'), id, 'labelled by its h2');
  const status = [...panel.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/g)].filter(
    (m) => /\brole="status"/.test(m[1]!),
  );
  assert.equal(status.length, 1, 'one status line');
  assert.match(status[0]![1]!, /\baria-live="polite"/);
  const buttons = [...panel.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)];
  assert.equal(buttons.length, 1, 'one button');
  const [, attrs, inner] = buttons[0]!;
  return {
    title: textOf(h2[2]!),
    body: textOf(status[0]![2]!),
    button: { attrs: attrs!, label: textOf(inner!) },
  };
}
function assertMountButton(attrs: string) {
  assert.match(attrs, /\btype="button"/);
  const cls = attrs.match(/\bclass="([^"]*)"/)?.[1]?.split(/\s+/) ?? [];
  assert.ok(cls.includes('dashboard-pill'), 'dashboard-pill');
  assert.ok(cls.includes('dashboard-pill-primary'), 'dashboard-pill-primary');
  assert.match(attrs, /\baria-disabled="true"/);
  assert.match(attrs, /\baria-busy="true"/);
  assert.doesNotMatch(attrs, /\sdisabled(=|\s|$)/);
  assert.doesNotMatch(attrs, /\btabindex=/);
}
/** The busy div holds exactly the panel (AC 4, 7, 11). */
function assertPanel(div: string, locale: Locale) {
  assert.equal(attr(div, 'aria-busy'), 'true', 'the div is busy');
  const items = children(div);
  assert.equal(items.length, 1, 'the panel alone, no placeholder');
  const panel = items[0]!;
  assert.ok(panel.startsWith('<section'), 'the panel is a section');
  assert.deepEqual(classes(panel), [
    'dashboard-hero',
    'is-muted',
    'dashboard-waking',
  ]);
  const { title, body, button } = panelParts(panel);
  assert.equal(title, waking[locale].wakingTitle);
  assert.equal(body, waking[locale].wakingBody);
  assert.equal(button.label, waking[locale].wakingAction);
  assertMountButton(button.attrs);
  assert.ok(panel.indexOf('<h2') < panel.indexOf('<button'));
}
function assertNone(html: string, names: readonly string[], label: string) {
  for (const name of names)
    assert.ok(!hasClass(html, name), `${label}: no .${name}`);
  assert.doesNotMatch(html, /role="alert"|progressbar/, `${label}: no alert`);
}

// --- Copy (typed here from the spec) ---------------------------------------------

// The six panel strings, as dashboard-wake.test.ts (#179 AC 8) pins them.
const waking = {
  en: {
    wakingTitle: 'Connecting to the server',
    wakingBody:
      'The server may need up to a minute to start. This page will load by itself when it is ready.',
    wakingAction: 'Try now',
    gaveUpTitle: "Can't reach the server",
    gaveUpBody: 'Check your connection, then try again.',
    gaveUpAction: 'Try again',
  },
  ar: {
    wakingTitle: 'جارٍ الاتصال بالخادم',
    wakingBody:
      'قد يحتاج الخادم إلى دقيقة حتى يعمل. ستُحمَّل الصفحة تلقائيًا عندما يصبح جاهزًا.',
    wakingAction: 'حاول الآن',
    gaveUpTitle: 'تعذّر الوصول إلى الخادم',
    gaveUpBody: 'تحقّق من اتصالك ثم حاول مرة أخرى.',
    gaveUpAction: 'حاول مرة أخرى',
  },
} as const;
const panelKeys = [
  'wakingTitle',
  'wakingBody',
  'wakingAction',
  'gaveUpTitle',
  'gaveUpBody',
  'gaveUpAction',
] as const;
type LoadCopy = Record<
  Locale,
  { loadFailedTitle: string; loadFailedBody: string }
>;
// AC 3.
const progressLoad: LoadCopy = {
  en: {
    loadFailedTitle: "Your progress couldn't load",
    loadFailedBody:
      'The server answered, but your progress could not be loaded. Try again in a moment.',
  },
  ar: {
    loadFailedTitle: 'تعذّر تحميل تقدّمك',
    loadFailedBody:
      'استجاب الخادم، لكن تعذّر تحميل تقدّمك. حاول مرة أخرى بعد قليل.',
  },
};
// AC 6.
const achievementsLoad: LoadCopy = {
  en: {
    loadFailedTitle: "Your achievements couldn't load",
    loadFailedBody:
      'The server answered, but your achievements could not be loaded. Try again in a moment.',
  },
  ar: {
    loadFailedTitle: 'تعذّر تحميل إنجازاتك',
    loadFailedBody:
      'استجاب الخادم، لكن تعذّر تحميل إنجازاتك. حاول مرة أخرى بعد قليل.',
  },
};
// AC 8.
const lessonLoad: LoadCopy = {
  en: {
    loadFailedTitle: "This lesson couldn't load",
    loadFailedBody:
      'The server answered, but this lesson could not be loaded. Try again in a moment.',
  },
  ar: {
    loadFailedTitle: 'تعذّر تحميل هذا الدرس',
    loadFailedBody:
      'استجاب الخادم، لكن تعذّر تحميل هذا الدرس. حاول مرة أخرى بعد قليل.',
  },
};
const expectedText = (locale: Locale, load: LoadCopy) => ({
  ...Object.fromEntries(panelKeys.map((key) => [key, waking[locale][key]])),
  ...load[locale],
});
// Today's lesson-view.tsx strings the tests look for (lesson-view.tsx:25-138).
const lessonCopy = {
  en: {
    lesson: 'Lesson',
    login: 'Sign in to view this lesson.',
    signIn: 'Sign in',
    notFound: 'This lesson was not found.',
    locked: 'Complete the earlier stages first to open this lesson.',
    unavailable: 'The lesson service is unavailable.',
    error: 'The lesson could not be loaded.',
  },
  ar: {
    lesson: 'الدرس',
    login: 'سجّل الدخول لعرض هذا الدرس.',
    signIn: 'تسجيل الدخول',
    notFound: 'لم يتم العثور على هذا الدرس.',
    locked: 'أكمل المراحل السابقة أولًا لفتح هذا الدرس.',
    unavailable: 'خدمة الدروس غير متاحة.',
    error: 'تعذّر تحميل الدرس.',
  },
} as const;
type Copy = Record<Locale, Record<string, unknown>>;
const habitsCopy = async () =>
  (await load('./habits-view')).habitsText as Record<
    Locale,
    Record<string, string>
  >;

// --- Source helpers ------------------------------------------------------------------

/** The `{ … }` block that opens at `start` (a `{`), braces balanced. */
function braces(source: string, start: number): string {
  assert.equal(source[start], '{', 'a { at start');
  let depth = 0;
  for (let i = start; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  assert.fail('unbalanced braces');
}
/** The body of `function name(…) {…}`, its signature included. */
function fnSource(source: string, name: string): string {
  const m = new RegExp(`function\\s+${name}\\s*\\(`).exec(source);
  assert.ok(m, `function ${name}`);
  let depth = 0;
  let i = m.index + m[0].length - 1;
  for (; i < source.length; i += 1) {
    if (source[i] === '(') depth += 1;
    else if (source[i] === ')') {
      depth -= 1;
      if (depth === 0) break;
    }
  }
  const open = source.indexOf('{', i);
  return source.slice(m.index, open) + braces(source, open);
}
/** Each import as module → sorted names ("default:X", "type:X", "X"). */
function importsOf(source: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const m of source.matchAll(
    /^import\s+([\s\S]*?)\s+from\s+'([^']+)';/gm,
  )) {
    let clause = m[1]!.trim();
    const typeOnly = clause.startsWith('type ');
    if (typeOnly) clause = clause.slice(5).trim();
    const names: string[] = [];
    const brace = clause.indexOf('{');
    const head = (brace < 0 ? clause : clause.slice(0, brace))
      .replace(/,\s*$/, '')
      .trim();
    if (head) names.push(`default:${head}`);
    if (brace >= 0)
      for (const raw of clause
        .slice(brace + 1, clause.lastIndexOf('}'))
        .split(',')) {
        const name = raw.trim();
        if (!name) continue;
        names.push(
          typeOnly || name.startsWith('type ')
            ? `type:${name.replace(/^type\s+/, '')}`
            : name,
        );
      }
    out[m[2]!] = [...(out[m[2]!] ?? []), ...names].sort();
  }
  for (const m of source.matchAll(/^import\s+'([^']+)';/gm)) out[m[1]!] = [];
  return out;
}
/** A source check that reports the pattern, not the whole file. */
const has = (source: string, re: RegExp, label = String(re)) =>
  assert.ok(re.test(source), `missing ${label}`);
const hasNot = (source: string, re: RegExp, label = String(re)) =>
  assert.ok(!re.test(source), `unexpected ${label}`);
/** Only whitespace and line comments. */
const blank = (text: string) => /^(?:\s|\/\/[^\n]*)*$/.test(text);

/**
 * A page's shape around its waking gate (AC 2, 5, 10): the source from the
 * default export to the end of the data Promise.all, and from `tail` to the
 * end, are byte-identical to main; between them stands only the gate.
 */
function gateShape(
  page: string,
  reads: RegExp,
  gate: RegExp,
  tail: string,
  digests: { head: string; tail: string },
) {
  const start = page.indexOf('export default async function');
  assert.ok(start >= 0, 'the default export');
  const data = reads.exec(page);
  assert.ok(data, 'the data Promise.all');
  const dataEnd = data.index + data[0].length;
  assert.equal(sha(page.slice(start, dataEnd)), digests.head, 'head as main');
  const gateAt = page.search(gate);
  assert.ok(gateAt > dataEnd, 'the gate comes after the reads');
  assert.ok(blank(page.slice(dataEnd, gateAt)), 'directly after the reads');
  const tailAt = page.indexOf(tail);
  assert.ok(tailAt > gateAt, 'the rest comes after the gate');
  assert.equal(sha(page.slice(tailAt)), digests.tail, 'the rest as main');
  assert.equal(
    (page.match(/Promise\.all\(/g) ?? []).length,
    page.includes('getSignedIn()') ? 2 : 1,
    'no new Promise.all',
  );
  return page.slice(gateAt, tailAt);
}

// --- AC 1: unchanged files ---------------------------------------------------------

// Digests on main (6de74c2). The spec names habits-view.tsx; the module is
// habits-view.ts.
const unchanged: [string, string][] = [
  ['./server-waking.tsx', fileBytes['./server-waking.tsx']],
  ['./waking-copy.ts', fileBytes['./waking-copy.ts']],
  ['./api-reachability.ts', fileBytes['./api-reachability.ts']],
  [
    './api-client.ts',
    // re-taken for admin-unpublish and #123 web, then for #84c (planner web) and #124
    fileBytes['./api-client.ts'],
  ],
  ['./supabase-server.ts', fileBytes['./supabase-server.ts']],
  ['./server-preferences.ts', fileBytes['./server-preferences.ts']],
  ['./track-cards.tsx', fileBytes['./track-cards.tsx']],
  ['./habits-blocks.tsx', fileBytes['./habits-blocks.tsx']],
  ['./habits-view.ts', fileBytes['./habits-view.ts']],
  [
    './styles.css',
    // re-taken for assignments-live (#41): the assignment links' styles and #123 web, then for #84c (planner web) and #124
    fileBytes['./styles.css'],
  ],
  ['./layout.tsx', fileBytes['./layout.tsx']],
  ['./shell.tsx', fileBytes['./shell.tsx']],
  ['../middleware.ts', fileBytes['../middleware.ts']],
  ['./progress/progress-view.tsx', fileBytes['./progress/progress-view.tsx']],
  ['./progress/loading.tsx', fileBytes['./progress/loading.tsx']],
  [
    './achievements/achievements-view.tsx',
    // re-taken for #84c (the milestone and 7-day badge tiles)
    fileBytes['./achievements/achievements-view.tsx'],
  ],
  ['./achievements/loading.tsx', fileBytes['./achievements/loading.tsx']],
  ['./learn/[lesson]/actions.ts', fileBytes['./learn/[lesson]/actions.ts']],
  [
    './learn/[lesson]/lesson-notes.tsx',
    fileBytes['./learn/[lesson]/lesson-notes.tsx'],
  ],
  ['./learn/[lesson]/loading.tsx', fileBytes['./learn/[lesson]/loading.tsx']],
];

const skipped = (name: string) =>
  name === 'node_modules' ||
  name === 'dist' ||
  name === '.turbo' ||
  name === '.next' ||
  name.endsWith('.tsbuildinfo');
// Local files the documented setup creates and .gitignore keeps out of the
// repo (docs/environments.md): only used when git can't list the tree.
const localOnly = (name: string) =>
  name === 'coverage' ||
  name === '.DS_Store' ||
  name === 'signing_keys.json' ||
  name.endsWith('.pem') ||
  (/^\.env(\..*)?$/.test(name) && !/^\.env(\..*)?\.example$/.test(name));
/**
 * The files git tracks under a folder, relative to it, in the order a sorted
 * walk visits them (folder by folder), or null outside a git checkout.
 * Untracked files, such as a local .env or signing key, never count.
 */
function trackedFiles(root: string): string[] | null {
  let out: string;
  try {
    out = execFileSync('git', ['ls-files', '-z', '--', '.'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return null;
  }
  const order = (a: string, b: string) => {
    const x = a.split('/');
    const y = b.split('/');
    for (let i = 0; i < Math.min(x.length, y.length); i++)
      if (x[i] !== y[i]) return x[i]! < y[i]! ? -1 : 1;
    return x.length - y.length;
  };
  return out
    .split('\0')
    .filter(Boolean)
    .filter((rel) => {
      const full = `${root}/${rel}`;
      return existsSync(full) && statSync(full).isFile();
    })
    .sort(order);
}
/** Every tracked file under a folder (build output aside), by relative path and bytes. */
function treeDigest(
  path: string,
  keep: (rel: string) => boolean = () => true,
): string {
  const root = fileURLToPath(new URL(path, import.meta.url)).replace(/\/$/, '');
  const hash = createHash('sha256');
  const add = (rel: string) => {
    hash.update(`${rel}\n`);
    hash.update(readFileSync(`${root}/${rel}`));
  };
  const tracked = trackedFiles(root);
  if (tracked) {
    for (const rel of tracked)
      if (!rel.split('/').some(skipped) && keep(rel)) add(rel);
    return hash.digest('hex');
  }
  const walk = (dir: string, rel: string) => {
    for (const name of readdirSync(dir).sort()) {
      if (skipped(name) || localOnly(name)) continue;
      const full = `${dir}/${name}`;
      if (statSync(full).isDirectory()) walk(full, `${rel}${name}/`);
      else if (keep(`${rel}${name}`)) add(`${rel}${name}`);
    }
  };
  walk(root, '');
  return hash.digest('hex');
}
// The six product files §4 lets this change touch under apps/web/app/.
const changedFiles = [
  'achievements/achievements-copy.ts',
  'achievements/page.tsx',
  'learn/[lesson]/lesson-view.tsx',
  'learn/[lesson]/page.tsx',
  'progress/page.tsx',
  'progress/progress-copy.ts',
];

test('AC1: the shared, dashboard and page files the spec names are byte-identical to main', () => {
  for (const [path, digest] of unchanged)
    assert.equal(fileSha(path), digest, `${path} is unchanged`);
});

test('AC1: every file in dashboard/ and profile/ is byte-identical to main', () => {
  assert.equal(
    treeDigest('./dashboard/'),
    pagesWake.trees['./dashboard/'],
    'dashboard/',
  );
  assert.equal(
    treeDigest('./profile/'),
    pagesWake.trees['./profile/'],
    'profile/',
  );
});

test('AC1: under apps/web/app/, tests aside, only the six files of §4 change (no file added or removed)', () => {
  assert.equal(
    treeDigest(
      './',
      // test-pins.ts holds the expected digests (test data, like the tests):
      // left out so that re-taking any pin never re-takes this one.
      (rel) =>
        !/\.test\.tsx?$/.test(rel) &&
        rel !== 'test-pins.ts' &&
        !changedFiles.includes(rel),
    ),
    // re-taken for #41 assignments-live + #176 (merge) and #123 web (committed tree), then for #84c (planner web) and #124
    pagesWake.webTree,
  );
  for (const path of changedFiles)
    assert.ok(existsSync(new URL(path, import.meta.url)), path);
});

// --- AC 2-4: /progress -------------------------------------------------------------

const progressReads =
  /const \[week, eta, review, progress, roadmap\] = await Promise\.all\(\[[\s\S]*?\]\);\n/;
const progressGate =
  /if \(\s*allUnavailable\(\[\s*week,\s*eta,\s*review,\s*progress,\s*roadmap,?\s*\]\)\s*\)/;

test('AC2: progress/page.tsx keeps the gate and the five reads, then checks allUnavailable over all five before the summaries', () => {
  const page = read('./progress/page.tsx');
  assert.doesNotMatch(page, /['"]use (client|server)['"]/);
  assert.doesNotMatch(page, /<button\b|Date\.now\(\)/);
  const gate = page.search(
    /if \(!signedIn\) return <ProgressSignedOut locale=\{locale\} \/>;/,
  );
  assert.ok(gate >= 0, 'the signed-out return');
  assert.ok(page.search(progressReads) > gate, 'the reads after the gate');
  for (const name of [
    'getWeeklySummary',
    'getEta',
    'getReviewQueue',
    'getProgress',
    'getRoadmap',
  ])
    assert.equal(page.split(`${name}(`).length - 1, 1, `${name}( once`);
  const branch = gateShape(
    page,
    progressReads,
    progressGate,
    '  const summaries =',
    {
      head: pagesWake.gate.progress.head,
      tail: pagesWake.gate.progress.tail,
    },
  );
  assert.equal((branch.match(/<ServerWaking\b/g) ?? []).length, 1);
  assert.match(branch, /pageClassName="page-content progress-page"/);
  assert.match(branch, /header=\{<ProgressHeader locale=\{locale\} \/>\}/);
  assert.match(
    branch,
    /layout=\{\{\s*waiting:\s*'dashboard-waking-alone',\s*alone:\s*'dashboard-waking-alone',?\s*\}\}/,
  );
  assert.doesNotMatch(branch, /placeholders=/);
  for (const key of panelKeys)
    assert.match(
      branch,
      new RegExp(`\\b${key}:\\s*wakingText\\[locale\\]\\.${key}\\b`),
      key,
    );
  for (const key of ['loadFailedTitle', 'loadFailedBody'])
    assert.match(
      branch,
      new RegExp(`\\b${key}:\\s*progressText\\[locale\\]\\.${key}\\b`),
      key,
    );
  assert.doesNotMatch(page, /probeApi|wakeApiAction|\/health/, 'no probe');
});

test('AC2: progress/page.tsx adds only the waking imports (and progressText for the two copy keys)', () => {
  // The spec's import list leaves out progressText, which the page needs for
  // loadFailedTitle/loadFailedBody (`progressText[locale]`, AC 2); it is the
  // one extra import allowed here.
  assert.deepEqual(importsOf(read('./progress/page.tsx')), {
    '../api-client': [
      'getEta',
      'getProgress',
      'getReviewQueue',
      'getRoadmap',
      'getWeeklySummary',
    ],
    '../api-reachability': ['allUnavailable'],
    '../page-content': ['pageMetadata'],
    '../roadmap/stage-catalog': ['stageSummaries'],
    '../server-preferences': ['getPreferences'],
    '../server-waking': ['ServerWaking'],
    '../supabase-server': ['getSignedIn'],
    '../waking-copy': ['wakingText'],
    './progress-copy': ['progressText'],
    './progress-view': ['ProgressHeader', 'ProgressSignedOut', 'ProgressView'],
  });
});

test('AC2: all five unavailable, the page returns <ServerWaking> with the progress props, not ProgressView', async () => {
  const ServerWaking = await exported<unknown>(
    './server-waking',
    'ServerWaking',
  );
  const ProgressHeader = await exported<unknown>(
    './progress/progress-view',
    'ProgressHeader',
  );
  for (const locale of locales) {
    const { element } = await runProgress(timeout, locale);
    assert.equal(element.type, ServerWaking, `${locale}: ServerWaking`);
    const props = element.props as Record<string, unknown>;
    assert.deepEqual(Object.keys(props).sort(), [
      'header',
      'layout',
      'pageClassName',
      'text',
    ]);
    assert.equal(props.pageClassName, 'page-content progress-page');
    assert.deepEqual(props.layout, {
      waiting: 'dashboard-waking-alone',
      alone: 'dashboard-waking-alone',
    });
    const header = props.header as ReactElement;
    assert.ok(isValidElement(header));
    assert.equal(header.type, ProgressHeader);
    assert.deepEqual(header.props, { locale });
    assert.deepEqual(props.text, expectedText(locale, progressLoad));
  }
});

test('AC3: progressText gains loadFailedTitle and loadFailedBody, exactly, in both languages', async () => {
  const t = (await load('./progress/progress-copy')).progressText as Copy;
  for (const locale of locales)
    for (const [key, value] of Object.entries(progressLoad[locale]))
      assert.equal(t[locale][key], value, `${locale}.${key}`);
});

test('AC3: no other progress string changes and no other key is added', async () => {
  const t = (await load('./progress/progress-copy')).progressText as Copy;
  const rest = (locale: Locale) =>
    Object.entries(t[locale]).filter(
      ([key]) => !/^loadFailed(Title|Body)$/.test(key),
    );
  // The en and ar entries on main (6de74c2), in source order.
  assert.equal(
    sha(JSON.stringify([rest('en'), rest('ar')])),
    pagesWake.progressText,
  );
});

test('AC4: the progress waking markup is the progress section, its header, and one busy div.dashboard-waking-alone holding the panel', async () => {
  const t = (await load('./progress/progress-copy')).progressText as Copy;
  const habits = await habitsCopy();
  for (const locale of locales) {
    const { html } = await runProgress(timeout, locale);
    const page = byClass(html, 'progress-page');
    assert.ok(html.startsWith(page), `${locale}: the section is the root`);
    assert.ok(page.startsWith('<section'));
    assert.deepEqual(classes(page), ['page-content', 'progress-page']);
    const parts = children(page);
    assert.equal(parts.length, 2, 'the header, then one div');
    const [header, div] = parts as [string, string];
    assert.ok(header.startsWith('<header class="progress-header">'));
    assert.ok(!hasClass(header, 'progress-release-chip'), 'no release chip');
    assert.deepEqual(h1s(html), [t[locale].title], 'the only h1');
    assert.ok(div.startsWith('<div'));
    assert.deepEqual(classes(div), ['dashboard-waking-alone']);
    assertPanel(div, locale);
    assertNone(
      html,
      [
        'progress-summary',
        'progress-card',
        'habits-card',
        'habits-grid',
        'certificate-entry',
        'progress-placeholder',
        'dashboard-placeholder',
        'ui-banner',
      ],
      locale,
    );
    const text = textOf(html);
    assert.ok(!text.includes(habits[locale].error!), 'no section error');
    assert.ok(!text.includes(habits[locale].signIn!), 'no sign-in hint');
  }
});

// --- AC 5-7: /achievements ---------------------------------------------------------

// #84c Part B adds the milestone badges read, a fifth read the gate covers.
const achievementsReads =
  /const \[rewards, streak, saved, roadmap, milestones\] = await Promise\.all\(\[[\s\S]*?\]\);\n/;
const achievementsGate =
  /if \(\s*allUnavailable\(\[\s*rewards,\s*streak,\s*saved,\s*roadmap,\s*milestones,?\s*\]\)\s*\)/;

test('AC5: achievements/page.tsx keeps the gate and the five reads (#84c), then checks allUnavailable over all five before the stage names', () => {
  const page = read('./achievements/page.tsx');
  assert.doesNotMatch(page, /['"]use (client|server)['"]/);
  assert.doesNotMatch(page, /<button\b|Date\.now\(\)/);
  const gate = page.search(
    /if \(!signedIn\) return <AchievementsSignedOut locale=\{locale\} \/>;/,
  );
  assert.ok(gate >= 0, 'the signed-out return');
  assert.ok(page.search(achievementsReads) > gate, 'the reads after the gate');
  for (const name of [
    'getRewards',
    'getStreak',
    'getSavedPreferences',
    'getRoadmap',
    'getMilestones',
  ])
    assert.equal(page.split(`${name}(`).length - 1, 1, `${name}( once`);
  const branch = gateShape(
    page,
    achievementsReads,
    achievementsGate,
    '  const stageNames',
    {
      // re-taken for #84c (the milestones read and prop)
      head: pagesWake.gate.achievements.head,
      tail: pagesWake.gate.achievements.tail,
    },
  );
  assert.equal((branch.match(/<ServerWaking\b/g) ?? []).length, 1);
  assert.match(branch, /pageClassName="page-content achievements-page"/);
  assert.match(branch, /header=\{<AchievementsHeader locale=\{locale\} \/>\}/);
  assert.match(branch, /layout=\{\{\s*\}\}/);
  assert.doesNotMatch(branch, /placeholders=/);
  for (const key of panelKeys)
    assert.match(
      branch,
      new RegExp(`\\b${key}:\\s*wakingText\\[locale\\]\\.${key}\\b`),
      key,
    );
  for (const key of ['loadFailedTitle', 'loadFailedBody'])
    assert.match(
      branch,
      new RegExp(`\\b${key}:\\s*achievementsText\\[locale\\]\\.${key}\\b`),
      key,
    );
  assert.doesNotMatch(page, /probeApi|wakeApiAction|\/health/, 'no probe');
});

test('AC5: achievements/page.tsx adds only the waking imports and AchievementsHeader', () => {
  assert.deepEqual(importsOf(read('./achievements/page.tsx')), {
    '../api-client': [
      'getMilestones',
      'getRewards',
      'getRoadmap',
      'getSavedPreferences',
      'getStreak',
    ],
    '../api-reachability': ['allUnavailable'],
    '../roadmap/stage-model': ['stageTitle'],
    '../server-preferences': ['getPreferences'],
    '../server-waking': ['ServerWaking'],
    '../supabase-server': ['getSignedIn'],
    '../waking-copy': ['wakingText'],
    './achievements-copy': ['achievementsText'],
    './achievements-view': [
      'AchievementsHeader',
      'AchievementsSignedOut',
      'AchievementsView',
    ],
  });
});

test('AC5: all four unavailable, the page returns <ServerWaking> with the achievements props, not AchievementsView', async () => {
  const ServerWaking = await exported<unknown>(
    './server-waking',
    'ServerWaking',
  );
  const AchievementsHeader = await exported<unknown>(
    './achievements/achievements-view',
    'AchievementsHeader',
  );
  for (const locale of locales) {
    const { element } = await runAchievements(timeout, locale);
    assert.equal(element.type, ServerWaking, `${locale}: ServerWaking`);
    const props = element.props as Record<string, unknown>;
    assert.deepEqual(Object.keys(props).sort(), [
      'header',
      'layout',
      'pageClassName',
      'text',
    ]);
    assert.equal(props.pageClassName, 'page-content achievements-page');
    assert.deepEqual(props.layout, {});
    const header = props.header as ReactElement;
    assert.ok(isValidElement(header));
    assert.equal(header.type, AchievementsHeader);
    assert.deepEqual(header.props, { locale });
    assert.deepEqual(props.text, expectedText(locale, achievementsLoad));
  }
});

test('AC6: achievementsText gains loadFailedTitle and loadFailedBody, exactly, in both languages', async () => {
  const t = (await load('./achievements/achievements-copy'))
    .achievementsText as Copy;
  for (const locale of locales)
    for (const [key, value] of Object.entries(achievementsLoad[locale]))
      assert.equal(t[locale][key], value, `${locale}.${key}`);
});

test('AC6: no other achievements string changes and no other key is added', async () => {
  const t = (await load('./achievements/achievements-copy'))
    .achievementsText as Copy;
  // #84c Part B adds the milestone badge keys; every other entry is main's.
  const milestoneKeys =
    /^(milestone(Before|After|DescriptionBefore|DescriptionAfter)|streakBadgeDescription|recordedBefore|milestonesFailed)$/;
  const rest = (locale: Locale) =>
    Object.entries(t[locale]).filter(
      ([key]) =>
        !/^loadFailed(Title|Body)$/.test(key) && !milestoneKeys.test(key),
    );
  // The en and ar entries on main (6de74c2), in source order.
  assert.equal(
    sha(JSON.stringify([rest('en'), rest('ar')])),
    pagesWake.achievementsText,
  );
});

test('AC7: the achievements waking markup is the achievements section, its header, and one busy div with no class holding the panel', async () => {
  const t = (await load('./achievements/achievements-copy'))
    .achievementsText as Copy;
  const habits = await habitsCopy();
  for (const locale of locales) {
    const { html } = await runAchievements(timeout, locale);
    const page = byClass(html, 'achievements-page');
    assert.ok(html.startsWith(page), `${locale}: the section is the root`);
    assert.ok(page.startsWith('<section'));
    assert.deepEqual(classes(page), ['page-content', 'achievements-page']);
    const parts = children(page);
    assert.equal(parts.length, 2, 'the header, then one div');
    const [header, div] = parts as [string, string];
    assert.ok(header.startsWith('<header class="achievements-header">'));
    assert.ok(!hasClass(header, 'achievements-level'), 'no level block');
    assert.deepEqual(h1s(html), [t[locale].heading], 'the only h1');
    assert.match(openTag(div), /^<div aria-busy="true">$/, 'no class');
    assertPanel(div, locale);
    assertNone(
      html,
      [
        'achievements-grid',
        'achievements-side',
        'achievements-placeholder',
        'achievements-signed-out',
        'habits-card',
        'dashboard-placeholder',
        'ui-banner',
      ],
      locale,
    );
    assert.ok(!textOf(html).includes(habits[locale].error!), 'no card error');
  }
});

// --- AC 8-11: /learn/[lesson] ------------------------------------------------------

const VIEW = './learn/[lesson]/lesson-view';
const VIEW_FILE = './learn/[lesson]/lesson-view.tsx';
const LESSON_PAGE = './learn/[lesson]/page.tsx';

test('AC8: the error branch header moves into a module-local LessonPageHeader({ t }: { t: Text }), which the error branch renders', () => {
  const view = read(VIEW_FILE);
  has(
    view,
    /(?:^|\n)function LessonPageHeader\(\{\s*t\s*\}:\s*\{\s*t:\s*Text;?\s*\}\)/,
  );
  hasNot(view, /export\s+function\s+LessonPageHeader\b/, 'local');
  const header = fnSource(view, 'LessonPageHeader');
  assert.match(header, /className="lesson-header"/);
  assert.match(header, /className="lesson-heading"/);
  assert.match(header, /<Breadcrumb t=\{t\} \/>/);
  assert.match(header, /<h1 className="lesson-title">\{t\.lesson\}<\/h1>/);
  const view2 = fnSource(view, 'LessonView');
  assert.match(view2, /<LessonPageHeader t=\{t\} \/>/, 'the error branch');
  assert.doesNotMatch(view2, /className="lesson-header"/, 'moved out');
  // Two on main: the workspace's own header and the error branch's, which
  // moves into LessonPageHeader rather than being copied.
  assert.equal(
    (view.match(/className="lesson-header"/g) ?? []).length,
    2,
    'the error header is moved, not copied',
  );
});

test('AC8: LessonWaking({ locale }) is exported, calls no hook and holds the one <ServerWaking> with the lesson props', () => {
  const view = read(VIEW_FILE);
  has(view, /^'use client';/);
  has(
    view,
    /export function LessonWaking\(\{\s*locale\s*\}:\s*\{\s*locale:\s*Locale;?\s*\}\)/,
  );
  const fn = fnSource(view, 'LessonWaking');
  assert.doesNotMatch(fn, /\buse[A-Z]\w*\(|React\.use\w*\(/, 'no hook');
  assert.equal((view.match(/<ServerWaking\b/g) ?? []).length, 1, 'once');
  assert.match(fn, /<ServerWaking\b/, 'inside LessonWaking');
  assert.match(fn, /pageClassName="lesson-page"/);
  assert.match(fn, /header=\{<LessonPageHeader t=\{text\[locale\]\} \/>\}/);
  assert.match(fn, /layout=\{\{\s*\}\}/);
  assert.doesNotMatch(fn, /placeholders=/);
  assert.doesNotMatch(fn, /\bstyle=/, 'no inline style (AC 20)');
  assert.doesNotMatch(
    fnSource(view, 'LessonPageHeader'),
    /\bstyle=/,
    'no inline style in LessonPageHeader (AC 20)',
  );
  for (const key of panelKeys)
    assert.match(
      fn,
      new RegExp(`\\b${key}:\\s*wakingText\\[locale\\]\\.${key}\\b`),
      key,
    );
  for (const key of ['loadFailedTitle', 'loadFailedBody'])
    assert.match(
      fn,
      new RegExp(`\\b${key}:\\s*text\\[locale\\]\\.${key}\\b`),
      key,
    );
});

test('AC8: lesson-view.tsx adds only the ServerWaking and wakingText imports', () => {
  assert.deepEqual(importsOf(read(VIEW_FILE)), {
    react: ['default:React'],
    'next/link': ['default:Link'],
    '@elzero/shared': ['type:LessonResponse'],
    '../../api-client': ['type:LessonResult'],
    '../../note-sync': ['type:NoteResult'],
    '../../lesson-player': [
      'lessonHref',
      'localizedTitle',
      'playerView',
      'watchUrl',
    ],
    '../../preferences': ['type:Locale'],
    '../../roadmap/roadmap-copy': ['countLabel'],
    '../../roadmap/roadmap-icons': [
      'BackIcon',
      'ExternalIcon',
      'ForwardIcon',
      'InfoIcon',
      'PlayIcon',
    ],
    '../../roadmap/stage-model': ['type:StageGroup'],
    './lesson-notes': ['LessonNotes', 'type:NoteActions', 'useLessonNote'],
    '../../server-waking': ['ServerWaking'],
    '../../waking-copy': ['wakingText'],
  });
});

test('AC8: text gains exactly loadFailedTitle and loadFailedBody in en and ar, and no other value changes', () => {
  const view = read(VIEW_FILE);
  const block = /\nconst text = \{[\s\S]*?\n\};\n/.exec(view);
  assert.ok(block, 'the text object');
  for (const key of ['loadFailedTitle', 'loadFailedBody'])
    assert.equal(
      (block[0].match(new RegExp(`\\n\\s*${key}:`, 'g')) ?? []).length,
      2,
      `${key} in en and ar`,
    );
  // The block on main (6de74c2), with the two new entries taken out, and
  // onElzero (assignments-live, #41) taken out too.
  assert.equal(
    sha(
      block[0].replace(
        /\n\s*(?:loadFailed(?:Title|Body)|onElzero):\s*(?:'[^']*'|"[^"]*"),/g,
        '',
      ),
    ),
    pagesWake.lessonViewText,
  );
});

test('AC8: LessonWaking({ locale }) returns <ServerWaking> with the eight keys and the lesson header', async () => {
  const LessonWaking = await exported<(p: { locale: Locale }) => ReactElement>(
    VIEW,
    'LessonWaking',
  );
  const ServerWaking = await exported<unknown>(
    './server-waking',
    'ServerWaking',
  );
  for (const locale of locales) {
    // Hook-free, so it can be called outside a render.
    const element = LessonWaking({ locale });
    assert.ok(isValidElement(element));
    assert.equal(element.type, ServerWaking, `${locale}: ServerWaking`);
    const props = element.props as Record<string, unknown>;
    assert.deepEqual(Object.keys(props).sort(), [
      'header',
      'layout',
      'pageClassName',
      'text',
    ]);
    assert.equal(props.pageClassName, 'lesson-page');
    assert.deepEqual(props.layout, {});
    assert.ok(isValidElement(props.header), 'a header element');
    assert.deepEqual(props.text, expectedText(locale, lessonLoad));
  }
});

// AC 9: LessonView rendered on main (6de74c2) with the lesson-view.test.ts
// fixtures, ids normalised; sha256 of each string.
const viewDigests: Record<Locale, Record<string, string>> = {
  en: {
    unauthenticated: pagesWake.lessonView.en.unauthenticated,
    notFound: pagesWake.lessonView.en.notFound,
    locked: pagesWake.lessonView.en.locked,
    unavailable: pagesWake.lessonView.en.unavailable,
    failed: pagesWake.lessonView.en.failed,
    // re-taken for assignments-live (#41): the Assignments pill links our
    // first assignment and a small link opens Elzero.
    ok: pagesWake.lessonView.en.ok,
  },
  ar: {
    unauthenticated: pagesWake.lessonView.ar.unauthenticated,
    notFound: pagesWake.lessonView.ar.notFound,
    locked: pagesWake.lessonView.ar.locked,
    unavailable: pagesWake.lessonView.ar.unavailable,
    failed: pagesWake.lessonView.ar.failed,
    // re-taken for assignments-live (#41), as en.
    ok: pagesWake.lessonView.ar.ok,
  },
};
// The lesson-view.test.ts fixtures (its lesson(), group() and savedNote()).
const viewItem = (n: number) => ({
  key: `html.lesson-0${n}`,
  number: n,
  titleAr: null,
  titleEn: n === 2 ? 'Intro' : `Topic ${n}`,
});
const viewOutline = Array.from({ length: 8 }, (_, i) => viewItem(i + 1));
const viewLesson = {
  lesson: { ...viewOutline[1]!, sourceUrl: 'https://elzero.org/html-2' },
  course: { key: 'html', titleAr: null, titleEn: 'HTML' },
  video: { playlistId: 'PLabcdefghij', index: 2 },
  outline: viewOutline,
  previousKey: viewOutline[0]!.key,
  nextKey: viewOutline[2]!.key,
};
const viewGroup = {
  key: 'html.assignments-01-05',
  firstLesson: 1,
  lastLesson: 5,
  titleEn: 'Elements And Comments',
  titleAr: null,
  lessonCount: 5,
  assignmentCount: 4,
  lessonKey: 'html.lesson-01',
  assignmentsUrl:
    'https://elzero.org/courses/html/assignments/elements-and-comments',
  // assignments-live (#41): the group lists its assignments, as in
  // lesson-view.test.ts.
  assignments: [1, 2, 3, 4].map((n) => ({
    key: `html.assignment-0${n}`,
    titleEn: `Assignment ${n}`,
    titleAr: null,
  })),
};
async function renderLessonView(locale: Locale, result: unknown) {
  const LessonView = await exported<React.FC<Record<string, unknown>>>(
    VIEW,
    'LessonView',
  );
  return normaliseIds(
    clean(
      renderToStaticMarkup(
        createElement(LessonView, {
          locale,
          result,
          note: {
            status: 'ok',
            note: {
              text: 'My saved note',
              version: 3,
              reviewLater: false,
              updatedAt: '2026-11-23T10:00:00.000Z',
            },
          },
          scope: 'user-a',
          actions: {
            save: async () => ({ status: 'failed' as const }),
            reload: async () => ({ status: 'failed' as const }),
          },
          group: viewGroup,
        }),
      ),
    ),
  );
}
const errorKinds = [
  'unauthenticated',
  'notFound',
  'locked',
  'unavailable',
  'failed',
] as const;

test('AC9: LessonView renders byte for byte as on main, for each error and one lesson, in both languages', async () => {
  for (const locale of locales) {
    for (const error of errorKinds)
      assert.equal(
        sha(await renderLessonView(locale, { ok: false, error })),
        viewDigests[locale][error],
        `${locale} ${error}`,
      );
    assert.equal(
      sha(await renderLessonView(locale, { ok: true, data: viewLesson })),
      viewDigests[locale].ok,
      `${locale} ok`,
    );
  }
});

const lessonReads =
  /const \[\{ locale \}, result, note, scope\] = await Promise\.all\(\[[\s\S]*?\]\);\n/;
const lessonGate =
  /if \(scope !== null && allUnavailable\(\[result\]\)\)\s*return <LessonWaking locale=\{locale\} \/>;/;

test('AC10: learn/[lesson]/page.tsx keeps its one Promise.all, then returns <LessonWaking> when signed in and the lesson is unavailable', () => {
  const page = read(LESSON_PAGE);
  assert.doesNotMatch(page, /['"]use (client|server)['"]/);
  assert.doesNotMatch(page, /\bfetch\(/);
  assert.doesNotMatch(page, /\bgetSignedIn\b(?!UserId)/, 'no getSignedIn');
  for (const name of [
    'getLesson',
    'getLessonNote',
    'getSignedInUserId',
    'getPreferences',
  ])
    assert.equal(page.split(`${name}(`).length - 1, 1, `${name}( once`);
  const branch = gateShape(
    page,
    lessonReads,
    lessonGate,
    '  // The group comes from',
    {
      head: pagesWake.gate.lesson.head,
      tail: pagesWake.gate.lesson.tail,
    },
  );
  assert.ok(blank(branch.replace(lessonGate, '')), 'the gate alone');
  assert.doesNotMatch(page, /<ServerWaking\b/);
});

test('AC10: learn/[lesson]/page.tsx adds only allUnavailable and LessonWaking', () => {
  assert.deepEqual(importsOf(read(LESSON_PAGE)), {
    '../../account-mark': ['accountMark'],
    '../../api-client': ['getLesson', 'getLessonNote'],
    '../../api-reachability': ['allUnavailable'],
    '../../roadmap/stage-catalog': ['lessonGroup'],
    '../../server-preferences': ['getPreferences'],
    '../../supabase-server': ['getSignedInUserId'],
    './actions': ['markLessonComplete', 'reloadNote', 'saveNote'],
    './lesson-view': ['LessonView', 'LessonWaking'],
  });
});

test('AC11: the lesson waking markup is the lesson section, the error-branch header, and one busy div with no class holding the panel', async () => {
  const LessonWaking = await exported<React.FC<{ locale: Locale }>>(
    VIEW,
    'LessonWaking',
  );
  for (const locale of locales) {
    const html = wrap(createElement(LessonWaking, { locale }));
    const page = byClass(html, 'lesson-page');
    assert.ok(html.startsWith(page), `${locale}: the section is the root`);
    assert.ok(page.startsWith('<section'));
    assert.deepEqual(classes(page), ['lesson-page']);
    const parts = children(page);
    assert.equal(parts.length, 2, 'the header, then one div');
    const [header, div] = parts as [string, string];
    // Byte-identical to the header the error branch renders.
    const errorHtml = await renderLessonView(locale, {
      ok: false,
      error: 'unavailable',
    });
    assert.equal(header, byClass(errorHtml, 'lesson-header'), 'same header');
    assert.ok(header.startsWith('<div class="lesson-header">'));
    const heading = children(header);
    assert.equal(heading.length, 1);
    assert.deepEqual(classes(heading[0]!), ['lesson-heading']);
    const inner = children(heading[0]!);
    assert.equal(inner.length, 2, 'the breadcrumb and the h1');
    assert.ok(inner[0]!.startsWith('<nav'));
    assert.ok(classes(inner[0]!).includes('lesson-breadcrumb'));
    assert.ok(inner[1]!.startsWith('<h1 class="lesson-title">'));
    assert.deepEqual(h1s(html), [lessonCopy[locale].lesson], 'the only h1');
    assert.match(openTag(div), /^<div aria-busy="true">$/, 'no class');
    assertPanel(div, locale);
    assertNone(
      html,
      [
        'lesson-message',
        'lesson-grid',
        'lesson-placeholder',
        'lesson-notes',
        'ui-banner',
      ],
      locale,
    );
    const text = textOf(html);
    for (const key of ['unavailable', 'login', 'error'] as const)
      assert.ok(!text.includes(lessonCopy[locale][key]), `no ${key} line`);
  }
});

// --- Page runner (AC 12-15) --------------------------------------------------------

type Call = { url: string; method: string };
const realFetch = globalThis.fetch;
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const pathOf = (call: Call) => new URL(call.url).pathname;
const timeout = async (): Promise<Response> => {
  throw new DOMException('The operation timed out.', 'TimeoutError');
};
const error = (status: number) =>
  json(status, { code: 'x', message: 'x', requestId: 'r' });

const LESSON = 'html.lesson-01';
const lessonPath = `/v1/lessons/${LESSON}`;
const notePath = `/v1/lessons/${LESSON}/notes`;
const lessonOutline = Array.from({ length: 3 }, (_, i) => ({
  key: `html.lesson-0${i + 1}`,
  number: i + 1,
  titleAr: null,
  titleEn: `Topic ${i + 1}`,
}));
const fixtures: Record<string, () => unknown> = {
  '/v1/habits/weekly-summary': () =>
    weeklySummaryResponseSchema.parse({
      completedItems: 19,
      timerMinutes: 340,
      streak: null,
      evidence: { selfReport: 4, githubUrl: 3 },
      from: '2026-12-07T22:00:00.000Z',
      to: '2026-12-14T22:00:00.000Z',
      returning: false,
    }),
  '/v1/habits/eta': () =>
    etaResponseSchema.parse({
      status: 'ok',
      pacePerWeek: 2.5,
      weeksRemaining: 6,
    }),
  '/v1/habits/review-queue': () =>
    reviewQueueResponseSchema.parse({ items: [] }),
  '/v1/progress': () =>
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
  '/v1/tracks/front-end': () =>
    roadmapResponseSchema.parse({
      version: { label: 'Front-End spring release' },
      stages: [
        {
          key: 'html',
          position: 1,
          titleAr: 'HTML',
          titleEn: 'HTML',
          quiz: { state: 'unknown' },
          access: { state: 'unknown' },
        },
      ],
    }),
  '/v1/rewards': () =>
    rewardsResponseSchema.parse({
      configVersion: 1,
      balance: 400,
      level: 5,
      nextLevelAt: 520,
      badges: [],
      ledger: [],
    }),
  '/v1/streak': () =>
    streakResponseSchema.parse({
      current: 4,
      longest: 6,
      lastAttributedDate: '2026-11-01',
      ruleVersion: 1,
    }),
  '/v1/rewards/milestones': () =>
    milestonesResponseSchema.parse({
      configVersion: 1,
      milestones: [10, 25, 50, 100].map((threshold) => ({
        threshold,
        recordedAt: null,
      })),
      streak: { days: 7, earned: false },
    }),
  '/v1/me/preferences': () =>
    preferencesResponseSchema.parse({
      locale: 'en',
      theme: 'light',
      timeZone: 'Africa/Cairo',
      dailyMinutesGoal: 45,
      dailyTasksGoal: 3,
      onboardingCompletedAt: '2026-11-01T08:00:00.000Z',
    }),
  [lessonPath]: () =>
    lessonResponseSchema.parse({
      lesson: {
        ...lessonOutline[0]!,
        sourceUrl: 'https://elzero.org/html-1',
      },
      course: { key: 'html', titleAr: null, titleEn: 'HTML' },
      video: { playlistId: 'PLabcdefghij', index: 1 },
      outline: lessonOutline,
      previousKey: null,
      nextKey: lessonOutline[1]!.key,
    }),
  [notePath]: () =>
    lessonNoteResponseSchema.parse({
      note: {
        text: 'A saved note',
        version: 2,
        reviewLater: false,
        updatedAt: '2026-11-23T10:00:00.000Z',
      },
    }),
};
const progressPaths = [
  '/v1/habits/weekly-summary',
  '/v1/habits/eta',
  '/v1/habits/review-queue',
  '/v1/progress',
  '/v1/tracks/front-end',
];
const achievementsPaths = [
  '/v1/rewards',
  '/v1/streak',
  '/v1/me/preferences',
  '/v1/tracks/front-end',
  // #84c Part B.
  '/v1/rewards/milestones',
];
/** Every read answers 200 with its fixture, except the ones overridden. */
const answering =
  (over: Record<string, (call: Call) => Response | Promise<Response>> = {}) =>
  (call: Call) => {
    const path = pathOf(call);
    if (over[path]) return over[path]!(call);
    if (fixtures[path]) return json(200, fixtures[path]!());
    return error(404);
  };
/** Only `paths` answer; everything else times out. */
const onlyAnswering = (...paths: string[]) =>
  answering(
    Object.fromEntries(
      Object.keys(fixtures)
        .filter((path) => !paths.includes(path))
        .map((path) => [path, timeout]),
    ),
  );

type Session = { token?: boolean; user?: boolean; base?: string | null };
async function runPage(
  path: string,
  props: unknown,
  respond: (call: Call) => Response | Promise<Response>,
  locale: Locale,
  { token = true, user = true, base = 'http://api.test' }: Session = {},
) {
  const calls: Call[] = [];
  globalThis.fetch = ((url: string | URL, init: RequestInit = {}) => {
    const call = {
      url: String(url),
      method: (init.method ?? 'GET').toUpperCase(),
    };
    calls.push(call);
    return respond(call);
  }) as typeof fetch;
  const before = process.env.NEXT_PUBLIC_API_URL;
  if (base === null) delete process.env.NEXT_PUBLIC_API_URL;
  else process.env.NEXT_PUBLIC_API_URL = base;
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://supabase.test';
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'publishable-test';
  state.locale = locale;
  state.token = token;
  state.user = user;
  try {
    const mod = await load(path);
    const Page = mod.default as (p: unknown) => Promise<ReactElement>;
    const element = await Page(props);
    return { element, html: wrap(element), calls };
  } finally {
    globalThis.fetch = realFetch;
    if (before === undefined) delete process.env.NEXT_PUBLIC_API_URL;
    else process.env.NEXT_PUBLIC_API_URL = before;
    state.locale = 'en';
    state.token = true;
    state.user = true;
  }
}
type Respond = (call: Call) => Response | Promise<Response>;
const runProgress = (respond: Respond, locale: Locale = 'en', s?: Session) =>
  runPage('./progress/page', undefined, respond, locale, s);
const runAchievements = (
  respond: Respond,
  locale: Locale = 'en',
  s?: Session,
) => runPage('./achievements/page', undefined, respond, locale, s);
const runLesson = (respond: Respond, locale: Locale = 'en', s?: Session) =>
  runPage(
    './learn/[lesson]/page',
    { params: Promise.resolve({ lesson: LESSON }) },
    respond,
    locale,
    s,
  );
const hasWaking = (html: string) => hasClass(html, 'dashboard-waking');
const signedOut: Session = { token: false, user: false };

// --- AC 12 and 15: /learn/[lesson] -------------------------------------------------

test('AC12: signed out, the lesson page shows the sign-in line and link, with no fetch and no panel', async () => {
  for (const locale of locales) {
    const { html, calls } = await runLesson(timeout, locale, signedOut);
    assert.equal(calls.length, 0, `${locale}: no fetch`);
    assert.ok(!hasWaking(html), 'no panel');
    const message = byClass(html, 'lesson-message');
    assert.ok(textOf(message).includes(lessonCopy[locale].login));
    assert.match(message, /<a\b[^>]*href="\/login"/, 'the Sign in link');
    assert.ok(textOf(message).includes(lessonCopy[locale].signIn));
  }
});

test('AC12: a stale cookie (a token, no verified user) and a lesson read that times out keep today\u2019s unavailable line', async () => {
  for (const locale of locales) {
    const { html, calls } = await runLesson(timeout, locale, {
      token: true,
      user: false,
    });
    assert.equal(calls.length, 2, `${locale}: the lesson and the note`);
    assert.ok(!hasWaking(html), 'no panel');
    assert.ok(
      textOf(byClass(html, 'lesson-message')).includes(
        lessonCopy[locale].unavailable,
      ),
    );
  }
});

test('AC12: no API URL and no session keep today\u2019s unavailable line, with no fetch', async () => {
  for (const locale of locales) {
    const { html, calls } = await runLesson(answering(), locale, {
      ...signedOut,
      base: null,
    });
    assert.equal(calls.length, 0, locale);
    assert.ok(!hasWaking(html), 'no panel');
    assert.ok(
      textOf(byClass(html, 'lesson-message')).includes(
        lessonCopy[locale].unavailable,
      ),
    );
  }
});

test('AC15: signed in, the lesson and the note time out: the waking panel, two fetches and no /health', async () => {
  const LessonWaking = await exported<unknown>(VIEW, 'LessonWaking');
  for (const locale of locales) {
    const { element, html, calls } = await runLesson(timeout, locale);
    assert.equal(element.type, LessonWaking, `${locale}: LessonWaking`);
    assert.deepEqual(element.props, { locale });
    assert.ok(hasWaking(html));
    assert.equal(calls.length, 2, 'the lesson and the note, once each');
    assert.deepEqual(calls.map(pathOf).sort(), [lessonPath, notePath].sort());
    assert.ok(calls.every((c) => c.method === 'GET'));
    assert.ok(!calls.some((c) => pathOf(c) === '/health'), 'no probe');
    assert.ok(!hasClass(html, 'lesson-message'), 'no message');
  }
});

test('AC15: signed in, a 503 on the lesson shows the waking panel', async () => {
  for (const locale of locales) {
    const { html } = await runLesson(
      answering({ [lessonPath]: () => error(503) }),
      locale,
    );
    assert.ok(hasWaking(html), locale);
    assert.ok(!hasClass(html, 'lesson-message'));
  }
});

test('AC15: signed in, the lesson times out but the note answers: the waking panel', async () => {
  for (const locale of locales) {
    const { html, calls } = await runLesson(
      answering({ [lessonPath]: timeout }),
      locale,
    );
    assert.equal(calls.length, 2);
    assert.ok(hasWaking(html), locale);
  }
});

test('AC15: signed in, the lesson answers but the note times out: the workspace, no panel', async () => {
  for (const locale of locales) {
    const { html } = await runLesson(
      answering({ [notePath]: timeout }),
      locale,
    );
    assert.ok(!hasWaking(html), locale);
    assert.ok(hasClass(html, 'lesson-grid'), 'the workspace');
    assert.ok(!hasClass(html, 'lesson-message'));
  }
});

test('AC15: signed in, a 404, 403, 500 or 401 on the lesson keeps today\u2019s message, no panel', async () => {
  for (const locale of locales)
    for (const [status, key] of [
      [404, 'notFound'],
      [403, 'locked'],
      [500, 'error'],
      [401, 'login'],
    ] as const) {
      const { html } = await runLesson(
        answering({ [lessonPath]: () => error(status) }),
        locale,
      );
      assert.ok(!hasWaking(html), `${locale} ${status}: no panel`);
      assert.ok(
        textOf(byClass(html, 'lesson-message')).includes(
          lessonCopy[locale][key],
        ),
        `${locale} ${status}: ${key}`,
      );
    }
});

test('AC15: signed in with no API URL: the waking panel, with no fetch', async () => {
  for (const locale of locales) {
    const { html, calls } = await runLesson(answering(), locale, {
      base: null,
    });
    assert.equal(calls.length, 0, locale);
    assert.ok(hasWaking(html), locale);
  }
});

// --- AC 13: /progress ---------------------------------------------------------------

test('AC13: all five progress reads time out: the waking panel, five fetches and no /health', async () => {
  for (const locale of locales) {
    const { html, calls } = await runProgress(timeout, locale);
    assert.ok(hasWaking(html), `${locale}: waking`);
    assert.equal(calls.length, 5, 'the five reads, once each');
    assert.deepEqual(calls.map(pathOf).sort(), [...progressPaths].sort());
    assert.ok(calls.every((c) => c.method === 'GET'));
    assert.ok(!calls.some((c) => pathOf(c) === '/health'), 'no probe');
  }
});

test('AC13: a 503 on all five progress reads also shows the waking panel', async () => {
  for (const locale of locales) {
    const { html } = await runProgress(() => error(503), locale);
    assert.ok(hasWaking(html), locale);
    assert.ok(!hasClass(html, 'progress-summary'));
  }
});

test('AC13: /progress with no API URL: the waking panel, with no fetch', async () => {
  for (const locale of locales) {
    const { html, calls } = await runProgress(answering(), locale, {
      base: null,
    });
    assert.ok(hasWaking(html), locale);
    assert.equal(calls.length, 0);
  }
});

test('AC13: /v1/habits/eta fails with 500 and the rest succeed: ProgressView with the ETA failure, no panel', async () => {
  const habits = await habitsCopy();
  for (const locale of locales) {
    const { html } = await runProgress(
      answering({ '/v1/habits/eta': () => error(500) }),
      locale,
    );
    assert.ok(!hasWaking(html), `${locale}: no panel`);
    assert.ok(hasClass(html, 'progress-summary'), 'the view');
    const eta = allByClass(html, 'habits-card').find((card) =>
      /aria-labelledby="habits-eta-title"/.test(openTag(card)),
    );
    assert.ok(eta, 'the ETA card');
    assert.ok(textOf(eta).includes(habits[locale].error!), 'the ETA failure');
  }
});

test('AC13: all five progress reads return 401: the sign-in hints, no panel', async () => {
  const habits = await habitsCopy();
  for (const locale of locales) {
    const { html } = await runProgress(() => error(401), locale);
    assert.ok(!hasWaking(html), locale);
    assert.ok(textOf(html).includes(habits[locale].signIn!), 'sign-in hints');
  }
});

test('AC13: four progress reads time out and the roadmap answers: ProgressView, no panel', async () => {
  for (const locale of locales) {
    const { html, calls } = await runProgress(
      onlyAnswering('/v1/tracks/front-end'),
      locale,
    );
    assert.equal(calls.length, 5);
    assert.ok(!hasWaking(html), `${locale}: no panel`);
    assert.ok(hasClass(html, 'progress-summary'), 'the view');
  }
});

test('AC13: /progress signed out: ProgressSignedOut and no fetch', async () => {
  for (const locale of locales) {
    const { html, calls } = await runProgress(timeout, locale, signedOut);
    assert.equal(calls.length, 0, locale);
    assert.ok(hasClass(html, 'progress-signed-out'));
    assert.ok(!hasWaking(html));
  }
});

// --- AC 14: /achievements -----------------------------------------------------------

test('AC14: all five achievements reads time out: the waking panel, five fetches and no /health', async () => {
  for (const locale of locales) {
    const { html, calls } = await runAchievements(timeout, locale);
    assert.ok(hasWaking(html), `${locale}: waking`);
    assert.equal(calls.length, 5, 'the five reads (#84c), once each');
    assert.deepEqual(calls.map(pathOf).sort(), [...achievementsPaths].sort());
    assert.ok(calls.every((c) => c.method === 'GET'));
    assert.ok(!calls.some((c) => pathOf(c) === '/health'), 'no probe');
  }
});

test('AC14: a 503 on all four achievements reads also shows the waking panel', async () => {
  for (const locale of locales) {
    const { html } = await runAchievements(() => error(503), locale);
    assert.ok(hasWaking(html), locale);
    assert.ok(!hasClass(html, 'achievements-grid'));
  }
});

test('AC14: /achievements with no API URL: the waking panel, with no fetch', async () => {
  for (const locale of locales) {
    const { html, calls } = await runAchievements(answering(), locale, {
      base: null,
    });
    assert.ok(hasWaking(html), locale);
    assert.equal(calls.length, 0);
  }
});

test('AC14: /v1/streak fails with 500 alone: the view with the streak failure, no panel', async () => {
  const habits = await habitsCopy();
  for (const locale of locales) {
    const { html } = await runAchievements(
      answering({ '/v1/streak': () => error(500) }),
      locale,
    );
    assert.ok(!hasWaking(html), `${locale}: no panel`);
    assert.ok(hasClass(html, 'achievements-grid'), 'the view');
    const streak = byClass(html, 'achievements-streak');
    assert.ok(textOf(streak).includes(habits[locale].error!), 'streak failure');
  }
});

test('AC14: all four achievements reads return 401: no panel', async () => {
  const habits = await habitsCopy();
  for (const locale of locales) {
    const { html } = await runAchievements(() => error(401), locale);
    assert.ok(!hasWaking(html), locale);
    assert.ok(textOf(html).includes(habits[locale].signIn!), 'sign-in hints');
  }
});

test('AC14: only the saved preferences answer: the view, no panel', async () => {
  for (const locale of locales) {
    const { html, calls } = await runAchievements(
      onlyAnswering('/v1/me/preferences'),
      locale,
    );
    assert.equal(calls.length, 5);
    assert.ok(!hasWaking(html), `${locale}: no panel`);
    assert.ok(hasClass(html, 'achievements-grid'), 'the view');
  }
});

test('AC14: /achievements signed out: the signed-out view and no fetch', async () => {
  for (const locale of locales) {
    const { html, calls } = await runAchievements(timeout, locale, signedOut);
    assert.equal(calls.length, 0, locale);
    assert.ok(hasClass(html, 'achievements-signed-out'));
    assert.ok(!hasWaking(html));
  }
});

// --- AC 16: the gate scan ---------------------------------------------------------

function sources(dir: string, rel = ''): [string, string][] {
  const out: [string, string][] = [];
  for (const name of readdirSync(dir).sort()) {
    const full = `${dir}/${name}`;
    if (statSync(full).isDirectory())
      out.push(...sources(full, `${rel}${name}/`));
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name))
      out.push([`${rel}${name}`, readFileSync(full, 'utf8')]);
  }
  return out;
}
const renders = (source: string, name: string) =>
  new RegExp(`<${name}\\b|createElement\\(\\s*${name}\\b`).test(source);
const appSources = () =>
  sources(fileURLToPath(new URL('.', import.meta.url)).replace(/\/$/, ''));

test('AC16: ServerWaking renders only in the five files, and LessonWaking only in the lesson page', () => {
  const all = appSources();
  assert.deepEqual(
    all.filter(([, s]) => renders(s, 'ServerWaking')).map(([p]) => p),
    [
      'achievements/page.tsx',
      'dashboard/dashboard-waking.tsx',
      'learn/[lesson]/lesson-view.tsx',
      'profile/page.tsx',
      'progress/page.tsx',
    ],
  );
  assert.deepEqual(
    all.filter(([, s]) => renders(s, 'LessonWaking')).map(([p]) => p),
    ['learn/[lesson]/page.tsx'],
  );
});

test('AC16: on /progress and /achievements, <ServerWaking> comes after the signed-out return', () => {
  for (const path of ['./progress/page.tsx', './achievements/page.tsx']) {
    const page = read(path);
    const gate = page.search(/if \(!signedIn\) return\b/);
    assert.ok(gate >= 0, `${path}: the signed-out return`);
    const panel = page.indexOf('<ServerWaking');
    assert.ok(panel > gate, `${path}: <ServerWaking> after the gate`);
  }
});

test('AC16: on the lesson page, <LessonWaking> comes after the Promise.all, in a branch whose condition holds scope !== null', () => {
  const page = read(LESSON_PAGE);
  const reads = lessonReads.exec(page);
  assert.ok(reads, 'the Promise.all');
  const at = page.indexOf('<LessonWaking');
  assert.ok(at > reads.index + reads[0].length, 'after the reads');
  assert.equal(page.split('<LessonWaking').length - 1, 1, 'once');
  // The `if (…)` that guards it: the last one before it.
  const conditions = [
    ...page.slice(0, at).matchAll(/\bif \(([^\n]*)\)\s*(?:return|\{)?/g),
  ];
  const guard = conditions.at(-1);
  assert.ok(guard, 'an if before it');
  assert.match(guard[1]!, /\bscope !== null\b/, 'guarded by scope !== null');
});

// --- AC 20: boundaries --------------------------------------------------------------

test('AC20: no inline style, no route segment config and no query parameter in the changed files', () => {
  for (const path of changedFiles) {
    const source = read(`./${path}`);
    // lesson-view.tsx already holds one `style={hold}` on main (the hold
    // button); it stays the only one.
    assert.equal(
      (source.match(/\bstyle=/g) ?? []).length,
      path === 'learn/[lesson]/lesson-view.tsx' ? 1 : 0,
      `${path}: style=`,
    );
    assert.doesNotMatch(
      source,
      /export\s+const\s+(?:maxDuration|runtime|dynamic|revalidate|fetchCache)\b/,
      path,
    );
    assert.doesNotMatch(source, /\bsearchParams\b|process\.env\b/, path);
    assert.doesNotMatch(
      source,
      /\beyJ[A-Za-z0-9_-]{10,}|\bsk_(?:live|test)_|service_role|BEGIN [A-Z ]*PRIVATE KEY/,
      `${path}: no secret-like literal`,
    );
  }
});

test('AC20: the lockfile, package manifests, env examples and next.config.ts are byte-identical to main', () => {
  for (const [path, digest] of [
    ['../../../pnpm-lock.yaml', fileBytes['../../../pnpm-lock.yaml']],
    ['../../../package.json', fileBytes['../../../package.json']],
    ['../package.json', fileBytes['../package.json']],
    ['../next.config.ts', fileBytes['../next.config.ts']],
    ['../.env.example', fileBytes['../.env.example']],
    ['../../api/.env.example', fileBytes['../../api/.env.example']],
    [
      '../../../packages/database/.env.example',
      fileBytes['../../../packages/database/.env.example'],
    ],
  ] as const)
    assert.equal(fileSha(path), digest, `${path} is unchanged`);
  for (const path of [
    '../vercel.json',
    '../../../vercel.json',
    '../../../render.yaml',
  ])
    assert.ok(!existsSync(new URL(path, import.meta.url)), `no ${path}`);
});

test('AC20: supabase/, .github/, apps/api/ and packages/ are unchanged (build output aside)', () => {
  for (const [path, digest] of [
    ['../../../supabase/', pagesWake.trees['../../../supabase/']],
    ['../../../.github/', pagesWake.trees['../../../.github/']],
    [
      '../../api/',
      // re-taken for #41 assignments-live + #176 + #123 + #84c + #124 (merge) + #124 showcase_mine fix
      pagesWake.trees['../../api/'],
    ],
    [
      '../../../packages/',
      // re-taken for #41 assignments-live + #176 + #123 + #84c + #124 (merge) + #124 showcase_mine fix
      pagesWake.trees['../../../packages/'],
    ],
  ] as const)
    assert.equal(treeDigest(path), digest, `${path} is unchanged`);
});

const hasGit = (() => {
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();
test(
  'AC20: an untracked local file (.env.local, signing_keys.json) in a hashed folder leaves its digest alone',
  { skip: !hasGit },
  () => {
    const dir = mkdtempSync(`${tmpdir()}/tree-digest-`);
    try {
      const git = (...args: string[]) =>
        execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
      git('init', '-q');
      writeFileSync(`${dir}/index.ts`, 'export {};\n');
      git('add', 'index.ts');
      const before = treeDigest(`${dir}/`);
      writeFileSync(`${dir}/.env.local`, 'SECRET=local\n');
      writeFileSync(`${dir}/signing_keys.json`, '[]\n');
      writeFileSync(`${dir}/scratch.ts`, 'export {};\n');
      assert.equal(
        treeDigest(`${dir}/`),
        before,
        'untracked files are skipped',
      );
      writeFileSync(`${dir}/index.ts`, 'export const changed = 1;\n');
      assert.notEqual(treeDigest(`${dir}/`), before, 'a tracked edit counts');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);
