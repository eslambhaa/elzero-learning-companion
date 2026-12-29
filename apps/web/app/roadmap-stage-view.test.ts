import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { StageView } from './roadmap/[stage]/stage-view';
import { stageDetail, stageSummaries } from './roadmap/stage-catalog';
import { stageDescription } from './roadmap/stage-model';

// #80 AC 14-22, 27, 28 (stage page). Contract: .abdy/jobs/80/tests.md.
// StageView({ locale, result, stageKey, detail, summaries? }): `result` is
// getRoadmap(), `stageKey` the decoded key the page found in it, `detail`
// stageDetail(stageKey) (null when the inventory lacks the stage) and
// `summaries` stageSummaries() for the stage switcher order. The side card
// is the page's <aside>; each group row is an <li data-group="<group key>">.

type Props = Parameters<typeof StageView>[0];
type Stage = Extract<Props['result'], { ok: true }>['data']['stages'][number];

const BULLET = '•';
const DASH = '–';
const evidence = {
  sourceUrl: 'https://example.org/source',
  sourceName: 'Evidence',
  retrievedOn: '2026-01-02',
};
const stage = (
  key: string,
  position: number,
  titleEn: string,
  extra: Partial<Stage> = {},
): Stage => ({
  key,
  position,
  titleAr: null,
  titleEn,
  quiz: { state: 'unknown' },
  access: { state: 'unknown' },
  ...extra,
});
const stages: Stage[] = [
  stage('html', 1, 'HTML'),
  stage('css', 2, 'CSS'),
  stage('javascript', 3, 'JavaScript'),
  stage('command-line', 4, 'Command Line'),
  stage('reactjs', 5, 'Reactjs'),
  stage('mystery', 6, 'Mystery'),
];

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
    .replace(/\(\s+/g, '(')
    .replace(/\s+([).,:])/g, '$1')
    .replace(/\s*\u2013\s*/g, '\u2013')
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
const render = (
  stageKey: string,
  props: Partial<Props> = {},
  list: Stage[] = stages,
) =>
  wrap(
    createElement(StageView, {
      locale: 'en',
      result: { ok: true, data: { version: { label: 'test' }, stages: list } },
      stageKey,
      detail: stageDetail(stageKey),
      summaries: stageSummaries(list.map((entry) => entry.key)),
      ...props,
    }),
  );
// Each group row's inner HTML, nested <li> (its assignment list) included.
const rows = (html: string) =>
  [...html.matchAll(/<li\b[^>]*\bdata-group="([^"]+)"[^>]*>/g)].map((match) => {
    const start = match.index! + match[0].length;
    const tag = /<li\b[^>]*>|<\/li>/g;
    tag.lastIndex = start;
    let depth = 1;
    let end = html.length;
    for (let m = tag.exec(html); m; m = tag.exec(html)) {
      depth += m[0] === '</li>' ? -1 : 1;
      if (depth === 0) {
        end = m.index;
        break;
      }
    }
    return { key: match[1]!, body: html.slice(start, end) };
  });
const links = (html: string) =>
  [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map((match) => ({
    attrs: match[1]!,
    href: match[1]!.match(/href="([^"]*)"/)?.[1] ?? '',
    inner: match[2]!,
    text: textOf(match[2]!),
  }));
const aside = (html: string) => {
  const found = html.match(/<aside\b[^>]*>([\s\S]*?)<\/aside>/)?.[1];
  assert.ok(found, 'no <aside> side card');
  return found;
};
const withoutHrefs = (html: string) => html.replace(/href="[^"]*"/g, '');

test('AC15: header has the back link, content chip, skill tile and the title with description', () => {
  const html = render('html');
  const back = links(html).find((entry) => entry.href === '/roadmap');
  assert.ok(back, 'no back link');
  assert.equal(back.text, 'Back to roadmap');
  assert.match(back.inner, /<svg\b/);
  assert.match(textOf(html), /Content test/);
  assert.doesNotMatch(textOf(html), /Locked/);
  const h1 = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/)?.[1];
  assert.ok(h1, 'no h1');
  assert.match(h1, /<bdi\b[^>]*>HTML<\/bdi>/);
  const description = stageDescription('html', 'en');
  assert.ok(description);
  assert.equal(textOf(h1), `HTML — ${description}`);
  assert.match(html, /var\(--skill-html\)/);

  const ar = render('html', { locale: 'ar' });
  assert.match(textOf(ar), /العودة للخارطة/);
  assert.match(textOf(ar), /إصدار المحتوى test/);
});

