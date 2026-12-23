import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Module from 'node:module';
import { fileURLToPath } from 'node:url';
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// #125 part 125a (spec §2.5, AC1, AC15, AC16): the check runner of a js
// exercise shows a third "JavaScript" field beside HTML and CSS, the
// unverified wording, and a console output area that renders text only; an
// HTML/CSS assignment is unchanged. Rendered with react-dom/server, as in
// assignment-view.test.ts; the run itself is covered in js-check.test.ts.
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

test('AC15: a js exercise shows HTML, CSS and JavaScript fields in English and Arabic', async () => {
  const { jsCheckText } = await import('./js-check');
  const en = await render('en', 'javascript.assignment-001');
  assert.deepEqual(labels(en), ['HTML', 'CSS', jsCheckText.en.script]);
  const ar = await render('ar', 'javascript.assignment-001');
  assert.deepEqual(labels(ar), ['HTML', 'CSS', jsCheckText.ar.script]);
  for (const html of [en, ar]) {
    const fields = html.match(/<textarea\b[^>]*>/g) ?? [];
    assert.equal(fields.length, 3);
    for (const field of fields) {
      assert.match(field, /dir="ltr"/, 'code is LTR in both languages');
      assert.match(field, /aria-describedby=/, 'the Esc-then-Tab hint');
    }
  }
});

test('AC15: an HTML/CSS assignment keeps exactly its two fields', async () => {
  for (const key of ['html.assignment-01', 'local-smoke-assignment']) {
    const html = await render('en', key);
    assert.deepEqual(labels(html), ['HTML', 'CSS'], key);
    assert.doesNotMatch(html, /JavaScript/, key);
  }
});

test('AC16: a js exercise shows the unverified notice and never "passed the assignment"', async () => {
  const { jsCheckText } = await import('./js-check');
  for (const locale of ['en', 'ar'] as const) {
    const html = await render(locale, 'javascript.assignment-002');
    assert.ok(
      html.includes(
        locale === 'en'
          ? 'Its result is unverified feedback, not a pass, and it never unlocks a stage.'
          : 'نتيجته ملاحظات غير موثّقة وليست نجاحًا، ولا تفتح أي مرحلة.',
      ),
      locale,
    );
    assert.ok(
      html.includes(jsCheckText[locale].workerNote.replace(/'/g, '&#x27;')),
      `${locale} worker note`,
    );
    assert.doesNotMatch(html, /passed the assignment/i);
  }
});

test('AC6: the console output renders as text in a pre element, never as markup', () => {
  const tsx = runnerTsx();
  assert.match(tsx, /className="js-console-output"/);
  assert.doesNotMatch(tsx, /dangerouslySetInnerHTML/);
  const at = tsx.indexOf('className="js-console-output"');
  const block = tsx.slice(at - 200, at + 400);
  assert.match(block, /<pre\b/);
});

test('AC1 AC2: the runner posts the code to the run frame only, and keeps one report per outcome path', () => {
  const tsx = runnerTsx();
  assert.match(tsx, /jsCheckDocument\(/);
  assert.match(tsx, /jsRunMessage\(/);
  assert.match(tsx, /createJsRunGate\(/);
  const posts = tsx.match(/\.postMessage\(/g) ?? [];
  assert.equal(posts.length, 1, 'one postMessage');
  assert.match(
    tsx,
    /frame\.current\?\.contentWindow\?\.postMessage\(\s*jsRunMessage\(/,
    'to the run frame, with the run message',
  );
  assert.doesNotMatch(tsx, /\beval\s*\(|new Function/);
  assert.match(
    tsx,
    /contentBytes\(html, css, script\)/,
    'AC14: the size counts the script',
  );
});
