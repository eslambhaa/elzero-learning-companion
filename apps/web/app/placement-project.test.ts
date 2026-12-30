import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { DOMParser } from 'linkedom';
import { PLACEMENT_PRACTICAL_ANSWER_MAX_LENGTH } from '@elzero/shared';
import {
  checkProject,
  type Criterion,
  type FrameResult,
  type FrameRun,
  type ProjectCheck,
} from './_placement-project/project-checks';
import { projectText } from './_placement-project/project-copy';
import {
  joinFiles,
  projectFiles,
  projectReady,
  readBrief,
  splitFiles,
} from './_placement-project/project-files';
import {
  linkedPage,
  projectDocument,
  runsScript,
} from './_placement-project/project-frame';
import { buildReact, isReactProject } from './_placement-project/project-react';
import {
  projectReactRuntime,
  projectReactVersions,
} from './sandbox/project-react-runtime.generated';

// A placement project (#41): its files in one answer, its brief, the source
// checks and the closed frame's markup. What the frame does in a browser is
// tested in Chromium (e2e/exercises/placement-project.spec.ts).
const nonce = 'a'.repeat(32);

test('the first line of a prompt names the files; anything else is an ordinary task', () => {
  assert.deepEqual(
    projectFiles('(files:index.html,a-b.html,style.css)\nText'),
    ['index.html', 'a-b.html', 'style.css'],
  );
  assert.deepEqual(
    projectFiles('(files:index.html,data.json,main.jsx,App.jsx)\nText'),
    ['index.html', 'data.json', 'main.jsx', 'App.jsx'],
  );
  for (const prompt of [
    'Write a page',
    'Text\n(files:index.html)\n',
    '(files:style.css)\nText',
    '(files:index.html,index.html)\nText',
    '(files:index.html,../x.html)\nText',
    '(files:index.html,x.php)\nText',
  ])
    assert.equal(projectFiles(prompt), null, prompt);
});

test('the files come back from the one answer exactly as they were typed', () => {
  const names = ['index.html', 'about.html', 'style.css'];
  for (const texts of [
    ['<h1>أهلًا</h1>\n', '', 'a {\n}'],
    ['', '', ''],
    ['\n\n', 'x\n', '\n'],
    // Lines that look like the headings of the format.
    ['===== about.html =====\nmine', '\\===== style.css =====', '====='],
  ]) {
    const files = names.map((name, i) => ({ name, text: texts[i]! }));
    assert.deepEqual(splitFiles(names, joinFiles(files)), files);
  }
  assert.deepEqual(
    splitFiles(names, '').map(({ text }) => text),
    ['', '', ''],
  );
});

test('a project can be sent once something is written and it fits', () => {
  const names = ['index.html', 'style.css'];
  const answer = (text: string) =>
    joinFiles([
      { name: 'index.html', text },
      { name: 'style.css', text: ' ' },
    ]);
  assert.equal(projectReady(names, ''), false);
  assert.equal(projectReady(names, answer('')), false);
  assert.equal(projectReady(names, answer('<p>')), true);
  assert.equal(PLACEMENT_PRACTICAL_ANSWER_MAX_LENGTH, 60000);
  assert.equal(projectReady(names, answer('a'.repeat(60000))), false);
});

test('the brief reads as paragraphs and parts with numbered steps', () => {
  assert.deepEqual(
    readBrief(
      '(files:index.html)\nTitle\nClient\n## Page\n1. One\n2. Two\n## Style\n3. Three\nEnd',
    ),
    [
      { kind: 'text', text: 'Title' },
      { kind: 'text', text: 'Client' },
      { kind: 'part', title: 'Page', first: 1, steps: ['One', 'Two'] },
      { kind: 'part', title: 'Style', first: 3, steps: ['Three'] },
      { kind: 'text', text: 'End' },
    ],
  );
});

const files = (site: Record<string, string>) =>
  Object.entries(site).map(([name, text]) => ({ name, text }));
