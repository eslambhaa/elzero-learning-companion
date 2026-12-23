import type { CheckCriterion } from '@elzero/shared';

// #125 part 125a: browser JavaScript checks (spec .abdy/jobs/125/spec.md
// §2.1). The learner's JavaScript never runs on this page, in the app's
// origin or on the check frame's main thread. The check frame is the same
// sandboxed iframe as the HTML/CSS check (sandbox="allow-scripts", no
// allow-same-origin, so an opaque origin with no cookies, storage or access
// to this page). Its only script is the fixed harness below, allowed by
// nonce. The page posts { code, cases } to that frame; the harness builds one
// blob Worker from a fixed prefix, the code inside one function scope and a
// fixed suffix that looks up the catalog's function names (identifiers,
// checked again here), and runs the cases there. The worker inherits the
// frame's CSP: connect-src falls back to default-src 'none', so fetch, XHR,
// WebSocket, EventSource and importScripts are refused, and there is no
// 'unsafe-eval'. No eval or new Function is used anywhere. The harness ends
// the worker after jsTimeoutMs; the page also drops the frame at
// checkTimeoutMs. The result is unverified feedback only: it never unlocks
// a stage, and a forged one fools only the learner's own feedback.

export const jsTimeoutMs = 5000;
export const jsOutputLimits = { lines: 200, chars: 65536 } as const;
export const jsOutputCut = '(output cut)';

export type JsReason =
  | 'notFound'
  | 'threw'
  | 'codeThrew'
  | 'syntax'
  | 'returned'
  | 'notComparable'
  | 'didNotThrow'
  | 'outputDiffers'
  // React exercises (#125 125b, react-check.ts).
  | 'componentNotFound'
  | 'renderThrew'
  | 'tooLarge';
const reasons: readonly JsReason[] = [
  'notFound',
  'threw',
  'codeThrew',
  'syntax',
  'returned',
  'notComparable',
  'didNotThrow',
  'outputDiffers',
  'componentNotFound',
  'renderThrew',
  'tooLarge',
];
export type JsCaseResult = {
  id: string;
  passed: boolean;
  reason?: JsReason;
  detail?: string;
};
// A React run (125b) also carries the markup its first case rendered, for
// the script-less preview.
export type JsCheckMessage =
  | {
      status: 'done';
      results: JsCaseResult[];
      output: string[];
      preview?: string;
    }
  | { status: 'timeout' }
  | { status: 'unsupported' };

