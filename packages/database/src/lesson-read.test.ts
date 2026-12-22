import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { createLessonStore } from './index.js';
import {
  contentItems,
  contentVersions,
  sourceLinks,
  stagePrerequisiteRules,
  stagePrerequisites,
  stageVersions,
  tracks,
} from './schema.js';
import { createTestDatabase } from './testing.js';

type Fixture = Awaited<ReturnType<typeof createTestDatabase>>;
type Item = [stageKey: string, itemKey: string, kind: 'lesson' | 'assignment'];
let database: Fixture;
let currentVersion: string;
let archivedVersion: string;

const roles = ['authenticated', 'anon', 'service_role', 'elzero_api'] as const;

// "base" has no prerequisites, "second" requires "base", and "absent" has no
// reviewed rule. Assignments sit between lessons so positions differ from
// lesson numbers.
const items: Item[] = [
  ['base', 'task-zero', 'assignment'],
  ['base', 'lesson-two', 'lesson'],
  ['base', 'lesson-one', 'lesson'],
  ['base', 'task', 'assignment'],
  ['base', 'lesson-three', 'lesson'],
  ['second', 'lesson-four', 'lesson'],
  ['absent', 'lesson-five', 'lesson'],
];

async function seedVersion(trackId: string, label: string, extra: Item[] = []) {
  const { db } = database;
  const [version] = await db
    .insert(contentVersions)
    .values({ trackId, label })
    .returning();
  const stages = await db
    .insert(stageVersions)
    .values(
      ['base', 'second', 'absent'].map((stageKey, index) => ({
        contentVersionId: version.id,
        stageKey,
        position: index + 1,
        titleEn: stageKey,
        titleAr: stageKey === 'base' ? 'الأساس' : null,
      })),
    )
    .returning();
  const stage = Object.fromEntries(stages.map((row) => [row.stageKey, row.id]));
  await db.insert(stagePrerequisiteRules).values(
    ['base', 'second'].map((key) => ({
      contentVersionId: version.id,
      stageVersionId: stage[key],
      reviewState: 'reviewed' as const,
    })),
  );
  await db.insert(stagePrerequisites).values({
    contentVersionId: version.id,
    stageVersionId: stage.second,
    prerequisiteStageVersionId: stage.base,
  });
  const rows = await db
    .insert(contentItems)
    .values(
      [...items, ...extra].map(([stageKey, itemKey, kind], index) => ({
        contentVersionId: version.id,
        stageVersionId: stage[stageKey],
        itemKey,
        kind,
        position: index + 1,
        titleEn: itemKey,
      })),
    )
    .returning();
  const byKey = Object.fromEntries(rows.map((row) => [row.itemKey, row.id]));
  await db.insert(sourceLinks).values([
    {
      contentItemId: byKey['lesson-one'],
      contentVersionId: version.id,
      url: 'https://example.com/other',
      sourceName: 'Other',
      retrievedOn: '2026-01-01',
    },
    {
      contentItemId: byKey['lesson-one'],
      contentVersionId: version.id,
      url: 'https://elzero.org/lesson-one',
      sourceName: 'Elzero',
      retrievedOn: '2026-01-01',
    },
  ]);
  return version.id;
}

const setStatus = (id: string, status: 'published' | 'archived') =>
  database.db
    .update(contentVersions)
    .set({ status })
    .where(eq(contentVersions.id, id));

before(async () => {
  database = await createTestDatabase();
  const [frontEnd] = await database.db
    .insert(tracks)
    .values([{ key: 'front-end' }])
    .returning();
  const archived = await seedVersion(frontEnd.id, 'old', [
    ['base', 'archived-only', 'lesson'],
  ]);
  await setStatus(archived, 'published');
  await setStatus(archived, 'archived');
  archivedVersion = archived;
  const current = await seedVersion(frontEnd.id, 'current');
  await setStatus(current, 'published');
  currentVersion = current;
  await seedVersion(frontEnd.id, 'next', [['base', 'draft-only', 'lesson']]);
});
after(async () => database.close());

async function asApi<T>(fn: () => Promise<T>) {
  await database.client.exec('set session authorization elzero_api');
  try {
    return await fn();
  } finally {
    await database.client.exec('set session authorization postgres');
  }
}
const read = (userId: string, key: string) =>
  asApi(() => createLessonStore(database.db).get(userId, key));

