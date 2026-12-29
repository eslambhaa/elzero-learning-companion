import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as shared from './index.js';

// #109: per-task browser check criteria. Spec: .abdy/jobs/109/spec.md.
// Contract (beyond the spec text):
// - packages/shared/src/assignment-checks.ts is re-exported from index.ts.
// - It exports checkSchema, checkCriterionSchema (one criterion),
//   checkDefinitionSchema (one definition), assignmentCheckCatalogSchema
//   (the whole catalog, with the superRefine rules), genericCheckCriteria,
//   assignmentCheckCatalog, checksFor(assignmentKey, catalog?) and
//   checkCriterionById(id) (undefined or null when unknown).
// The module is read through the index namespace so a missing export fails
// each test on its own.
const {
  checkSchema,
  assignmentCheckCatalogSchema,
  genericCheckCriteria,
  assignmentCheckCatalog,
  checksFor,
  checkCriterionById,
  gradingCheckCriteria,
  gradingReportSchema,
} = shared;

const ok = (schema: { safeParse: (v: unknown) => { success: boolean } }) => ({
  accepts: (value: unknown) =>
    assert.equal(
      schema.safeParse(value).success,
      true,
      `accepts ${JSON.stringify(value)}`,
    ),
  rejects: (value: unknown) =>
    assert.equal(
      schema.safeParse(value).success,
      false,
      `rejects ${JSON.stringify(value)}`,
    ),
});

// The 6 generic criteria of #20, with their labels (the Arabic ones follow
// docs/exercise-wording.md).
const genericLabels = [
  {
    id: 'has-title',
    en: 'The page has a title',
    ar: 'في الصفحة \u2066title\u2069 فيه نص',
  },
  {
    id: 'has-h1',
    en: 'The page has one h1 heading',
    ar: 'في الصفحة \u2066h1\u2069 واحد فقط',
  },
  {
    id: 'html-lang',
    en: 'The html element has a lang attribute',
    ar: 'الـ element \u2066html\u2069 له الـ attribute \u2066lang\u2069',
  },
  {
    id: 'img-alt',
    en: 'Every image has alt text',
    ar: 'كل صورة (\u2066img\u2069) لها \u2066alt\u2069',
  },
  {
    id: 'semantic',
    en: 'Uses semantic layout elements',
    ar: 'في الصفحة semantic elements، مثل \u2066header\u2069 أو \u2066main\u2069',
  },
  {
    id: 'has-css',
    en: 'The page has CSS rules',
    ar: 'في الـ CSS توجد rule واحدة على الأقل',
  },
];

// --- AC1: check kinds -------------------------------------------------------

test('AC1: checkSchema accepts each of the 6 kinds with valid parameters', () => {
  const { accepts } = ok(checkSchema);
  accepts({ kind: 'element-count', tag: 'h1', min: 1, max: 1 });
  accepts({ kind: 'element-count', tag: 'p', max: 0 });
  accepts({ kind: 'element-count', tag: 'input', min: 3, within: 'form' });
  accepts({ kind: 'element-count', tag: 'my-card', min: 0, max: 100 });
  accepts({ kind: 'element-text', tag: 'title' });
  accepts({
    kind: 'attribute',
    tag: 'img',
    attribute: 'alt',
    every: true,
    nonEmpty: false,
  });
  accepts({
    kind: 'attribute',
    tag: 'button',
    attribute: 'aria-label',
    every: false,
    nonEmpty: true,
  });
  accepts({ kind: 'any-element', tags: ['header', 'nav'] });
  accepts({ kind: 'any-element', tags: ['main'] });
  accepts({ kind: 'css-rule-count', min: 1 });
  accepts({ kind: 'css-rule-count', min: 100 });
  accepts({ kind: 'css-property', property: 'display', value: 'flex' });
  accepts({ kind: 'css-property', property: '-webkit-box-flex' });
  accepts({
    kind: 'css-property',
    property: 'font-family',
    value: 'arial, sans-serif',
  });
  accepts({ kind: 'element-count', tag: 'a'.repeat(30), min: 1 });
  accepts({
    kind: 'attribute',
    tag: 'a',
    attribute: 'a'.repeat(50),
    every: true,
    nonEmpty: true,
  });
  accepts({ kind: 'css-property', property: 'a'.repeat(50), value: 'x' });
  accepts({ kind: 'css-property', property: 'color', value: 'x'.repeat(100) });
});

