import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RoadmapView } from './roadmap/roadmap-view';
import { stageSummaries } from './roadmap/stage-catalog';
import { stageDescription } from './roadmap/stage-model';
import { countLabel } from './roadmap/roadmap-copy';

// #80 AC 1-13 and 28 (roadmap part). Contract: .abdy/jobs/80/tests.md.
// RoadmapView({ locale, result, summaries?, initialState? }): `summaries`
// comes from stageSummaries() on the server, `initialState` seeds the
// List/Skill tree and All/Main/Extra reducer. Each stage card (and each
// skill-tree node) is an <li data-stage="<key>"> with no nested <li>.

type Props = Parameters<typeof RoadmapView>[0];
type Stage = Extract<Props['result'], { ok: true }>['data']['stages'][number];

const BULLET = '•';
const stage = (
  key: string,
  position: number,
  titleEn: string,
  access: Stage['access'] = { state: 'unknown' },
): Stage => ({
  key,
  position,
  titleAr: null,
  titleEn,
  quiz: {
    state: 'available',
    sourceUrl: 'https://example.org/source',
    sourceName: 'Evidence',
    retrievedOn: '2026-01-02',
    quizUrl: 'https://example.org/quiz',
  },
  access,
});
// API order (Command Line 4th of the known stages) plus one stage that the
// inventory does not know.
const stages: Stage[] = [
  stage('html', 1, 'HTML'),
  stage('mystery', 2, 'Mystery'),
  stage('css', 3, 'CSS'),
  stage('javascript', 4, 'JavaScript'),
  stage('command-line', 5, 'Command Line'),
  stage('reactjs', 6, 'Reactjs'),
  stage('jest', 7, 'Jest'),
  stage('typescript', 8, 'TypeScript', {
    state: 'locked',
    preview: 'Authorized fixture preview',
  }),
  stage('sass', 9, 'SASS'),
];
const keys = stages.map((entry) => entry.key);
const mainFirst = [
  'html',
  'css',
  'javascript',
  'reactjs',
  'command-line',
  'jest',
  'typescript',
  'sass',
  'mystery',
];
const known = stages.filter((entry) => entry.key !== 'mystery');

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
const render = (props: Partial<Props> = {}) =>
  clean(
    renderToStaticMarkup(
      createElement(RoadmapView, {
        locale: 'en',
        result: { ok: true, data: { version: { label: 'test' }, stages } },
        summaries: stageSummaries(keys),
        ...props,
      }),
    ),
  );
const cards = (html: string) =>
  [
    ...html.matchAll(/<li\b[^>]*\bdata-stage="([^"]+)"[^>]*>([\s\S]*?)<\/li>/g),
  ].map((match) => ({ key: match[1]!, body: match[2]! }));
const card = (html: string, key: string) => {
  const found = cards(html).find((entry) => entry.key === key);
  assert.ok(found, `no card for ${key}`);
  return found.body;
};
const buttons = (html: string) =>
  [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map((match) => ({
    attrs: match[1]!,
    inner: match[2]!,
    text: textOf(match[2]!),
  }));
const headings = (html: string) =>
  [...html.matchAll(/<h[2-6]\b[^>]*>([\s\S]*?)<\/h[2-6]>/g)].map((match) =>
    textOf(match[1]!),
  );
const withoutHrefs = (html: string) => html.replace(/href="[^"]*"/g, '');

test('AC1: header names Elzero Web School, the API version and the API stage count', () => {
  const html = render();
  const h1 = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/)?.[1];
  assert.ok(h1, 'no h1');
  assert.equal(textOf(h1), 'Complete Learning Roadmap (9 courses)');
  assert.match(
    textOf(html),
    new RegExp(`Elzero Web School Front-End roadmap ${BULLET} test`),
  );
  assert.doesNotMatch(html, /Official/i);
  assert.doesNotMatch(textOf(html), /\bv1\.2\b|\b431\b|\b461\b|\(8 courses\)/);

  const ar = render({ locale: 'ar' });
  // Q7: the Arabic eyebrow labels the version with "نسخة".
  assert.match(
    textOf(ar),
    new RegExp(`خارطة Front-End من أكاديمية الزيرو ${BULLET} نسخة test`),
  );
  const arH1 = ar.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/)?.[1] ?? '';
  assert.equal(textOf(arH1), 'مسار التعلم الكامل (9 كورسات)');
});

