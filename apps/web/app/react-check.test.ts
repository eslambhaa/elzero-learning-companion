import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { checksFor, type CheckCriterion } from '@elzero/shared';
import * as js from './js-check.js';
import * as react from './react-check.js';
import { checkDocument } from './check-runner.js';
import {
  reactRuntime,
  reactRuntimeVersions,
} from './sandbox/react-runtime.generated.js';

// #125 part 125b (spec .abdy/jobs/125/spec.md §2.3, AC17-AC21): React
// exercises, first render only. The page turns the learner's JSX into JS
// with sucrase (string to string, nothing runs), then posts the code and the
// React runtime (built from the installed react / react-dom, see
// scripts/build-sandbox-react.mjs) to the same sandboxed check frame as
// 125a. Its harness starts one blob Worker that renders each case's
// component to static markup; the harness parses the markup with DOMParser
// (an inert document) and runs the DOM checks on it. These node tests run
// the real harness and worker sources in node:vm, with stand-ins for
// Worker, Blob, URL, timers and DOMParser (a small markup parser below).
// The browser-only parts are listed in build-b.md.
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
const renderCheck = (
  component: string,
  props: Record<string, unknown>,
  check: Record<string, unknown>,
) => ({ kind: 'react-render', component, props, check });
const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');

// --- a minimal markup parser and DOM, for DOMParser in node:vm -----------------

