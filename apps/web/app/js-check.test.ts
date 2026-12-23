import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { checksFor, type CheckCriterion } from '@elzero/shared';
import * as js from './js-check.js';
import { checkSandbox, contentBytes } from './check-runner.js';

// #125 part 125a (spec .abdy/jobs/125/spec.md §2.1, AC1-AC10): JavaScript
// checks. The learner's JS runs only in a Web Worker that a fixed harness
// starts inside the sandboxed check frame; the code arrives by postMessage,
// never in the frame's HTML. These node tests run the real harness and
// worker sources in node:vm with stand-ins for the browser (Worker, Blob,
// URL, timers). The browser-only parts (CSP enforcement in the worker, a
// real infinite loop, network refusal) are listed in build-a.md.
const nonce = 'a1b2c3d4e5f6a7b8c9d0';
type Case = { id: string; check: CheckCriterion['check'] };
const criterion = (
  id: string,
  check: Record<string, unknown>,
): CheckCriterion => ({
  id,
  en: id,
  ar: id,
  check: check as CheckCriterion['check'],
});
const cases = (criteria: CheckCriterion[]): Case[] =>
  criteria.map(({ id, check }) => ({ id, check }));

// --- the worker, built by the harness's own builder and run in node:vm ----------

type Posted = {
  type: string;
  results: { id: string; passed: boolean; reason?: string; detail?: string }[];
  output: string[];
};
function build(code: string, list: Case[]): string {
  const builder = vm.runInNewContext(`(${js.jsWorkerBuilder})`) as (
    code: string,
    cases: Case[],
  ) => string;
  return builder(code, list);
}
function runWorker(code: string, criteria: CheckCriterion[]): Posted {
  const posted: Posted[] = [];
  // postMessage clones its data, so the test sees this realm's objects.
  const context = vm.createContext({
    postMessage: (message: Posted) => posted.push(structuredClone(message)),
    structuredClone,
  });
  (context as { self?: unknown }).self = context;
  vm.runInContext(build(code, cases(criteria)), context, { timeout: 2000 });
  assert.equal(posted.length, 1, 'one result message');
  return posted[0];
}
const result = (code: string, check: Record<string, unknown>) =>
  runWorker(code, [criterion('js-case', check)]).results[0];

