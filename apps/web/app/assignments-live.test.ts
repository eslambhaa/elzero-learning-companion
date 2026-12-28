import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as React from 'react';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { assignmentResponseSchema } from '@elzero/shared';

// assignments-live (#41 part), web: AC4, AC10, AC11, AC12-AC20 in English
// and Arabic. Spec: .abdy/jobs/assignments-live/spec.md.
// Contract (beyond the spec text), read by name so that each test fails on
// its own while the code is missing:
// - roadmap/stage-catalog.ts exports assignmentEntry(key) -> { courseKey,
//   groupKey, sourceUrl, siblings } | null; every StageGroup of stageDetail()
//   has `assignments: { key, titleEn, titleAr }[]` (AC12).
// - assignments/[id]/assignment-copy.ts exports hasBrowserCheck(courseKey,
//   assignmentKey) (AC16).
// - AssignmentView takes two more plain props: `siblings` (the
//   assignmentEntry siblings, or []) and `hasBrowserCheck` (boolean) (AC15).
// - ReviewWorkView takes one more plain prop, `taskUrl: string | null`, the
//   assignment's source URL from the server-only catalog (AC10).
// - AssignmentName takes an optional `withKey` prop (AC10).
// - The secondary links' visible text is the spec's text; their hidden hint
//   is a .visually-hidden span inside the link.

// --- Harness (as assignment-view.test.ts) --------------------------------------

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
const supabaseServer = fileURLToPath(
  new URL('./supabase-server.ts', import.meta.url),
);
createRequire(import.meta.url).cache[supabaseServer] = {
  id: supabaseServer,
  filename: supabaseServer,
  loaded: true,
  exports: {
    createSupabaseServerClient: async () => ({
      auth: {
        getSession: async () => ({ data: { session: null } }),
        getUser: async () => ({ data: { user: null }, error: null }),
      },
    }),
    getSignedIn: async () => false,
    getSignedInUserId: async () => null,
  },
} as never;

type Mod = Record<string, unknown>;
const load = (path: string) => import(path) as Promise<Mod>;
async function exported<T>(path: string, name: string): Promise<T> {
  const mod = await load(path);
  assert.equal(typeof mod[name], 'function', `${path} exports ${name}`);
  return mod[name] as T;
}
const VIEW = './assignments/[id]/assignment-view';
const COPY = './assignments/[id]/assignment-copy';
const CATALOG = './roadmap/stage-catalog';
const STAGE_VIEW = './roadmap/[stage]/stage-view';
const LESSON_VIEW = './learn/[lesson]/lesson-view';
const QUEUE_VIEW = './admin/reviews/queue-view';
const REVIEW_VIEW = './admin/reviews/[id]/review-view';
const REVIEWS_COPY = './admin/reviews-copy';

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
    .replace(/<script\b[\s\S]*?<\/script>/g, '')
    .replace(/<!-- -->/g, '')
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
const textOf = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\(\s+/g, '(')
    .replace(/\s+([).,:،])/g, '$1')
    .replace(/\s*–\s*/g, '–')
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
const classAt = (html: string, name: string) =>
  new RegExp(
    `<[a-zA-Z][\\w-]*\\b[^>]*\\bclass="(?:[^"]*\\s)?${name}(?:\\s[^"]*)?"`,
  ).exec(html)?.index ?? -1;