// Runs in the worker, before the learner's code: console capture (with the
// output limits), the value formatter, JSON deep-equal and the case runner.
// Every name starts with __elzero (the catalog refuses such names).
// Not strict: the learner's code runs as a classic script would. The React
// worker (react-check.ts) starts with the same prefix.
export const jsWorkerPrefix = String.raw`var __elzeroPost = self.postMessage.bind(self);
var __elzeroClone = typeof structuredClone === 'function' ? structuredClone
  : function (v) { return JSON.parse(JSON.stringify(v)); };
var __elzeroOut = [];
var __elzeroLogs = [];
var __elzeroChars = 0;
var __elzeroCut = false;
function __elzeroQuote(s) {
  return "'" + s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n') + "'";
}
function __elzeroKey(k) {
  return /^[A-Za-z_$][\w$]*$/.test(k) ? k : __elzeroQuote(k);
}
function __elzeroPlain(v) {
  var p = Object.getPrototypeOf(v);
  return p === null || Object.getPrototypeOf(p) === null;
}
function __elzeroFormat(v, depth) {
  try {
    if (typeof v === 'string') return depth === 0 ? v : __elzeroQuote(v);
    if (typeof v === 'number') return Object.is(v, -0) ? '-0' : String(v);
    if (typeof v === 'bigint') return String(v) + 'n';
    if (typeof v === 'symbol') return v.toString();
    if (typeof v === 'function') return v.name ? '[Function ' + v.name + ']' : '[Function]';
    if (v === null || typeof v !== 'object') return String(v);
    var i, parts = [];
    if (Array.isArray(v)) {
      if (depth > 2) return '[Array]';
      for (i = 0; i < v.length && i < 100; i++) parts.push(__elzeroFormat(v[i], depth + 1));
      if (v.length > 100) parts.push('… ' + (v.length - 100) + ' more');
      return '[' + parts.join(', ') + ']';
    }
    var tag = Object.prototype.toString.call(v);
    if (tag === '[object Error]') return String(v.name) + ': ' + String(v.message);
    if (tag !== '[object Object]' || !__elzeroPlain(v)) return tag;
    if (depth > 2) return '[Object]';
    var keys = Object.keys(v);
    for (i = 0; i < keys.length && i < 100; i++)
      parts.push(__elzeroKey(keys[i]) + ': ' + __elzeroFormat(v[keys[i]], depth + 1));
    if (keys.length > 100) parts.push('… ' + (keys.length - 100) + ' more');
    return parts.length ? '{ ' + parts.join(', ') + ' }' : '{}';
  } catch (e) {
    return '[Unreadable]';
  }
}
function __elzeroAdd(text) {
  if (__elzeroCut) return;
  if (__elzeroOut.length >= 200 || __elzeroChars + text.length > 65536) {
    __elzeroCut = true;
    __elzeroOut.push('(output cut)');
    return;
  }
  __elzeroChars += text.length;
  __elzeroOut.push(text);
}
function __elzeroCapture(isLog) {
  return function () {
    var parts = [];
    for (var i = 0; i < arguments.length; i++) parts.push(__elzeroFormat(arguments[i], 0));
    var text = parts.join(' ');
    if (isLog && __elzeroLogs.length < 201) __elzeroLogs.push(text);
    __elzeroAdd(text);
  };
}
var __elzeroConsole = typeof console === 'object' && console !== null ? console : (self.console = {});
__elzeroConsole.log = __elzeroCapture(true);
__elzeroConsole.info = __elzeroCapture(false);
__elzeroConsole.debug = __elzeroCapture(false);
__elzeroConsole.warn = __elzeroCapture(false);
__elzeroConsole.error = __elzeroCapture(false);
function __elzeroEqual(a, b, depth) {
  if (depth > 20) return false;
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  var i;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (i = 0; i < a.length; i++) if (!__elzeroEqual(a[i], b[i], depth + 1)) return false;
    return true;
  }
  if (Object.prototype.toString.call(a) !== '[object Object]' || !__elzeroPlain(a)) return false;
  var ka = Object.keys(a).filter(function (k) { return a[k] !== undefined; });
  var kb = Object.keys(b).filter(function (k) { return b[k] !== undefined; });
  if (ka.length !== kb.length) return false;
  for (i = 0; i < ka.length; i++)
    if (!Object.prototype.hasOwnProperty.call(b, ka[i]) || !__elzeroEqual(a[ka[i]], b[ka[i]], depth + 1)) return false;
  return true;
}
function __elzeroMessage(e) {
  try {
    var m = e !== null && typeof e === 'object' && 'message' in e ? e.message : e;
    return String(m).slice(0, 300);
  } catch (x) {
    return 'Unknown error';
  }
}
function __elzeroCase(found, failed, error, check, logs) {
  if (failed) return { passed: false, reason: 'codeThrew', detail: __elzeroMessage(error) };
  if (check.kind === 'js-console') {
    var want = check.expectLines;
    var same = logs.length === want.length;
    for (var i = 0; same && i < want.length; i++)
      same = check.match === 'trimmed' ? logs[i].trim() === want[i].trim() : logs[i] === want[i];
    return same ? { passed: true } : { passed: false, reason: 'outputDiffers' };
  }
  var fn = found !== null && typeof found === 'object' ? found[check.name] : undefined;
  if (typeof fn !== 'function') return { passed: false, reason: 'notFound' };
  var args = __elzeroClone(check.args);
  if (check.kind === 'js-throws') {
    try { fn.apply(undefined, args); } catch (e) { return { passed: true }; }
    return { passed: false, reason: 'didNotThrow' };
  }
  if (check.kind !== 'js-call') return { passed: false };
  var value, copy;
  try { value = fn.apply(undefined, args); } catch (e) {
    return { passed: false, reason: 'threw', detail: __elzeroMessage(e) };
  }
  try { copy = __elzeroClone(value); } catch (e) {
    return { passed: false, reason: 'notComparable' };
  }
  if (__elzeroEqual(copy, check.expect, 0)) return { passed: true };
  return { passed: false, reason: 'returned', detail: __elzeroFormat(copy, 1).slice(0, 300) };
}
function __elzeroRun(found, failed, error, cases) {
  var logs = __elzeroLogs.slice();
  var results = [];
  for (var i = 0; i < cases.length; i++) {
    var r;
    try { r = __elzeroCase(found, failed, error, cases[i].check, logs); } catch (e) {
      r = { passed: false, reason: 'threw', detail: __elzeroMessage(e) };
    }
    r.id = cases[i].id;
    results.push(r);
  }
  __elzeroPost({ type: 'elzero-js-result', results: results, output: __elzeroOut.slice() });
}
`;

