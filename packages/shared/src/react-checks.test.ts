import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as shared from './index.js';

// #125 part 125b (spec .abdy/jobs/125/spec.md §2.2, §2.3, AC18): the
// react-render check kind, the 'react' definition format and the two sample
// definitions for Reactjs assignments. Read through the namespace so a
// missing export fails only these tests.
const {
  assignmentCheckCatalog,
  assignmentCheckCatalogSchema,
  checkDefinitionSchema,
  checkSchema,
  checksFor,
  criterionIdPattern,
  genericCheckCriteria,
} = shared;
const s = shared as unknown as {
  formatFor?: (key: string, catalog?: unknown) => string;
  checkFormatSchema?: { safeParse: (v: unknown) => { success: boolean } };
  reactCheckKinds?: readonly string[];
  isReactCheck?: (check: unknown) => boolean;
};

const ok = (check: unknown) => checkSchema.safeParse(check).success;
const definition = (format: string | undefined, checks: unknown[]) => ({
  assignmentKey: 'reactjs.assignment-900',
  ...(format !== undefined && { format }),
  criteria: checks.map((check, i) => ({
    id: `react-case-${i + 1}`,
    en: `Case ${i + 1}`,
    ar: `الحالة ${i + 1}`,
    check,
  })),
});
const catalogWith = (def: unknown) =>
  assignmentCheckCatalogSchema.safeParse({ version: 1, definitions: [def] });

const h1Count = { kind: 'element-count', tag: 'h1', min: 1, max: 1 };
const render = {
  kind: 'react-render',
  component: 'Greeting',
  props: { name: 'Sara' },
  check: h1Count,
};

test('§2.2: react-render takes a component name, JSON props and one DOM check', () => {
  assert.ok(ok(render));
  assert.ok(ok({ ...render, props: {} }), 'no props');
  assert.ok(
    ok({ ...render, props: { items: ['a', 'b'], user: { age: 3 }, on: true } }),
  );
  for (const check of [
    h1Count,
    { kind: 'element-text', tag: 'h1' },
    { kind: 'element-text', tag: 'p', match: 'first' },
    {
      kind: 'attribute',
      tag: 'img',
      attribute: 'alt',
      every: true,
      nonEmpty: true,
    },
    { kind: 'any-element', tags: ['ul', 'ol'] },
    { kind: 'element-count', tag: 'li', min: 3, within: 'ul' },
    { kind: 'element-is', tag: 'h1', text: 'Hi' },
    { kind: 'element-is', class: 'price', nth: 1, attribute: 'id' },
    { kind: 'element-is', tag: 'li', count: 0 },
  ])
    assert.ok(ok({ ...render, check }), check.kind);
  for (const component of ['App', 'Greeting', 'item_list', '$C', 'A1'])
    assert.ok(ok({ ...render, component }), component);
  for (const component of [
    '',
    '1App',
    'my-app',
    'App()',
    'a.b',
    '__elzeroR',
    'class',
    'undefined',
    'x'.repeat(61),
  ])
    assert.ok(!ok({ ...render, component }), JSON.stringify(component));
  assert.ok(!ok({ ...render, extra: 1 }), 'strict');
  assert.ok(
    !ok({ kind: 'react-render', component: 'App', check: h1Count }),
    'props needed',
  );
  assert.ok(
    !ok({ kind: 'react-render', component: 'App', props: {} }),
    'check needed',
  );
});

test('§2.2: react-render props are one plain JSON object', () => {
  for (const props of [null, [], ['a'], 'x', 1, true])
    assert.ok(!ok({ ...render, props }), JSON.stringify(props));
  for (const props of [
    { f: () => 1 },
    { n: Number.NaN },
    { n: Infinity },
    { d: new Date(0) },
    { u: undefined },
  ])
    assert.ok(!ok({ ...render, props }), Object.keys(props)[0]);
  let deep: Record<string, unknown> = { v: 1 };
  for (let i = 0; i < 10; i++) deep = { v: deep };
  assert.ok(!ok({ ...render, props: deep }), 'too deep');
});