function byClass(html: string, name: string): string {
  const at = classAt(html, name);
  assert.ok(at >= 0, `no .${name}`);
  return outer(html, at);
}
const hasClass = (html: string, name: string) => classAt(html, name) >= 0;
const attr = (attrs: string, name: string) =>
  attrs.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`, 'i'))?.[1];
const links = (html: string) =>
  [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map((m) => ({
    attrs: m[1]!,
    href: attr(m[1]!, 'href') ?? '',
    inner: m[2]!,
    text: textOf(m[2]!),
  }));
const hidden = (html: string) =>
  [
    ...html.matchAll(
      /<span\b[^>]*class="visually-hidden"[^>]*>([\s\S]*?)<\/span>/g,
    ),
  ].map((m) => textOf(m[1]!));
const visible = (html: string) =>
  textOf(
    html.replace(
      /<span\b[^>]*class="visually-hidden"[^>]*>[\s\S]*?<\/span>/g,
      '',
    ),
  );
const externalIconPath = 'M14 4h6v6M20 4l-9 9';

// --- Inventory ---------------------------------------------------------------------

type Item = {
  itemKey: string;
  kind: string;
  position: number;
  titleEn: string | null;
  titleAr: string | null;
  sources?: { url: string; sourceName: string }[];
  assignmentGroupKey?: string | null;
};
type Course = {
  courseKey: string;
  assignmentGroups: { groupKey: string; position: number }[];
  items: Item[];
};
const inventory = JSON.parse(
  read('../../../content/front-end-development.inventory.json'),
) as { courses: Course[] };
const courseKeys = inventory.courses.map((course) => course.courseKey);
const allAssignments = inventory.courses.flatMap((course) =>
  course.items.filter((entry) => entry.kind === 'assignment'),
);
const groupItems = (course: Course, groupKey: string) =>
  course.items
    .filter((entry) => entry.assignmentGroupKey === groupKey)
    .sort((a, b) => a.position - b.position)
    .map((entry) => ({
      key: entry.itemKey,
      titleEn: entry.titleEn ?? null,
      titleAr: entry.titleAr ?? null,
    }));

type Sibling = { key: string; titleEn: string | null; titleAr: string | null };
type Entry = {
  courseKey: string;
  groupKey: string;
  sourceUrl: string | null;
  siblings: Sibling[];
};
type Group = {
  key: string;
  firstLesson: number;
  lastLesson: number;
  titleEn: string | null;
  titleAr: string | null;
  lessonCount: number;
  assignmentCount: number;
  lessonKey: string | null;
  assignmentsUrl: string | null;
  assignments?: Sibling[];
};
type Detail = { groups: Group[] } & Record<string, unknown>;
async function catalog() {
  const mod = await load(CATALOG);
  return {
    stageDetail: mod.stageDetail as (key: string) => Detail | null,
    stageSummaries: mod.stageSummaries as (keys: string[]) => unknown,
    assignmentEntry: mod.assignmentEntry as
      ((key: string) => Entry | null) | undefined,
  };
}
async function entryFn() {
  const { assignmentEntry } = await catalog();
  assert.equal(
    typeof assignmentEntry,
    'function',
    'stage-catalog exports assignmentEntry',
  );
  return assignmentEntry!;
}

// --- AC4 and AC11: learner copy ------------------------------------------------------

type Copy = Record<
  'en' | 'ar',
  {
    outcomes: Record<string, string>;
    card: Record<string, string>;
  } & Record<string, unknown>
>;
const copy = async () => (await load(COPY)).assignmentText as Copy;

test('AC4: accessUnknown has the new neutral wording; every other outcome string is unchanged', async () => {
  const t = await copy();
  assert.equal(
    t.en.outcomes.accessUnknown,
    'This stage cannot take your link right now. Your link was not saved.',
  );
  assert.equal(
    t.ar.outcomes.accessUnknown,
    'لا تستقبل هذه المرحلة رابطك الآن. لم يُحفظ رابطك.',
  );
  const others = {
    en: {
      saved: 'Your link was saved as an unverified submission.',
      invalid:
        'Enter a GitHub repository link that starts with https://github.com/.',
      locked: 'Complete the earlier stages first. Your link was not saved.',
      notFound: 'This assignment was not found. Your link was not saved.',
      rateLimited: 'Too many submissions for now. Try again later.',
      conflict: 'The link could not be saved. Send it again.',
      unauthenticated: 'Your session ended. Sign in, then try again.',
      unavailable:
        'Could not reach the service. Check your connection, then try again. Your link is not saved yet.',
      failed: 'Something went wrong. Try again.',
    },
    ar: {
      saved: 'حُفظ رابطك كتسليم غير موثّق.',
      invalid: 'أدخل رابط مستودع على GitHub يبدأ بـ https://github.com/.',
      locked: 'أكمل المراحل السابقة أولًا. لم يُحفظ رابطك.',
      notFound: 'لم يُعثر على هذا التكليف. لم يُحفظ رابطك.',
      rateLimited: 'عدد التسليمات كبير الآن. حاول لاحقًا.',
      conflict: 'تعذّر حفظ الرابط. أرسله مرة أخرى.',
      unauthenticated: 'انتهت جلستك. سجّل الدخول ثم أعد المحاولة.',
      unavailable:
        'تعذّر الوصول إلى الخدمة. تحقّق من اتصالك ثم حاول مرة أخرى. لم يُحفظ رابطك بعد.',
      failed: 'حدث خطأ ما. حاول مرة أخرى.',
    },
  };
  for (const locale of ['en', 'ar'] as const) {
    const { accessUnknown: _gone, ...rest } = t[locale].outcomes;
    assert.ok(_gone);
    assert.deepEqual(rest, others[locale], locale);
  }
});

test('AC4 (S5): the web keeps the accessUnknown kind and its mapping from stage_access_unknown', () => {
  const client = read('./api-client.ts');
  assert.match(client, /stage_access_unknown/);
  assert.match(client, /accessUnknown/);
});

const noResults = {
  en: 'Your submission goes to a human reviewer. Check and review results show here after you submit.',
  ar: 'يذهب تسليمك إلى مراجع بشري. تظهر نتائج الفحص والمراجعة هنا بعد التسليم.',
};

test('AC11: card.noResults says the submission goes to a human reviewer, in both languages', async () => {
  const t = await copy();
  assert.equal(t.en.card.noResults, noResults.en);
  assert.equal(t.ar.card.noResults, noResults.ar);
});

// --- AC16: the check runner gate --------------------------------------------------

test('AC16: hasBrowserCheck is true for html and css and for a key with its own definition only', async () => {
  const has = await exported<(course: string, key: string) => boolean>(
    COPY,
    'hasBrowserCheck',
  );
  for (const [course, key, expected] of [
    ['html', 'html.assignment-01', true],
    ['css', 'css.assignment-74', true],
    ['css', 'anything', true],
    // Every JavaScript assignment of the inventory (119) has a definition, so
    // a key past the last one stands for one without.
    ['javascript', 'javascript.assignment-120', false],
    ['javascript', 'javascript.assignment-119', true],
    ['javascript', 'javascript.assignment-001', true],
    ['reactjs', 'reactjs.assignment-08', true],
    ['reactjs', 'reactjs.assignment-09', false],
    ['command-line', 'command-line.assignment-01', false],
    ['jest', 'jest.assignment-01', false],
    ['typescript', 'typescript.assignment-01', false],
    ['sass', 'sass.assignment-01', false],
    // The course key is matched exactly (html.assignment-NN keys have their
    // own on-platform definitions since 0044, so another key stands here).
    ['HTML', 'css.assignment-99', false],
    ['', '', false],
    ['javascript', 'local-smoke-assignment', true],
    ['mystery', 'local-smoke-assignment', true],
  ] as const)
    assert.equal(has(course, key), expected, `${course} ${key}`);
});

// --- AC15 and AC16: the assignment page -------------------------------------------

const submissionId = '3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b';
function data(course: 'css' | 'javascript', latest = false) {
  const key =
    course === 'css' ? 'css.assignment-99' : 'javascript.assignment-002';
  return assignmentResponseSchema.parse({
    assignment: {
      key,
      titleAr: null,
      titleEn: 'Assignment 2',
      source: {
        url: `https://elzero.org/courses/${course}/assignments/sample`,
        sourceName: 'Elzero Web School',
        retrievedOn: '2026-11-21',
        attributionNote: null,
      },
    },
    course: {
      key: course,
      titleAr: null,
      titleEn: course === 'css' ? 'CSS' : 'JavaScript',
    },
    group: {
      key: `${course}.assignments-01-04`,
      position: 1,
      titleAr: null,
      titleEn: 'Group sample',
      firstLesson: 1,
      lastLesson: 4,
    },
    latestSubmission: latest
      ? {
          id: submissionId,
          assignmentKey: key,
          status: 'submitted',
          evidenceSource: 'github_url',
          verificationStatus: 'unverified',
          githubUrl: 'https://github.com/learner/repo',
          submittedAt: '2026-12-13T22:30:00.000Z',
        }
      : null,
  });
}
const siblingsOf = (course: 'css' | 'javascript'): Sibling[] =>
  course === 'css'
    ? [
        { key: 'css.assignment-01', titleEn: 'Assignment 1', titleAr: null },
        { key: 'css.assignment-99', titleEn: 'Assignment 2', titleAr: null },
        {
          key: 'css.assignment-03',
          titleEn: 'Assignment 3',
          titleAr: 'تكليف ٣',
        },
      ]
    : [
        {
          key: 'javascript.assignment-001',
          titleEn: 'Assignment 1',
          titleAr: null,
        },
        {
          key: 'javascript.assignment-002',
          titleEn: 'Assignment 2',
          titleAr: null,
        },
      ];
const actions = {
  start: async () => ({ ok: false, error: 'invalid' }),
  report: async () => ({ ok: false, error: 'invalid' }),
  submit: async () => ({ status: 'idle' }),
  loadDraft: async () => ({ ok: false, error: 'unavailable' }),
  saveDraft: async () => ({ ok: false, error: 'unavailable' }),
};
async function page(
  options: {
    locale?: 'en' | 'ar';
    course?: 'css' | 'javascript';
    siblings?: Sibling[];
    check?: boolean;
    latest?: boolean;
    result?: unknown;
  } = {},
) {
  const course = options.course ?? 'css';
  const View = await exported<React.FC<Record<string, unknown>>>(
    VIEW,
    'AssignmentView',
  );
  return wrap(
    createElement(View, {
      locale: options.locale ?? 'en',
      result: options.result ?? {
        ok: true,
        data: data(course, options.latest),
      },
      timeZone: 'Africa/Cairo',
      scope: 'u-1',
      assignmentKey: data(course).assignment.key,
      actions,
      siblings: options.siblings ?? siblingsOf(course),
      hasBrowserCheck: options.check ?? course === 'css',
    }),
  );
}

const reviewNote = {
  en: {
    title: 'Human review',
    text: 'This course has no automatic check here. A human reviewer reviews your link.',
  },
  ar: {
    title: 'مراجعة بشرية',
    text: 'لا يوجد فحص آلي لهذا المسار هنا. يراجع رابطك مراجع بشري.',
  },
};

