import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { createContentAdminStore } from './content-admin.js';
import { createTestDatabase } from './testing.js';

type Course = {
  courseKey: string;
  items:
    { itemKey: string; kind: string; assignmentGroupKey?: string }[] | null;
  assignmentGroups: { groupKey: string; sources: unknown[] }[] | null;
};
const read = (path: string) =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const inventory: { courses: Course[] } = read(
  '../../../content/front-end-development.inventory.json',
);
const prerequisites = read(
  '../../../content/front-end-development.prerequisites.json',
);
const rights = { status: 'unknown', attribution: null, note: null };

const roles = ['anon', 'authenticated', 'service_role', 'elzero_api'] as const;
const groupTables = [
  'public.assignment_groups',
  'public.assignment_group_sources',
  'public.assignment_group_items',
];
const apiFunctions = [
  'assignment_private.resolve_assignment(text)',
  'assignment_private.record_submission(uuid, text, text, text)',
  'assignment_private.get_submission(uuid, uuid)',
  'assignment_private.get_assignment(uuid, text)',
];
const internalFunctions = [
  'assignment_private.submission_json(uuid)',
  'public.assignment_group_items_check()',
];

let fixture: Awaited<ReturnType<typeof createTestDatabase>>;
let version: string;

async function asApi<T>(fn: () => Promise<T>) {
  await fixture.client.exec('set session authorization elzero_api');
  try {
    return await fn();
  } finally {
    await fixture.client.exec('set session authorization postgres');
  }
}

// Imports, reviews and publishes a snapshot as a granted editor and publisher.
function publish(snapshot: object) {
  const store = createContentAdminStore(fixture.db);
  const actor = fixture.userA;
  return asApi(async () => {
    const created = (await store.importSnapshot(actor, snapshot)) as {
      data: { id: string };
    };
    const id = created.data.id;
    const detail = (await store.detail(actor, id)) as {
      data: { baseline: { id: string } | null; baselineRevision: string };
    };
    const baseline = detail.data.baseline?.id ?? null;
    const revision = detail.data.baselineRevision;
    await store.transition(actor, id, baseline, revision, 'review');
    const result = (await store.transition(
      actor,
      id,
      baseline,
      revision,
      'publish',
    )) as { outcome: string };
    assert.equal(result.outcome, 'ok');
    return id;
  });
}

async function rows<T>(text: string, params: unknown[] = []) {
  return (await fixture.client.query<T>(text, params)).rows;
}

before(async () => {
  fixture = await createTestDatabase();
  await fixture.client.query(
    "select content_admin.set_grant($1, 'editor', true), content_admin.set_grant($1, 'publisher', true)",
    [fixture.userA],
  );
  version = await publish({ label: 'v1', inventory, prerequisites, rights });
});
after(async () => fixture.close());

test('publishing projects every assignment group, source and membership', async () => {
  const expected: Record<string, number> = {
    html: 7,
    css: 20,
    javascript: 25,
    'command-line': 5,
    reactjs: 2,
    jest: 3,
    typescript: 4,
    sass: 4,
  };
  for (const course of inventory.courses) {
    assert.equal(
      course.assignmentGroups?.length ?? 0,
      expected[course.courseKey],
      course.courseKey,
    );
  }
  const counts = await rows<{ stage_key: string; groups: number }>(
    `select s.stage_key, count(*)::int as groups from public.assignment_groups g
      join public.stage_versions s on s.id = g.stage_version_id
      where g.content_version_id = $1 group by s.stage_key`,
    [version],
  );
  assert.deepEqual(
    Object.fromEntries(counts.map((row) => [row.stage_key, row.groups])),
    expected,
  );
  assert.equal(
    counts.reduce((sum, row) => sum + row.groups, 0),
    70,
  );
  const [sources] = await rows<{ n: number }>(
    'select count(*)::int as n from public.assignment_group_sources where content_version_id = $1',
    [version],
  );
  assert.equal(
    sources.n,
    inventory.courses
      .flatMap((course) => course.assignmentGroups ?? [])
      .flatMap((group) => group.sources).length,
  );
  const cssGroup = 'css.assignments-01-04';
  const [group] = await rows<Record<string, unknown>>(
    `select group_key, position, first_lesson, last_lesson, title_en
      from public.assignment_groups where group_key = $1`,
    [cssGroup],
  );
  assert.deepEqual(group, {
    group_key: cssGroup,
    position: 1,
    first_lesson: 1,
    last_lesson: 4,
    title_en: 'Elements And Naming',
  });

  // Every assignment has exactly one group, in its own course, matching the
  // inventory; no other item kind has one.
  const members = await rows<{
    item_key: string;
    kind: string;
    groups: number;
    same_stage: boolean;
    group_key: string | null;
  }>(
    `select i.item_key, i.kind, count(m.content_item_id)::int as groups,
        coalesce(bool_and(g.stage_version_id = i.stage_version_id), true) as same_stage,
        min(g.group_key) as group_key
      from public.content_items i
      left join public.assignment_group_items m on m.content_item_id = i.id
      left join public.assignment_groups g on g.id = m.assignment_group_id
      where i.content_version_id = $1 group by i.item_key, i.kind`,
    [version],
  );
  const expectedGroup = new Map(
    inventory.courses
      .flatMap((course) => course.items ?? [])
      .map((item) => [item.itemKey, item.assignmentGroupKey ?? null]),
  );
  const assignments = members.filter((row) => row.kind === 'assignment');
  assert.ok(assignments.length > 0);
  for (const row of members) {
    assert.equal(row.groups, row.kind === 'assignment' ? 1 : 0, row.item_key);
    assert.equal(row.same_stage, true, row.item_key);
    assert.equal(row.group_key, expectedGroup.get(row.item_key), row.item_key);
  }
});