test('§2.2: the inner check is one of the DOM kinds and keeps its own rules', () => {
  for (const check of [
    { kind: 'css-rule-count', min: 1 },
    { kind: 'css-property', property: 'display' },
    { kind: 'js-console', expectLines: [], match: 'exact' },
    { kind: 'js-call', name: 'f', args: [], expect: 1 },
    { kind: 'js-throws', name: 'f', args: [] },
    render,
    { kind: 'element-count', tag: 'h1' },
    { kind: 'element-count', tag: 'h1', min: 3, max: 1 },
    { kind: 'element-count', tag: 'H1', min: 1 },
    { kind: 'nope' },
    { kind: 'element-is', tag: 'h1' },
    { kind: 'element-is', text: 'x' },
    { kind: 'element-is', tag: 'h1', value: 'x' },
    { kind: 'element-is', tag: 'h1', text: 'x', style: 'color' },
  ])
    assert.ok(!ok({ ...render, check }), JSON.stringify(check));
});

test('§2.2: format react takes react-render only; react-render needs format react', () => {
  assert.ok(s.checkFormatSchema, 'checkFormatSchema export');
  for (const format of ['html-css', 'js', 'react'])
    assert.ok(s.checkFormatSchema.safeParse(format).success, format);
  for (const format of ['React', 'jsx', '', 'vue'])
    assert.ok(!s.checkFormatSchema.safeParse(format).success, format);
  assert.deepEqual([...(s.reactCheckKinds ?? [])], ['react-render']);
  assert.equal(s.isReactCheck?.(render), true);
  assert.equal(s.isReactCheck?.(h1Count), false);
  assert.ok(
    checkDefinitionSchema.safeParse(definition('react', [render])).success,
  );
  for (const format of [undefined, 'html-css', 'js'])
    assert.ok(
      !catalogWith(definition(format, [render])).success,
      `${format}: react-render`,
    );
  for (const check of [
    ...genericCheckCriteria.map((c) => c.check),
    { kind: 'js-console', expectLines: [], match: 'exact' },
    { kind: 'js-call', name: 'f', args: [], expect: 1 },
  ])
    assert.ok(
      !catalogWith(definition('react', [check])).success,
      `react: ${check.kind}`,
    );
});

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

test('§3: a definition for every Reactjs assignment of the inventory, format react, validates', () => {
  const react = assignmentCheckCatalog.definitions.filter(
    (d) => (d as { format?: string }).format === 'react',
  );
  const reactAssignments = new Set(
    inventory.courses
      .filter((c) => c.courseKey === 'reactjs')
      .flatMap((c) => c.items)
      .filter((i) => i.kind === 'assignment')
      .map((i) => i.itemKey),
  );
  assert.deepEqual(
    react.map((d) => d.assignmentKey),
    [...reactAssignments].sort(),
  );
  // The ids of the two samples' first release stay.
  const ids = react.flatMap((d) => d.criteria.map((c) => c.id));
  for (const id of [
    'react-greeting-one-h1',
    'react-greeting-h1-text',
    'react-item-list-three-items',
  ])
    assert.ok(ids.includes(id), id);
  for (const d of react) {
    assert.ok(reactAssignments.has(d.assignmentKey), d.assignmentKey);
    assert.ok(d.criteria.length > 0);
    for (const c of d.criteria) {
      assert.equal(c.check.kind, 'react-render', c.id);
      assert.match(c.id, criterionIdPattern);
      assert.match(c.id, /^react-/, 'react ids say so');
      assert.ok(c.en && c.ar && c.en !== c.ar, c.id);
    }
    assert.deepEqual(checksFor(d.assignmentKey), d.criteria);
  }
  assert.ok(
    assignmentCheckCatalogSchema.safeParse(assignmentCheckCatalog).success,
  );
  // The 125a definitions are unchanged in kind and format.
  for (const key of [
    'javascript.assignment-001',
    'javascript.assignment-002',
    'javascript.assignment-003',
  ])
    assert.equal(s.formatFor?.(key), 'js', key);
});

test('formatFor: react for a react definition', () => {
  const react = assignmentCheckCatalog.definitions.find(
    (d) => (d as { format?: string }).format === 'react',
  );
  assert.ok(react);
  assert.equal(s.formatFor?.(react.assignmentKey), 'react');
  assert.equal(
    s.formatFor?.('reactjs.assignment-09'),
    'html-css',
    'no definition',
  );
});

test('AC7: react criterion ids are accepted in a browser report, with the catalog label', () => {
  const ids = assignmentCheckCatalog.definitions
    .filter((d) => (d as { format?: string }).format === 'react')
    .flatMap((d) => d.criteria.map((c) => c.id));
  assert.ok(ids.length >= 2);
  for (const id of ids) assert.ok(shared.checkCriterionById(id), id);
  assert.ok(
    shared.gradingReportSchema.safeParse({
      outcome: 'failed',
      criteria: ids.map((id) => ({ id, label: id, passed: false })),
    }).success,
  );
});
