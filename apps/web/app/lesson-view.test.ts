import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { LessonView, offlineLine } from './learn/[lesson]/lesson-view';

// #81a lesson workspace (AC 1-18, 20-22, 24). Contract: .abdy/jobs/81/tests.md.
// LessonView({ locale, result, note, scope, actions, group }): `group` is the
// plain StageGroup (or null) that page.tsx gets from lessonGroup() on the
// server. The view never reads the inventory itself.

type Props = Parameters<typeof LessonView>[0];
type Group = NonNullable<Props['group']>;
type Data = Extract<Props['result'], { ok: true }>['data'];

const DASH = '–';
const EM = '—';
const range = (a: number, b: number) => `${a}${DASH}${b}`;

const item = (n: number, course = 'html') => ({
  key: `${course}.lesson-0${n}`,
  number: n,
  titleAr: null,
  titleEn: n === 2 ? 'Intro' : `Topic ${n}`,
});
const lesson = (
  options: {
    video?: boolean;
    source?: boolean;
    current?: number;
    count?: number;
    course?: { key: string; titleAr: string | null; titleEn: string | null };
  } = {},
): Data => {
  const {
    video = true,
    source = true,
    current = 2,
    count = 8,
    course = { key: 'html', titleAr: null, titleEn: 'HTML' },
  } = options;
  const outline = Array.from({ length: count }, (_, i) =>
    item(i + 1, course.key),
  );
  const self = outline[current - 1]!;
  return {
    lesson: {
      ...self,
      sourceUrl: source ? 'https://elzero.org/html-2' : null,
    },
    course,
    video: video ? { playlistId: 'PLabcdefghij', index: current } : null,
    outline,
    previousKey: current > 1 ? outline[current - 2]!.key : null,
    nextKey: current < count ? outline[current]!.key : null,
  } as Data;
};
const group = (extra: Partial<Group> = {}): Group => ({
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
  ...extra,
});
const savedNote = (reviewLater: boolean): Props['note'] => ({
  status: 'ok',
  note: {
    text: 'My saved note',
    version: 3,
    reviewLater,
    updatedAt: '2026-11-23T10:00:00.000Z',
  },
});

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
    .replace(/\s+([).,:;])/g, '$1')
    .replace(/\s*–\s*/g, '–')
    .trim();

const render = (
  result: Props['result'],
  options: {
    note?: Props['note'];
    locale?: Props['locale'];
    group?: Group | null;
  } = {},
) =>
  clean(
    renderToStaticMarkup(
      createElement(LessonView, {
        locale: options.locale ?? 'en',
        result,
        note: options.note ?? savedNote(false),
        scope: 'user-a',
        actions: {
          save: async () => ({ status: 'failed' as const }),
          reload: async () => ({ status: 'failed' as const }),
        },
        group: options.group === undefined ? group() : options.group,
      }),
    ),
  );
const ok = (data: Data = lesson()) => ({ ok: true as const, data });

// Markup helpers. A class test matches one whole class name.
const classPattern = (name: string) =>
  `class="(?:[^"]*\\s)?${name}(?:\\s[^"]*)?"`;
const hasClass = (attrs: string, name: string) =>
  new RegExp(classPattern(name)).test(attrs);
const classAt = (html: string, name: string, from = 0) => {
  const re = new RegExp(classPattern(name), 'g');
  re.lastIndex = from;
  return re.exec(html)?.index ?? -1;
};
// The markup from the element with class `start` up to the element with
// class `end` (or the end of the page).
const part = (html: string, start: string, end?: string) => {
  const from = classAt(html, start);
  assert.ok(from >= 0, `no .${start}`);
  const to = end ? classAt(html, end, from) : html.length;
  assert.ok(to > from, `no .${end} after .${start}`);
  return html.slice(
    html.lastIndexOf('<', from),
    end ? html.lastIndexOf('<', to) : to,
  );
};
const header = (html: string) => part(html, 'lesson-header', 'lesson-grid');
const outline = (html: string) => part(html, 'lesson-outline', 'lesson-player');
const player = (html: string) => part(html, 'lesson-player', 'lesson-actions');
const actions = (html: string) => part(html, 'lesson-actions', 'lesson-notes');
const notes = (html: string) => part(html, 'lesson-notes');
const links = (html: string) =>
  [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map((match) => ({
    attrs: match[1]!,
    href: match[1]!.match(/href="([^"]*)"/)?.[1] ?? '',
    inner: match[2]!,
    text: textOf(match[2]!),
  }));
