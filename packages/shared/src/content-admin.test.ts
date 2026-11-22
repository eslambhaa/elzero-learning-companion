import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  compareContentSnapshots,
  contentImportSchema,
  incompleteContentCourses,
  type ContentImport,
} from './content-admin.js';

const read = (path: string): unknown =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const fixture = contentImportSchema.parse({
  label: 'v1',
  inventory: read('../../../content/front-end-development.inventory.json'),
  prerequisites: read(
    '../../../content/front-end-development.prerequisites.json',
  ),
  rights: { status: 'unknown', attribution: null, note: null },
});

test('the reviewed snapshot imports unknown source details and pending edges explicitly', () => {
  const changes = compareContentSnapshots(fixture, null);
  assert.ok(changes.every((change) => change.change === 'added'));
  assert.ok(incompleteContentCourses(fixture).length > 0);
  assert.ok(
    changes.some(
      (change) =>
        change.entity === 'rights' && change.after?.status === 'unknown',
    ),
  );
  assert.ok(
    changes.some(
      (change) =>
        change.entity === 'prerequisite' && change.after?.status === 'pending',
    ),
  );
  const reordered = structuredClone(fixture);
  reordered.inventory.courses.reverse();
  reordered.prerequisites.courses.reverse();
  assert.deepEqual(compareContentSnapshots(reordered, fixture), []);
});

test('diff shows additions, removals, moves, links and source, date, rights and prerequisite changes', () => {
  const next = structuredClone(fixture);
  const course = next.inventory.courses.find(
    (entry) => entry.courseKey === 'html',
  );
  assert.ok(course?.items);
  const first = course.items[0];
  const removed = course.items[1];
  assert.ok(first && removed);
  const url = first.sources[0]?.url;
  course.items.splice(1, 1, {
    ...structuredClone(removed),
    itemKey: 'html.addition',
  });
  first.position = Math.max(...course.items.map((item) => item.position)) + 1;
  first.sources[0] = {
    ...first.sources[0]!,
    url: 'https://elzero.org/new-reference',
  };
  next.inventory.roadmap.sourceName = 'New source';
  next.inventory.roadmap.retrievedOn = '2026-11-22';
  next.inventory.snapshot.snapshotOn = '2026-11-22';
  next.rights = {
    status: 'documented',
    attribution: 'Credit retained',
    note: 'Evidence recorded',
  };
  const edge = next.prerequisites.edges.pop();
  assert.ok(edge);
  assert.ok(contentImportSchema.safeParse(next).success);
  const changes = compareContentSnapshots(next, fixture);
  assert.ok(
    changes.some(
      (change) => change.key === removed.itemKey && change.change === 'removed',
    ),
  );
  assert.ok(
    changes.some(
      (change) => change.key === 'html.addition' && change.change === 'added',
    ),
  );
  const moved = changes.find((change) => change.key === first.itemKey);
  assert.equal(moved?.change, 'moved');
  assert.equal((moved.before?.sources as { url: string }[])[0]?.url, url);
  assert.deepEqual(moved.after?.sources, first.sources);
  const roadmap = changes.find((change) => change.entity === 'roadmap');
  assert.equal(roadmap?.after?.sourceName, 'New source');
  assert.equal(roadmap?.after?.retrievedOn, '2026-11-22');
  assert.equal(
    changes.find((change) => change.entity === 'snapshot')?.after?.snapshotOn,
    '2026-11-22',
  );
  assert.deepEqual(
    changes.find((change) => change.entity === 'rights')?.after,
    next.rights,
  );
  assert.equal(
    changes.find((change) => change.entity === 'prerequisite')?.before?.status,
    'pending',
  );
});

test('missing inventory details are uncertain instead of confirmed removals', () => {
  const next = structuredClone(fixture);
  const course = next.inventory.courses.find(
    (entry) => entry.courseKey === 'html',
  );
  assert.ok(course?.items);
  const first = course.items[0];
  course.items = null;
  course.assignmentGroups = null;
  const change = compareContentSnapshots(next, fixture).find(
    (entry) => entry.key === first?.itemKey,
  );
  assert.equal(change?.change, 'unknown');
  assert.equal(change.after, null);
});

test('invalid, inconsistent and unsupported fields fail validation', () => {
  const attempt = (mutate: (input: ContentImport) => void) => {
    const next = structuredClone(fixture);
    mutate(next);
    assert.equal(contentImportSchema.safeParse(next).success, false);
  };
  attempt((input) => Object.assign(input, { userId: 'someone-else' }));
  attempt((input) =>
    Object.assign(input.inventory.roadmap, { license: 'undocumented' }),
  );
  attempt((input) => (input.inventory.snapshot.lessonCount += 1));
  attempt((input) =>
    Object.assign(input.prerequisites.edges[0]!, { status: 'verified' }),
  );
  attempt((input) => (input.prerequisites.courses[0]!.position += 1));
  attempt((input) => (input.rights.status = 'documented'));
  attempt((input) => {
    const item = input.inventory.courses[0]?.items?.[0];
    assert.ok(item?.sources[0]);
    item.sources.push(item.sources[0]);
  });
});
