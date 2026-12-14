import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as shared from '@elzero/shared';
import * as runner from './check-runner.js';
import { checkDocument, readCheckMessage } from './check-runner.js';

// #109: per-task browser check criteria. Spec: .abdy/jobs/109/spec.md.
// Contract (beyond the spec text):
// - checkDocument(html, css, nonce, criteria) and readCheckMessage(data,
//   criteria) take the run's criteria last. The existing #20 tests still call
//   them without criteria, so that argument defaults to the generic set.
// - The checker is one nonce'd <script> whose text is the whole interpreter
//   with the criteria embedded as data. These tests take that text from the
//   srcdoc and run it in node:vm against a minimal fake document (no DOM
//   dependency in the repo), with `document`, `parent`, `window` and the
//   CSSOM rule classes as globals and document.readyState 'complete'.
// - @elzero/shared exports genericCheckCriteria and checksFor (read through
//   the namespace so a missing export fails each test on its own).
type Criterion = NonNullable<Parameters<typeof checkDocument>[3]>[number];
type Check = Criterion['check'];

const nonce = 'a1b2c3d4e5f6a7b8c9d0';
const { genericCheckCriteria, checksFor } = shared;
const example = () => checksFor('local-smoke-assignment');

// --- A minimal fake DOM and CSSOM -------------------------------------------

type Child = FakeElement | string;
class FakeElement {
  readonly nodeType = 1;
  parentNode: FakeElement | FakeDocument | null = null;
  readonly childNodes: Child[];
  constructor(
    readonly localName: string,
    readonly attributes: Record<string, string>,
    children: Child[],
  ) {
    this.childNodes = children;
    for (const child of children)
      if (child instanceof FakeElement) child.parentNode = this;
  }
  get tagName() {
    return this.localName.toUpperCase();
  }
  get nodeName() {
    return this.tagName;
  }
  get parentElement() {
    return this.parentNode instanceof FakeElement ? this.parentNode : null;
  }
  get children() {
    return collection(
      this.childNodes.filter((c): c is FakeElement => typeof c !== 'string'),
    );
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
    return this.children.flatMap((c) => [c, ...c.descendants()]);
  }
  getElementsByTagName(tag: string) {
    const name = tag.toLowerCase();
    return collection(
      this.descendants().filter((e) => name === '*' || e.localName === name),
    );
  }
}
function collection<T>(items: T[]) {
  return Object.assign(items, {
    item: (i: number) => items[i] ?? null,
  });
}

class CSSRule {
  static STYLE_RULE = 1;
  static MEDIA_RULE = 4;
  static SUPPORTS_RULE = 12;
}
class CSSStyleRule extends CSSRule {
  readonly type = 1;
  readonly style: Record<string, unknown>;
  constructor(
    readonly selectorText: string,
    declarations: Record<string, string>,
  ) {
    super();
    const names = Object.keys(declarations);
    this.style = Object.assign(
      {
        length: names.length,
        item: (i: number) => names[i] ?? '',
        getPropertyValue: (name: string) => declarations[name] ?? '',
        getPropertyPriority: () => '',
      },
      { ...names },
      declarations,
    );
  }
}
class CSSMediaRule extends CSSRule {
  readonly type = 4;
  readonly media: { mediaText: string };
  constructor(
    readonly conditionText: string,
    readonly cssRules: CSSRule[],
  ) {
    super();
    this.media = { mediaText: conditionText };
  }
}
class CSSSupportsRule extends CSSRule {
  readonly type = 12;
  constructor(
    readonly conditionText: string,
    readonly cssRules: CSSRule[],
  ) {
    super();
  }
}

