import { randomUUID } from 'node:crypto';
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Transaction } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { createStageAccessStore } from './index.js';
import { migrationsFolder } from './migrations.js';
import {
  contentVersions,
  stageVersions,
  stageProgress,
  stagePrerequisiteRules,
  stagePrerequisites,
  tracks,
} from './schema.js';
import { createTestDatabase } from './testing.js';

type Fixture = Awaited<ReturnType<typeof createTestDatabase>>;
type Progress = typeof stageProgress.$inferInsert;
let database: Fixture;
let first: Awaited<ReturnType<typeof seedVersion>>;
let next: typeof first;

async function seedVersion(
  db: Fixture['db'],
  trackId: string,
  label: string,
  keys: string[],
) {
  const [version] = await db
    .insert(contentVersions)
    .values({ trackId, label })
    .returning();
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
  return {
    version: version.id,
    stages: Object.fromEntries(
      stages.map((stage) => [stage.stageKey, stage.id]),
    ),
  };
}

function setStatus(contentVersionId: string, status: 'published' | 'archived') {
  return database.db
    .update(contentVersions)
    .set({ status })
    .where(eq(contentVersions.id, contentVersionId));
}

function progress(
  userId: string,
  version: typeof first,
  key: string,
): Progress {
  return {
    userId,
    contentVersionId: version.version,
    stageVersionId: version.stages[key],
    source: 'server',
    outcome: 'completed_learning',
  };
}

before(async () => {
  database = await createTestDatabase();
  const [track] = await database.db
    .insert(tracks)
    .values({ key: 'stage-access' })
    .returning();
  first = await seedVersion(database.db, track.id, 'one', [
    'base',
    'second',
    'target',
    'absent',
    'pending',
    'needs-pending',
    'cycle-a',
    'cycle-b',
    'needs-cycle',
  ]);
  next = await seedVersion(database.db, track.id, 'two', [
    'base',
    'second',
    'target',
  ]);

  for (const { version, stages } of [first, next]) {
    await database.db.insert(stagePrerequisiteRules).values(
      Object.entries(stages)
        .filter(([key]) => key !== 'absent')
        .map(([key, id]): typeof stagePrerequisiteRules.$inferInsert => ({
          contentVersionId: version,
          stageVersionId: id,
          reviewState: key === 'pending' ? 'pending' : 'reviewed',
        })),
    );
    const edges = [
      ['target', 'base'],
      ['target', 'second'],
      ['second', 'base'],
      ...(version === first.version
        ? [
            ['pending', 'base'],
            ['needs-pending', 'pending'],
            ['cycle-a', 'cycle-b'],
            ['cycle-b', 'cycle-a'],
            ['needs-cycle', 'cycle-a'],
          ]
        : []),
    ];
    await database.db.insert(stagePrerequisites).values(
      edges.map(([stage, prerequisite]) => ({
        contentVersionId: version,
        stageVersionId: stages[stage],
        prerequisiteStageVersionId: stages[prerequisite],
      })),
    );
  }
  await setStatus(first.version, 'published');
  await database.db
    .insert(stageProgress)
    .values([
      progress(database.userB, first, 'base'),
      progress(database.userA, first, 'absent'),
      progress(database.userA, first, 'cycle-a'),
      progress(database.userA, first, 'cycle-b'),
      progress(database.userA, next, 'base'),
    ]);
});
after(async () => database.close());

async function asRole<T>(
  role: 'elzero_api' | 'anon' | 'authenticated' | 'service_role',
  userId: string | null,
  query: (tx: Transaction) => Promise<T>,
) {
  return database.client.transaction(async (tx) => {
    await tx.exec(`set local role ${role}`);
    if (userId) {
      await tx.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: userId }),
      ]);
    }
    return query(tx);
  });
}

async function decide(userId: string, version: typeof first, key: string) {
  await database.client.exec('set session authorization elzero_api');
  try {
    return await createStageAccessStore(database.db).get(
      userId,
      version.version,
      version.stages[key],
    );
  } finally {
    // Reset to the fixture owner explicitly because PGlite retains the session role.
    await database.client.exec('set session authorization postgres');
  }
}