test('AC2: the filter is a segmented button group with counts from the inventory', () => {
  const html = render();
  assert.doesNotMatch(html, /<select\b/);
  assert.ok((html.match(/role="group"/g) ?? []).length >= 2);
  const segments = buttons(html);
  const all = segments.find((entry) => entry.text === 'All (9)');
  const main = segments.find((entry) => entry.text === 'Main (4)');
  const extra = segments.find((entry) => entry.text === 'Extra (4)');
  assert.ok(
    all && main && extra,
    segments.map((entry) => entry.text).join('|'),
  );
  assert.match(all.attrs, /aria-pressed="true"/);
  assert.match(main.attrs, /aria-pressed="false"/);
  assert.match(extra.attrs, /aria-pressed="false"/);
  assert.match(all.attrs, /type="button"/);

  const ar = buttons(render({ locale: 'ar' })).map((entry) => entry.text);
  assert.ok(ar.includes('الكل (9)'), ar.join('|'));
});

test('AC4: Main stages first, then Extra, then unclassified, each by API position', () => {
  const html = render();
  assert.deepEqual(
    cards(html).map((entry) => entry.key),
    mainFirst,
  );
  mainFirst.forEach((key, index) => {
    const title = stages.find((entry) => entry.key === key)!.titleEn!;
    assert.match(
      textOf(card(html, key)),
      new RegExp(`(^|\\s)${index + 1}\\. ${title}(\\s|$)`),
      key,
    );
  });
  assert.match(card(html, 'reactjs'), /<bdi\b[^>]*>Reactjs<\/bdi>/);
});

test('AC2/AC4: Main and Extra filters hide the other class, keep unclassified and keep ordinals', () => {
  const main = render({ initialState: { view: 'list', filter: 'main' } });
  assert.deepEqual(
    cards(main).map((entry) => entry.key),
    ['html', 'css', 'javascript', 'reactjs', 'mystery'],
  );
  assert.match(textOf(card(main, 'reactjs')), /(^|\s)4\. Reactjs/);
  assert.match(textOf(card(main, 'mystery')), /(^|\s)9\. Mystery/);
  const pressed = buttons(main).find((entry) => entry.text === 'Main (4)');
  assert.match(pressed?.attrs ?? '', /aria-pressed="true"/);

  const extra = render({ initialState: { view: 'list', filter: 'extra' } });
  assert.deepEqual(
    cards(extra).map((entry) => entry.key),
    ['command-line', 'jest', 'typescript', 'sass', 'mystery'],
  );
  assert.match(textOf(card(extra, 'command-line')), /(^|\s)5\. Command Line/);
});

test('AC2/AC11: without summaries every stage is unclassified, visible and counted only in All', () => {
  const html = render({ summaries: undefined });
  assert.deepEqual(
    cards(html).map((entry) => entry.key),
    keys,
  );
  const texts = buttons(html).map((entry) => entry.text);
  for (const label of ['All (9)', 'Main (0)', 'Extra (0)'])
    assert.ok(texts.includes(label), texts.join('|'));
  assert.match(html, /Classification is not available yet/);
  const extra = render({
    summaries: undefined,
    initialState: { view: 'list', filter: 'extra' },
  });
  assert.equal(cards(extra).length, 9);
});

test('AC11: the classification notice shows only when a stage is unclassified', () => {
  assert.match(render(), /Classification is not available yet/);
  const html = render({
    result: { ok: true, data: { version: { label: 'test' }, stages: known } },
    summaries: stageSummaries(known.map((entry) => entry.key)),
  });
  assert.doesNotMatch(html, /Classification is not available yet/);
  assert.match(html, /Access status is not available yet/);
});

