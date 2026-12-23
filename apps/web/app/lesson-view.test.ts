import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement, type FC, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { idempotencyKeySchema } from '@elzero/shared';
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
  assignments: [1, 2, 3, 4].map((n) => ({
    key: `html.assignment-0${n}`,
    titleEn: `Assignment ${n}`,
    titleAr: null,
  })),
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
    assignments: [],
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

test('AC4 (#41): the Assignments pill opens the first assignment on our site, a small link opens Elzero in a new tab, and the lesson-groups link is always there', () => {
  const html = render(ok());
  const block = outline(html);
  const pill = links(block).find(
    (entry) => entry.href === '/assignments/html.assignment-01',
  );
  assert.ok(pill, 'no Assignments link');
  assert.doesNotMatch(pill.attrs, /target=/);
  assert.equal(pill.text, `Assignments ${range(1, 5)} (4 assignments)`);
  assert.doesNotMatch(pill.inner, /visually-hidden/);
  assert.equal((pill.inner.match(/<svg\b/g) ?? []).length, 1, 'code icon');
  assert.match(pill.inner, new RegExp(`dir="ltr"[^>]*>${range(1, 5)}<`));
  const external = links(block).find((entry) =>
    entry.href.startsWith('https://elzero.org/courses/html/assignments/'),
  );
  assert.ok(external, 'no Elzero link');
  assert.match(external.attrs, /target="_blank"/);
  assert.match(external.attrs, /rel="noopener noreferrer"/);
  assert.equal(external.text, 'on Elzero Web School (opens Elzero Web School)');
  assert.match(
    external.inner,
    /class="visually-hidden">\s*\(opens Elzero Web School\)</,
  );
  const groups = links(block).find((entry) => entry.href === '/roadmap/html');
  assert.ok(groups, 'no lesson-groups link');
  assert.equal(groups.text, 'HTML lesson groups');
  assert.match(groups.inner, /<bdi\b[^>]*>HTML<\/bdi>/);
  // They stay outside the collapsible list.
  assert.doesNotMatch(
    list(html).body,
    /elzero\.org|href="\/roadmap|href="\/assignments/,
  );

  const ar = links(outline(render(ok(), { locale: 'ar' })));
  const arPill = ar.find(
    (entry) => entry.href === '/assignments/html.assignment-01',
  );
  assert.ok(arPill);
  assert.equal(arPill.text, `تكليفات الدروس ${range(1, 5)} (4 تكليفات)`);
  assert.equal(
    ar.find((entry) => entry.href.startsWith('https://elzero.org/'))?.text,
    'على موقع أكاديمية الزيرو (يفتح موقع أكاديمية الزيرو)',
  );
  assert.equal(
    ar.find((entry) => entry.href === '/roadmap/html')?.text,
    'مجموعات دروس HTML',
  );
});