const good = {
  'index.html': `<!DOCTYPE html><html lang="en"><head><title>One</title><link rel="stylesheet" href="style.css"></head>
<body><main><h1>One</h1><h2>Two</h2><p class="a">Text ©</p><ul><li>1</li><li>2</li></ul>
<table><tr><th>A</th><th>B</th></tr><tr><td colspan="2">x</td></tr><tr><td rowspan="2">1</td><td>2</td></tr><tr><td>3</td></tr></table>
<form id="f"><label for="n">Name</label><input id="n" name="n"><label><input type="radio" name="r" value="1"> 1</label><label><input type="radio" name="r" value="2"> 2</label><button>Go</button></form>
<img src="a.png" alt="A boat"></main></body></html>`,
  'two.html':
    '<!-- note --><!doctype html><html lang="en"><head><title>Two</title></head><body><h1>Two</h1><h3>Three</h3></body></html>',
  'style.css': 'p { color: red }',
};
async function outcomes(
  checks: Record<string, ProjectCheck[]>,
  site: Record<string, string> = good,
  frame: (run: FrameRun) => Promise<FrameResult[] | null> = async () => null,
) {
  return checkProject(
    files(site),
    Object.entries(checks).map(
      ([key, list]) => ({ key, observation: key, checks: list }) as Criterion,
    ),
    (html) =>
      new DOMParser().parseFromString(html, 'text/html') as unknown as Document,
    frame,
  );
}

test('the source checks read the code as written, page by page', async () => {
  const met: Record<string, ProjectCheck[]> = {
    source: [{ kind: 'source', starts: '<!doctype html', page: '*' }],
    count: [{ kind: 'count', at: 'main li', min: 2, max: 2 }],
    text: [{ kind: 'text', at: '.a', contains: '©' }],
    attr: [{ kind: 'attr', at: 'img', name: 'alt', notFile: true }],
    each: [{ kind: 'each', at: 'form label', has: 'input' }],
    table: [{ kind: 'table', at: 'table', columns: 2, rows: 3 }],
    labelled: [{ kind: 'labelled', at: '#f' }],
    named: [{ kind: 'named', at: '#f' }],
    order: [{ kind: 'order', at: ['h1', 'table', 'form'] }],
    distinct: [{ kind: 'distinct', at: 'head title' }],
    same: [{ kind: 'same', at: '[type=radio]', name: 'name' }],
    unique: [{ kind: 'unique', at: '[type=radio]', name: 'value' }],
    outline: [{ kind: 'outline' }],
    any: [
      {
        kind: 'any',
        of: [
          { kind: 'count', at: 'video', min: 1 },
          { kind: 'count', at: 'h1', min: 1 },
        ],
      },
    ],
  };
  const missed: Record<string, ProjectCheck[]> = {
    source: [{ kind: 'source', starts: '<html' }],
    count: [{ kind: 'count', at: 'main li', min: 3 }],
    text: [{ kind: 'text', at: 'video' }],
    attr: [{ kind: 'attr', at: 'img', name: 'title' }],
    each: [{ kind: 'each', at: 'ul', has: 'a' }],
    table: [{ kind: 'table', at: 'table', columns: 2, rows: 4 }],
    order: [{ kind: 'order', at: ['form', 'h1'] }],
    distinct: [{ kind: 'distinct', at: 'video' }],
    same: [{ kind: 'same', at: '[type=radio]', name: 'value' }],
    unique: [{ kind: 'unique', at: '[type=radio]', name: 'name' }],
    outline: [{ kind: 'outline', page: 'two.html' }],
    // A check nobody knows, or a selector that cannot be read, is not met.
    unknown: [{ kind: 'count', at: '[[', min: 0 }],
  };
  for (const [key, outcome] of Object.entries(await outcomes(met)))
    // each: the first label holds no field.
    assert.equal(outcome, key === 'each' ? 'missed' : 'met', key);
  // `each` misses above on purpose; here every other kind does.
  for (const [key, outcome] of Object.entries(await outcomes(missed)))
    assert.equal(outcome, 'missed', key);
  assert.deepEqual(
    await outcomes(
      { labelled: met.labelled!, named: met.named! },
      {
        ...good,
        'index.html': good['index.html']
          .replace('for="n"', '')
          .replace('name="n"', ''),
      },
    ),
    { labelled: 'missed', named: 'missed' },
  );
});

