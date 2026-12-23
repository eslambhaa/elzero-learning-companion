import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import {
  createLessonProgressStore,
  createProgressStore,
  createStageAccessStore,
} from './index.js';
import { migrationsFolder } from './migrations.js';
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
  // Each non-published version also has a lesson key of its own (#81b).
  archived = await seedVersion(frontEnd.id, 'old', [
    ...items,
    ['base', 'archived-only', 'lesson'],
  ]);
  await setStatus(archived.version, 'published');
  await setStatus(archived.version, 'archived');
  current = await seedVersion(frontEnd.id, 'current', items);
  await setStatus(current.version, 'published');
  await seedVersion(frontEnd.id, 'next', [
    ...items,
    ['base', 'draft-only', 'lesson'],
  ]);
  other = await seedVersion(otherTrack.id, 'other', [
    ...items,
    ['base', 'other-only', 'lesson'],
  ]);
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

// #81b AC5: the store takes the lesson key, not the item id.
const complete = (
  userId: string,
  lessonKey: string,
  key: string = randomUUID(),
) =>
  asApi(() =>
    createLessonProgressStore(database.db).complete(userId, lessonKey, key),
  );
// The ok result as #81b shapes it (stageAccess may be 'unknown').
type Done = {
  outcome: 'ok';
  stageAccess: string;
  record: {
    evidenceSource: string;
    verificationStatus: string;
    completedAt: unknown;
  };
};
const done = (result: Awaited<ReturnType<typeof complete>>) => {
  assert.equal(result.outcome, 'ok', JSON.stringify(result));
  return result as unknown as Done;
};
const newUser = async () => {
  const user = randomUUID();
  await database.client.query('insert into auth.users (id) values ($1)', [
    user,
  ]);
  return user;
};
async function rowsOf(userId: string) {
  const { rows } = await database.client.query<{
    version: string;
    item: string;
    stage: string;
    source: string;
    status: string;
  }>(
    `select content_version_id version, content_item_id item,
        stage_version_id stage, evidence_source source,
        verification_status status
       from public.lesson_progress where user_id = $1 order by completed_at`,
    [userId],
  );
  return rows;
}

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

test('#81b AC5: the store records a lesson by key in an available stage once', async () => {
  const key = randomUUID();
  const first = done(await complete(database.userA, 'lesson-one', key));
  assert.equal(first.stageAccess, 'available');
  assert.equal(first.record.evidenceSource, 'self_report');
  assert.equal(first.record.verificationStatus, 'unverified');
  assert.ok(first.record.completedAt instanceof Date);
  assert.deepEqual(
    await complete(database.userA, 'lesson-one', key),
    first,
    'idempotent replay',
  );
  assert.deepEqual(
    await complete(database.userA, 'lesson-one'),
    first,
    'a new key for a done lesson returns the same record',
  );
  assert.deepEqual(await rowsOf(database.userA), [
    {
      version: current.version,
      item: current.items['lesson-one'],
      stage: current.stages.base,
      source: 'self_report',
      status: 'unverified',
    },
  ]);
  assert.equal(
    await count('lesson_progress_private.idempotency_keys', database.userA),
    2,
  );
});

