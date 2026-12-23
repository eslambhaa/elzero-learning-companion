import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

// A submit that stays pending after the server answered (AC-05 assignment
// submit, AC-01 onboarding, AC-24 certificate in the e2e journeys). The
// React that Next 15.5.29 bundles for the App Router (19.2.0-canary-0bdb9206)
// drops a ping that arrives during the render phase while the render has
// already suspended with delay. A Flight chunk pings that way: a transition
// render reads a lazy row that has not arrived yet (React suspends without
// subscribing), the row arrives while React yields ("resolved_model", not
// yet parsed), and when React resumes it subscribes with chunk.then(ping),
// which parses the row and calls ping at once. The ping was ignored, the
// lane stayed suspended, and the transition (useActionState / useTransition
// pending, the router update, the action's result) never committed.
//
// React 19.3 records such a ping in workInProgressRootPingedLanes, so the
// lane is not marked suspended; patches/next@15.5.29.patch backports that
// one change to every react-dom build Next bundles. These tests run the
// bundled React and Flight client in node with a stand-in container.

const require = createRequire(import.meta.url);
const nextDir = dirname(require.resolve('next/package.json'));

// The child process: a Suspense boundary that is already showing content,
// a transition that renders a lazy Flight element, and the element's row
// delivered either while React yields (late) or before the update (early).
// Prints COMMITTED when the transition commits within 500 ms, else STUCK.
const harness = String.raw`
const path = require('node:path');
const Module = require('node:module');
const [nextDir, variant, timing] = process.argv.slice(1);
process.env.NODE_ENV = variant;
const compiled = (p) => path.join(nextDir, 'dist/compiled', p);
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  if (request === 'react-dom') return compiled('react-dom/index.js');
  if (request.startsWith('next/dist/compiled/'))
    return resolve.call(this, path.join(nextDir, request.slice(5)), ...rest);
  return resolve.call(this, request, ...rest);
};
const noop = () => {};
globalThis.window = globalThis;
globalThis.HTMLIFrameElement = class HTMLIFrameElement {};
globalThis.__webpack_require__ = Object.assign(() => ({}), { u: () => '' });
globalThis.__webpack_chunk_load__ = () => Promise.resolve();
const doc = {
  nodeType: 9,
  addEventListener: noop,
  removeEventListener: noop,
  defaultView: globalThis,
  documentElement: {},
  activeElement: null,
  body: null,
};
globalThis.document = doc;
const container = {
  nodeType: 1,
  nodeName: 'DIV',
  tagName: 'DIV',
  localName: 'div',
  namespaceURI: 'http://www.w3.org/1999/xhtml',
  ownerDocument: doc,
  addEventListener: noop,
  removeEventListener: noop,
  appendChild: noop,
  removeChild: noop,
  insertBefore: noop,
  textContent: '',
  firstChild: null,
  childNodes: [],
};
const React = require(compiled('react/cjs/react.' + variant + '.js'));
const { createRoot } = require(
  compiled('react-dom/cjs/react-dom-client.' + variant + '.js'),
);
const { createFromReadableStream } = require(
  compiled(
    'react-server-dom-webpack/cjs/react-server-dom-webpack-client.browser.' +
      variant +
      '.js',
  ),
);
let setValue;
let committed = false;
let deliver = null;
function Child({ value }) {
  React.useLayoutEffect(() => {
    if (value !== null) committed = true;
  });
  if (value === null) return null;
  // The first render of the lazy element: its row arrives right after
  // React yields (a microtask runs before React's next task).
  if (deliver) {
    const send = deliver;
    deliver = null;
    queueMicrotask(send);
  }
  return value;
}
function App() {
  const [value, set] = React.useState(null);
  setValue = set;
  return React.createElement(
    React.Suspense,
    { fallback: null },
    React.createElement(Child, { value }),
  );
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const root = createRoot(container, {
    onUncaughtError: (error) => console.log('ERROR ' + error.message),
  });
  React.startTransition(() => root.render(React.createElement(App)));
  await wait(50);
  let controller;
  const stream = new ReadableStream({
    start(c) {
      controller = c;
    },
  });
  const bytes = (text) => new TextEncoder().encode(text);
  const response = createFromReadableStream(stream, {});
  controller.enqueue(bytes('0:"$L1"\n'));
  const lazy = await response;
  const row = () => {
    controller.enqueue(bytes('1:null\n'));
    controller.close();
  };
  if (timing === 'early') {
    row();
    await wait(20);
  } else deliver = row;
  React.startTransition(() => setValue(lazy));
  await wait(500);
  console.log(committed ? 'COMMITTED' : 'STUCK');
  process.exit(0);
})();
`;

// No development case: in the development builds this harness commits even
// without the patch, so it could not catch a missing fix; the static check
// below covers those builds.
function run(variant: 'production', timing: 'late' | 'early') {
  const result = spawnSync(
    process.execPath,
    ['-e', harness, nextDir, variant, timing],
    { encoding: 'utf8', timeout: 20_000 },
  );
  return `${result.stdout}${result.stderr}`.trim().split('\n').pop();
}

test('a transition whose Flight row arrives while React yields commits (production build)', () => {
  assert.equal(run('production', 'late'), 'COMMITTED');
});

test('a transition whose Flight row arrived before the update commits (production build)', () => {
  assert.equal(run('production', 'early'), 'COMMITTED');
});

// The same change in every react-dom build Next bundles (client, profiling
// and testing; stable and experimental; production and development): a
// ping in the render phase is recorded instead of dropped.
test('every bundled react-dom records a ping that arrives in the render phase', () => {
  const builds: string[] = [];
  for (const name of ['react-dom', 'react-dom-experimental']) {
    const cjs = join(nextDir, 'dist/compiled', name, 'cjs');
    for (const file of readdirSync(cjs)) {
      const source = readFileSync(join(cjs, file), 'utf8');
      const start = source.indexOf('function pingSuspendedRoot(');
      if (start === -1) continue;
      // Cut at the function that follows: the development builds indent
      // their functions, so there is no closing brace at the line start.
      const end = source.indexOf('function retryTimedOutBoundary(', start);
      assert.notEqual(end, -1, `${name}/${file} has retryTimedOutBoundary`);
      const body = source.slice(start, end);
      builds.push(`${name}/${file}`);
      const dropped =
        /0 === \(executionContext & 2\) && prepareFreshStack\(root, 0\)|\(executionContext & RenderContext\) === NoContext &&\s+prepareFreshStack\(root, 0\)/;
      const recorded =
        /(?:0 === \(executionContext & 2\)|\(executionContext & RenderContext\) === NoContext)\s+\? prepareFreshStack\(root, 0\)\s+: \(workInProgressRootPingedLanes \|= pingedLanes\)/;
      assert.doesNotMatch(body, dropped, `${name}/${file} drops the ping`);
      assert.match(body, recorded, `${name}/${file} records the ping`);
    }
  }
  assert.equal(builds.length, 10, builds.join(', '));
});
