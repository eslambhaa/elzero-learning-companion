import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import Module from 'node:module';
import { fileURLToPath } from 'node:url';
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';

// #37 (37b) AC15, AC16, AC17 (static part): the grading queue screens, the
// "Grading queue" tab and the review events on /admin/audit, in English and
// Arabic.
// Contract (beyond the spec):
// - apps/web/app/admin/reviews-copy.ts exports adminReviewsCopy.en / .ar,
//   with `criteria` (label per rubric v1 key), `types` (project_submission,
//   check_failed, appeal) and `errors` (review_conflict, review_forbidden,
//   review_not_found, invalid_request, rate_limited, unavailable). The
//   other strings may sit under any key; the Arabic copy has the same keys.
// - AdminNav (admin-nav.tsx) takes `current: 'reviews'` too.
// - apps/web/app/admin/reviews/queue-view.tsx exports ReviewQueueView({
//   locale, queue, actions, now }) where `queue` is the GET
//   /v1/review-queue body, or null when that fetch failed, and `now` is the
//   time the page was rendered.
// - apps/web/app/admin/reviews/[id]/review-view.tsx exports
//   ReviewWorkView({ locale, work, actions, error? }) where `work` is the GET
//   /v1/review-queue/reviews/:id body, or null when that fetch failed, and
//   `error` is an error key of the copy to show.
// - api-client.ts: the queue fetch is getGradingQueue (the spec's
//   getReviewQueue is already the habits review queue).
// Modules are loaded lazily, by a computed path, so each test fails on its
// own while they are missing. Interactive facts (dialog, focus, live
// validation) are read from the source, as in admin-roles.test.ts.
const reviewA = '6f1c2a4e-8b0d-4c3e-9a1f-2b3c4d5e6f70';
const reviewB = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const reviewC = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const originalReview = '3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f';
const jobD = '0b1c2d3e-4f50-4617-8899-aabbccddeeff';
const me = '7d8e9f0a-1b2c-4d3e-8f4a-5b6c7d8e9f0a';
const githubUrl = 'https://github.com/learner-alias/landing-page';
const feedbackText = 'Clear structure; the form needs labels.';
const pastDue = '2020-03-01T10:00:00.000Z';
const futureDue = '2099-03-01T10:00:00.000Z';
const now = new Date('2026-12-12T12:00:00.000Z');
const enDash = '\u2013';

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

type Locale = 'en' | 'ar';
type Roles = Record<
  'admin' | 'editor' | 'publisher' | 'reviewer' | 'moderator',
  boolean
>;
const none: Roles = {
  admin: false,
  editor: false,
  publisher: false,
  reviewer: false,
  moderator: false,
};
type Copy = {
  criteria: Record<string, string>;
  types: Record<string, string>;
  errors: Record<string, string>;
} & Record<string, unknown>;
type Json = Record<string, unknown>;

const wrap = (element: React.ReactElement) =>
  renderToStaticMarkup(
    createElement(
      AppRouterContext.Provider,
      { value: router as never },
      element,
    ),
  );
async function component(path: string, name: string) {
  const loaded = (await load(path))[name];
  assert.equal(typeof loaded, 'function', name);
  return loaded as never;
}
async function copy() {
  const { adminReviewsCopy } = await load('./admin/reviews-copy');
  assert.ok(adminReviewsCopy, 'adminReviewsCopy');
  return adminReviewsCopy as Record<Locale, Copy>;
}
async function rolesCopy() {
  const { adminRolesCopy } = await load('./admin/roles-copy');
  return adminRolesCopy as Record<Locale, Record<string, unknown>>;
}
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
const at = (value: unknown, path: string) =>
  path
    .split('.')
    .reduce<unknown>(
      (v, k) => (v && typeof v === 'object' ? (v as Json)[k] : undefined),
      value,
    );
// The Arabic string at the key path of an English string, in the reviews
// copy or, for the audit page, the roles copy.
async function arOf(en: string) {
  for (const t of [await copy(), await rolesCopy()]) {
    const path = keysOf(t.en).find((p) => at(t.en, p) === en);
    if (path) {
      const ar = at(t.ar, path);
      assert.equal(typeof ar, 'string', `Arabic for ${en}`);
      return ar as string;
    }
  }
  assert.fail(`no copy key holds "${en}"`);
}
const arabic = /[\u0600-\u06ff]/;

const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replaceAll('&#x27;', "'")
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&')
    .replaceAll('&gt;', '>')
    .replaceAll('&lt;', '<')
    .replace(/\s+/g, ' ');
const count = (text: string, part: string) => text.split(part).length - 1;
// Attributes of the element whose text is exactly `inner`.
const attrsOf = (html: string, tag: string, inner: string) =>
  [...html.matchAll(new RegExp(`<${tag}(\\s[^>]*)?>([^<]*)</${tag}>`, 'g'))]
    .filter((m) => m[2] === inner)
    .map((m) => m[1] ?? '');
const isolatedId = (html: string, id: string) =>
  attrsOf(html, 'bdi', id).some(
    (a) => /dir="ltr"/.test(a) && /class="[^"]*\bmono\b/.test(a),
  );