test('AC1: checkSchema rejects unknown kinds and extra keys', () => {
  const { rejects } = ok(checkSchema);
  rejects({ kind: 'script', source: 'x' });
  rejects({ kind: 'selector', selector: 'h1' });
  rejects({ tag: 'h1', min: 1 });
  rejects({ kind: 'element-text', tag: 'title', selector: 'title' });
  rejects({ kind: 'element-count', tag: 'h1', min: 1, html: '<b>' });
  rejects({ kind: 'css-rule-count', min: 1, max: 2 });
  rejects(null);
  rejects('element-text');
});

test('AC1: checkSchema rejects tags and attributes that break their pattern', () => {
  const { rejects } = ok(checkSchema);
  for (const tag of [
    'img[src]',
    'a b',
    'H1',
    'x"',
    '',
    '1h',
    'div.x',
    'a>b',
    'a,b',
    '-a',
    'a-',
    'a'.repeat(31),
  ]) {
    rejects({ kind: 'element-text', tag });
    rejects({ kind: 'element-count', tag, min: 1 });
    rejects({ kind: 'element-count', tag: 'input', min: 1, within: tag });
    rejects({ kind: 'any-element', tags: [tag] });
    rejects({
      kind: 'attribute',
      tag,
      attribute: 'alt',
      every: true,
      nonEmpty: false,
    });
  }
  for (const attribute of [
    'img[src]',
    'a b',
    'ALT',
    'x"',
    '',
    'on:click',
    'a'.repeat(51),
  ])
    rejects({
      kind: 'attribute',
      tag: 'img',
      attribute,
      every: true,
      nonEmpty: false,
    });
  rejects({
    kind: 'attribute',
    tag: 'img',
    attribute: 'alt',
    every: 'yes',
    nonEmpty: false,
  });
});

test('AC1: checkSchema rejects bad CSS properties and values', () => {
  const { rejects } = ok(checkSchema);
  for (const property of [
    'Display',
    'display:',
    '--main',
    'a b',
    '',
    'a'.repeat(51),
  ])
    rejects({ kind: 'css-property', property });
  for (const value of [
    'a<b',
    'a>b',
    'a&b',
    '"flex"',
    "'flex'",
    'a\\b',
    'a\nb',
    'a\u0000b',
    '',
    'x'.repeat(101),
  ])
    rejects({ kind: 'css-property', property: 'display', value });
});

test('AC1: checkSchema rejects counts outside 0 to 100 and bad min/max', () => {
  const { rejects } = ok(checkSchema);
  rejects({ kind: 'element-count', tag: 'h1', min: -1 });
  rejects({ kind: 'element-count', tag: 'h1', max: 101 });
  rejects({ kind: 'element-count', tag: 'h1', min: 1.5 });
  rejects({ kind: 'element-count', tag: 'h1', min: '1' });
  rejects({ kind: 'element-count', tag: 'h1' });
  rejects({ kind: 'element-count', tag: 'input', within: 'form' });
  rejects({ kind: 'element-count', tag: 'h1', min: 2, max: 1 });
  rejects({ kind: 'css-rule-count', min: 0 });
  rejects({ kind: 'css-rule-count', min: 101 });
  rejects({ kind: 'css-rule-count' });
});

test('AC1: any-element needs 1 to 20 unique tags', () => {
  const { accepts, rejects } = ok(checkSchema);
  const tags = (n: number) => Array.from({ length: n }, (_, i) => `t${i}`);
  accepts({ kind: 'any-element', tags: tags(20) });
  rejects({ kind: 'any-element', tags: [] });
  rejects({ kind: 'any-element', tags: tags(21) });
  rejects({ kind: 'any-element', tags: ['header', 'nav', 'header'] });
  rejects({ kind: 'any-element' });
});

// --- AC2: catalog rules -----------------------------------------------------

const crit = (
  id: string,
  check: unknown,
  en = `${id} en`,
  ar = `${id} ar`,
) => ({
  id,
  en,
  ar,
  check,
});
const textCheck = (tag: string) => ({ kind: 'element-text', tag });
const catalog = (definitions: unknown[], version: unknown = 1) => ({
  version,
  definitions,
});
const definition = (assignmentKey: string, criteria: unknown[]) => ({
  assignmentKey,
  criteria,
});