test('checks of one page and width share a frame, a play has its own, and no answer means nobody knows', async () => {
  const runs: FrameRun[] = [];
  const result = await outcomes(
    {
      a: [
        { kind: 'fits', width: 375, page: '*' },
        { kind: 'style', at: 'p', property: 'color' },
      ],
      b: [{ kind: 'columns', at: 'li', count: 1, width: 375 }],
      c: [{ kind: 'play', do: [], then: [] }],
      d: [{ kind: 'play', do: [], then: [] }],
      e: [
        { kind: 'count', at: 'video', min: 1 },
        { kind: 'play', do: [], then: [] },
      ],
      // The same actions before two checks: one more frame, not two.
      f: ['ul', 'ol'].map((at) => ({
        kind: 'visible',
        at,
        width: 375,
        after: [{ click: 'button' }],
      })),
      none: [],
    },
    good,
    async (run) => {
      runs.push(run);
      return run.checks[0]!.kind === 'play' ? null : run.checks.map(() => true);
    },
  );
  assert.deepEqual(result, {
    a: 'met',
    b: 'met',
    c: 'unknown',
    d: 'unknown',
    e: 'missed',
    f: 'met',
    none: 'unknown',
  });
  assert.deepEqual(
    runs.map((run) => [run.page, run.width, run.checks.length]),
    [
      ['index.html', 375, 2],
      ['two.html', 375, 1],
      ['index.html', 1200, 1],
      ['index.html', 1200, 1],
      ['index.html', 1200, 1],
      ['index.html', 1200, 1],
      ['index.html', 375, 2],
    ],
  );
});

const inner = (doc: string) =>
  /srcdoc="([^"]*)"/
    .exec(doc)![1]!
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');

