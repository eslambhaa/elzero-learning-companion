import type { ProjectFile } from './project-files';

// A React placement project (#41): files such as App.jsx beside index.html,
// style.css and data.json. The page turns the JSX into JS with sucrase
// (string to string, nothing runs here); the closed frame (project-frame.ts)
// gets the result, React itself and the small host below, which stands in for
// the bundler and for the parts of a browser that a frame without an address
// and a network does not have. sucrase and React load only when a React
// project runs.

export const isReactProject = (files: readonly ProjectFile[]) =>
  files.some(({ name }) => name.endsWith('.jsx'));

export type ReactBuild = {
  runtime: string;
  /** Every file by name: JS, CSS and JSON as text. */
  modules: Record<string, string>;
  /** A file that could not be read as JSX or JSON, and why. */
  failure: { file: string; message: string } | null;
};
/** How the project's own server answers in a check. */
export type ReactServer = 'slow' | 'down' | 'error' | 'empty';

type Tools = {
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
async function loadTools(): Promise<Tools> {
  const [sucrase, generated] = await Promise.all([
    import('sucrase'),
    import('../sandbox/project-react-runtime.generated'),
  ]);
  return {
    transform: sucrase.transform,
    runtime: generated.projectReactRuntime,
  };
}

/** Reads the project's files for the frame. Nothing of the learner's runs. */
export async function buildReact(
  files: readonly ProjectFile[],
  load: () => Promise<Tools> = loadTools,
): Promise<ReactBuild> {
  const { transform, runtime } = await load();
  const modules: Record<string, string> = {};
  let failure: ReactBuild['failure'] = null;
  for (const { name, text } of files) {
    if (name.endsWith('.html')) continue;
    modules[name] = text;
    try {
      if (/\.jsx?$/.test(name))
        modules[name] = transform(text, {
          transforms: ['jsx', 'imports'],
          jsxRuntime: 'classic',
          production: true,
        }).code;
      else if (name.endsWith('.json') && text.trim() !== '') JSON.parse(text);
    } catch (error) {
      failure ??= {
        file: name,
        message: String(error instanceof Error ? error.message : error).slice(
          0,
          300,
        ),
      };
    }
  }
  return { runtime, modules, failure };
}

// The host. It runs in the frame after React and the files, and starts the
// file that the page's script names. `reload` does what a refresh does: the
// page starts again, and only the address and the two storages stay.
const host = String.raw`(function (entry, texts, failure, server) {
  'use strict';
  var react = window.__elzeroReact, scripts = window.__elzeroFiles || {}, cache = {}, sent = [], pending = 0;
  var first = null, later = window.setTimeout.bind(window);
  function tell(message) {
    parent.parent.postMessage({ type: 'elzero-project-error', message: String(message).slice(0, 400) }, '*');
  }
  addEventListener('error', function (event) { tell(event.message || event.error); });
  addEventListener('unhandledrejection', function (event) {
    tell(event.reason && event.reason.message || event.reason);
  });

  function store() {
    var data = new Map();
    return {
      getItem: function (k) { return data.has(String(k)) ? data.get(String(k)) : null; },
      setItem: function (k, v) {
        if (arguments.length < 2) throw new TypeError('setItem needs a key and a value');
        data.set(String(k), String(v));
      },
      removeItem: function (k) { data.delete(String(k)); },
      clear: function () { data.clear(); },
      key: function (i) { return Array.from(data.keys())[i] || null; },
      get length() { return data.size; }
    };
  }
  ['localStorage', 'sessionStorage'].forEach(function (name) {
    Object.defineProperty(window, name, { configurable: true, value: store() });
  });

  // GET answers with a .json file of the project, and anything that is sent
  // comes back with an id. No request leaves the frame.
  window.fetch = function (input, options) {
    var o = options || {}, url = String(input && input.url || input);
    var method = String(o.method || input && input.method || 'GET').toUpperCase();
    var name = url.replace(/[?#].*$/, '').replace(/^.*\//, '');
    var file = Object.prototype.hasOwnProperty.call(texts, name) && /\.json$/.test(name) ? texts[name] : null;
    var status = 200, body = file;
    if (method !== 'GET') {
      var given = null;
      try { given = JSON.parse(o.body); } catch (e) {}
      sent.push({ method: method, url: url, body: given });
      status = method === 'POST' ? 201 : 200;
      body = JSON.stringify(Object.assign({ id: sent.length }, given));
    } else if (file === null) { status = 404; body = '{"message":"Not found"}'; }
    else if (server === 'empty') body = '[]';
    if (server === 'error') { status = 500; body = '{"message":"Server error"}'; }
    return new Promise(function (resolve, reject) {
      var signal = o.signal;
      function stop() { reject(new DOMException('The request was stopped.', 'AbortError')); }
      if (signal && signal.aborted) return stop();
      if (signal) signal.addEventListener('abort', stop);
      // A check goes on once nothing is on its way, but not for a slow server.
      if (server !== 'slow') pending += 1;
      later(function () {
        if (server !== 'slow') pending -= 1;
        if (server === 'down') reject(new TypeError('Failed to fetch'));
        else resolve(new Response(body, { status: status, headers: { 'Content-Type': 'application/json' } }));
      }, server === 'slow' ? 60000 : method === 'GET' ? 60 : 150);
    });
  };

  function find(name) {
    var bare = name.replace(/^(\.\/|\/)(src\/)?/, ''), all = Object.keys(texts);
    if (!/^(\.|\/)/.test(name)) return null;
    return ['', '.jsx', '.js', '.json'].map(function (end) { return bare + end; })
      .filter(function (n) { return all.indexOf(n) >= 0; })[0] || null;
  }
  function load(name, from) {
    if (Object.prototype.hasOwnProperty.call(react.packages, name)) return react.packages[name];
    var file = find(name);
    if (!file) throw new Error(from + ': cannot find "' + name + '"');
    if (cache[file]) return cache[file].exports;
    var module = cache[file] = { exports: {} };
    if (/\.css$/.test(file)) {
      var style = document.createElement('style');
      style.setAttribute('data-from', file);
      style.textContent = texts[file];
      document.head.appendChild(style);
    } else if (/\.json$/.test(file)) {
      var data = JSON.parse(texts[file]);
      module.exports = Object.assign({}, data && !Array.isArray(data) ? data : null, { default: data });
      Object.defineProperty(module.exports, '__esModule', { value: true });
    } else {
      if (!scripts[file]) throw new Error(file + ': the code cannot be read. Look for a missing bracket.');
      scripts[file].call(undefined, module, module.exports, function (n) { return load(n, file); }, react.packages.react);
    }
    return module.exports;
  }
  function start() {
    if (failure) return tell(failure.file + ': ' + failure.message);
    try { load('./' + entry, 'index.html'); } catch (error) { tell(error && error.message || error); }
  }
  react.sent = sent;
  react.pending = function () { return pending; };
  react.reload = function () {
    react.clear();
    document.querySelectorAll('style[data-from]').forEach(function (s) { s.remove(); });
    document.body.replaceChildren.apply(document.body, first.map(function (n) { return n.cloneNode(true); }));
    cache = {};
    start();
  };
  first = Array.prototype.map.call(document.body.childNodes, function (n) { return n.cloneNode(true); });
  start();
})`;

const data = (code: string) =>
  `data:text/javascript;charset=utf-8,${encodeURIComponent(code).replace(/'/g, '%27')}`;

/**
 * The scripts that start `entry` in the frame, for the place of the page's own
 * script tag. The tags are open: the page's closing tag closes the last one.
 */
export function reactScripts(
  build: ReactBuild,
  entry: string,
  server?: ReactServer,
): string {
  const files = Object.entries(build.modules)
    .filter(([name]) => /\.jsx?$/.test(name))
    // A script each, so a file that the browser cannot read stops only itself.
    .map(
      ([name, code]) =>
        `(window.__elzeroFiles = window.__elzeroFiles || {})[${JSON.stringify(name)}] = function (module, exports, require, React) {${code}\n};`,
    );
  const texts = Object.fromEntries(
    Object.entries(build.modules).map(([name, text]) => [
      name,
      /\.jsx?$/.test(name) ? '' : text,
    ]),
  );
  const last = `${host}(${[entry, texts, build.failure, server ?? null].map((value) => JSON.stringify(value)).join(', ')});`;
  return [build.runtime, ...(build.failure ? [] : files), last]
    .map((code) => `<script defer src="${data(code)}">`)
    .join('</script>');
}