test('AC5: cards show the skill colour, Main/Extra badge, description and stated counts', () => {
  const html = render();
  const react = card(html, 'reactjs');
  assert.match(react, /var\(--skill-react\)/);
  assert.match(textOf(react), /\bMain\b/);
  assert.match(textOf(react), new RegExp(`20 lessons ${BULLET} 8 assignments`));
  const cli = card(html, 'command-line');
  assert.match(cli, /var\(--skill-cli\)/);
  assert.match(textOf(cli), /\bExtra\b/);
  assert.match(textOf(cli), new RegExp(`27 lessons ${BULLET} 40 assignments`));
  const description = stageDescription('html', 'en');
  assert.ok(description);
  assert.ok(textOf(card(html, 'html')).includes(description));

  const mystery = textOf(card(html, 'mystery'));
  assert.doesNotMatch(mystery, /lessons|assignments/);
  assert.doesNotMatch(mystery, /\bMain\b|\bExtra\b/);

  const ar = render({ locale: 'ar' });
  assert.match(
    textOf(card(ar, 'html')),
    new RegExp(`37 درسًا ${BULLET} 47 تكليفًا`),
  );
  const arDescription = stageDescription('html', 'ar');
  assert.ok(arDescription);
  assert.ok(textOf(card(ar, 'html')).includes(arDescription));
});

test('AC6/AC9: no percentage, progress bar, learner status or quiz text on the roadmap', () => {
  for (const locale of ['en', 'ar'] as const)
    for (const view of ['list', 'graph'] as const) {
      const html = render({ locale, initialState: { view, filter: 'all' } });
      assert.doesNotMatch(withoutHrefs(html), /%/);
      assert.doesNotMatch(html, /<progress\b|role="progressbar"|<meter\b/);
      assert.doesNotMatch(html, /example\.org\/quiz|example\.org\/source/);
      // Quiz phrasing only: the Arabic Jest description legitimately says
      // "اختبار الوحدات" (unit testing), which is not a quiz.
      assert.doesNotMatch(
        textOf(html),
        /quiz|اختبار الزيرو|الاختبار الرسمي|افتح الاختبار/i,
      );
      assert.doesNotMatch(
        textOf(html),
        /\b(Completed|In progress|Not started|Placement)\b/,
      );
    }
});