class FakeDocument {
  readonly nodeType = 9;
  readonly readyState = 'complete';
  readonly styleSheets: { cssRules: CSSRule[] }[];
  constructor(
    readonly documentElement: FakeElement,
    rules: CSSRule[],
  ) {
    documentElement.parentNode = this;
    this.styleSheets = collection([{ cssRules: collection(rules) }]);
  }
  get head() {
    return this.documentElement.getElementsByTagName('head')[0] ?? null;
  }
  get body() {
    return this.documentElement.getElementsByTagName('body')[0] ?? null;
  }
  getElementsByTagName(tag: string) {
    const name = tag.toLowerCase();
    const root = this.documentElement;
    return collection(
      [root, ...root.descendants()].filter(
        (e) => name === '*' || e.localName === name,
      ),
    );
  }
  addEventListener() {}
  removeEventListener() {}
}

const h = (
  tag: string,
  attrs: Record<string, string> = {},
  ...children: Child[]
) => new FakeElement(tag, attrs, children);
// A page: <html attrs><head>head</head><body>body</body></html>.
const page = (
  body: Child[],
  {
    head = [h('title', {}, 'Page')],
    html = { lang: 'en' },
    rules = [new CSSStyleRule('p', { color: 'red' })] as CSSRule[],
  }: {
    head?: Child[];
    html?: Record<string, string>;
    rules?: CSSRule[];
  } = {},
) =>
  new FakeDocument(
    h('html', html, h('head', {}, ...head), h('body', {}, ...body)),
    rules,
  );

// The checker script exactly as the srcdoc carries it.
function scriptOf(doc: string) {
  const scripts = [
    ...doc.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi),
  ].map((m) => m[1]);
  assert.equal(scripts.length, 1, 'exactly one script');
  return scripts[0];
}

// Runs the interpreter from checkDocument against a fake document and
// returns the posted message (copied out of the vm realm).
function runChecker(criteria: Criterion[], document: FakeDocument) {
  const posted: unknown[] = [];
  const context: Record<string, unknown> = {
    document,
    parent: {
      postMessage: (message: unknown) =>
        posted.push(JSON.parse(JSON.stringify(message))),
    },
    CSSRule,
    CSSStyleRule,
    CSSMediaRule,
    CSSSupportsRule,
    console,
  };
  context.window = context;
  context.self = context;
  context.top = context.parent;
  vm.runInNewContext(scriptOf(checkDocument('', '', nonce, criteria)), context);
  assert.equal(posted.length, 1, 'one message');
  return posted[0] as { type: string; results: unknown[] };
}
const crit = (id: string, check: Check): Criterion =>
  ({ id, en: `${id} en`, ar: `${id} ar`, check }) as Criterion;
// Results for one criterion per case, checked against the expected pass.
function expectEach(cases: [string, Check, FakeDocument, boolean][]): void {
  for (const [name, check, doc, expected] of cases) {
    const message = runChecker([crit('c', check)], doc);
    assert.equal(message.type, 'elzero-check', name);
    assert.deepEqual(message.results, [{ id: 'c', passed: expected }], name);
  }
}

// --- AC6: per-kind behaviour -------------------------------------------------

test('AC6: element-count at, below and above min/max', () => {
  const ps = (n: number) =>
    page(Array.from({ length: n }, (_, i) => h('p', {}, `p${i}`)));
  const between = { kind: 'element-count', tag: 'p', min: 2, max: 3 } as Check;
  expectEach([
    ['1 p, min 2', between, ps(1), false],
    ['2 p, min 2', between, ps(2), true],
    ['3 p, max 3', between, ps(3), true],
    ['4 p, max 3', between, ps(4), false],
    [
      '0 p, max 0',
      { kind: 'element-count', tag: 'p', max: 0 } as Check,
      ps(0),
      true,
    ],
    [
      '1 p, max 0',
      { kind: 'element-count', tag: 'p', max: 0 } as Check,
      ps(1),
      false,
    ],
    [
      '5 p, min 1',
      { kind: 'element-count', tag: 'p', min: 1 } as Check,
      ps(5),
      true,
    ],
    [
      '0 p, min 1',
      { kind: 'element-count', tag: 'p', min: 1 } as Check,
      ps(0),
      false,
    ],
  ]);
});