test('AC16: with a browser check the runner shows exactly as today and no review note', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await page({ locale, course: 'css', check: true });
    assert.ok(hasClass(html, 'check-runner'), `${locale}: the runner`);
    assert.ok(!hasClass(html, 'assignment-review-note'), `${locale}: no note`);
  }
});

test('AC16: without a browser check a "Human review" card replaces the runner, in both languages', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await page({ locale, course: 'javascript', check: false });
    assert.ok(!hasClass(html, 'check-runner'), `${locale}: no runner`);
    const note = byClass(html, 'assignment-review-note');
    const h2 = note.match(/<h2\b[^>]*>([\s\S]*?)<\/h2>/)?.[1];
    assert.equal(h2 && textOf(h2), reviewNote[locale].title, locale);
    assert.ok(
      textOf(note).includes(reviewNote[locale].text),
      `${locale}: ${textOf(note)}`,
    );
    assert.ok(
      hasClass(note, 'ui-card') || /<section\b|<article\b|<div\b/.test(note),
    );
    // The submit form and the status card stay.
    assert.ok(hasClass(html, 'assignment-submit'));
    assert.ok(hasClass(html, 'assignment-status-card'));
  }
});

test('AC11: the status card shows the new no-results line in both languages', async () => {
  for (const locale of ['en', 'ar'] as const)
    for (const latest of [false, true]) {
      const html = await page({ locale, latest });
      const statusCard = byClass(html, 'assignment-status-card');
      assert.ok(
        textOf(statusCard).includes(noResults[locale]),
        `${locale} ${latest}`,
      );
    }
});

const navTitle = {
  en: 'Assignments in this group',
  ar: 'تكليفات هذه المجموعة',
};

test('AC15: with two or more siblings a group nav lists them in order, the current one marked', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await page({ locale });
    const nav = byClass(html, 'assignment-group-nav');
    assert.match(nav, /^<nav\b/);
    const labelledBy = attr(
      nav.match(/^<nav\b([^>]*)>/)![1]!,
      'aria-labelledby',
    );
    assert.ok(labelledBy, 'aria-labelledby');
    const h2 = new RegExp(
      `<h2\\b[^>]*\\bid="${labelledBy}"[^>]*>([\\s\\S]*?)</h2>`,
    ).exec(nav);
    assert.ok(h2, 'the h2 the nav is labelled by');
    assert.equal(textOf(h2[1]!), navTitle[locale]);
    const list = nav.match(/<ol\b[^>]*>([\s\S]*?)<\/ol>/)?.[1];
    assert.ok(list, 'an <ol>');
    const found = links(list);
    assert.deepEqual(
      found.map((link) => link.href),
      siblingsOf('css').map((s) => `/assignments/${encodeURIComponent(s.key)}`),
    );
    assert.deepEqual(
      found.map((link) => link.text),
      siblingsOf('css').map((s) =>
        locale === 'ar' ? (s.titleAr ?? s.titleEn) : (s.titleEn ?? s.titleAr),
      ),
    );
    for (const link of found) assert.match(link.inner, /<bdi\b/);
    const current = found.filter((link) =>
      /aria-current="page"/.test(link.attrs),
    );
    assert.equal(current.length, 1, 'one current');
    assert.equal(current[0]!.href, '/assignments/css.assignment-99');
    for (const link of found) assert.doesNotMatch(link.attrs, /target=/);
  }
});

test('AC15: keys are encoded in the nav links', async () => {
  const html = await page({
    siblings: [
      { key: 'css.assignment-99', titleEn: 'Assignment 2', titleAr: null },
      { key: 'css.a b/c', titleEn: 'Odd', titleAr: null },
    ],
  });
  const hrefs = links(byClass(html, 'assignment-group-nav')).map((l) => l.href);
  assert.ok(hrefs.includes(`/assignments/${encodeURIComponent('css.a b/c')}`));
});

test('AC15: one sibling or none renders no group nav; error and signed-out states render none', async () => {
  for (const siblings of [[], siblingsOf('css').slice(1, 2)])
    for (const locale of ['en', 'ar'] as const) {
      const html = await page({ locale, siblings });
      assert.ok(!hasClass(html, 'assignment-group-nav'), `${siblings.length}`);
      assert.ok(!html.includes(navTitle[locale]));
    }
  for (const error of ['notFound', 'locked', 'unavailable', 'unauthenticated'])
    for (const locale of ['en', 'ar'] as const) {
      const html = await page({ locale, result: { ok: false, error } });
      assert.ok(!hasClass(html, 'assignment-group-nav'), error);
      assert.ok(!html.includes(navTitle[locale]), error);
    }
  const Out = await exported<React.FC<Record<string, unknown>>>(
    VIEW,
    'AssignmentSignedOut',
  );
  const out = wrap(
    createElement(Out, { locale: 'en', assignmentKey: 'css.assignment-99' }),
  );
  assert.ok(!hasClass(out, 'assignment-group-nav'));
});

test('AC15: DOM order in the grid is status card, submit, check or review note, then group nav', async () => {
  for (const [course, check, third] of [
    ['css', true, 'check-runner'],
    ['javascript', false, 'assignment-review-note'],
  ] as const)
    for (const locale of ['en', 'ar'] as const) {
      const html = await page({ locale, course, check });
      const grid = byClass(html, 'assignment-grid');
      const order = [
        'assignment-status-card',
        'assignment-submit',
        third,
        'assignment-group-nav',
      ].map((name) => classAt(grid, name));
      for (const [i, at] of order.entries())
        assert.ok(at >= 0, `${course} ${locale}: item ${i} in the grid`);
      assert.deepEqual(
        [...order].sort((a, b) => a - b),
        order,
        `${course} ${locale}`,
      );
      const headings = [
        ...html.matchAll(/<h([12])\b[^>]*>([\s\S]*?)<\/h\1>/g),
      ].map((m) => `h${m[1]} ${textOf(m[2]!)}`);
      assert.equal(
        headings.at(-1),
        `h2 ${navTitle[locale]}`,
        'the nav h2 comes last',
      );
      assert.equal(headings.filter((h) => h.startsWith('h1 ')).length, 1);
    }
});