function hasSqlState(code: string) {
  return (error: unknown) =>
    error instanceof Error &&
    error.cause instanceof Error &&
    'code' in error.cause &&
    error.cause.code === code;
}

test('progress and rule keys reject duplicates and stage IDs from another version', async () => {
  const existing = progress(database.userA, first, 'absent');
  await assert.rejects(
    database.db.insert(stageProgress).values(existing),
    hasSqlState('23505'),
  );
  await assert.rejects(
    database.db
      .insert(stageProgress)
      .values({ ...existing, contentVersionId: next.version }),
    hasSqlState('23503'),
  );
  await assert.rejects(
    database.db.insert(stagePrerequisiteRules).values({
      contentVersionId: next.version,
      stageVersionId: first.stages.base,
      reviewState: 'reviewed',
    }),
    hasSqlState('23503'),
  );
  const edge = {
    contentVersionId: next.version,
    stageVersionId: next.stages.target,
    prerequisiteStageVersionId: next.stages.base,
  };
  await assert.rejects(
    database.db.insert(stagePrerequisites).values(edge),
    hasSqlState('23505'),
  );
  for (const id of [first.stages.base, randomUUID()]) {
    await assert.rejects(
      database.db
        .insert(stagePrerequisites)
        .values({ ...edge, prerequisiteStageVersionId: id }),
      hasSqlState('23503'),
    );
  }
  await assert.rejects(
    database.db
      .insert(stagePrerequisites)
      .values({ ...edge, stageVersionId: first.stages.target }),
    hasSqlState('23503'),
  );
  await assert.rejects(
    database.db
      .delete(stageVersions)
      .where(eq(stageVersions.id, next.stages.second)),
    hasSqlState('23503'),
  );
});

test('published prerequisite manifests and edges are immutable along the content mutation path', async () => {
  const { version, stages } = first;
  const { client } = database;
  const statements = [
    [
      "insert into stage_prerequisite_rules values ($1, $2, 'reviewed')",
      [version, stages.absent],
    ],
    [
      "update stage_prerequisite_rules set review_state='pending' where stage_version_id=$1",
      [stages.base],
    ],
    [
      'delete from stage_prerequisite_rules where stage_version_id=$1',
      [stages.base],
    ],
    [
      'insert into stage_prerequisites values ($1, $2, $3)',
      [version, stages.base, stages.second],
    ],
    [
      'update stage_prerequisites set prerequisite_stage_version_id=$1 where stage_version_id=$2',
      [stages.absent, stages.target],
    ],
    [
      'delete from stage_prerequisites where stage_version_id=$1',
      [stages.target],
    ],
  ] as const;
  for (const [statement, params] of statements) {
    await assert.rejects(
      client.query(statement, [...params]),
      /published content is immutable/,
    );
  }
});