test('only the API role can use the private read function', async () => {
  for (const role of roles) {
    const { rows } = await database.client.query<{
      fn: boolean;
      schema: boolean;
      items: boolean;
      links: boolean;
      stages: boolean;
    }>(
      `select has_function_privilege($1, 'lesson_read.get_lesson(text)', 'EXECUTE') as fn,
        has_schema_privilege($1, 'lesson_read', 'USAGE') as schema,
        has_table_privilege($1, 'public.content_items', 'SELECT') as items,
        has_table_privilege($1, 'public.source_links', 'SELECT') as links,
        has_table_privilege($1, 'public.stage_versions', 'SELECT') as stages`,
      [role],
    );
    assert.equal(rows[0].fn, role === 'elzero_api', role);
    assert.equal(rows[0].schema, role === 'elzero_api', role);
    assert.equal(rows[0].items, false, role);
    assert.equal(rows[0].links, false, role);
    assert.equal(rows[0].stages, false, role);
  }
  for (const role of ['authenticated', 'anon', 'service_role']) {
    await assert.rejects(
      database.client.transaction(async (tx) => {
        await tx.exec(`set local role ${role}`);
        return tx.query("select lesson_read.get_lesson('lesson-one')");
      }),
      /permission denied/,
      role,
    );
  }
});

test('an available stage returns the lesson and its lessons in position order', async () => {
  const result = await read(database.userA, 'lesson-one');
  assert.equal(result.outcome, 'ok');
  if (result.outcome !== 'ok') return;
  assert.deepEqual(
    result.lesson.outline.map((item) => item.key),
    ['lesson-two', 'lesson-one', 'lesson-three'],
  );
  assert.deepEqual(result.lesson.course, {
    key: 'base',
    titleAr: 'الأساس',
    titleEn: 'base',
  });
  assert.equal(result.lesson.lesson.key, 'lesson-one');
  assert.equal(result.lesson.lesson.sourceUrl, 'https://elzero.org/lesson-one');
  assert.equal(JSON.stringify(result).includes('versionId'), false);
});

test('a stage with no reviewed rule is served', async () => {
  const result = await read(database.userA, 'lesson-five');
  assert.equal(result.outcome, 'ok');
  if (result.outcome !== 'ok') return;
  assert.equal(result.lesson.lesson.sourceUrl, null);
});

test('a stage with unmet prerequisites is locked and returns no data', async () => {
  assert.deepEqual(await read(database.userA, 'lesson-four'), {
    outcome: 'locked',
  });
});

test('assignments, unknown, malformed and non-published keys are not found', async () => {
  for (const key of [
    'task',
    'nope',
    'Not A Key',
    '',
    'draft-only',
    'archived-only',
    'a'.repeat(101),
  ]) {
    assert.deepEqual(await read(database.userA, key), {
      outcome: 'not_found',
    });
  }
});

test('an invalid learner id throws', async () => {
  await assert.rejects(read('not-a-uuid', 'lesson-one'), /Invalid learner id/);
});

// --- #81b AC4: the learner's own completions -----------------------------------

type Completion = { completedAt: unknown } | null;
type Marked = {
  lesson: { key: string; completion: Completion };
  outline: { key: string; completed: unknown }[];
};
// The store result as #81b shapes it, read without the 81a type.
const marked = (result: Awaited<ReturnType<typeof read>>) => {
  assert.equal(result.outcome, 'ok');
  return (result as unknown as { lesson: Marked }).lesson;
};
const iso = (value: unknown) =>
  new Date(value as string | number | Date).toISOString();

async function itemId(version: string, key: string) {
  const { rows } = await database.client.query<{ id: string; stage: string }>(
    `select id, stage_version_id stage from public.content_items
      where content_version_id = $1 and item_key = $2`,
    [version, key],
  );
  return rows[0];
}
// Written as the fixture owner, as record_completion would store it.
async function markDone(
  userId: string,
  version: string,
  key: string,
  completedAt: string,
) {
  const item = await itemId(version, key);
  await database.client.query(
    `insert into public.lesson_progress values
      ($1, $2, $3, $4, 'self_report', 'unverified', $5)`,
    [userId, version, item.id, item.stage, completedAt],
  );
}

