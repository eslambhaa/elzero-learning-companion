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

// admin-unpublish A16 (spec .abdy/jobs/admin-unpublish/spec.md): the event
// action gains withdraw and discard, and the removal routes take a strict
// empty body. Read through the module namespace, so a missing export fails
// only its own test.
const contentAdmin = (await import('./content-admin.js')) as Record<
  string,
  unknown
>;
type Schema = { safeParse(value: unknown): { success: boolean } };
const schemaNamed = (name: string) => {
  const value = contentAdmin[name] as Schema | undefined;
  assert.ok(value && typeof value.safeParse === 'function', `${name} schema`);
  return value;
};
const event = {
  action: 'withdraw',
  actor: '6f1c2a4e-8b0d-4c3e-9a1f-2b3c4d5e6f70',
  at: '2026-12-22T10:15:30.123+00:00',
  baselineId: '0b1c2d3e-4f50-4617-8899-aabbccddeeff',
  baselineRevision: '1d2c3b4a-5f6e-4d7c-8b9a-0a1b2c3d4e5f',
};

test('admin-unpublish A16: contentAdminEventSchema accepts withdraw and discard beside the existing actions', () => {
  const schema = schemaNamed('contentAdminEventSchema');
  for (const action of ['import', 'review', 'publish', 'withdraw', 'discard'])
    assert.equal(schema.safeParse({ ...event, action }).success, true, action);
  assert.equal(
    schema.safeParse({
      ...event,
      action: 'discard',
      baselineId: null,
      baselineRevision: null,
    }).success,
    true,
    'a discard on a track with no publication',
  );
  for (const action of ['delete', 'unpublish', 'archive', 'Withdraw', ''])
    assert.equal(schema.safeParse({ ...event, action }).success, false, action);
  assert.equal(
    schema.safeParse({ ...event, reason: 'test' }).success,
    false,
    'still strict',
  );
});

test('admin-unpublish A16: contentAdminRemovalSchema is a strict empty object', () => {
  const schema = schemaNamed('contentAdminRemovalSchema');
  assert.equal(schema.safeParse({}).success, true);
  for (const body of [
    { baselineId: null, baselineRevision: null },
    { reason: 'test upload' },
    { confirmed: 'yes' },
    { id: '0b1c2d3e-4f50-4617-8899-aabbccddeeff' },
    null,
    [],
    '',
    'withdraw',
    undefined,
  ])
    assert.equal(
      schema.safeParse(body).success,
      false,
      JSON.stringify(body) ?? 'undefined',
    );
});