test('actual database roles isolate private progress and published rules and deny writes', async () => {
  const { userA, userB } = database;
  const { rows: forcedPolicies } = await database.client.query<{
    relname: string;
  }>(
    `select relname from pg_class
     where relnamespace = 'public'::regnamespace and relrowsecurity and relforcerowsecurity
       and relname in ('stage_progress', 'stage_prerequisite_rules', 'stage_prerequisites')
     order by relname`,
  );
  assert.deepEqual(
    forcedPolicies.map((row) => row.relname),
    ['stage_prerequisite_rules', 'stage_prerequisites', 'stage_progress'],
  );
  for (const user of [userA, userB]) {
    const { rows } = await asRole('authenticated', user, (tx) =>
      tx.query('select distinct user_id from stage_progress'),
    );
    assert.deepEqual(rows, [{ user_id: user }]);
    const { rows: rules } = await asRole('authenticated', user, (tx) =>
      tx.query<{ content_version_id: string; stage_version_id: string }>(
        'select content_version_id, stage_version_id from stage_prerequisite_rules',
      ),
    );
    assert.equal(rules.length, 7);
    assert.ok(
      rules.every(
        (row) =>
          row.content_version_id === first.version &&
          row.stage_version_id !== first.stages.pending,
      ),
    );
    const { rows: edges } = await asRole('authenticated', user, (tx) =>
      tx.query<{ content_version_id: string; stage_version_id: string }>(
        'select content_version_id, stage_version_id from stage_prerequisites',
      ),
    );
    assert.equal(edges.length, 7);
    assert.ok(
      edges.every(
        (row) =>
          row.content_version_id === first.version &&
          row.stage_version_id !== first.stages.pending,
      ),
    );
  }
  const { rows } = await asRole('authenticated', null, (tx) =>
    tx.query('select user_id from stage_progress'),
  );
  assert.deepEqual(rows, []);
  for (const role of ['anon', 'elzero_api', 'service_role'] as const) {
    for (const table of [
      'stage_progress',
      'stage_prerequisite_rules',
      'stage_prerequisites',
    ]) {
      await assert.rejects(
        asRole(role, userA, (tx) =>
          tx.query(`select content_version_id from ${table}`),
        ),
        /permission denied/,
      );
    }
  }
  for (const role of [
    'anon',
    'authenticated',
    'elzero_api',
    'service_role',
  ] as const) {
    for (const statement of [
      "insert into stage_progress values ($1, $2, $3, 'server', 'completed_learning')",
      "update stage_progress set outcome='completed_learning' where user_id=$1 and content_version_id=$2 and stage_version_id=$3",
      'delete from stage_progress where user_id=$1 and content_version_id=$2 and stage_version_id=$3',
    ]) {
      await assert.rejects(
        asRole(role, userA, (tx) =>
          tx.query(statement, [userA, first.version, first.stages.base]),
        ),
        /permission denied/,
      );
    }
    for (const [statement, params] of [
      [
        "insert into stage_prerequisite_rules values ($1, $2, 'reviewed')",
        [next.version, next.stages.base],
      ],
      [
        "update stage_prerequisite_rules set review_state='reviewed' where content_version_id=$1",
        [next.version],
      ],
      [
        'delete from stage_prerequisite_rules where content_version_id=$1',
        [next.version],
      ],
      [
        'insert into stage_prerequisites values ($1, $2, $3)',
        [next.version, next.stages.base, next.stages.second],
      ],
      [
        'update stage_prerequisites set prerequisite_stage_version_id=$2 where content_version_id=$1',
        [next.version, next.stages.second],
      ],
      [
        'delete from stage_prerequisites where content_version_id=$1',
        [next.version],
      ],
    ] as const) {
      await assert.rejects(
        asRole(role, userA, (tx) => tx.query(statement, [...params])),
        /permission denied/,
      );
    }
  }
});

test('only valid reviewed rules for the exact published version produce a known decision', async () => {
  assert.equal(await decide('', first, 'base'), 'unknown');
  assert.equal(await decide(database.userA, first, 'base'), 'available');
  // The absent stage follows reviewed stages in the display order and has
  // progress of its own, but there is no persisted rule from reviewed content.
  for (const key of [
    'absent',
    'pending',
    'needs-pending',
    'cycle-a',
    'needs-cycle',
  ]) {
    assert.equal(await decide(database.userA, first, key), 'unknown', key);
  }
  assert.equal(await decide(database.userA, next, 'base'), 'unknown');
  assert.equal(await decide(database.userA, next, 'target'), 'unknown');
  const missing = { version: randomUUID(), stages: first.stages };
  assert.equal(await decide(database.userA, missing, 'base'), 'unknown');
  assert.equal(await decide(database.userA, first, 'invalid-id'), 'unknown');
  assert.equal(
    await decide(database.userA, { ...first, stages: next.stages }, 'base'),
    'unknown',
  );
});