const aDone = '2026-12-01T10:00:00.000Z';
const bArchived = '2026-11-01T09:30:00.000Z';
let marksSeeded = false;
async function seedMarks() {
  if (marksSeeded) return;
  marksSeeded = true;
  await markDone(database.userA, currentVersion, 'lesson-one', aDone);
  // B finished lesson-one only in the archived version.
  await markDone(database.userB, archivedVersion, 'lesson-one', bArchived);
}

test("#81b AC4: learner A's completion marks only A's lesson", async () => {
  await seedMarks();
  const one = marked(await read(database.userA, 'lesson-one'));
  assert.ok(one.lesson.completion, 'completion is set');
  assert.deepEqual(Object.keys(one.lesson.completion), ['completedAt']);
  assert.equal(iso(one.lesson.completion.completedAt), aDone);
  assert.deepEqual(
    one.outline.map((item) => [item.key, item.completed]),
    [
      ['lesson-two', false],
      ['lesson-one', true],
      ['lesson-three', false],
    ],
  );
  // Another lesson of the same course: not done, but its outline shows
  // lesson-one as done.
  const two = marked(await read(database.userA, 'lesson-two'));
  assert.equal(two.lesson.completion, null);
  assert.deepEqual(
    two.outline.map((item) => item.completed),
    [false, true, false],
  );
  // A lesson in an unknown stage, with nothing completed there.
  const five = marked(await read(database.userA, 'lesson-five'));
  assert.equal(five.lesson.completion, null);
  assert.deepEqual(
    five.outline.map((item) => item.completed),
    [false],
  );
});

test('#81b AC4: learner B sees no completion for the same lesson, and an older version is not shown', async () => {
  await seedMarks();
  const one = marked(await read(database.userB, 'lesson-one'));
  assert.equal(one.lesson.completion, null);
  assert.deepEqual(
    one.outline.map((item) => item.completed),
    [false, false, false],
  );
  // B's only row is for lesson-one in the archived version, so nothing shows.
  const { rows } = await database.client.query<{ n: number }>(
    'select count(*)::int n from public.lesson_progress where user_id = $1',
    [database.userB],
  );
  assert.equal(rows[0].n, 1, "B's archived row exists");
});

test('#81b AC4: the store result carries no ids and keeps its shape', async () => {
  await seedMarks();
  const result = await read(database.userA, 'lesson-one');
  const one = marked(result);
  const text = JSON.stringify(result);
  for (const name of ['"id"', 'versionId', 'stageId'])
    assert.ok(!text.includes(name), name);
  const item = await itemId(currentVersion, 'lesson-one');
  for (const id of [item.id, item.stage, currentVersion, archivedVersion])
    assert.ok(!text.includes(id), id);
  assert.deepEqual(Object.keys(one.lesson).sort(), [
    'completion',
    'key',
    'sourceUrl',
    'titleAr',
    'titleEn',
  ]);
  for (const entry of one.outline)
    assert.deepEqual(Object.keys(entry).sort(), [
      'completed',
      'key',
      'titleAr',
      'titleEn',
    ]);
});

test('#81b AC4: a locked lesson still returns only the outcome, whatever was completed', async () => {
  await seedMarks();
  await markDone(
    database.userA,
    currentVersion,
    'lesson-four',
    '2026-12-02T10:00:00.000Z',
  );
  assert.deepEqual(await read(database.userA, 'lesson-four'), {
    outcome: 'locked',
  });
});

test('#81b AC4: the completion read runs as the learner, with no new grant', async () => {
  for (const role of ['anon', 'service_role', 'elzero_api']) {
    const { rows } = await database.client.query<{ allowed: boolean }>(
      "select has_table_privilege($1, 'public.lesson_progress', 'SELECT') allowed",
      [role],
    );
    assert.equal(rows[0].allowed, false, role);
  }
  // The store runs under the API role, which cannot read lesson_progress, so
  // a completion can only come from the learner's own RLS read.
  await seedMarks();
  const one = marked(await read(database.userA, 'lesson-one'));
  assert.ok(one.lesson.completion);
});
