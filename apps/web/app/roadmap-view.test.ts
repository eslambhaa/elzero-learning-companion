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
      access: { state: 'unknown' as const },
    },
    {
      key: 'locked',
      position: 2,
      titleAr: null,
      titleEn: 'Locked',
      access: {
        state: 'locked' as const,
        preview: 'Authorized fixture preview',
      },
    },
  ],
};
test('unknown access has no link or completion; only explicitly locked fixture gets preview', () => {
  const html = renderToStaticMarkup(
    createElement(RoadmapView, {
      locale: 'en',
      result: { ok: true, data: fixture },
    }),
  );
  assert.match(html, /Unknown/);
  assert.match(html, /Locked/);
  assert.equal((html.match(/Preview locked stage/g) ?? []).length, 2); // button and dialog label
  assert.doesNotMatch(html, /<a\b|>Complete</);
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