test('AC6: element-count within a container', () => {
  const inputs = (n: number) =>
    Array.from({ length: n }, (_, i) => h('input', { name: `i${i}` }));
  const within = {
    kind: 'element-count',
    tag: 'input',
    min: 3,
    within: 'form',
  } as Check;
  expectEach([
    ['form with 3 inputs', within, page([h('form', {}, ...inputs(3))]), true],
    [
      'form with 3 nested inputs',
      within,
      page([
        h(
          'form',
          {},
          h('div', {}, ...inputs(2)),
          h('p', {}, h('label', {}, ...inputs(1))),
        ),
      ]),
      true,
    ],
    [
      '3 inputs over 2 forms',
      within,
      page([h('form', {}, ...inputs(2)), h('form', {}, ...inputs(1))]),
      false,
    ],
    ['3 inputs, no form', within, page(inputs(3)), false],
    [
      '2 inputs in form, 1 outside',
      within,
      page([h('form', {}, ...inputs(2)), ...inputs(1)]),
      false,
    ],
    [
      'one of two forms has 3',
      within,
      page([h('form', {}, ...inputs(1)), h('form', {}, ...inputs(3))]),
      true,
    ],
    [
      'max 1 within form: one form with 1 input',
      { kind: 'element-count', tag: 'input', max: 1, within: 'form' } as Check,
      page([h('form', {}, ...inputs(4)), h('form', {}, ...inputs(1))]),
      true,
    ],
    [
      'max 1 within form: every form has 2',
      { kind: 'element-count', tag: 'input', max: 1, within: 'form' } as Check,
      page([h('form', {}, ...inputs(2)), h('form', {}, ...inputs(2))]),
      false,
    ],
  ]);
});

test('AC6: element-text blank and non-blank', () => {
  const text = { kind: 'element-text', tag: 'h2' } as Check;
  expectEach([
    ['no h2', text, page([]), false],
    ['empty h2', text, page([h('h2')]), false],
    ['blank h2', text, page([h('h2', {}, '  \n\t ')]), false],
    ['text h2', text, page([h('h2', {}, ' Hello ')]), true],
    ['nested text', text, page([h('h2', {}, h('span', {}, 'Hi'))]), true],
    [
      'second h2 has text',
      text,
      page([h('h2', {}, ' '), h('h2', {}, 'B')]),
      true,
    ],
  ]);
});

test('AC6: attribute with every true/false, nonEmpty true/false, and no elements', () => {
  const a = (every: boolean, nonEmpty: boolean) =>
    ({
      kind: 'attribute',
      tag: 'a',
      attribute: 'href',
      every,
      nonEmpty,
    }) as Check;
  const links = (...hrefs: (string | null)[]) =>
    page(hrefs.map((href) => h('a', href === null ? {} : { href }, 'x')));
  expectEach([
    ['every: all have it', a(true, false), links('/a', '/b'), true],
    ['every: one missing', a(true, false), links('/a', null), false],
    ['every: one empty, nonEmpty false', a(true, false), links('/a', ''), true],
    [
      'every: one blank, nonEmpty true',
      a(true, true),
      links('/a', '  '),
      false,
    ],
    ['every: all set, nonEmpty true', a(true, true), links('/a', '/b'), true],
    ['every: no elements', a(true, true), links(), true],
    ['some: one has it', a(false, false), links(null, '/b'), true],
    ['some: none has it', a(false, false), links(null, null), false],
    [
      'some: only empty, nonEmpty false',
      a(false, false),
      links(null, ''),
      true,
    ],
    [
      'some: only blank, nonEmpty true',
      a(false, true),
      links(null, ' '),
      false,
    ],
    ['some: one set, nonEmpty true', a(false, true), links(' ', '/b'), true],
    ['some: no elements', a(false, false), links(), false],
  ]);
});

test('AC6: any-element hit and miss', () => {
  const any = { kind: 'any-element', tags: ['nav', 'aside'] } as Check;
  expectEach([
    ['aside present', any, page([h('div', {}, h('aside'))]), true],
    ['nav present', any, page([h('nav')]), true],
    ['neither', any, page([h('div'), h('section')]), false],
  ]);
});

