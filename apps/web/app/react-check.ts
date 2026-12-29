import type { CheckCriterion } from '@elzero/shared';
import {
  jsCheckPolicy,
  jsTimeoutMs,
  jsWorkerPrefix,
  scriptLiteral,
  type JsCheckMessage,
} from './js-check';

// #125 part 125b: React exercises, first render only (spec
// .abdy/jobs/125/spec.md §2.3). Same sandbox as the JavaScript checks of
// 125a (js-check.ts): the sandboxed check frame (opaque origin, the CSP of
// jsCheckPolicy, no 'unsafe-eval'), one nonce'd harness script, and the
// learner's code only in a blob Worker that harness starts.
//
// 1. The page turns the JSX into JS with sucrase (prepareReactRun below).
//    sucrase maps a string to a string; nothing of the learner's runs here.
//    sucrase and the React runtime are loaded by dynamic import, only when a
//    React check runs.
// 2. The page posts the JS code, the cases and the React runtime text
//    (sandbox/react-runtime.generated.ts, built from the installed react
//    and react-dom by scripts/build-sandbox-react.mjs) to the frame, as
//    data (jsRunMessage).
// 3. The harness builds one worker source: the 125a prefix (console capture,
//    limits), the runtime, the learner's code inside one function scope that
//    gets React, a require that knows only 'react', and exports, then a
//    fixed suffix that renders each case's component (a catalog identifier)
//    with its JSON props by renderToStaticMarkup. Running that source is
//    what `worker-src blob:` allows; no string is turned into code by any
//    other means anywhere, so the CSP keeps no 'unsafe-eval'.
// 4. The harness parses each markup with DOMParser into a separate inert
//    document (no script runs, nothing loads, nothing is written into the
//    frame) and runs the DOM check on it. It answers once, like the JS
//    harness: done, timeout or unsupported. A loop ends at jsTimeoutMs.
// Clicks, effects and state changes are not checked. The result is
// unverified feedback only and never unlocks a stage.

export const reactCheckText = {
  en: {
    script: 'JSX',
    firstRenderNote:
      'Only the first render of your component is checked: clicks, effects and state changes are not run.',
    renderedPreviewNote:
      'Shows what your component rendered at the last check. Scripts do not run.',
  },
  ar: {
    script: 'JSX',
    firstRenderNote:
      'يفحص أول render للـ component فقط، ولا يشغّل الـ clicks ولا الـ effects ولا تغييرات الـ state.',
    renderedPreviewNote:
      'تعرض نتيجة الـ render في آخر فحص. الـ scripts لا تعمل هنا.',
  },
} as const;

// What the preview pane shows. After a React run, until the next edit,
// draft restore or conflict choice, it shows the markup the component
// rendered at that run (`rendered`, with the React note); otherwise the
// HTML field (with the editor's "HTML and CSS only" note). Either way the
// markup goes only into the script-less previewDocument.
export function reactPreviewSource(
  runMarkup: string | null,
  fieldHtml: string,
): { html: string; rendered: boolean } {
  return runMarkup === null
    ? { html: fieldHtml, rendered: false }
    : { html: runMarkup, rendered: true };
}