test('pending inventory and completion of earlier stages do not infer a React rule', async () => {
  const audit = JSON.parse(
    await readFile(
      new URL(
        '../../../content/front-end-development.prerequisites.json',
        import.meta.url,
      ),
      'utf8',
    ),
  ) as {
    trackKey: string;
    courses: { courseKey: string; position: number }[];
    edges: { courseKey: string; status: string }[];
  };
  const pending = audit.edges.filter(
    ({ courseKey, status }) => courseKey === 'reactjs' && status === 'pending',
  );
  assert.ok(pending.length > 0);
  const { db, userA } = database;
  const [track] = await db
    .insert(tracks)
    .values({ key: audit.trackKey })
    .returning();
  const courseKeys = audit.courses
    .sort((a, b) => a.position - b.position)
    .map((course) => course.courseKey);
  const version = await seedVersion(db, track.id, 'audit-fixture', courseKeys);
  await setStatus(version.version, 'published');
  await db
    .insert(stageProgress)
    .values(
      courseKeys
        .slice(0, courseKeys.indexOf('reactjs'))
        .map((key) => progress(userA, version, key)),
    );
  assert.equal(await decide(userA, version, 'reactjs'), 'unknown');
});

test('only qualifying outcomes for every exact direct prerequisite unlock the target', async () => {
  const { userA, userB, db } = database;
  assert.equal(await decide(userA, first, 'target'), 'locked');
  assert.equal(await decide(userB, first, 'target'), 'locked');

  const base = progress(userA, first, 'base');
  for (const [source, outcome] of [
    ['self_report', 'completed_learning'],
    ['external_unverified', 'completed_learning'],
    ['server', 'pending'],
    ['server', 'incomplete'],
    ['server', 'completed_learning'],
  ] as const) {
    await db
      .insert(stageProgress)
      .values({ ...base, source, outcome })
      .onConflictDoUpdate({
        target: [
          stageProgress.userId,
          stageProgress.contentVersionId,
          stageProgress.stageVersionId,
        ],
        set: { source, outcome },
      });
    assert.equal(
      await decide(userA, first, 'second'),
      outcome === 'completed_learning' && source === 'server'
        ? 'available'
        : 'locked',
    );
    assert.equal(await decide(userA, first, 'target'), 'locked');
  }
  await db.insert(stageProgress).values({
    ...progress(userA, first, 'second'),
    outcome: 'completed_alternative',
  });
  assert.equal(await decide(userA, first, 'target'), 'available');
  assert.equal(await decide(userB, first, 'target'), 'locked');
});

// A placement pass as record_result leaves it (0019): a finalized attempt of
// the stage and one unlock row, written by the owner.
async function placementPass(userId: string, stageKey: string) {
  const key = `placement-${stageKey}`;
  await database.client.query(
    `insert into placement_private.assessment_revisions (assessment_key, revision, skill_scope)
     values ($1, 1, jsonb_build_object(
       'inventory', jsonb_build_object('trackKey', 'front-end', 'courseKey', $2::text),
       'skills', jsonb_build_array('x')))
     on conflict do nothing`,
    [key, stageKey],
  );
  const { rows } = await database.client.query<{ id: string }>(
    `insert into public.placement_attempts
       (user_id, assessment_key, assessment_revision, config_version, theory_score, submitted_at)
     values ($1, $2, 1, 1, 90, now()) returning id`,
    [userId, key],
  );
  await database.client.query(
    `insert into public.placement_results (attempt_id, user_id, verdict, theory_score,
       practical_score, overall_score, config_version, source)
     values ($1, $2, 'pass', 90, 90, 90, 1, 'manual_review')`,
    [rows[0].id, userId],
  );
  await database.client.query(
    `insert into public.placement_unlocks
       (user_id, stage_key, attempt_id, assessment_revision, config_version)
     values ($1, $2, $3, 1, 1)`,
    [userId, stageKey, rows[0].id],
  );
}