test('AC18: one row per inventory group with Lessons and external Assignments links', () => {
  const html = render('html');
  const detail = stageDetail('html')!;
  const found = rows(html);
  assert.deepEqual(
    found.map((entry) => entry.key),
    detail.groups.map((group) => group.key),
  );
  const first = found[0]!.body;
  assert.match(textOf(first), new RegExp(`Lessons 1${DASH}5`));
  assert.match(first, /<bdi\b[^>]*>Elements And Comments<\/bdi>/);
  assert.match(textOf(first), new RegExp(`5 lessons ${BULLET} 4 assignments`));
  const [lessons, assignments, ...rest] = links(first);
  // #41: then one internal link per assignment of the group.
  assert.deepEqual(
    rest.map((entry) => entry.href),
    [1, 2, 3, 4].map((n) => `/assignments/html.assignment-0${n}`),
  );
  assert.equal(lessons?.href, '/learn/html.lesson-01');
  assert.equal(lessons?.text, 'Lessons');
  assert.equal(
    assignments?.href,
    'https://elzero.org/courses/html/assignments/elements-and-comments',
  );
  assert.match(assignments!.attrs, /target="_blank"/);
  assert.match(assignments!.attrs, /rel="noopener noreferrer"/);
  assert.match(assignments!.inner, /<svg\b/);
  assert.match(assignments!.text, /^Open on Elzero Web School\b/);
  assert.match(assignments!.text, /\(opens Elzero Web School\)/);
  assert.equal(links(found[1]!.body)[0]?.href, '/learn/html.lesson-06');
  for (const { key, body } of found) {
    const group = detail.groups.find((entry) => entry.key === key)!;
    assert.equal(links(body)[0]?.href, `/learn/${group.lessonKey}`, key);
    assert.doesNotMatch(
      textOf(body),
      /\b(Completed|In progress|Not started|Available)\b/,
    );
  }
});

test('AC18: lesson keys are looked up, so JavaScript keeps 3 digits and React rows follow rank', () => {
  const js = rows(render('javascript'));
  assert.equal(links(js[1]!.body)[0]?.href, '/learn/javascript.lesson-010');

  const react = rows(render('reactjs'));
  assert.deepEqual(
    react.map((entry) => entry.key),
    [
      'reactjs.assignments-01-06',
      'reactjs.assignments-07-10',
      'reactjs.lessons-11-84',
    ],
  );
  assert.equal(links(react[1]!.body)[0]?.href, '/learn/reactjs.lesson-07');
  const trailing = react[2]!.body;
  assert.match(textOf(trailing), new RegExp(`Lessons 11${DASH}84`));
  assert.deepEqual(
    links(trailing).map((entry) => entry.href),
    ['/learn/reactjs.lesson-11'],
  );
});

test('AC18: header shows the course source as an LTR external link with the retrieval date', () => {
  const html = render('html');
  const source = links(html).find(
    (entry) => entry.href === 'https://elzero.org/courses/html',
  );
  assert.ok(source, 'no source link');
  assert.match(source.attrs, /dir="ltr"/);
  assert.match(source.attrs, /target="_blank"/);
  assert.match(source.attrs, /rel="noopener noreferrer"/);
  assert.match(textOf(html), /Elzero Web School \u00b7 retrieved Nov 21, 2026/);
  assert.match(html, /<time dateTime="2026-11-21">Nov 21, 2026<\/time>/);
  assert.match(textOf(html), /Lesson groups and grouped assignments/);
});

test('AC18/AC25: Arabic rows use Arabic labels and isolate English titles', () => {
  const html = render('html', { locale: 'ar' });
  const first = rows(html)[0]!.body;
  assert.match(textOf(first), new RegExp(`الدروس 1${DASH}5`));
  assert.match(first, /<bdi\b[^>]*>Elements And Comments<\/bdi>/);
  const labels = links(first).map((entry) => entry.text);
  assert.equal(labels[0], 'الدروس');
  assert.match(labels[1] ?? '', /^افتحها على موقع أكاديمية الزيرو/);
  assert.match(textOf(html), /مجموعات الدروس والتكليفات المرتبطة/);
  assert.match(textOf(html), /شروط إكمال المرحلة/);
});