test('AC2: a well-formed catalog is accepted (control)', () => {
  const { accepts } = ok(assignmentCheckCatalogSchema);
  const nav = crit('has-nav', textCheck('nav'));
  const title = genericCheckCriteria[0];
  accepts(catalog([]));
  accepts(
    catalog([
      definition('html.assignment-01', [nav, title]),
      // The same id with identical text and check may appear again.
      definition('html.assignment-02', [nav, crit('has-p', textCheck('p'))]),
    ]),
  );
  accepts(
    catalog([
      definition(
        'html.assignment-03',
        Array.from({ length: 20 }, (_, i) => crit(`c-${i}`, textCheck('p'))),
      ),
    ]),
  );
});

test('AC2: the catalog rejects duplicate keys, duplicate ids and bad sizes', () => {
  const { rejects } = ok(assignmentCheckCatalogSchema);
  const a = crit('has-nav', textCheck('nav'));
  rejects(
    catalog([
      definition('html.assignment-01', [a]),
      definition('html.assignment-01', [crit('has-p', textCheck('p'))]),
    ]),
  );
  rejects(catalog([definition('html.assignment-01', [a, a])]));
  rejects(catalog([definition('html.assignment-01', [])]));
  rejects(
    catalog([
      definition(
        'html.assignment-01',
        Array.from({ length: 21 }, (_, i) => crit(`c-${i}`, textCheck('p'))),
      ),
    ]),
  );
  rejects(catalog([definition('Not A Key', [a])]));
  rejects(catalog([definition('html.assignment-01', [a])], 0));
  rejects(catalog([definition('html.assignment-01', [a])], 2));
  rejects(catalog([definition('html.assignment-01', [a])], '1'));
  rejects({ definitions: [] });
});

test('AC2: one id names one criterion across definitions', () => {
  const { rejects } = ok(assignmentCheckCatalogSchema);
  const base = crit('has-nav', textCheck('nav'));
  for (const other of [
    { ...base, en: 'Another label' },
    { ...base, ar: 'نص آخر' },
    { ...base, check: textCheck('header') },
  ])
    rejects(
      catalog([
        definition('html.assignment-01', [base]),
        definition('html.assignment-02', [other]),
      ]),
    );
});

test('AC2: a definition that reuses a generic id must reuse it unchanged', () => {
  const { rejects } = ok(assignmentCheckCatalogSchema);
  const title = genericCheckCriteria[0];
  assert.equal(title.id, 'has-title');
  for (const changed of [
    { ...title, en: 'A different title label' },
    { ...title, ar: 'عنوان مختلف' },
    { ...title, check: { kind: 'element-count', tag: 'title', min: 1 } },
  ])
    rejects(catalog([definition('html.assignment-01', [changed])]));
});

test('AC2: criterion ids and labels follow their formats', () => {
  const { rejects } = ok(assignmentCheckCatalogSchema);
  for (const bad of [
    crit('Has-Nav', textCheck('nav')),
    crit('has nav', textCheck('nav')),
    crit('', textCheck('nav')),
    crit('a'.repeat(61), textCheck('nav')),
    crit('has-nav', textCheck('nav'), ''),
    crit('has-nav', textCheck('nav'), 'x', 'x'.repeat(201)),
    crit('has-nav', { kind: 'unknown' }),
  ])
    rejects(catalog([definition('html.assignment-01', [bad])]));
});

test('AC2: the committed catalog is version 1 and parses', () => {
  assert.equal(assignmentCheckCatalog.version, 1);
  assert.ok(
    assignmentCheckCatalogSchema.safeParse(assignmentCheckCatalog).success,
  );
});

// --- AC3: the generic set ---------------------------------------------------