test('AC6: css-rule-count counts the learner rules', () => {
  const two = { kind: 'css-rule-count', min: 2 } as Check;
  const rule = (s: string) => new CSSStyleRule(s, { color: 'red' });
  expectEach([
    ['no rules', two, page([], { rules: [] }), false],
    ['one rule', two, page([], { rules: [rule('p')] }), false],
    ['two rules', two, page([], { rules: [rule('p'), rule('a')] }), true],
  ]);
});

test('AC6: css-property with and without value, case and spaces, inside @media', () => {
  const display = { kind: 'css-property', property: 'display' } as Check;
  const flex = {
    kind: 'css-property',
    property: 'display',
    value: 'flex',
  } as Check;
  const font = {
    kind: 'css-property',
    property: 'font-family',
    value: 'arial, sans-serif',
  } as Check;
  const with_ = (rules: CSSRule[]) => page([], { rules });
  const style = (declarations: Record<string, string>) =>
    new CSSStyleRule('.x', declarations);
  expectEach([
    [
      'display set, no value',
      display,
      with_([style({ display: 'grid' })]),
      true,
    ],
    ['display absent', display, with_([style({ color: 'red' })]), false],
    ['display empty', display, with_([style({ display: '' })]), false],
    ['no rules', display, with_([]), false],
    ['display flex', flex, with_([style({ display: 'flex' })]), true],
    ['display grid', flex, with_([style({ display: 'grid' })]), false],
    ['case and spaces', flex, with_([style({ display: '  FLEX ' })]), true],
    [
      'spaces collapse',
      font,
      with_([style({ 'font-family': ' Arial,   Sans-Serif ' })]),
      true,
    ],
    [
      'inside @media',
      flex,
      with_([
        style({ color: 'red' }),
        new CSSMediaRule('(min-width: 600px)', [style({ display: 'flex' })]),
      ]),
      true,
    ],
    [
      'inside @supports then @media',
      flex,
      with_([
        new CSSSupportsRule('(display: flex)', [
          new CSSMediaRule('screen', [style({ display: 'flex' })]),
        ]),
      ]),
      true,
    ],
    [
      'other property has the value',
      flex,
      with_([style({ 'justify-content': 'flex' })]),
      false,
    ],
  ]);
});

test('AC6: results come back in criteria order with only id and passed', () => {
  const doc = page([h('h2', {}, 'x')]);
  const criteria = [
    crit('z-last', { kind: 'element-text', tag: 'nav' } as Check),
    crit('a-first', { kind: 'element-text', tag: 'h2' } as Check),
    crit('m-mid', { kind: 'css-rule-count', min: 1 } as Check),
  ];
  const message = runChecker(criteria, doc);
  assert.deepEqual(message, {
    type: 'elzero-check',
    results: [
      { id: 'z-last', passed: false },
      { id: 'a-first', passed: true },
      { id: 'm-mid', passed: true },
    ],
  });
});

test('AC6: an unknown kind gives passed false', () => {
  const message = runChecker(
    [
      crit('odd', { kind: 'selector', selector: 'h1' } as unknown as Check),
      crit('ok', { kind: 'element-text', tag: 'title' } as Check),
    ],
    page([]),
  );
  assert.deepEqual(message.results, [
    { id: 'odd', passed: false },
    { id: 'ok', passed: true },
  ]);
});

// --- AC7: the generic set matches the #20 checker ------------------------------

