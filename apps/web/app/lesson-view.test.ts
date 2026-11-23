import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { LessonView } from './learn/[lesson]/lesson-view';

const titles = { titleAr: null, titleEn: 'Intro' };
const lesson = (video: boolean, first = false) => ({
  lesson: {
    key: 'html.lesson-02',
    number: 2,
    ...titles,
    sourceUrl: 'https://elzero.org/html-2',
  },
  course: { key: 'html', titleAr: 'HTML', titleEn: 'HTML' },
  video: video ? { playlistId: 'PLabcdefghij', index: 2 } : null,
  outline: [
    { key: 'html.lesson-01', number: 1, ...titles },
    { key: 'html.lesson-02', number: 2, ...titles },
  ],
  previousKey: first ? null : 'html.lesson-01',
  nextKey: null,
});
type Props = Parameters<typeof LessonView>[0];
const savedNote = (reviewLater: boolean): Props['note'] => ({
  status: 'ok',
  note: {
    text: 'My saved note',
    version: 3,
    reviewLater,
    updatedAt: '2026-11-23T10:00:00.000Z',
  },
});
const render = (
  result: Props['result'],
  note: Props['note'] = savedNote(false),
  locale: Props['locale'] = 'en',
) =>
  renderToStaticMarkup(
    createElement(LessonView, {
      locale,
      result,
      note,
      scope: 'user-a',
      actions: {
        save: async () => ({ status: 'failed' as const }),
        reload: async () => ({ status: 'failed' as const }),
      },
    }),
  );
const reviewButton = (html: string) =>
  html.match(
    /<button[^>]*class="lesson-button lesson-review-later"[^>]*>/,
  )?.[0];

test('a lesson with video shows the player, links, outline and the 0 XP notice', () => {
  const html = render({ ok: true, data: lesson(true) });
  assert.match(html, /aria-current="page"/);
  assert.match(
    html,
    /href="https:\/\/www\.youtube\.com\/watch\?list=PLabcdefghij&amp;index=2"/,
  );
  assert.match(html, /href="https:\/\/elzero\.org\/html-2"/);
  assert.match(html, /0 XP/);
  assert.match(html, /aria-disabled="true"[^>]*>.*Next/);
  assert.doesNotMatch(html, /Video unavailable here/);
});

test('a lesson without video shows the fallback without a YouTube link', () => {
  const html = render({ ok: true, data: lesson(false) });
  assert.match(html, /Video unavailable here/);
  assert.doesNotMatch(html, /youtube\.com/);
  assert.match(html, /elzero\.org/);
});

test('error states have the right message and link', () => {
  assert.match(
    render({ ok: false, error: 'notFound' }),
    /not found[\s\S]*href="\/roadmap"/,
  );
  assert.match(
    render({ ok: false, error: 'locked' }),
    /earlier stages[\s\S]*href="\/roadmap"/,
  );
  assert.match(
    render({ ok: false, error: 'unauthenticated' }),
    /href="\/login"/,
  );
  assert.match(render({ ok: false, error: 'unavailable' }), /unavailable/);
});

test('the labelled notes panel, status region and Review later toggle render in both languages', () => {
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
      const html = render(
        { ok: true, data: lesson(true) },
        savedNote(reviewLater),
        locale,
      );
      const heading = html.match(
        /<section class="lesson-notes" aria-labelledby="([^"]+)"><h2 id="([^"]+)">([^<]+)<\/h2>/,
      );
      assert.ok(heading, locale);
      assert.equal(heading[1], heading[2]);
      assert.equal(heading[3], title);
      const field = html.match(
        /<label for="([^"]+)">([^<]+)<\/label><textarea id="([^"]+)"/,
      );
      assert.ok(field, locale);
      assert.equal(field[1], field[3]);
      assert.equal(field[2], label);
      assert.match(html, />My saved note<\/textarea>/);
      assert.match(
        html,
        new RegExp(`role="status" data-status="saved">.*<span>${saved}</span>`),
      );
      const button = reviewButton(html);
      assert.ok(button, locale);
      assert.match(button, new RegExp(`aria-pressed="${reviewLater}"`));
      assert.doesNotMatch(button, /disabled/);
      assert.match(html, new RegExp(`${review}</button>`));
      assert.doesNotMatch(html, /IC\(/);
      assert.doesNotMatch(html, /[\u2713\u27f3\u26a0\u2715\u25cb\u25b6]/u);
    }
  }
});

test('a note that failed to load offers Retry and no editor, and the toggle is disabled', () => {
  for (const error of ['unavailable', 'failed', 'unauthenticated'] as const) {
    const html = render({ ok: true, data: lesson(true) }, { status: error });
    assert.doesNotMatch(html, /<textarea/);
    assert.match(
      html,
      /role="status" data-status="failed">.*could not be loaded/,
    );
    assert.match(html, /Retry<\/button>/);
    const button = reviewButton(html);
    assert.ok(button);
    assert.match(button, /aria-pressed="false"/);
    assert.match(button, /disabled=""/);
  }
});