type Child = FakeElement | string;
class FakeElement {
  readonly childNodes: Child[] = [];
  constructor(
    readonly localName: string,
    readonly attributes: Record<string, string>,
  ) {}
  get tagName() {
    return this.localName.toUpperCase();
  }
  get textContent(): string {
    return this.childNodes
      .map((c) => (typeof c === 'string' ? c : c.textContent))
      .join('');
  }
  getAttribute(name: string) {
    return Object.hasOwn(this.attributes, name) ? this.attributes[name] : null;
  }
  hasAttribute(name: string) {
    return Object.hasOwn(this.attributes, name);
  }
  descendants(): FakeElement[] {
    return this.childNodes
      .filter((c): c is FakeElement => typeof c !== 'string')
      .flatMap((c) => [c, ...c.descendants()]);
  }
  getElementsByTagName(tag: string) {
    const name = tag.toLowerCase();
    return this.descendants().filter(
      (e) => name === '*' || e.localName === name,
    );
  }
}
const voids = new Set(
  'area base br col embed hr img input link meta source track wbr'.split(' '),
);
const entities: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  '#x27': "'",
  '#39': "'",
};
const decode = (text: string) =>
  text.replace(/&(amp|lt|gt|quot|#x27|#39);/g, (_, e: string) => entities[e]);
// Parses the well-formed markup renderToStaticMarkup writes into
// html > (head, body > markup), as an HTML parser would for a fragment.
function parseMarkup(markup: string) {
  const html = new FakeElement('html', {});
  const head = new FakeElement('head', {});
  const body = new FakeElement('body', {});
  html.childNodes.push(head, body);
  const stack = [body];
  const token =
    /<\/([a-z][a-z0-9-]*)\s*>|<([a-z][a-z0-9-]*)((?:\s+[^\s=/>]+(?:="[^"]*")?)*)\s*(\/?)>|([^<]+)/gi;
  for (const m of markup.matchAll(token)) {
    const top = stack.at(-1)!;
    if (m[1]) {
      const at = stack.map((e) => e.localName).lastIndexOf(m[1].toLowerCase());
      if (at > 0) stack.length = at;
    } else if (m[2]) {
      const attributes: Record<string, string> = {};
      for (const a of (m[3] ?? '').matchAll(/([^\s=/>]+)(?:="([^"]*)")?/g))
        attributes[a[1]] = decode(a[2] ?? '');
      const el = new FakeElement(m[2].toLowerCase(), attributes);
      top.childNodes.push(el);
      if (!m[4] && !voids.has(el.localName)) stack.push(el);
    } else if (m[5]) top.childNodes.push(decode(m[5]));
  }
  return {
    readyState: 'complete',
    styleSheets: [],
    documentElement: html,
    body,
    getElementsByTagName: (tag: string) =>
      [html, ...html.descendants()].filter(
        (e) => tag === '*' || e.localName === tag.toLowerCase(),
      ),
  };
}
class FakeDOMParser {
  parseFromString(markup: string, type: string) {
    assert.equal(type, 'text/html');
    return parseMarkup(markup);
  }
}

// --- the worker, built by the React harness's builder and run in node:vm ------

type Posted = {
  type: string;
  results: {
    id: string;
    passed: boolean;
    reason?: string;
    detail?: string;
    markup?: string;
  }[];
  output: string[];
};
function build(code: string, list: Case[], runtime: string): string {
  const builder = vm.runInNewContext(`(${react.reactWorkerBuilder})`) as (
    code: string,
    cases: Case[],
    runtime: string,
  ) => string;
  return builder(code, list, runtime);
}
function workerContext(posted: unknown[]) {
  const context = vm.createContext({
    postMessage: (message: unknown) => posted.push(structuredClone(message)),
    structuredClone,
    setTimeout,
    clearTimeout,
  });
  (context as { self?: unknown }).self = context;
  return context;
}
function runWorker(code: string, criteria: CheckCriterion[]): Posted {
  const posted: Posted[] = [];
  vm.runInContext(
    build(code, cases(criteria), reactRuntime),
    workerContext(posted),
    { timeout: 5000 },
  );
  assert.equal(posted.length, 1, 'one result message');
  assert.equal(posted[0].type, 'elzero-react-result');
  return posted[0];
}
// The code as the page sends it: through the real JSX transform.
async function transformed(source: string) {
  const prepared = await react.prepareReactRun(source);
  assert.equal(prepared.status, 'ready', JSON.stringify(prepared));
  return (prepared as { code: string }).code;
}

const greeting = `function Greeting({ name }) {
  return <section><h1 className="title">Hello {name}</h1><p>Welcome</p></section>;
}`;

test('AC17: JSX becomes a JS string in the page; nothing in it runs', async () => {
  const g = globalThis as { __elzeroRan?: unknown };
  delete g.__elzeroRan;
  const prepared = await react.prepareReactRun(
    `globalThis.__elzeroRan = true;\nconst App = () => <p>{1 + 1}</p>;`,
  );
  assert.equal(prepared.status, 'ready');
  const { code, runtime } = prepared as { code: string; runtime: string };
  assert.equal(typeof code, 'string');
  assert.match(code, /React\.createElement\('p', null, 1 \+ 1\)/);
  assert.doesNotMatch(code, /<p>/, 'no JSX left');
  assert.equal(g.__elzeroRan, undefined, 'the transform never runs the code');
  assert.equal(runtime, reactRuntime, 'the runtime is the generated one');
  // import / export become require / exports for the worker's shim.
  const module = await transformed(
    `import React, { useState } from 'react';\nexport default function App() { const [n] = useState(2); return <b>{n}</b>; }`,
  );
  assert.match(module, /require\('react'\)/);
  assert.match(module, /exports\.default = App/);
});

test('AC17: a JSX syntax error stays in the page and fails every case with its message', async () => {
  const prepared = await react.prepareReactRun('const App = () => <div>;');
  assert.equal(prepared.status, 'syntax');
  const message = (prepared as { message: string }).message;
  assert.ok(message.length > 0 && message.length <= 300);
  const two = [
    criterion(
      'react-a',
      renderCheck('App', {}, { kind: 'any-element', tags: ['div'] }),
    ),
    criterion(
      'react-b',
      renderCheck('App', {}, { kind: 'element-text', tag: 'div' }),
    ),
  ];
  const result = react.reactSyntaxMessage(two, message);
  assert.deepEqual(result, {
    status: 'done',
    results: [
      { id: 'react-a', passed: false, reason: 'syntax', detail: message },
      { id: 'react-b', passed: false, reason: 'syntax', detail: message },
    ],
    output: [],
  });
  assert.deepEqual(js.jsOutcome(result), { outcome: 'failed', notice: null });
  const [row] = js.jsCaseRows(result.results, two, 'en');
  assert.equal(row.message, 'Your code has a syntax error:');
  assert.equal(row.detail, message);
});

test('§2.1: a page that cannot load the transform or the runtime gives "unsupported" (pending)', async () => {
  const prepared = await react.prepareReactRun('const App = () => <p />;', () =>
    Promise.reject(new Error('ChunkLoadError')),
  );
  assert.deepEqual(prepared, { status: 'unsupported' });
});

test('AC17: react-check.ts loads sucrase and the runtime by dynamic import only and never runs code', () => {
  const source = read('./react-check.ts');
  assert.match(source, /import\(\s*'sucrase'\s*\)/);
  assert.match(
    source,
    /import\(\s*'\.\/sandbox\/react-runtime\.generated'\s*\)/,
  );
  assert.doesNotMatch(
    source,
    /^import [^;]*from\s+'sucrase'/m,
    'no static import',
  );
  assert.doesNotMatch(
    source,
    /^import [^;]*from\s+'\.\/sandbox\/react-runtime\.generated'/m,
  );
  assert.doesNotMatch(source, /\beval\s*\(|new\s+Function|\bFunction\s*\(/);
  // The transform's output is only ever read as .code (a string).
  const calls = [...source.matchAll(/\btransform\(/g)];
  assert.equal(calls.length, 1, 'one transform call');
  assert.match(source, /transform\([^)]*\)\.code/);
});

test('AC18: react-render renders the component with its props to static markup', async () => {
  const code = await transformed(greeting);
  const posted = runWorker(code, [
    criterion(
      'react-h1',
      renderCheck(
        'Greeting',
        { name: 'Sara' },
        { kind: 'element-count', tag: 'h1', min: 1 },
      ),
    ),
  ]);
  assert.deepEqual(posted.results, [
    {
      id: 'react-h1',
      passed: false,
      markup:
        '<section><h1 class="title">Hello Sara</h1><p>Welcome</p></section>',
    },
  ]);
});

test('AC18: hooks render their first state; effects and handlers do not run', async () => {
  const code = await transformed(`import { useState, useEffect } from 'react';
export function Counter({ start }) {
  const [n, setN] = useState(start);
  useEffect(() => { throw new Error('effects do not run'); });
  return <button onClick={() => setN(n + 1)}>{n}</button>;
}`);
  const [r] = runWorker(code, [
    criterion(
      'react-c',
      renderCheck(
        'Counter',
        { start: 4 },
        { kind: 'element-text', tag: 'button' },
      ),
    ),
  ]).results;
  assert.equal(r.markup, '<button>4</button>');
});

test('AC18: export default, const and React.memo components are found by name', async () => {
  for (const source of [
    'export default function App() { return <i>x</i>; }',
    'const App = () => <i>x</i>;',
    'let App = function () { return <i>x</i>; };',
    'const App = React.memo(function Inner() { return <i>x</i>; });',
  ]) {
    const [r] = runWorker(await transformed(source), [
      criterion(
        'react-x',
        renderCheck('App', {}, { kind: 'any-element', tags: ['i'] }),
      ),
    ]).results;
    assert.equal(r.markup, '<i>x</i>', source);
  }
});

test('AC18: a component that throws fails the case with its message; a missing one is not found', async () => {
  const code =
    await transformed(`function Broken() { throw new Error('boom: ' + 'x'.repeat(400)); }
function Fine() { return <p>ok</p>; }`);
  const results = runWorker(code, [
    criterion(
      'react-a',
      renderCheck('Broken', {}, { kind: 'any-element', tags: ['p'] }),
    ),
    criterion(
      'react-b',
      renderCheck('Missing', {}, { kind: 'any-element', tags: ['p'] }),
    ),
    criterion(
      'react-c',
      renderCheck('Fine', {}, { kind: 'any-element', tags: ['p'] }),
    ),
  ]).results;
  assert.equal(results[0].reason, 'renderThrew');
  assert.match(String(results[0].detail), /^boom: x+$/);
  assert.equal(results[0].detail?.length, 300);
  assert.deepEqual(results[1], {
    id: 'react-b',
    passed: false,
    reason: 'componentNotFound',
  });
  assert.equal(results[2].markup, '<p>ok</p>');
  const rows = js.jsCaseRows(
    results,
    [
      criterion(
        'react-a',
        renderCheck('Broken', {}, { kind: 'any-element', tags: ['p'] }),
      ),
      criterion(
        'react-b',
        renderCheck('Missing', {}, { kind: 'any-element', tags: ['p'] }),
      ),
    ],
    'en',
  );
  assert.equal(rows[0].message, 'Rendering the component threw an error:');
  assert.match(String(rows[0].detail), /^boom/);
  assert.equal(rows[1].message, 'Component Missing was not found');
  const ar = js.jsCaseRows(
    results.slice(1, 2),
    [
      criterion(
        'react-b',
        renderCheck('Missing', {}, { kind: 'any-element', tags: ['p'] }),
      ),
    ],
    'ar',
  );
  assert.equal(ar[0].message, 'لم نجد component اسمه Missing');
});

test('AC18: code that throws at the top, or imports anything but react, fails every case', async () => {
  for (const [source, message] of [
    ['throw new Error("top");', 'top'],
    [
      `import axios from 'axios';\nconst App = () => <p />;`,
      'Only react can be imported here',
    ],
  ] as const) {
    const results = runWorker(await transformed(source), [
      criterion(
        'react-a',
        renderCheck('App', {}, { kind: 'any-element', tags: ['p'] }),
      ),
    ]).results;
    assert.deepEqual(results, [
      { id: 'react-a', passed: false, reason: 'codeThrew', detail: message },
    ]);
  }
});

test('AC6 AC18: rendered markup over 64 KB fails the case; console output is captured', async () => {
  const code = await transformed(`console.log('hi', 2);
const Big = () => <p>{'x'.repeat(70000)}</p>;`);
  const posted = runWorker(code, [
    criterion(
      'react-a',
      renderCheck('Big', {}, { kind: 'any-element', tags: ['p'] }),
    ),
  ]);
  assert.deepEqual(posted.results, [
    { id: 'react-a', passed: false, reason: 'tooLarge' },
  ]);
  assert.deepEqual(posted.output, ['hi 2']);
});

test('AC4: network, storage and parent touches in a component still report the case', async () => {
  const code = await transformed(`function App() {
  let notes = [];
  for (const touch of [
    () => fetch('https://example.com'),
    () => new WebSocket('wss://example.com'),
    () => importScripts('https://example.com/x.js'),
    () => document.cookie,
    () => localStorage.getItem('x'),
    () => parent.document,
  ]) { try { touch(); notes.push('ran'); } catch (e) { notes.push('refused'); } }
  return <ul>{notes.map((n, i) => <li key={i}>{n}</li>)}</ul>;
}`);
  const [r] = runWorker(code, [
    criterion(
      'react-a',
      renderCheck('App', {}, { kind: 'element-count', tag: 'li', min: 6 }),
    ),
  ]).results;
  assert.equal(r.markup?.match(/<li>refused<\/li>/g)?.length, 6);
});

test('AC2: a component name is only ever an identifier from the catalog', () => {
  for (const component of ['a-b', 'x;alert(1)', '__elzeroR', '1A'])
    assert.throws(
      () =>
        build(
          '',
          [
            {
              id: 'react-a',
              check: renderCheck(
                component,
                {},
                { kind: 'any-element', tags: ['p'] },
              ) as Case['check'],
            },
          ],
          reactRuntime,
        ),
      /Invalid component name/,
      component,
    );
  assert.throws(
    () => build('', [], undefined as unknown as string),
    /No React runtime/,
  );
});

// --- the harness, run in node:vm with stand-ins for Worker, Blob, URL, DOMParser -----

type Sent = {
  type: string;
  status?: string;
  results?: Posted['results'];
  output?: string[];
  preview?: string;
};
function harness(mode: 'run' | 'refuse' | 'hang' | 'loadError' | 'noParser') {
  const toParent: Sent[] = [];
  const parent = {
    postMessage: (message: Sent) => toParent.push(structuredClone(message)),
  };
  const listeners: ((event: { source: unknown; data: unknown }) => void)[] = [];
  const timers: { run: () => void; ms: number; cleared: boolean }[] = [];
  const blobs = new Map<string, string>();
  const revoked: string[] = [];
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
        if (this.terminated || mode === 'hang') return;
        if (mode === 'loadError') {
          this.onerror?.({ preventDefault: () => undefined });
          return;
        }
        const posted: unknown[] = [];
        try {
          vm.runInContext(source, workerContext(posted), { timeout: 5000 });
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
    ...(mode !== 'noParser' && { DOMParser: FakeDOMParser }),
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
      revokeObjectURL: (url: string) => {
        revoked.push(url);
      },
    },
    setTimeout: (run: () => void, ms: number) => {
      timers.push({ run, ms, cleared: false });
      return timers.length;
    },
    clearTimeout: (id: number) => {
      if (timers[id - 1]) timers[id - 1].cleared = true;
    },
  });
  vm.runInContext(react.reactHarnessScript, context);
  return {
    toParent,
    timers,
    workers,
    revoked,
    send(data: unknown, source: unknown = parent) {
      for (const listener of [...listeners]) listener({ source, data });
    },
  };
}
const settle = () => new Promise((resolve) => setImmediate(resolve));
const greetingCases = [
  criterion(
    'react-one-h1',
    renderCheck(
      'Greeting',
      { name: 'Sara' },
      { kind: 'element-count', tag: 'h1', min: 1, max: 1 },
    ),
  ),
  criterion(
    'react-h1-text',
    renderCheck(
      'Greeting',
      { name: 'Sara' },
      { kind: 'element-text', tag: 'h1' },
    ),
  ),
  criterion(
    'react-three-li',
    renderCheck(
      'Greeting',
      { name: 'Sara' },
      { kind: 'element-count', tag: 'li', min: 3 },
    ),
  ),
  criterion(
    'react-class',
    renderCheck(
      'Greeting',
      { name: 'Sara' },
      {
        kind: 'attribute',
        tag: 'h1',
        attribute: 'class',
        every: true,
        nonEmpty: true,
      },
    ),
  ),
];

test('AC1: the React check frame has the 125a sandbox CSP, one script, no URL and no learner code', () => {
  const doc = react.reactCheckDocument(nonce);
  const policy = /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(
    doc,
  )?.[1];
  assert.equal(policy, js.jsCheckPolicy(nonce));
  assert.equal(
    policy,
    `default-src 'none'; script-src 'nonce-${nonce}'; worker-src blob:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'`,
  );
  assert.doesNotMatch(doc, /unsafe-eval|allow-same-origin|connect-src/);
  assert.doesNotMatch(doc, /https?:\/\//, 'no external URL');
  assert.equal((doc.match(/<script\b/g) ?? []).length, 1, 'one script');
  assert.ok(doc.includes(`<script nonce="${nonce}">`));
  assert.ok(doc.includes(react.reactHarnessScript));
  assert.equal(
    react.reactCheckDocument.length,
    1,
    'the document takes no code',
  );
  assert.doesNotMatch(
    doc,
    /__elzeroReactRuntime = /,
    'the runtime comes by message',
  );
  assert.throws(() => react.reactCheckDocument('short'), /Invalid nonce/);
  assert.throws(
    () => react.reactCheckDocument(`${nonce}"><x`),
    /Invalid nonce/,
  );
});

test('AC2: the React harness never evals, builds functions or writes markup into the frame, and has no raw "<"', () => {
  for (const source of [react.reactHarnessScript, react.reactWorkerBuilder]) {
    assert.doesNotMatch(source, /\beval\s*\(/);
    assert.doesNotMatch(source, /new\s+Function/);
    assert.doesNotMatch(source, /\bFunction\s*\(/);
    assert.doesNotMatch(source, /setTimeout\s*\(\s*['"`]/, 'no string timer');
    assert.doesNotMatch(
      source,
      /innerHTML|outerHTML|insertAdjacentHTML|document\.write|createElement\s*\(\s*['"]script/,
    );
  }
  assert.match(react.reactHarnessScript, /new Worker\(/);
  assert.match(react.reactHarnessScript, /new Blob\(/);
  assert.match(
    react.reactHarnessScript,
    /new DOMParser\(\)\.parseFromString\(/,
    'markup is parsed into an inert document',
  );
  assert.equal(react.reactHarnessScript.includes('<'), false);
});

test('AC1 AC18: the harness takes one run with the runtime from its parent, renders, checks the markup and answers once', async () => {
  const h = harness('run');
  assert.deepEqual(h.toParent, [{ type: 'elzero-js-ready' }]);
  const code = await transformed(greeting);
  h.send(js.jsRunMessage(code, greetingCases, reactRuntime), {});
  h.send(js.jsRunMessage(code, greetingCases));
  await settle();
  assert.equal(
    h.workers.length,
    0,
    'nothing from another window, nothing without the runtime',
  );
  h.send(js.jsRunMessage(code, greetingCases, reactRuntime));
  h.send(js.jsRunMessage(code, greetingCases, reactRuntime));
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
      ['react-one-h1', true],
      ['react-h1-text', true],
      ['react-three-li', false],
      ['react-class', true],
    ],
  );
  assert.ok(
    done.results?.every((r) => r.markup === undefined),
    'the markup is not echoed per case',
  );
  assert.equal(
    done.preview,
    '<section><h1 class="title">Hello Sara</h1><p>Welcome</p></section>',
  );
  assert.equal(h.workers[0].terminated, true, 'the worker is ended');
  const readBack = js.readJsCheckMessage(done, greetingCases);
  assert.ok(readBack && readBack.status === 'done');
  assert.equal(readBack.preview, done.preview);
});

test('AC18: a render failure keeps its reason through the harness; a DOM miss has none', async () => {
  const h = harness('run');
  const code = await transformed(
    'function Greeting() { throw new Error("nope"); }',
  );
  h.send(js.jsRunMessage(code, greetingCases.slice(0, 1), reactRuntime));
  await settle();
  await settle();
  assert.deepEqual(h.toParent.at(-1)?.results, [
    {
      id: 'react-one-h1',
      passed: false,
      reason: 'renderThrew',
      detail: 'nope',
    },
  ]);
  assert.equal(h.toParent.at(-1)?.preview, undefined, 'nothing rendered');
});

test('AC18 AC3: a component that never returns ends as a timeout after 5 s, and its blob URL is revoked', async () => {
  const h = harness('hang');
  h.send(
    js.jsRunMessage(
      'function Greeting() { while (true) {} }',
      greetingCases,
      reactRuntime,
    ),
  );
  await settle();
  const timer = h.timers.find((t) => !t.cleared);
  assert.ok(timer, 'a timer');
  assert.equal(timer.ms, js.jsTimeoutMs);
  assert.deepEqual(h.revoked, [], 'not before the timeout');
  timer.run();
  assert.equal(h.workers[0].terminated, true);
  assert.deepEqual(h.revoked, ['blob:fake/1'], 'the worker blob URL, once');
  assert.deepEqual(h.toParent.at(-1), {
    type: 'elzero-js-check',
    status: 'timeout',
  });
  const message = js.readJsCheckMessage(h.toParent.at(-1), greetingCases);
  assert.ok(message);
  assert.deepEqual(js.jsOutcome(message), {
    outcome: 'error',
    notice: 'timeout',
  });
});

test('§2.1: a worker syntax error fails every case; a refused worker or no DOMParser is "unsupported"', async () => {
  const h = harness('run');
  h.send(js.jsRunMessage('function Greeting( {', greetingCases, reactRuntime));
  await settle();
  await settle();
  const done = h.toParent.at(-1);
  assert.equal(done?.status, 'done');
  assert.ok(done?.results?.every((r) => !r.passed && r.reason === 'syntax'));
  for (const mode of ['refuse', 'loadError', 'noParser'] as const) {
    const u = harness(mode);
    u.send(
      js.jsRunMessage('function Greeting() {}', greetingCases, reactRuntime),
    );
    await settle();
    await settle();
    assert.deepEqual(
      u.toParent.at(-1),
      { type: 'elzero-js-check', status: 'unsupported' },
      mode,
    );
  }
});

test('AC18: the markup checks give the same answers as the HTML/CSS interpreter', () => {
  // The existing #109 interpreter, taken from a check document and run on
  // the same parsed markup, as check-criteria.test.ts does.
  const domChecks: Record<string, unknown>[] = [
    { kind: 'element-count', tag: 'li', min: 2 },
    { kind: 'element-count', tag: 'li', max: 1 },
    { kind: 'element-count', tag: 'li', min: 2, within: 'ul' },
    { kind: 'element-count', tag: 'li', min: 3, within: 'ol' },
    { kind: 'element-text', tag: 'h2' },
    { kind: 'element-text', tag: 'h2', match: 'first' },
    {
      kind: 'attribute',
      tag: 'img',
      attribute: 'alt',
      every: true,
      nonEmpty: false,
    },
    {
      kind: 'attribute',
      tag: 'img',
      attribute: 'alt',
      every: true,
      nonEmpty: true,
    },
    {
      kind: 'attribute',
      tag: 'img',
      attribute: 'alt',
      every: false,
      nonEmpty: true,
    },
    {
      kind: 'attribute',
      tag: 'a',
      attribute: 'href',
      every: true,
      nonEmpty: true,
    },
    { kind: 'any-element', tags: ['main', 'nav'] },
    { kind: 'any-element', tags: ['footer'] },
  ];
  const markups = [
    '<main><h2> </h2><h2>B</h2><ul><li>1</li><li>2</li></ul><img alt="" src="a"/><img alt="x"/></main>',
    '<nav><ol><li>1</li></ol><h2>A</h2><img src="a"/></nav>',
    '<p>plain</p>',
  ];
  const ours = vm.runInNewContext(`(${react.reactDomCheck})`) as (
    d: unknown,
    c: unknown,
  ) => boolean;
  const criteria = domChecks.map((check, i) => criterion(`dom-${i}`, check));
  let compared = 0;
  for (const markup of markups) {
    const doc = parseMarkup(markup);
    const script = /<script nonce="[^"]+">([\s\S]*)<\/script>/.exec(
      checkDocument('', '', nonce, criteria),
    )?.[1];
    assert.ok(script, 'the interpreter script');
    const posts: { results: { id: string; passed: boolean }[] }[] = [];
    vm.runInNewContext(script, {
      document: doc,
      parent: { postMessage: (m: (typeof posts)[number]) => posts.push(m) },
      window: {},
    });
    assert.equal(posts.length, 1);
    posts[0].results.forEach(({ passed }, i) => {
      assert.equal(
        ours(doc, domChecks[i]),
        passed,
        `${markup} ${JSON.stringify(domChecks[i])}`,
      );
      compared++;
    });
  }
  assert.equal(compared, domChecks.length * markups.length);
  assert.equal(
    ours(parseMarkup('<p>x</p>'), { kind: 'css-rule-count', min: 1 }),
    false,
  );
  assert.equal(react.reactDomCheck.includes('<'), false);
});

test('§3: a React definition passes a fitting solution and fails a wrong one, through the harness', async () => {
  const solutions: [string, string, string][] = [
    [
      'reactjs.assignment-05',
      'function Greeting({ name }) { return <h1>Hello, {name}</h1>; }',
      'function Greeting() { return <h2>Hello</h2>; }',
    ],
    [
      'reactjs.assignment-06',
      'const ItemList = ({ items }) => <ul>{items.map((i) => <li key={i}>{i}</li>)}</ul>;',
      'const ItemList = () => <ol><li>one</li></ol>;',
    ],
  ];
  for (const [key, good, bad] of solutions) {
    const criteria = [...checksFor(key)];
    assert.ok(criteria.length > 0, key);
    for (const [source, expected] of [
      [good, true],
      [bad, false],
    ] as const) {
      const h = harness('run');
      h.send(
        js.jsRunMessage(await transformed(source), criteria, reactRuntime),
      );
      await settle();
      await settle();
      const done = h.toParent.at(-1);
      assert.equal(done?.status, 'done', key);
      assert.ok(
        done?.results?.every((r) => r.passed === expected),
        `${key} ${expected}: ${JSON.stringify(done?.results)}`,
      );
    }
  }
});

// --- the parent side -----------------------------------------------------------------

test('AC5: readJsCheckMessage keeps a string preview of at most 64 KB and the React reasons', () => {
  const two = greetingCases.slice(0, 2);
  const done = (extra: Record<string, unknown>) => ({
    type: 'elzero-js-check',
    status: 'done',
    results: [
      { id: 'react-one-h1', passed: false, reason: 'componentNotFound' },
      {
        id: 'react-h1-text',
        passed: false,
        reason: 'renderThrew',
        detail: 'x',
      },
    ],
    output: [],
    ...extra,
  });
  const read = js.readJsCheckMessage(done({ preview: '<h1>Hi</h1>' }), two);
  assert.deepEqual(read, {
    status: 'done',
    results: [
      { id: 'react-one-h1', passed: false, reason: 'componentNotFound' },
      {
        id: 'react-h1-text',
        passed: false,
        reason: 'renderThrew',
        detail: 'x',
      },
    ],
    output: [],
    preview: '<h1>Hi</h1>',
  });
  for (const preview of [1, null, 'x'.repeat(65537)]) {
    const r = js.readJsCheckMessage(done({ preview }), two);
    assert.ok(r && r.status === 'done', String(preview).slice(0, 10));
    assert.equal('preview' in r, false, 'dropped, the results kept');
  }
  const rows = js.jsCaseRows(
    [{ id: 'react-one-h1', passed: false, reason: 'tooLarge' }],
    two,
    'en',
  );
  assert.equal(rows[0].message, 'The rendered markup is over 64 KB');
  assert.equal(rows[0].detail, null);
});

test('AC1: the run message carries the runtime only when given', () => {
  const plain = js.jsRunMessage('x', greetingCases);
  assert.equal('runtime' in plain, false, 'JS runs are unchanged');
  const withRuntime = js.jsRunMessage('x', greetingCases, reactRuntime);
  assert.equal(withRuntime.runtime, reactRuntime);
  assert.deepEqual(withRuntime.cases, cases(greetingCases));
});

// --- AC19: the generated React runtime -------------------------------------------------

const installed = (name: string) =>
  (
    JSON.parse(read(`../node_modules/${name}/package.json`)) as {
      version: string;
    }
  ).version;

test('AC19: the generated runtime matches the installed react and react-dom', () => {
  assert.deepEqual(reactRuntimeVersions, {
    react: installed('react'),
    reactDom: installed('react-dom'),
  });
  const file = read('./sandbox/react-runtime.generated.ts');
  assert.match(file, /^\/\/ GENERATED by scripts\/build-sandbox-react\.mjs/);
  assert.ok(
    file.includes(
      `react ${installed('react')}, react-dom ${installed('react-dom')}`,
    ),
  );
  const script = fileURLToPath(
    new URL('../../../scripts/build-sandbox-react.mjs', import.meta.url),
  );
  const check = spawnSync(process.execPath, [script, '--check'], {
    encoding: 'utf8',
  });
  assert.equal(check.status, 0, check.stderr);
});

test('AC19: the runtime holds no network URL, keeps the React licenses and loads only its three modules', () => {
  assert.doesNotMatch(reactRuntime, /https?:\/\//);
  assert.doesNotMatch(
    reactRuntime,
    /\/\/[a-z0-9.-]+\.[a-z]{2,}\//i,
    'no protocol-relative URL',
  );
  assert.ok(
    reactRuntime.includes('react.dev/errors/'),
    'the error link, as text',
  );
  assert.equal(reactRuntime.match(/@license React/g)?.length, 3);
  assert.ok(
    reactRuntime.startsWith('var __elzeroReactRuntime = (function () {'),
  );
  const requests = new Set(
    [...reactRuntime.matchAll(/\brequire\(\s*"([^"]+)"\s*\)/g)].map(
      (m) => m[1],
    ),
  );
  assert.deepEqual([...requests].sort(), ['react', 'react-dom']);
  // It runs on its own (as in the worker) and renders.
  const context = vm.createContext({ setTimeout, clearTimeout });
  vm.runInContext(
    `${reactRuntime}\nvar out = __elzeroReactRuntime.server.renderToStaticMarkup(__elzeroReactRuntime.react.createElement('b', null, 'ok'));`,
    context,
  );
  assert.equal((context as { out?: string }).out, '<b>ok</b>');
  assert.equal(
    vm.runInContext('__elzeroReactRuntime.react.version', context),
    installed('react'),
  );
});

// --- AC20: sucrase and the runtime load only on React exercise pages ---------------------

const appDir = fileURLToPath(new URL('./', import.meta.url));
// Product sources: the tests and test-pins.ts (test data, imported only by
// tests) aside.
function appSources(dir = appDir): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = `${dir}${name}`;
    if (statSync(full).isDirectory()) return appSources(`${full}/`);
    return /\.(ts|tsx)$/.test(name) &&
      !/\.test\.tsx?$/.test(name) &&
      full !== `${appDir}test-pins.ts`
      ? [full]
      : [];
  });
}

// project-react.ts: the placement projects written with React (#41).
const reactHosts = ['_placement-project/project-react.ts', 'react-check.ts'];
test('AC20: only react-check.ts and project-react.ts name sucrase or a runtime, and only as dynamic imports', () => {
  const sources = appSources();
  assert.ok(sources.length > 20);
  const naming = sources
    .filter((file) => /['"]sucrase['"]/.test(readFileSync(file, 'utf8')))
    .map((file) => file.slice(appDir.length));
  assert.deepEqual(naming, reactHosts);
  const runtimeImports = sources
    .filter((file) =>
      /react-runtime\.generated/.test(readFileSync(file, 'utf8')),
    )
    .map((file) => file.slice(appDir.length));
  assert.deepEqual(runtimeImports, reactHosts);
  assert.doesNotMatch(
    read('./_placement-project/project-react.ts'),
    /^import [^;]*(sucrase|generated)/m,
  );
  const pkg = JSON.parse(read('../package.json')) as {
    dependencies: Record<string, string>;
  };
  assert.match(
    pkg.dependencies.sucrase ?? '',
    /^\d+\.\d+\.\d+$/,
    'an exact version',
  );
  const lock = read('../../../pnpm-lock.yaml');
  assert.ok(
    lock.includes(`sucrase@${pkg.dependencies.sucrase}:`),
    'the lockfile has that version',
  );
});

// The build output (when apps/web has been built, as in the gate after the
// first build): the chunks that hold sucrase or the runtime are in no
// route's initial chunk list, so other pages (and the assignment page until
// a React check runs) never load them.
const built = new URL('../.next/', import.meta.url);
const manifest = new URL('app-build-manifest.json', built);
test(
  'AC20: in the build output, sucrase and the runtime are lazy chunks of no route',
  { skip: existsSync(manifest) ? false : 'apps/web has no build output here' },
  () => {
    const chunks = new URL('static/chunks/', built);
    const all: string[] = [];
    const walk = (dir: URL, rel: string) => {
      for (const name of readdirSync(dir)) {
        const full = new URL(name, dir);
        if (statSync(full).isDirectory())
          walk(new URL(`${name}/`, dir), `${rel}${name}/`);
        else if (name.endsWith('.js')) all.push(`static/chunks/${rel}${name}`);
      }
    };
    walk(chunks, '');
    const holding = (marker: string) =>
      all.filter((file) =>
        readFileSync(new URL(file, built), 'utf8').includes(marker),
      );
    // Sucrase's own error text, and the runtime's first line.
    const sucrase = holding('Unterminated JSX contents');
    const runtime = holding('var __elzeroReactRuntime = (function () {');
    assert.ok(sucrase.length > 0, 'sucrase is in the build');
    assert.ok(runtime.length > 0, 'the runtime is in the build');
    const initial = new Set<string>();
    const app = JSON.parse(readFileSync(manifest, 'utf8')) as {
      pages: Record<string, string[]>;
    };
    for (const files of Object.values(app.pages))
      for (const f of files) initial.add(f);
    const pagesManifest = new URL('build-manifest.json', built);
    if (existsSync(pagesManifest)) {
      const pages = JSON.parse(readFileSync(pagesManifest, 'utf8')) as {
        pages?: Record<string, string[]>;
        rootMainFiles?: string[];
        polyfillFiles?: string[];
      };
      for (const files of Object.values(pages.pages ?? {}))
        for (const f of files) initial.add(f);
      for (const f of [
        ...(pages.rootMainFiles ?? []),
        ...(pages.polyfillFiles ?? []),
      ])
        initial.add(f);
    }
    assert.ok(initial.size > 0);
    for (const file of [...sucrase, ...runtime])
      assert.ok(!initial.has(file), `${file} is not an initial chunk`);
  },
);

// --- AC21: copy -----------------------------------------------------------------------

test('AC21: the React copy has the same keys in en and ar, says only the first render is checked, and never "passed the assignment"', () => {
  assert.deepEqual(
    Object.keys(react.reactCheckText.en).sort(),
    Object.keys(react.reactCheckText.ar).sort(),
  );
  assert.equal(react.reactCheckText.en.script, 'JSX');
  assert.match(react.reactCheckText.en.firstRenderNote, /first render/i);
  assert.match(react.reactCheckText.en.firstRenderNote, /click|state/i);
  const all = JSON.stringify(react.reactCheckText);
  assert.doesNotMatch(all, /passed the assignment|assignment passed/i);
});