test('the frame document has no network, no frames of the learner and the style only through its link', () => {
  const doc = projectDocument(
    files({
      'index.html':
        '<!DOCTYPE html><html><head><META http-equiv="refresh" content="0;url=//x"><link href=\'./style.css\' rel=stylesheet></head><body><iframe src="//x"></iframe><script>steal()</script>',
      'style.css': 'p{}</style><script>x()</script>',
    }),
    'index.html',
    nonce,
  );
  assert.match(doc, /^<!doctype html>/);
  assert.match(doc, /frame-src 'none'/);
  assert.match(doc, /<iframe sandbox="allow-scripts" srcdoc=/);
  const page = inner(doc);
  assert.match(page, /^<!DOCTYPE html><meta http-equiv="Content-Security-/);
  assert.match(page, new RegExp(`script-src 'nonce-${nonce}'; form-action`));
  assert.match(page, /default-src 'none'/);
  assert.match(page, /<link data-was="meta" http-equiv="refresh"/);
  assert.match(page, /&lt;iframe src/);
  assert.match(page, /<style>p\{\}<\\\/style>/);
  assert.equal(page.match(/<style/g)!.length, 2, 'the frame and style.css');
  const bare = projectDocument(
    files({ 'index.html': '<p>', 'style.css': 'p{color:red}' }),
    'index.html',
    nonce,
  );
  assert.doesNotMatch(bare, /color:red/);
  assert.throws(() => projectDocument([], 'index.html', "'; x"));
});

test('a script runs only in a project that has a script.js, through its tag', () => {
  const site = files({
    'index.html':
      '<script defer src="script.js"></script><script src="https://x/y.js"></script>',
    'script.js': `say("</script>", 'é')`,
  });
  assert.equal(runsScript(site), true);
  assert.equal(runsScript(files(good)), false);
  const page = inner(projectDocument(site, 'index.html', nonce));
  assert.match(page, /script-src 'unsafe-inline' data:/);
  assert.match(
    page,
    /<script defer src="data:text\/javascript;charset=utf-8,say\(%22%3C%2Fscript%3E%22%2C%20%27%C3%A9%27\)">/,
  );
});

const reactSite = {
  'index.html':
    '<!DOCTYPE html><div id="root"></div><script type="module" src="./main.jsx"></script><script src="main.jsx"></script>',
  'style.css': 'p{color:red}',
  'data.json': '[1]',
  'main.jsx': `import App from './App'; export const a = <App b="</script>" />;`,
  'App.jsx': 'export default () => <p />;',
};

test('a React project gets React, its files as scripts and one start, through its script tag', async () => {
  assert.equal(isReactProject(files(good)), false);
  assert.equal(isReactProject(files(reactSite)), true);
  const site = files(reactSite);
  assert.equal(runsScript(site), true);
  const build = await buildReact(site);
  assert.equal(build.failure, null);
  assert.match(build.modules['main.jsx']!, /React\.createElement\(/);
  assert.match(build.modules['main.jsx']!, /require\('\.\/App'\)/);
  const page = inner(
    projectDocument(site, 'index.html', nonce, build, 'error'),
  );
  assert.match(page, /default-src 'none'/);
  assert.doesNotMatch(page, /connect-src/);
  // React, two files and the start; the second script tag stays as it was.
  assert.equal(page.match(/<script defer src="data:/g)!.length, 4);
  assert.match(page, /<script src="main\.jsx">/);
  assert.doesNotMatch(page, /b="<\/script>/);
  const start = decodeURIComponent(
    page.match(/src="data:[^,]*,([^"]*)"/g)!.at(-1)!,
  );
  assert.match(start, /\("main\.jsx", \{.*\}, null, "error"\);"$/s);
});

test('a file that cannot be read is named, and none of the files is run', async () => {
  for (const [name, text] of [
    ['App.jsx', 'export default () => <p>;'],
    ['data.json', '[1,]'],
  ] as const) {
    const site = files({ ...reactSite, [name]: text });
    const build = await buildReact(site);
    assert.equal(build.failure?.file, name);
    const page = inner(projectDocument(site, 'index.html', nonce, build));
    assert.equal(page.match(/<script defer src="data:/g)!.length, 2);
  }
});

test('the React of the frame is the installed one, without a network address to load from', () => {
  const load = createRequire(new URL('../package.json', import.meta.url));
  const version = (name: string) =>
    (load(`${name}/package.json`) as { version: string }).version;
  assert.deepEqual(projectReactVersions, {
    react: version('react'),
    reactDom: version('react-dom'),
    reactRouter: version('react-router'),
  });
  assert.doesNotMatch(projectReactRuntime, /<\/script|\bimport\(/i);
});

test('a rendered check reads the page that the frame gives back, and a server state has its own frame', async () => {
  const runs: FrameRun[] = [];
  const rendered = (more: object) =>
    [{ kind: 'count', at: 'p', min: 1, rendered: true, ...more }] as [
      ProjectCheck,
    ];
  const result = await outcomes(
    {
      met: rendered({}),
      missed: rendered({ after: [{ open: '/none' }] }),
      down: [{ kind: 'load', then: [], server: 'down' }],
      unknown: rendered({ server: 'slow' }),
      // The code as written has no paragraph.
      typed: [{ kind: 'count', at: 'p', min: 1 }],
      uses: [{ kind: 'uses', file: '*', words: ['App'] }],
      not: [{ kind: 'uses', file: '*', words: ['color'] }],
    },
    reactSite,
    async (run) => {
      runs.push(run);
      if (run.server === 'slow') return null;
      return run.checks.map((check) =>
        check.kind === 'html' ? (check.after ? '<h1>' : '<p>Hi</p>') : true,
      );
    },
  );
  assert.deepEqual(result, {
    met: 'met',
    missed: 'missed',
    down: 'met',
    unknown: 'unknown',
    typed: 'missed',
    uses: 'met',
    not: 'missed',
  });
  assert.deepEqual(
    runs.map(({ server }) => server),
    [undefined, undefined, 'down', 'slow'],
  );
});

test('a link leads to a file of the project only', () => {
  const names = ['index.html', 'two.html'];
  assert.equal(linkedPage('./two.html#x', names), 'two.html');
  assert.equal(linkedPage('two.html', names), 'two.html');
  for (const href of ['three.html', 'https://x/two.html', '/two.html', ''])
    assert.equal(linkedPage(href, names), null, href);
});

test('the copy has the same keys in both languages', () => {
  const shape = (value: unknown): unknown =>
    typeof value === 'object' && value !== null
      ? Object.fromEntries(
          Object.entries(value).map(([key, v]) => [key, shape(v)]),
        )
      : typeof value;
  assert.deepEqual(shape(projectText.ar), shape(projectText.en));
});