const all = [
  'has-title',
  'has-h1',
  'html-lang',
  'img-alt',
  'semantic',
  'has-css',
];
// What the #20 checker gave for each fixture: every id passes but `fails`.
const fixtures: [string, FakeDocument, string[]][] = [
  [
    'meets all 6',
    page([h('header'), h('h1', {}, 'Hi'), h('img', { src: 'a.png', alt: '' })]),
    [],
  ],
  [
    'empty title',
    page([h('main'), h('h1', {}, 'Hi')], { head: [h('title', {}, '   ')] }),
    ['has-title'],
  ],
  [
    'blank first title, text in the second',
    page([h('main'), h('h1', {}, 'Hi')], {
      head: [h('title', {}, ' '), h('title', {}, 'Visible')],
    }),
    ['has-title'],
  ],
  [
    'no title',
    page([h('main'), h('h1', {}, 'Hi')], { head: [] }),
    ['has-title'],
  ],
  ['two h1', page([h('main'), h('h1', {}, 'A'), h('h1', {}, 'B')]), ['has-h1']],
  ['no h1', page([h('main')]), ['has-h1']],
  [
    'missing lang',
    page([h('main'), h('h1', {}, 'A')], { html: {} }),
    ['html-lang'],
  ],
  [
    'blank lang',
    page([h('main'), h('h1', {}, 'A')], { html: { lang: ' ' } }),
    ['html-lang'],
  ],
  [
    'one img without alt',
    page([h('main'), h('h1', {}, 'A'), h('img', { alt: 'ok' }), h('img', {})]),
    ['img-alt'],
  ],
  ['no semantic element', page([h('div', {}, h('h1', {}, 'A'))]), ['semantic']],
  ['no CSS', page([h('footer'), h('h1', {}, 'A')], { rules: [] }), ['has-css']],
  [
    'nothing at all',
    page([h('div')], { head: [], html: {}, rules: [] }),
    ['has-title', 'has-h1', 'html-lang', 'semantic', 'has-css'],
  ],
];

test('AC7: the generic set gives the #20 result per criterion', () => {
  for (const [name, doc, fails] of fixtures) {
    const message = runChecker(genericCheckCriteria as Criterion[], doc);
    assert.deepEqual(
      message.results,
      all.map((id) => ({ id, passed: !fails.includes(id) })),
      name,
    );
  }
});

test('AC7: every semantic tag of #20 counts on its own', () => {
  for (const tag of ['header', 'nav', 'main', 'footer', 'section', 'article']) {
    const message = runChecker(
      genericCheckCriteria as Criterion[],
      page([h('h1', {}, 'A'), h(tag)]),
    );
    assert.deepEqual(
      message.results,
      all.map((id) => ({ id, passed: true })),
      tag,
    );
  }
});

test('AC7: the example definition on the live-check pages', () => {
  const inputs = (n: number) => Array.from({ length: n }, () => h('input'));
  const flex = [new CSSStyleRule('form', { display: 'flex' })];
  const ids = example().map((c) => c.id);
  const met = runChecker(
    example() as Criterion[],
    page([h('form', {}, ...inputs(3))], { rules: flex }),
  );
  assert.deepEqual(
    met.results,
    ids.map((id) => ({ id, passed: true })),
  );
  const missing = runChecker(
    example() as Criterion[],
    page([h('form', {}, ...inputs(2))], { rules: flex }),
  );
  assert.deepEqual(
    missing.results,
    ids.map((id) => ({ id, passed: id !== 'form-three-inputs' })),
  );
});

// --- AC8: the sandbox document stays the same --------------------------------

const cspOf = (doc: string) =>
  /<meta http-equiv="Content-Security-Policy" content="[^"]*">/.exec(doc)?.[0];

test('AC8: the example definition keeps one nonce script and the same CSP line', () => {
  const doc = checkDocument('<h1>Hi</h1>', 'p{}', nonce, example());
  assert.equal((doc.match(/<script/gi) ?? []).length, 1);
  assert.equal((doc.match(/<\/script/gi) ?? []).length, 1);
  assert.ok(doc.includes(`<script nonce="${nonce}">`));
  const generic = checkDocument('<h1>Hi</h1>', 'p{}', nonce);
  assert.ok(cspOf(doc));
  assert.equal(cspOf(doc), cspOf(generic));
  assert.equal(
    cspOf(doc),
    cspOf(checkDocument('', '', nonce, genericCheckCriteria as Criterion[])),
  );
});