test('AC15: the page reads assignmentEntry synchronously and passes plain siblings and hasBrowserCheck', () => {
  const source = read('./assignments/[id]/page.tsx');
  assert.match(
    source,
    /import\s*\{[^}]*\bassignmentEntry\b[^}]*\}\s*from\s*'\.\.\/\.\.\/roadmap\/stage-catalog'/,
  );
  assert.match(
    source,
    /import\s*\{[^}]*\bhasBrowserCheck\b[^}]*\}\s*from\s*'\.\/assignment-copy'/,
  );
  assert.match(source, /assignmentEntry\(\s*assignmentKey\s*\)/);
  assert.doesNotMatch(source, /await\s+assignmentEntry/);
  assert.equal((source.match(/\bawait\b/g) ?? []).length, 2, 'no new await');
  assert.equal((source.match(/Promise\.all/g) ?? []).length, 2);
  const at = source.indexOf('<AssignmentView');
  assert.ok(at >= 0);
  const tag = source.slice(
    at,
    source.indexOf('/>', source.indexOf('actions={', at)),
  );
  assert.match(tag, /\bsiblings=\{/);
  assert.match(tag, /\bhasBrowserCheck=\{/);
  assert.doesNotMatch(source, /fetch\(|method:/);
});

// --- AC12 and AC17: the catalog -------------------------------------------------

test('AC12: every StageGroup lists its inventory assignments by position; uncovered ranges list none', async () => {
  const { stageDetail } = await catalog();
  for (const course of inventory.courses) {
    const detail = stageDetail(course.courseKey);
    assert.ok(detail, course.courseKey);
    for (const group of detail.groups) {
      assert.ok(Array.isArray(group.assignments), `${group.key} assignments`);
      const known = course.assignmentGroups.some(
        (g) => g.groupKey === group.key,
      );
      assert.deepEqual(
        group.assignments,
        known ? groupItems(course, group.key) : [],
        group.key,
      );
      assert.equal(group.assignmentCount, group.assignments!.length, group.key);
    }
  }
});

test('AC12: assignmentEntry gives course, group, source URL and siblings for every assignment; null otherwise', async () => {
  const entry = await entryFn();
  for (const course of inventory.courses)
    for (const item of course.items.filter((i) => i.kind === 'assignment')) {
      const found = entry(item.itemKey);
      assert.deepEqual(
        found,
        {
          courseKey: course.courseKey,
          groupKey: item.assignmentGroupKey,
          sourceUrl: item.sources?.[0]?.url ?? null,
          siblings: groupItems(course, item.assignmentGroupKey!),
        },
        item.itemKey,
      );
    }
  for (const key of [
    'html.lesson-01',
    'html.assignment-99',
    'nope',
    '',
    'html.assignments-01-05',
    'constructor',
    '__proto__',
  ])
    assert.equal(entry(key), null, key);
});

test('AC12: assignmentEntry returns a copy', async () => {
  const entry = await entryFn();
  const first = entry('html.assignment-01')!;
  first.siblings.push({ key: 'x', titleEn: 'x', titleAr: null });
  first.siblings[0]!.titleEn = 'changed';
  first.sourceUrl = 'https://example.org';
  const again = entry('html.assignment-01')!;
  assert.equal(again.siblings[0]!.titleEn, 'Assignment 1');
  assert.ok(!again.siblings.some((s) => s.key === 'x'));
  assert.notEqual(again.sourceUrl, 'https://example.org');
  const { stageDetail } = await catalog();
  assert.ok(
    !stageDetail('html')!.groups.some((g) =>
      (g.assignments ?? []).some((s) => s.key === 'x'),
    ),
  );
});

test('AC12 and AC20: the catalog stays server-only and the inventory is imported only there', () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(ts|tsx)$/.test(name) && !/\.test\.ts$/.test(name))
        files.push(path);
    }
  };
  const app = fileURLToPath(new URL('.', import.meta.url));
  walk(app);
  const importers = files.filter((path) =>
    /front-end-development\.inventory\.json/.test(readFileSync(path, 'utf8')),
  );
  // No new importer: the pages that read the inventory before this job,
  // and the catalog that now serves the assignment pages and the admin.
  for (const path of importers)
    assert.ok(
      [
        'page.tsx',
        join('roadmap', 'first-lesson.ts'),
        join('roadmap', 'stage-catalog.ts'),
      ].includes(path.slice(app.length)),
      path.slice(app.length),
    );
  for (const path of files) {
    const source = readFileSync(path, 'utf8');
    if (/^['"]use client['"]/.test(source.trimStart()))
      assert.doesNotMatch(
        source,
        /stage-catalog/,
        `${path.slice(app.length)} is a client module`,
      );
  }
});

test('AC17: 326 distinct assignment keys over the 8 courses, with the research totals per course', async () => {
  const { stageDetail } = await catalog();
  const expected: Record<string, number> = {
    html: 32,
    css: 74,
    javascript: 119,
    'command-line': 25,
    reactjs: 8,
    jest: 18,
    typescript: 26,
    sass: 24,
  };
  assert.deepEqual([...courseKeys].sort(), Object.keys(expected).sort());
  const keys: string[] = [];
  let groups = 0;
  for (const key of courseKeys) {
    const detail = stageDetail(key)!;
    const listed = detail.groups.flatMap((g) =>
      (g.assignments ?? []).map((s) => s.key),
    );
    groups += detail.groups.filter(
      (g) => (g.assignments ?? []).length > 0,
    ).length;
    assert.equal(listed.length, expected[key], key);
    keys.push(...listed);
  }
  assert.equal(groups, 70, '70 groups with assignments');
  assert.equal(keys.length, 326);
  assert.equal(new Set(keys).size, 326, 'distinct');
  assert.deepEqual(
    [...keys].sort(),
    allAssignments.map((entry) => entry.itemKey).sort(),
    'each one an inventory assignment key',
  );
});

// --- AC13 and AC17: the stage page ----------------------------------------------

type Stage = {
  key: string;
  position: number;
  titleAr: string | null;
  titleEn: string;
  quiz: { state: 'unknown' };
  access: { state: 'unknown' } | { state: 'locked'; preview: string };
};
const stageList = (locked?: string): Stage[] =>
  courseKeys.map((key, index) => ({
    key,
    position: index + 1,
    titleAr: null,
    titleEn: key,
    quiz: { state: 'unknown' },
    access:
      key === locked
        ? { state: 'locked', preview: 'Authorized fixture preview' }
        : { state: 'unknown' },
  }));
async function stagePage(
  stageKey: string,
  locale: 'en' | 'ar' = 'en',
  locked?: string,
) {
  const StageView = await exported<React.FC<Record<string, unknown>>>(
    STAGE_VIEW,
    'StageView',
  );
  const { stageDetail, stageSummaries } = await catalog();
  const list = stageList(locked);
  return wrap(
    createElement(StageView, {
      locale,
      result: { ok: true, data: { version: { label: 'test' }, stages: list } },
      stageKey,
      detail: stageDetail(stageKey),
      summaries: stageSummaries(list.map((entry) => entry.key)),
    }),
  );
}
/** Each group row (<li data-group>), nested lists included. */
function groupRows(html: string) {
  return [...html.matchAll(/<li\b[^>]*\bdata-group="([^"]+)"/g)].map((m) => ({
    key: m[1]!,
    body: outer(html, m.index!),
  }));
}
const stageCopy = {
  en: {
    label: 'Assignments in this group',
    external: 'Open on Elzero Web School',
    hint: '(opens Elzero Web School)',
  },
  ar: {
    label: 'تكليفات هذه المجموعة',
    external: 'افتحها على موقع أكاديمية الزيرو',
    hint: '(يفتح موقع أكاديمية الزيرو)',
  },
};