// A short id: an isolated ltr mono <bdi> holding at least the first 8
// characters of the id.
const shortId = (html: string, id: string) =>
  [...html.matchAll(/<bdi(\s[^>]*)>([^<]*)<\/bdi>/g)].some(
    (m) =>
      /dir="ltr"/.test(m[1]) &&
      /class="[^"]*\bmono\b/.test(m[1]) &&
      m[2].replace(/\u2026|\.\.\./, '').length >= 8 &&
      id.startsWith(m[2].replace(/\u2026|\.\.\./, '')),
  );
const buttons = (html: string) =>
  [...html.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)].map((m) => ({
    attrs: m[1],
    text: plain(m[2]).trim(),
  }));
const buttonsNamed = (html: string, name: string) =>
  buttons(html).filter((b) => b.text === name);
const links = (html: string) =>
  [...html.matchAll(/<a\s([^>]*)>([\s\S]*?)<\/a>/g)].map((m) => ({
    attrs: m[1],
    text: plain(m[2]).trim(),
  }));
const linkTo = (html: string, href: string) =>
  links(html).filter((a) => a.attrs.includes(`href="${href}"`));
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

// --- Fixtures ------------------------------------------------------------------------

const landing = {
  key: 'html.landing',
  titleAr: 'صفحة الهبوط',
  titleEn: 'Landing page',
};
const queueReview = (
  id: string,
  reason: string,
  state: string,
  dueAt: string,
  claim: string,
  assignment: Json,
) => ({
  id,
  reason,
  state,
  dueAt,
  createdAt: '2026-12-10T08:00:00.000Z',
  claim,
  assignment,
});
type Queue = {
  reviews: Json[];
  reviewsMore: boolean;
  checks: Json[];
  checksMore: boolean;
};
const fullQueue = (more: Partial<Queue> = {}): Queue => ({
  reviews: [
    queueReview(
      reviewA,
      'check_failed',
      'review_needed',
      pastDue,
      'none',
      landing,
    ),
    queueReview(reviewB, 'project_submission', 'audit', futureDue, 'self', {
      key: 'css.grid',
      titleAr: null,
      titleEn: 'Grid layout',
    }),
    queueReview(reviewC, 'appeal', 'review_needed', futureDue, 'other', {
      key: 'js.quiz',
      titleAr: null,
      titleEn: null,
    }),
  ],
  reviewsMore: false,
  checks: [
    {
      jobId: jobD,
      waitingSince: '2026-12-11T09:00:00.000Z',
      attemptCount: 3,
      assignment: {
        key: 'html.form',
        titleAr: 'نموذج التواصل',
        titleEn: 'Contact form',
      },
    },
  ],
  checksMore: false,
  ...more,
});
const emptyQueue: Queue = {
  reviews: [],
  reviewsMore: false,
  checks: [],
  checksMore: false,
};
const queueView = async (queue: Queue | null, locale: Locale = 'en') =>
  wrap(
    createElement(
      await component('./admin/reviews/queue-view', 'ReviewQueueView'),
      { locale, queue, actions, now } as never,
    ),
  );

const rubric = [
  { key: 'correctness', maxPoints: 40, position: 1 },
  { key: 'structure_semantics', maxPoints: 25, position: 2 },
  { key: 'styling_responsive', maxPoints: 20, position: 3 },
  { key: 'code_quality', maxPoints: 15, position: 4 },
];
const saved = {
  correctness: 35,
  structure_semantics: 20,
  styling_responsive: 15,
  code_quality: 10,
};
const reviewRow = (over: Json = {}) => ({
  id: reviewA,
  reason: 'check_failed',
  state: 'review_needed',
  dueAt: futureDue,
  createdAt: '2026-12-10T08:00:00.000Z',
  originalReviewId: null,
  reviewerId: me,
  scores: null,
  feedback: null,
  total: null,
  verdict: null,
  finalizedAt: null,
  ...over,
});
const work = (over: Json = {}, rest: Json = {}) => ({
  review: reviewRow(over),
  assignment: {
    ...landing,
    githubUrl,
    submittedAt: '2026-12-09T08:00:00.000Z',
  },
  rubric,
  passThreshold: 70,
  check: {
    attemptCount: 3,
    criteria: [
      { id: 'has-title', label: 'The page has a title', passed: false },
      { id: 'has-nav', label: 'The page has a nav', passed: true },
    ],
  },
  ...rest,
});
const scoredWork = () =>
  work({ state: 'audit', scores: saved, feedback: feedbackText });
const finalizedWork = () =>
  work({
    state: 'finalized',
    scores: saved,
    feedback: feedbackText,
    total: 80,
    verdict: 'pass',
    finalizedAt: '2026-12-12T11:30:00.000Z',
  });
const appealWork = () =>
  work({ reason: 'appeal', originalReviewId: originalReview }, { check: null });
const workView = async (
  value: Json | null,
  locale: Locale = 'en',
  error?: string,
) =>
  wrap(
    createElement(
      await component('./admin/reviews/[id]/review-view', 'ReviewWorkView'),
      { locale, work: value, actions, ...(error && { error }) } as never,
    ),
  );

