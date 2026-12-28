import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as shared from './index.js';

// #125 part 125a (spec .abdy/jobs/125/spec.md §2.2, AC8-AC11): the closed
// set of JavaScript check kinds (js-console, js-call, js-throws), the
// definition `format` field ('html-css' default, 'js'), and the three sample
// definitions for JavaScript assignments. Read through the namespace so a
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
  jsCheckKinds?: readonly string[];
};

const ok = (check: unknown) => checkSchema.safeParse(check).success;
const definition = (format: string | undefined, checks: unknown[]) => ({
  assignmentKey: 'javascript.assignment-900',
  ...(format !== undefined && { format }),
  criteria: checks.map((check, i) => ({
    id: `js-case-${i + 1}`,
    en: `Case ${i + 1}`,
    ar: `الحالة ${i + 1}`,
    check,
  })),
});
const catalogWith = (def: unknown) =>
  assignmentCheckCatalogSchema.safeParse({ version: 1, definitions: [def] });

const consoleCheck = {
  kind: 'js-console',
  expectLines: ['1', 'two'],
  match: 'exact',
};
const callCheck = { kind: 'js-call', name: 'sum', args: [2, 3], expect: 5 };
const throwsCheck = { kind: 'js-throws', name: 'sum', args: ['x'] };

test('AC8: js-console takes expectLines and match exact or trimmed', () => {
  assert.ok(ok(consoleCheck));
  assert.ok(ok({ ...consoleCheck, match: 'trimmed' }));
  assert.ok(ok({ ...consoleCheck, expectLines: [] }), 'no output expected');
  assert.ok(!ok({ ...consoleCheck, match: 'loose' }));
  assert.ok(!ok({ kind: 'js-console', expectLines: ['x'] }), 'match needed');
  assert.ok(!ok({ ...consoleCheck, expectLines: [1] }), 'lines are text');
  assert.ok(!ok({ ...consoleCheck, extra: true }), 'strict');
  assert.ok(
    !ok({ ...consoleCheck, expectLines: Array(201).fill('x') }),
    'at most 200 lines',
  );
  assert.ok(
    !ok({ ...consoleCheck, expectLines: ['x'.repeat(1001)] }),
    'a line is at most 1000 characters',
  );
});

test('AC9: js-call takes a function name, JSON args and a JSON expect', () => {
  assert.ok(ok(callCheck));
  assert.ok(ok({ ...callCheck, args: [], expect: null }));
  assert.ok(
    ok({
      ...callCheck,
      args: [[1, 2], { a: 'b', c: [true, null] }],
      expect: { total: 3, items: ['a'] },
    }),
  );
  for (const name of ['f', '_f', '$', 'camelCase2', 'A_b$c'])
    assert.ok(ok({ ...callCheck, name }), name);
  for (const name of [
    '',
    '2f',
    'a-b',
    'a.b',
    'a b',
    'f()',
    'class',
    'function',
    'return',
    'typeof',
    'this',
    '__elzeroRun',
    'x'.repeat(61),
  ])
    assert.ok(!ok({ ...callCheck, name }), JSON.stringify(name));
  assert.ok(!ok({ ...callCheck, args: 1 }), 'args is an array');
  assert.ok(!ok({ kind: 'js-call', name: 'f', args: [] }), 'expect needed');
});

test('AC11: non-JSON args and expect values are rejected', () => {
  const bad: unknown[] = [
    undefined,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    () => 1,
    new Date(0),
    new Map(),
    Symbol('s'),
    BigInt(1),
  ];
  for (const value of bad) {
    assert.ok(!ok({ ...callCheck, args: [value] }), `args ${String(value)}`);
    assert.ok(
      !ok({ ...callCheck, args: [{ nested: [value] }] }),
      `nested ${String(value)}`,
    );
    if (value !== undefined)
      assert.ok(!ok({ ...callCheck, expect: value }), `expect`);
  }
  let deep: unknown = 1;
  for (let i = 0; i < 20; i += 1) deep = [deep];
  assert.ok(!ok({ ...callCheck, expect: deep }), 'too deep');
});

