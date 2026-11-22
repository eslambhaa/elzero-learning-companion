import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RoadmapView } from './roadmap/roadmap-view';

const fixture = {
  version: { label: 'test' },
  stages: [
    {
      key: 'unknown',
      position: 1,
      titleAr: null,
      titleEn: 'Unknown',
      quiz: { state: 'unknown' as const },
      access: { state: 'unknown' as const },
    },
    {
      key: 'locked',
      position: 2,
      titleAr: null,
      titleEn: 'Locked',
      quiz: { state: 'unknown' as const },
      access: {
        state: 'locked' as const,
        preview: 'Authorized fixture preview',
      },
    },
  ],
};
test('unknown access links only to the first lesson; only explicitly locked fixture gets preview', () => {
  const html = renderToStaticMarkup(
    createElement(RoadmapView, {
      locale: 'en',
      result: { ok: true, data: fixture },
    }),
  );
  assert.match(html, /Unknown/);
  assert.match(html, /Locked/);
  assert.equal((html.match(/Preview locked stage/g) ?? []).length, 2); // button and dialog label
  assert.doesNotMatch(html, />Complete</);
  assert.deepEqual(html.match(/<a\b[^>]*>[^<]*/g), [
    '<a class="roadmap-start-lesson" href="/learn/unknown.lesson-01">Start first lesson',
  ]);
  assert.match(html, /Access status is not available/);
});
test('missing version, unavailable service and signed-out state are distinct', () => {
  const render = (result: Parameters<typeof RoadmapView>[0]['result']) =>
    renderToStaticMarkup(createElement(RoadmapView, { locale: 'en', result }));
  assert.match(
    render({ ok: true, data: { version: null, stages: [] } }),
    /No published roadmap/,
  );
  assert.match(
    render({ ok: false, error: 'unavailable' }),
    /service is unavailable/,
  );
  assert.match(render({ ok: false, error: 'unauthenticated' }), /Sign in/);
});

test('quiz states show provenance without a fabricated learner result', () => {
  const evidence = {
    sourceUrl: 'https://example.org/source',
    sourceName: 'Evidence',
    retrievedOn: '2026-01-02',
  };
  const data = {
    version: { label: 'v' },
    stages: [
      { ...fixture.stages[0]!, quiz: { state: 'unknown' as const } },
      {
        ...fixture.stages[0]!,
        key: 'b',
        quiz: { state: 'absent' as const, ...evidence },
      },
      {
        ...fixture.stages[0]!,
        key: 'c',
        quiz: {
          state: 'available' as const,
          ...evidence,
          quizUrl: 'https://example.org/quiz',
        },
      },
    ],
  };
  for (const locale of ['en', 'ar'] as const) {
    const html = renderToStaticMarkup(
      createElement(RoadmapView, { locale, result: { ok: true, data } }),
    );
    assert.match(html, /https:\/\/example.org\/quiz/);
    assert.match(html, /Evidence/);
    assert.match(html, /2026-01-02/);
    assert.doesNotMatch(html, />\s*(?:XP|verified score)\s*</i);
    assert.match(html, /noopener noreferrer/);
  }
});