// --- Copy ------------------------------------------------------------------------------

test('AC15: the English strings from the spec are in reviews-copy', async () => {
  const en = valuesOf((await copy()).en);
  for (const s of [
    'Grading queue',
    'Reviews',
    'Checks waiting for a reviewer',
    'Claim',
    'Continue',
    'Claimed by another reviewer',
    'Start review',
    'Overdue',
    'Showing the first 100',
    'Another reviewer took this one. The list was refreshed.',
    'Open submission on GitHub',
    'Passing needs 70 or more. The final result is calculated by the server.',
    'The learner sees this after you finalize.',
    'Save scores',
    'Scored, not final',
    'Finalize',
    'This is final. The learner will see the scores and feedback, and a pass awards XP.',
    'Confirm',
    'Back',
    'Appeal: review it independently',
  ])
    assert.ok(en.includes(s), s);
});

test('AC15: criteria, type and error keys exist in both languages; Arabic has every key and is translated', async () => {
  const t = await copy();
  for (const locale of ['en', 'ar'] as const) {
    for (const key of rubric.map((r) => r.key))
      assert.ok(t[locale].criteria?.[key], `${locale} criteria.${key}`);
    for (const type of ['project_submission', 'check_failed', 'appeal'])
      assert.ok(t[locale].types?.[type], `${locale} types.${type}`);
    for (const error of [
      'review_conflict',
      'review_forbidden',
      'review_not_found',
      'invalid_request',
      'rate_limited',
      'unavailable',
    ])
      assert.ok(t[locale].errors?.[error], `${locale} errors.${error}`);
  }
  assert.equal(
    t.en.errors.review_conflict,
    'Another reviewer took this one. The list was refreshed.',
  );
  assert.deepEqual(keysOf(t.ar).sort(), keysOf(t.en).sort());
  const en = valuesOf(t.en);
  for (const value of valuesOf(t.ar))
    assert.ok(
      arabic.test(value) ||
        !en.includes(value) ||
        /^[\d\s.:%()/\u2013\u2192-]*$|^UTC$|^GitHub$|^XP$/.test(value),
      `untranslated Arabic: ${value}`,
    );
});

test('AC13/AC15: no reviews string asks for or shows an email, and none has an emoji', async () => {
  const t = await copy();
  for (const value of [...valuesOf(t.en), ...valuesOf(t.ar)]) {
    assert.doesNotMatch(value, /@/, value);
    assert.doesNotMatch(value, /\p{Extended_Pictographic}/u, value);
  }
});

// --- Navigation ------------------------------------------------------------------------

const nav = async (roles: Roles, current: string, locale: Locale = 'en') =>
  wrap(
    createElement(await component('./admin/admin-nav', 'AdminNav'), {
      locale,
      roles,
      current,
    } as never),
  );

test('AC15: the sub-navigation shows "Grading queue" to reviewers only, marked current on the queue', async () => {
  const reviewer = await nav({ ...none, reviewer: true }, 'reviews');
  const tab = linkTo(reviewer, '/admin/reviews');
  assert.equal(tab.length, 1, 'reviews tab');
  assert.equal(tab[0].text, 'Grading queue');
  assert.match(tab[0].attrs, /aria-current="page"/);
  for (const href of ['/admin', '/admin/roles', '/admin/audit'])
    assert.equal(linkTo(reviewer, href).length, 0, `reviewer ${href}`);
  for (const roles of [
    { ...none, admin: true },
    { ...none, editor: true, publisher: true },
    { ...none, moderator: true },
  ])
    assert.equal(
      linkTo(await nav(roles, 'content'), '/admin/reviews').length,
      0,
      JSON.stringify(roles),
    );
  const both = await nav({ ...none, admin: true, reviewer: true }, 'roles');
  assert.equal(linkTo(both, '/admin/reviews').length, 1);
  assert.doesNotMatch(
    linkTo(both, '/admin/reviews')[0].attrs,
    /aria-current/,
    'only the current tab is marked',
  );
  const ar = await nav({ ...none, reviewer: true }, 'reviews', 'ar');
  assert.equal(
    linkTo(ar, '/admin/reviews')[0]?.text,
    await arOf('Grading queue'),
  );
});

// --- /admin/reviews ----------------------------------------------------------------------

test('AC15: the queue shows both sections with assignment titles, fallbacks, types and short ids', async () => {
  const t = await copy();
  const html = await queueView(fullQueue());
  const page = plain(html);
  for (const s of ['Reviews', 'Checks waiting for a reviewer'])
    assert.ok(page.includes(s), s);
  assert.ok(page.includes('Landing page'), 'English title');
  assert.ok(page.includes('Grid layout'));
  assert.ok(page.includes('js.quiz'), 'no title falls back to the key');
  assert.ok(page.includes('Contact form'), 'check assignment');
  for (const type of ['check_failed', 'project_submission', 'appeal'])
    assert.ok(page.includes(t.en.types[type]), type);
  for (const id of [reviewA, reviewB, reviewC])
    assert.ok(
      shortId(html, id),
      `short id of ${id} in <bdi dir="ltr" class="mono">`,
    );
  assert.ok(page.includes('UTC'), 'times are labelled with their zone');
  assert.ok(page.includes('3'), 'attempts');
  assert.doesNotMatch(html, /@/, 'no email');
  assert.doesNotMatch(page, /SLA/, 'no SLA badge');
});