test('AC13: a group row lists every assignment as an internal link, titled and described by the group', async () => {
  const { stageDetail } = await catalog();
  for (const locale of ['en', 'ar'] as const) {
    const html = await stagePage('html', locale);
    const detail = stageDetail('html')!;
    assert.ok(
      detail.groups.every((g) => Array.isArray(g.assignments)),
      'groups carry assignments',
    );
    assert.equal(
      [...html.matchAll(/class="stage-group-assignments"/g)].length,
      detail.groups.filter((g) => (g.assignments ?? []).length > 0).length,
      'one list per group with assignments',
    );
    const rowsFound = groupRows(html);
    assert.deepEqual(
      rowsFound.map((row) => row.key),
      detail.groups.map((group) => group.key),
    );
    for (const row of rowsFound) {
      const group = detail.groups.find((g) => g.key === row.key)!;
      const assignments = group.assignments ?? [];
      if (assignments.length === 0) {
        assert.ok(!hasClass(row.body, 'stage-group-assignments'), row.key);
        continue;
      }
      const list = byClass(row.body, 'stage-group-assignments');
      assert.match(list, /^<ul\b/, row.key);
      assert.equal(
        attr(list.match(/^<ul\b([^>]*)>/)![1]!, 'aria-label'),
        stageCopy[locale].label,
      );
      const titleId = row.body.match(/<h3\b[^>]*\bid="([^"]+)"/)?.[1];
      assert.ok(titleId, 'group title id');
      const found = links(list);
      assert.deepEqual(
        found.map((link) => link.href),
        assignments.map((s) => `/assignments/${encodeURIComponent(s.key)}`),
        row.key,
      );
      for (const [i, link] of found.entries()) {
        const s = assignments[i]!;
        assert.equal(
          link.text,
          locale === 'ar' ? (s.titleAr ?? s.titleEn) : (s.titleEn ?? s.titleAr),
        );
        assert.match(link.inner, /<bdi\b/);
        assert.equal(attr(link.attrs, 'aria-describedby'), titleId);
        assert.doesNotMatch(link.attrs, /target=/);
      }
    }
  }
});

test('AC13: the external button is outlined and secondary, with the new text, hint and icon', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await stagePage('html', locale);
    const [first] = groupRows(html);
    const external = links(first!.body).find((link) =>
      link.href.startsWith('https://elzero.org/'),
    );
    assert.ok(external, 'the external button');
    assert.equal(
      external.href,
      'https://elzero.org/courses/html/assignments/elements-and-comments',
    );
    const classes = attr(external.attrs, 'class') ?? '';
    assert.match(classes, /\bstage-button-outlined\b/);
    assert.doesNotMatch(classes, /\bstage-button-filled\b/);
    assert.equal(visible(external.inner), stageCopy[locale].external);
    assert.deepEqual(hidden(external.inner), [stageCopy[locale].hint]);
    assert.ok(external.inner.includes(externalIconPath), 'ExternalIcon');
    assert.match(external.attrs, /target="_blank"/);
    assert.match(external.attrs, /rel="noopener noreferrer"/);
    // The Lessons button is unchanged.
    const lessons = links(first!.body).find((link) =>
      link.href.startsWith('/learn/'),
    );
    assert.equal(lessons?.href, '/learn/html.lesson-01');
  }
});

test('AC13: a locked stage shows no assignment list and no external button', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await stagePage('css', locale, 'css');
    assert.ok(!hasClass(html, 'stage-group-assignments'), locale);
    assert.doesNotMatch(html, /href="\/assignments\//);
    assert.ok(!html.includes(stageCopy[locale].external));
  }
});

test('AC17: every /assignments/ link on the 8 stage pages decodes to an inventory assignment, and all 326 are linked', async () => {
  const valid = new Set(allAssignments.map((entry) => entry.itemKey));
  const linked = new Set<string>();
  for (const key of courseKeys) {
    const html = await stagePage(key);
    for (const link of links(html))
      if (link.href.startsWith('/assignments/')) {
        const decoded = decodeURIComponent(
          link.href.slice('/assignments/'.length),
        );
        assert.ok(valid.has(decoded), `${key}: ${decoded}`);
        assert.equal(
          link.href,
          `/assignments/${encodeURIComponent(decoded)}`,
          'encoded',
        );
        linked.add(decoded);
      }
  }
  assert.equal(linked.size, 326);
});

// --- AC14: the lesson outline ----------------------------------------------------

async function lessonPage(locale: 'en' | 'ar', group: Group | null) {
  const LessonView = await exported<React.FC<Record<string, unknown>>>(
    LESSON_VIEW,
    'LessonView',
  );
  const outline = Array.from({ length: 8 }, (_, i) => ({
    key: `html.lesson-0${i + 1}`,
    number: i + 1,
    titleAr: null,
    titleEn: `Topic ${i + 1}`,
  }));
  return clean(
    renderToStaticMarkup(
      createElement(LessonView, {
        locale,
        result: {
          ok: true,
          data: {
            lesson: { ...outline[1]!, sourceUrl: 'https://elzero.org/html-2' },
            course: { key: 'html', titleAr: null, titleEn: 'HTML' },
            video: { playlistId: 'PLabcdefghij', index: 2 },
            outline,
            previousKey: outline[0]!.key,
            nextKey: outline[2]!.key,
          },
        },
        note: {
          status: 'ok',
          note: {
            text: '',
            version: 0,
            reviewLater: false,
            updatedAt: null,
          },
        },
        scope: 'user-a',
        actions: {
          save: async () => ({ status: 'failed' as const }),
          reload: async () => ({ status: 'failed' as const }),
        },
        group,
      }),
    ),
  );
}
const htmlGroup = (over: Partial<Group> = {}): Group => ({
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
  assignments: [1, 2, 3, 4].map((n) => ({
    key: `html.assignment-0${n}`,
    titleEn: `Assignment ${n}`,
    titleAr: null,
  })),
  ...over,
});
const lessonCopy = {
  en: {
    pill: 'Assignments 1–5 (4 assignments)',
    external: 'on Elzero Web School',
  },
  ar: { pill: null, external: 'على موقع أكاديمية الزيرو' },
};

test('AC14: the outline assignments pill links to the first assignment on our site, same text, no external marks', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await lessonPage(locale, htmlGroup());
    const pill = byClass(html, 'lesson-outline-assignments');
    assert.match(pill, /^<a\b/);
    const open = pill.match(/^<a\b([^>]*)>/)![1]!;
    assert.equal(attr(open, 'href'), '/assignments/html.assignment-01');
    assert.doesNotMatch(open, /target=/);
    assert.ok(!pill.includes(externalIconPath), 'no ExternalIcon');
    assert.deepEqual(hidden(pill), [], 'no hidden "opens Elzero" text');
    if (lessonCopy[locale].pill)
      assert.equal(visible(pill), lessonCopy[locale].pill);
    else assert.match(visible(pill), /1–5/);
  }
});

test('AC14: a small external link to the group page on Elzero sits next to the pill, in a new tab', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await lessonPage(locale, htmlGroup());
    const box = byClass(html, 'lesson-outline-links');
    const external = links(box).find((link) =>
      link.href.startsWith('https://elzero.org/'),
    );
    assert.ok(external, `${locale}: the external link`);
    assert.equal(
      external.href,
      'https://elzero.org/courses/html/assignments/elements-and-comments',
    );
    assert.equal(visible(external.inner), lessonCopy[locale].external);
    assert.equal(hidden(external.inner).length, 1, 'a hidden new-tab hint');
    assert.match(external.attrs, /target="_blank"/);
    assert.match(external.attrs, /rel="noopener noreferrer"/);
    const pillAt = box.indexOf('lesson-outline-assignments');
    assert.ok(
      pillAt >= 0 && box.indexOf(external.href) > pillAt,
      'after the pill',
    );
  }
});

