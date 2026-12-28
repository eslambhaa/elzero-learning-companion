import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  assignmentCheckCatalog,
  assignmentTaskCatalog,
  assignmentTaskCatalogSchema,
  assignmentTaskLabel,
  checkSchema,
  checksFor,
  formatFor,
  taskFor,
  wroteCode,
} from './index.js';

// On-platform tasks (phase 1: the HTML course). The reference solutions and
// the starter run through the real check interpreter in
// apps/web/app/html-assignment-tasks.test.ts; here the catalog itself.
type Inventory = {
  courses: {
    courseKey: string;
    items: { itemKey: string; kind: string; position: number }[];
  }[];
};
const inventory = JSON.parse(
  readFileSync(
    new URL(
      '../../../content/front-end-development.inventory.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as Inventory;
const assignments = new Map(
  inventory.courses.flatMap((course) =>
    course.items
      .filter((item) => item.kind === 'assignment')
      .map((item) => [item.itemKey, { course: course.courseKey, item }]),
  ),
);

test('every task key is an assignment of the content inventory', () => {
  for (const { assignmentKey } of assignmentTaskCatalog.tasks)
    assert.ok(assignments.has(assignmentKey), assignmentKey);
});

test('all 32 HTML assignments have a task, in lesson order', () => {
  const html = [...assignments.values()]
    .filter((a) => a.course === 'html')
    .sort((a, b) => a.item.position - b.item.position)
    .map((a) => a.item.itemKey);
  assert.equal(html.length, 32);
  assert.deepEqual(
    assignmentTaskCatalog.tasks
      .filter((t) => assignments.get(t.assignmentKey)?.course === 'html')
      .map((t) => t.assignmentKey),
    html,
  );
});

test('all 74 CSS assignments have a task, in lesson order, with their own criteria', () => {
  const css = [...assignments.values()]
    .filter((a) => a.course === 'css')
    .sort((a, b) => a.item.position - b.item.position)
    .map((a) => a.item.itemKey);
  assert.equal(css.length, 74);
  const tasks = assignmentTaskCatalog.tasks.filter(
    (t) => assignments.get(t.assignmentKey)?.course === 'css',
  );
  assert.deepEqual(
    tasks.map((t) => t.assignmentKey),
    css,
  );
  for (const { assignmentKey, starter } of tasks) {
    assert.equal(formatFor(assignmentKey), 'html-css');
    const criteria = checksFor(assignmentKey);
    assert.ok(
      criteria.length >= 2 && criteria.length <= 8,
      `${assignmentKey}: ${criteria.length} criteria`,
    );
    for (const { id, en, ar } of criteria) {
      assert.ok(id.startsWith(`css-${assignmentKey.slice(-2)}-`), id);
      // The braces that mark code never reach a label.
      assert.doesNotMatch(en + ar, /[{}]/, id);
    }
    assert.ok(starter.css.trim(), assignmentKey);
  }
});

const htmlTasks = assignmentTaskCatalog.tasks.filter((t) =>
  t.assignmentKey.startsWith('html.'),
);

test('every HTML task has its own html-css check definition of 3 to 7 criteria', () => {
  for (const { assignmentKey } of htmlTasks) {
    const definition = assignmentCheckCatalog.definitions.find(
      (d) => d.assignmentKey === assignmentKey,
    );
    assert.ok(definition, assignmentKey);
    assert.equal(formatFor(assignmentKey), 'html-css');
    const criteria = checksFor(assignmentKey);
    assert.ok(
      criteria.length >= 3 && criteria.length <= 7,
      `${assignmentKey}: ${criteria.length} criteria`,
    );
    for (const criterion of criteria)
      assert.ok(
        criterion.id.startsWith(`html-${assignmentKey.slice(-2)}-`),
        criterion.id,
      );
    assert.deepEqual(criteria.at(-1)?.check, { kind: 'tags-closed' });
  }
});

test('every task has English and Arabic text and a starter', () => {
  for (const task of assignmentTaskCatalog.tasks) {
    assert.ok(task.en.trim().length > 20, task.assignmentKey);
    assert.ok(/[\u0600-\u06ff]/.test(task.ar), task.assignmentKey);
    assert.ok(task.starter.html.trim().length > 0, task.assignmentKey);
  }
  assert.match(assignmentTaskLabel.en, /Elzero Learning Companion/);
  assert.match(assignmentTaskLabel.en, /not Elzero's text/);
  assert.match(assignmentTaskLabel.ar, /Elzero Learning Companion/);
});

test('taskFor finds a task by key and nothing for other courses', () => {
  assert.equal(
    taskFor('html.assignment-01')?.assignmentKey,
    'html.assignment-01',
  );
  assert.equal(
    taskFor('css.assignment-74')?.assignmentKey,
    'css.assignment-74',
  );
  assert.equal(taskFor('css.assignment-75'), undefined);
  assert.equal(taskFor('javascript.assignment-002'), undefined);
});

test('the CSS hint of a starter is not written code; a rule is', () => {
  const { starter } = taskFor('css.assignment-01')!;
  const css = (value: string) => wroteCode(starter, { ...starter, css: value });
  assert.equal(css(starter.css), false);
  assert.equal(css(''), false);
  assert.equal(css(`${starter.css}h1 {}`), true);
  assert.equal(css('h1 { color: red }'), true);
  assert.equal(css('/* my own note */'), true);
});

test('the starter alone, or nothing, is not written code; wrong code is', () => {
  for (const { assignmentKey, starter } of htmlTasks) {
    const html = (value: string) =>
      wroteCode(starter, { ...starter, html: value });
    assert.equal(wroteCode(starter, starter), false, assignmentKey);
    assert.equal(html(''), false, assignmentKey);
    assert.equal(html(' \n'), false, assignmentKey);
    assert.equal(html(`\n${starter.html}  \n`), false, assignmentKey);
    assert.equal(
      html(starter.html.replace(/<!--[\s\S]*?-->/g, '')),
      false,
      `${assignmentKey} without the hint`,
    );
    for (const own of ['<b>', 'x', '<!-- mine -->'])
      assert.equal(
        html(starter.html.replace('</body>', `${own}</body>`)),
        true,
        `${assignmentKey} ${own}`,
      );
    assert.equal(html('<p>hi</p>'), true, assignmentKey);
    assert.equal(wroteCode(starter, { ...starter, css: 'p {' }), true);
  }
});

test('the task catalog refuses a repeated key and extra fields', () => {
  const one = assignmentTaskCatalog.tasks[0]!;
  assert.equal(
    assignmentTaskCatalogSchema.safeParse({ version: 1, tasks: [one, one] })
      .success,
    false,
  );
  assert.equal(
    assignmentTaskCatalogSchema.safeParse({
      version: 1,
      tasks: [{ ...one, extra: true }],
    }).success,
    false,
  );
});

test('attribute-value, comment-count and named-fields checks', () => {
  const accepts = (value: unknown) =>
    assert.equal(
      checkSchema.safeParse(value).success,
      true,
      JSON.stringify(value),
    );
  const refuses = (value: unknown) =>
    assert.equal(
      checkSchema.safeParse(value).success,
      false,
      JSON.stringify(value),
    );
  accepts({
    kind: 'attribute-value',
    tag: 'input',
    attribute: 'type',
    value: 'email',
  });
  accepts({
    kind: 'attribute-value',
    tag: 'input',
    attribute: 'type',
    value: 'radio',
    min: 2,
  });
  refuses({ kind: 'attribute-value', tag: 'input', attribute: 'type' });
  refuses({
    kind: 'attribute-value',
    tag: 'input',
    attribute: 'type',
    value: '"><x',
  });
  refuses({
    kind: 'attribute-value',
    tag: 'input',
    attribute: 'type',
    value: 'a',
    min: 0,
  });
  refuses({
    kind: 'attribute-value',
    tag: 'input',
    attribute: 'onclick()',
    value: 'a',
  });
  accepts({ kind: 'named-fields', min: 2 });
  refuses({ kind: 'named-fields' });
  refuses({ kind: 'named-fields', min: 0 });
  refuses({ kind: 'named-fields', min: 2, tag: 'input' });
  accepts({ kind: 'tags-closed' });
  refuses({ kind: 'tags-closed', closed: true });
  accepts({ kind: 'comment-count', min: 2 });
  accepts({ kind: 'comment-count', min: 0, max: 0 });
  refuses({ kind: 'comment-count', min: 3, max: 1 });
  refuses({ kind: 'comment-count' });
  refuses({ kind: 'comment-count', min: 1, selector: 'x' });
});

test('css checks need a target, something to compare and known names', () => {
  const ok = (value: unknown) => checkSchema.safeParse(value).success;
  const computed = { kind: 'css-computed', class: 'box', property: 'width' };
  assert.equal(ok({ ...computed, values: ['10px'] }), true);
  assert.equal(ok({ ...computed, tracks: 3 }), true);
  assert.equal(ok(computed), false);
  assert.equal(
    ok({ kind: 'css-computed', property: 'width', min: 1 }),
    false,
    'no target',
  );
  assert.equal(ok({ ...computed, class: 'a b', min: 1 }), false);
  assert.equal(ok({ ...computed, pseudo: 'scrollbar', min: 1 }), false);
  assert.equal(ok({ ...computed, contains: '<script' }), false);
  assert.equal(ok({ kind: 'css-rule', uses: 'child' }), true);
  assert.equal(ok({ kind: 'css-rule', state: 'hover' }), true);
  assert.equal(ok({ kind: 'css-rule' }), false);
  assert.equal(ok({ kind: 'css-rule', important: true }), false);
  assert.equal(ok({ kind: 'css-rule', state: 'hover', contains: 'x' }), false);
  assert.equal(ok({ kind: 'css-media', feature: 'max-width' }), true);
  assert.equal(ok({ kind: 'css-media', feature: 'hover' }), false);
  assert.equal(ok({ kind: 'css-animated', tag: 'div' }), true);
  assert.equal(ok({ kind: 'css-animated' }), false);
  assert.equal(ok({ kind: 'css-variables', min: 0 }), false);
});