test('AC1: the JS check frame has exactly sandbox="allow-scripts" and the §2.1 CSP', () => {
  assert.equal(checkSandbox, 'allow-scripts');
  const doc = js.jsCheckDocument(nonce);
  const policy = /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(
    doc,
  )?.[1];
  assert.equal(
    policy,
    `default-src 'none'; script-src 'nonce-${nonce}'; worker-src blob:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'`,
  );
  assert.doesNotMatch(doc, /unsafe-eval/);
  assert.doesNotMatch(doc, /allow-same-origin/);
  assert.doesNotMatch(doc, /connect-src/, 'connect-src falls back to none');
  assert.doesNotMatch(doc, /https?:\/\//, 'no external URL');
  assert.equal((doc.match(/<script\b/g) ?? []).length, 1, 'one script');
  assert.ok(doc.includes(`<script nonce="${nonce}">`));
  assert.ok(
    doc.indexOf('Content-Security-Policy') < doc.indexOf('<script'),
    'the CSP comes first',
  );
  assert.throws(() => js.jsCheckDocument('short'), /Invalid nonce/);
  assert.throws(() => js.jsCheckDocument(`${nonce}"><x`), /Invalid nonce/);
});

test('AC1: the learner code never appears in the frame HTML; it goes by postMessage', () => {
  assert.equal(js.jsCheckDocument.length, 1, 'the document takes no code');
  const code = 'console.log("LEARNER-CODE-7781")';
  const run = js.jsRunMessage(code, checksFor('javascript.assignment-001'));
  assert.equal(run.type, 'elzero-js-run');
  assert.equal(run.code, code);
  assert.deepEqual(
    run.cases,
    checksFor('javascript.assignment-001').map(({ id, check }) => ({
      id,
      check,
    })),
    'only ids and checks, never labels',
  );
  assert.doesNotMatch(js.jsCheckDocument(nonce), /LEARNER-CODE/);
});

test('AC2: the harness never evals, builds functions or injects code into the frame, and has no raw "<"', () => {
  const sources = [js.jsHarnessScript, js.jsWorkerBuilder];
  for (const source of sources) {
    assert.doesNotMatch(source, /\beval\s*\(/);
    assert.doesNotMatch(source, /new\s+Function/);
    assert.doesNotMatch(source, /\bFunction\s*\(/);
    assert.doesNotMatch(source, /setTimeout\s*\(\s*['"`]/, 'no string timer');
    assert.doesNotMatch(
      source,
      /innerHTML|outerHTML|insertAdjacentHTML|document\.write|createElement\s*\(\s*['"]script/,
    );
  }
  assert.match(js.jsHarnessScript, /new Worker\(/);
  assert.match(js.jsHarnessScript, /new Blob\(/);
  assert.equal(
    js.jsHarnessScript.includes('<'),
    false,
    'nothing in the script can close it or open markup',
  );
  const doc = js.jsCheckDocument(nonce);
  assert.ok(doc.includes(js.jsHarnessScript));
});

test('AC8: js-console exact and trimmed, with numbers, booleans, null, arrays and objects', () => {
  const program = [
    'console.log("Hello");',
    'console.log(1, 2.5, -3);',
    'console.log(true, false, null, undefined);',
    "console.log([1, 'a', [2]], { a: 1, 'b-c': 'x', d: [] , e: {} });",
    'console.log("  padded  ");',
  ].join('\n');
  const lines = [
    'Hello',
    '1 2.5 -3',
    'true false null undefined',
    "[1, 'a', [2]] { a: 1, 'b-c': 'x', d: [], e: {} }",
    '  padded  ',
  ];
  const exact = result(program, {
    kind: 'js-console',
    expectLines: lines,
    match: 'exact',
  });
  assert.equal(exact.passed, true, JSON.stringify(exact));
  const trimmed = result(program, {
    kind: 'js-console',
    expectLines: [...lines.slice(0, 4), 'padded'],
    match: 'trimmed',
  });
  assert.equal(trimmed.passed, true);
  const notTrimmed = result(program, {
    kind: 'js-console',
    expectLines: [...lines.slice(0, 4), 'padded'],
    match: 'exact',
  });
  assert.equal(notTrimmed.passed, false);
  assert.equal(notTrimmed.reason, 'outputDiffers');
  assert.equal(
    result(program, {
      kind: 'js-console',
      expectLines: lines.slice(0, 4),
      match: 'exact',
    }).passed,
    false,
    'an extra line fails',
  );
  assert.equal(
    result('', { kind: 'js-console', expectLines: [], match: 'exact' }).passed,
    true,
  );
  const nested = runWorker(
    'console.log({ a: { b: { c: { d: 1 } } } }, [[[[1]]]], function named() {}, "x\'y");',
    [
      criterion('js-case', {
        kind: 'js-console',
        expectLines: [],
        match: 'exact',
      }),
    ],
  );
  assert.equal(
    nested.output[0],
    "{ a: { b: { c: [Object] } } } [[[[Array]]]] [Function named] x'y",
  );
});

test('AC9: js-call finds function f, const f = () =>, and let f = function', () => {
  const check = { kind: 'js-call', name: 'f', args: [2, 3], expect: 5 };
  for (const code of [
    'function f(a, b) { return a + b; }',
    'const f = (a, b) => a + b;',
    'let f = function (a, b) { return a + b; };',
    'var f = (a, b) => a + b;',
  ])
    assert.equal(result(code, check).passed, true, code);
});

test('AC9: a missing name fails with "not found"; a non-function too', () => {
  const check = { kind: 'js-call', name: 'f', args: [], expect: 1 };
  for (const code of ['function g() { return 1; }', 'const f = 1;', ''])
    assert.deepEqual(
      result(code, check),
      { id: 'js-case', passed: false, reason: 'notFound' },
      code,
    );
  const [row] = js.jsCaseRows(
    [{ id: 'js-case', passed: false, reason: 'notFound' }],
    [criterion('js-case', check)],
    'en',
  );
  assert.equal(row.message, 'Function f was not found');
  const [ar] = js.jsCaseRows(
    [{ id: 'js-case', passed: false, reason: 'notFound' }],
    [criterion('js-case', check)],
    'ar',
  );
  assert.ok(ar.message?.includes('f'));
  assert.notEqual(ar.message, row.message);
});

test('AC9: deep-equal uses JSON semantics on the returned value', () => {
  const call = (code: string, expect: unknown, args: unknown[] = []) =>
    result(code, { kind: 'js-call', name: 'f', args, expect });
  assert.equal(
    call('const f = () => ({ b: [1, { c: null }], a: "x" });', {
      a: 'x',
      b: [1, { c: null }],
    }).passed,
    true,
    'key order does not matter',
  );
  assert.equal(call('const f = () => [1, 2];', [1, 2]).passed, true);
  assert.equal(call('const f = () => [1, 2];', [2, 1]).passed, false);
  assert.equal(call('const f = () => "5";', 5).passed, false, 'no coercion');
  assert.equal(
    call('const f = () => ({ a: 1 });', { a: 1, b: 2 }).passed,
    false,
  );
  assert.equal(
    call('const f = () => ({ a: 1, b: undefined });', { a: 1 }).passed,
    true,
    'an undefined key is left out, as in JSON',
  );
  assert.equal(call('const f = () => null;', null).passed, true);
  assert.equal(call('const f = (x) => x * 2;', 8, [4]).passed, true);
  const wrong = call('const f = () => [3];', [4]);
  assert.equal(wrong.reason, 'returned');
  assert.equal(wrong.detail, '[3]');
  const fn = call('const f = () => () => 1;', null);
  assert.equal(fn.passed, false);
  assert.equal(fn.reason, 'notComparable', 'a function cannot be cloned');
  assert.equal(
    call('const f = (a) => { a.push(9); return a; };', [1, 9], [[1]]).passed,
    true,
  );
});

test('AC9: a thrown error fails the case with its message, truncated to 300 characters', () => {
  const thrown = result('function f() { throw new Error("boom"); }', {
    kind: 'js-call',
    name: 'f',
    args: [],
    expect: 1,
  });
  assert.deepEqual(thrown, {
    id: 'js-case',
    passed: false,
    reason: 'threw',
    detail: 'boom',
  });
  const long = result(
    `function f() { throw new Error("${'x'.repeat(400)}"); }`,
    {
      kind: 'js-call',
      name: 'f',
      args: [],
      expect: 1,
    },
  );
  assert.equal(long.detail?.length, 300);
  const top = result(
    'throw new TypeError("top");\nfunction f() { return 1; }',
    {
      kind: 'js-call',
      name: 'f',
      args: [],
      expect: 1,
    },
  );
  assert.equal(top.passed, false);
  assert.equal(top.reason, 'codeThrew');
  assert.equal(top.detail, 'top');
});

test('AC10: js-throws passes only when the call throws', () => {
  const check = { kind: 'js-throws', name: 'f', args: ['x'] };
  assert.equal(
    result(
      'function f(v) { if (typeof v !== "number") throw new Error("no"); }',
      check,
    ).passed,
    true,
  );
  const quiet = result('function f() { return 1; }', check);
  assert.equal(quiet.passed, false);
  assert.equal(quiet.reason, 'didNotThrow');
  assert.equal(result('', check).reason, 'notFound');
});

test('AC6: console capture stops at 200 lines and 64 KB with an "(output cut)" marker', () => {
  const many = runWorker('for (let i = 0; i < 500; i++) console.log(i);', [
    criterion('js-case', {
      kind: 'js-console',
      expectLines: [],
      match: 'exact',
    }),
  ]);
  assert.equal(many.output.length, js.jsOutputLimits.lines + 1);
  assert.equal(many.output[0], '0');
  assert.equal(many.output[199], '199');
  assert.equal(many.output[200], js.jsOutputCut);
  assert.equal(js.jsOutputCut, '(output cut)');
  const big = runWorker(
    'for (let i = 0; i < 10; i++) console.log("y".repeat(10000));',
    [
      criterion('js-case', {
        kind: 'js-console',
        expectLines: [],
        match: 'exact',
      }),
    ],
  );
  const chars = big.output.slice(0, -1).reduce((n, line) => n + line.length, 0);
  assert.ok(chars <= js.jsOutputLimits.chars, String(chars));
  assert.equal(big.output.at(-1), js.jsOutputCut);
  assert.equal(js.jsOutputLimits.chars, 65536);
});

test('AC4: learner code that touches the network, storage or the parent still reports its cases', () => {
  const code = [
    'try { fetch("https://example.com"); } catch (e) {}',
    'try { new WebSocket("wss://example.com"); } catch (e) {}',
    'try { importScripts("https://example.com/x.js"); } catch (e) {}',
    'try { document.cookie; } catch (e) {}',
    'try { localStorage.getItem("x"); } catch (e) {}',
    'try { parent.document; } catch (e) {}',
    'function f() { return 1; }',
  ].join('\n');
  const posted = runWorker(code, [
    criterion('js-a', { kind: 'js-call', name: 'f', args: [], expect: 1 }),
    criterion('js-b', { kind: 'js-console', expectLines: [], match: 'exact' }),
  ]);
  assert.deepEqual(
    posted.results.map((r) => [r.id, r.passed]),
    [
      ['js-a', true],
      ['js-b', true],
    ],
  );
});

test('AC2: a case name is only ever an identifier from the catalog', () => {
  assert.throws(
    () =>
      build('', [
        {
          id: 'js-a',
          check: { kind: 'js-call', name: 'f(); evil()', args: [], expect: 1 },
        } as unknown as Case,
      ]),
    /name/i,
  );
});

// --- the harness, run in node:vm with stand-ins for Worker, Blob and URL ----------

type Sent = {
  type: string;
  status?: string;
  results?: Posted['results'];
  output?: string[];
};
function harness(mode: 'run' | 'refuse' | 'hang' | 'loadError') {
  const toParent: Sent[] = [];
  const parent = {
    postMessage: (message: Sent) => toParent.push(structuredClone(message)),
  };
  const listeners: ((event: { source: unknown; data: unknown }) => void)[] = [];
  const timers: { run: () => void; ms: number; cleared: boolean }[] = [];
  const blobs = new Map<string, string>();
  const workers: { terminated: boolean }[] = [];
  class FakeWorker {
    onmessage: ((event: { data: unknown }) => void) | null = null;
    onerror:
      | ((event: { message?: string; preventDefault: () => void }) => void)
      | null = null;
    terminated = false;
    constructor(url: string) {
      if (mode === 'refuse') throw new Error('SecurityError');
      workers.push(this);
      const source = blobs.get(url) ?? '';
      setImmediate(() => {
        if (this.terminated) return;
        if (mode === 'hang') return;
        if (mode === 'loadError') {
          this.onerror?.({ preventDefault: () => undefined });
          return;
        }
        const posted: unknown[] = [];
        const context = vm.createContext({
          postMessage: (m: unknown) => posted.push(structuredClone(m)),
          structuredClone,
        });
        (context as { self?: unknown }).self = context;
        try {
          vm.runInContext(source, context, { timeout: 2000 });
        } catch (error) {
          this.onerror?.({
            message: `Uncaught ${String(error)}`,
            preventDefault: () => undefined,
          });
          return;
        }
        for (const data of posted)
          this.onmessage?.({ data: structuredClone(data) });
      });
    }
    terminate() {
      this.terminated = true;
    }
  }
  const context = vm.createContext({
    parent,
    window: {
      addEventListener: (type: string, f: (typeof listeners)[number]) => {
        if (type === 'message') listeners.push(f);
      },
      removeEventListener: (type: string, f: (typeof listeners)[number]) => {
        const at = listeners.indexOf(f);
        if (at >= 0) listeners.splice(at, 1);
      },
    },
    Worker: FakeWorker,
    Blob: class {
      text: string;
      constructor(parts: string[]) {
        this.text = parts.join('');
      }
    },
    URL: {
      createObjectURL: (blob: { text: string }) => {
        const url = `blob:fake/${blobs.size + 1}`;
        blobs.set(url, blob.text);
        return url;
      },
      revokeObjectURL: () => undefined,
    },
    setTimeout: (run: () => void, ms: number) => {
      timers.push({ run, ms, cleared: false });
      return timers.length;
    },
    clearTimeout: (id: number) => {
      if (timers[id - 1]) timers[id - 1].cleared = true;
    },
  });
  vm.runInContext(js.jsHarnessScript, context);
  return {
    toParent,
    timers,
    workers,
    send(data: unknown, source: unknown = parent) {
      for (const listener of [...listeners]) listener({ source, data });
    },
  };
}
const settle = () => new Promise((resolve) => setImmediate(resolve));
const twoCases = [
  criterion('js-a', { kind: 'js-call', name: 'f', args: [], expect: 1 }),
  criterion('js-b', {
    kind: 'js-console',
    expectLines: ['hi'],
    match: 'exact',
  }),
];

test('AC1: the harness says it is ready, then takes one run message from its parent only', async () => {
  const h = harness('run');
  assert.deepEqual(h.toParent, [{ type: 'elzero-js-ready' }]);
  h.send(js.jsRunMessage('function f() { return 1; }', twoCases), {});
  h.send({ type: 'other' });
  await settle();
  assert.equal(h.workers.length, 0, 'nothing from another window');
  h.send(
    js.jsRunMessage('function f() { return 1; } console.log("hi");', twoCases),
  );
  h.send(js.jsRunMessage('function f() { return 2; }', twoCases));
  await settle();
  await settle();
  assert.equal(h.workers.length, 1, 'one run only');
  assert.equal(h.toParent.length, 2);
  const done = h.toParent[1];
  assert.equal(done.type, 'elzero-js-check');
  assert.equal(done.status, 'done');
  assert.deepEqual(
    done.results?.map((r) => [r.id, r.passed]),
    [
      ['js-a', true],
      ['js-b', true],
    ],
  );
  assert.deepEqual(done.output, ['hi']);
  assert.equal(h.workers[0].terminated, true, 'the worker is ended');
});

test('AC3: the harness ends the worker after 5 s and reports a timeout', async () => {
  const h = harness('hang');
  h.send(js.jsRunMessage('while (true) {}', twoCases));
  await settle();
  assert.equal(js.jsTimeoutMs, 5000);
  const timer = h.timers.find((t) => !t.cleared);
  assert.ok(timer, 'a timer');
  assert.equal(timer.ms, js.jsTimeoutMs);
  timer.run();
  assert.equal(h.workers[0].terminated, true);
  assert.deepEqual(h.toParent.at(-1), {
    type: 'elzero-js-check',
    status: 'timeout',
  });
  timer.run();
  assert.equal(h.toParent.length, 2, 'reported once');
});

test('§2.1: a syntax error fails every case with its message', async () => {
  const h = harness('run');
  h.send(js.jsRunMessage('function f( {', twoCases));
  await settle();
  await settle();
  const done = h.toParent.at(-1);
  assert.equal(done?.status, 'done');
  assert.deepEqual(
    done?.results?.map((r) => [r.id, r.passed, r.reason]),
    [
      ['js-a', false, 'syntax'],
      ['js-b', false, 'syntax'],
    ],
  );
  assert.match(String(done?.results?.[0].detail), /SyntaxError/);
  const [row] = js.jsCaseRows(done!.results!, twoCases, 'en');
  // The sentence and the run's detail come apart (review 125 round 1, 1).
  assert.equal(row.message, 'Your code has a syntax error:');
  assert.match(String(row.detail), /SyntaxError/);
});

test('§2.1: a browser that refuses the worker gives "unsupported" (pending), never failed', async () => {
  for (const mode of ['refuse', 'loadError'] as const) {
    const h = harness(mode);
    h.send(js.jsRunMessage('function f() { return 1; }', twoCases));
    await settle();
    await settle();
    assert.deepEqual(
      h.toParent.at(-1),
      { type: 'elzero-js-check', status: 'unsupported' },
      mode,
    );
    const read = js.readJsCheckMessage(h.toParent.at(-1), twoCases);
    assert.ok(read);
    assert.deepEqual(js.jsOutcome(read), {
      outcome: 'error',
      notice: 'unsupported',
    });
  }
});

// --- the parent side ------------------------------------------------------------------

const done = (results: unknown, output: unknown = []) => ({
  type: 'elzero-js-check',
  status: 'done',
  results,
  output,
});

test('AC5: readJsCheckMessage accepts exactly the run ids, each once', () => {
  const good = done([
    { id: 'js-b', passed: false, reason: 'outputDiffers' },
    { id: 'js-a', passed: true },
  ]);
  const read = js.readJsCheckMessage(good, twoCases);
  assert.deepEqual(read, {
    status: 'done',
    results: [
      { id: 'js-a', passed: true },
      { id: 'js-b', passed: false, reason: 'outputDiffers' },
    ],
    output: [],
  });
  for (const bad of [
    null,
    'x',
    { type: 'elzero-check', results: [] },
    { type: 'elzero-js-check', status: 'other' },
    done([{ id: 'js-a', passed: true }]),
    done([
      { id: 'js-a', passed: true },
      { id: 'js-a', passed: true },
    ]),
    done([
      { id: 'js-a', passed: true },
      { id: 'js-z', passed: true },
    ]),
    done([
      { id: 'js-a', passed: 'yes' },
      { id: 'js-b', passed: true },
    ]),
    done(
      [
        { id: 'js-a', passed: true },
        { id: 'js-b', passed: true },
      ],
      [1],
    ),
  ])
    assert.equal(
      js.readJsCheckMessage(bad, twoCases),
      null,
      JSON.stringify(bad),
    );
});

test('AC5: the run gate takes the ready and the result only from the run frame, the result once', () => {
  const frame = {};
  const gate = js.createJsRunGate(() => frame, twoCases);
  const result = done([
    { id: 'js-a', passed: true },
    { id: 'js-b', passed: true },
  ]);
  assert.equal(
    gate.read({ source: {}, data: { type: 'elzero-js-ready' } }),
    null,
  );
  assert.deepEqual(
    gate.read({ source: frame, data: { type: 'elzero-js-ready' } }),
    {
      kind: 'ready',
    },
  );
  assert.equal(
    gate.read({ source: frame, data: { type: 'elzero-js-ready' } }),
    null,
    'ready once',
  );
  assert.equal(gate.read({ source: {}, data: result }), null, 'another window');
  assert.equal(
    gate.read({ source: frame, data: done([{ id: 'js-a', passed: true }]) }),
    null,
  );
  const first = gate.read({ source: frame, data: result });
  assert.equal(first?.kind, 'result');
  assert.equal(
    gate.read({ source: frame, data: result }),
    null,
    'second message',
  );
});

test('AC6: the parent re-applies the output limits and keeps text as text', () => {
  const long = Array.from({ length: 300 }, (_, i) => String(i));
  const read = js.readJsCheckMessage(
    done(
      [
        { id: 'js-a', passed: true },
        { id: 'js-b', passed: true, detail: 'y'.repeat(500) },
      ],
      long,
    ),
    twoCases,
  );
  assert.ok(read && read.status === 'done');
  assert.equal(read.output.length, 201);
  assert.equal(read.output[200], js.jsOutputCut);
  assert.equal(read.results[1].detail?.length, 300);
  assert.deepEqual(js.limitJsOutput(['<script>alert(1)</script>']), [
    '<script>alert(1)</script>',
  ]);
});

test('AC3 §2.5: a timeout and an unsupported browser report an error (pending); a run reports passed or failed', () => {
  assert.deepEqual(js.jsOutcome({ status: 'timeout' }), {
    outcome: 'error',
    notice: 'timeout',
  });
  assert.deepEqual(
    js.jsOutcome({
      status: 'done',
      results: [
        { id: 'js-a', passed: true },
        { id: 'js-b', passed: true },
      ],
      output: [],
    }),
    { outcome: 'passed', notice: null },
  );
  assert.deepEqual(
    js.jsOutcome({
      status: 'done',
      results: [
        { id: 'js-a', passed: true },
        { id: 'js-b', passed: false },
      ],
      output: [],
    }),
    { outcome: 'failed', notice: null },
  );
  assert.equal(
    js.jsCheckText.en.timeout,
    'Your code took too long — check for a loop that never ends.',
  );
});

test('AC14: the check size counts html + css + script bytes', () => {
  assert.equal(contentBytes('ab', 'c'), 3);
  assert.equal(contentBytes('ab', 'c', 'déf'), 7);
});

test('AC15 AC16: the JS copy has the same keys in en and ar, and never says "passed the assignment"', () => {
  const en = js.jsCheckText.en;
  const ar = js.jsCheckText.ar;
  assert.deepEqual(Object.keys(ar).sort(), Object.keys(en).sort());
  for (const key of Object.keys(en) as (keyof typeof en)[]) {
    assert.ok(String(en[key]).trim(), `en ${key}`);
    assert.ok(String(ar[key]).trim(), `ar ${key}`);
    assert.notEqual(ar[key], en[key], `ar ${key} is translated`);
  }
  const all = JSON.stringify(js.jsCheckText);
  assert.doesNotMatch(all, /passed the assignment|assignment passed/i);
  assert.equal(en.script, 'JavaScript');
});
