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
const render = (result: Parameters<typeof LessonView>[0]['result']) =>
  renderToStaticMarkup(createElement(LessonView, { locale: 'en', result }));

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