test('AC3: genericCheckCriteria re-expresses the 6 #20 criteria with the same ids and labels', () => {
  assert.deepEqual(
    genericCheckCriteria.map(({ id, en, ar }) => ({ id, en, ar })),
    genericLabels,
  );
  assert.deepEqual(
    genericCheckCriteria.map(({ id, check }) => ({ id, check })),
    [
      {
        id: 'has-title',
        check: { kind: 'element-text', tag: 'title', match: 'first' },
      },
      {
        id: 'has-h1',
        check: { kind: 'element-count', tag: 'h1', min: 1, max: 1 },
      },
      {
        id: 'html-lang',
        check: {
          kind: 'attribute',
          tag: 'html',
          attribute: 'lang',
          every: true,
          nonEmpty: true,
        },
      },
      {
        id: 'img-alt',
        check: {
          kind: 'attribute',
          tag: 'img',
          attribute: 'alt',
          every: true,
          nonEmpty: false,
        },
      },
      {
        id: 'semantic',
        check: {
          kind: 'any-element',
          tags: ['header', 'nav', 'main', 'footer', 'section', 'article'],
        },
      },
      { id: 'has-css', check: { kind: 'css-rule-count', min: 1 } },
    ],
  );
  for (const criterion of genericCheckCriteria)
    assert.ok(checkSchema.safeParse(criterion.check).success, criterion.id);
});

test('AC3: gradingCheckCriteria still exports the same ids and labels', () => {
  assert.deepEqual(
    gradingCheckCriteria.map(({ id, en, ar }) => ({ id, en, ar })),
    genericLabels,
  );
});

// --- AC4: lookup ------------------------------------------------------------

test('AC4: checksFor returns the example definition for local-smoke-assignment', () => {
  const found = checksFor('local-smoke-assignment');
  const entry = assignmentCheckCatalog.definitions.find(
    (d) => d.assignmentKey === 'local-smoke-assignment',
  );
  assert.ok(entry, 'the example definition is in the catalog');
  assert.deepEqual(found, entry.criteria);
  assert.deepEqual([...found.map((c) => c.id)].sort(), [
    'css-display-flex',
    'form-three-inputs',
    'has-form',
    'has-title',
  ]);
  const byId = new Map(found.map((c) => [c.id, c]));
  assert.deepEqual(byId.get('has-form')?.check, {
    kind: 'element-count',
    tag: 'form',
    min: 1,
  });
  assert.deepEqual(byId.get('form-three-inputs')?.check, {
    kind: 'element-count',
    tag: 'input',
    min: 3,
    within: 'form',
  });
  assert.deepEqual(byId.get('css-display-flex')?.check, {
    kind: 'css-property',
    property: 'display',
    value: 'flex',
  });
  assert.deepEqual(byId.get('has-title'), genericCheckCriteria[0]);
  for (const c of found) {
    assert.ok(c.en.trim().length > 0, `${c.id} en`);
    assert.ok(c.ar.trim().length > 0, `${c.id} ar`);
  }
});

test('AC4: checksFor falls back to the generic set', () => {
  // The HTML and CSS courses have their own on-platform definitions
  // (assignment-tasks); a key without one still uses the generic set.
  assert.deepEqual(checksFor('css.assignment-99'), genericCheckCriteria);
  assert.deepEqual(checksFor('sass.assignment-01'), genericCheckCriteria);
});

test('AC4: checksFor works with a test catalog as the second argument', () => {
  const own = [
    crit('has-nav', textCheck('nav')),
    crit('has-p', { kind: 'element-count', tag: 'p', min: 2 }),
  ];
  const testCatalog = assignmentCheckCatalogSchema.parse(
    catalog([definition('html.assignment-07', own)]),
  );
  assert.deepEqual(checksFor('html.assignment-07', testCatalog), own);
  assert.deepEqual(
    checksFor('local-smoke-assignment', testCatalog),
    genericCheckCriteria,
  );
  assert.deepEqual(
    checksFor('html.assignment-01', testCatalog),
    genericCheckCriteria,
  );
});

test('AC4/AC11: checkCriterionById finds generic and catalog criteria only', () => {
  assert.deepEqual(checkCriterionById('has-h1'), genericCheckCriteria[1]);
  const example = checksFor('local-smoke-assignment');
  for (const c of example) assert.deepEqual(checkCriterionById(c.id), c);
  assert.equal(checkCriterionById('not-a-criterion') ?? null, null);
  assert.equal(checkCriterionById('') ?? null, null);
  assert.equal(checkCriterionById('__proto__') ?? null, null);
  assert.equal(checkCriterionById('constructor') ?? null, null);
});

// --- AC5: catalog keys are real HTML/CSS assignments --------------------------