test('AC8: embedded data escapes <, >, &, U+2028 and U+2029 and carries no labels', () => {
  const hostile = '</script><script>alert(1)//&  ';
  const criteria = [
    {
      id: hostile,
      en: 'LABEL-SENTINEL-EN',
      ar: 'LABEL-SENTINEL-AR',
      check: { kind: 'element-text', tag: hostile },
    } as unknown as Criterion,
    crit('ok', { kind: 'element-text', tag: 'title' } as Check),
  ];
  const doc = checkDocument('<p>x</p>', '', nonce, criteria);
  assert.equal((doc.match(/<script/gi) ?? []).length, 1);
  assert.equal((doc.match(/<\/script/gi) ?? []).length, 1);
  assert.ok(!doc.includes('alert(1)//&'), 'no raw &');
  assert.ok(!doc.includes(' '), 'no raw U+2028');
  assert.ok(!doc.includes(' '), 'no raw U+2029');
  assert.match(
    doc,
    /\\u003c\/script\\u003e\\u003cscript\\u003ealert\(1\)\/\/\\u0026\\u2028\\u2029/i,
  );
  assert.ok(!doc.includes('LABEL-SENTINEL'), 'labels are not embedded');
  assert.equal(cspOf(doc), cspOf(checkDocument('', '', nonce)));
  // The data still round-trips to the same ids.
  const message = runChecker(criteria, page([]));
  assert.deepEqual(message.results, [
    { id: hostile, passed: false },
    { id: 'ok', passed: true },
  ]);
});

// --- AC9: no code from data --------------------------------------------------

