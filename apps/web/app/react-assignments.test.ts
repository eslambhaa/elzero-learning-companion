import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { parseHTML } from 'linkedom';
import {
  assignmentTaskCatalog,
  checksFor,
  formatFor,
  wroteCode,
  type CheckCriterion,
} from '@elzero/shared';
import { jsRunMessage } from './js-check';
import {
  prepareReactRun,
  reactDomCheck,
  reactWorkerBuilder,
} from './react-check';
import { reactAssignmentSolutions } from '../test-fixtures/react-assignment-solutions';

// The React exercises on the real worker source and the real DOM check, in
// node:vm. The same solutions run in a real browser frame in
// e2e/exercises/react-assignments.spec.ts.
const tasks = assignmentTaskCatalog.tasks.filter((t) =>
  t.assignmentKey.startsWith('reactjs.'),
);
const builder = vm.runInNewContext(`(${reactWorkerBuilder})`) as (
  code: string,
  cases: unknown[],
  runtime: string,
) => string;
const domCheck = vm.runInNewContext(`(${reactDomCheck})`) as (
  doc: unknown,
  check: unknown,
) => boolean | string;
const parse = (markup: string) =>
  parseHTML(`<!doctype html><html><body>${markup}</body></html>`).document;

type Result = { id: string; markup?: string; reason?: string };
async function missed(source: string, criteria: readonly CheckCriterion[]) {
  const run = await prepareReactRun(source);
  if (run.status !== 'ready') return [{ id: '*', why: JSON.stringify(run) }];
  const { code, cases, runtime } = jsRunMessage(
    run.code,
    criteria,
    run.runtime,
  );
  let results: Result[] = [];
  const context = vm.createContext({
    postMessage: (posted: { results: Result[] }) => {
      results = structuredClone(posted.results);
    },
    structuredClone,
  });
  (context as { self?: unknown }).self = context;
  vm.runInContext(builder(code, cases, runtime!), context, { timeout: 4000 });
  assert.equal(results.length, criteria.length);
  return results.flatMap(({ id, markup, reason }) => {
    const { check } = criteria.find((c) => c.id === id)!;
    const answer =
      markup === undefined
        ? reason
        : domCheck(parse(markup), (check as { check: unknown }).check);
    return answer === true ? [] : [{ id, why: answer }];
  });
}

test('every React assignment of the inventory has an exercise and a solution', () => {
  assert.equal(tasks.length, 8);
  assert.deepEqual(
    Object.keys(reactAssignmentSolutions).sort(),
    tasks.map((t) => t.assignmentKey).sort(),
  );
});

for (const { assignmentKey, starter } of tasks)
  test(`${assignmentKey}: the solution meets every criterion, the starter does not`, async () => {
    const criteria = checksFor(assignmentKey);
    const solution = reactAssignmentSolutions[assignmentKey]!;
    assert.equal(formatFor(assignmentKey), 'react');
    assert.deepEqual(await missed(solution, criteria), []);
    // The starter parses: a learner never opens on a syntax error.
    const left = await missed(starter.script, criteria);
    assert.notEqual(left.length, 0);
    assert.notEqual(left[0]!.id, '*');
    assert.equal(wroteCode(starter, starter), false);
    assert.equal(wroteCode(starter, { ...starter, script: solution }), true);
  });

// Other right answers.
const others: [string, string, string][] = [
  [
    'reactjs.assignment-02',
    'the short form',
    "import React from 'react'; const App = () => <><h1>My packages</h1><p>react and react-dom</p></>; export default App;",
  ],
  [
    'reactjs.assignment-02',
    'React.Fragment',
    "import * as React from 'react'; export default function App() { return <React.Fragment><h1>My packages</h1><p>react and react-dom</p></React.Fragment>; }",
  ],
  [
    'reactjs.assignment-04',
    'a map over an array',
    "const files = ['package.json', 'index.html', 'src/main.jsx']; export default function App() { return <div><h1>My first app</h1><ul>{files.map((f) => <li key={f}>{f}</li>)}</ul></div>; }",
  ],
  [
    'reactjs.assignment-05',
    'props and a template literal',
    'const Greeting = (props) => <h1>{`Hello, ${props.name}`}</h1>;',
  ],
  [
    'reactjs.assignment-07',
    'destructuring',
    "const { name, image, price, discount } = { name: 'Headphones', image: 'headphones.png', price: 500, discount: 50 }; const ProductCard = () => <div><img src={image} alt={name} /><h2>{name}</h2><p className=\"big price\">{`${price - discount} EGP`}</p></div>;",
  ],
];
for (const [key, how, source] of others)
  test(`${key} also accepts: ${how}`, async () => {
    assert.deepEqual(await missed(source, checksFor(key)), []);
  });

test('element-is answers true, or what the markup holds instead', () => {
  const doc = parse(
    '<ul><li class="a">One</li><li class="a b" id="two">Two</li></ul><img alt="">',
  );
  const is = (check: Record<string, unknown>) =>
    domCheck(doc, { kind: 'element-is', ...check });
  assert.equal(is({ tag: 'li', count: 2 }), true);
  assert.equal(is({ tag: 'li', count: 3 }), '2 × li');
  assert.equal(is({ tag: 'p', count: 0 }), true);
  assert.equal(is({ tag: 'li', count: 0 }), '2 × li');
  assert.equal(is({ tag: 'p', text: 'x' }), 'nothing');
  assert.equal(is({ tag: 'li', nth: 2, text: 'Two' }), true);
  assert.equal(is({ tag: 'li', text: 'Two' }), 'One');
  assert.equal(is({ tag: 'li', nth: 3, text: 'Two' }), 'nothing');
  assert.equal(is({ tag: 'li', class: 'b', text: 'Two' }), true);
  assert.equal(is({ tag: 'li', id: 'two', text: 'Two' }), true);
  assert.equal(is({ tag: 'img', attribute: 'alt' }), true);
  assert.equal(is({ tag: 'img', attribute: 'src' }), 'no src');
  assert.equal(is({ tag: 'img', attribute: 'alt', value: 'Tea' }), 'alt=""');
  assert.equal(is({ tag: 'ul', text: 'OneTwo' }), true);
});