test('group rows of a published version are immutable', async () => {
  const [group] = await rows<{ id: string; stage_version_id: string }>(
    'select id, stage_version_id from public.assignment_groups where content_version_id = $1 limit 1',
    [version],
  );
  const [item] = await rows<{ id: string }>(
    "select id from public.content_items where content_version_id = $1 and kind = 'lesson' limit 1",
    [version],
  );
  for (const [statement, params] of [
    [
      `insert into public.assignment_groups (content_version_id, stage_version_id,
        group_key, position, first_lesson, last_lesson, title_en)
        values ($1, $2, 'html.extra', 999, 1, 1, 'Extra')`,
      [version, group.stage_version_id],
    ],
    [
      "update public.assignment_groups set title_en = 'x' where id = $1",
      [group.id],
    ],
    ['delete from public.assignment_groups where id = $1', [group.id]],
    [
      `insert into public.assignment_group_sources (assignment_group_id, content_version_id,
        url, source_name, retrieved_on) values ($1, $2, 'https://elzero.org/x', 'x', '2026-01-01')`,
      [group.id, version],
    ],
    [
      "update public.assignment_group_sources set source_name = 'x' where content_version_id = $1",
      [version],
    ],
    [
      'delete from public.assignment_group_sources where content_version_id = $1',
      [version],
    ],
    [
      `insert into public.assignment_group_items (content_item_id, content_version_id,
        assignment_group_id) values ($1, $2, $3)`,
      [item.id, version, group.id],
    ],
    [
      'update public.assignment_group_items set assignment_group_id = $1 where content_version_id = $2',
      [group.id, version],
    ],
    [
      'delete from public.assignment_group_items where content_version_id = $1',
      [version],
    ],
  ] as [string, unknown[]][]) {
    await assert.rejects(
      fixture.client.query(statement, params),
      /published content is immutable|an assignment group member/,
      statement,
    );
  }
  // The guard, not the membership check, refuses a valid-looking change.
  await assert.rejects(
    fixture.client.query(
      'delete from public.assignment_groups where content_version_id = $1',
      [version],
    ),
    /published content is immutable/,
  );
});

test('membership accepts only an assignment of the group’s own stage and version', async () => {
  const id = async (text: string, params: unknown[]) =>
    (await rows<{ id: string }>(text, params))[0].id;
  const track = await id(
    "insert into public.tracks (key) values ('membership') returning id",
    [],
  );
  const draft = await id(
    "insert into public.content_versions (track_id, label) values ($1, 'draft') returning id",
    [track],
  );
  const stage = async (key: string, position: number) =>
    id(
      `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
        values ($1, $2, $3, $2) returning id`,
      [draft, key, position],
    );
  const [first, second] = [await stage('first', 1), await stage('second', 2)];
  const item = (stageId: string, key: string, kind: string, position: number) =>
    id(
      `insert into public.content_items (stage_version_id, content_version_id, item_key, kind, position, title_en)
        values ($1, $2, $3, $4, $5, $3) returning id`,
      [stageId, draft, key, kind, position],
    );
  const assignment = await item(first, 'first.assignment', 'assignment', 1);
  const lesson = await item(first, 'first.lesson', 'lesson', 2);
  const group = (stageId: string, key: string) =>
    id(
      `insert into public.assignment_groups (content_version_id, stage_version_id, group_key,
        position, first_lesson, last_lesson, title_en) values ($1, $2, $3, 1, 1, 2, $3) returning id`,
      [draft, stageId, key],
    );
  const own = await group(first, 'first.group');
  const foreign = await group(second, 'second.group');
  const member = (itemId: string, groupId: string) =>
    fixture.client.query(
      `insert into public.assignment_group_items (content_item_id, content_version_id, assignment_group_id)
        values ($1, $2, $3)`,
      [itemId, draft, groupId],
    );
  await assert.rejects(member(lesson, own), /an assignment group member/);
  await assert.rejects(
    member(assignment, foreign),
    /an assignment group member/,
  );
  await assert.rejects(
    member(
      assignment,
      (
        await rows<{ id: string }>(
          'select id from public.assignment_groups where content_version_id = $1 limit 1',
          [version],
        )
      )[0].id,
    ),
    /an assignment group member|foreign key/,
  );
  await member(assignment, own);
  await assert.rejects(member(assignment, own), /duplicate key/);
  await fixture.client.query(
    'delete from public.content_versions where id = $1',
    [draft],
  );
});