// A JS string literal that is safe inside a <script> element: no "<" (so no
// "</script" or "<!--"), and the line separators escaped.
export const scriptLiteral = (text: string) =>
  JSON.stringify(text)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

// Builds the worker source from the code and the cases. It runs in the
// harness (and in the tests through node:vm). The names it writes into the
// source are checked to be identifiers here too, whatever the catalog said.
// It holds no "<" character, as the harness must not.
export const jsWorkerBuilder = `function (code, cases) {
  var prefix = ${scriptLiteral(jsWorkerPrefix)};
  var names = [];
  for (var i = 0; i !== cases.length; i++) {
    var check = cases[i] && cases[i].check;
    if (!check || (check.kind !== 'js-call' && check.kind !== 'js-throws')) continue;
    if (typeof check.name !== 'string' || !/^[A-Za-z_$][\\w$]*$/.test(check.name) ||
      check.name.indexOf('__elzero') === 0)
      throw new Error('Invalid function name');
    if (names.indexOf(check.name) === -1) names.push(check.name);
  }
  var lookup = names.map(function (n) {
    return JSON.stringify(n) + ': typeof ' + n + " === 'undefined' ? undefined : " + n;
  }).join(', ');
  return prefix +
    '\\nvar __elzeroFound = null, __elzeroFailed = false, __elzeroError = null;\\n' +
    'try {\\n__elzeroFound = (function () {\\n' + code + '\\n;return {' + lookup + '};\\n})();\\n' +
    '} catch (__elzeroE) { __elzeroFailed = true; __elzeroError = __elzeroE; }\\n' +
    '__elzeroRun(__elzeroFound, __elzeroFailed, __elzeroError, ' + JSON.stringify(cases) + ');\\n';
}`;