const list = (html: string) => {
  const found = [...html.matchAll(/<ol\b([^>]*)>([\s\S]*?)<\/ol>/g)].find(
    (match) => hasClass(match[1]!, 'lesson-outline-list'),
  );
  assert.ok(found, 'no ol.lesson-outline-list');
  return { attrs: found[1]!, body: found[2]! };
};
const rows = (html: string) =>
  [...list(html).body.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map(
    (match) => match[1]!,
  );
const breadcrumb = (html: string) => {
  const found = [...html.matchAll(/<nav\b([^>]*)>([\s\S]*?)<\/nav>/g)].find(
    (match) => hasClass(match[1]!, 'lesson-breadcrumb'),
  );
  assert.ok(found, 'no nav.lesson-breadcrumb');
  return { attrs: found[1]!, body: found[2]! };
};
const h1 = (html: string) => {
  const found = html.match(/<h1\b([^>]*)>([\s\S]*?)<\/h1>/);
  assert.ok(found, 'no h1');
  return { attrs: found[1]!, body: found[2]! };
};
const withoutHidden = (html: string) =>
  html.replace(/<(\w+)\b[^>]*aria-hidden="true"[^>]*>[\s\S]*?<\/\1>/g, '');
const withoutHrefs = (html: string) => html.replace(/href="[^"]*"/g, '');
const xpLinePattern =
  /<p\b[^>]*class="[^"]*lesson-xp[^"]*"[^>]*>([\s\S]*?)<\/p>/;

// Glyph icons the Figma file uses as text, plus emoji.
const glyphs = /[✓✔⟳⚠✕✖○●▶ⓘ⚙⛶⌘←→‹›]|\p{Extended_Pictographic}/u;

// Header (AC 1)

test('AC1: the breadcrumb links Roadmap and the course, then names the group with an isolated range', () => {
  const html = render(ok());
  const nav = breadcrumb(html);
  assert.ok(header(html).includes(nav.body), 'breadcrumb sits in the header');
  assert.match(nav.attrs, /aria-label="Breadcrumb"/);
  assert.match(nav.body, /<ol\b/);
  const found = links(nav.body);
  assert.deepEqual(
    found.map((entry) => [entry.href, entry.text]),
    [
      ['/roadmap', 'Roadmap'],
      ['/roadmap/html', 'HTML'],
    ],
  );
  assert.match(found[1]!.inner, /<bdi\b[^>]*>HTML<\/bdi>/);
  // The group is plain text, its English title and range isolated.
  assert.match(nav.body, /<bdi\b[^>]*>Elements And Comments<\/bdi>/);
  assert.match(
    nav.body,
    new RegExp(`<bdi dir="ltr">\\(?${range(1, 5)}\\)?</bdi>`),
  );
  assert.match(
    textOf(nav.body),
    new RegExp(`Elements And Comments \\(${range(1, 5)}\\)`),
  );
  // Separators are hidden from assistive technology.
  assert.ok((textOf(nav.body).match(/\//g) ?? []).length >= 2);
  assert.doesNotMatch(textOf(withoutHidden(nav.body)), /\//);
  // No version label (Q4).
  assert.doesNotMatch(textOf(nav.body), /\bv\d|\(v/);
});

test('AC1: the breadcrumb uses titleAr in Arabic, the lesson range when untitled, and the encoded course key', () => {
  const ar = render(ok(), {
    locale: 'ar',
    group: group({ titleAr: 'العناصر والتعليقات' }),
  });
  const nav = breadcrumb(ar);
  assert.match(nav.attrs, /aria-label="مسار التنقل"/);
  assert.deepEqual(
    links(nav.body).map((entry) => entry.text),
    ['المسار', 'HTML'],
  );
  assert.match(
    textOf(nav.body),
    new RegExp(`العناصر والتعليقات \\(${range(1, 5)}\\)`),
  );
  assert.doesNotMatch(nav.body, /Elements And Comments/);

  const enTitleInAr = breadcrumb(render(ok(), { locale: 'ar' }));
  assert.match(enTitleInAr.body, /<bdi\b[^>]*>Elements And Comments<\/bdi>/);

  const untitled = group({
    key: 'html.lessons-01-05',
    titleEn: null,
    titleAr: null,
    assignmentCount: 0,
    assignmentsUrl: null,
  });
  assert.match(
    textOf(breadcrumb(render(ok(), { group: untitled })).body),
    new RegExp(`Lessons ${range(1, 5)}`),
  );
  assert.match(
    textOf(breadcrumb(render(ok(), { group: untitled, locale: 'ar' })).body),
    new RegExp(`الدروس ${range(1, 5)}`),
  );

  const spaced = lesson({
    course: { key: 'web dev', titleAr: null, titleEn: 'Web Dev' },
  });
  const encoded = breadcrumb(render(ok(spaced), { group: null }));
  assert.deepEqual(
    links(encoded.body).map((entry) => entry.href),
    ['/roadmap', '/roadmap/web%20dev'],
  );
  // With no group the breadcrumb ends at the course.
  assert.equal(textOf(withoutHidden(encoded.body)), 'Roadmap Web Dev');
});

test('AC1 and AC21: the h1 reads "Lesson #n — title" with the title and number isolated', () => {
  for (const [locale, word] of [
    ['en', 'Lesson'],
    ['ar', 'الدرس'],
  ] as const) {
    const title = h1(render(ok(), { locale }));
    assert.ok(hasClass(title.attrs, 'lesson-title'));
    assert.equal(textOf(title.body), `${word} #2 ${EM} Intro`, locale);
    assert.match(title.body, /<bdi\b[^>]*>Intro<\/bdi>/);
    assert.match(title.body, /dir="ltr"[^>]*>#2</);
  }
});

// Outline (AC 2-5)

test('AC2-3: the outline shows only the group lessons with a k/N position chip', () => {
  const html = render(ok());
  const block = outline(html);
  assert.match(textOf(block), new RegExp(`Group outline \\(${range(1, 5)}\\)`));
  assert.match(block, new RegExp(`dir="ltr"[^>]*>\\(?${range(1, 5)}\\)?<`));
  assert.ok(textOf(block).includes('2/5'));
  assert.match(block, /class="visually-hidden">Lesson 2 of 5</);
  const found = rows(html);
  assert.equal(found.length, 5);
  found.forEach((row, index) => {
    const n = index + 1;
    const entries = links(row);
    assert.equal(entries.length, 1, `row ${n} holds one link`);
    assert.equal(entries[0]!.href, `/learn/html.lesson-0${n}`);
    const title = n === 2 ? 'Intro' : `Topic ${n}`;
    assert.equal(entries[0]!.text, `#${n} ${title}`);
    assert.match(row, new RegExp(`<bdi\\b[^>]*>${title}</bdi>`));
  });

  const arHtml = render(ok(), { locale: 'ar' });
  const ar = outline(arHtml);
  assert.match(textOf(ar), new RegExp(`محتوى المجموعة \\(${range(1, 5)}\\)`));
  assert.match(ar, /class="visually-hidden">الدرس 2 من 5</);
  rows(arHtml).forEach((row, index) =>
    assert.match(row, new RegExp(`dir="ltr"[^>]*>#${index + 1}<`)),
  );
});

test('AC3: exactly one row is current, with a decorative icon, and no row shows a done or not-started mark', () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = render(ok(), { locale });
    const block = outline(html);
    assert.equal((html.match(/aria-current="page"/g) ?? []).length, 1);
    const found = rows(html);
    const current = found.filter((row) => /aria-current="page"/.test(row));
    assert.equal(current.length, 1);
    assert.match(current[0]!, /href="\/learn\/html\.lesson-02"/);
    assert.match(current[0]!, /<svg\b[^>]*aria-hidden="true"/);
    for (const row of found.filter((entry) => entry !== current[0]))
      assert.doesNotMatch(row, /<svg\b/);
    assert.doesNotMatch(block, glyphs);
    assert.doesNotMatch(textOf(block), /done|completed|مكتمل/i);
  }
});

test('AC2 and Q2: the full course outline is the fallback when there is no group or the range is missing', () => {
  const none = render(ok(), { group: null });
  assert.equal(rows(none).length, 8);
  const head = textOf(outline(none));
  assert.match(head, /Course lessons/);
  assert.doesNotMatch(head, /Group outline/);
  assert.ok(head.includes('2/8'));
  assert.match(outline(none), /class="visually-hidden">Lesson 2 of 8</);
  assert.match(
    textOf(outline(render(ok(), { group: null, locale: 'ar' }))),
    /دروس الكورس/,
  );

  // The group says 6-10 but the outline stops at 8: inventory drift.
  const drift = render(ok(lesson({ current: 7 })), {
    group: group({
      key: 'html.assignments-06-10',
      firstLesson: 6,
      lastLesson: 10,
      lessonKey: 'html.lesson-06',
    }),
  });
  assert.equal(rows(drift).length, 8);
  assert.ok(textOf(outline(drift)).includes('7/8'));
  assert.match(textOf(outline(drift)), /Course lessons/);

  // A group in the middle keeps the right position.
  const middle = render(ok(lesson({ current: 7 })), {
    group: group({ firstLesson: 6, lastLesson: 8, lessonCount: 3 }),
  });
  assert.equal(rows(middle).length, 3);
  assert.ok(textOf(outline(middle)).includes('2/3'));
  assert.match(rows(middle)[0]!, /href="\/learn\/html\.lesson-06"/);
});

test('AC4: the Assignments pill opens Elzero in a new tab with the hidden hint, and the lesson-groups link is always there', () => {
  const html = render(ok());
  const block = outline(html);
  const pill = links(block).find((entry) =>
    entry.href.startsWith('https://elzero.org/courses/html/assignments/'),
  );
  assert.ok(pill, 'no Assignments link');
  assert.match(pill.attrs, /target="_blank"/);
  assert.match(pill.attrs, /rel="noopener noreferrer"/);
  assert.equal(
    pill.text,
    `Assignments ${range(1, 5)} (4 assignments) (opens Elzero Web School)`,
  );
  assert.match(
    pill.inner,
    /class="visually-hidden">\s*\(opens Elzero Web School\)</,
  );
  assert.ok(
    (pill.inner.match(/<svg\b/g) ?? []).length >= 2,
    'code and external icons',
  );
  assert.match(pill.inner, new RegExp(`dir="ltr"[^>]*>${range(1, 5)}<`));
  const groups = links(block).find((entry) => entry.href === '/roadmap/html');
  assert.ok(groups, 'no lesson-groups link');
  assert.equal(groups.text, 'HTML lesson groups');
  assert.match(groups.inner, /<bdi\b[^>]*>HTML<\/bdi>/);
  // Both stay outside the collapsible list.
  assert.doesNotMatch(list(html).body, /elzero\.org|href="\/roadmap/);

  const ar = links(outline(render(ok(), { locale: 'ar' })));
  const arPill = ar.find((entry) => entry.href.includes('/assignments/'));
  assert.ok(arPill);
  assert.equal(
    arPill.text,
    `تكليفات الدروس ${range(1, 5)} (4 تكليفات) (يفتح موقع أكاديمية الزيرو)`,
  );
  assert.equal(
    ar.find((entry) => entry.href === '/roadmap/html')?.text,
    'مجموعات دروس HTML',
  );
});

test('AC4: no Assignments pill without a URL or with zero listed assignments; the fallback still links the lesson groups', () => {
  const uncovered = group({
    key: 'html.lessons-01-05',
    titleEn: null,
    titleAr: null,
    assignmentCount: 0,
    assignmentsUrl: null,
  });
  const zero = group({ assignmentCount: 0 });
  for (const g of [uncovered, zero, null]) {
    const block = outline(render(ok(), { group: g }));
    assert.doesNotMatch(block, /elzero\.org/);
    assert.doesNotMatch(textOf(block), /Assignments/);
    assert.ok(links(block).some((entry) => entry.href === '/roadmap/html'));
  }
});

test('AC15: the outline head is a collapsed disclosure button that controls the list, beside a plain title', () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = render(ok(), { locale });
    const block = outline(html);
    const button = block.match(/<button\b([^>]*)>([\s\S]*?)<\/button>/);
    assert.ok(button, 'no disclosure button');
    assert.ok(hasClass(button[1]!, 'lesson-outline-toggle'));
    assert.match(button[1]!, /type="button"/);
    assert.match(button[1]!, /aria-expanded="false"/);
    const controls = button[1]!.match(/aria-controls="([^"]+)"/)?.[1];
    assert.ok(controls, 'no aria-controls');
    const ol = list(html).attrs;
    assert.match(ol, new RegExp(`id="${controls}"`));
    assert.match(ol, /\bhidden=""/);
    assert.ok(textOf(button[2]!).includes('2/5'));
    assert.match(
      textOf(button[2]!),
      locale === 'en' ? /Group outline/ : /محتوى المجموعة/,
    );
    assert.match(button[2]!, /<svg\b/);
    // The plain title shown from 1121px up.
    assert.ok(classAt(block, 'lesson-outline-heading') >= 0);
    // Only one button in the outline: rows are links.
    assert.equal((block.match(/<button\b/g) ?? []).length, 1);
  }
});

// Player (AC 6-9)

test('AC6 and AC9: the player card has a source strip, the region and a footer with the official links', () => {
  for (const [locale, chip, watch, source, hint] of [
    [
      'en',
      'Official YouTube player',
      'Watch on YouTube',
      'Open the lesson on elzero.org',
      '(opens in a new tab)',
    ],
    [
      'ar',
      'مشغل YouTube الرسمي',
      'شاهد على YouTube',
      'افتح الدرس على elzero.org',
      '(يفتح في تبويب جديد)',
    ],
  ] as const) {
    const card = player(render(ok(), { locale }));
    const chipAt = card.indexOf(`>${chip}<`);
    const regionAt = card.indexOf('role="region"');
    const watchAt = card.indexOf('href="https://www.youtube.com/watch?');
    const sourceAt = card.indexOf('href="https://elzero.org/html-2"');
    assert.ok(chipAt >= 0, `${locale} chip`);
    assert.ok(regionAt > chipAt, `${locale} region after the head strip`);
    assert.ok(watchAt > regionAt && sourceAt > watchAt, `${locale} footer`);
    assert.match(card, /<bdi\b[^>]*>Elzero Web School<\/bdi>/);
    const region = card.match(/<\w+\b[^>]*role="region"[^>]*>/)?.[0] ?? '';
    assert.match(region, new RegExp(`aria-label="${chip}"`));
    assert.ok(classAt(card, 'lesson-player-head') >= 0);
    assert.ok(classAt(card, 'lesson-player-foot') > regionAt);
    const found = links(card);
    assert.deepEqual(
      found.map((entry) => entry.href),
      [
        'https://www.youtube.com/watch?list=PLabcdefghij&index=2',
        'https://elzero.org/html-2',
      ],
    );
    for (const [entry, label] of [
      [found[0]!, watch],
      [found[1]!, source],
    ] as const) {
      assert.match(entry.attrs, /target="_blank"/);
      assert.match(entry.attrs, /rel="noopener noreferrer"/);
      assert.equal(entry.text, `${label} ${hint}`);
      assert.match(entry.inner, /<svg\b/);
    }
    // No drawn controls or invented playback data.
    assert.doesNotMatch(textOf(card), /\b\d{1,2}:\d{2}\b|1080p|\bCC\b/);
    assert.doesNotMatch(card, /<button\b/);
    assert.doesNotMatch(card, glyphs);
  }
});

test('AC8: with no video the card shows the fallback with the elzero link only, and no footer strip', () => {
  const html = render(ok(lesson({ video: false })));
  const card = player(html);
  assert.doesNotMatch(html, /youtube\.com/);
  assert.doesNotMatch(card, /role="region"/);
  assert.ok(classAt(card, 'lesson-unavailable') >= 0);
  assert.match(card, /<h2\b[^>]*>Video unavailable here<\/h2>/);
  assert.match(card, /<svg\b/);
  assert.equal(classAt(card, 'lesson-player-foot'), -1);
  const found = links(card);
  assert.equal(found.length, 1);
  assert.equal(found[0]!.href, 'https://elzero.org/html-2');
  assert.match(found[0]!.text, /^Open the lesson on elzero\.org/);
  // The official link appears once on the page.
  assert.equal(
    (html.match(/href="https:\/\/elzero\.org\/html-2"/g) ?? []).length,
    1,
  );
  assert.doesNotMatch(textOf(html), /No official link/);

  const ar = player(render(ok(lesson({ video: false })), { locale: 'ar' }));
  assert.match(ar, /<h2\b[^>]*>الفيديو غير متاح هنا<\/h2>/);
});

test('AC8: with neither link the fallback says so in both languages', () => {
  for (const [locale, line] of [
    ['en', 'No official link is available for this lesson yet'],
    ['ar', 'لا يوجد رابط رسمي لهذا الدرس بعد'],
  ] as const) {
    const card = player(
      render(ok(lesson({ video: false, source: false })), { locale }),
    );
    assert.equal(links(card).length, 0, locale);
    assert.ok(textOf(card).includes(line), locale);
  }
});

test('AC8 (round 2): the fallback body names only the links that are shown', () => {
  // Neither link: no sentence about official links, in both languages.
  for (const [locale, mention] of [
    ['en', /official link/i],
    ['ar', /الرابط الرسمي|الروابط الرسمية/],
  ] as const) {
    const body = textOf(
      player(render(ok(lesson({ video: false, source: false })), { locale })),
    );
    const withoutNoLink = body
      .replace('No official link is available for this lesson yet', '')
      .replace('لا يوجد رابط رسمي لهذا الدرس بعد', '');
    assert.doesNotMatch(withoutNoLink, mention, locale);
  }
  // No video: it says the lesson has no video, not that a fault happened,
  // and points to the one link that is shown.
  const none = textOf(player(render(ok(lesson({ video: false })))));
  assert.ok(none.includes('This lesson has no video to show on this page.'));
  assert.doesNotMatch(none, /right now/);
  assert.ok(
    none.includes('Use the official link to read the lesson, then come back.'),
  );
  const noneAr = textOf(
    player(render(ok(lesson({ video: false })), { locale: 'ar' })),
  );
  assert.ok(noneAr.includes('لا يوجد فيديو لهذا الدرس لعرضه في هذه الصفحة.'));
  assert.ok(
    noneAr.includes('استخدم الرابط الرسمي لقراءة الدرس ثم عد إلى هنا.'),
  );
});

test('AC8 (round 3): offline, only a lesson with a video is told the video will return', () => {
  // With a video (the player failed or is offline): the connection line and
  // the promise that the video returns, in both languages.
  assert.equal(
    offlineLine('en', true),
    'Your connection is lost. The video will return once you are back online.',
  );
  assert.equal(
    offlineLine('ar', true),
    'انقطع الاتصال بالإنترنت. سيعود الفيديو عند عودة الاتصال.',
  );
  // With no video: only the connection line, never a video that returns.
  assert.equal(offlineLine('en', false), 'Your connection is lost.');
  assert.equal(offlineLine('ar', false), 'انقطع الاتصال بالإنترنت.');
  assert.doesNotMatch(offlineLine('en', false), /video/i);
  assert.doesNotMatch(offlineLine('ar', false), /الفيديو/);
  // Online (the first render): no offline line at all, with or without a
  // video, in both languages.
  for (const locale of ['en', 'ar'] as const) {
    for (const video of [true, false]) {
      const body = textOf(player(render(ok(lesson({ video })), { locale })));
      assert.ok(
        !body.includes(offlineLine(locale, true)),
        `${locale} ${video}`,
      );
      assert.ok(
        !body.includes(offlineLine(locale, false)),
        `${locale} ${video}`,
      );
    }
  }
});

// Action card (AC 10-11)

test('AC10-11: the action card has Review later, then Previous and Next, then the 0 XP line, and no official links', () => {
  for (const [locale, review, previous, next, xp] of [
    [
      'en',
      'Review later',
      'Previous',
      'Next',
      'Watching the video earns 0 XP and does not count as progress; XP and verification come from assignments.',
    ],
    [
      'ar',
      'مراجعة لاحقًا',
      'السابق',
      'التالي',
      'مشاهدة الفيديو لا تمنحك أي نقاط XP ولا تُحتسب كتقدّم؛ النقاط والتحقق يأتيان من التكليفات.',
    ],
  ] as const) {
    const card = actions(render(ok(), { locale }));
    assert.match(card, /role="group"/);
    const text = textOf(card);
    const at = [review, previous, next].map((label) => text.indexOf(label));
    assert.ok(
      at[0]! >= 0 && at[0]! < at[1]! && at[1]! < at[2]!,
      `${locale} order`,
    );
    const toggle = card.match(/<button\b([^>]*)>([\s\S]*?)<\/button>/);
    assert.ok(toggle);
    assert.match(toggle[1]!, /aria-pressed="false"/);
    assert.equal(textOf(toggle[2]!), review);
    assert.match(toggle[2]!, /<svg\b/);
    const prev = links(card).find(
      (entry) => entry.href === '/learn/html.lesson-01',
    );
    assert.ok(prev, `${locale} previous link`);
    assert.equal(prev.text, previous);
    assert.match(prev.inner, /<svg\b[^>]*class="[^"]*flip-rtl/);
    const nextLink = links(card).find(
      (entry) => entry.href === '/learn/html.lesson-03',
    );
    assert.ok(nextLink, `${locale} next link`);
    assert.equal(nextLink.text, next);
    assert.match(nextLink.inner, /<svg\b[^>]*class="[^"]*flip-rtl/);
    const xpLine = card.match(xpLinePattern);
    assert.ok(xpLine, 'no .lesson-xp');
    assert.equal(textOf(xpLine[1]!), xp);
    assert.match(xpLine[1]!, /<svg\b/);
    assert.doesNotMatch(card, /youtube\.com|elzero\.org/);
  }
});

test('AC10: at the course edges Previous or Next is a disabled span', () => {
  const first = actions(render(ok(lesson({ current: 1 }))));
  assert.match(first, /<span\b[^>]*aria-disabled="true"[^>]*>[\s\S]*?Previous/);
  const last = actions(render(ok(lesson({ current: 8 })), { group: null }));
  assert.match(last, /<span\b[^>]*aria-disabled="true"[^>]*>[\s\S]*?Next/);
  assert.equal(
    links(last).filter((entry) => entry.href.startsWith('/learn/')).length,
    1,
  );
});

test('AC10 and 81b: no completion control, progress figure or extra XP anywhere in the workspace', () => {
  for (const locale of ['en', 'ar'] as const)
    for (const data of [lesson(), lesson({ video: false })]) {
      const html = render(ok(data), { locale });
      const text = textOf(withoutHrefs(html));
      assert.doesNotMatch(
        text,
        /Mark lesson complete|Marked complete|إعلان إكمال|self-reported/i,
      );
      assert.doesNotMatch(text, /%/);
      assert.doesNotMatch(html, /<progress\b|role="progressbar"|<meter\b/);
      const rest = textOf(html.replace(xpLinePattern, ''));
      assert.doesNotMatch(rest, /XP/, `${locale}: XP outside the 0 XP notice`);
      assert.doesNotMatch(
        text,
        /Saved to Cloud|محفوظ سحابيًا|Simulate|محاكاة|v1\.2|14:22/,
      );
    }
});

// Notes (AC 12, 18)

test('AC12: the notes head has the icon, the h2 and the status chip; the editor follows it in both languages', () => {
  for (const [locale, title, label, review, saved] of [
    [
      'en',
      'Private notes',
      'Your notes for this lesson',
      'Review later',
      'Saved',
    ],
    [
      'ar',
      'ملاحظاتك الخاصة',
      'ملاحظاتك على هذا الدرس',
      'مراجعة لاحقًا',
      'تم الحفظ',
    ],
  ] as const) {
    for (const reviewLater of [false, true]) {
      const html = render(ok(), { note: savedNote(reviewLater), locale });
      const card = notes(html);
      const section = card.match(
        new RegExp(
          `<section\\b[^>]*${classPattern('lesson-notes')}[^>]*aria-labelledby="([^"]+)"`,
        ),
      );
      assert.ok(section, locale);
      const heading = card.match(/<h2 id="([^"]+)">([^<]+)<\/h2>/);
      assert.ok(heading, locale);
      assert.equal(section[1], heading[1]);
      assert.equal(heading[2], title);
      const head = part(card, 'lesson-notes-head', 'lesson-notes-hint');
      assert.match(head, /<svg\b/);
      assert.ok(
        head.indexOf('<svg') < head.indexOf('<h2'),
        'icon before the title',
      );
      assert.match(
        head,
        new RegExp(`role="status" data-status="saved">.*<span>${saved}</span>`),
      );
      assert.ok(head.indexOf('role="status"') > head.indexOf('<h2'));
      assert.ok(card.indexOf('role="status"') < card.indexOf('<textarea'));
      const field = card.match(
        /<label for="([^"]+)">([^<]+)<\/label><textarea id="([^"]+)"[^>]*dir="auto"/,
      );
      assert.ok(field, locale);
      assert.equal(field[1], field[3]);
      assert.equal(field[2], label);
      assert.match(card, />My saved note<\/textarea>/);
      const button = html.match(
        /<button\b[^>]*class="[^"]*lesson-review-later[^"]*"[^>]*>/,
      )?.[0];
      assert.ok(button, locale);
      assert.match(button, new RegExp(`aria-pressed="${reviewLater}"`));
      assert.doesNotMatch(button, /disabled/);
      assert.match(html, new RegExp(`${review}</button>`));
      assert.doesNotMatch(html, /IC\(|\{\{|\$\{/);
      assert.doesNotMatch(html, glyphs);
      assert.doesNotMatch(card, /<button\b/, 'no demo buttons while saved');
    }
  }
});

test('AC18: a note that failed to load keeps Retry and no editor inside the new card, and the toggle is disabled', () => {
  for (const error of ['unavailable', 'failed', 'unauthenticated'] as const) {
    const html = render(ok(), { note: { status: error } });
    const card = notes(html);
    assert.doesNotMatch(card, /<textarea/);
    const head = part(card, 'lesson-notes-head', 'lesson-notes-hint');
    assert.match(
      head,
      /role="status" data-status="failed">.*could not be loaded/,
    );
    assert.match(card, /Retry<\/button>/);
    const button = html.match(
      /<button\b[^>]*class="[^"]*lesson-review-later[^"]*"[^>]*>/,
    )?.[0];
    assert.ok(button);
    assert.match(button, /aria-pressed="false"/);
    assert.match(button, /disabled=""/);
  }
});

// Focus mode (AC 13)

test('AC13: the Focus toggle is an outlined pill in the header, off by default, with its icon', () => {
  for (const [locale, label] of [
    ['en', 'Focus mode'],
    ['ar', 'وضع التركيز'],
  ] as const) {
    const html = render(ok(), { locale });
    const head = header(html);
    const toggle = [
      ...head.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g),
    ].find((match) => hasClass(match[1]!, 'lesson-focus-toggle'));
    assert.ok(toggle, `${locale} focus toggle`);
    assert.match(toggle[1]!, /type="button"/);
    assert.match(toggle[1]!, /aria-pressed="false"/);
    assert.equal(textOf(toggle[2]!), label);
    assert.match(toggle[2]!, /<svg\b/);
    // The fixed exit button exists only while focus mode is on.
    assert.doesNotMatch(html, /lesson-exit-focus/);
    assert.equal(
      (html.match(/aria-pressed=/g) ?? []).length,
      2,
      'focus and review later',
    );
  }
});

// Layout (AC 14)

test('AC14: DOM order is header, outline, player, actions, notes', () => {
  const html = render(ok());
  const order = [
    'lesson-page',
    'lesson-header',
    'lesson-grid',
    'lesson-outline',
    'lesson-player',
    'lesson-actions',
    'lesson-notes',
  ].map((name) => classAt(html, name));
  assert.ok(order[0]! >= 0);
  for (let i = 1; i < order.length; i += 1)
    assert.ok(order[i]! > order[i - 1]!, `step ${i}`);
});

// States (AC 16)

test('AC16: error results render in the lesson layout with a breadcrumb, an h1 and a status card', () => {
  const cases = [
    ['unauthenticated', 'Sign in to view this lesson.', ['/roadmap', '/login']],
    ['notFound', 'This lesson was not found.', ['/roadmap', '/roadmap']],
    [
      'locked',
      'Complete the earlier stages first to open this lesson.',
      ['/roadmap', '/roadmap'],
    ],
    ['unavailable', 'The lesson service is unavailable.', ['/roadmap']],
    ['failed', 'The lesson could not be loaded.', ['/roadmap']],
  ] as const;
  for (const [error, message, hrefs] of cases) {
    const html = render({ ok: false, error });
    assert.ok(classAt(html, 'lesson-page') >= 0, error);
    assert.ok(classAt(html, 'lesson-header') >= 0, error);
    const nav = breadcrumb(html);
    assert.deepEqual(
      links(nav.body).map((entry) => [entry.href, entry.text]),
      [['/roadmap', 'Roadmap']],
      error,
    );
    assert.equal(textOf(h1(html).body), 'Lesson', error);
    assert.doesNotMatch(html, /aria-pressed/);
    assert.doesNotMatch(html, /lesson-focus-toggle|lesson-grid/);
    const status = html.match(
      /<(\w+)\b[^>]*role="status"[^>]*>([\s\S]*?)<\/\1>/,
    );
    assert.ok(status, error);
    assert.equal(textOf(status[2]!), message, error);
    assert.match(html, /<svg\b/);
    assert.deepEqual(
      links(html).map((entry) => entry.href),
      [...hrefs],
      error,
    );
  }
  const ar = render({ ok: false, error: 'notFound' }, { locale: 'ar' });
  assert.equal(textOf(h1(ar).body), 'الدرس');
  assert.equal(links(breadcrumb(ar).body)[0]!.text, 'المسار');
});

// Text and isolation (AC 21)

test('AC21: no template leftovers, glyph icons or emoji in either language, and every icon is decorative', () => {
  for (const locale of ['en', 'ar'] as const)
    for (const data of [
      lesson(),
      lesson({ video: false }),
      lesson({ video: false, source: false }),
    ])
      for (const g of [group(), null]) {
        const html = render(ok(data), { locale, group: g });
        assert.doesNotMatch(html, /IC\(|\{\{|\$\{/);
        assert.doesNotMatch(textOf(html), glyphs);
        for (const svg of html.match(/<svg\b[^>]*>/g) ?? [])
          assert.match(svg, /aria-hidden="true"/);
      }
});
