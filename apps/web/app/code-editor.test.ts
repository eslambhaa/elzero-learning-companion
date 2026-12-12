import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkJobCreateSchema, gradingLimits } from '@elzero/shared';
import {
  applyIndent,
  applyOutdent,
  codeDraftKey,
  codeEditorText,
  draftSaveDelayMs,
  gutterText,
  lineCount,
  nextEscaped,
  parseCodeDraft,
  previewDelayMs,
  previewState,
  readCodeDraft,
  tabAction,
  writeCodeDraft,
} from './code-editor';

// #35 (35a): the HTML/CSS code editor in the assignment check runner.
// Pure logic lives in app/code-editor.ts; UI facts are read from the source
// and CSS (no DOM harness in the repo, as in milestones.test.ts).

const source = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');
const editorTsx = () => source('./assignments/[id]/code-editor.tsx');
const runnerTsx = () => source('./assignments/[id]/check-runner.tsx');
const pageTsx = () => source('./assignments/[id]/page.tsx');
const editorTs = () => source('./code-editor.ts');

// --- AC1-3: indent and outdent -------------------------------------------

test('AC1: Tab at a caret inserts two spaces and moves the caret by 2', () => {
  assert.deepEqual(applyIndent('ab', 1, 1), {
    value: 'a  b',
    start: 3,
    end: 3,
  });
  assert.deepEqual(applyIndent('', 0, 0), { value: '  ', start: 2, end: 2 });
});

test('AC1: Tab with a selection inside one line replaces it with two spaces', () => {
  assert.deepEqual(applyIndent('abcd', 1, 3), {
    value: 'a  d',
    start: 3,
    end: 3,
  });
  assert.deepEqual(applyIndent('x\nabcd\ny', 3, 5), {
    value: 'x\na  d\ny',
    start: 5,
    end: 5,
  });
});

test('AC2: Tab on a selection across 3 lines indents those lines only', () => {
  const value = 'one\ntwo\nthree\nfour';
  // From inside "one" to inside "three".
  const start = 1;
  const end = 'one\ntwo\nth'.length;
  const result = applyIndent(value, start, end);
  assert.equal(result.value, '  one\n  two\n  three\nfour');
  assert.equal(result.start, start + 2);
  assert.equal(result.end, end + 6);
  assert.equal(result.value.slice(result.start, result.end), 'ne\n  two\n  th');
  // The same text as before, with the added indents, is still selected.
  assert.equal(
    result.value.slice(result.start, result.end).replace(/\n {2}/g, '\n'),
    value.slice(start, end),
  );
});

test('AC2: lines outside the selection are untouched', () => {
  const value = 'a\nb\nc\nd\ne';
  const result = applyIndent(value, 2, 7); // "b" to "d"
  assert.equal(result.value, 'a\n  b\n  c\n  d\ne');
});

test('AC3: Shift+Tab removes 2, 1 or 0 leading spaces from each touched line', () => {
  const value = '    x\n x\nx';
  const result = applyOutdent(value, 0, value.length);
  assert.equal(result.value, '  x\nx\nx');
  assert.equal(result.start, 0);
  assert.equal(result.end, result.value.length);
});

test('AC3: Shift+Tab at a caret outdents its line and keeps the caret on it', () => {
  assert.deepEqual(applyOutdent('    x', 4, 4), {
    value: '  x',
    start: 2,
    end: 2,
  });
  // The caret is 1 column into the line: it stops at the line start, not
  // on the line before.
  const value = 'a\n  b';
  const lineStart = 2;
  const result = applyOutdent(value, 3, 3);
  assert.equal(result.value, 'a\nb');
  assert.equal(result.start, lineStart);
  assert.equal(result.end, lineStart);
});

test('AC3: the selection start never goes before its line start', () => {
  const value = 'a\n  bc\n  d';
  const lineStart = 2;
  const result = applyOutdent(value, lineStart + 1, value.length);
  assert.equal(result.value, 'a\nbc\nd');
  assert.ok(result.start >= lineStart, String(result.start));
  assert.equal(result.start, lineStart);
  assert.equal(result.end, result.value.length);
});

test('AC3: a line with no leading space is unchanged', () => {
  assert.deepEqual(applyOutdent('x', 1, 1), { value: 'x', start: 1, end: 1 });
  assert.deepEqual(applyOutdent('ab\ncd', 0, 5), {
    value: 'ab\ncd',
    start: 0,
    end: 5,
  });
});

// --- AC4-5: Tab decisions and the Esc way out (WCAG 2.1.2) ---------------