test('AC10: js-throws takes a function name and JSON args', () => {
  assert.ok(ok(throwsCheck));
  assert.ok(ok({ ...throwsCheck, args: [] }));
  assert.ok(!ok({ ...throwsCheck, expect: 1 }), 'strict');
  assert.ok(!ok({ ...throwsCheck, name: 'delete' }));
  assert.ok(!ok({ ...throwsCheck, args: [Number.NaN] }));
});

test('AC11: a definition has format html-css (default) or js', () => {
  assert.ok(s.checkFormatSchema, 'checkFormatSchema export');
  for (const format of ['html-css', 'js'])
    assert.ok(s.checkFormatSchema.safeParse(format).success, format);
  // #125 125b: 'react' is a format now (react-checks.test.ts).
  for (const format of ['JS', '', 'python'])
    assert.ok(!s.checkFormatSchema.safeParse(format).success, format);
  assert.deepEqual([...(s.jsCheckKinds ?? [])].sort(), [
    'js-call',
    'js-console',
    'js-instance',
    'js-page',
    'js-rejects',
    'js-resolves',
    'js-throws',
    'js-uses',
    'js-value',
  ]);
  assert.ok(
    checkDefinitionSchema.safeParse(
      definition('js', [consoleCheck, callCheck, throwsCheck]),
    ).success,
  );
  assert.ok(
    checkDefinitionSchema.safeParse(
      definition(undefined, [genericCheckCriteria[1].check]),
    ).success,
    'no format: html-css',
  );
  assert.ok(
    !checkDefinitionSchema.safeParse(definition('react', [consoleCheck]))
      .success,
    'a react definition takes react-render only (125b)',
  );
});

test('AC11: a js-* kind in an html-css definition is rejected, and a DOM kind in a js definition', () => {
  for (const format of [undefined, 'html-css'])
    for (const check of [consoleCheck, callCheck, throwsCheck])
      assert.ok(
        !catalogWith(definition(format, [check])).success,
        `${format} ${check.kind}`,
      );
  for (const criterion of genericCheckCriteria)
    assert.ok(
      !catalogWith(definition('js', [criterion.check])).success,
      `js ${criterion.check.kind}`,
    );
  assert.ok(catalogWith(definition('js', [consoleCheck])).success);
});

test('AC11: unknown kinds and ids that break criterionIdPattern are rejected', () => {
  assert.ok(!ok({ kind: 'js-eval', code: '1' }));
  assert.ok(!ok({ kind: 'js-run', name: 'f' }));
  for (const id of ['Js-Case', 'js_case', 'js case', '-js', 'js-', ''])
    assert.ok(
      !catalogWith({
        assignmentKey: 'javascript.assignment-900',
        format: 'js',
        criteria: [{ id, en: 'x', ar: 'x', check: consoleCheck }],
      }).success,
      id,
    );
  assert.ok(criterionIdPattern.test('js-case-1'));
});

test('AC11: one id still names one criterion across formats', () => {
  const twice = assignmentCheckCatalogSchema.safeParse({
    version: 1,
    definitions: [
      definition('js', [consoleCheck]),
      {
        ...definition('js', [callCheck]),
        assignmentKey: 'javascript.assignment-901',
      },
    ],
  });
  assert.equal(twice.success, false, 'js-case-1 reused with a new check');
});