test('AC14: no Elzero URL keeps the internal pill without the external link; no assignments shows no pill', async () => {
  const noUrl = await lessonPage('en', htmlGroup({ assignmentsUrl: null }));
  const pill = byClass(noUrl, 'lesson-outline-assignments');
  assert.equal(
    attr(pill.match(/^<a\b([^>]*)>/)![1]!, 'href'),
    '/assignments/html.assignment-01',
  );
  assert.doesNotMatch(byClass(noUrl, 'lesson-outline-links'), /elzero\.org/);
  const empty = await lessonPage(
    'en',
    htmlGroup({ assignments: [], assignmentCount: 0, assignmentsUrl: null }),
  );
  assert.ok(!hasClass(empty, 'lesson-outline-assignments'));
  assert.doesNotMatch(empty, /href="\/assignments\//);
  const none = await lessonPage('en', null);
  assert.ok(!hasClass(none, 'lesson-outline-assignments'));
});

test('AC14: lesson/page.tsx still passes the group and makes no new request', () => {
  const source = read('./learn/[lesson]/page.tsx');
  assert.match(source, /lessonGroup\(/);
  assert.doesNotMatch(source, /assignmentEntry|fetch\(/);
});

// --- AC10: admin review screens --------------------------------------------------

type ReviewsCopy = Record<
  'en' | 'ar',
  { types: Record<string, string>; review: Record<string, unknown> } & Record<
    string,
    unknown
  >
>;

test('AC10: reviews-copy names the assignment_submission type in both languages', async () => {
  const t = (await load(REVIEWS_COPY)).adminReviewsCopy as ReviewsCopy;
  assert.equal(t.en.types.assignment_submission, 'Assignment submission');
  assert.equal(t.ar.types.assignment_submission, 'تسليم تكليف');
  // The other labels are unchanged.
  assert.equal(t.en.types.check_failed, 'Failed check');
  assert.equal(t.en.types.project_submission, 'Project');
});

const reviewId = '6f1c2a4e-8b0d-4c3e-9a1f-2b3c4d5e6f70';
const otherReview = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const jobId = '0b1c2d3e-4f50-4617-8899-aabbccddeeff';
const me = '7d8e9f0a-1b2c-4d3e-8f4a-5b6c7d8e9f0a';
const queue = {
  reviews: [
    {
      id: reviewId,
      reason: 'assignment_submission',
      state: 'review_needed',
      dueAt: '2099-03-01T10:00:00.000Z',
      createdAt: '2026-12-22T08:00:00.000Z',
      claim: 'none',
      assignment: {
        key: 'html.assignment-05',
        titleAr: null,
        titleEn: 'Assignment 1',
      },
    },
    {
      id: otherReview,
      reason: 'check_failed',
      state: 'review_needed',
      dueAt: '2099-03-01T10:00:00.000Z',
      createdAt: '2026-12-22T08:00:00.000Z',
      claim: 'none',
      assignment: { key: 'js.untitled', titleAr: null, titleEn: null },
    },
  ],
  reviewsMore: false,
  checks: [
    {
      jobId,
      waitingSince: '2026-12-21T09:00:00.000Z',
      attemptCount: 3,
      assignment: {
        key: 'css.assignment-09',
        titleAr: null,
        titleEn: 'Assignment 2',
      },
    },
  ],
  checksMore: false,
};
const noop = new Proxy(
  {},
  { get: (_target, name) => (name === 'then' ? undefined : async () => null) },
);

test('AC10: queue rows show the title followed by the key in an ltr mono <bdi>, in both tables', async () => {
  const View = await exported<React.FC<Record<string, unknown>>>(
    QUEUE_VIEW,
    'ReviewQueueView',
  );
  for (const locale of ['en', 'ar'] as const) {
    const html = wrap(
      createElement(View, {
        locale,
        queue,
        actions: noop,
        now: new Date('2026-12-22T12:00:00.000Z'),
      }),
    );
    const rows = [...html.matchAll(/<tr\b[\s\S]*?<\/tr>/g)].map((m) => m[0]);
    const row = (key: string) => {
      const found = rows.find((r) => r.includes(key));
      assert.ok(found, key);
      return found;
    };
    for (const [key, title] of [
      ['html.assignment-05', 'Assignment 1'],
      ['css.assignment-09', 'Assignment 2'],
    ]) {
      const cell = row(key);
      assert.ok(
        textOf(cell).includes(`${title} ${key}`),
        `${locale}: ${textOf(cell)}`,
      );
      assert.match(
        cell,
        new RegExp(
          `<bdi\\b(?=[^>]*dir="ltr")(?=[^>]*class="mono")[^>]*>${key.replace('.', '\\.')}</bdi>`,
        ),
      );
    }
    // An untitled assignment shows its key once.
    assert.equal(textOf(row('js.untitled')).split('js.untitled').length - 1, 1);
    const types = { en: 'Assignment submission', ar: 'تسليم تكليف' };
    assert.ok(textOf(row('html.assignment-05')).includes(types[locale]));
  }
  assert.match(read('./admin/reviews/queue-view.tsx'), /\bwithKey\b/);
});

const work = {
  review: {
    id: reviewId,
    reason: 'assignment_submission',
    state: 'review_needed',
    dueAt: '2099-03-01T10:00:00.000Z',
    createdAt: '2026-12-22T08:00:00.000Z',
    originalReviewId: null,
    reviewerId: me,
    scores: null,
    feedback: null,
    total: null,
    verdict: null,
    finalizedAt: null,
  },
  assignment: {
    key: 'html.assignment-05',
    titleAr: null,
    titleEn: 'Assignment 1',
    githubUrl: 'https://github.com/learner/landing',
    submittedAt: '2026-12-22T08:00:00.000Z',
  },
  rubric: [
    { key: 'correctness', maxPoints: 40, position: 1 },
    { key: 'structure_semantics', maxPoints: 25, position: 2 },
    { key: 'styling_responsive', maxPoints: 20, position: 3 },
    { key: 'code_quality', maxPoints: 15, position: 4 },
  ],
  passThreshold: 70,
  check: null,
};
const taskUrl = 'https://elzero.org/courses/html/assignments/structure';
const taskText = {
  en: 'Read the task on Elzero Web School',
  ar: 'اقرأ نص التكليف على موقع أكاديمية الزيرو',
};
async function workView(locale: 'en' | 'ar', url: string | null | undefined) {
  const View = await exported<React.FC<Record<string, unknown>>>(
    REVIEW_VIEW,
    'ReviewWorkView',
  );
  return wrap(
    createElement(View, {
      locale,
      work,
      actions: noop,
      ...(url !== undefined && { taskUrl: url }),
    }),
  );
}

test('AC10: the review detail links to the task on Elzero under the GitHub link, in a new tab', async () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = await workView(locale, taskUrl);
    const all = links(html);
    const task = all.find((link) => link.href === taskUrl);
    assert.ok(task, `${locale}: the task link`);
    assert.equal(visible(task.inner), taskText[locale]);
    assert.equal(hidden(task.inner).length, 1, 'hidden new-tab text');
    assert.match(task.attrs, /target="_blank"/);
    assert.match(task.attrs, /rel="noopener noreferrer"/);
    const github = all.findIndex(
      (link) => link.href === work.assignment.githubUrl,
    );
    assert.ok(
      github >= 0 && all.indexOf(task) > github,
      'under the GitHub link',
    );
    // The h2 is unchanged: the title only.
    const h2 = html.match(/<h2\b[^>]*>([\s\S]*?)<\/h2>/)?.[1];
    assert.equal(h2 && textOf(h2), 'Assignment 1');
    assert.ok(
      textOf(html).includes(
        locale === 'en' ? 'Assignment submission' : 'تسليم تكليف',
      ),
    );
  }
});

test('AC10: no task link without a catalog URL', async () => {
  for (const url of [null, undefined])
    for (const locale of ['en', 'ar'] as const) {
      const html = await workView(locale, url);
      assert.ok(!html.includes(taskText[locale]), `${locale} ${url}`);
      assert.doesNotMatch(html, /href="https:\/\/elzero\.org/);
    }
});

test('AC10: the review page passes only the source URL from the server-only catalog', () => {
  const pageSource = read('./admin/reviews/[id]/page.tsx');
  assert.match(
    pageSource,
    /import\s*\{[^}]*\bassignmentEntry\b[^}]*\}\s*from\s*'\.\.\/\.\.\/\.\.\/roadmap\/stage-catalog'/,
  );
  assert.match(pageSource, /assignmentEntry\([^)]*\)\?\.sourceUrl/);
  assert.match(pageSource, /\btaskUrl=\{/);
  const view = read('./admin/reviews/[id]/review-view.tsx');
  assert.doesNotMatch(view, /stage-catalog|inventory/);
  assert.match(view, /\btaskUrl\b/);
});