test('AC4: no Assignments pill with zero listed assignments; the fallback still links the lesson groups', () => {
  const uncovered = group({
    key: 'html.lessons-01-05',
    titleEn: null,
    titleAr: null,
    assignmentCount: 0,
    assignmentsUrl: null,
    assignments: [],
  });
  const zero = group({ assignmentCount: 0, assignments: [] });
  for (const g of [uncovered, zero, null]) {
    const block = outline(render(ok(), { group: g }));
    assert.doesNotMatch(block, /elzero\.org|href="\/assignments/);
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
      "Watching the video doesn't count as progress and earns 0 XP. Marking the lesson complete is a self-report: it counts in your progress, earns 0 XP, isn't verification and can't be undone for now. XP and verification come from assignments.",
    ],
    [
      'ar',
      'مراجعة لاحقًا',
      'السابق',
      'التالي',
      'مشاهدة الفيديو لا تُحتسب كتقدّم ولا تمنح XP. إعلان إكمال الدرس إقرار ذاتي: يُحتسب في تقدّمك، يمنح 0 XP، ولا يُعد تحققًا، ولا يمكن التراجع عنه حاليًا. النقاط والتحقق يأتيان من التكليفات.',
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
    const toggle = [
      ...card.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g),
    ].find((match) => hasClass(match[1]!, 'lesson-review-later'));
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

// --- #81b Part B: the "mark lesson complete" button and outline done marks ---
// Spec: .abdy/jobs/81b/spec.md (Part B). Contract beyond the spec text, in
// .abdy/jobs/81b/tests-b.md:
// - LessonView's `actions` prop takes `complete` beside save and reload (the
//   markLessonComplete server action). The older helpers above pass only save
//   and reload, so the view must accept actions without `complete`.
// - lesson-view.tsx also exports:
//   createCompletion({ lessonKey, done, complete, onChange?, account? }) →
//     { press(), get(), sync() }: the click logic, kept out of React so it
//     runs without a DOM (account and sync: #187, see the fix187 section).
//     press() calls complete(lessonKey, attempt) at most once at a time;
//     get() is the current state, which the tests only pass back to the two
//     components below; onChange(state) runs on every change.
//   CompletionButton({ locale, state, onPress, describedBy }): the one
//     <button class="lesson-button lesson-complete" data-status="idle |
//     saving | done"> and, next to it, its visually hidden role="status"
//     announcement.
//   CompletionMessage({ locale, state }): the role="status" container with
//     class lesson-complete-message that holds the error message (empty when
//     there is none). It sits under the action row.

const selfReport = {
  status: 'completed',
  evidenceSource: 'self_report',
  verificationStatus: 'unverified',
  completedAt: '2026-12-20T10:00:00.000Z',
} as const;
/** A lesson read with the 81b fields: the caller's completion and done rows. */
const tracked = (
  options: NonNullable<Parameters<typeof lesson>[0]> & {
    done?: boolean;
    completed?: number[];
  } = {},
): Data => {
  const base = lesson(options);
  const completed = new Set(options.completed ?? []);
  return {
    ...base,
    lesson: { ...base.lesson, completion: options.done ? selfReport : null },
    outline: base.outline.map((entry) => ({
      ...entry,
      completed: completed.has(entry.number),
    })),
  };
};
type CompleteOutcome =
  { ok: true; completedAt: string } | { ok: false; error: string };
type CompleteAction = (
  lessonKey: unknown,
  attempt: unknown,
) => Promise<CompleteOutcome>;
const neverCalled = {
  count: 0,
  complete: (async () => {
    neverCalled.count += 1;
    return { ok: false, error: 'failed' };
  }) as CompleteAction,
};
/** Renders the workspace with all three actions, as page.tsx passes them. */
const renderB = (
  result: Props['result'],
  options: {
    locale?: Props['locale'];
    group?: Group | null;
    complete?: CompleteAction;
  } = {},
) => {
  const props = {
    locale: options.locale ?? 'en',
    result,
    note: savedNote(false),
    scope: 'user-a',
    actions: {
      save: async () => ({ status: 'failed' as const }),
      reload: async () => ({ status: 'failed' as const }),
      complete: options.complete ?? neverCalled.complete,
    },
    group: options.group === undefined ? group() : options.group,
  } as Props;
  return clean(renderToStaticMarkup(createElement(LessonView, props)));
};
const copyB = {
  en: {
    idle: 'Mark lesson complete (0 XP)',
    saving: 'Recording…',
    done: 'Marked complete (self-reported)',
    announce: 'Marked complete (self-reported)',
    suffix: '(marked complete)',
    info: "Watching the video doesn't count as progress and earns 0 XP. Marking the lesson complete is a self-report: it counts in your progress, earns 0 XP, isn't verification and can't be undone for now. XP and verification come from assignments.",
    oldInfo:
      'Watching the video earns 0 XP and does not count as progress; XP and verification come from assignments.',
    review: 'Review later',
  },
  ar: {
    idle: 'إعلان إكمال الدرس (0 XP)',
    saving: 'جارٍ التسجيل…',
    done: 'مُعلن كمكتمل (إقرار ذاتي)',
    announce: 'تم تسجيل الإكمال (إقرار ذاتي)',
    suffix: '(مُعلن كمكتمل)',
    info: 'مشاهدة الفيديو لا تُحتسب كتقدّم ولا تمنح XP. إعلان إكمال الدرس إقرار ذاتي: يُحتسب في تقدّمك، يمنح 0 XP، ولا يُعد تحققًا، ولا يمكن التراجع عنه حاليًا. النقاط والتحقق يأتيان من التكليفات.',
    oldInfo:
      'مشاهدة الفيديو لا تمنحك أي نقاط XP ولا تُحتسب كتقدّم؛ النقاط والتحقق يأتيان من التكليفات.',
    review: 'مراجعة لاحقًا',
  },
} as const;

/** The whole element that starts at `start` (the index of its "<"). */
const outerAt = (html: string, start: number) => {
  const tag = /^<(\w+)/.exec(html.slice(start))?.[1];
  assert.ok(tag, `no tag at ${start}`);
  const re = new RegExp(`<${tag}\\b[^>]*>|</${tag}>`, 'g');
  re.lastIndex = start;
  let depth = 0;
  for (let match = re.exec(html); match; match = re.exec(html)) {
    depth += match[0].startsWith('</') ? -1 : 1;
    if (depth === 0) return html.slice(start, re.lastIndex);
  }
  return html.slice(start);
};
/** The whole element carrying class `name` (the first one after `from`). */
const elementWith = (html: string, name: string, from = 0) => {
  const at = classAt(html, name, from);
  assert.ok(at >= 0, `no .${name}`);
  return outerAt(html, html.lastIndexOf('<', at));
};
/** Every completion button in the markup: its attributes and its content. */
const completionButtons = (html: string) =>
  [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)]
    .filter((match) => hasClass(match[1]!, 'lesson-complete'))
    .map((match) => ({ attrs: match[1]!, inner: match[2]! }));
const onlyButton = (html: string) => {
  const found = completionButtons(html);
  assert.equal(found.length, 1, 'exactly one completion button');
  return found[0]!;
};
const statusRegions = (html: string) =>
  [...html.matchAll(/role="status"/g)].map((match) => {
    const outer = outerAt(html, html.lastIndexOf('<', match.index!));
    const open = outer.match(/^<\w+\b([^>]*)>/)!;
    const inner = outer.slice(open[0].length, outer.lastIndexOf('</'));
    return { attrs: open[1]!, inner, text: textOf(inner) };
  });

test('AC26 (rewrites the 81a "no completion" test): no progress figure, and XP only in the info line and the button\'s (0 XP)', () => {
  for (const locale of ['en', 'ar'] as const)
    for (const data of [
      tracked(),
      tracked({ video: false }),
      tracked({ done: true, completed: [2] }),
      tracked({ completed: [1, 3] }),
    ]) {
      const html = renderB(ok(data), { locale });
      const text = textOf(withoutHrefs(html));
      // The control exists now, in its not-done or done wording.
      assert.ok(
        text.includes(
          data.lesson.completion ? copyB[locale].done : copyB[locale].idle,
        ),
        `${locale}: completion control`,
      );
      assert.doesNotMatch(text, /%/);
      assert.doesNotMatch(html, /<progress\b|role="progressbar"|<meter\b/);
      const rest = textOf(
        html
          .replace(xpLinePattern, '')
          .replace(
            /<button\b[^>]*class="[^"]*\blesson-complete\b[^"]*"[^>]*>[\s\S]*?<\/button>/,
            '',
          ),
      );
      assert.doesNotMatch(rest, /XP/, `${locale}: XP elsewhere`);
      // The button's only XP is "(0 XP)".
      const label = textOf(onlyButton(html).inner);
      assert.equal(
        label.match(/XP/g)?.length ?? 0,
        label.includes('(0 XP)') ? 1 : 0,
      );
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

// --- #81b Part B (continued): button, states, outline marks -------------------

type Mod = Record<string, unknown>;
type Component = (props: Record<string, unknown>) => ReactNode;
type Controller = {
  press(): Promise<void>;
  get(): unknown;
  sync?(input: { done: boolean; account?: string | null }): void;
};
type CreateCompletion = (options: {
  lessonKey: string;
  done: boolean;
  complete: CompleteAction;
  onChange?: (state: unknown) => void;
  account?: string | null;
}) => Controller;
// The new exports are read lazily, so each test fails alone until they exist.
async function viewExport<T>(name: string): Promise<T> {
  const mod = (await import('./learn/[lesson]/lesson-view')) as unknown as Mod;
  assert.equal(typeof mod[name], 'function', `lesson-view exports ${name}`);
  return mod[name] as T;
}
const parts = async () => ({
  create: await viewExport<CreateCompletion>('createCompletion'),
  Button: await viewExport<Component>('CompletionButton'),
  Message: await viewExport<Component>('CompletionMessage'),
});
const renderPart = (part: Component, props: Record<string, unknown>): string =>
  clean(
    renderToStaticMarkup(
      createElement(part as FC<Record<string, unknown>>, props),
    ),
  );
const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};
/** A complete() stub that answers from a list and records its calls. */
const scripted = (answers: (CompleteOutcome | Error)[]) => {
  const calls: [unknown, unknown][] = [];
  const complete: CompleteAction = async (lessonKey, attempt) => {
    calls.push([lessonKey, attempt]);
    const answer = answers[Math.min(calls.length, answers.length) - 1]!;
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return { calls, complete };
};
const success: CompleteOutcome = {
  ok: true,
  completedAt: '2026-12-22T12:00:00.000Z',
};
const failure = (error: string): CompleteOutcome => ({ ok: false, error });
const LESSON = 'html.lesson-02';

/** The rendered button and message for a controller's current state. */
const show = async (controller: Controller, locale: 'en' | 'ar' = 'en') => {
  const { Button, Message } = await parts();
  const button = renderPart(Button, {
    locale,
    state: controller.get(),
    onPress: () => undefined,
    describedBy: 'lesson-info',
  });
  const message = renderPart(Message, { locale, state: controller.get() });
  return { button, message, only: onlyButton(button) };
};
const assertIdle = (
  shown: { only: { attrs: string; inner: string } },
  locale: 'en' | 'ar',
) => {
  assert.equal(textOf(shown.only.inner), copyB[locale].idle, locale);
  assert.match(shown.only.attrs, /data-status="idle"/);
  assert.doesNotMatch(shown.only.attrs, /aria-busy="true"/);
  assert.doesNotMatch(shown.only.attrs, /aria-disabled="true"/);
};

// Placement and markup (AC 15, 25)

test('AC15: the action row holds the completion button first, then Review later, then Previous and Next', () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = renderB(ok(tracked()), { locale });
    const card = actions(html);
    const row = elementWith(card, 'lesson-actions-row');
    const button = row.search(
      /<button\b[^>]*class="[^"]*\blesson-complete\b[^"]*"/,
    );
    const review = row.search(
      /<button\b[^>]*class="[^"]*\blesson-review-later\b[^"]*"/,
    );
    const nav = classAt(row, 'lesson-actions-nav');
    assert.ok(button >= 0, `${locale}: the completion button is in row 1`);
    assert.ok(button < review && review < nav, `${locale}: DOM order`);
    // Exactly one completion control on the page, a real button.
    const only = onlyButton(html);
    assert.match(only.attrs, /type="button"/);
    assert.ok(hasClass(only.attrs, 'lesson-button'), 'a lesson pill');
    assert.match(only.attrs, /data-status="idle"/);
    assert.doesNotMatch(only.attrs, /aria-pressed/);
    assert.doesNotMatch(only.attrs, /\bdisabled=""/);
    assert.doesNotMatch(only.attrs, /aria-(busy|disabled)="true"/);
    // The label is the text; the icon is a decorative SVG, never a glyph.
    assert.equal(textOf(only.inner), copyB[locale].idle);
    assert.match(only.inner, /<svg\b[^>]*aria-hidden="true"/);
    assert.doesNotMatch(only.inner, glyphs);
    assert.doesNotMatch(only.inner, /[○✓]/u);
  }
});

test('AC15 and AC19: the button is described by the info line', () => {
  for (const locale of ['en', 'ar'] as const)
    for (const done of [false, true]) {
      const html = renderB(ok(tracked({ done })), { locale });
      const only = onlyButton(html);
      const described = only.attrs.match(/aria-describedby="([^"]+)"/)?.[1];
      assert.ok(described, `${locale} ${done}: aria-describedby`);
      const line = html.match(xpLinePattern)?.[0];
      assert.ok(line, 'no .lesson-xp');
      assert.match(line, new RegExp(`\\bid="${described}"`));
    }
});

test('AC25: "0 XP" is isolated left-to-right and the parenthesised part does not wrap', () => {
  const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');
  for (const locale of ['en', 'ar'] as const) {
    const only = onlyButton(renderB(ok(tracked()), { locale }));
    const kept = only.inner.match(
      /<(\w+)\b([^>]*)>\(<bdi dir="ltr">0 XP<\/bdi>\)<\/\1>/,
    );
    assert.ok(kept, `${locale}: "(0 XP)" in one element with an LTR bdi`);
    const name = kept[2]!.match(/class="([^"\s]+)/)?.[1];
    assert.ok(name, `${locale}: the "(0 XP)" element has a class`);
    const nowrap = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].some(
      ([, selector, body]) =>
        selector!
          .split(',')
          .some((one) =>
            new RegExp(`\\.${name}(?![\\w-])[^\\s>+~]*\\s*$`).test(one.trim()),
          ) && /white-space:\s*nowrap/.test(body!),
    );
    assert.ok(nowrap, `.${name} keeps white-space: nowrap`);
  }
});

