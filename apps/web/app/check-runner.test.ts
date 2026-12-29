import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkCriteria,
  checkDocument,
  checkSandbox,
  checkView,
  contentBytes,
  previewDocument,
  readCheckMessage,
  settleAction,
} from './check-runner.js';
import { readFileSync, readdirSync } from 'node:fs';

const nonce = 'a1b2c3d4e5f6a7b8c9d0';

test('AC8: the sandbox allows scripts but never the same origin', () => {
  assert.equal(checkSandbox, 'allow-scripts');
  assert.ok(!checkSandbox.includes('allow-same-origin'));
});

test('AC8: the check document blocks the network and the learner scripts', () => {
  const doc = checkDocument('<h1>Hi</h1>', 'h1{color:red}', nonce);
  assert.match(doc, /default-src 'none'/);
  assert.match(doc, new RegExp(`script-src 'nonce-${nonce}'`));
  const scriptSrc = /script-src ([^;"]*)/.exec(doc)?.[1];
  assert.equal(scriptSrc, `'nonce-${nonce}'`);
  assert.ok(
    doc.indexOf('Content-Security-Policy') < doc.indexOf('<h1>Hi</h1>'),
  );
});

test('AC8: meta refresh and a closing style tag in CSS cannot escape', () => {
  const doc = checkDocument(
    '<meta http-equiv="refresh" content="0;url=https://example.test">',
    'a{}</style><script>alert(1)</script>',
    nonce,
  );
  assert.ok(!/<meta http-equiv="refresh"/i.test(doc));
  for (const tag of [
    '<META http-equiv="&#114;efresh" content="0;url=https://example.test">',
    '<meta content="a>b" http-equiv=refresh>',
    '<meta/http-equiv=refresh>',
  ])
    assert.equal(
      (checkDocument(tag, '', nonce).match(/<meta/gi) ?? []).length,
      1, // only the CSP meta
    );
  assert.ok(!doc.includes('</style><script>'));
  assert.throws(() => checkDocument('', '', 'bad nonce!'));
});

test('AC8: only the checker message shape is accepted', () => {
  const results = checkCriteria.map(({ id }) => ({ id, passed: true }));
  assert.deepEqual(
    readCheckMessage({ type: 'elzero-check', results }),
    results,
  );
  assert.equal(readCheckMessage({ type: 'other', results }), null);
  assert.equal(
    readCheckMessage({
      type: 'elzero-check',
      results: [...results.slice(1), { id: 'x', passed: true }],
    }),
    null,
  );
  assert.equal(
    readCheckMessage({
      type: 'elzero-check',
      results: results.map((r) => ({ ...r, passed: 'yes' })),
    }),
    null,
  );
});

test('AC8: an error reads as pending, never as failed', () => {
  assert.equal(checkView('pending'), 'pending');
  assert.equal(checkView('queued'), 'running');
  assert.equal(checkView('needs_review'), 'needs_review');
});

test('AC8: content size counts UTF-8 bytes', () => {
  assert.equal(contentBytes('é', 'a'), 3);
});

test('round 3: nested frames, objects and embeds are escaped like meta', () => {
  const doc = checkDocument(
    '<iframe srcdoc="&lt;meta http-equiv=refresh&gt;"></iframe><OBJECT data=x></OBJECT><embed/src=x><frame>',
    '',
    nonce,
  );
  assert.ok(!/<(iframe|object|embed|frame)\b/i.test(doc));
});

test('round 3: a rejected action settles to the offline result', async () => {
  const offline = { ok: false, error: 'unavailable' } as const;
  assert.deepEqual(
    await settleAction(() => Promise.reject(new TypeError('offline')), offline),
    offline,
  );
  assert.deepEqual(
    await settleAction(() => {
      throw new Error('sync');
    }, offline),
    offline,
  );
  assert.deepEqual(
    await settleAction(() => Promise.resolve({ ok: true }), offline),
    { ok: true },
  );
});

// #35 (35a): the live preview shares the check document's builder but runs
// no script.

const preview = previewDocument;

test('35a AC9: the preview document allows no script and no network', () => {
  const doc = preview('<h1>Hi</h1>', 'h1{color:red}');
  assert.match(doc, /default-src 'none'/);
  assert.equal(/script-src ([^;"]*)/.exec(doc)?.[1]?.trim(), "'none'");
  assert.ok(!/<script/i.test(doc));
  assert.ok(!doc.includes('nonce'));
  assert.ok(doc.includes('<h1>Hi</h1>'));
  assert.ok(doc.includes('h1{color:red}'));
  assert.ok(
    doc.indexOf('Content-Security-Policy') >= 0 &&
      doc.indexOf('Content-Security-Policy') < doc.indexOf('<h1>Hi</h1>'),
  );
});

test('35a AC9: the preview keeps the check CSP apart from script-src', () => {
  const csp = (doc: string) =>
    /content="([^"]*)"/
      .exec(doc)?.[1]
      .split(';')
      .map((d) => d.trim()) ?? [];
  const check = csp(checkDocument('', '', nonce)).filter(
    (d) => !d.startsWith('script-src'),
  );
  const own = csp(preview('', ''));
  assert.deepEqual(
    own.filter((d) => !d.startsWith('script-src')),
    check,
  );
  assert.ok(own.includes("script-src 'none'"));
});

test('35a AC10: the preview escapes the same hostile inputs', () => {
  const doc = preview(
    '<meta http-equiv="refresh" content="0;url=https://example.test">',
    'a{}</style><script>alert(1)</script>',
  );
  assert.ok(!/<meta http-equiv="refresh"/i.test(doc));
  assert.ok(!doc.includes('</style><script>'));
  for (const tag of [
    '<meta http-equiv="refresh" content="0;url=https://example.test">',
    '<META http-equiv="&#114;efresh" content="0;url=https://example.test">',
    '<meta content="a>b" http-equiv=refresh>',
    '<meta/http-equiv=refresh>',
  ])
    assert.equal(
      (preview(tag, '').match(/<meta/gi) ?? []).length,
      1, // only the CSP meta
      tag,
    );
  const nested = preview(
    '<iframe srcdoc="&lt;meta http-equiv=refresh&gt;"></iframe><OBJECT data=x></OBJECT><embed/src=x><frame>',
    '',
  );
  assert.ok(!/<(iframe|object|embed|frame)\b/i.test(nested));
});

// Source facts: no DOM harness in the repo (see milestones.test.ts).
const appDir = new URL('./', import.meta.url);
const sourceFiles = (dir: URL): URL[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? sourceFiles(new URL(`${entry.name}/`, dir))
      : /\.(ts|tsx)$/.test(entry.name) && !/\.test\.ts$/.test(entry.name)
        ? [new URL(entry.name, dir)]
        : [],
  );
const withoutComments = (text: string) =>
  text.replace(/\{?\/\*[\s\S]*?\*\/\}?/g, '').replace(/^\s*\/\/.*$/gm, '');

test('35a AC11: the sandbox stays exactly allow-scripts', () => {
  assert.equal(checkSandbox, 'allow-scripts');
  const files = sourceFiles(appDir);
  assert.ok(files.length > 10);
  // A placement project with a script needs submit events (#41): the one
  // grant beside allow-scripts, in one file, under form-action 'none'.
  const forms = `runsScript(files) ? 'allow-scripts allow-forms' : 'allow-scripts'`;
  for (const file of files) {
    let code = withoutComments(readFileSync(file, 'utf8'));
    if (file.pathname.endsWith('/_placement-project/project-frame.ts')) {
      assert.equal(code.split(forms).length, 2);
      assert.match(code, /form-action 'none'/);
      code = code.replace(forms, '');
    }
    for (const grant of [
      'allow-same-origin',
      'allow-top-navigation',
      'allow-popups',
      'allow-forms',
      'allow-modals',
    ])
      assert.ok(!code.includes(grant), `${file.pathname}: ${grant}`);
    for (const value of code.match(/sandbox=\S*/g) ?? [])
      assert.ok(
        value.startsWith('sandbox={checkSandbox}') ||
          (file.pathname.includes('/_placement-project/') &&
            /^sandbox=(\{projectSandbox\(|"\$\{projectSandbox\()/.test(value)),
        `${file.pathname}: ${value}`,
      );
  }
});

test('35a AC11: one preview iframe, sandboxed, no referrer, visible', () => {
  const tsx = readFileSync(
    new URL('./assignments/[id]/check-runner.tsx', import.meta.url),
    'utf8',
  );
  const frames = tsx.split('<iframe').length - 1;
  assert.equal(frames, 1, 'exactly one <iframe');
  const at = tsx.indexOf('<iframe');
  const tag = tsx.slice(at, tsx.indexOf('/>', at));
  assert.match(tag, /sandbox=\{checkSandbox\}/);
  assert.match(tag, /referrerPolicy="no-referrer"/);
  assert.match(tag, /srcDoc=\{/);
  assert.match(tag, /title=\{/);
  assert.ok(!/\shidden\b/.test(tag), 'the preview frame is not hidden');
  assert.match(tsx, /previewDocument\(/);
  // #109: the run's own criteria go in as the last argument.
  assert.match(
    tsx,
    /checkDocument\(\s*html,\s*css,\s*newNonce\(\),\s*\w+\s*\)/,
  );
});