// --- AC19: honesty and text ----------------------------------------------------

const banned: RegExp[] = [
  /XP/,
  /\bpassed\b/i,
  /ناجح/,
  /\bverified\b/i,
  /#\s*[0-9٠-٩]/,
  /assignment_submission/,
  /stage_access_unknown/,
  /\bunverified\b/,
];
function honest(where: string, text: string) {
  for (const pattern of banned)
    assert.doesNotMatch(text, pattern, `${where}: ${pattern}`);
  for (const m of text.matchAll(/موثّق/g))
    assert.equal(text.slice(m.index! - 4, m.index), 'غير ', `${where}: موثّق`);
}

test('AC19: the added copy has no XP, pass, verified, number or raw-code wording', async () => {
  const t = await copy();
  for (const locale of ['en', 'ar'] as const) {
    honest(`${locale} accessUnknown`, t[locale].outcomes.accessUnknown!);
    honest(`${locale} noResults`, t[locale].card.noResults!);
    honest(`${locale} note`, reviewNote[locale].text);
    // Stage page: the lists and the secondary button.
    const stage = await stagePage('javascript', locale);
    for (const row of groupRows(stage))
      if (hasClass(row.body, 'stage-group-assignments'))
        honest(
          `${locale} stage list`,
          textOf(byClass(row.body, 'stage-group-assignments')),
        );
    // Assignment page: the nav and the human-review note.
    const view = await page({ locale, course: 'javascript', check: false });
    honest(`${locale} nav`, textOf(byClass(view, 'assignment-group-nav')));
    honest(
      `${locale} review note`,
      textOf(byClass(view, 'assignment-review-note')),
    );
    // Lesson outline links.
    const lesson = await lessonPage(locale, htmlGroup());
    honest(
      `${locale} outline links`,
      textOf(byClass(lesson, 'lesson-outline-links')),
    );
  }
});

test('AC19: no promise of a time, a pass, XP or verification in the learner lines', async () => {
  const t = await copy();
  for (const line of [t.en.card.noResults!, reviewNote.en.text])
    assert.doesNotMatch(
      line,
      /\b(hours?|days?|soon|within|will pass|XP|verif)/i,
      line,
    );
});

test('AC19: the 83a bans still hold on /assignments/[id] with the nav and the review note', async () => {
  for (const locale of ['en', 'ar'] as const)
    for (const course of ['css', 'javascript'] as const)
      for (const latest of [false, true]) {
        const text = textOf(
          await page({ locale, course, check: course === 'css', latest }),
        );
        for (const pattern of [
          /XP/,
          /Rubric/i,
          /معايير التقييم/,
          /#\s*[0-9٠-٩]/,
          /Sandbox/i,
          /auto-?grader/i,
          /\bpassed\b/i,
          /ناجح/,
          /\bverified\b(?! automatically)/i,
        ])
          assert.doesNotMatch(text, pattern, `${locale} ${course}: ${pattern}`);
      }
});

// --- AC20: boundaries -------------------------------------------------------------

