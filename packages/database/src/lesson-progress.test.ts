import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { createLessonProgressStore, createStageAccessStore } from './index.js';
import {
  contentItems,
  contentVersions,
  stagePrerequisiteRules,
  stagePrerequisites,
  stageVersions,
  tracks,
} from './schema.js';
import { createTestDatabase } from './testing.js';

type Fixture = Awaited<ReturnType<typeof createTestDatabase>>;
type Item = [stageKey: string, itemKey: string, kind: 'lesson' | 'assignment'];
let database: Fixture;
let current: Awaited<ReturnType<typeof seedVersion>>;
let draft: typeof current;
let archived: typeof current;
let other: typeof current;

const roles = ['authenticated', 'anon', 'service_role', 'elzero_api'] as const;
const functions = [
  'lesson_progress_private.resolve_lesson(uuid)',
  'lesson_progress_private.record_completion(uuid, uuid, text)',
];

// Seeds stages, reviewed rules and items while the version is a draft.
async function seedVersion(trackId: string, label: string, items: Item[]) {
  const { db } = database;
  const [version] = await db
    .insert(contentVersions)
    .values({ trackId, label })
    .returning();
  const keys = ['base', 'second', 'absent'];
  const stages = await db
    .insert(stageVersions)
    .values(
      keys.map((stageKey, index) => ({
        contentVersionId: version.id,
        stageKey,
        position: index + 1,
        titleEn: stageKey,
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
      items.map(([stageKey, itemKey, kind], index) => ({
        contentVersionId: version.id,
        stageVersionId: stage[stageKey],
        itemKey,
        kind,
        position: index + 1,
        titleEn: itemKey,
      })),
    )
    .returning();
  return {
    version: version.id,
    stages: stage,
    items: Object.fromEntries(rows.map((row) => [row.itemKey, row.id])),
  };
}

function setStatus(id: string, status: 'published' | 'archived') {
  return database.db
    .update(contentVersions)
    .set({ status })
    .where(eq(contentVersions.id, id));
}

const items: Item[] = [
  ['base', 'lesson-one', 'lesson'],
  ['base', 'lesson-two', 'lesson'],
  ['base', 'task', 'assignment'],
  ['second', 'lesson-three', 'lesson'],
  ['absent', 'lesson-four', 'lesson'],
];

before(async () => {
  database = await createTestDatabase();
  const [frontEnd, otherTrack] = await database.db
    .insert(tracks)
    .values([{ key: 'front-end' }, { key: 'other' }])
    .returning();
  archived = await seedVersion(frontEnd.id, 'old', items);
  await setStatus(archived.version, 'published');
  await setStatus(archived.version, 'archived');
  current = await seedVersion(frontEnd.id, 'current', items);
  await setStatus(current.version, 'published');
  draft = await seedVersion(frontEnd.id, 'next', items);
  other = await seedVersion(otherTrack.id, 'other', items);
  await setStatus(other.version, 'published');
});
after(async () => database.close());

async function asApi<T>(fn: () => Promise<T>) {
  await database.client.exec('set session authorization elzero_api');
  try {
    return await fn();
  } finally {
    // PGlite retains the session role, so reset to the fixture owner.
    await database.client.exec('set session authorization postgres');
  }
}

const complete = (
  userId: string,
  lessonId: string,
  key: string = randomUUID(),
) =>
  asApi(() =>
    createLessonProgressStore(database.db).complete(userId, lessonId, key),
  );

async function count(table: string, userId?: string) {
  const { rows } = await database.client.query<{ n: number }>(
    `select count(*)::int as n from ${table}${userId ? ' where user_id = $1' : ''}`,
    userId ? [userId] : [],
  );
  return rows[0].n;
}

async function attempt(role: string, statement: string, params: unknown[]) {
  return database.client.transaction(async (tx) => {
    await tx.exec(`set local role ${role}`);
    return tx.query(statement, params);
  });
}

test('client roles cannot write lesson progress or reach the private schema', async () => {
  for (const role of roles) {
    for (const privilege of ['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) {
      const { rows } = await database.client.query<{ allowed: boolean }>(
        'select has_table_privilege($1, $2, $3) as allowed',
        [role, 'public.lesson_progress', privilege],
      );
      assert.equal(rows[0].allowed, false, `${role} ${privilege}`);
    }
    const { rows } = await database.client.query<{
      keys: boolean;
      schema: boolean;
    }>(
      `select has_table_privilege($1, 'lesson_progress_private.idempotency_keys',
          'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') as keys,
        has_schema_privilege($1, 'lesson_progress_private', 'USAGE') as schema`,
      [role],
    );
    assert.equal(rows[0].keys, false, role);
    assert.equal(rows[0].schema, role === 'elzero_api', role);
    for (const fn of functions) {
      const { rows } = await database.client.query<{ allowed: boolean }>(
        "select has_function_privilege($1, $2, 'EXECUTE') as allowed",
        [role, fn],
      );
      assert.equal(rows[0].allowed, role === 'elzero_api', `${role} ${fn}`);
    }
    const lesson = current.items['lesson-one'];
    const statements: [string, string[]][] = [
      [
        `insert into public.lesson_progress values
          ($1, $2, $3, $4, 'self_report', 'unverified', now())`,
        [database.userA, current.version, lesson, current.stages.base],
      ],
      [
        'update public.lesson_progress set completed_at = now() where user_id = $1',
        [database.userA],
      ],
      [
        'delete from public.lesson_progress where user_id = $1',
        [database.userA],
      ],
      ...(role === 'elzero_api'
        ? []
        : [
            ['select lesson_progress_private.resolve_lesson($1)', [lesson]] as [
              string,
              string[],
            ],
          ]),
    ];
    for (const [statement, params] of statements) {
      await assert.rejects(
        attempt(role, statement, params),
        /permission denied/,
        `${role}: ${statement}`,
      );
    }
  }
  for (const role of ['authenticated', 'anon', 'service_role']) {
    await assert.rejects(
      attempt(
        role,
        'select lesson_progress_private.record_completion($1, $2, $3)',
        [database.userA, current.items['lesson-one'], 'key-12345'],
      ),
      /permission denied/,
    );
  }
  const { rows } = await database.client.query<{ grants: number }>(
    `select count(*)::int as grants from information_schema.role_table_grants
      where table_schema = 'public' and table_name = 'content_items'
        and grantee in ('authenticated', 'anon', 'elzero_api', 'service_role')`,
  );
  assert.equal(rows[0].grants, 0);
});

test('evidence source and verification status accept only self-reported, unverified values', async () => {
  const row = [
    database.userB,
    current.version,
    current.items['lesson-two'],
    current.stages.base,
  ];
  for (const [source, status] of [
    ['server', 'unverified'],
    ['self_report', 'verified'],
  ]) {
    await assert.rejects(
      database.client.query(
        'insert into public.lesson_progress values ($1, $2, $3, $4, $5, $6, now())',
        [...row, source, status],
      ),
      /check constraint/,
    );
  }
  await assert.rejects(
    database.client.query(
      "insert into public.lesson_progress values ($1, $2, $3, $4, 'self_report', 'unverified', now())",
      [database.userB, current.version, randomUUID(), current.stages.base],
    ),
    /foreign key/,
  );
});

test('the store records a lesson in an available stage once', async () => {
  const key = randomUUID();
  const first = await complete(
    database.userA,
    current.items['lesson-one'],
    key,
  );
  assert.equal(first.outcome, 'ok');
  assert.ok(first.outcome === 'ok');
  assert.deepEqual(
    { ...first.record, completedAt: null },
    {
      lessonId: current.items['lesson-one'],
      evidenceSource: 'self_report',
      verificationStatus: 'unverified',
      completedAt: null,
    },
  );
  assert.equal(first.stageAccess, 'available');
  assert.deepEqual(
    await complete(database.userA, current.items['lesson-one'], key),
    first,
  );
  assert.deepEqual(
    await complete(database.userA, current.items['lesson-one']),
    first,
  );
  assert.equal(await count('public.lesson_progress', database.userA), 1);
  assert.equal(
    await count('lesson_progress_private.idempotency_keys', database.userA),
    2,
  );
});

test('concurrent completions leave exactly one row', async () => {
  const lesson = current.items['lesson-two'];
  const key = randomUUID();
  const same = await Promise.all(
    Array.from({ length: 5 }, () => complete(database.userB, lesson, key)),
  );
  const different = await Promise.all(
    Array.from({ length: 5 }, () => complete(database.userB, lesson)),
  );
  for (const result of [...same, ...different]) {
    assert.deepEqual(result, same[0]);
  }
  assert.equal(same[0].outcome, 'ok');
  const { rows } = await database.client.query(
    'select 1 from public.lesson_progress where user_id = $1 and content_item_id = $2',
    [database.userB, lesson],
  );
  assert.equal(rows.length, 1);
});

test('refused and unknown lessons store nothing', async () => {
  const user = randomUUID();
  await database.client.query('insert into auth.users (id) values ($1)', [
    user,
  ]);
  const key = 'refused-key';
  for (const [lesson, outcome] of [
    [current.items.task, 'not_found'],
    [draft.items['lesson-one'], 'not_found'],
    [archived.items['lesson-one'], 'not_found'],
    [other.items['lesson-one'], 'not_found'],
    [randomUUID(), 'not_found'],
    ['not-a-uuid', 'not_found'],
    [current.items['lesson-three'], 'locked'],
    [current.items['lesson-four'], 'unknown'],
  ]) {
    assert.deepEqual(await complete(user, lesson, key), { outcome }, lesson);
  }
  assert.equal(await count('public.lesson_progress', user), 0);
  assert.equal(
    await count('lesson_progress_private.idempotency_keys', user),
    0,
  );
  // A refused key stays free for a later request.
  assert.equal(
    (await complete(user, current.items['lesson-one'], key)).outcome,
    'ok',
  );
});

test('a key reused for another lesson is a conflict that writes nothing', async () => {
  const user = randomUUID();
  await database.client.query('insert into auth.users (id) values ($1)', [
    user,
  ]);
  const key = randomUUID();
  assert.equal(
    (await complete(user, current.items['lesson-one'], key)).outcome,
    'ok',
  );
  assert.deepEqual(await complete(user, current.items['lesson-two'], key), {
    outcome: 'key_conflict',
  });
  assert.equal(await count('public.lesson_progress', user), 1);
  assert.equal(
    await count('lesson_progress_private.idempotency_keys', user),
    1,
  );
});

test('learners read only their own completions under RLS', async () => {
  for (const [self, other] of [
    [database.userA, database.userB],
    [database.userB, database.userA],
  ]) {
    const rows = await database.client.transaction(async (tx) => {
      await tx.exec('set local role authenticated');
      await tx.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: self }),
      ]);
      return (
        await tx.query<{ user_id: string }>(
          'select user_id from public.lesson_progress',
        )
      ).rows;
    });
    assert.ok(rows.length > 0);
    assert.ok(rows.every((row) => row.user_id === self));
    assert.ok(!rows.some((row) => row.user_id === other));
  }
});

test('completing every lesson in a stage awards no stage progress or access', async () => {
  const user = randomUUID();
  await database.client.query('insert into auth.users (id) values ($1)', [
    user,
  ]);
  for (const key of ['lesson-one', 'lesson-two']) {
    assert.equal((await complete(user, current.items[key])).outcome, 'ok');
  }
  assert.equal(await count('public.stage_progress'), 0);
  assert.equal(
    await asApi(() =>
      createStageAccessStore(database.db).get(
        user,
        current.version,
        current.stages.second,
      ),
    ),
    'locked',
  );
  assert.deepEqual(await complete(user, current.items['lesson-three']), {
    outcome: 'locked',
  });
});
