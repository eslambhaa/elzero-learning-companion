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
          : 'نتيجته غير موثّقة، ولا تعني النجاح في التكليف، ولا تفتح أي مرحلة.',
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

// --- Review round 1 (Nour): the preview after a React run --------------------------

test('round 2: after a React run the preview shows the rendered markup with the React note in en and ar; otherwise the fields with the HTML and CSS note', async () => {
  const { reactCheckText, reactPreviewSource } = await import('./react-check');
  const { codeEditorText } = await import('./code-editor');
  assert.equal(
    reactCheckText.en.renderedPreviewNote,
    'Shows what your component rendered at the last check. Scripts do not run.',
  );
  assert.equal(
    reactCheckText.ar.renderedPreviewNote,
    'تعرض نتيجة الـ render في آخر فحص. الـ scripts لا تعمل هنا.',
  );
  assert.deepEqual(reactPreviewSource('<h1>Hi Sara</h1>', '<p>field</p>'), {
    html: '<h1>Hi Sara</h1>',
    rendered: true,
  });
  assert.deepEqual(reactPreviewSource('', '<p>field</p>'), {
    html: '',
    rendered: true,
  });
  assert.deepEqual(reactPreviewSource(null, '<p>field</p>'), {
    html: '<p>field</p>',
    rendered: false,
  });
  // Before any run (and after an edit clears the run markup) a React
  // exercise shows the editor's own note, in both languages.
  for (const locale of ['en', 'ar'] as const) {
    for (const key of ['reactjs.assignment-05', 'html.assignment-01']) {
      const html = await render(locale, key);
      const notes = [
        ...html.matchAll(/<p class="code-editor-preview-note">([^<]*)<\/p>/g),
      ].map((m) => m[1]);
      assert.deepEqual(
        notes,
        [escaped(codeEditorText[locale].previewNote)],
        `${locale} ${key}`,
      );
      assert.ok(
        !html.includes(escaped(reactCheckText[locale].renderedPreviewNote)),
        `${locale} ${key}: no React preview note`,
      );
    }
  }
});

test('round 2: the run markup is dropped on any edit, draft restore or conflict choice, and the note follows it', () => {
  const tsx = runnerTsx();
  assert.match(
    tsx,
    /const edit = \(set: \(value: string\) => void\) => \(value: string\) => \{[^}]*setJsPreview\(null\);\s*set\(value\);\s*\};/,
    'every field edit',
  );
  assert.match(
    tsx,
    /const fill = \(content: CodeDraftContent\) => \{\s*if \(edited\.current\) return;\s*setJsPreview\(null\);/,
    'a draft restore',
  );
  assert.match(
    tsx,
    /if \(taken\) \{\s*setJsPreview\(null\);\s*setHtml\(taken\.html\);/,
    'a conflict choice',
  );
  assert.match(
    tsx,
    /const previewSource = reactPreviewSource\(\s*isReact \|\| withPage \? jsPreview : null,\s*shown\.html,?\s*\);\s*const previewHtml = previewSource\.html;/,
  );
  assert.match(
    tsx,
    /<p className="code-editor-preview-note">\s*\{!previewSource\.rendered\s*\? e\.previewNote\s*: withPage\s*\? jsPageText\[locale\]\.preview\s*: r\.renderedPreviewNote\}\s*<\/p>/,
  );
  assert.equal(
    tsx.split('e.previewNote').length - 1,
    1,
    'the editor note is shown only through that choice',
  );
  // The markup is set only from a run's answer and cleared at the run start.
  assert.deepEqual(
    [...tsx.matchAll(/setJsPreview\(([^)]*)\)/g)].map((m) => m[1]),
    ['message.preview ?? null', 'null', 'null', 'null', 'null'],
  );
});