test('AC20: app/assignments has no fetch or method, and the view and copy stay server modules', () => {
  const dir = fileURLToPath(new URL('./assignments', import.meta.url));
  const files: string[] = [];
  const walk = (at: string) => {
    for (const name of readdirSync(at)) {
      const path = join(at, name);
      if (statSync(path).isDirectory()) walk(path);
      else files.push(path);
    }
  };
  walk(dir);
  for (const path of files) {
    const source = readFileSync(path, 'utf8');
    assert.doesNotMatch(source, /\bfetch\(/, path);
    assert.doesNotMatch(source, /\bmethod:/, path);
  }
  for (const name of ['assignment-view.tsx', 'assignment-copy.ts'])
    assert.doesNotMatch(
      read(`./assignments/[id]/${name}`).trimStart(),
      /^['"]use client['"]/,
      name,
    );
});

// --- AC18: stylesheet ------------------------------------------------------------

type Rule = { media: string | null; selectors: string[]; decls: string[][] };
function parseCss(source: string): Rule[] {
  const css = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules: Rule[] = [];
  const walk = (text: string, media: string | null) => {
    let i = 0;
    while (i < text.length) {
      const open = text.indexOf('{', i);
      if (open < 0) break;
      const prelude = text.slice(i, open).trim();
      let depth = 1;
      let j = open + 1;
      while (j < text.length && depth > 0) {
        if (text[j] === '{') depth += 1;
        else if (text[j] === '}') depth -= 1;
        j += 1;
      }
      const body = text.slice(open + 1, j - 1);
      if (prelude.startsWith('@media')) {
        const query = prelude.slice(6).trim();
        walk(body, media ? `${media} and ${query}` : query);
      } else if (!prelude.startsWith('@')) {
        rules.push({
          media,
          selectors: prelude
            .split(',')
            .map((selector) =>
              selector.trim().replace(/\s+/g, ' ').replace(/"/g, "'"),
            ),
          decls: body
            .split(';')
            .map((decl) => decl.trim())
            .filter(Boolean)
            .map((decl) => {
              const colon = decl.indexOf(':');
              return [
                decl.slice(0, colon).trim(),
                decl
                  .slice(colon + 1)
                  .trim()
                  .replace(/\s+/g, ' '),
              ];
            }),
        });
      }
      i = j;
    }
  };
  walk(css, null);
  return rules;
}
const px = (length: string) => {
  const match = length.match(/^([\d.]+)(px|rem|em)$/);
  assert.ok(match, `unreadable length ${length}`);
  return Number(match[1]) * (match[2] === 'px' ? 1 : 16);
};
const applies = (media: string | null, width: number) => {
  if (!media) return true;
  const features = [...media.matchAll(/\(([^)]+)\)/g)].map((m) => m[1]!);
  const types = media.replace(/\([^)]*\)/g, ' ').replace(/\band\b/g, ' ');
  if (/\b(print|not|only)\b/.test(types)) return false;
  return features.every((feature) => {
    const [name, size] = feature.split(':').map((part) => part.trim());
    if (name === 'min-width') return width >= px(size!);
    if (name === 'max-width') return width <= px(size!);
    return false;
  });
};
const stylesheet = read('./styles.css');
const rules = parseCss(stylesheet);
function valueWhere(test: RegExp, prop: string, width: number) {
  let found: string | undefined;
  for (const rule of rules)
    if (rule.selectors.some((s) => test.test(s)) && applies(rule.media, width))
      for (const [name, val] of rule.decls) if (name === prop) found = val;
  return found;
}
const sectionStart = () => {
  const at = stylesheet.search(/\/\*[^*]*Assignments live/);
  assert.ok(at >= 0, 'an "Assignments live" section');
  return at;
};
const sectionRules = () => {
  const start = sectionStart();
  const rest = stylesheet.slice(stylesheet.indexOf('*/', start) + 2);
  // Up to the next section comment that starts a line, if any.
  const next = rest.search(/\n\/\* [A-Z][^*]*\(#/);
  return parseCss(next < 0 ? rest : rest.slice(0, next));
};
const newSelector =
  /\.(stage-group-assignments|assignment-group-nav|assignment-review-note|lesson-outline-elzero|lesson-outline-assignments)\b/;

test('AC18: an "Assignments live" section after the 83a section holds every rule for the new parts', () => {
  const start = sectionStart();
  const old = stylesheet.search(/\/\*[^*]*Assignment \(#83a\)/);
  assert.ok(old >= 0 && start > old, 'after the 83a section');
  for (const rule of parseCss(stylesheet.slice(0, start)))
    for (const selector of rule.selectors)
      assert.doesNotMatch(
        selector,
        /\.(stage-group-assignments|assignment-group-nav|assignment-review-note)\b/,
        `${selector} is before the section`,
      );
  assert.ok(sectionRules().length >= 3, 'rules in the section');
});

test('AC18: the section uses logical properties, existing tokens, scale radii, no order and no animation', () => {
  const tokens = new Set(
    [...stylesheet.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]!),
  );
  for (const rule of sectionRules())
    for (const [prop, val] of rule.decls) {
      const where = `${rule.selectors.join(', ')} { ${prop}: ${val} }`;
      assert.doesNotMatch(
        val!,
        /#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?|hwb|lab|lch|oklch)\(/,
        where,
      );
      for (const m of val!.matchAll(/var\((--[\w-]+)/g))
        assert.ok(tokens.has(m[1]!), `${where}: ${m[1]} is an existing token`);
      assert.doesNotMatch(prop!, /^--/, `${where}: no new tokens`);
      assert.doesNotMatch(
        prop!,
        /^(?:(?:margin|padding|border|inset|scroll-margin|scroll-padding)-(?:left|right|top|bottom)\b|(?:left|right|top|bottom)$|(?:min-|max-)?(?:width|height)$|border-(?:top|bottom)-(?:left|right)-radius$)/,
        where,
      );
      assert.doesNotMatch(prop!, /^(transition|animation)/, where);
      assert.notEqual(prop, 'order', where);
      if (prop === 'flex-direction')
        assert.doesNotMatch(val!, /reverse/, where);
      if (/^(text-align|float|clear)$/.test(prop!))
        assert.doesNotMatch(val!, /\b(left|right)\b/, where);
      if (prop === 'border-radius')
        for (const part of val!.split(/[\s/]+/))
          assert.ok(
            ['0', '50%', '8px', '12px', '16px', '28px', '9999px'].includes(
              part,
            ),
            where,
          );
      if (prop === 'white-space') assert.doesNotMatch(val!, /nowrap/, where);
    }
});

test('AC15 and AC18: the grid areas are submit/status over check/group from 1100px, one column below', () => {
  assert.equal(
    valueWhere(/^\.assignment-grid$/, 'grid-template-areas', 1440)
      ?.replace(/"/g, "'")
      .replace(/\s+/g, ' '),
    "'submit status' 'check group'",
  );
  assert.equal(
    valueWhere(/\.assignment-group-nav\b/, 'grid-area', 1440),
    'group',
  );
  assert.equal(
    valueWhere(/\.assignment-review-note\b/, 'grid-area', 1440),
    'check',
  );
  for (const width of [320, 920, 1099])
    assert.doesNotMatch(
      valueWhere(/^\.assignment-grid$/, 'grid-template-areas', width) ?? '',
      /group/,
      `${width}px is one column`,
    );
});

test('AC18: new links are at least 44px tall up to 920px, wrap, and keep a 3px focus ring', () => {
  const section = sectionRules();
  for (const part of [
    /\.stage-group-assignments\b/,
    /\.assignment-group-nav\b/,
  ])
    for (const width of [320, 920]) {
      const tall = section.some(
        (rule) =>
          applies(rule.media, width) &&
          rule.selectors.some(
            (s) => part.test(s) && /\ba\b|link|li\b/.test(s),
          ) &&
          rule.decls.some(
            ([prop, val]) =>
              prop === 'min-block-size' &&
              /^[\d.]+(px|rem)$/.test(val!) &&
              px(val!) >= 44,
          ),
      );
      assert.ok(tall, `${part} links at least 44px at ${width}px`);
    }
  const wraps = section.some(
    (rule) =>
      rule.selectors.some((s) => /^\.stage-group-assignments$/.test(s)) &&
      rule.decls.some(
        ([prop, val]) =>
          (prop === 'flex-wrap' && val === 'wrap') ||
          (prop === 'display' && /grid/.test(val!)),
      ),
  );
  assert.ok(wraps, 'the stage list wraps');
  const focus = section.some(
    (rule) =>
      rule.selectors.some(
        (s) => /:focus-visible/.test(s) && newSelector.test(s),
      ) &&
      rule.decls.some(
        ([prop, val]) =>
          prop === 'outline' && /^3px solid var\(--focus\)$/.test(val!),
      ),
  );
  assert.ok(focus, '3px var(--focus) ring on the new links');
  for (const rule of section)
    for (const [prop, val] of rule.decls)
      if (prop === 'outline' || prop === 'outline-style')
        assert.doesNotMatch(val!, /^(none|0)$/, rule.selectors.join(', '));
});

test('AC18: every SVG in the new parts is aria-hidden', async () => {
  const parts: string[] = [];
  for (const locale of ['en', 'ar'] as const) {
    const stage = await stagePage('html', locale);
    for (const row of groupRows(stage)) parts.push(row.body);
    const view = await page({ locale, course: 'javascript', check: false });
    parts.push(byClass(view, 'assignment-group-nav'));
    parts.push(byClass(view, 'assignment-review-note'));
    parts.push(
      byClass(await lessonPage(locale, htmlGroup()), 'lesson-outline-links'),
    );
  }
  for (const part of parts)
    for (const svg of part.match(/<svg\b[^>]*>/g) ?? [])
      assert.match(svg, /aria-hidden="true"/, svg);
});
