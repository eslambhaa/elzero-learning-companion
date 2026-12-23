import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Module from 'node:module';
import { fileURLToPath } from 'node:url';
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// #125 part 125b (spec §2.5, AC15, AC16, AC21): the check runner of a React
// exercise shows a "JSX" field beside HTML and CSS, the unverified wording,
// the worker note and the first-render-only note; JS and HTML/CSS
// exercises do not get the React note. Rendered with react-dom/server, as in
// js-check-view.test.ts; the run itself is covered in react-check.test.ts.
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
const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');
const runnerTsx = () => read('./assignments/[id]/check-runner.tsx');

async function render(locale: 'en' | 'ar', assignmentKey: string) {
  const { CheckRunner } = (await import('./assignments/[id]/check-runner')) as {
    CheckRunner: (props: Record<string, unknown>) => React.ReactNode;
  };
  return renderToStaticMarkup(
    createElement(CheckRunner, {
      locale,
      submissionId: '11111111-1111-4111-8111-111111111111',
      assignmentKey,
      scope: 'user-1',
      actions: {
        start: async () => ({ ok: false, error: 'unavailable' }),
        report: async () => ({ ok: false, error: 'unavailable' }),
      },
    }),
  );
}
const labels = (html: string) =>
  [
    ...html.matchAll(/<label class="code-editor-label"[^>]*>([^<]*)<\/label>/g),
  ].map((m) => m[1]);
const escaped = (text: string) => text.replace(/'/g, '&#x27;');

test('AC15: a React exercise shows HTML, CSS and JSX fields in English and Arabic', async () => {
  const { reactCheckText } = await import('./react-check');
  for (const locale of ['en', 'ar'] as const) {
    const html = await render(locale, 'reactjs.assignment-05');
    assert.deepEqual(labels(html), [
      'HTML',
      'CSS',
      reactCheckText[locale].script,
    ]);
    const fields = html.match(/<textarea\b[^>]*>/g) ?? [];
    assert.equal(fields.length, 3);
    for (const field of fields) {
      assert.match(field, /dir="ltr"/, 'code is LTR in both languages');
      assert.match(field, /aria-describedby=/, 'the Esc-then-Tab hint');
    }
  }
});

test('AC21 AC16: a React exercise says only the first render is checked, with the unverified and worker notes', async () => {
  const { reactCheckText } = await import('./react-check');
  const { jsCheckText } = await import('./js-check');
  for (const locale of ['en', 'ar'] as const) {
    const html = await render(locale, 'reactjs.assignment-06');
    assert.ok(
      html.includes(escaped(reactCheckText[locale].firstRenderNote)),
      `${locale} first render note`,
    );
    assert.ok(
      html.includes(escaped(jsCheckText[locale].workerNote)),
      `${locale} worker note`,
    );
    assert.ok(
      html.includes(
        locale === 'en'
          ? 'Its result is unverified feedback, not a pass, and it never unlocks a stage.'
          : 'نتيجته ملاحظات غير موثّقة وليست نجاحًا، ولا تفتح أي مرحلة.',
      ),
      locale,
    );
    assert.doesNotMatch(html, /passed the assignment/i);
  }
  for (const key of ['javascript.assignment-001', 'html.assignment-01']) {
    const html = await render('en', key);
    assert.ok(
      !html.includes(escaped(reactCheckText.en.firstRenderNote)),
      `${key}: no React note`,
    );
    assert.doesNotMatch(html, />JSX</, key);
  }
});

test('AC17 AC1: the runner prepares the JSX in the page, uses the React frame, and posts code and runtime by the one run message', () => {
  const tsx = runnerTsx();
  assert.match(tsx, /prepareReactRun\(/);
  assert.match(tsx, /reactCheckDocument\(newNonce\(\)\)/);
  assert.match(tsx, /jsCheckDocument\(newNonce\(\)\)/, 'JS runs unchanged');
  assert.match(tsx, /reactSyntaxMessage\(/);
  const posts = tsx.match(/\.postMessage\(/g) ?? [];
  assert.equal(posts.length, 1, 'one postMessage');
  assert.match(
    tsx,
    /frame\.current\?\.contentWindow\?\.postMessage\(\s*jsRunMessage\(\s*runCode\.current,\s*criteria,\s*runRuntime\.current/,
    'to the run frame: the prepared code and the runtime',
  );
  assert.doesNotMatch(tsx, /\beval\s*\(|new Function/);
  assert.doesNotMatch(
    tsx,
    /from 'sucrase'|import\('sucrase'\)/,
    'no sucrase here',
  );
  assert.doesNotMatch(tsx, /dangerouslySetInnerHTML/);
});

test('§2.5: the rendered markup is shown in the script-less preview document only', () => {
  const tsx = runnerTsx();
  // previewDocument is the only document built from the rendered markup.
  assert.match(tsx, /previewDocument\(\s*previewHtml,\s*shown\.css\s*\)/);
  assert.match(tsx, /jsPreview/);
  assert.doesNotMatch(tsx, /checkDocument\(\s*jsPreview/);
});