test('AC15: claim states: Claim for an unclaimed review, Continue for your own, text only for another reviewer', async () => {
  const html = await queueView(fullQueue());
  const page = plain(html);
  assert.equal(buttonsNamed(html, 'Claim').length, 1, 'one Claim button');
  assert.equal(count(page, 'Continue'), 1, 'one Continue');
  const cont = [
    ...buttonsNamed(html, 'Continue'),
    ...links(html).filter((l) => l.text === 'Continue'),
  ];
  assert.equal(cont.length, 1, 'Continue is a link or a button');
  if ('attrs' in cont[0] && /href=/.test(cont[0].attrs))
    assert.match(cont[0].attrs, new RegExp(`href="/admin/reviews/${reviewB}"`));
  assert.equal(count(page, 'Claimed by another reviewer'), 1);
  assert.equal(
    buttons(html).filter((b) => b.text.includes('Claimed by another reviewer'))
      .length,
    0,
    'no button for a review another reviewer holds',
  );
  assert.equal(
    linkTo(html, `/admin/reviews/${reviewC}`).length,
    0,
    'no link to another reviewer\u2019s review',
  );
  assert.equal(buttonsNamed(html, 'Start review').length, 1);
});

test('AC15: only a past due date carries the "Overdue" text label', async () => {
  const page = plain(await queueView(fullQueue()));
  assert.equal(count(page, 'Overdue'), 1);
  assert.ok(page.includes('2020'), 'the due date is shown');
  const future = plain(
    await queueView({
      ...emptyQueue,
      reviews: [
        queueReview(
          reviewB,
          'project_submission',
          'audit',
          futureDue,
          'self',
          landing,
        ),
      ],
    }),
  );
  assert.equal(future.includes('Overdue'), false);
});

test('AC15: "Showing the first 100" appears once per section that has more', async () => {
  assert.equal(
    count(plain(await queueView(fullQueue())), 'Showing the first 100'),
    0,
  );
  assert.equal(
    count(
      plain(await queueView(fullQueue({ reviewsMore: true }))),
      'Showing the first 100',
    ),
    1,
  );
  assert.equal(
    count(
      plain(
        await queueView(fullQueue({ reviewsMore: true, checksMore: true })),
      ),
      'Showing the first 100',
    ),
    2,
  );
});

test('AC15: empty sections show an empty state and no actions; a failed fetch shows one error', async () => {
  const html = await queueView(emptyQueue);
  const page = plain(html);
  for (const s of ['Reviews', 'Checks waiting for a reviewer'])
    assert.ok(page.includes(s), s);
  assert.equal(buttons(html).length, 0, 'no buttons');
  assert.doesNotMatch(html, /<table[\s>]/);
  assert.ok(
    (page.match(/\b(no|nothing|none)\b/gi) ?? []).length >= 2,
    'an empty message in each section',
  );
  const failed = await queueView(null);
  assert.match(failed, /role="alert"/);
  assert.doesNotMatch(failed, /<table[\s>]/);
  assert.equal(buttonsNamed(failed, 'Claim').length, 0);
});