test('a release with an ungrouped assignment is not published', async () => {
  const source = {
    url: 'https://elzero.org/courses/html',
    sourceName: 'Elzero Web School',
    retrievedOn: '2026-11-21',
    attributionNote: null,
  };
  const course = (items: object[] | null, groups: object[] | null) => ({
    courseKey: 'html',
    position: 1,
    titleEn: 'HTML',
    sourceLabel: 'main',
    lessonCount: 1,
    assignmentCount: 1,
    sources: [source],
    items,
    assignmentGroups: groups,
  });
  const snapshot = (trackKey: string, courses: object[]) => ({
    label: 'v1',
    rights,
    inventory: {
      schemaVersion: 1,
      trackKey,
      roadmap: source,
      snapshot: {
        snapshotOn: '2026-11-21',
        courseCount: 1,
        lessonCount: 1,
        assignmentCount: 1,
      },
      courses,
    },
    prerequisites: { schemaVersion: 1, trackKey, courses: [], edges: [] },
  });
  const items = [
    {
      itemKey: 'html.lesson-01',
      kind: 'lesson',
      position: 1,
      titleAr: null,
      titleEn: 'Lesson',
      sources: [source],
    },
    {
      itemKey: 'html.assignment-01',
      kind: 'assignment',
      position: 2,
      titleAr: null,
      titleEn: 'Assignment',
      sources: [source],
    },
  ];
  await assert.rejects(
    publish(snapshot('ungrouped', [course(items, [])])),
    (error: Error) =>
      /every assignment must belong to an assignment group/.test(
        String(error.cause),
      ),
  );
  assert.deepEqual(
    await rows(
      `select v.id from public.content_versions v join public.tracks t on t.id = v.track_id
        where t.key = 'ungrouped'`,
    ),
    [],
  );
  // A course whose items and groups are pending (null) is skipped.
  const pending = await publish(snapshot('pending', [course(null, null)]));
  assert.deepEqual(
    await rows(
      'select id from public.assignment_groups where content_version_id = $1',
      [pending],
    ),
    [],
  );
});

test('client roles cannot read or write group tables, and only the API role runs the new functions', async () => {
  for (const role of roles) {
    for (const table of groupTables) {
      const [privilege] = await rows<{ allowed: boolean }>(
        `select has_table_privilege($1, $2,
          'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') as allowed`,
        [role, table],
      );
      assert.equal(privilege.allowed, false, `${role} ${table}`);
      await assert.rejects(
        fixture.client.transaction(async (tx) => {
          await tx.exec(`set local role ${role}`);
          await tx.query(`select * from ${table}`);
        }),
        /permission denied/,
        `${role} ${table}`,
      );
      await assert.rejects(
        fixture.client.transaction(async (tx) => {
          await tx.exec(`set local role ${role}`);
          await tx.query(`delete from ${table}`);
        }),
        /permission denied/,
        `${role} ${table}`,
      );
    }
    const [schema] = await rows<{ allowed: boolean; keys: boolean }>(
      `select has_schema_privilege($1, 'assignment_private', 'USAGE') as allowed,
        has_table_privilege($1, 'assignment_private.idempotency_keys',
          'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') as keys`,
      [role],
    );
    assert.equal(schema.allowed, role === 'elzero_api', role);
    assert.equal(schema.keys, false, role);
    for (const fn of [...apiFunctions, ...internalFunctions]) {
      const [privilege] = await rows<{ allowed: boolean }>(
        "select has_function_privilege($1, $2, 'EXECUTE') as allowed",
        [role, fn],
      );
      assert.equal(
        privilege.allowed,
        role === 'elzero_api' && apiFunctions.includes(fn),
        `${role} ${fn}`,
      );
    }
  }
});
