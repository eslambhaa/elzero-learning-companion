import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkCriteria,
  checkDocument,
  checkSandbox,
  checkView,
  contentBytes,
  readCheckMessage,
  settleAction,
} from './check-runner.js';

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