test('AC15/AC16: the queue has a polite live region for action errors and reloads the list after a conflict', () => {
  const src = source('./admin/reviews/queue-view.tsx');
  assert.match(src, /aria-live="polite"|role="status"/);
  assert.match(src, /errors\[|errors\./, 'errors come from the copy');
  assert.match(src, /review_conflict/);
  assert.match(src, /refresh\(\)/, 'the list reloads after a conflict');
  assert.match(src, /\/admin\/reviews\//, 'goes to the review after an action');
});

test('AC17: the queue renders in Arabic with Arabic labels, ar-EG digits and isolated ids', async () => {
  const html = await queueView(fullQueue({ reviewsMore: true }), 'ar');
  const page = plain(html);
  assert.ok(page.includes(await arOf('Checks waiting for a reviewer')));
  assert.ok(page.includes(await arOf('Overdue')));
  assert.ok(page.includes(await arOf('Showing the first 100')));
  assert.ok(page.includes(landing.titleAr), 'Arabic title');
  assert.ok(page.includes('Grid layout'), 'falls back to the English title');
  assert.ok(page.includes('\u0662\u0660\u0662\u0660'), 'ar-EG digits');
  for (const id of [reviewA, reviewB]) assert.ok(shortId(html, id));
  for (const s of ['Overdue', 'Claim', 'Start review', 'Showing the first 100'])
    assert.equal(page.includes(s), false, s);
  assert.equal(buttonsNamed(html, await arOf('Claim')).length, 1);
});

// --- /admin/reviews/[id] -----------------------------------------------------------------

test('AC15: the review header shows the assignment, type, due date and a safe GitHub link with the URL as text', async () => {
  const t = await copy();
  const html = await workView(work());
  const page = plain(html);
  assert.ok(page.includes('Landing page'));
  assert.ok(page.includes('html.landing'));
  assert.ok(page.includes(t.en.types.check_failed));
  assert.ok(page.includes('2099'), 'due date');
  const link = links(html).find((l) => l.attrs.includes(`href="${githubUrl}"`));
  assert.ok(link, 'GitHub link');
  assert.ok(link.text.includes('Open submission on GitHub'));
  assert.match(link.attrs, /target="_blank"/);
  const rel = link.attrs.match(/rel="([^"]*)"/)?.[1].split(/\s+/) ?? [];
  for (const value of ['noopener', 'noreferrer', 'nofollow'])
    assert.ok(rel.includes(value), `rel ${value}`);
  assert.match(link.attrs, /referrerpolicy="no-referrer"/i);
  assert.ok(
    isolatedId(html, githubUrl),
    'URL as text in <bdi dir="ltr" class="mono">',
  );
  assert.doesNotMatch(html, new RegExp(me), 'no reviewer id');
  assert.doesNotMatch(html, /@/);
});

test('AC15: a failed check shows its attempts and stored criteria as text', async () => {
  const page = plain(await workView(work()));
  assert.match(page, /automated check stopped after 3 attempts/i);
  assert.ok(page.includes('The page has a title'));
  assert.ok(page.includes('The page has a nav'));
  const project = plain(
    await workView(work({ reason: 'project_submission' }, { check: null })),
  );
  assert.doesNotMatch(project, /automated check stopped/i);
});

test('AC15: an appeal says to review it independently and shows nothing of the original review', async () => {
  const html = await workView(appealWork());
  assert.ok(plain(html).includes('Appeal: review it independently'));
  assert.doesNotMatch(html, new RegExp(originalReview));
});

test('AC15/AC16: a claimed review has one labelled whole-number input per criterion, a live total and the pass line', async () => {
  const t = await copy();
  const html = await workView(work());
  const page = plain(html);
  const inputs = (html.match(/<input[^>]*>/g) ?? []).filter((i) =>
    /type="number"/.test(i),
  );
  assert.equal(inputs.length, 4, 'one number input per criterion');
  const labels = [...html.matchAll(/<label([^>]*)>([\s\S]*?)<\/label>/g)];
  for (const [i, r] of rubric.entries()) {
    const input = inputs[i];
    assert.match(input, /min="0"/, r.key);
    assert.match(input, new RegExp(`max="${r.maxPoints}"`), r.key);
    assert.doesNotMatch(input, /step="0\.|step="any"/, 'whole numbers');
    const id = input.match(/id="([^"]+)"/)?.[1];
    assert.ok(id, `${r.key} has an id`);
    const label = labels.find((m) => m[1].includes(`for="${id}"`));
    assert.ok(label, `${r.key} label`);
    assert.ok(
      plain(label[2]).includes(
        `${t.en.criteria[r.key]} (0${enDash}${r.maxPoints})`,
      ),
      `${r.key} label text`,
    );
  }
  assert.match(page, /\b0 \/ 100\b/, 'live total');
  assert.ok(
    page.includes(
      'Passing needs 70 or more. The final result is calculated by the server.',
    ),
  );
  const textarea = html.match(/<textarea[^>]*>/)?.[0];
  assert.ok(textarea, 'feedback textarea');
  assert.match(textarea, /required/);
  assert.match(textarea, /dir="auto"/);
  assert.match(textarea, /aria-describedby="[^"]+"/);
  assert.ok(page.includes('The learner sees this after you finalize.'));
  assert.equal(buttonsNamed(html, 'Save scores').length, 1);
  assert.equal(
    buttonsNamed(html, 'Finalize').filter((b) => !/disabled/.test(b.attrs))
      .length,
    0,
    'no enabled Finalize before scores are saved',
  );
});

test('AC15: saved scores show "Scored, not final", fill the form and allow Finalize', async () => {
  const html = await workView(scoredWork());
  const page = plain(html);
  assert.ok(page.includes('Scored, not final'));
  assert.match(page, /\b80 \/ 100\b/);
  for (const value of Object.values(saved))
    assert.match(html, new RegExp(`<input[^>]*value="${value}"`));
  assert.ok(html.includes(feedbackText), 'saved feedback in the form');
  const finalize = buttonsNamed(html, 'Finalize');
  assert.equal(finalize.length, 1);
  assert.doesNotMatch(
    finalize[0].attrs,
    /disabled/,
    'the form matches the saved scores',
  );
});

test('AC15: an unknown rubric key falls back to the key in an ltr <bdi>', async () => {
  const html = await workView(
    work(
      {},
      {
        rubric: [
          ...rubric,
          { key: 'accessibility', maxPoints: 10, position: 5 },
        ],
      },
    ),
  );
  assert.ok(
    attrsOf(html, 'bdi', 'accessibility').some((a) => /dir="ltr"/.test(a)),
  );
});

test('AC15: a finalized review opens read-only with scores, feedback, total, verdict and time', async () => {
  const t = await copy();
  const html = await workView(finalizedWork());
  const page = plain(html);
  assert.doesNotMatch(html, /<input[\s>]/);
  assert.doesNotMatch(html, /<textarea[\s>]/);
  for (const name of ['Save scores', 'Finalize'])
    assert.equal(buttonsNamed(html, name).length, 0, name);
  assert.ok(
    attrsOf(html, 'bdi', feedbackText).some((a) => /dir="auto"/.test(a)),
    'feedback in <bdi dir="auto">',
  );
  assert.ok(page.includes(t.en.criteria.correctness));
  assert.ok(page.includes('35'));
  assert.ok(page.includes('80'), 'total');
  assert.match(page, /\bpass(ed)?\b/i, 'verdict as text');
  assert.ok(page.includes('UTC'), 'finalized time with its zone');
});

test('AC15: every error is shown in an alert and the form keeps its values', async () => {
  const t = await copy();
  for (const error of Object.keys(t.en.errors)) {
    const html = await workView(scoredWork(), 'en', error);
    const alert = html.match(/<[^>]*role="alert"[^>]*>([\s\S]*?)<\/\w+>/);
    assert.ok(alert, `${error} alert`);
    assert.ok(plain(html).includes(t.en.errors[error]), `${error} message`);
    assert.match(html, /<input[^>]*value="35"/, `${error} keeps scores`);
    assert.ok(html.includes(feedbackText), `${error} keeps feedback`);
  }
});

test('AC15: a failed fetch shows one error and no form', async () => {
  const html = await workView(null);
  assert.match(html, /role="alert"/);
  assert.doesNotMatch(html, /<input[\s>]/);
  assert.doesNotMatch(html, /<textarea[\s>]/);
});

test('AC17: the review renders in Arabic with Arabic labels and an isolated URL', async () => {
  const t = await copy();
  const html = await workView(scoredWork(), 'ar');
  const page = plain(html);
  assert.ok(page.includes(t.ar.criteria.correctness));
  assert.ok(page.includes(await arOf('Save scores')));
  assert.ok(page.includes(await arOf('Open submission on GitHub')));
  assert.ok(page.includes(landing.titleAr));
  assert.ok(isolatedId(html, githubUrl));
  for (const s of [
    'Save scores',
    'Scored, not final',
    'Open submission on GitHub',
  ])
    assert.equal(page.includes(s), false, s);
  assert.ok(arabic.test(page));
});

test('AC16: Finalize opens a modal dialog with the final warning, Confirm and Back, and is disabled with an explanation while scores are unsaved', () => {
  const src = sourcesIn('./admin/reviews/');
  assert.ok(src.trim().length > 0, 'reviews sources exist');
  assert.match(
    src,
    /import \{[^}]*\bModalDialog\b[^}]*\} from '@elzero\/ui'|showModal\(\)/,
    'modal dialog (focus trapped, Esc closes, focus returns)',
  );
  assert.match(src, /aria-describedby/);
  assert.match(src, /aria-invalid/);
  assert.match(src, /role="alert"|aria-live/);
  // Client validation mirrors the shared contract.
  assert.match(src, /manualReviewScoresBodySchema/);
  assert.match(src, /disabled=\{/, 'Finalize is disabled while unsaved');
});