// The DOM checks of #109 for the four kinds a react-render check takes,
// with the same semantics as the HTML/CSS interpreter (check-runner.ts),
// and element-is, which answers true or what the markup holds instead,
// on the parsed document `d`. It holds no "<" character (it sits in the
// harness script), so its comparisons are written with ">".
export const reactDomCheck = `function (d, c) {
  function tags(root, tag) { return root.getElementsByTagName(tag); }
  function inRange(n, c) {
    if (typeof c.min === 'number' && c.min > n) return false;
    if (typeof c.max === 'number' && n > c.max) return false;
    return true;
  }
  function trimmed(v) { return String(v == null ? '' : v).trim(); }
  var i, els;
  switch (c && c.kind) {
    case 'element-count':
      if (typeof c.within !== 'string') return inRange(tags(d, c.tag).length, c);
      els = tags(d, c.within);
      for (i = 0; i !== els.length; i++)
        if (inRange(tags(els[i], c.tag).length, c)) return true;
      return false;
    case 'element-text':
      els = tags(d, c.tag);
      var n = c.match === 'first' ? Math.min(els.length, 1) : els.length;
      for (i = 0; i !== n; i++) if (trimmed(els[i].textContent)) return true;
      return false;
    case 'attribute':
      els = tags(d, c.tag);
      for (i = 0; i !== els.length; i++) {
        var has = els[i].hasAttribute(c.attribute) &&
          (!c.nonEmpty || trimmed(els[i].getAttribute(c.attribute)) !== '');
        if (c.every && !has) return false;
        if (!c.every && has) return true;
      }
      return !!c.every;
    case 'any-element':
      for (i = 0; i !== c.tags.length; i++)
        if (tags(d, c.tags[i]).length !== 0) return true;
      return false;
    case 'element-is':
      els = tags(d, typeof c.tag === 'string' ? c.tag : '*');
      var found = [];
      for (i = 0; i !== els.length; i++) {
        var names = String(els[i].getAttribute('class') || '').split(/\\s+/);
        if (typeof c['class'] === 'string' && names.indexOf(c['class']) === -1) continue;
        if (typeof c.id === 'string' && els[i].getAttribute('id') !== c.id) continue;
        found.push(els[i]);
      }
      if (typeof c.nth === 'number') found = found[c.nth - 1] ? [found[c.nth - 1]] : [];
      if (typeof c.count === 'number') {
        if (found.length !== c.count) return found.length + ' × ' + (c.tag || c['class'] || c.id);
        if (c.count === 0) return true;
      }
      if (found.length === 0) return 'nothing';
      for (i = 0; i !== found.length; i++) {
        var own = trimmed(found[i].textContent).replace(/\\s+/g, ' ');
        if (typeof c.text === 'string' && own !== c.text) return own || '(empty)';
        if (typeof c.attribute !== 'string') continue;
        var given = found[i].getAttribute(c.attribute);
        if (given === null || given === undefined) return 'no ' + c.attribute;
        if (typeof c.value === 'string' && trimmed(given) !== c.value)
          return c.attribute + '="' + given + '"';
      }
      return true;
    default:
      return false;
  }
}`;

// Runs in the worker after the prefix and the runtime: React, the require
// shim and the case runner. Every name starts with __elzero.
const reactWorkerSetup = String.raw`var __elzeroR = __elzeroReactRuntime.react;
var __elzeroServer = __elzeroReactRuntime.server;
var __elzeroModule = { exports: {} };
function __elzeroRequire(name) {
  if (name === 'react') return __elzeroR;
  throw new Error('Only react can be imported here');
}
function __elzeroIsComponent(c) {
  return typeof c === 'function' ||
    (c !== null && typeof c === 'object' && typeof c.$$typeof === 'symbol');
}
function __elzeroRenderCase(found, failed, error, check) {
  if (failed) return { passed: false, reason: 'codeThrew', detail: __elzeroMessage(error) };
  var c = found !== null && typeof found === 'object' ? found[check.component] : undefined;
  if (!__elzeroIsComponent(c)) return { passed: false, reason: 'componentNotFound' };
  var markup;
  try {
    markup = __elzeroServer.renderToStaticMarkup(__elzeroR.createElement(c, __elzeroClone(check.props)));
  } catch (e) {
    return { passed: false, reason: 'renderThrew', detail: __elzeroMessage(e) };
  }
  if (typeof markup !== 'string' || markup.length > 65536) return { passed: false, reason: 'tooLarge' };
  return { passed: false, markup: markup };
}
function __elzeroRenderAll(found, failed, error, cases) {
  var results = [];
  for (var i = 0; i < cases.length; i++) {
    var r;
    try { r = __elzeroRenderCase(found, failed, error, cases[i].check); } catch (e) {
      r = { passed: false, reason: 'renderThrew', detail: __elzeroMessage(e) };
    }
    r.id = cases[i].id;
    results.push(r);
  }
  __elzeroPost({ type: 'elzero-react-result', results: results, output: __elzeroOut.slice() });
}
`;