test('AC7/AC8/AC13: unknown access opens the stage page; locked shows only the preview button', () => {
  const html = render();
  for (const { key, body } of cards(html)) {
    const controls = body.match(/<a\b|<button\b/g) ?? [];
    assert.equal(controls.length, 1, `${key} has ${controls.length} controls`);
    assert.doesNotMatch(body, /\/learn\//, key);
    assert.match(textOf(body), /Prerequisites not established yet/, key);
  }
  assert.doesNotMatch(html, /Start first lesson|roadmap-start-lesson/);
  for (const key of mainFirst.filter((entry) => entry !== 'typescript')) {
    const body = card(html, key);
    const link = body.match(/<a\b([^>]*)>([\s\S]*?)<\/a>/);
    assert.ok(link, key);
    assert.match(link[1]!, new RegExp(`href="/roadmap/${key}"`));
    assert.equal(textOf(link[2]!), 'Open stage');
    assert.match(link[2]!, /<svg\b/);
    assert.doesNotMatch(textOf(body), /Locked/);
  }
  const locked = card(html, 'typescript');
  assert.doesNotMatch(locked, /<a\b/);
  assert.match(textOf(locked), /Locked \(preview only\)/);
  const button = buttons(locked)[0];
  assert.ok(button);
  assert.match(button.attrs, /type="button"/);
  assert.equal(button.text, 'Locked preview');
  assert.match(button.inner, /<svg\b/);
  assert.match(html, /<dialog\b/);

  const ar = render({ locale: 'ar' });
  assert.match(textOf(card(ar, 'html')), /فتح المرحلة/);
  assert.match(textOf(card(ar, 'html')), /المتطلبات السابقة غير محددة بعد/);
  assert.match(textOf(card(ar, 'typescript')), /مقفول \(معاينة فقط\)/);
  assert.match(textOf(card(ar, 'typescript')), /معاينة المقفول/);
});

test('AC10: skill tree groups Main, Extra and Unclassified with the same actions and no connectors', () => {
  const html = render({ initialState: { view: 'graph', filter: 'all' } });
  assert.deepEqual(
    cards(html).map((entry) => entry.key),
    mainFirst,
  );
  const sections = headings(html);
  const at = (name: string) =>
    sections.findIndex((entry) => new RegExp(`^${name}\\b`).test(entry));
  assert.ok(
    at('Main') >= 0 &&
      at('Extra') > at('Main') &&
      at('Unclassified') > at('Extra'),
    sections.join('|'),
  );
  assert.match(card(html, 'html'), /href="\/roadmap\/html"/);
  assert.match(textOf(card(html, 'html')), /37 lessons/);
  assert.match(textOf(card(html, 'typescript')), /Locked preview/);
  assert.doesNotMatch(textOf(html), /Open entry node|Requires/);
  assert.match(html, /Prerequisites are not available yet/);
  assert.doesNotMatch(render(), /Prerequisites are not available yet/);

  const noOther = render({
    result: { ok: true, data: { version: { label: 'test' }, stages: known } },
    summaries: stageSummaries(known.map((entry) => entry.key)),
    initialState: { view: 'graph', filter: 'all' },
  });
  assert.doesNotMatch(textOf(noOther), /Unclassified/);
});

test('AC3/AC25: view toggle uses SVG icons; no glyph icons, emoji or template text', () => {
  for (const locale of ['en', 'ar'] as const)
    for (const view of ['list', 'graph'] as const) {
      const html = render({ locale, initialState: { view, filter: 'all' } });
      assert.doesNotMatch(html, /[☰✓✔←→‹›\u{1F300}-\u{1FAFF}]/u);
      assert.doesNotMatch(html, /IC\(|\{\{|\$\{/);
    }
  const segments = buttons(render());
  for (const label of ['List', 'Skill tree']) {
    const button = segments.find((entry) => entry.text === label);
    assert.ok(button, label);
    assert.match(button.inner, /<svg\b/, label);
    assert.match(button.attrs, /aria-pressed="(true|false)"/, label);
  }
});

test('AC12: error and empty states keep distinct messages and hide the controls', () => {
  const states: [Props['result'], RegExp][] = [
    [{ ok: true, data: { version: null, stages: [] } }, /No published roadmap/],
    [
      { ok: true, data: { version: { label: 'v' }, stages: [] } },
      /This published version has no stages/,
    ],
    [{ ok: false, error: 'unavailable' }, /service is unavailable/],
    [{ ok: false, error: 'unauthenticated' }, /Sign in/],
    [{ ok: false, error: 'failed' }, /could not be loaded/],
  ];
  for (const [result, message] of states) {
    const html = render({ result, summaries: {} });
    assert.match(html, message);
    assert.doesNotMatch(html, /aria-pressed/);
    assert.match(html, /<h1\b/);
  }
});

test('round 2: Arabic counts follow Arabic plural rules; English is unchanged', () => {
  const ar = (count: number) =>
    `${countLabel('ar', 'lesson', count)} | ${countLabel('ar', 'assignment', count)}`;
  assert.equal(ar(1), 'درس واحد | تكليف واحد');
  assert.equal(ar(2), 'درسان | تكليفان');
  assert.equal(ar(5), '5 دروس | 5 تكليفات');
  assert.equal(ar(37), '37 درسًا | 37 تكليفًا');
  assert.equal(ar(100), '100 درس | 100 تكليف');
  assert.equal(countLabel('en', 'lesson', 1), '1 lesson');
  assert.equal(countLabel('en', 'assignment', 8), '8 assignments');
});

test('round 2: the Arabic Jest card says "اختبار الوحدات" and card actions name their stage', () => {
  const ar = render({ locale: 'ar' });
  assert.match(textOf(card(ar, 'jest')), /اختبار الوحدات وضمان جودة الكود/);
  const html = render();
  for (const { key, body } of cards(html)) {
    const id = body.match(/<h2\b[^>]*\bid="([^"]+)"/)?.[1];
    assert.ok(id, `no title id for ${key}`);
    assert.ok(body.includes(`aria-describedby="${id}"`), key);
  }
  const typescript = card(html, 'typescript');
  assert.match(
    typescript.match(/<div class="roadmap-card-name">([\s\S]*?)<\/div>/)?.[1] ??
      '',
    /Locked \(preview only\)/,
  );
});