test('#81b AC5: concurrent completions by key leave exactly one row', async () => {
  const lesson = current.items['lesson-two'];
  const key = randomUUID();
  const same = await Promise.all(
    Array.from({ length: 5 }, () =>
      complete(database.userB, 'lesson-two', key),
    ),
  );
  const different = await Promise.all(
    Array.from({ length: 5 }, () => complete(database.userB, 'lesson-two')),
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

test('#81b AC5/AC6: not-found and locked lessons store nothing', async () => {
  const user = await newUser();
  const key = 'refused-key';
  for (const [lesson, outcome] of [
    ['task', 'not_found'],
    ['draft-only', 'not_found'],
    ['archived-only', 'not_found'],
    ['other-only', 'not_found'],
    ['nope', 'not_found'],
    // The old UUID form is not a lesson key.
    [current.items['lesson-one'], 'not_found'],
    [randomUUID(), 'not_found'],
    ['Not A Key', 'not_found'],
    ['../lesson-one', 'not_found'],
    ['', 'not_found'],
    ['a'.repeat(101), 'not_found'],
    ['lesson-three', 'locked'],
  ]) {
    assert.deepEqual(await complete(user, lesson, key), { outcome }, lesson);
  }
  assert.equal(await count('public.lesson_progress', user), 0);
  assert.equal(
    await count('lesson_progress_private.idempotency_keys', user),
    0,
  );
  // A refused key stays free for a later request.
  assert.equal((await complete(user, 'lesson-one', key)).outcome, 'ok');
});

test('#81b AC6: a lesson in a stage with no reviewed rule (unknown) is recorded', async () => {
  const user = await newUser();
  const key = randomUUID();
  const result = done(await complete(user, 'lesson-four', key));
  assert.equal(result.stageAccess, 'unknown');
  assert.equal(result.record.evidenceSource, 'self_report');
  assert.equal(result.record.verificationStatus, 'unverified');
  assert.deepEqual(await rowsOf(user), [
    {
      version: current.version,
      item: current.items['lesson-four'],
      stage: current.stages.absent,
      source: 'self_report',
      status: 'unverified',
    },
  ]);
  assert.deepEqual(await complete(user, 'lesson-four', key), result);
  assert.equal(await count('public.lesson_progress', user), 1);
});

test('#81b AC5: a key reused for another lesson is a conflict that writes nothing', async () => {
  const user = await newUser();
  const key = randomUUID();
  assert.equal((await complete(user, 'lesson-one', key)).outcome, 'ok');
  assert.deepEqual(await complete(user, 'lesson-two', key), {
    outcome: 'key_conflict',
  });
  assert.equal(await count('public.lesson_progress', user), 1);
  assert.equal(
    await count('lesson_progress_private.idempotency_keys', user),
    1,
  );
});

test('#81b AC5: an invalid learner id or idempotency key throws before any read', async () => {
  await assert.rejects(complete('not-a-uuid', 'lesson-one'), /learner id/);
  await assert.rejects(
    complete(database.userA, 'lesson-one', 'short'),
    /idempotency key/,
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

test('#81b AC10: completing lessons, every lesson of a stage included, awards no stage progress, access, XP or streak', async () => {
  const user = await newUser();
  for (const key of ['lesson-one', 'lesson-two', 'lesson-four']) {
    assert.equal((await complete(user, key)).outcome, 'ok', key);
  }
  assert.equal(await count('public.stage_progress'), 0);
  for (const table of [
    'public.stage_progress',
    'public.xp_ledger',
    'public.streak_days',
  ])
    assert.equal(await count(table, user), 0, table);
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
  assert.deepEqual(await complete(user, 'lesson-three'), {
    outcome: 'locked',
  });
});

test('#81b AC10: the Part A code paths never reference XP, streak or stage progress', () => {
  const code = (path: string | URL) =>
    readFileSync(path, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '')
      .replace(/--.*$/gm, '');
  for (const path of [
    new URL('./lesson-read.ts', import.meta.url),
    new URL('./lesson-progress.ts', import.meta.url),
    `${migrationsFolder}/0034_lesson_read_ids.sql`,
  ]) {
    const text = code(path);
    for (const name of [
      /xp_private/,
      /streak_private/,
      /recordVerifiedActivity/,
      /stage_progress/,
      /stageProgress/,
      /xp_ledger/,
      /streak_days/,
      /['"]\.\/(xp|streak)(\.js)?['"]/,
    ])
      assert.doesNotMatch(text, name, `${String(path)}: ${name}`);
  }
});

test('#81b AC11: the progress read counts one self-reported lesson after a completion', async () => {
  const user = await newUser();
  const progress = () =>
    asApi(() => createProgressStore(database.db).get(user));
  const before = await progress();
  assert.equal(before.evidence.bySource.selfReport, 0);
  assert.equal(before.completion.full.lessons.completed, 0);

  assert.equal((await complete(user, 'lesson-one')).outcome, 'ok');
  const after = await progress();
  assert.equal(after.evidence.bySource.selfReport, 1);
  assert.equal(after.evidence.byVerification.verified, 0);
  assert.equal(after.evidence.byVerification.unverified, 1);
  assert.equal(after.completion.full.lessons.completed, 1);
  assert.equal(
    after.completion.full.lessons.required,
    before.completion.full.lessons.required,
  );

  // A lesson in an unknown stage counts too; a replay adds nothing.
  assert.equal((await complete(user, 'lesson-four')).outcome, 'ok');
  assert.equal((await complete(user, 'lesson-one')).outcome, 'ok');
  const twice = await progress();
  assert.equal(twice.evidence.bySource.selfReport, 2);
  assert.equal(twice.evidence.byVerification.verified, 0);
  assert.equal(twice.completion.full.lessons.completed, 2);
});

// #187 item 3, review 187c finding 1: the stage check comes before the
// instance check, so a locked lesson answers locked (403) whatever instance
// is sent, and a stale instance on an open lesson still answers lesson_changed.
test('187c: a locked lesson answers locked before the instance is compared', async () => {
  const instanceOf = (itemId: string) =>
    createHash('sha256')
      .update(`elzero-lesson-instance:${itemId}`)
      .digest('hex')
      .slice(0, 32);
  const user = await newUser();
  const key = randomUUID();
  const store = () => createLessonProgressStore(database.db);
  for (const instance of [
    instanceOf(current.items['lesson-three']),
    instanceOf(archived.items['lesson-three']),
    '0'.repeat(32),
  ])
    assert.deepEqual(
      await asApi(() => store().complete(user, 'lesson-three', key, instance)),
      { outcome: 'locked' },
      instance,
    );
  assert.deepEqual(
    await asApi(() =>
      store().complete(
        user,
        'lesson-one',
        key,
        instanceOf(archived.items['lesson-one']),
      ),
    ),
    { outcome: 'lesson_changed' },
  );
  assert.equal(await count('public.lesson_progress', user), 0);
  assert.equal(
    await count('lesson_progress_private.idempotency_keys', user),
    0,
  );
});