// Builds the React worker source from the code, the cases and the runtime.
// It runs in the harness (and in the tests through node:vm). Component
// names are checked to be identifiers here too, whatever the catalog said.
// It holds no "<" character, as the harness must not.
export const reactWorkerBuilder = `function (code, cases, runtime) {
  var prefix = ${scriptLiteral(jsWorkerPrefix)};
  var setup = ${scriptLiteral(reactWorkerSetup)};
  if (typeof runtime !== 'string') throw new Error('No React runtime');
  var names = [];
  for (var i = 0; i !== cases.length; i++) {
    var check = cases[i] && cases[i].check;
    if (!check || check.kind !== 'react-render') continue;
    if (typeof check.component !== 'string' || !/^[A-Za-z_$][\\w$]*$/.test(check.component) ||
      check.component.indexOf('__elzero') === 0)
      throw new Error('Invalid component name');
    if (names.indexOf(check.component) === -1) names.push(check.component);
  }
  var lookup = names.map(function (n) {
    return JSON.stringify(n) + ': typeof ' + n + " === 'undefined' ? undefined : " + n;
  }).join(', ');
  return prefix + '\\n' + runtime + '\\n' + setup +
    '\\nvar __elzeroFound = null, __elzeroFailed = false, __elzeroError = null;\\n' +
    'try {\\n__elzeroFound = (function (React, require, exports, module) {\\n' + code +
    '\\n;return {' + lookup + '};\\n})(__elzeroR, __elzeroRequire, __elzeroModule.exports, __elzeroModule);\\n' +
    '} catch (__elzeroE) { __elzeroFailed = true; __elzeroError = __elzeroE; }\\n' +
    '__elzeroRenderAll(__elzeroFound, __elzeroFailed, __elzeroError, ' + JSON.stringify(cases) + ');\\n';
}`;

// The React check frame's only script. Like the JS harness: ready, one run
// message from its parent (with the runtime), one worker, one answer. Each
// rendered markup is parsed with DOMParser (a separate inert document) and
// checked; the first markup goes back as the preview. A browser with no
// DOMParser or that refuses the worker gives "unsupported" (pending).
export const reactHarnessScript = `(function () {
  var build = ${reactWorkerBuilder};
  var domCheck = ${reactDomCheck};
  var limitMs = ${jsTimeoutMs};
  var started = false;
  var done = false;
  function send(message) {
    if (done) return;
    done = true;
    parent.postMessage(message, '*');
  }
  function onRun(event) {
    if (started || event.source !== parent) return;
    var data = event.data;
    if (!data || data.type !== 'elzero-js-run' || typeof data.code !== 'string' ||
      !Array.isArray(data.cases) || typeof data.runtime !== 'string') return;
    started = true;
    window.removeEventListener('message', onRun);
    var cases = data.cases;
    var url = '';
    var worker = null;
    try {
      if (typeof DOMParser !== 'function') throw new Error('No DOMParser');
      var source = build(data.code, cases, data.runtime);
      url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
      worker = new Worker(url);
    } catch (e) {
      send({ type: 'elzero-js-check', status: 'unsupported' });
      return;
    }
    var timer = setTimeout(function () {
      worker.terminate();
      try { URL.revokeObjectURL(url); } catch (e) {}
      send({ type: 'elzero-js-check', status: 'timeout' });
    }, limitMs);
    function finish(message) {
      clearTimeout(timer);
      worker.terminate();
      try { URL.revokeObjectURL(url); } catch (e) {}
      send(message);
    }
    function failAll(reason, detail) {
      var results = [];
      for (var i = 0; i !== cases.length; i++)
        results.push({ id: String(cases[i] && cases[i].id), passed: false, reason: reason,
          detail: detail });
      return results;
    }
    function checked(rendered) {
      var byId = {};
      var list = Array.isArray(rendered) ? rendered : [];
      for (var i = 0; i !== list.length; i++)
        if (list[i] && typeof list[i].id === 'string') byId[list[i].id] = list[i];
      var results = [];
      var preview = null;
      for (i = 0; i !== cases.length; i++) {
        var id = String(cases[i] && cases[i].id);
        var r = Object.prototype.hasOwnProperty.call(byId, id) ? byId[id] : null;
        if (!r) {
          results.push({ id: id, passed: false });
          continue;
        }
        if (typeof r.markup !== 'string') {
          var out = { id: id, passed: false };
          if (typeof r.reason === 'string') out.reason = r.reason;
          if (typeof r.detail === 'string') out.detail = r.detail;
          results.push(out);
          continue;
        }
        if (preview === null) preview = r.markup;
        var answer = false;
        try {
          var doc = new DOMParser().parseFromString(r.markup, 'text/html');
          answer = domCheck(doc, cases[i].check && cases[i].check.check);
        } catch (e) {}
        var result = { id: id, passed: answer === true };
        if (typeof answer === 'string') {
          result.reason = 'pageDiffers';
          result.detail = answer.slice(0, 300);
        }
        results.push(result);
      }
      var message = { type: 'elzero-js-check', status: 'done', results: results, output: [] };
      if (preview !== null) message.preview = preview;
      return message;
    }
    worker.onmessage = function (event) {
      var d = event.data;
      if (done || !d || d.type !== 'elzero-react-result') return;
      var message = checked(d.results);
      message.output = Array.isArray(d.output) ? d.output : [];
      finish(message);
    };
    worker.onerror = function (event) {
      if (event && typeof event.preventDefault === 'function') event.preventDefault();
      if (done) return;
      var message = event && typeof event.message === 'string' ? event.message : '';
      if (!message) {
        finish({ type: 'elzero-js-check', status: 'unsupported' });
        return;
      }
      finish({ type: 'elzero-js-check', status: 'done',
        results: failAll(/SyntaxError/.test(message) ? 'syntax' : 'codeThrew',
          message.slice(0, 300)),
        output: [] });
    };
  }
  window.addEventListener('message', onRun);
  parent.postMessage({ type: 'elzero-js-ready' }, '*');
})();`;