// The check frame's only script. It says it is ready, takes one run message
// from its parent, starts the worker, and posts one answer: done (with the
// case results and the console output), timeout, or unsupported (the
// browser would not start the worker). A syntax error fails every case. It
// holds no "<" character, so nothing in it can close the script or open
// markup.
export const jsHarnessScript = `(function () {
  var build = ${jsWorkerBuilder};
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
      !Array.isArray(data.cases)) return;
    started = true;
    window.removeEventListener('message', onRun);
    var cases = data.cases;
    var source;
    var url = '';
    var worker = null;
    try {
      source = build(data.code, cases);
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
    worker.onmessage = function (event) {
      var d = event.data;
      if (done || !d || d.type !== 'elzero-js-result') return;
      finish({ type: 'elzero-js-check', status: 'done', results: d.results, output: d.output });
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

export const jsCheckPolicy = (nonce: string) =>
  [
    "default-src 'none'",
    `script-src 'nonce-${nonce}'`,
    'worker-src blob:',
    "style-src 'unsafe-inline'",
    "form-action 'none'",
    "base-uri 'none'",
  ].join('; ');

// The srcdoc of one JS run: the CSP and the harness, nothing else. The
// learner's code is never in it; it comes by postMessage (jsRunMessage).
export function jsCheckDocument(nonce: string) {
  if (!/^[A-Za-z0-9]{16,64}$/.test(nonce)) throw new Error('Invalid nonce.');
  return [
    '<!doctype html>',
    `<meta http-equiv="Content-Security-Policy" content="${jsCheckPolicy(nonce)}">`,
    `<script nonce="${nonce}">${jsHarnessScript}</script>`,
  ].join('\n');
}

// The message the page posts to the run frame once it is ready: the code
// and the cases (ids and checks, never the labels). A React run (125b) also
// carries the React runtime text (react-check.ts), as data.
export function jsRunMessage(
  code: string,
  criteria: readonly CheckCriterion[],
  runtime?: string,
) {
  return {
    type: 'elzero-js-run' as const,
    code,
    cases: criteria.map(({ id, check }) => ({ id, check })),
    ...(runtime !== undefined && { runtime }),
  };
}

// The output limits, applied again on this side: at most 200 lines and
// 64 KB, then the marker. Lines stay text; the page renders them as text.
export function limitJsOutput(lines: readonly string[]): string[] {
  const out: string[] = [];
  let chars = 0;
  for (const line of lines) {
    if (
      out.length >= jsOutputLimits.lines ||
      chars + line.length > jsOutputLimits.chars
    ) {
      out.push(jsOutputCut);
      break;
    }
    chars += line.length;
    out.push(line);
  }
  return out;
}

// Accepts only the harness's answer: done with exactly the run's case ids,
// each once (results in criteria order), or timeout, or unsupported. A
// React run's preview markup is kept when it is text of at most 64 KB, and
// dropped otherwise (the results stay).
export function readJsCheckMessage(
  data: unknown,
  criteria: readonly CheckCriterion[],
): JsCheckMessage | null {
  if (!data || typeof data !== 'object') return null;
  const { type, status, results, output, preview } = data as Record<
    string,
    unknown
  >;
  if (type !== 'elzero-js-check') return null;
  if (status === 'timeout' || status === 'unsupported') return { status };
  if (status !== 'done') return null;
  if (!Array.isArray(results) || results.length !== criteria.length)
    return null;
  if (!Array.isArray(output) || !output.every((l) => typeof l === 'string'))
    return null;
  const ids = new Set(criteria.map((c) => c.id));
  const found = new Map<string, JsCaseResult>();
  for (const item of results) {
    const { id, passed, reason, detail } = (item ?? {}) as Record<
      string,
      unknown
    >;
    if (typeof id !== 'string' || !ids.has(id) || found.has(id)) return null;
    if (typeof passed !== 'boolean') return null;
    found.set(id, {
      id,
      passed,
      ...(typeof reason === 'string' &&
        (reasons as readonly string[]).includes(reason) && {
          reason: reason as JsReason,
        }),
      ...(typeof detail === 'string' && { detail: detail.slice(0, 300) }),
    });
  }
  return {
    status: 'done',
    results: criteria.map(({ id }) => found.get(id)!),
    output: limitJsOutput(output as string[]),
    ...(typeof preview === 'string' &&
      preview.length <= jsOutputLimits.chars && { preview }),
  };
}

// One run's messages: the harness's ready and its answer, only from the run
// frame's window, each once.
export function createJsRunGate(
  frame: () => unknown,
  criteria: readonly CheckCriterion[],
) {
  let ready = false;
  let finished = false;
  return {
    read(event: {
      source: unknown;
      data: unknown;
    }): { kind: 'ready' } | { kind: 'result'; message: JsCheckMessage } | null {
      if (finished) return null;
      const source = frame();
      if (!source || event.source !== source) return null;
      const data = event.data as { type?: unknown } | null;
      if (data && typeof data === 'object' && data.type === 'elzero-js-ready') {
        if (ready) return null;
        ready = true;
        return { kind: 'ready' };
      }
      const message = readJsCheckMessage(event.data, criteria);
      if (!message) return null;
      finished = true;
      return { kind: 'result', message };
    },
  };
}

// What a run reports: passed or failed from the cases; a timeout or a
// browser that could not run it is an error, which the server keeps pending
// (error_retryable), never failed.
export function jsOutcome(message: JsCheckMessage): {
  outcome: 'passed' | 'failed' | 'error';
  notice: null | 'timeout' | 'unsupported';
} {
  if (message.status !== 'done')
    return { outcome: 'error', notice: message.status };
  return {
    outcome: message.results.every((r) => r.passed) ? 'passed' : 'failed',
    notice: null,
  };
}

export const jsCheckText = {
  en: {
    script: 'JavaScript',
    workerNote:
      'Your JavaScript runs only in this browser, in an isolated worker with no network access.',
    consoleTitle: 'Console output',
    consoleEmpty: 'Nothing was printed.',
    timeout: 'Your code took too long — check for a loop that never ends.',
    unsupported:
      'This browser could not run the check. This is not a fail. Try another browser, then run it again.',
  },
  ar: {
    script: 'كود JavaScript',
    workerNote:
      'يعمل كود JavaScript في هذا المتصفح فقط، داخل عامل معزول بلا اتصال بالشبكة.',
    consoleTitle: 'مخرجات الـ console',
    consoleEmpty: 'لم يُطبع شيء.',
    timeout: 'استغرق الكود وقتًا طويلًا — تحقّق من وجود حلقة لا تنتهي.',
    unsupported:
      'تعذّر على هذا المتصفح تشغيل الفحص. هذا ليس رسوبًا. جرّب متصفحًا آخر ثم أعد التشغيل.',
  },
} as const;

// Why a case was not met, in the page locale. The learner-controlled detail
// (a thrown message, a returned value, an engine error) is never part of
// this sentence: jsCaseRows returns it apart, and the page renders it in its
// own <bdi dir="ltr">, so its bidi controls and punctuation cannot reorder
// the sentence or the rest of the row (review 125 round 1, finding 1).
const reasonText: Record<
  'en' | 'ar',
  Record<JsReason, (name: string) => string>
> = {
  en: {
    notFound: (name) => `Function ${name} was not found`,
    threw: () => 'The call threw an error:',
    codeThrew: () => 'Your code threw an error:',
    syntax: () => 'Your code has a syntax error:',
    returned: () => 'The call returned',
    notComparable: () => 'The call returned a value that cannot be compared',
    didNotThrow: () => 'The call did not throw an error',
    outputDiffers: () => 'The console output was different',
    componentNotFound: (name) => `Component ${name} was not found`,
    renderThrew: () => 'Rendering the component threw an error:',
    tooLarge: () => 'The rendered markup is over 64 KB',
  },
  ar: {
    notFound: (name) => `لم يُعثر على الدالة ${name}`,
    threw: () => 'رمى الاستدعاء خطأ:',
    codeThrew: () => 'رمى الكود خطأ:',
    syntax: () => 'في الكود خطأ في الصياغة:',
    returned: () => 'أرجع الاستدعاء',
    notComparable: () => 'أرجع الاستدعاء قيمة لا يمكن مقارنتها',
    didNotThrow: () => 'لم يرمِ الاستدعاء أي خطأ',
    outputDiffers: () => 'مخرجات الـ console مختلفة',
    componentNotFound: (name) => `لم يُعثر على المكوّن ${name}`,
    renderThrew: () => 'رمى المكوّن خطأ أثناء العرض:',
    tooLarge: () => 'حجم الـ markup المعروض أكبر من 64 كيلوبايت',
  },
};
// The reasons whose sentence is followed by the run's detail.
const withDetail: ReadonlySet<JsReason> = new Set([
  'threw',
  'codeThrew',
  'syntax',
  'returned',
  'renderThrew',
]);

// One result row of a JS run: the criterion's label in the page locale, what
// went wrong as a sentence, and the run's detail apart (text, or null).
export function jsCaseRows(
  results: readonly {
    id: string;
    passed: boolean;
    reason?: string;
    detail?: string;
  }[],
  criteria: readonly CheckCriterion[],
  locale: 'en' | 'ar',
) {
  const byId = new Map(criteria.map((c) => [c.id, c]));
  return results.map(({ id, passed, reason, detail }) => {
    const criterion = byId.get(id);
    // The function of a js-call / js-throws, or the component of a
    // react-render check.
    const check = criterion?.check as
      { name?: unknown; component?: unknown } | undefined;
    const name =
      typeof check?.name === 'string'
        ? check.name
        : typeof check?.component === 'string'
          ? check.component
          : '';
    const known =
      !passed && !!reason && (reasons as readonly string[]).includes(reason);
    return {
      id,
      label: criterion?.[locale] ?? id,
      passed,
      message: known ? reasonText[locale][reason as JsReason](name) : null,
      detail:
        known && withDetail.has(reason as JsReason) && detail ? detail : null,
    };
  });
}