// Initial state, info line and live regions (AC 16, 19, 20)

test('AC16: a lesson the learner already marked renders the done state on first paint', () => {
  for (const locale of ['en', 'ar'] as const) {
    const idle = onlyButton(renderB(ok(tracked()), { locale }));
    const done = onlyButton(
      renderB(ok(tracked({ done: true, completed: [2] })), { locale }),
    );
    assert.equal(textOf(done.inner), copyB[locale].done);
    assert.match(done.attrs, /data-status="done"/);
    assert.match(done.attrs, /aria-disabled="true"/);
    assert.match(done.attrs, /type="button"/);
    assert.doesNotMatch(done.attrs, /aria-busy="true"/);
    // aria-disabled, not disabled, so focus is never lost.
    assert.doesNotMatch(done.attrs, /\bdisabled=""/);
    assert.doesNotMatch(done.inner, /XP/);
    // The filled check replaces the outline one.
    const svg = (inner: string) => inner.match(/<svg\b[\s\S]*?<\/svg>/)?.[0];
    assert.ok(svg(done.inner), 'done icon');
    assert.match(svg(done.inner)!, /aria-hidden="true"/);
    assert.notEqual(svg(done.inner), svg(idle.inner), 'another icon when done');
    assert.doesNotMatch(done.inner, glyphs);
  }
});

test('AC19: the info line says how a self-report counts, in both languages, with its icon', () => {
  for (const locale of ['en', 'ar'] as const)
    for (const done of [false, true]) {
      const html = renderB(ok(tracked({ done })), { locale });
      const line = actions(html).match(xpLinePattern);
      assert.ok(line, 'no .lesson-xp');
      assert.equal(textOf(line[1]!), copyB[locale].info, `${locale} ${done}`);
      assert.match(line[1]!, /<svg\b[^>]*aria-hidden="true"/);
      assert.ok(!textOf(html).includes(copyB[locale].oldInfo), 'old line gone');
    }
});

test('AC18 and AC20: the announcement and the message regions exist on first paint and are empty', () => {
  for (const locale of ['en', 'ar'] as const)
    for (const done of [false, true]) {
      const card = actions(renderB(ok(tracked({ done })), { locale }));
      const row = elementWith(card, 'lesson-actions-row');
      // The hidden announcement next to the button.
      const announce = statusRegions(row).filter((region) =>
        hasClass(region.attrs, 'visually-hidden'),
      );
      assert.equal(announce.length, 1, `${locale} ${done}: one announcement`);
      assert.equal(announce[0]!.text, '', 'nothing announced on load');
      // The message container under row 1, before the info line.
      const message = elementWith(card, 'lesson-complete-message');
      assert.match(message, /role="status"/);
      assert.equal(
        textOf(message),
        '',
        `${locale} ${done}: no message on load`,
      );
      const at = card.indexOf(message);
      assert.ok(at > card.indexOf(row), 'under row 1');
      assert.ok(at < card.search(xpLinePattern), 'above the info line');
    }
});

// Saving, done and errors (AC 17, 18, 20; D6)

test('AC17 and AC20: one press saves once, shows Recording…, then the done state with an announcement', async () => {
  const { create } = await parts();
  for (const locale of ['en', 'ar'] as const) {
    const answer = deferred<CompleteOutcome>();
    const calls: [unknown, unknown][] = [];
    const changes: unknown[] = [];
    const controller = create({
      lessonKey: LESSON,
      done: false,
      complete: (lessonKey, attempt) => {
        calls.push([lessonKey, attempt]);
        return answer.promise;
      },
      onChange: (state) => changes.push(state),
    });
    assertIdle(await show(controller, locale), locale);
    const first = controller.press();
    // A double click, then Enter and Space on the busy button: still one call.
    const again = [controller.press(), controller.press(), controller.press()];
    assert.equal(calls.length, 1, 'exactly one action call');
    assert.equal(calls[0]![0], LESSON);
    assert.ok(
      idempotencyKeySchema.safeParse(calls[0]![1]).success,
      'a valid idempotency key',
    );
    const saving = await show(controller, locale);
    assert.equal(textOf(saving.only.inner), copyB[locale].saving);
    assert.match(saving.only.attrs, /data-status="saving"/);
    assert.match(saving.only.attrs, /aria-busy="true"/);
    assert.match(saving.only.attrs, /aria-disabled="true"/);
    assert.doesNotMatch(saving.only.attrs, /\bdisabled=""/);
    assert.match(saving.only.inner, /<svg\b[^>]*aria-hidden="true"/);
    assert.doesNotMatch(saving.only.inner, /spinner|lesson-spin/);
    answer.resolve(success);
    await Promise.all([first, ...again]);
    assert.equal(calls.length, 1, 'still one call once it settled');
    const done = await show(controller, locale);
    assert.equal(textOf(done.only.inner), copyB[locale].done);
    assert.match(done.only.attrs, /data-status="done"/);
    assert.match(done.only.attrs, /aria-disabled="true"/);
    assert.equal(textOf(done.message), '', 'no message after success');
    const announce = statusRegions(done.button);
    assert.equal(announce.length, 1);
    assert.ok(hasClass(announce[0]!.attrs, 'visually-hidden'));
    assert.equal(announce[0]!.text, copyB[locale].announce);
    assert.ok(changes.length >= 2, 'onChange saw saving and done');
    // Pressing a done button does nothing.
    await controller.press();
    assert.equal(calls.length, 1, 'no call once done');
  }
});