test('AC9: the interpreter never evaluates code, writes markup or builds selectors', () => {
  for (const criteria of [
    genericCheckCriteria as Criterion[],
    example() as Criterion[],
  ]) {
    const script = scriptOf(checkDocument('', '', nonce, criteria));
    assert.ok(script.length > 0);
    for (const banned of [
      /\beval\b/,
      /\bFunction\s*\(/,
      /innerHTML/,
      /insertAdjacentHTML/,
      /document\.write/,
      /querySelector/,
    ])
      assert.ok(!banned.test(script), `script has ${banned}`);
  }
});

// --- AC10: the frame message must match the run's criteria --------------------

test('AC10: readCheckMessage accepts exactly the given criteria ids', () => {
  const ex = example() as Criterion[];
  const generic = genericCheckCriteria as Criterion[];
  const ok = (criteria: Criterion[]) =>
    criteria.map(({ id }, i) => ({ id, passed: i % 2 === 0 }));
  const message = (results: unknown) => ({ type: 'elzero-check', results });
  assert.deepEqual(readCheckMessage(message(ok(ex)), ex), ok(ex));
  assert.deepEqual(
    readCheckMessage(message(ok(generic)), generic),
    ok(generic),
  );
  const bad = (results: unknown, criteria: Criterion[], why: string) =>
    assert.equal(readCheckMessage(message(results), criteria), null, why);
  bad(ok(ex).slice(1), ex, 'missing id');
  bad([...ok(ex), { id: 'extra', passed: true }], ex, 'extra id');
  bad(
    [...ok(ex).slice(0, -1), { ...ok(ex)[0] }],
    ex,
    'repeated id, same length',
  );
  bad([...ok(ex), ok(ex)[0]], ex, 'repeated id, longer');
  bad(ok(generic), ex, 'generic ids on an example run');
  bad(ok(ex), generic, 'example ids on a generic run');
  bad(
    ok(ex).map((r) => ({ ...r, passed: 'true' })),
    ex,
    'non-boolean passed',
  );
  bad(
    ok(ex).map((r) => ({ id: r.id })),
    ex,
    'missing passed',
  );
  assert.equal(readCheckMessage({ type: 'other', results: ok(ex) }, ex), null);
  assert.equal(readCheckMessage({ results: ok(ex) }, ex), null);
  assert.equal(readCheckMessage(null, ex), null);
  assert.equal(readCheckMessage({ type: 'elzero-check' }, ex), null);
});

test('AC10: a repeated generic id is refused too', () => {
  const generic = genericCheckCriteria as Criterion[];
  const results = generic.map(({ id }) => ({ id, passed: true }));
  results[1] = { id: results[0].id, passed: true };
  assert.equal(
    readCheckMessage({ type: 'elzero-check', results }, generic),
    null,
  );
});

// --- AC13: the runner uses the assignment's own criteria ----------------------
// Source facts: no DOM harness in the repo renders a finished run.

test('AC13: CheckRunner takes its criteria from checksFor and uses them everywhere', () => {
  const tsx = readFileSync(
    new URL('./assignments/[id]/check-runner.tsx', import.meta.url),
    'utf8',
  );
  assert.match(tsx, /checksFor\(\s*assignmentKey\s*\)/);
  assert.match(tsx, /checkDocument\(\s*html,\s*css,\s*newNonce\(\),\s*\w+/);
  assert.match(tsx, /readCheckMessage\(\s*event\.data,\s*\w+/);
  // Labels come from the run's criteria, not the generic constant.
  assert.ok(!/checkCriteria\.find\(/.test(tsx), 'no generic label lookup');
  assert.match(tsx, /\[locale\]/);
  // The report still sends the id as the label; the server replaces it.
  assert.match(tsx, /label:\s*key/);
  assert.match(tsx, /every\(\(r\) => r\.passed\)/);
});

// --- Round 2 (fix-r2.md) -------------------------------------------------------

test('r2: element-text with match first counts only the first element', () => {
  const first = { kind: 'element-text', tag: 'h2', match: 'first' } as Check;
  const any = { kind: 'element-text', tag: 'h2', match: 'any' } as Check;
  const plain = { kind: 'element-text', tag: 'h2' } as Check;
  const blankThenText = () => page([h('h2', {}, ' '), h('h2', {}, 'B')]);
  const textThenBlank = () => page([h('h2', {}, 'A'), h('h2', {}, ' ')]);
  expectEach([
    ['first: blank then text', first, blankThenText(), false],
    ['first: text then blank', first, textThenBlank(), true],
    ['first: none', first, page([]), false],
    ['any: blank then text', any, blankThenText(), true],
    ['default: blank then text', plain, blankThenText(), true],
    ['any: all blank', any, page([h('h2', {}, ' '), h('h2')]), false],
  ]);
});

test('r2: has-title is false for <title> </title><title>Visible</title>', () => {
  const titles = [h('title', {}, ' '), h('title', {}, 'Visible')];
  for (const criteria of [genericCheckCriteria, example()]) {
    const message = runChecker(
      criteria as Criterion[],
      page([h('main'), h('h1', {}, 'A')], { head: titles }),
    );
    assert.deepEqual(
      (message.results as { id: string; passed: boolean }[]).find(
        (r) => r.id === 'has-title',
      ),
      { id: 'has-title', passed: false },
    );
  }
});

test('r2: checkRows renders an id outside the run criteria with the server label', () => {
  const { checkRows } = runner;
  const criteria = example();
  const title = criteria.find((c) => c.id === 'has-title');
  assert.ok(title);
  const rows = [
    { id: 'has-title', label: 'The page has a title', passed: true },
    { id: 'retired-criterion', label: 'An old catalog label', passed: false },
    { id: 'no-label', passed: true },
  ];
  assert.deepEqual(checkRows(rows, criteria, 'ar'), [
    { id: 'has-title', label: title.ar, passed: true },
    { id: 'retired-criterion', label: 'An old catalog label', passed: false },
    { id: 'no-label', label: 'no-label', passed: true },
  ]);
  assert.deepEqual(checkRows(rows, criteria, 'en')[0], {
    id: 'has-title',
    label: title.en,
    passed: true,
  });
  assert.deepEqual(checkRows([], criteria, 'en'), []);
});

test('r2: CheckRunner shows the server job criteria through checkRows', () => {
  const tsx = readFileSync(
    new URL('./assignments/[id]/check-runner.tsx', import.meta.url),
    'utf8',
  );
  assert.match(tsx, /checkRows\(/);
  assert.match(tsx, /data\.job\.criteria/);
});
