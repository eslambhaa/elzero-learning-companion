import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  contentInventorySchema,
  prerequisiteGraphSchema,
  validatePrerequisiteGraph,
} from './index.js';

const load = (name: string): unknown =>
  JSON.parse(
    readFileSync(new URL(`../../../content/${name}`, import.meta.url), 'utf8'),
  );
const inventory = contentInventorySchema.parse(
  load('front-end-development.inventory.json'),
);
const fixture = () =>
  prerequisiteGraphSchema.parse(
    load('front-end-development.prerequisites.json'),
  );
const edge = (courseKey: string, requiresCourseKey: string) => ({
  courseKey,
  requiresCourseKey,
  status: 'pending' as const,
  sourceUrl: 'https://elzero.org/',
  evidence: 'fixture',
});

test('committed graph covers the inventory and matches classification and position', () => {
  const graph = fixture();
  assert.deepEqual(validatePrerequisiteGraph(graph, inventory), []);
  assert.deepEqual(
    graph.courses,
    inventory.courses.map(({ courseKey, position, sourceLabel }) => ({
      courseKey,
      position,
      sourceLabel,
    })),
  );
  assert.equal(
    graph.edges.some(
      (item) =>
        item.courseKey === 'reactjs' &&
        item.requiresCourseKey === 'command-line',
    ),
    false,
  );
  assert.ok(
    graph.edges.every(
      (item) => item.status === 'pending' && item.sourceUrl && item.evidence,
    ),
  );
});

test('validates nodes, endpoints, duplicates, cycles, and disconnected courses', () => {
  const graph = fixture();
  graph.edges = [];
  assert.deepEqual(validatePrerequisiteGraph(graph, inventory), []);
  const cases: [string, (g: ReturnType<typeof fixture>) => void][] = [
    [
      'unknown course',
      (g) => {
        g.courses[0]!.courseKey = 'unknown';
      },
    ],
    [
      'missing course',
      (g) => {
        g.courses.shift();
      },
    ],
    [
      'duplicate course',
      (g) => {
        g.courses.push(g.courses[0]!);
      },
    ],
    [
      'unknown edge course',
      (g) => {
        g.edges.push(edge('unknown', 'html'));
      },
    ],
    [
      'unknown edge prerequisite',
      (g) => {
        g.edges.push(edge('html', 'unknown'));
      },
    ],
    [
      'duplicate edge',
      (g) => {
        g.edges.push(edge('html', 'css'), edge('html', 'css'));
      },
    ],
    [
      'self-dependency',
      (g) => {
        g.edges.push(edge('html', 'html'));
      },
    ],
    [
      'cycle',
      (g) => {
        g.edges.push(
          edge('html', 'css'),
          edge('css', 'javascript'),
          edge('javascript', 'html'),
        );
      },
    ],
    [
      'position differs',
      (g) => {
        g.courses[0]!.position = 99;
      },
    ],
    [
      'sourceLabel differs',
      (g) => {
        g.courses[0]!.sourceLabel = 'extra';
      },
    ],
  ];
  for (const [message, mutate] of cases) {
    const data = fixture();
    data.edges = [];
    mutate(data);
    assert.ok(
      validatePrerequisiteGraph(data, inventory).some((error) =>
        error.includes(message),
      ),
      message,
    );
  }
});

type Item = { course: 'main' | 'extra'; required: boolean; done: boolean };
const progress = (items: Item[], scope: 'core' | 'full') => {
  const required = items.filter(
    (item) => item.required && (scope === 'full' || item.course === 'main'),
  );
  return required.filter((item) => item.done).length / required.length;
};
const available = (
  prerequisiteDone: boolean,
  status: 'none' | 'pending' | 'approved',
) => status !== 'approved' || prerequisiteDone;

test('synthetic required items distinguish Core and Full and exclude optional items', () => {
  const items: Item[] = [
    { course: 'main', required: true, done: true },
    { course: 'extra', required: true, done: false },
    { course: 'main', required: false, done: false },
    { course: 'extra', required: false, done: false },
  ];
  assert.equal(progress(items, 'core'), 1);
  assert.equal(progress(items, 'full'), 0.5);
  items[2]!.done = true;
  items[3]!.done = true;
  assert.equal(progress(items, 'core'), 1);
  assert.equal(progress(items, 'full'), 0.5);
  items[1]!.done = true;
  assert.equal(progress(items, 'full'), 1);
});

test('only an approved synthetic Extra prerequisite gates Main', () => {
  assert.equal(available(false, 'none'), true);
  assert.equal(available(false, 'pending'), true);
  assert.equal(available(false, 'approved'), false);
  assert.equal(available(true, 'approved'), true);
  const items: Item[] = [
    { course: 'main', required: true, done: true },
    { course: 'extra', required: true, done: false },
  ];
  assert.equal(progress(items, 'core'), 1);
});