test('AC16 and AC17: a lesson that starts done never calls the action and announces nothing', async () => {
  const { create } = await parts();
  for (const locale of ['en', 'ar'] as const) {
    const stub = scripted([success]);
    const controller = create({
      lessonKey: LESSON,
      done: true,
      complete: stub.complete,
    });
    await controller.press();
    await controller.press();
    assert.equal(stub.calls.length, 0);
    const shown = await show(controller, locale);
    assert.equal(textOf(shown.only.inner), copyB[locale].done);
    assert.equal(statusRegions(shown.button)[0]?.text ?? '', '');
    assert.equal(textOf(shown.message), '');
  }
});

test('D6 and AC17: retries on one mount reuse the idempotency key; a new mount gets a new one', async () => {
  const { create } = await parts();
  const stub = scripted([
    failure('unavailable'),
    failure('failed'),
    failure('rateLimited'),
    success,
  ]);
  const controller = create({
    lessonKey: LESSON,
    done: false,
    complete: stub.complete,
  });
  for (let i = 0; i < 4; i += 1) await controller.press();
  assert.equal(stub.calls.length, 4);
  const keys = new Set(stub.calls.map(([, attempt]) => attempt));
  assert.equal(keys.size, 1, 'one key across retries');
  const other = scripted([success]);
  await create({
    lessonKey: LESSON,
    done: false,
    complete: other.complete,
  }).press();
  assert.notEqual(other.calls[0]![1], stub.calls[0]![1], 'a new mount');
});

test('AC18: after a conflict the next try uses a new idempotency key, which then stays stable', async () => {
  const { create } = await parts();
  const stub = scripted([failure('conflict'), failure('unavailable'), success]);
  const controller = create({
    lessonKey: LESSON,
    done: false,
    complete: stub.complete,
  });
  for (let i = 0; i < 3; i += 1) await controller.press();
  const [first, second, third] = stub.calls.map(([, attempt]) => attempt);
  assert.notEqual(second, first, 'a new key after the conflict');
  assert.equal(third, second, 'the new key is reused by the next retry');
  for (const key of [first, second])
    assert.ok(idempotencyKeySchema.safeParse(key).success);
});

// Round 2 (#81b Part B review): no key during render, a held width while
// saving, and the done label's parenthesis kept whole.

test('D6 (round 2): no idempotency key is made while rendering, and the page renders without crypto.randomUUID', async () => {
  const { create } = await parts();
  const crypto = globalThis.crypto;
  let made = 0;
  const stubUuid = (value: unknown) =>
    Object.defineProperty(crypto, 'randomUUID', {
      value,
      configurable: true,
      writable: true,
    });
  try {
    // Counted: neither building the controller nor rendering asks for a key.
    stubUuid(() => {
      made += 1;
      return '00000000-0000-4000-8000-000000000000';
    });
    const stub = scripted([success]);
    create({ lessonKey: LESSON, done: false, complete: stub.complete });
    for (const locale of ['en', 'ar'] as const)
      for (const data of [tracked(), tracked({ done: true })])
        renderB(ok(data), { locale, complete: stub.complete });
    assert.equal(made, 0, 'no key before the first press');
    // Missing, as on a plain http:// origin: rendering still works, and a
    // press still sends a valid key, kept for the retry.
    stubUuid(undefined);
    for (const locale of ['en', 'ar'] as const) {
      const html = renderB(ok(tracked()), { locale });
      assert.equal(textOf(onlyButton(html).inner), copyB[locale].idle);
    }
    const retry = scripted([failure('unavailable'), success]);
    const controller = create({
      lessonKey: LESSON,
      done: false,
      complete: retry.complete,
    });
    await controller.press();
    await controller.press();
    assert.equal(retry.calls.length, 2);
    const [first, second] = retry.calls.map(([, attempt]) => attempt);
    assert.ok(idempotencyKeySchema.safeParse(first).success, String(first));
    assert.equal(second, first, 'one key across retries');
  } finally {
    delete (crypto as { randomUUID?: unknown }).randomUUID;
  }
  assert.equal(typeof globalThis.crypto.randomUUID, 'function', 'restored');
});

test('AC17 (round 2): while saving the button keeps the width it had when pressed', async () => {
  const { create } = await parts();
  for (const locale of ['en', 'ar'] as const) {
    const answer = deferred<CompleteOutcome>();
    const controller = create({
      lessonKey: LESSON,
      done: false,
      complete: () => answer.promise,
    }) as unknown as Controller & { press(width?: number): Promise<void> };
    const idle = await show(controller, locale);
    assert.doesNotMatch(idle.only.attrs, /min-inline-size/, 'idle: no hold');
    const pressed = controller.press(212.4);
    const saving = await show(controller, locale);
    assert.match(saving.only.attrs, /style="min-inline-size:213px"/);
    // The accessible name is still only the saving label.
    assert.equal(textOf(saving.only.inner), copyB[locale].saving);
    answer.resolve(failure('failed'));
    await pressed;
    const back = await show(controller, locale);
    assert.doesNotMatch(back.only.attrs, /min-inline-size/, 'released');
    assertIdle(back, locale);
  }
  // The workspace passes the button's width to the controller on click.
  const code = readFileSync(
    new URL('./learn/[lesson]/lesson-view.tsx', import.meta.url),
    'utf8',
  );
  assert.match(
    code,
    /onPress\(event\.currentTarget\.getBoundingClientRect\(\)\.width\)/,
  );
  assert.match(
    code,
    /onPress=\{\(width\) => void controller\.press\(width\)\}/,
  );
});

test('AC25 (round 2): the done label keeps its parenthesis on one line in both languages', async () => {
  const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');
  for (const locale of ['en', 'ar'] as const) {
    const only = onlyButton(
      renderB(ok(tracked({ done: true, completed: [2] })), { locale }),
    );
    assert.equal(textOf(only.inner), copyB[locale].done);
    const note = copyB[locale].done.slice(copyB[locale].done.indexOf('('));
    const kept = only.inner.match(/<(\w+)\b([^>]*)>(\([^<]*\))<\/\1>/);
    assert.ok(kept, `${locale}: the parenthesis in one element`);
    assert.equal(kept[3], note);
    const name = kept[2]!.match(/class="([^"\s]+)/)?.[1];
    assert.ok(name, `${locale}: the parenthesis element has a class`);
    const nowrap = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].some(
      ([, selector, body]) =>
        selector!
          .split(',')
          .some((one) =>
            new RegExp(`\\.${name}(?![\\w-])[^\\s>+~]*\\s*$`).test(one.trim()),
          ) && /white-space:\s*nowrap/.test(body!),
    );
    assert.ok(nowrap, `.${name} keeps white-space: nowrap`);
  }
});

const errorCopy = {
  en: {
    unauthenticated:
      'Your session ended. Sign in and try again. Nothing was recorded.',
    locked: 'Complete the earlier stages first. Nothing was recorded.',
    notFound: 'This lesson was not found. Nothing was recorded.',
    rateLimited: 'Too many requests right now. Try again shortly.',
    conflict: "It couldn't be recorded. Try again.",
    unavailable: "Completion couldn't be recorded right now. Try again.",
    failed: "Completion couldn't be recorded right now. Try again.",
    invalid: "Completion couldn't be recorded right now. Try again.",
    accountChanged:
      'This page was opened under a different account. Reload it and try again. Nothing was recorded.',
  },
  ar: {
    unauthenticated: 'انتهت جلستك. سجّل الدخول ثم حاول مرة أخرى. لم يُسجَّل شيء.',
    locked: 'أكمل المراحل السابقة أولًا. لم يُسجَّل شيء.',
    notFound: 'لم يُعثر على هذا الدرس. لم يُسجَّل شيء.',
    rateLimited: 'طلبات كثيرة الآن. حاول بعد قليل.',
    conflict: 'تعذّر التسجيل. حاول مرة أخرى.',
    unavailable: 'تعذّر تسجيل الإكمال الآن. حاول مرة أخرى.',
    failed: 'تعذّر تسجيل الإكمال الآن. حاول مرة أخرى.',
    invalid: 'تعذّر تسجيل الإكمال الآن. حاول مرة أخرى.',
    accountChanged:
      'فُتحت هذه الصفحة بحساب مختلف. أعد تحميلها ثم حاول مرة أخرى. لم يُسجَّل شيء.',
  },
} as const;
const signIn = { en: 'Sign in', ar: 'تسجيل الدخول' } as const;