test('AC19: a locked stage shows the preview and the rows without any lesson or assignment control', () => {
  const list = stages.map((entry) =>
    entry.key === 'css'
      ? {
          ...entry,
          access: {
            state: 'locked' as const,
            preview: 'Authorized fixture preview',
          },
        }
      : entry,
  );
  const html = render('css', {}, list);
  assert.match(textOf(html), /Authorized fixture preview/);
  assert.match(textOf(html), /\bLocked\b/);
  assert.match(textOf(html), /preview only/i);
  assert.match(textOf(html), /can(not|'t)? be completed/i);
  const found = rows(html);
  assert.equal(found.length, stageDetail('css')!.groups.length);
  assert.match(textOf(found[0]!.body), new RegExp(`Lessons 1${DASH}4`));
  for (const { body } of found) assert.doesNotMatch(body, /<a\b|<button\b/);
  assert.doesNotMatch(html, /href="\/learn\//);
  assert.doesNotMatch(html, /\/assignments\//);
});

test('AC20: a stage missing from the inventory says groups are not available and keeps header and side card', () => {
  const html = render('mystery');
  assert.match(
    textOf(html),
    /Lesson groups for this stage are not available yet/,
  );
  assert.equal(rows(html).length, 0);
  assert.match(html, /<h1\b[^>]*>[\s\S]*Mystery[\s\S]*<\/h1>/);
  assert.doesNotMatch(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/)![1]!, /—/);
  assert.match(textOf(aside(html)), /Stage completion requirements/);
  assert.doesNotMatch(html, /href="\/learn\//);

  const ar = render('mystery', { locale: 'ar', detail: null });
  assert.match(textOf(ar), /مجموعات الدروس لهذه المرحلة غير متاحة بعد/);
});

test('AC21/AC22: side card has stated counts, a progress-unavailable line and no placement or mini-project', () => {
  const html = render('html');
  const side = textOf(aside(html));
  assert.match(side, /Stage completion requirements/);
  assert.match(side, /\b37\b/);
  assert.match(side, /\b47\b/);
  assert.match(side, /Your progress in this stage isn't available yet/);
  assert.doesNotMatch(side, /\b\d+\s*\/\s*\d+\b/);
  assert.match(aside(html), /<hr\b|role="separator"/);
  for (const page of [html, render('html', { locale: 'ar' })]) {
    assert.doesNotMatch(textOf(page), /Placement|bypass|تخطي|تحديد المستوى/i);
    assert.doesNotMatch(textOf(page), /mini[- ]?project|مشروع مصغر/i);
    assert.doesNotMatch(textOf(page), /alternative completion|الإكمال البديل/i);
  }
  const ar = textOf(aside(render('html', { locale: 'ar' })));
  assert.match(ar, /الدروس \(المصدر: الزيرو\)/);
  assert.match(ar, /التكليفات \(المصدر: الزيرو\)/);
  assert.match(ar, /تقدّمك في هذه المرحلة غير متاح بعد/);
});

test('AC21: the official-test row covers unknown, absent and available quiz states', () => {
  const withQuiz = (quiz: Stage['quiz']) =>
    stages.map((entry) => (entry.key === 'html' ? { ...entry, quiz } : entry));

  const unknown = aside(render('html'));
  assert.match(textOf(unknown), /Not established yet/);
  assert.doesNotMatch(unknown, /<a\b/);

  const absent = aside(
    render('html', {}, withQuiz({ state: 'absent', ...evidence })),
  );
  assert.match(textOf(absent), /\bUnavailable\b/);
  assert.match(textOf(absent), /Evidence/);
  assert.match(absent, /<time\b[^>]*dateTime="2026-01-02"|2026-01-02/);
  assert.match(absent, /href="https:\/\/example\.org\/source"/);

  const available = aside(
    render(
      'html',
      {},
      withQuiz({
        state: 'available',
        ...evidence,
        quizUrl: 'https://example.org/quiz',
      }),
    ),
  );
  const quiz = links(available).find(
    (entry) => entry.href === 'https://example.org/quiz',
  );
  assert.ok(quiz, 'no quiz link');
  assert.match(quiz.attrs, /target="_blank"/);
  assert.match(quiz.attrs, /rel="noopener noreferrer"/);
  assert.match(textOf(available), /not automatically verified/);
  assert.match(textOf(available), /Evidence/);
  assert.match(available, /2026-01-02/);

  const arUnknown = textOf(aside(render('html', { locale: 'ar' })));
  assert.match(arUnknown, /لم يُحدَّد بعد/);
  const arAbsent = textOf(
    aside(
      render(
        'html',
        { locale: 'ar' },
        withQuiz({ state: 'absent', ...evidence }),
      ),
    ),
  );
  assert.match(arAbsent, /غير متوفر/);
});

test('AC16: the stage switcher is a labelled select in roadmap order with a Go submit button', () => {
  const html = render('css');
  const form = html.match(/<form\b[^>]*>([\s\S]*?)<\/form>/)?.[1];
  assert.ok(form, 'no form');
  const select = form.match(/<select\b([^>]*)>([\s\S]*?)<\/select>/);
  assert.ok(select, 'no select');
  const id = select[1]!.match(/\bid="([^"]+)"/)?.[1];
  assert.ok(
    (id && html.includes(`for="${id}"`)) || /aria-label="/.test(select[1]!),
    'select has no label',
  );
  const options = [
    ...select[2]!.matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/g),
  ];
  assert.deepEqual(
    options.map((match) => match[1]!.match(/value="([^"]*)"/)?.[1]),
    ['html', 'css', 'javascript', 'reactjs', 'command-line', 'mystery'],
  );
  assert.deepEqual(
    options.map((match) => textOf(match[2]!)),
    [
      '1. HTML',
      '2. CSS',
      '3. JavaScript',
      '4. Reactjs',
      '5. Command Line',
      '6. Mystery',
    ],
  );
  assert.match(options[1]![1]!, /selected=""/);
  const submit = form.match(/<button\b([^>]*)>([\s\S]*?)<\/button>/);
  assert.ok(submit, 'no submit button');
  assert.match(submit[1]!, /type="submit"/);
  assert.equal(textOf(submit[2]!), 'Go');
  assert.match(textOf(render('css', { locale: 'ar' })), /انتقال/);
});

test('AC6/AC25: the stage page shows no percentage, progress element, glyph icon or template text', () => {
  for (const locale of ['en', 'ar'] as const)
    for (const key of ['html', 'reactjs', 'mystery']) {
      const html = render(key, { locale });
      assert.doesNotMatch(withoutHrefs(html), /%/);
      assert.doesNotMatch(html, /<progress\b|role="progressbar"|<meter\b/);
      assert.doesNotMatch(html, /[☰✓✔←→‹›\u{1F300}-\u{1FAFF}]/u);
      assert.doesNotMatch(html, /IC\(|\{\{|\$\{/);
    }
});

test('AC14: API errors render the roadmap messages on the stage page', () => {
  const error = (result: Props['result']) =>
    render('html', { result, detail: null, summaries: {} });
  assert.match(error({ ok: false, error: 'unauthenticated' }), /Sign in/);
  assert.match(
    error({ ok: false, error: 'unavailable' }),
    /service is unavailable/,
  );
  assert.match(error({ ok: false, error: 'failed' }), /could not be loaded/);
  assert.doesNotMatch(error({ ok: false, error: 'failed' }), /<aside\b/);
});

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');

test('AC14: the server page calls notFound for an unknown key and adds no API call', () => {
  const page = read('./roadmap/[stage]/page.tsx');
  assert.match(page, /from 'next\/navigation'/);
  assert.match(page, /\bnotFound\(\)/);
  assert.match(page, /\bresolveStageParam\(/);
  assert.match(page, /\bgetRoadmap\(\)/);
  assert.match(page, /\bstageDetail\(/);
  assert.match(page, /export async function generateMetadata\b/);
  const api = [
    ...page.matchAll(/import\s*\{([^}]*)\}\s*from\s*'[./]*api-client'/g),
  ].flatMap((match) => match[1]!.split(',').map((name) => name.trim()));
  assert.deepEqual(api.filter(Boolean), ['getRoadmap']);
  assert.match(read('./roadmap/[stage]/loading.tsx'), /role="status"/);
  assert.match(read('./roadmap/loading.tsx'), /role="status"/);
});

test('AC13: the roadmap page passes inventory summaries instead of first-lesson links', () => {
  const page = read('./roadmap/page.tsx');
  assert.match(page, /\bstageSummaries\(/);
  assert.doesNotMatch(page, /firstLessons=/);
});

// Every non-test source file under a directory, as paths relative to app/.
const files = (dir: string): string[] =>
  readdirSync(new URL(dir, import.meta.url)).flatMap((name) => {
    const path = `${dir}/${name}`;
    if (statSync(new URL(path, import.meta.url)).isDirectory())
      return files(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });

test('AC27: the inventory and the catalog reach only server modules', () => {
  const clientViews = [
    './roadmap/roadmap-view.tsx',
    './roadmap/[stage]/stage-view.tsx',
    './roadmap/stage-model.ts',
    './learn/[lesson]/lesson-view.tsx',
    './learn/[lesson]/lesson-notes.tsx',
  ];
  for (const path of clientViews)
    assert.doesNotMatch(
      read(path),
      /inventory|stage-catalog|first-lesson|\.json['"]/,
      path,
    );
  for (const path of files('.')) {
    const source = read(path);
    // Only imports count: admin client forms use "inventory" as a form field.
    if (/^\s*['"]use client['"]/.test(source))
      assert.doesNotMatch(
        source,
        /(from\s*|import\s*\(\s*|import\s*|require\s*\(\s*)['"][^'"]*(inventory|stage-catalog|first-lesson)[^'"]*['"]/,
        path,
      );
    if (/from\s+'[./]*(roadmap\/)?stage-catalog'/.test(source))
      assert.ok(
        [
          './roadmap/page.tsx',
          './roadmap/[stage]/page.tsx',
          './learn/[lesson]/page.tsx',
          './dashboard/page.tsx',
          './progress/page.tsx',
          './assignments/[id]/page.tsx',
          './admin/reviews/[id]/page.tsx',
        ].includes(path),
        `${path} imports the stage catalog`,
      );
  }
});

test('#81 AC23: under app/learn only the lesson page reads the catalog, and nothing there reads the inventory', () => {
  const learn = files('./learn');
  assert.ok(learn.includes('./learn/[lesson]/lesson-view.tsx'));
  assert.ok(learn.includes('./learn/[lesson]/page.tsx'));
  for (const path of learn) {
    const source = read(path);
    assert.doesNotMatch(
      source,
      /['"][^'"]*(inventory|first-lesson)[^'"]*['"]|\.json['"]/,
      path,
    );
    if (path !== './learn/[lesson]/page.tsx')
      assert.doesNotMatch(source, /stage-catalog/, path);
  }
  assert.match(
    read('./learn/[lesson]/page.tsx'),
    /from\s+'\.\.\/\.\.\/roadmap\/stage-catalog'/,
  );
});

test('#82b AC33: under app/progress only the page reads the catalog, and nothing there reads the inventory or the first lesson', () => {
  const progress = files('./progress');
  for (const path of [
    './progress/page.tsx',
    './progress/progress-view.tsx',
    './progress/progress-copy.ts',
    './progress/loading.tsx',
  ])
    assert.ok(progress.includes(path), path);
  for (const path of progress) {
    const source = read(path);
    assert.doesNotMatch(source, /inventory|first-lesson|\.json['"]/, path);
    if (path !== './progress/page.tsx')
      assert.doesNotMatch(source, /stage-catalog/, path);
  }
  const page = read('./progress/page.tsx');
  assert.match(page, /from\s+'\.\.\/roadmap\/stage-catalog'/);
  assert.doesNotMatch(page, /^\s*['"]use client['"]/);
  for (const path of [
    './progress/progress-view.tsx',
    './progress/progress-copy.ts',
  ])
    assert.doesNotMatch(read(path), /^\s*['"]use client['"]/, path);
});

test('#82 AC30: under app/dashboard only the page reads the catalog and the first lesson; the view is a server module', () => {
  const dashboard = files('./dashboard');
  for (const path of [
    './dashboard/page.tsx',
    './dashboard/dashboard-view.tsx',
    './dashboard/dashboard-copy.ts',
  ])
    assert.ok(dashboard.includes(path), path);
  for (const path of dashboard) {
    const source = read(path);
    assert.doesNotMatch(source, /inventory|\.json['"]/, path);
    if (path !== './dashboard/page.tsx')
      assert.doesNotMatch(source, /stage-catalog|first-lesson/, path);
  }
  const page = read('./dashboard/page.tsx');
  assert.match(page, /from\s+'\.\.\/roadmap\/stage-catalog'/);
  assert.match(page, /from\s+'\.\.\/roadmap\/first-lesson'/);
  assert.doesNotMatch(page, /^\s*['"]use client['"]/);
  assert.doesNotMatch(
    read('./dashboard/dashboard-view.tsx'),
    /^\s*['"]use client['"]/,
  );
  // first-lesson stays with the server pages that already use it.
  for (const path of files('.'))
    if (/from\s+'[./]*(roadmap\/)?first-lesson'/.test(read(path)))
      assert.ok(
        !/^\s*['"]use client['"]/.test(read(path)),
        `${path} is a client module`,
      );
});

test('round 2: new-tab links carry a hidden hint, rows name their group, and preview text is direction-isolated', () => {
  const quiz = {
    state: 'available' as const,
    ...evidence,
    quizUrl: 'https://example.org/quiz',
  };
  const list = stages.map((entry) =>
    entry.key === 'html'
      ? {
          ...entry,
          quiz,
          access: { state: 'locked' as const, preview: 'Preview text.' },
        }
      : entry,
  );
  const html = render('html', {}, list);
  for (const entry of links(html).filter((link) =>
    /target="_blank"/.test(link.attrs),
  ))
    assert.match(entry.inner, /class="visually-hidden"> \(opens /, entry.href);
  assert.match(html, /<p dir="auto">Preview text\.<\/p>/);
  assert.match(textOf(aside(html)), /Jan 2, 2026/);

  const open = render('html');
  for (const { key, body } of rows(open)) {
    const id = body.match(/<h3\b[^>]*\bid="([^"]+)"/)?.[1];
    assert.ok(id, `no title id for ${key}`);
    for (const entry of links(body))
      assert.ok(
        entry.attrs.includes(`aria-describedby="${id}"`),
        `${key} ${entry.href}`,
      );
  }

  const undated = render('html', {
    detail: { ...stageDetail('html')!, retrievedOn: null },
  });
  assert.match(textOf(undated), /Elzero Web School/);
  assert.doesNotMatch(textOf(undated), /retrieved/);
});

test('AC19 (#83c): the official-test row links to the assessment page for available and absent only', () => {
  const withQuiz = (key: string, quiz: Stage['quiz']) =>
    stages.map((entry) => (entry.key === key ? { ...entry, quiz } : entry));
  const available = {
    state: 'available' as const,
    ...evidence,
    quizUrl: 'https://example.org/quiz',
  };
  const absent = { state: 'absent' as const, ...evidence };
  for (const [locale, label] of [
    ['en', 'Test details'],
    ['ar', 'تفاصيل الاختبار'],
  ] as const) {
    for (const [key, quiz] of [
      ['html', available],
      ['html', absent],
      ['command-line', available],
      ['command-line', absent],
    ] as const) {
      const where = `${locale} ${key} ${quiz.state}`;
      const row = aside(render(key, { locale }, withQuiz(key, quiz)));
      const details = links(row).filter((entry) =>
        entry.href.startsWith('/assessments/'),
      );
      assert.equal(details.length, 1, `${where}: one details link`);
      const [link] = details as [(typeof details)[number]];
      assert.equal(link.href, `/assessments/${encodeURIComponent(key)}`, where);
      assert.equal(link.text, label, where);
      assert.match(link.attrs, /class="stage-quiz-details"/, where);
      assert.doesNotMatch(link.attrs, /target=/, `${where}: same tab`);
      const rowAt = row.indexOf('<div class="stage-quiz">');
      assert.ok(
        rowAt >= 0 && rowAt < row.indexOf('/assessments/'),
        `${where}: inside the official-test row`,
      );
    }
    const unknown = aside(render('html', { locale }));
    assert.doesNotMatch(
      unknown,
      /\/assessments\//,
      `${locale}: none for unknown`,
    );
  }
});

test('#41: the side card links to the placement test only when the stage has one, on a locked stage too', () => {
  const test = (html: string) =>
    links(aside(html)).filter((entry) => entry.href.startsWith('/placement/'));
  assert.deepEqual(test(render('html')), []);
  assert.doesNotMatch(aside(render('html')), /Placement/);
  for (const [locale, label, title] of [
    ['en', 'Go to the test', 'Placement test'],
    ['ar', 'اذهب إلى الاختبار', 'اختبار تحديد المستوى'],
  ] as const) {
    const html = render('html', { locale, placement: true });
    assert.deepEqual(
      test(html).map(({ href, text }) => [href, text]),
      [['/placement/html', label]],
    );
    assert.ok(textOf(aside(html)).includes(title));
  }
  const locked = stages.map((stage) => ({
    ...stage,
    access: { state: 'locked' as const, preview: 'Preview' },
  }));
  assert.equal(test(render('html', { placement: true }, locked)).length, 1);
});