// The srcdoc of one React run: the 125a CSP and the React harness, nothing
// else. The code and the runtime come by postMessage.
export function reactCheckDocument(nonce: string) {
  if (!/^[A-Za-z0-9]{16,64}$/.test(nonce)) throw new Error('Invalid nonce.');
  return [
    '<!doctype html>',
    `<meta http-equiv="Content-Security-Policy" content="${jsCheckPolicy(nonce)}">`,
    `<script nonce="${nonce}">${reactHarnessScript}</script>`,
  ].join('\n');
}

export type ReactRun =
  | { status: 'ready'; code: string; runtime: string }
  | { status: 'syntax'; message: string }
  | { status: 'unsupported' };

type Loaded = {
  transform: (
    code: string,
    options: {
      transforms: ('jsx' | 'imports')[];
      jsxRuntime: 'classic';
      production: boolean;
    },
  ) => { code: string };
  runtime: string;
};

// sucrase and the runtime, loaded only when a React check runs (their own
// chunks, never part of another page's bundle).
async function loadReactTools(): Promise<Loaded> {
  const [sucrase, generated] = await Promise.all([
    import('sucrase'),
    import('./sandbox/react-runtime.generated'),
  ]);
  return { transform: sucrase.transform, runtime: generated.reactRuntime };
}

// Turns the learner's JSX into JS, in the page, string to string: JSX to
// React.createElement calls (classic runtime) and import / export to the
// require / exports the worker provides. Nothing is run. A syntax error
// stays here and fails every case; a page that cannot load the tools (a
// lost chunk, offline) is "unsupported", which the server keeps pending.
export async function prepareReactRun(
  source: string,
  load: () => Promise<Loaded> = loadReactTools,
): Promise<ReactRun> {
  let tools: Loaded;
  try {
    tools = await load();
  } catch {
    return { status: 'unsupported' };
  }
  try {
    const code = tools.transform(source, {
      transforms: ['jsx', 'imports'],
      jsxRuntime: 'classic',
      production: true,
    }).code;
    return { status: 'ready', code, runtime: tools.runtime };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : String(error ?? 'Syntax error');
    return { status: 'syntax', message: message.slice(0, 300) };
  }
}

// The answer for a run whose JSX did not parse: every case fails with the
// message, as a worker syntax error does in 125a.
export function reactSyntaxMessage(
  criteria: readonly CheckCriterion[],
  message: string,
): JsCheckMessage {
  return {
    status: 'done',
    results: criteria.map(({ id }) => ({
      id,
      passed: false,
      reason: 'syntax' as const,
      detail: message,
    })),
    output: [],
  };
}