test('AC18: every error returns the button to not done and shows its message in the status container', async () => {
  const { create } = await parts();
  for (const locale of ['en', 'ar'] as const)
    for (const [error, message] of Object.entries(errorCopy[locale])) {
      const controller = create({
        lessonKey: LESSON,
        done: false,
        complete: scripted([failure(error)]).complete,
      });
      await controller.press();
      const shown = await show(controller, locale);
      assertIdle(shown, locale);
      const region = statusRegions(shown.message);
      assert.equal(region.length, 1, `${locale} ${error}: one status region`);
      assert.ok(hasClass(region[0]!.attrs, 'lesson-complete-message'));
      const found = links(region[0]!.inner);
      if (error === 'unauthenticated') {
        assert.equal(region[0]!.text, `${message} ${signIn[locale]}`);
        assert.deepEqual(
          found.map((entry) => [entry.href, entry.text]),
          [['/login', signIn[locale]]],
        );
      } else {
        assert.equal(region[0]!.text, message, `${locale} ${error}`);
        assert.equal(found.length, 0, `${locale} ${error}: no link`);
      }
      assert.match(region[0]!.inner, /<svg\b[^>]*aria-hidden="true"/);
      assert.doesNotMatch(region[0]!.inner, glyphs);
      // Nothing is announced as done.
      assert.ok(!textOf(shown.button).includes(copyB[locale].announce));
    }
});

test('AC18: each try replaces the message; a later success clears it', async () => {
  const { create } = await parts();
  const controller = create({
    lessonKey: LESSON,
    done: false,
    complete: scripted([failure('locked'), failure('rateLimited'), success])
      .complete,
  });
  await controller.press();
  await controller.press();
  const second = await show(controller);
  assert.equal(
    textOf(second.message),
    errorCopy.en.rateLimited,
    'only the newest message',
  );
  assert.ok(!textOf(second.message).includes(errorCopy.en.locked));
  await controller.press();
  const done = await show(controller);
  assert.equal(textOf(done.message), '');
  assert.equal(textOf(done.only.inner), copyB.en.done);
});

test('AC17 and AC18: an action that throws settles as the generic error, and the button can be pressed again', async () => {
  const { create } = await parts();
  const stub = scripted([new Error('server action failed'), success]);
  const controller = create({
    lessonKey: LESSON,
    done: false,
    complete: stub.complete,
  });
  await controller.press();
  const failed = await show(controller);
  assertIdle(failed, 'en');
  assert.equal(textOf(failed.message), errorCopy.en.failed);
  await controller.press();
  assert.equal(stub.calls.length, 2);
  assert.equal(stub.calls[1]![1], stub.calls[0]![1], 'the same key');
  assert.equal(textOf((await show(controller)).only.inner), copyB.en.done);
});

// Outline done marks (AC 21)

const svgOf = (row: string) => row.match(/<svg\b[\s\S]*?<\/svg>/g) ?? [];

test('AC21: done rows show a decorative check and a hidden suffix; other rows show nothing', () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = renderB(ok(tracked({ completed: [1, 4] })), { locale });
    const plain = renderB(ok(tracked()), { locale });
    const found = rows(html);
    assert.equal(found.length, 5);
    const play = svgOf(rows(plain)[1]!)[0];
    assert.ok(play, 'the play icon on the current row');
    found.forEach((row, index) => {
      const n = index + 1;
      const entries = links(row);
      assert.equal(entries.length, 1, `row ${n} holds one link`);
      const hidden = [
        ...row.matchAll(/<span class="visually-hidden">([\s\S]*?)<\/span>/g),
      ].map((match) => textOf(match[1]!));
      if (n === 1 || n === 4) {
        assert.equal(svgOf(row).length, 1, `${locale} row ${n}: one icon`);
        assert.match(svgOf(row)[0]!, /aria-hidden="true"/);
        assert.notEqual(svgOf(row)[0], play, 'a check, not the play icon');
        assert.deepEqual(hidden, [copyB[locale].suffix], `${locale} row ${n}`);
        assert.ok(
          entries[0]!.text.endsWith(copyB[locale].suffix),
          `${locale} row ${n}: the link names the mark`,
        );
      } else if (n === 2) {
        assert.match(row, /aria-current="page"/);
        assert.deepEqual(svgOf(row), [play], 'the current row keeps play');
        assert.deepEqual(hidden, []);
      } else {
        assert.equal(svgOf(row).length, 0, `${locale} row ${n}: no icon`);
        assert.deepEqual(hidden, [], `${locale} row ${n}: no suffix`);
        assert.ok(!textOf(row).includes(copyB[locale].suffix));
      }
      assert.doesNotMatch(row, glyphs);
    });
    // The k/N chip stays a position: no count of done lessons.
    const chip = (markup: string) =>
      elementWith(outline(markup), 'lesson-outline-chip');
    assert.equal(chip(html), chip(plain));
    assert.doesNotMatch(textOf(outline(html)), /%/);
  }
});

test('AC21: the current done row keeps aria-current and shows the check instead of the play icon', () => {
  for (const locale of ['en', 'ar'] as const) {
    const plain = rows(renderB(ok(tracked()), { locale }))[1]!;
    const html = renderB(ok(tracked({ done: true, completed: [2] })), {
      locale,
    });
    assert.equal((html.match(/aria-current="page"/g) ?? []).length, 1);
    const row = rows(html)[1]!;
    assert.match(row, /aria-current="page"/);
    assert.match(row, /href="\/learn\/html\.lesson-02"/);
    assert.equal(svgOf(row).length, 1, 'one icon');
    assert.notEqual(svgOf(row)[0], svgOf(plain)[0], 'the check replaces play');
    assert.match(svgOf(row)[0]!, /aria-hidden="true"/);
    assert.ok(links(row)[0]!.text.endsWith(copyB[locale].suffix));
  }
});