test('a placement pass stands in for its stage as a prerequisite and opens the stage itself, for that learner only (AC-09)', async () => {
  const learner = randomUUID();
  const other = randomUUID();
  for (const id of [learner, other])
    await database.client.query('insert into auth.users (id) values ($1)', [
      id,
    ]);
  assert.equal(await decide(learner, first, 'second'), 'locked');
  assert.equal(await decide(learner, first, 'target'), 'locked');

  // The next stage opens; a stage that needs one more prerequisite does not.
  await placementPass(learner, 'base');
  assert.equal(await decide(learner, first, 'second'), 'available');
  assert.equal(await decide(learner, first, 'target'), 'locked');

  // A pass and a completed stage satisfy a rule together.
  await database.db
    .insert(stageProgress)
    .values(progress(learner, first, 'second'));
  assert.equal(await decide(learner, first, 'target'), 'available');

  // Passing a locked stage's own test opens that stage.
  await placementPass(other, 'target');
  assert.equal(await decide(other, first, 'target'), 'available');
  assert.equal(await decide(other, first, 'second'), 'locked');

  // A pass never turns an unreviewed or invalid rule into a decision.
  await placementPass(other, 'cycle-a');
  await placementPass(other, 'pending');
  for (const key of ['cycle-a', 'cycle-b', 'pending', 'needs-pending'])
    assert.equal(await decide(other, first, key), 'unknown', key);

  // Nothing is recorded as completed for a passed stage.
  const { rows } = await database.client.query(
    'select 1 from stage_progress where user_id = $1',
    [other],
  );
  assert.deepEqual(rows, []);
});

test('decision storage failures are controlled and grant no access', async () => {
  await database.client.exec(
    'revoke select (outcome) on stage_progress from authenticated',
  );
  try {
    await assert.rejects(decide(database.userA, first, 'target'), {
      message: 'Stage access storage is unavailable.',
    });
  } finally {
    await database.client.exec(
      'grant select (outcome) on stage_progress to authenticated',
    );
  }
});

test('repeated evaluation and switching versions preserve historical progress', async () => {
  const { userB, db } = database;
  await db.insert(stageProgress).values(progress(userB, first, 'second'));
  const getProgress = () =>
    db
      .select()
      .from(stageProgress)
      .orderBy(
        stageProgress.userId,
        stageProgress.contentVersionId,
        stageProgress.stageVersionId,
      );
  const before = await getProgress();
  assert.equal(await decide(userB, first, 'target'), 'available');
  assert.equal(await decide(userB, first, 'target'), 'available');
  await setStatus(first.version, 'archived');
  await setStatus(next.version, 'published');
  assert.equal(await decide(userB, first, 'target'), 'unknown');
  assert.equal(await decide(userB, next, 'target'), 'locked');
  assert.equal(await decide(userB, next, 'base'), 'available');
  assert.deepEqual(await getProgress(), before);
});

test('the additive migration preserves existing tracked versions and adds no facts or progress', async () => {
  const previous = await mkdtemp(join(tmpdir(), 'elzero-stage-access-'));
  try {
    const journalPath = join('meta', '_journal.json');
    const journal = JSON.parse(
      await readFile(join(migrationsFolder, journalPath), 'utf8'),
    ) as {
      entries: { idx: number; tag: string }[];
    };
    journal.entries = journal.entries.filter(({ idx }) => idx < 5);
    await mkdir(join(previous, 'meta'));
    await writeFile(join(previous, journalPath), JSON.stringify(journal));
    await Promise.all(
      journal.entries.map(({ tag }) =>
        copyFile(
          join(migrationsFolder, `${tag}.sql`),
          join(previous, `${tag}.sql`),
        ),
      ),
    );
    const fixture = await createTestDatabase(previous);
    try {
      const { db } = fixture;
      const [track] = await db
        .insert(tracks)
        .values({ key: 'existing' })
        .returning();
      const published = await seedVersion(db, track.id, 'published', ['intro']);
      await seedVersion(db, track.id, 'draft', ['intro']);
      await db
        .update(contentVersions)
        .set({ status: 'published' })
        .where(eq(contentVersions.id, published.version));

      const snapshot = async () => ({
        tracks: await db.select().from(tracks),
        versions: await db
          .select()
          .from(contentVersions)
          .orderBy(contentVersions.label),
        stages: await db
          .select()
          .from(stageVersions)
          .orderBy(stageVersions.contentVersionId),
      });
      const old = await snapshot();
      await migrate(db, { migrationsFolder });
      assert.deepEqual(await snapshot(), old);
      assert.deepEqual(await db.select().from(stageProgress), []);
      assert.deepEqual(await db.select().from(stagePrerequisiteRules), []);
      assert.deepEqual(await db.select().from(stagePrerequisites), []);
    } finally {
      await fixture.close();
    }
  } finally {
    await rm(previous, { recursive: true, force: true });
  }
});