const key = (
  over: Partial<Parameters<typeof tabAction>[0]> & { key: string },
): Parameters<typeof tabAction>[0] => ({
  shiftKey: false,
  ctrlKey: false,
  altKey: false,
  metaKey: false,
  isComposing: false,
  readOnly: false,
  escaped: false,
  ...over,
});

test('AC4: plain Tab indents and Shift+Tab outdents', () => {
  assert.equal(tabAction(key({ key: 'Tab' })), 'indent');
  assert.equal(tabAction(key({ key: 'Tab', shiftKey: true })), 'outdent');
});

test('AC4: Tab leaves the field with a modifier, IME, read-only or after Esc', () => {
  for (const over of [
    { ctrlKey: true },
    { altKey: true },
    { metaKey: true },
    { isComposing: true },
    { readOnly: true },
    { escaped: true },
    { escaped: true, shiftKey: true },
    { readOnly: true, shiftKey: true },
  ])
    assert.equal(
      tabAction(key({ key: 'Tab', ...over })),
      'leave',
      JSON.stringify(over),
    );
});

test('AC4: any key other than Tab is none', () => {
  for (const k of ['a', 'Enter', 'Escape', 'Shift', 'ArrowDown'])
    assert.equal(tabAction(key({ key: k })), 'none', k);
  assert.equal(tabAction(key({ key: 'a', shiftKey: true })), 'none');
});

test('AC5: Esc switches Tab off until another key is typed', () => {
  assert.equal(nextEscaped(false, 'Escape'), true);
  assert.equal(nextEscaped(true, 'Escape'), true);
  assert.equal(nextEscaped(true, 'Tab'), true);
  assert.equal(nextEscaped(false, 'Tab'), false);
  assert.equal(nextEscaped(true, 'Shift'), true);
  assert.equal(nextEscaped(false, 'Shift'), false);
  assert.equal(nextEscaped(true, 'a'), false);
  assert.equal(nextEscaped(true, 'Enter'), false);
});

test('AC5: Esc, then Tab (or Shift+Tab), leaves the editor', () => {
  let escaped = nextEscaped(false, 'Escape');
  assert.equal(tabAction(key({ key: 'Tab', escaped })), 'leave');
  escaped = nextEscaped(escaped, 'Shift');
  assert.equal(
    tabAction(key({ key: 'Tab', shiftKey: true, escaped })),
    'leave',
  );
  escaped = nextEscaped(escaped, 'Tab');
  assert.equal(tabAction(key({ key: 'Tab', escaped })), 'leave');
  // Typing again turns Tab back on.
  escaped = nextEscaped(escaped, 'a');
  assert.equal(tabAction(key({ key: 'Tab', escaped })), 'indent');
});

// --- AC6: the field's markup ---------------------------------------------

test('AC6: the tab hint names Esc and Tab in both languages', () => {
  for (const locale of ['en', 'ar'] as const) {
    const hint = codeEditorText[locale].tabHint;
    assert.match(hint, /Esc/, locale);
    assert.match(hint, /Tab/, locale);
  }
  assert.equal(
    codeEditorText.en.tabHint,
    'Tab adds spaces. To leave the editor, press Esc, then Tab.',
  );
});