test('AC21: the current row follows the completion state, so a mark made on this page shows without a reload', () => {
  // The read says the lesson is done but the outline row was read as not
  // done: the row follows the same state as the button.
  for (const locale of ['en', 'ar'] as const) {
    const plain = rows(renderB(ok(tracked()), { locale }))[1]!;
    const row = rows(
      renderB(ok(tracked({ done: true, completed: [] })), { locale }),
    )[1]!;
    assert.notEqual(svgOf(row)[0], svgOf(plain)[0]);
    assert.ok(links(row)[0]!.text.endsWith(copyB[locale].suffix));
  }
  // The outline reads the state the button reads (source check).
  const code = readFileSync(
    new URL('./learn/[lesson]/lesson-view.tsx', import.meta.url),
    'utf8',
  );
  const button = code.match(/<CompletionButton\b[\s\S]*?\/>/)?.[0] ?? '';
  const use = button.match(/\bstate=\{\s*([A-Za-z_$][\w$]*)/);
  assert.ok(use, 'the workspace renders <CompletionButton state={…}>');
  const outlineJsx = code.match(/<Outline\b[\s\S]*?\/>/)?.[0] ?? '';
  assert.match(
    outlineJsx,
    new RegExp(`(?<![\\w$.])${use[1]}\\b`),
    'the outline is given the completion state',
  );
});

test('AC21: with no completed rows the outline shows no done mark in either language', () => {
  for (const locale of ['en', 'ar'] as const) {
    const html = renderB(ok(tracked()), { locale });
    assert.ok(!textOf(outline(html)).includes(copyB[locale].suffix));
    const found = rows(html);
    assert.equal(found.filter((row) => svgOf(row).length > 0).length, 1);
  }
});

// Focus mode, signed out (AC 22, 23)

test('AC22: in focus mode the completion button is not inside anything the stylesheet hides', () => {
  const css = readFileSync(
    new URL('./styles.css', import.meta.url),
    'utf8',
  ).replace(/\/\*[\s\S]*?\*\//g, '');
  const hidden = [
    ...css.matchAll(/([^{}]*html\[data-focus-mode\][^{}]*)\{([^}]*)\}/g),
  ]
    .filter(([, , body]) => /display:\s*none/.test(body!))
    .flatMap(([, selectors]) =>
      selectors!
        .split(',')
        .map((one) => one.trim().replace(/^html\[data-focus-mode\]\s*/, '')),
    );
  assert.ok(hidden.includes('.lesson-outline'), 'focus rules found');
  for (const selector of hidden)
    assert.doesNotMatch(
      selector,
      /lesson-(complete|actions)/,
      `${selector} is hidden in focus mode`,
    );
  const html = renderB(ok(tracked()));
  const at = html.search(/<button\b[^>]*class="[^"]*\blesson-complete\b/);
  assert.ok(at >= 0);
  for (const selector of hidden) {
    const name = selector.match(/^\.([\w-]+)$/)?.[1];
    if (!name) continue;
    for (
      let from = classAt(html, name);
      from >= 0;
      from = classAt(html, name, from + 1)
    ) {
      const start = html.lastIndexOf('<', from);
      const end = start + outerAt(html, start).length;
      assert.ok(at < start || at > end, `inside .${name}`);
    }
  }
});

test('AC23: an error or signed-out layout renders no completion button and calls nothing', () => {
  neverCalled.count = 0;
  for (const locale of ['en', 'ar'] as const)
    for (const error of [
      'unauthenticated',
      'notFound',
      'locked',
      'unavailable',
      'failed',
    ] as const) {
      const html = renderB({ ok: false, error }, { locale });
      assert.equal(completionButtons(html).length, 0, `${locale} ${error}`);
      assert.doesNotMatch(html, /lesson-complete/);
      assert.ok(!textOf(html).includes(copyB[locale].idle));
    }
  assert.equal(neverCalled.count, 0);
});

test('AC14 and AC24: rendering the workspace never calls the completion action', () => {
  const stub = scripted([success]);
  for (const locale of ['en', 'ar'] as const)
    for (const data of [
      tracked(),
      tracked({ video: false }),
      tracked({ done: true }),
    ])
      renderB(ok(data), { locale, complete: stub.complete });
  assert.equal(stub.calls.length, 0);
});

// --- #187 (fix187): refresh sync and the account check ------------------------
// Contract: .abdy/jobs/fix187/spec.md.
// - createCompletion({ lessonKey, done, complete, onChange?, account? })
//   returns { get, press, sync }. press() calls complete(lessonKey, attempt,
//   account) with the controller's current account (null by default).
// - sync({ done, account? }) applies a refreshed server read: it never calls
//   complete, never makes a key and never announces. With the same account it
//   only moves idle -> done; a sync while saving is kept (the last one) and
//   applied after the press settles; another account resets the state to the
//   read, drops the stored key and is used by later presses.
// - LessonWorkspace calls controller.sync({ done: lessonDone, account }) in a
//   React.useEffect keyed on [controller, lessonDone, account].
// - completeErrors.accountChanged in both locales; no link.