test('§3: the JavaScript definitions validate, format js, and use every kind', () => {
  const definitions = assignmentCheckCatalog.definitions.filter((d) =>
    d.assignmentKey.startsWith('javascript.'),
  );
  assert.equal(definitions.length, 119);
  const kinds = new Set<string>();
  for (const { assignmentKey, format, criteria } of definitions) {
    assert.equal(format, 'js');
    for (const criterion of criteria) {
      assert.ok(criterion.check.kind.startsWith('js-'), criterion.id);
      assert.match(criterion.id, /^js-/, 'js ids start with js-');
      assert.ok(criterion.ar.trim() && criterion.en.trim());
      kinds.add(criterion.check.kind);
    }
    assert.deepEqual(checksFor(assignmentKey), criteria);
  }
  assert.deepEqual([...kinds].sort(), [...s.jsCheckKinds!].sort());
  // The ids of the first three assignments' first release stay.
  assert.deepEqual(
    [1, 2, 3].flatMap((n) =>
      checksFor(`javascript.assignment-00${n}`).map((c) => c.id),
    ),
    [
      'js-logs-ten-then-twenty',
      'js-sum-two-numbers',
      'js-sum-negative',
      'js-check-age-adult',
      'js-check-age-child',
      'js-check-age-not-number',
    ],
  );
  assert.ok(
    assignmentCheckCatalogSchema.safeParse(assignmentCheckCatalog).success,
  );
});

test('the newer js kinds take only what the runner reads', () => {
  const load = { name: 'load', args: [1] };
  assert.ok(ok({ kind: 'js-resolves', ...load, expect: 1 }));
  assert.ok(!ok({ kind: 'js-resolves', ...load }), 'expect needed');
  assert.ok(ok({ kind: 'js-rejects', ...load }));
  assert.ok(!ok({ kind: 'js-rejects', ...load, expect: 1 }), 'strict');
  assert.ok(ok({ kind: 'js-value', name: 'total', expect: [1] }));
  assert.ok(!ok({ kind: 'js-value', name: '__elzeroRun', expect: 1 }));
  const box = { kind: 'js-instance', name: 'Box', args: [], expect: 1 };
  assert.ok(ok({ ...box, calls: [{ method: 'open', args: [1] }] }));
  assert.ok(ok({ ...box, calls: [], property: 'size' }));
  assert.ok(!ok({ ...box, calls: [{ method: 'a b', args: [] }] }));
  assert.ok(ok({ kind: 'js-uses', words: ['for', '=>'] }));
  assert.ok(!ok({ kind: 'js-uses', words: [] }));
  assert.ok(!ok({ kind: 'js-uses', words: ['eval'] }), 'a closed list');
  const page = { kind: 'js-page', class: 'box' };
  assert.ok(ok({ ...page, count: 1 }));
  assert.ok(ok({ ...page, events: [{ type: 'click', tag: 'a' }], text: 'x' }));
  assert.ok(!ok(page), 'something to compare');
  assert.ok(!ok({ kind: 'js-page', text: 'x' }), 'a target');
  assert.ok(!ok({ ...page, style: 'color' }), 'a style needs a value');
  assert.ok(!ok({ ...page, count: 1, value: 'x' }), 'a value of what');
  assert.ok(!ok({ ...page, events: [{ type: 'paste', tag: 'a' }], count: 1 }));
});

test('a js-page check needs a definition with a page, and only a js one has it', () => {
  const pageCheck = { kind: 'js-page', tag: 'p', count: 1 };
  const one = definition('js', [pageCheck]);
  assert.ok(!checkDefinitionSchema.safeParse(one).success);
  assert.ok(checkDefinitionSchema.safeParse({ ...one, page: true }).success);
  assert.ok(
    !checkDefinitionSchema.safeParse({
      ...definition(undefined, [genericCheckCriteria[1].check]),
      page: true,
    }).success,
  );
});

test('formatFor: js for a js definition, html-css otherwise', () => {
  assert.equal(typeof s.formatFor, 'function');
  assert.equal(s.formatFor!('javascript.assignment-001'), 'js');
  assert.equal(s.formatFor!('javascript.assignment-120'), 'html-css');
  assert.equal(s.formatFor!('local-smoke-assignment'), 'html-css');
  assert.equal(s.formatFor!('html.assignment-01'), 'html-css');
});

test('AC7: a js criterion id is accepted in a browser report, with the catalog label', () => {
  const [first] = checksFor('javascript.assignment-002');
  assert.ok(shared.checkCriterionById(first.id));
  assert.ok(
    shared.gradingReportSchema.safeParse({
      outcome: 'passed',
      criteria: [{ id: first.id, label: first.id, passed: true }],
    }).success,
  );
});