test('AC6: the textarea is LTR, no-wrap, no spellcheck and described by the hint', () => {
  const tsx = editorTsx();
  assert.match(tsx, /^['"]use client['"]/m);
  const at = tsx.indexOf('<textarea');
  assert.ok(at >= 0, 'code-editor.tsx renders a <textarea>');
  assert.equal(tsx.indexOf('<textarea', at + 1), -1, 'one textarea per field');
  const close = [tsx.indexOf('/>', at), tsx.indexOf('</textarea>', at)]
    .filter((i) => i >= 0)
    .reduce((a, b) => Math.min(a, b));
  const tag = tsx.slice(at, close);
  assert.match(tag, /aria-describedby=/);
  assert.match(tag, /wrap="off"/);
  assert.match(tag, /dir="ltr"/);
  assert.match(tag, /spellCheck=\{false\}/);
  assert.match(tag, /onKeyDown=/);
  assert.match(tsx, /<label\b/);
});

test('AC6: the line-number gutter is hidden from assistive tech', () => {
  const tsx = editorTsx();
  assert.match(tsx, /aria-hidden="true"/);
  assert.match(tsx, /gutterText\(/);
  assert.match(tsx, /tabAction\(/);
  assert.match(tsx, /nextEscaped\(/);
});

test('AC6: the check runner uses the editor field instead of raw textareas', () => {
  const tsx = runnerTsx();
  assert.match(tsx, /from '\.\/code-editor'/);
  assert.ok(!tsx.includes('<textarea'), 'no raw <textarea> left');
  assert.match(tsx, /tabHint/);
});

// --- AC7: line numbers ----------------------------------------------------

test('AC7: line count and gutter text', () => {
  assert.equal(lineCount(''), 1);
  assert.equal(lineCount('a'), 1);
  assert.equal(lineCount('a\n'), 2);
  assert.equal(lineCount('a\nb\nc'), 3);
  assert.equal(gutterText(3), '1\n2\n3');
  assert.equal(gutterText(1), '1');
});

// --- AC8: preview states --------------------------------------------------

test('AC8: blank fields give the empty state', () => {
  assert.equal(previewState('', ''), 'empty');
  assert.equal(previewState('  \n', '\t'), 'empty');
  assert.equal(previewState('', 'p{}'), 'ready');
  assert.equal(previewState('<p>x</p>', ''), 'ready');
});

test('AC8: the preview limit is the 1 MB check limit in UTF-8 bytes', () => {
  const max = gradingLimits.maxSubmissionBytes;
  assert.equal(previewState('a'.repeat(max), ''), 'ready');
  assert.equal(previewState('a'.repeat(max), 'b'), 'tooLarge');
  // "é" is 2 bytes in UTF-8: half as many characters reach the same limit.
  const html = 'é'.repeat(max / 2);
  assert.equal(previewState(html, ''), 'ready');
  assert.equal(previewState(html, 'a'), 'tooLarge');
  assert.equal(previewState('a', html), 'tooLarge');
});

// --- AC13-14: learner code never reaches the API -------------------------

test('AC13: the check job request cannot carry learner code', () => {
  const submissionId = '11111111-1111-4111-8111-111111111111';
  const base = { submissionId, contentBytes: 10 };
  assert.equal(checkJobCreateSchema.safeParse(base).success, true);
  assert.equal(
    checkJobCreateSchema.safeParse({ ...base, html: 'x' }).success,
    false,
  );
  assert.equal(
    checkJobCreateSchema.safeParse({ ...base, css: 'x' }).success,
    false,
  );
});

test('AC13: safe.start is called only with submissionId and contentBytes', () => {
  const tsx = runnerTsx();
  const calls = tsx.split(/\bsafe\s*\.\s*start\(/).slice(1);
  assert.equal(calls.length, 1, 'one call to safe.start');
  for (const call of calls) {
    const literal = /^\s*\{([^}]*)\}\s*\)/.exec(call);
    assert.ok(literal, 'safe.start takes an object literal');
    // Drop nested call arguments, e.g. contentBytes(html, css).
    const body = literal[1].replace(/\([^()]*\)/g, '');
    const keys = body
      .split(',')
      .map((part) => part.split(':')[0].trim())
      .filter(Boolean)
      .sort();
    assert.deepEqual(keys, ['contentBytes', 'submissionId']);
  }
});

test('AC14: the editor modules import nothing that reaches the server', () => {
  for (const [name, text] of [
    ['code-editor.ts', editorTs()],
    ['assignments/[id]/code-editor.tsx', editorTsx()],
  ]) {
    assert.ok(!/from ['"][^'"]*\/actions['"]/.test(text), `${name}: actions`);
    assert.ok(!/from ['"][^'"]*api-client['"]/.test(text), `${name}: api`);
    assert.ok(
      !/from ['"][^'"]*server-preferences['"]/.test(text),
      `${name}: server-preferences`,
    );
    assert.ok(!text.includes('fetch('), `${name}: fetch`);
    assert.ok(!/['"]use server['"]/.test(text), `${name}: use server`);
    assert.ok(!/\bactions\s*\./.test(text), `${name}: actions.`);
    assert.ok(!/\bsafe\s*\./.test(text), `${name}: safe.`);
  }
});

test('AC14: the preview adds no server calls to the check runner', () => {
  const tsx = runnerTsx();
  // The run and its message listener keep exactly today's calls.
  const count = (pattern: RegExp) => (tsx.match(pattern) ?? []).length;
  assert.equal(count(/\bsafe\s*\.\s*start\(/g), 1);
  assert.equal(count(/\bsafe\s*\.\s*report\(/g), 6);
  assert.equal(count(/\bactions\s*\.\s*start\(/g), 1);
  assert.equal(count(/\bactions\s*\.\s*report\(/g), 1);
  assert.ok(!tsx.includes('fetch('));
  assert.ok(!/['"]use server['"]/.test(tsx));
});

// --- AC15-17: the browser draft -------------------------------------------

test('AC15: drafts are keyed per learner and assignment', () => {
  assert.equal(
    codeDraftKey('user-1', 'css.assignment-01'),
    'elzero-code-draft:user-1:css.assignment-01',
  );
  assert.notEqual(
    codeDraftKey('user-1', 'css.assignment-01'),
    codeDraftKey('user-2', 'css.assignment-01'),
  );
  assert.notEqual(
    codeDraftKey('user-1', 'css.assignment-01'),
    codeDraftKey('user-1', 'css.assignment-02'),
  );
});

test('AC15: no key when signed out or for an invalid assignment key', () => {
  assert.equal(codeDraftKey(null, 'css.assignment-01'), null);
  for (const bad of ['CSS.assignment-01', '', '../x'])
    assert.equal(codeDraftKey('user-1', bad), null, bad);
});

const savedAt = '2026-12-12T10:00:00.000Z';
const stored = { html: '<p>Hi</p>', css: 'p{color:red}', savedAt };

test('AC16: only well-formed drafts are read', () => {
  assert.deepEqual(parseCodeDraft(JSON.stringify(stored)), stored);
  assert.deepEqual(
    parseCodeDraft(JSON.stringify({ html: '', css: '', savedAt })),
    { html: '', css: '', savedAt },
  );
  for (const raw of [
    null,
    '',
    'not json',
    'null',
    '[]',
    '"text"',
    JSON.stringify({ html: 'x', css: 'y' }),
    JSON.stringify({ html: 'x', savedAt }),
    JSON.stringify({ css: 'y', savedAt }),
    JSON.stringify({ ...stored, html: 3 }),
    JSON.stringify({ ...stored, css: null }),
    JSON.stringify({ ...stored, savedAt: 5 }),
  ])
    assert.equal(parseCodeDraft(raw), null, String(raw));
});

const memoryStorage = () => {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => {
      items.set(k, v);
    },
    removeItem: (k: string) => {
      items.delete(k);
    },
  };
};

test('AC17: a written draft reads back with an ISO savedAt', () => {
  const storage = memoryStorage();
  const draftKey = 'elzero-code-draft:user-1:css.assignment-01';
  assert.equal(
    writeCodeDraft(storage, draftKey, { html: '<p>Hi</p>', css: 'p{}' }),
    true,
  );
  const raw = storage.items.get(draftKey);
  assert.ok(raw, 'stored under the draft key');
  assert.deepEqual(parseCodeDraft(raw), JSON.parse(raw));
  const read = readCodeDraft(storage, draftKey);
  assert.ok(read);
  assert.equal(read.html, '<p>Hi</p>');
  assert.equal(read.css, 'p{}');
  assert.equal(new Date(read.savedAt).toISOString(), read.savedAt);
  assert.equal(readCodeDraft(storage, 'elzero-code-draft:other:x'), null);
});

test('AC17: storage that throws never breaks typing', () => {
  const draftKey = 'elzero-code-draft:user-1:css.assignment-01';
  const broken = {
    getItem: (): string | null => {
      throw new Error('SecurityError');
    },
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
    removeItem: () => {
      throw new Error('SecurityError');
    },
  };
  assert.equal(writeCodeDraft(broken, draftKey, { html: 'x', css: '' }), false);
  assert.equal(readCodeDraft(broken, draftKey), null);
});

test('AC17: a malformed stored value reads as no draft', () => {
  const storage = memoryStorage();
  const draftKey = 'elzero-code-draft:user-1:css.assignment-01';
  storage.items.set(draftKey, '{"html":1}');
  assert.equal(readCodeDraft(storage, draftKey), null);
});

test('AC17: with no key nothing is read or written', () => {
  const storage = memoryStorage();
  storage.items.set('null', JSON.stringify(stored));
  assert.equal(readCodeDraft(storage, null), null);
  writeCodeDraft(storage, null, { html: 'x', css: 'y' });
  assert.equal(storage.items.size, 1);
  assert.equal(storage.items.get('null'), JSON.stringify(stored));
});

// --- AC18: the page passes the draft scope and the route id ---------------

test('AC18: the page passes scope and assignmentKey to CheckRunner', () => {
  const tsx = pageTsx();
  assert.match(
    tsx,
    /import \{[^}]*\bgetSignedInUserId\b[^}]*\} from '\.\.\/\.\.\/supabase-server'/,
  );
  assert.match(tsx, /getSignedInUserId\(\)/);
  assert.match(tsx, /decodeURIComponent\(/);
  assert.match(tsx, /\bparams\b/);
  const at = tsx.indexOf('<CheckRunner');
  assert.ok(at >= 0);
  const tag = tsx.slice(at, tsx.indexOf('/>', at));
  assert.match(tag, /\bassignmentKey=\{/);
  assert.match(tag, /\bscope=\{/);
});

test('AC11-13: the check runner wires the preview and the draft helpers', () => {
  const tsx = runnerTsx();
  for (const name of [
    'previewDocument',
    'previewState',
    'previewDelayMs',
    'codeDraftKey',
    'readCodeDraft',
    'writeCodeDraft',
    'draftSaveDelayMs',
  ])
    assert.ok(tsx.includes(name), name);
});

// --- AC19: strings --------------------------------------------------------

test('AC19: English and Arabic strings have the same non-empty keys', () => {
  const en = codeEditorText.en as Record<string, unknown>;
  const ar = codeEditorText.ar as Record<string, unknown>;
  assert.deepEqual(Object.keys(ar).sort(), Object.keys(en).sort());
  for (const [locale, strings] of [
    ['en', en],
    ['ar', ar],
  ] as const)
    for (const [name, value] of Object.entries(strings)) {
      assert.equal(typeof value, 'string', `${locale}.${name}`);
      assert.ok((value as string).trim().length > 0, `${locale}.${name}`);
    }
  // Arabic text is really Arabic, not a copy of the English.
  for (const name of Object.keys(en))
    if (/[a-z]+\s+[a-z]+/i.test(en[name] as string))
      assert.match(ar[name] as string, /[؀-ۿ]/, `ar.${name}`);
});

test('AC19: the strings cover the preview, the tab hint and four draft statuses', () => {
  const en = Object.values(codeEditorText.en as Record<string, string>);
  for (const text of [
    'Live preview',
    'Preview shows your HTML and CSS only. Scripts do not run.',
    'Your preview appears here as you type.',
    'Too large to preview (over 1 MB).',
    'Tab adds spaces. To leave the editor, press Esc, then Tab.',
    'Draft restored from this device',
    'Draft saved on this device',
    'Could not save the draft on this device',
    'Sign in to keep a draft on this device',
  ])
    assert.ok(en.includes(text), text);
});

// --- AC20: CSS --------------------------------------------------------------

const cssRules = () => {
  const css = readFileSync(
    new URL('./styles.css', import.meta.url),
    'utf8',
  ).replace(/\/\*[\s\S]*?\*\//g, '');
  const rules: { selector: string; body: string }[] = [];
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
    rules.push({ selector: match[1].trim(), body: match[2] });
  return rules;
};
const editorRules = () =>
  cssRules().filter(({ selector }) => /code-editor|preview/.test(selector));

test('AC20: the editor and preview CSS uses tokens and logical properties only', () => {
  const rules = editorRules();
  assert.ok(
    rules.some(({ selector }) => selector.includes('.code-editor')),
    'has .code-editor rules',
  );
  for (const { selector, body } of rules) {
    assert.ok(!/#[0-9a-f]{3,8}\b/i.test(body), `${selector}: hex colour`);
    assert.ok(
      !/(^|[;\s{])(left|right|margin-left|margin-right|padding-left|padding-right)\s*:/.test(
        body,
      ),
      `${selector}: physical property`,
    );
    assert.ok(
      !/text-align\s*:\s*(left|right)\b/.test(body),
      `${selector}: physical text-align`,
    );
    assert.ok(
      !/\b(transition|animation)[\w-]*\s*:/.test(body),
      `${selector}: motion`,
    );
  }
});

test('AC20: the editor focus ring and the preview frame colours', () => {
  const rules = editorRules();
  assert.ok(
    rules.some(
      ({ selector, body }) =>
        selector.includes('.code-editor') &&
        /:focus/.test(selector) &&
        /3px solid var\(--focus\)/.test(body),
    ),
    'focus rule uses 3px solid var(--focus)',
  );
  assert.ok(
    rules.some(
      ({ selector, body }) =>
        /preview/.test(selector) &&
        /color-scheme\s*:\s*light/.test(body) &&
        /background\s*:\s*Canvas\b/.test(body),
    ),
    'preview frame sets color-scheme: light and background: Canvas',
  );
});

// --- AC21: timings ----------------------------------------------------------

test('AC21: the preview and draft delays are exported and short', () => {
  for (const [name, value] of [
    ['previewDelayMs', previewDelayMs],
    ['draftSaveDelayMs', draftSaveDelayMs],
  ] as const) {
    assert.equal(typeof value, 'number', name);
    assert.ok(value >= 150 && value <= 1000, `${name} = ${value}`);
  }
});
