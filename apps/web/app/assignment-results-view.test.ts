import { test } from 'node:test';
import assert from 'node:assert/strict';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as React from 'react';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { assignmentResponseSchema, checkCriterionById } from '@elzero/shared';

// #41 part 41b, web (spec .abdy/jobs/41b/spec.md AC11-AC15), in English and
// Arabic. The assignment page shows the learner's check and review results
// from GET /v1/assignments/:id `results`; the reviewer's page words the
// check of an assignment_submission review.
// Contract read by name:
// - assignment-copy.ts `assignmentText[locale].results` holds the copy below.
// - The results card has class `assignment-results-card`, its browser-check
//   part `assignment-results-check`, its human-review part
//   `assignment-results-review`; each check criterion is an <li> in the
//   check part, each rubric criterion an <li> in the review part.
// - reviews-copy.ts `review.checkBrowser(status, attempts)` words a check
//   with status passed/failed.

// --- Harness (as assignments-live.test.ts) ------------------------------------------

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
type Json = Record<string, unknown>;
type Locale = 'en' | 'ar';
const load = (path: string) => import(path) as Promise<Mod>;
async function exported<T>(path: string, name: string): Promise<T> {
  const mod = await load(path);
  assert.equal(typeof mod[name], 'function', `${path} exports ${name}`);
  return mod[name] as T;
}
const VIEW = './assignments/[id]/assignment-view';
const COPY = './assignments/[id]/assignment-copy';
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
const items = (html: string) =>
  [...html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((m) => textOf(m[1]!));

// --- Fixtures ---------------------------------------------------------------------------

const submissionId = '3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b';
const reviewId = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const criteria = [
  { id: 'has-title', label: 'The page has a title', passed: false },
  {
    id: 'html-lang',
    label: 'The html element has a lang attribute',
    passed: true,
  },
  // A stored id that left the catalog keeps its stored label.
  { id: 'gone-criterion', label: 'An old stored label', passed: true },
];
const check = (over: Json = {}) => ({
  status: 'failed',
  attemptCount: 1,
  resultSource: 'browser',
  verificationStatus: 'unverified',
  verified: false,
  criteria,
  checkedAt: '2026-12-20T10:00:00.000Z',
  ...over,
});
const review = (over: Json = {}) => ({
  reason: 'assignment_submission',
  state: 'review_needed',
  dueAt: '2026-12-23T10:00:00.000Z',
  createdAt: '2026-12-20T10:00:00.000Z',
  ...over,
});
const scores = {
  correctness: 35,
  structure_semantics: 20,
  styling_responsive: 15,
  code_quality: 10,
};
const finalized = (over: Json = {}) =>
  review({
    state: 'finalized',
    finalizedAt: '2026-12-21T10:00:00.000Z',
    total: 80,
    verdict: 'pass',
    scores,
    feedback: 'Clear structure; the form needs labels.',
    ...over,
  });

function data(course: 'css' | 'javascript', results?: unknown, latest = true) {
  const key =
    course === 'css' ? 'css.assignment-02' : 'javascript.assignment-050';
  return assignmentResponseSchema.parse({
    assignment: { key, titleAr: null, titleEn: 'Assignment 2', source: null },
    course: {
      key: course,
      titleAr: null,
      titleEn: course === 'css' ? 'CSS' : 'JavaScript',
    },
    group: null,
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
    ...(results !== undefined && { results }),
  });
}
const actions = {
  start: async () => ({ ok: false, error: 'invalid' }),
  report: async () => ({ ok: false, error: 'invalid' }),
  submit: async () => ({ status: 'idle' }),
  loadDraft: async () => ({ ok: false, error: 'unavailable' }),
  saveDraft: async () => ({ ok: false, error: 'unavailable' }),
};
async function page(
  options: {
    locale?: Locale;
    course?: 'css' | 'javascript';
    results?: unknown;
    latest?: boolean;
  } = {},
) {
  const course = options.course ?? 'css';
  const View = await exported<React.FC<Record<string, unknown>>>(
    VIEW,
    'AssignmentView',
  );
  const value = data(course, options.results, options.latest ?? true);
  return wrap(
    createElement(View, {
      locale: options.locale ?? 'en',
      result: { ok: true, data: value },
      timeZone: 'Africa/Cairo',
      scope: 'u-1',
      assignmentKey: value.assignment.key,
      actions,
      siblings: [],
      hasBrowserCheck: course === 'css',
    }),
  );
}

// --- The copy (the contract) ----------------------------------------------------------

const copy = {
  en: {
    title: 'Check and review results',
    failed:
      'Your check and review results could not be loaded right now. Reload the page later.',
    checkTitle: 'Browser check',
    unverified:
      'Unverified feedback from your browser: it never passes the assignment. A human reviewer decides.',
    checkNone: 'No browser check has run on your latest submission yet.',
    checkRunning:
      'Your last check has not finished. Run it again from the check on this page.',
    checkMet: 'Your last check met every criterion it checks.',
    checkNotMet: 'Your last check found criteria that are not met yet.',
    checkStopped:
      'Your last check stopped after several tries and went to a human reviewer.',
    met: 'Met',
    notMet: 'Not met',
    reviewTitle: 'Human review',
    reviewNone: 'No human review has started for this assignment yet.',
    reviewWaiting:
      'Waiting for a reviewer. The target is a reply within 72 hours.',
    reviewAudit: 'A reviewer scored your work and is finishing the review.',
    reviewPass: 'Your submission reached the pass mark in the human review.',
    reviewFail:
      'Below the pass mark for now. Read the feedback, improve your work and submit again.',
    total: 'Score: 80 / 100',
    threshold: 'A pass needs 70 or more.',
    feedback: "Reviewer's feedback",
    appeal: 'This is a second, independent review that you asked for.',
    rubric: [
      'Correctness: 35 / 40',
      'Structure and semantics: 20 / 25',
      'Styling and responsiveness: 15 / 20',
      'Code quality: 10 / 15',
    ],
  },
  ar: {
    title: 'نتائج الفحص والمراجعة',
    failed: 'تعذّر تحميل نتائج الفحص والمراجعة الآن. أعد تحميل الصفحة لاحقًا.',
    checkTitle: 'فحص المتصفح',
    unverified:
      'ملاحظات غير موثّقة من متصفحك: لا تعني نجاح التكليف أبدًا. القرار لمراجع بشري.',
    checkNone: 'لم يُجرَ فحص في المتصفح على آخر تسليم لك بعد.',
    checkRunning: 'لم ينتهِ فحصك الأخير. أعد تشغيله من الفحص في هذه الصفحة.',
    checkMet: 'حقّق فحصك الأخير كل المعايير التي يفحصها.',
    checkNotMet: 'وجد فحصك الأخير معايير لم تتحقق بعد.',
    checkStopped: 'توقّف فحصك الأخير بعد عدة محاولات وذهب إلى مراجع بشري.',
    met: 'متحقّق',
    notMet: 'غير متحقّق',
    reviewTitle: 'المراجعة البشرية',
    reviewNone: 'لم تبدأ مراجعة بشرية لهذا التكليف بعد.',
    reviewWaiting: 'في انتظار مراجع. الهدف أن يصلك الرد خلال ٧٢ ساعة.',
    reviewAudit: 'قيّم المراجع عملك ويُنهي المراجعة الآن.',
    reviewPass: 'نجح تسليمك في المراجعة البشرية.',
    reviewFail: 'لم ينجح بعد. اقرأ الملاحظات وحسّن عملك ثم سلّم مرة أخرى.',
    total: 'الدرجة: ٨٠ من ١٠٠',
    threshold: 'النجاح يحتاج ٧٠ أو أكثر.',
    feedback: 'ملاحظات المراجع',
    appeal: 'هذه مراجعة ثانية مستقلة طلبتها.',
    rubric: [
      'صحة الحل: ٣٥ من ٤٠',
      'البنية ودلالة العناصر: ٢٠ من ٢٥',
      'التنسيق والتجاوب: ١٥ من ٢٠',
      'جودة الكود: ١٠ من ١٥',
    ],
  },
} as const;
const locales = ['en', 'ar'] as const;
const label = (id: string, locale: Locale, stored: string) => {
  const found = checkCriterionById(id);
  return found ? found[locale] : stored;
};

// --- AC11 and AC12: absent and failed results -------------------------------------------

test('AC11: without results (an older API) the page is as today: no results card', async () => {
  for (const locale of locales) {
    const html = await page({ locale });
    assert.ok(!hasClass(html, 'assignment-results-card'), locale);
  }
});

test('AC12: results null shows the card with the error line and nothing else', async () => {
  for (const locale of locales) {
    const html = await page({ locale, results: null });
    const card = byClass(html, 'assignment-results-card');
    const text = textOf(card);
    assert.ok(text.includes(copy[locale].title), `${locale} title`);
    assert.ok(text.includes(copy[locale].failed), `${locale} error`);
    assert.ok(!hasClass(card, 'assignment-results-check'), locale);
    assert.ok(!hasClass(card, 'assignment-results-review'), locale);
  }
});

// --- AC13: the browser check part --------------------------------------------------------

test('AC13: no check and no review yet say so, with the unverified line', async () => {
  for (const locale of locales) {
    const html = await page({
      locale,
      results: { check: null, review: null },
    });
    const card = byClass(html, 'assignment-results-card');
    const checkPart = textOf(byClass(card, 'assignment-results-check'));
    assert.ok(checkPart.includes(copy[locale].checkTitle), locale);
    assert.ok(checkPart.includes(copy[locale].checkNone), locale);
    assert.ok(checkPart.includes(copy[locale].unverified), locale);
    const reviewPart = textOf(byClass(card, 'assignment-results-review'));
    assert.ok(reviewPart.includes(copy[locale].reviewTitle), locale);
    assert.ok(reviewPart.includes(copy[locale].reviewNone), locale);
  }
});

test('AC13: a failed check lists each criterion as met or not met, catalog labels by id, stored label as fallback', async () => {
  for (const locale of locales) {
    const html = await page({
      locale,
      results: { check: check(), review: null },
    });
    const part = byClass(html, 'assignment-results-check');
    const text = textOf(part);
    assert.ok(text.includes(copy[locale].checkNotMet), locale);
    assert.ok(text.includes(copy[locale].unverified), locale);
    assert.deepEqual(
      items(part),
      criteria.map(
        (c) =>
          `${label(c.id, locale, c.label)}: ${c.passed ? copy[locale].met : copy[locale].notMet}`,
      ),
      locale,
    );
  }
});

test('AC13: passed, pending, queued, running and needs_review checks get their own line', async () => {
  const cases = [
    ['passed', 'checkMet'],
    ['pending', 'checkRunning'],
    ['queued', 'checkRunning'],
    ['running', 'checkRunning'],
    ['needs_review', 'checkStopped'],
  ] as const;
  for (const locale of locales)
    for (const [status, line] of cases) {
      const html = await page({
        locale,
        results: {
          check: check({
            status,
            criteria: status === 'passed' ? criteria : [],
          }),
          review: null,
        },
      });
      const text = textOf(byClass(html, 'assignment-results-check'));
      assert.ok(text.includes(copy[locale][line]), `${locale} ${status}`);
      assert.ok(text.includes(copy[locale].unverified), `${locale} ${status}`);
    }
});

test('AC13: a page with no browser check shows no check part, even with check data', async () => {
  for (const locale of locales) {
    const html = await page({
      locale,
      course: 'javascript',
      results: { check: check(), review: null },
    });
    const card = byClass(html, 'assignment-results-card');
    assert.ok(!hasClass(card, 'assignment-results-check'), locale);
    assert.ok(hasClass(card, 'assignment-results-review'), locale);
  }
});

// --- AC13: the human review part ---------------------------------------------------------

test('AC13: a waiting and an audit review say where it stands, with no score', async () => {
  for (const locale of locales) {
    for (const [state, line] of [
      ['review_needed', 'reviewWaiting'],
      ['audit', 'reviewAudit'],
    ] as const) {
      const html = await page({
        locale,
        results: { check: null, review: review({ state }) },
      });
      const part = textOf(byClass(html, 'assignment-results-review'));
      assert.ok(part.includes(copy[locale][line]), `${locale} ${state}`);
      assert.ok(!part.includes(copy[locale].total), `${locale} ${state}`);
    }
  }
});

test('AC13: a finalized pass shows the total, the verdict, each rubric criterion and the feedback as text', async () => {
  for (const locale of locales) {
    const html = await page({
      locale,
      results: { check: null, review: finalized() },
    });
    const part = byClass(html, 'assignment-results-review');
    const text = textOf(part);
    assert.ok(text.includes(copy[locale].reviewPass), locale);
    assert.ok(text.includes(copy[locale].total), locale);
    assert.ok(text.includes(copy[locale].threshold), locale);
    assert.ok(text.includes(copy[locale].feedback), locale);
    assert.deepEqual(items(part), copy[locale].rubric, locale);
    assert.match(
      part,
      /<bdi dir="auto">Clear structure; the form needs labels\.<\/bdi>/,
      locale,
    );
  }
});

test('the status badge follows the finalized review, and only it', async () => {
  const cases = [
    [
      finalized(),
      'success',
      'Reviewed: pass mark reached',
      'مقبول بعد المراجعة',
    ],
    [
      finalized({ total: 40, verdict: 'fail' }),
      'warning',
      'Reviewed: below the pass mark',
      'روجع، ولم يُقبل بعد',
    ],
    [review(), 'info', 'Submitted, unverified', 'مُسلَّم، غير موثّق'],
    [
      review({ state: 'audit' }),
      'info',
      'Submitted, unverified',
      'مُسلَّم، غير موثّق',
    ],
    [null, 'info', 'Submitted, unverified', 'مُسلَّم، غير موثّق'],
  ] as const;
  for (const locale of locales)
    for (const [value, tone, en, ar] of cases) {
      const html = await page({
        locale,
        // A met browser check never changes the status.
        results: { check: check({ status: 'passed' }), review: value },
      });
      const badge = byClass(html, 'assignment-status');
      assert.equal(textOf(badge), locale === 'en' ? en : ar);
      assert.match(badge, new RegExp(`ui-tone-${tone}\\b`), en);
      assert.equal(
        /submitting alone is not a pass|التسليم وحده ليس نجاحًا/.test(
          textOf(html),
        ),
        tone !== 'success',
        `${locale} ${en}: the note`,
      );
    }
});

test('AC13: a finalized fail says not passed yet; unknown rubric keys show points only; feedback markup stays text', async () => {
  for (const locale of locales) {
    const html = await page({
      locale,
      results: {
        check: null,
        review: finalized({
          total: 40,
          verdict: 'fail',
          scores: { correctness: 30, extra_key: 10 },
          feedback: '<script>alert(1)</script>',
        }),
      },
    });
    const part = byClass(html, 'assignment-results-review');
    const text = textOf(part);
    assert.ok(text.includes(copy[locale].reviewFail), locale);
    assert.ok(!text.includes(copy[locale].reviewPass), locale);
    const list = items(part);
    assert.equal(
      list[0],
      copy[locale].rubric[0].replace(
        locale === 'ar' ? '٣٥' : '35',
        locale === 'ar' ? '٣٠' : '30',
      ),
    );
    assert.ok(list[1]!.includes('extra_key'), 'the unknown key');
    assert.ok(list[1]!.includes(locale === 'ar' ? '١٠' : '10'), 'its points');
    assert.doesNotMatch(list[1]!, /\/|من/, 'no maximum for an unknown key');
    assert.ok(!/<script/i.test(part), 'no script element');
    assert.ok(part.includes('&lt;script&gt;'), 'the markup is shown as text');
  }
});

test('AC13: an appeal review says it is a second, independent review', async () => {
  for (const locale of locales) {
    const html = await page({
      locale,
      results: { check: null, review: review({ reason: 'appeal' }) },
    });
    const text = textOf(byClass(html, 'assignment-results-review'));
    assert.ok(text.includes(copy[locale].appeal), locale);
  }
});

// --- AC14: copy parity, honesty and order -----------------------------------------------

const keysOf = (value: unknown, prefix = ''): string[] =>
  value && typeof value === 'object'
    ? Object.entries(value as Json).flatMap(([k, v]) =>
        keysOf(v, `${prefix}${k}.`),
      )
    : [prefix.slice(0, -1)];

test('AC14: both locales have the same results copy keys, and no browser-check line claims a pass', async () => {
  const { assignmentText } = (await load(COPY)) as {
    assignmentText: Record<Locale, Json & { results: Json }>;
  };
  assert.ok(assignmentText.en.results, 'results copy');
  assert.deepEqual(
    keysOf(assignmentText.ar.results).sort(),
    keysOf(assignmentText.en.results).sort(),
  );
  for (const locale of locales) {
    const html = await page({
      locale,
      results: { check: check({ status: 'passed' }), review: null },
    });
    const text = textOf(byClass(html, 'assignment-results-check'));
    assert.doesNotMatch(
      text,
      /passed the assignment|assignment passed|verified pass|نجح التكليف|نجحت في التكليف/i,
    );
  }
});

test('AC14: the grid order is status card, results card, submit, check runner, then the rest', async () => {
  for (const locale of locales) {
    const html = await page({
      locale,
      results: { check: null, review: null },
    });
    const grid = byClass(html, 'assignment-grid');
    const order = [
      'assignment-status-card',
      'assignment-results-card',
      'assignment-submit',
      'check-runner',
    ].map((name) => classAt(grid, name));
    for (const at of order) assert.ok(at >= 0, `${locale}: ${order}`);
    assert.deepEqual(
      [...order].sort((a, b) => a - b),
      order,
      locale,
    );
  }
});

// --- AC15: the reviewer's page --------------------------------------------------------------

const reviewerActions = new Proxy(
  {},
  { get: (_target, name) => (name === 'then' ? undefined : async () => null) },
);
const work = (checkData: unknown) => ({
  review: {
    id: reviewId,
    reason: 'assignment_submission',
    state: 'review_needed',
    dueAt: '2099-03-01T10:00:00.000Z',
    createdAt: '2026-12-10T08:00:00.000Z',
    originalReviewId: null,
    reviewerId: '0b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e',
    scores: null,
    feedback: null,
    total: null,
    verdict: null,
    finalizedAt: null,
  },
  assignment: {
    key: 'css.assignment-02',
    titleAr: null,
    titleEn: 'Assignment 2',
    githubUrl: 'https://github.com/learner/repo',
    submittedAt: '2026-12-09T08:00:00.000Z',
  },
  rubric: [
    { key: 'correctness', maxPoints: 40, position: 1 },
    { key: 'structure_semantics', maxPoints: 25, position: 2 },
    { key: 'styling_responsive', maxPoints: 20, position: 3 },
    { key: 'code_quality', maxPoints: 15, position: 4 },
  ],
  passThreshold: 70,
  check: checkData,
});
// The reviewer page formats numbers as review-view.tsx does.
const count = (locale: Locale, n: number) =>
  new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en').format(n);
async function reviewerPage(checkData: unknown, locale: Locale = 'en') {
  const View = await exported<React.FC<Record<string, unknown>>>(
    REVIEW_VIEW,
    'ReviewWorkView',
  );
  return wrap(
    createElement(View, {
      locale,
      work: work(checkData),
      actions: reviewerActions,
    }),
  );
}

test("AC15: a passed or failed browser check reads as the learner's unverified check, with its criteria", async () => {
  const { adminReviewsCopy } = (await load(REVIEWS_COPY)) as {
    adminReviewsCopy: Record<
      Locale,
      {
        review: {
          checkBrowser: (status: string, attempts: string) => string;
          checkStopped: (attempts: string) => string;
        };
      }
    >;
  };
  assert.equal(
    adminReviewsCopy.en.review.checkBrowser('passed', '2'),
    "The learner's browser check (unverified feedback) met every criterion it checks, after 2 attempts.",
  );
  assert.equal(
    adminReviewsCopy.en.review.checkBrowser('failed', '1'),
    "The learner's browser check (unverified feedback) found criteria that are not met, after 1 attempts.",
  );
  assert.equal(
    adminReviewsCopy.ar.review.checkBrowser('passed', '2'),
    'فحص المتصفح الذي أجراه المتعلم (ملاحظات غير موثّقة) حقّق كل المعايير التي يفحصها، بعد 2 محاولات.',
  );
  assert.equal(
    adminReviewsCopy.ar.review.checkBrowser('failed', '1'),
    'فحص المتصفح الذي أجراه المتعلم (ملاحظات غير موثّقة) وجد معايير لم تتحقق، بعد 1 محاولات.',
  );
  for (const locale of locales)
    for (const status of ['passed', 'failed'] as const) {
      const html = await reviewerPage(
        { attemptCount: 2, criteria: criteria.slice(0, 2), status },
        locale,
      );
      const text = textOf(html);
      const two = count(locale, 2);
      assert.ok(
        text.includes(
          adminReviewsCopy[locale].review.checkBrowser(status, two),
        ),
        `${locale} ${status}`,
      );
      assert.ok(
        !text.includes(adminReviewsCopy[locale].review.checkStopped(two)),
        `${locale} ${status}: not the stopped line`,
      );
      assert.ok(text.includes('The page has a title'), `${locale} criteria`);
    }
});

test('AC15: needs_review or no status keeps the stopped line', async () => {
  const { adminReviewsCopy } = (await load(REVIEWS_COPY)) as {
    adminReviewsCopy: Record<
      Locale,
      { review: { checkStopped: (attempts: string) => string } }
    >;
  };
  for (const locale of locales)
    for (const checkData of [
      { attemptCount: 3, criteria: [] },
      { attemptCount: 3, criteria: [], status: 'needs_review' },
    ]) {
      const text = textOf(await reviewerPage(checkData, locale));
      assert.ok(
        text.includes(
          adminReviewsCopy[locale].review.checkStopped(count(locale, 3)),
        ),
        `${locale} ${JSON.stringify(checkData)}`,
      );
    }
});