const inventory = JSON.parse(
  readFileSync(
    new URL(
      '../../../content/front-end-development.inventory.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as {
  courses: { courseKey: string; items: { itemKey: string; kind: string }[] }[];
};
const htmlCssAssignments = new Set(
  inventory.courses
    .filter((c) => c.courseKey === 'html' || c.courseKey === 'css')
    .flatMap((c) => c.items)
    .filter((i) => i.kind === 'assignment')
    .map((i) => i.itemKey),
);
const outsideHtmlCss = (keys: string[]) =>
  keys.filter(
    (key) => key !== 'local-smoke-assignment' && !htmlCssAssignments.has(key),
  );

test('AC5: the inventory check itself tells keys apart (control)', () => {
  assert.ok(htmlCssAssignments.has('html.assignment-01'));
  assert.ok(htmlCssAssignments.has('css.assignment-01'));
  assert.deepEqual(
    outsideHtmlCss([
      'html.assignment-01',
      'local-smoke-assignment',
      'javascript.assignment-001',
      'html.lesson-01',
    ]),
    ['javascript.assignment-001', 'html.lesson-01'],
  );
});

test('AC5: every catalog key other than the example is an HTML or CSS assignment', () => {
  // #125 125a: a js definition belongs to a JavaScript assignment instead
  // (checked below), and a react one (125b) to a Reactjs assignment
  // (react-checks.test.ts); every html-css definition stays as before.
  const keys = assignmentCheckCatalog.definitions
    .filter(
      (d) => ((d as { format?: string }).format ?? 'html-css') === 'html-css',
    )
    .map((d) => d.assignmentKey);
  assert.ok(keys.includes('local-smoke-assignment'));
  assert.deepEqual(outsideHtmlCss(keys), []);
});

test('#125 AC5: every js definition is a JavaScript assignment of the inventory', () => {
  const jsAssignments = new Set(
    inventory.courses
      .filter((c) => c.courseKey === 'javascript')
      .flatMap((c) => c.items)
      .filter((i) => i.kind === 'assignment')
      .map((i) => i.itemKey),
  );
  const keys = assignmentCheckCatalog.definitions
    .filter((d) => (d as { format?: string }).format === 'js')
    .map((d) => d.assignmentKey);
  assert.ok(keys.length > 0);
  assert.deepEqual(
    keys.filter((key) => !jsAssignments.has(key)),
    [],
  );
});

// --- AC11: report validation ------------------------------------------------

test('AC11: gradingReportSchema accepts generic and catalog ids, rejects unknown ids', () => {
  const report = (ids: string[]) => ({
    outcome: 'passed',
    criteria: ids.map((id) => ({ id, label: id, passed: true })),
  });
  const example = checksFor('local-smoke-assignment').map((c) => c.id);
  assert.ok(example.includes('form-three-inputs'));
  assert.ok(gradingReportSchema.safeParse(report(example)).success);
  assert.ok(
    gradingReportSchema.safeParse(report(genericLabels.map((c) => c.id)))
      .success,
  );
  assert.equal(
    gradingReportSchema.safeParse(report([...example, 'not-a-criterion']))
      .success,
    false,
  );
  assert.equal(
    gradingReportSchema.safeParse(report(['__proto__'])).success,
    false,
  );
});

// --- AC14: the module's own comment block ------------------------------------

test('AC14: assignment-checks.ts opens with a comment on kinds, the id rule and adding a definition', () => {
  const source = readFileSync(
    new URL('./assignment-checks.ts', import.meta.url),
    'utf8',
  );
  // The first comment block in the file, before or after the imports.
  const block =
    /(?:^[ \t]*\/\/.*\n)+|\/\*[\s\S]*?\*\//m.exec(source)?.[0] ?? '';
  assert.ok(
    source.indexOf(block) < source.search(/^export\b/m),
    'the comment comes before the first export',
  );
  for (const kind of [
    'element-count',
    'element-text',
    'attribute',
    'any-element',
    'css-rule-count',
    'css-property',
  ])
    assert.ok(block.includes(kind), `comment names ${kind}`);
  assert.match(block, /one id names one criterion/i);
  assert.match(block, /definition/i);
  assert.match(block, /review/i);
});

test('AC14: docs/grading-worker.md first-slice note names the per-assignment catalog', () => {
  const doc = readFileSync(
    new URL('../../../docs/grading-worker.md', import.meta.url),
    'utf8',
  );
  // The bullet, with any nested lines, up to the next top-level bullet.
  const at = doc.indexOf('- First slice (B020, issue #20)');
  assert.ok(at >= 0, 'the first-slice note is still there');
  const rest = doc.slice(at + 2);
  const end = rest.search(/\n(- |\n|#)/);
  const note = end < 0 ? rest : rest.slice(0, end);
  assert.ok(note.includes('packages/shared/src/assignment-checks.ts'));
  assert.match(note, /declarative criteria/i);
  assert.match(note, /catalog/i);
  assert.match(note, /fallback/i);
  assert.match(note, /generic/i);
  assert.match(note, /unverified/i);
});

// --- Round 2 (fix-r2.md) -------------------------------------------------------

test('r2: element-text takes an optional match of first or any', () => {
  const { accepts, rejects } = ok(checkSchema);
  accepts({ kind: 'element-text', tag: 'title', match: 'first' });
  accepts({ kind: 'element-text', tag: 'h2', match: 'any' });
  accepts({ kind: 'element-text', tag: 'h2' });
  rejects({ kind: 'element-text', tag: 'h2', match: 'last' });
  rejects({ kind: 'element-text', tag: 'h2', match: '' });
  rejects({ kind: 'element-text', tag: 'h2', match: true });
  rejects({ kind: 'element-count', tag: 'h2', min: 1, match: 'first' });
});

test('r2: the generic has-title counts only the first title', () => {
  assert.deepEqual(checkCriterionById('has-title')?.check, {
    kind: 'element-text',
    tag: 'title',
    match: 'first',
  });
});

const stored = (id: string) => ({ id, label: `${id} label`, passed: true });
const storedJob = (ids: string[]) => ({
  id: '11111111-1111-4111-8111-111111111111',
  submissionId: '22222222-2222-4222-8222-222222222222',
  status: 'failed',
  attemptCount: 1,
  resultSource: 'browser',
  verificationStatus: 'unverified',
  verified: false,
  criteria: ids.map(stored),
});

test('r2: a stored job with a criterion id outside the catalog still reads back', () => {
  const { checkJobSchema, checkJobResponseSchema } = shared;
  assert.equal(checkCriterionById('retired-criterion'), undefined);
  const job = storedJob(['has-title', 'retired-criterion']);
  assert.deepEqual(checkJobSchema.parse(job), job);
  assert.deepEqual(checkJobResponseSchema.parse({ job }), { job });
  // The stored shape stays strict and keeps the id format.
  const { rejects } = ok(checkJobSchema);
  for (const id of ['Has-Title', 'has title', '', 'a'.repeat(101), '__proto__'])
    rejects(storedJob([id]));
  rejects({
    ...storedJob([]),
    criteria: [{ ...stored('has-title'), extra: 1 }],
  });
  rejects({
    ...storedJob([]),
    criteria: [{ ...stored('has-title'), label: '' }],
  });
});

test('r2: the reviewer work view reads a stored check with a criterion id outside the catalog', () => {
  const { storedCheckCriterionSchema } = shared;
  assert.ok(
    storedCheckCriterionSchema.safeParse(stored('retired-one')).success,
  );
  assert.equal(
    storedCheckCriterionSchema.safeParse(stored('Retired One')).success,
    false,
  );
});

test('r2: a report with a criterion id outside the catalog is still rejected', () => {
  assert.equal(
    gradingReportSchema.safeParse({
      outcome: 'failed',
      criteria: [stored('has-title'), stored('retired-criterion')],
    }).success,
    false,
  );
  assert.ok(
    gradingReportSchema.safeParse({
      outcome: 'failed',
      criteria: [stored('has-title')],
    }).success,
  );
});

test('r2: the comment says criterion ids are append-only', () => {
  const source = readFileSync(
    new URL('./assignment-checks.ts', import.meta.url),
    'utf8',
  );
  const block = /(?:^[ \t]*\/\/.*\n)+/m.exec(source)?.[0] ?? '';
  assert.match(block, /append-only/i);
  assert.match(block, /never rename/i);
  assert.match(block, /reuse/i);
});

test('r2: docs give the append-only rule and the release order', () => {
  const doc = readFileSync(
    new URL('../../../docs/grading-worker.md', import.meta.url),
    'utf8',
  );
  assert.match(doc, /append-only/i);
  assert.match(doc, /Render[^\n]*before[^\n]*Vercel/);
});