test('AC16: the explanation for a disabled Finalize is in the copy', async () => {
  const en = valuesOf((await copy()).en);
  assert.ok(
    en.some((s) => /\bsave\b/i.test(s) && /\b(first|before)\b/i.test(s)),
    'a line asking to save before finalizing',
  );
});

// --- Pages, actions and API client ------------------------------------------------------

test('AC15: /admin/reviews and /admin/reviews/[id] are wired to the API client and server actions', () => {
  const queuePage = source('./admin/reviews/page.tsx');
  assert.match(queuePage, /getAdminMe\(/);
  assert.match(queuePage, /getGradingQueue\(/);
  assert.match(queuePage, /<AdminNav/);
  assert.match(queuePage, /<ReviewQueueView/);
  const reviewPage = source('./admin/reviews/[id]/page.tsx');
  assert.match(reviewPage, /getAdminMe\(/);
  assert.match(reviewPage, /getReviewerWork\(/);
  assert.match(reviewPage, /<AdminNav/);
  assert.match(reviewPage, /<ReviewWorkView/);
  const src = sourcesIn('./admin/reviews/');
  assert.match(src, /'use server';/);
  for (const name of [
    'startCheckReview',
    'claimReview',
    'saveReviewScores',
    'finalizeReview',
  ])
    assert.match(src, new RegExp(`${name}\\(`), name);
});

test('AC15: the API client has the six grading queue functions on their routes', () => {
  const client = source('./api-client.ts');
  for (const name of [
    'getGradingQueue',
    'startCheckReview',
    'getReviewerWork',
    'claimReview',
    'saveReviewScores',
    'finalizeReview',
  ])
    assert.match(
      client,
      new RegExp(`export (const|async function|function) ${name}\\b`),
      name,
    );
  for (const path of [
    '/v1/review-queue',
    '/start',
    '/review-queue/reviews/',
    '/v1/manual-reviews/',
    '/claim',
    '/scores',
    '/finalize',
  ])
    assert.ok(client.includes(path), path);
  assert.match(
    client,
    /export const getReviewQueue = \(\) =>\s*getRequest\('habits\/review-queue'/,
    'the habits review queue is unchanged',
  );
});

test('AC17: the new reviews sources never log, show emails, use hex colours or physical properties', () => {
  const src =
    (existsSync(new URL('./admin/reviews-copy.ts', import.meta.url))
      ? source('./admin/reviews-copy.ts')
      : '') + sourcesIn('./admin/reviews/');
  assert.ok(src.trim().length > 0, 'sources exist');
  assert.doesNotMatch(src, /console\.(log|info|warn|error|debug)/);
  assert.doesNotMatch(src, /type="email"|type: 'email'|\.email\b/);
  assert.doesNotMatch(src, /#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})\b/i);
  assert.doesNotMatch(
    src,
    /\b(marginLeft|marginRight|paddingLeft|paddingRight|textAlign: ?'(left|right)'|left:|right:)/,
  );
  assert.doesNotMatch(src, /dangerouslySetInnerHTML/);
});

// --- /admin/audit ------------------------------------------------------------------------------

const reviewEvent = (n: number, action: string, actor: Json) => ({
  // #115: event ids are `${src}-${uuid}`.
  id: `4-00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  occurredAt: `2026-12-12T10:00:0${n}.000Z`,
  action,
  actor,
  targetUserId: null,
  role: null,
  contentVersionId: null,
  reason: null,
  reviewId: reviewA,
});
const roleEvent = {
  // #115: event ids are `${src}-${uuid}`.
  id: '3-00000000-0000-4000-8000-000000000007',
  occurredAt: '2026-12-10T09:30:00.000Z',
  action: 'role.grant',
  actor: { kind: 'user', userId: me },
  targetUserId: reviewC,
  role: 'reviewer',
  contentVersionId: null,
  reason: 'Reviews HTML projects this term',
  reviewId: null,
};
const auditView = async (
  feed: { events: Json[]; nextCursor: string | null },
  locale: Locale = 'en',
) =>
  wrap(
    createElement(await component('./admin/audit/audit-view', 'AuditView'), {
      locale,
      feed,
    } as never),
  );
const reviewActions = [
  'review.created',
  'review.claimed',
  'review.scored',
  'review.finalized',
  'review.appeal_opened',
  'review.appeal_assigned',
];
async function actionLabel(locale: Locale, action: string) {
  for (const t of [await copy(), await rolesCopy()]) {
    const label = at(t[locale], 'actions')
      ? (at(t[locale], 'actions') as Json)[action]
      : undefined;
    if (typeof label === 'string') return label;
  }
  assert.fail(`no ${locale} label for ${action}`);
}

test('AC15: the audit view labels review events, shows a Review column and "No account recorded" for a none actor', async () => {
  const { auditEventSchema } = (await import('@elzero/shared')) as unknown as {
    auditEventSchema: { shape: Record<string, unknown> };
  };
  assert.ok(auditEventSchema.shape.reviewId, 'shared events carry reviewId');
  const events = [
    reviewEvent(3, 'review.finalized', { kind: 'user', userId: me }),
    reviewEvent(2, 'review.claimed', { kind: 'user', userId: me }),
    reviewEvent(1, 'review.created', { kind: 'none' }),
    roleEvent,
  ];
  const html = await auditView({ events, nextCursor: null });
  const page = plain(html);
  for (const action of ['review.finalized', 'review.claimed', 'review.created'])
    assert.ok(page.includes(await actionLabel('en', action)), action);
  assert.doesNotMatch(
    page,
    /\breview\.(created|claimed|finalized)\b/,
    'no raw action keys',
  );
  assert.ok(page.includes('No account recorded'), 'none actor');
  const headers = [...html.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((m) =>
    plain(m[1]).trim(),
  );
  assert.ok(
    headers.includes('Review'),
    `a Review column in ${headers.join(', ')}`,
  );
  assert.ok(shortId(html, reviewA), 'review id isolated');
  assert.ok(page.includes('Owner (database)') === false);
  assert.ok(
    page.includes('Reviews HTML projects this term'),
    'role events stay',
  );
  for (const action of reviewActions) {
    assert.ok(await actionLabel('en', action), action);
    assert.ok(arabic.test(await actionLabel('ar', action)), `ar ${action}`);
  }
});

test('AC17: the audit view shows review events in Arabic', async () => {
  const html = await auditView(
    {
      events: [reviewEvent(1, 'review.created', { kind: 'none' })],
      nextCursor: null,
    },
    'ar',
  );
  const page = plain(html);
  assert.ok(page.includes(await actionLabel('ar', 'review.created')));
  assert.ok(page.includes(await arOf('No account recorded')));
  assert.equal(page.includes('No account recorded'), false);
  assert.ok(shortId(html, reviewA));
});

// --- Round 2: focus, live regions and small fixes (Karim, 37b round 2) -------------------

test('AC16: after Save and after Finalize focus moves to the result; a failed Finalize keeps the dialog with a focused error', () => {
  const src = source('./admin/reviews/[id]/review-view.tsx');
  // Every outcome bumps a counter; focus follows once the dialog has closed,
  // so a disabled Save or Finalize never leaves focus on <body>.
  assert.match(src, /setOutcomes\(\(n\) => n \+ 1\)/);
  assert.match(src, /\}, \[outcomes, confirming\]\);/);
  assert.match(
    src,
    /\(alertRef\.current \?\? statusRef\.current\)\?\.focus\(\)/,
  );
  // Save sets the focus flag on success and on failure.
  const save = src.slice(
    src.indexOf('function save('),
    src.indexOf('function finalize('),
  );
  assert.match(save, /settle\(\)/, 'a saved result moves focus');
  assert.match(save, /return fail\(result\)/, 'a failed save moves focus');
  assert.match(
    src.slice(src.indexOf('function fail('), src.indexOf('function save(')),
    /settle\(\)/,
  );
  // A failed Finalize other than a conflict stays in the dialog, in a
  // focused alert.
  const finalize = src.slice(
    src.indexOf('function finalize('),
    src.indexOf('const closeDialog'),
  );
  assert.match(finalize, /result\.error !== 'review_conflict'/);
  assert.match(finalize, /setDialogError\(result\.error\)/);
  assert.ok(
    finalize.indexOf('setDialogErrors') <
      finalize.indexOf('setConfirming(false)'),
    'the dialog stays open on an error',
  );
  assert.match(src, /dialogErrorRef\.current\?\.focus\(\)/);
  assert.match(
    src,
    /ref=\{dialogErrorRef\}\s+className="alert admin-dialog-error"\s+role="alert"\s+tabIndex=\{-1\}/,
  );
});

test('AC16: the review status line keeps one role; an error is its own alert', async () => {
  const src = source('./admin/reviews/[id]/review-view.tsx');
  assert.doesNotMatch(src, /role=\{[^}]*\?/, 'no role switched by a condition');
  assert.doesNotMatch(src, /aria-live=\{[^}]*\?/, 'no aria-live switched');
  const saved = await workView(scoredWork());
  assert.match(
    saved,
    /<p[^>]*tabindex="-1"[^>]*class="admin-result"[^>]*role="status"[^>]*aria-live="polite"/,
  );
  const failed = await workView(scoredWork(), 'en', 'rate_limited');
  assert.match(failed, /role="status"/);
  assert.match(failed, /<p[^>]*class="admin-result alert"[^>]*role="alert"/);
});

test('AC16: an ended session offers Sign in back to this review', async () => {
  const html = await workView(scoredWork(), 'en', 'unauthenticated');
  assert.ok(
    html.includes(
      `href="/login?next=${encodeURIComponent(`/admin/reviews/${reviewA}`)}"`,
    ),
    'a sign-in link back to the review',
  );
  const page = source('./admin/reviews/[id]/page.tsx');
  assert.match(
    page,
    /`\/admin\/reviews\/\$\{id\}`/,
    'sign-in from the refusal returns to the review',
  );
});

test('AC16: the queue moves focus to its result after a failed Claim or Start review, and names a missing rubric', async () => {
  const src = source('./admin/reviews/queue-view.tsx');
  assert.match(src, /resultRef\.current\?\.focus\(\)/);
  assert.match(src, /ref=\{resultRef\}\s+tabIndex=\{-1\}/);
  assert.match(src, /setFailures\(\(n\) => n \+ 1\)/);
  assert.match(src, /'invalid_request'\s*\?\s*q\.notReady/);
  const t = await copy();
  for (const locale of ['en', 'ar'] as const)
    assert.ok(at(t[locale], 'queue.notReady'), `${locale} queue.notReady`);
});

test('AC15: queue status says whether a review is scored, and the Overdue label stays with its date', async () => {
  const t = await copy();
  assert.equal(at(t.en, 'states.review_needed'), 'Not scored yet');
  assert.equal(at(t.en, 'states.audit'), 'Scored, not final');
  const html = await queueView(fullQueue());
  const status = html.match(/<td data-label="Status">([^<]*)<\/td>/g) ?? [];
  assert.ok(status.length > 0);
  for (const cell of status)
    assert.match(cell, />(Not scored yet|Scored, not final)</, cell);
  const due = html.match(/<td data-label="Due">([\s\S]*?)<\/td>/g) ?? [];
  assert.ok(due.length > 0);
  for (const cell of due)
    assert.match(
      cell,
      /^<td data-label="Due"><span><time/,
      'one child in the cell',
    );
});

test('AC15: the finalized feedback keeps its line breaks', async () => {
  const html = await workView(finalizedWork());
  assert.match(html, /<dd class="admin-feedback-text"><bdi dir="auto">/);
  assert.match(
    source('./styles.css'),
    /\.admin-feedback-text \{\s*white-space: pre-wrap;/,
  );
});

test('AC17: the Arabic copy calls an appeal «تظلّم»', async () => {
  const t = await copy();
  assert.ok(t.ar.types.appeal.includes('تظلّم'));
  assert.ok(valuesOf(t.ar).every((v) => !v.includes('طعن')));
  assert.ok(valuesOf((await rolesCopy()).ar).every((v) => !v.includes('طعن')));
});