type Sync187 = { done: boolean; account?: string | null };
type Controller187 = Controller & { sync(input: Sync187): void };
type Complete187 = (
  lessonKey: unknown,
  attempt: unknown,
  account?: unknown,
) => Promise<CompleteOutcome>;
type Create187 = (options: {
  lessonKey: string;
  done: boolean;
  complete: Complete187;
  onChange?: (state: unknown) => void;
  account?: string | null;
}) => Controller187;
type State187 = {
  status: string;
  error: string | null;
  announce: boolean;
  holdWidth?: number;
};
const create187 = async () => {
  const create = await viewExport<Create187>('createCompletion');
  return (options: Parameters<Create187>[0]) => {
    const controller = create(options);
    assert.equal(typeof controller.sync, 'function', 'the controller syncs');
    return controller;
  };
};
/** A complete() stub that answers from a list and records all three args. */
const scripted3 = (answers: (CompleteOutcome | Error)[]) => {
  const calls: unknown[][] = [];
  const complete: Complete187 = async (...args) => {
    calls.push(args);
    const answer = answers[Math.min(calls.length, answers.length) - 1]!;
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return { calls, complete };
};
/** A complete() whose answers are settled by the test, one per call. */
const held = () => {
  const calls: unknown[][] = [];
  const pending: ReturnType<typeof deferred<CompleteOutcome>>[] = [];
  const complete: Complete187 = (...args) => {
    calls.push(args);
    const answer = deferred<CompleteOutcome>();
    pending.push(answer);
    return answer.promise;
  };
  return { calls, pending, complete };
};
const stateOf = (controller: Controller187) => controller.get() as State187;
const doneQuiet = { status: 'done', error: null, announce: false };
const MARK_A = 'a'.repeat(64);
const MARK_B = 'b'.repeat(64);
const changedCopy = {
  en: 'This page was opened under a different account. Reload it and try again. Nothing was recorded.',
  ar: 'فُتحت هذه الصفحة بحساب مختلف. أعد تحميلها ثم حاول مرة أخرى. لم يُسجَّل شيء.',
} as const;

// Item 1: refresh sync (AC 1-6)

test('AC1 (fix187): createCompletion returns get, press and sync; a sync never calls the action, makes no key and never announces', async () => {
  const create = await create187();
  const crypto = globalThis.crypto;
  const realUuid = crypto.randomUUID;
  let made = 0;
  Object.defineProperty(crypto, 'randomUUID', {
    value: () => {
      made += 1;
      return realUuid.call(crypto);
    },
    configurable: true,
  });
  try {
    const stub = scripted3([success]);
    const changes: State187[] = [];
    const controller = create({
      lessonKey: LESSON,
      done: false,
      complete: stub.complete,
      onChange: (state) => changes.push(state as State187),
    });
    controller.sync({ done: false });
    controller.sync({ done: true });
    controller.sync({ done: true, account: null });
    controller.sync({ done: false, account: MARK_A });
    controller.sync({ done: true, account: MARK_B });
    assert.equal(stub.calls.length, 0, 'no action call');
    assert.equal(made, 0, 'no idempotency key made');
    assert.ok(
      changes.every((state) => state.announce === false),
      'nothing announced',
    );
    assert.equal(stateOf(controller).announce, false);
  } finally {
    Object.defineProperty(crypto, 'randomUUID', {
      value: realUuid,
      configurable: true,
    });
  }
  // The old options (no account) still work as before.
  const plain = scripted3([success]);
  const old = create({
    lessonKey: LESSON,
    done: false,
    complete: plain.complete,
  });
  await old.press();
  assert.equal(plain.calls.length, 1);
  assert.equal(stateOf(old).status, 'done');
});

test('AC2 (fix187): idle plus sync({ done: true }) becomes done without an announcement; onChange runs once and a later press calls nothing', async () => {
  const create = await create187();
  for (const locale of ['en', 'ar'] as const) {
    const stub = scripted3([success]);
    const changes: State187[] = [];
    const controller = create({
      lessonKey: LESSON,
      done: false,
      complete: stub.complete,
      onChange: (state) => changes.push(state as State187),
    });
    controller.sync({ done: true });
    assert.deepEqual(stateOf(controller), doneQuiet, locale);
    assert.equal(changes.length, 1, 'onChange once');
    assert.deepEqual(changes[0], doneQuiet);
    await controller.press();
    assert.equal(stub.calls.length, 0, 'no call once synced done');
    const shown = await show(controller, locale);
    assert.equal(textOf(shown.only.inner), copyB[locale].done);
    assert.match(shown.only.attrs, /data-status="done"/);
    const announce = statusRegions(shown.button);
    assert.equal(announce.length, 1);
    assert.equal(announce[0]!.text, '', 'the announcement stays empty');
    assert.equal(textOf(shown.message), '');
  }
});

test('AC2 (fix187): a shown error is cleared when a sync says the lesson is done', async () => {
  const create = await create187();
  const stub = scripted3([failure('locked')]);
  const controller = create({
    lessonKey: LESSON,
    done: false,
    complete: stub.complete,
  });
  await controller.press();
  assert.equal(stateOf(controller).error, 'locked');
  controller.sync({ done: true });
  assert.deepEqual(stateOf(controller), doneQuiet);
  const shown = await show(controller);
  assert.equal(textOf(shown.message), '', 'no message once done');
  assert.equal(statusRegions(shown.button)[0]!.text, '');
});

test('AC3 (fix187): a sync that changes nothing calls no onChange; with the same account done never goes back to idle and an error is kept', async () => {
  const create = await create187();
  // The same values as at mount.
  for (const [done, account] of [
    [false, undefined],
    [true, undefined],
    [false, MARK_A],
    [true, MARK_A],
  ] as const) {
    const changes: unknown[] = [];
    const controller = create({
      lessonKey: LESSON,
      done,
      complete: scripted3([success]).complete,
      onChange: (state) => changes.push(state),
      ...(account ? { account } : {}),
    });
    const before = { ...stateOf(controller) };
    controller.sync(account ? { done, account } : { done });
    assert.equal(changes.length, 0, `mount values ${done} ${account ?? ''}`);
    assert.deepEqual(stateOf(controller), before);
  }
  // done: true while already done.
  {
    const changes: unknown[] = [];
    const controller = create({
      lessonKey: LESSON,
      done: false,
      complete: scripted3([success]).complete,
      onChange: (state) => changes.push(state),
    });
    controller.sync({ done: true });
    controller.sync({ done: true });
    assert.equal(changes.length, 1, 'only the first sync changed anything');
  }
  // done: false while done (a stale read): the state stays, announce too.
  {
    const changes: State187[] = [];
    const controller = create({
      lessonKey: LESSON,
      done: false,
      complete: scripted3([success]).complete,
      onChange: (state) => changes.push(state as State187),
      account: MARK_A,
    });
    await controller.press();
    const pressed = { ...stateOf(controller) };
    assert.equal(pressed.status, 'done');
    assert.equal(pressed.announce, true);
    const count = changes.length;
    controller.sync({ done: false, account: MARK_A });
    assert.deepEqual(stateOf(controller), pressed, 'still done');
    assert.equal(changes.length, count, 'no onChange');
  }
  {
    const controller = create({
      lessonKey: LESSON,
      done: true,
      complete: scripted3([success]).complete,
    });
    controller.sync({ done: false });
    assert.deepEqual(stateOf(controller), doneQuiet);
  }
  // done: false while idle keeps the shown error.
  {
    const changes: unknown[] = [];
    const controller = create({
      lessonKey: LESSON,
      done: false,
      complete: scripted3([failure('rateLimited')]).complete,
      onChange: (state) => changes.push(state),
    });
    await controller.press();
    const failed = { ...stateOf(controller) };
    assert.equal(failed.error, 'rateLimited');
    const count = changes.length;
    controller.sync({ done: false });
    assert.deepEqual(stateOf(controller), failed, 'the error is kept');
    assert.equal(changes.length, count);
    assert.equal(
      textOf((await show(controller)).message),
      errorCopy.en.rateLimited,
    );
  }
});

test('AC4 (fix187): a sync while saving changes nothing at once; after a success a kept done sync leaves the announcement', async () => {
  const create = await create187();
  const action = held();
  const changes: State187[] = [];
  const controller = create({
    lessonKey: LESSON,
    done: false,
    complete: action.complete,
    onChange: (state) => changes.push(state as State187),
  });
  const press = controller.press();
  assert.equal(stateOf(controller).status, 'saving');
  const count = changes.length;
  controller.sync({ done: true });
  controller.sync({ done: false });
  controller.sync({ done: true });
  assert.equal(stateOf(controller).status, 'saving', 'still saving');
  assert.equal(changes.length, count, 'no onChange while saving');
  action.pending[0]!.resolve(success);
  await press;
  assert.deepEqual(
    { ...stateOf(controller), holdWidth: undefined },
    { status: 'done', error: null, announce: true, holdWidth: undefined },
    'this tab recorded it, so it is still announced',
  );
  assert.equal(action.calls.length, 1);
  const shown = await show(controller);
  assert.equal(statusRegions(shown.button)[0]!.text, copyB.en.announce);
});

test('AC4 (fix187): after a failed press the last kept sync is applied by the same-account rules', async () => {
  const create = await create187();
  // Kept done: true -> done, quiet, error cleared.
  {
    const action = held();
    const controller = create({
      lessonKey: LESSON,
      done: false,
      complete: action.complete,
    });
    const press = controller.press();
    controller.sync({ done: false });
    controller.sync({ done: true });
    action.pending[0]!.resolve(failure('unavailable'));
    await press;
    assert.deepEqual(stateOf(controller), doneQuiet);
    await controller.press();
    assert.equal(action.calls.length, 1, 'no call once done');
  }
  // The last kept sync wins: done: false -> idle with the press's error.
  {
    const action = held();
    const controller = create({
      lessonKey: LESSON,
      done: false,
      complete: action.complete,
    });
    const press = controller.press();
    controller.sync({ done: true });
    controller.sync({ done: false });
    action.pending[0]!.resolve(failure('locked'));
    await press;
    assert.deepEqual(stateOf(controller), {
      status: 'idle',
      error: 'locked',
      announce: false,
    });
  }
  // An action that throws settles as the generic error first.
  {
    const action = held();
    const controller = create({
      lessonKey: LESSON,
      done: false,
      complete: action.complete,
    });
    const press = controller.press();
    controller.sync({ done: false });
    action.pending[0]!.reject(new Error('server action failed'));
    await press;
    assert.deepEqual(stateOf(controller), {
      status: 'idle',
      error: 'failed',
      announce: false,
    });
  }
});

test('AC5 (fix187): another account resets the state to the read, drops the key and is passed to later presses', async () => {
  const create = await create187();
  // Idle with an error: the read of the new account replaces it.
  for (const done of [false, true]) {
    const stub = scripted3([failure('unavailable'), failure('failed')]);
    const changes: State187[] = [];
    const controller = create({
      lessonKey: LESSON,
      done: false,
      complete: stub.complete,
      onChange: (state) => changes.push(state as State187),
      account: MARK_A,
    });
    await controller.press();
    controller.sync({ done, account: MARK_B });
    assert.deepEqual(
      stateOf(controller),
      { status: done ? 'done' : 'idle', error: null, announce: false },
      String(done),
    );
    assert.ok(changes.every((state) => state.announce === false));
    if (done) {
      await controller.press();
      assert.equal(stub.calls.length, 1, 'done: no call');
      continue;
    }
    await controller.press();
    assert.equal(stub.calls.length, 2);
    assert.notEqual(stub.calls[1]![1], stub.calls[0]![1], 'a new key');
    assert.ok(idempotencyKeySchema.safeParse(stub.calls[1]![1]).success);
    assert.equal(stub.calls[1]![2], MARK_B, 'the new account');
  }
  // Done under A, then the tab is signed in as B, whose read says not done.
  {
    const stub = scripted3([success, success]);
    const controller = create({
      lessonKey: LESSON,
      done: false,
      complete: stub.complete,
      account: MARK_A,
    });
    await controller.press();
    assert.equal(stateOf(controller).announce, true);
    controller.sync({ done: false, account: MARK_B });
    assert.deepEqual(stateOf(controller), {
      status: 'idle',
      error: null,
      announce: false,
    });
    await controller.press();
    assert.equal(stub.calls.length, 2);
    assert.notEqual(stub.calls[1]![1], stub.calls[0]![1], 'a new key');
    assert.deepEqual(
      stub.calls.map((call) => call[2]),
      [MARK_A, MARK_B],
    );
  }
  // Signed out (null) counts as another account too.
  {
    const stub = scripted3([failure('failed'), failure('failed')]);
    const controller = create({
      lessonKey: LESSON,
      done: false,
      complete: stub.complete,
      account: MARK_A,
    });
    await controller.press();
    controller.sync({ done: false, account: null });
    await controller.press();
    assert.equal(stub.calls[1]![2], null);
    assert.notEqual(stub.calls[1]![1], stub.calls[0]![1]);
  }
  // A same-account sync keeps the key (no write happened).
  {
    const stub = scripted3([failure('unavailable'), failure('unavailable')]);
    const controller = create({
      lessonKey: LESSON,
      done: false,
      complete: stub.complete,
      account: MARK_A,
    });
    await controller.press();
    controller.sync({ done: false, account: MARK_A });
    await controller.press();
    assert.equal(stub.calls[1]![1], stub.calls[0]![1], 'the same key');
    assert.equal(stub.calls[1]![2], MARK_A);
  }
});

test('AC5 (fix187): an account change while saving is applied after the press and replaces its state, so nothing is announced', async () => {
  const create = await create187();
  for (const [outcome, done] of [
    [success, false],
    [success, true],
    [failure('locked'), false],
  ] as const) {
    const action = held();
    const changes: State187[] = [];
    const controller = create({
      lessonKey: LESSON,
      done: false,
      complete: action.complete,
      onChange: (state) => changes.push(state as State187),
      account: MARK_A,
    });
    const press = controller.press();
    controller.sync({ done, account: MARK_B });
    assert.equal(stateOf(controller).status, 'saving', 'held while saving');
    action.pending[0]!.resolve(outcome);
    await press;
    assert.deepEqual(
      stateOf(controller),
      { status: done ? 'done' : 'idle', error: null, announce: false },
      `${outcome.ok} ${done}`,
    );
    const shown = await show(controller);
    assert.equal(statusRegions(shown.button)[0]!.text, '', 'not announced');
    assert.equal(textOf(shown.message), '');
    if (!done) {
      const next = controller.press();
      assert.equal(action.calls.length, 2);
      assert.equal(action.calls[1]![2], MARK_B, 'the new account');
      assert.notEqual(action.calls[1]![1], action.calls[0]![1], 'a new key');
      action.pending[1]!.resolve(failure('failed'));
      await next;
    }
  }
});

test('AC6 (fix187): the workspace passes account to createCompletion and syncs from an effect keyed on [controller, lessonDone, account]', () => {
  const code = readFileSync(
    new URL('./learn/[lesson]/lesson-view.tsx', import.meta.url),
    'utf8',
  );
  const workspace = code.slice(
    code.indexOf('function LessonWorkspace('),
    code.indexOf('export function LessonView('),
  );
  assert.match(
    workspace.slice(0, workspace.indexOf('}) {')),
    /\baccount\?:\s*string\s*\|\s*null/,
    'LessonWorkspace takes account',
  );
  const create = workspace.match(/createCompletion\(\{[\s\S]*?\}\)/)?.[0] ?? '';
  assert.match(create, /\baccount\b/, 'createCompletion gets account');
  const effects = [
    ...workspace.matchAll(
      /React\.useEffect\(\s*\(\)\s*=>\s*\{?([\s\S]*?)\},?\s*\[([^\]]*)\]\s*\)/g,
    ),
  ];
  const sync = effects.find(([, body]) => /\.sync\(/.test(body!));
  assert.ok(sync, 'a React.useEffect calls controller.sync');
  assert.match(
    sync[1]!,
    /\bcontroller\.sync\(\s*\{\s*done:\s*lessonDone,\s*account\s*\}\s*\)/,
  );
  assert.deepEqual(
    sync[2]!
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean)
      .sort(),
    ['account', 'controller', 'lessonDone'],
  );
  assert.doesNotMatch(sync[1]!, /\bpress\(|\bcomplete\(/);
  // sync is a plain method of the controller.
  const controller = code.slice(
    code.indexOf('export function createCompletion'),
    code.indexOf('export function CompletionButton'),
  );
  assert.match(controller, /\bsync\s*\(/);
  assert.match(controller, /\baccount\?:\s*string\s*\|\s*null/);
});

test('AC6 and AC14 (fix187): rendering with an account still never calls the action, and the done read renders done', () => {
  const stub = scripted3([success]);
  for (const locale of ['en', 'ar'] as const)
    for (const [data, done] of [
      [tracked(), false],
      [tracked({ done: true }), true],
    ] as const) {
      const props = {
        locale,
        result: ok(data),
        note: savedNote(false),
        scope: 'user-a',
        account: MARK_A,
        actions: {
          save: async () => ({ status: 'failed' as const }),
          reload: async () => ({ status: 'failed' as const }),
          complete: stub.complete,
        },
        group: group(),
      } as Props;
      const html = clean(
        renderToStaticMarkup(createElement(LessonView, props)),
      );
      const button = onlyButton(html);
      assert.match(
        button.attrs,
        done ? /data-status="done"/ : /data-status="idle"/,
      );
    }
  assert.equal(stub.calls.length, 0);
});

// Item 2: the account the controller sends (AC 9, 11)

test('AC9 and AC12 (fix187): the controller passes its account as the third argument, null by default', async () => {
  const create = await create187();
  const withMark = scripted3([failure('failed'), success]);
  const marked = create({
    lessonKey: LESSON,
    done: false,
    complete: withMark.complete,
    account: MARK_A,
  });
  await marked.press();
  await marked.press();
  assert.equal(withMark.calls.length, 2);
  for (const call of withMark.calls) {
    assert.equal(call.length, 3, 'three arguments');
    assert.equal(call[0], LESSON);
    assert.equal(call[2], MARK_A);
  }
  const plain = scripted3([success]);
  await create({
    lessonKey: LESSON,
    done: false,
    complete: plain.complete,
  }).press();
  assert.equal(plain.calls[0]![2], null, 'no account given: null');
});

test('AC11 and AC12 (fix187): accountChanged shows its message with the info icon and no link, in both languages; the button returns to idle', async () => {
  const create = await create187();
  for (const locale of ['en', 'ar'] as const) {
    const stub = scripted3([failure('accountChanged'), failure('unavailable')]);
    const controller = create({
      lessonKey: LESSON,
      done: false,
      complete: stub.complete,
      account: MARK_A,
    });
    await controller.press();
    const shown = await show(controller, locale);
    assertIdle(shown, locale);
    const region = statusRegions(shown.message);
    assert.equal(region.length, 1);
    assert.ok(hasClass(region[0]!.attrs, 'lesson-complete-message'));
    assert.equal(region[0]!.text, changedCopy[locale], locale);
    assert.equal(links(region[0]!.inner).length, 0, 'no link');
    assert.match(region[0]!.inner, /<svg\b[^>]*aria-hidden="true"/);
    assert.doesNotMatch(region[0]!.inner, glyphs);
    assert.equal(statusRegions(shown.button)[0]!.text, '', 'not announced');
    // No write happened, so the next try keeps the key.
    await controller.press();
    assert.equal(stub.calls.length, 2);
    assert.equal(stub.calls[1]![1], stub.calls[0]![1], 'the same key');
  }
});
