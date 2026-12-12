import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { createContentAdminStore } from './content-admin.js';
import { calculateProgress, createProgressStore } from './progress.js';
import { migrationsFolder } from './migrations.js';
import { createTestDatabase } from './testing.js';

type Fixture = Awaited<ReturnType<typeof createTestDatabase>>;
type Kind = 'lesson' | 'assignment' | 'project' | 'resource';
type Spec = {
  key: string;
  classification: 'main' | 'extra' | null;
  items: [key: string, kind: Kind][];
  quiz?: 'available' | 'absent';
};
type Seeded = {
  version: string;
  stages: Record<string, string>;
  items: Record<string, { id: string; stage: string }>;
};

const fixtures: Fixture[] = [];
after(async () => {
  for (const fixture of fixtures) await fixture.close();
});

async function fresh() {
  const fixture = await createTestDatabase();
  fixtures.push(fixture);
  return fixture;
}

// Seeds one version as a draft, then publishes it and archives older ones.
async function seed(
  { client }: Fixture,
  label: string,
  specs: Spec[],
): Promise<Seeded> {
  const id = async (text: string, params: unknown[]) =>
    (await client.query<{ id: string }>(text, params)).rows[0].id;
  const track =
    (
      await client.query<{ id: string }>(
        "select id from public.tracks where key = 'front-end'",
      )
    ).rows[0]?.id ??
    (await id(
      "insert into public.tracks (key) values ('front-end') returning id",
      [],
    ));
  const version = await id(
    'insert into public.content_versions (track_id, label) values ($1, $2) returning id',
    [track, label],
  );
  const result: Seeded = { version, stages: {}, items: {} };
  let position = 0;
  for (const [index, spec] of specs.entries()) {
    const stage = await id(
      `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
        values ($1, $2, $3, $2) returning id`,
      [version, spec.key, index + 1],
    );
    result.stages[spec.key] = stage;
    if (spec.classification)
      await client.query(
        'insert into public.stage_classifications values ($1, $2, $3)',
        [stage, version, spec.classification],
      );
    if (spec.quiz)
      await client.query(
        `insert into public.official_quiz_availability
          (stage_version_id, content_version_id, state, quiz_url, source_url, source_name, retrieved_on)
          values ($1, $2, $3, $4, 'https://elzero.org/quiz', 'Reference', '2026-11-21')`,
        [
          stage,
          version,
          spec.quiz,
          spec.quiz === 'available' ? 'https://elzero.org/quiz/1' : null,
        ],
      );
    for (const [key, kind] of spec.items)
      result.items[key] = {
        stage,
        id: await id(
          `insert into public.content_items
            (stage_version_id, content_version_id, item_key, kind, position, title_en)
            values ($1, $2, $3, $4, $5, $3) returning id`,
          [stage, version, key, kind, ++position],
        ),
      };
  }
  await client.query(
    `update public.content_versions set status = 'archived'
      where track_id = $1 and status = 'published'`,
    [track],
  );
  await client.query(
    "update public.content_versions set status = 'published' where id = $1",
    [version],
  );
  return result;
}

function complete(
  { client }: Fixture,
  user: string,
  seeded: Seeded,
  key: string,
) {
  const item = seeded.items[key];
  return client.query(
    `insert into public.lesson_progress (user_id, content_version_id, content_item_id,
      stage_version_id, evidence_source, verification_status)
      values ($1, $2, $3, $4, 'self_report', 'unverified')`,
    [user, seeded.version, item.id, item.stage],
  );
}

function submit(
  { client }: Fixture,
  user: string,
  seeded: Seeded,
  key: string,
) {
  const item = seeded.items[key];
  return client.query(
    `insert into public.assignment_submissions (user_id, content_version_id, content_item_id,
      stage_version_id, status, evidence_source, verification_status, github_url)
      values ($1, $2, $3, $4, 'submitted', 'github_url', 'unverified',
        'https://github.com/learner/work')`,
    [user, seeded.version, item.id, item.stage],
  );
}

async function read(fixture: Fixture, user: string) {
  await fixture.client.exec('set session authorization elzero_api');
  try {
    return await createProgressStore(fixture.db).get(user);
  } finally {
    await fixture.client.exec('set session authorization postgres');
  }
}

const mix: Spec[] = [
  {
    key: 'main1',
    classification: 'main',
    quiz: 'available',
    items: [
      ['m1.l1', 'lesson'],
      ['m1.l2', 'lesson'],
      ['m1.l3', 'lesson'],
      ['m1.a1', 'assignment'],
      ['m1.a2', 'assignment'],
    ],
  },
  {
    key: 'main2',
    classification: 'main',
    quiz: 'absent',
    items: [
      ['m2.l1', 'lesson'],
      ['m2.r1', 'resource'],
      ['m2.p1', 'project'],
    ],
  },
  {
    key: 'extra1',
    classification: 'extra',
    items: [
      ['e1.l1', 'lesson'],
      ['e1.l2', 'lesson'],
    ],
  },
];

test('exact denominators count lessons, assignments and available quizzes only', async () => {
  const fixture = await fresh();
  await seed(fixture, 'v1', mix);
  const progress = await read(fixture, fixture.userA);
  assert.deepEqual(progress.version, { label: 'v1' });
  assert.deepEqual(progress.completion.core, {
    completed: 0,
    required: 7,
    percent: 0,
    lessons: { completed: 0, required: 4 },
    assignments: { completed: 0, required: 2 },
    quizzes: { completed: 0, required: 1 },
  });
  assert.equal(progress.completion.full.required, 9);
  assert.equal(progress.completion.full.quizzes.required, 1);
  assert.equal(progress.weighted.weightSource, 'default');
  assert.equal(progress.stageUnlock.total, 3);
  assert.equal(progress.stageUnlock.states.unknown, 3);
  assert.equal(progress.stageUnlock.percent, 0);
});

test('2 of 3 lessons and 1 of 2 assignments in a main stage give Core 50 percent', async () => {
  const fixture = await fresh();
  const seeded = await seed(fixture, 'v1', [mix[0]!]);
  await complete(fixture, fixture.userA, seeded, 'm1.l1');
  await complete(fixture, fixture.userA, seeded, 'm1.l2');
  await submit(fixture, fixture.userA, seeded, 'm1.a1');
  const progress = await read(fixture, fixture.userA);
  assert.deepEqual(progress.completion.core, {
    completed: 3,
    required: 6,
    percent: 50,
    lessons: { completed: 2, required: 3 },
    assignments: { completed: 1, required: 2 },
    quizzes: { completed: 0, required: 1 },
  });
  assert.equal(progress.weighted.core?.percent, 50);
  assert.deepEqual(progress.weighted.core, {
    completedWeight: 3,
    requiredWeight: 6,
    percent: 50,
  });
});

test('Core reaches 100 while Full stays below when only extra items remain', async () => {
  const fixture = await fresh();
  const seeded = await seed(fixture, 'v1', [mix[1]!, mix[2]!]);
  await complete(fixture, fixture.userA, seeded, 'm2.l1');
  await complete(fixture, fixture.userA, seeded, 'e1.l1');
  const progress = await read(fixture, fixture.userA);
  assert.equal(progress.completion.core?.percent, 100);
  assert.equal(progress.weighted.core?.percent, 100);
  assert.equal(progress.completion.full.completed, 2);
  assert.equal(progress.completion.full.required, 3);
  assert.ok((progress.completion.full.percent ?? 100) < 100);
});

test('zero denominators give null percentages, never 0 or 100', async () => {
  const empty = await fresh();
  const none = await read(empty, empty.userA);
  assert.equal(none.version, null);
  assert.equal(none.completion.core, null);
  assert.deepEqual(none.completion.full, {
    completed: 0,
    required: 0,
    percent: null,
    lessons: { completed: 0, required: 0 },
    assignments: { completed: 0, required: 0 },
    quizzes: { completed: 0, required: 0 },
  });
  assert.deepEqual(none.weighted.full, {
    completedWeight: 0,
    requiredWeight: 0,
    percent: null,
  });
  assert.equal(none.stageUnlock.total, 0);
  assert.equal(none.stageUnlock.percent, null);
  assert.equal(none.unclassifiedStageCount, 0);

  const fixture = await fresh();
  await seed(fixture, 'v1', [
    {
      key: 'only-resources',
      classification: 'main',
      quiz: 'absent',
      items: [
        ['r1', 'resource'],
        ['p1', 'project'],
      ],
    },
  ]);
  const progress = await read(fixture, fixture.userA);
  assert.equal(progress.completion.core?.required, 0);
  assert.equal(progress.completion.core?.percent, null);
  assert.equal(progress.completion.full.percent, null);
  assert.equal(progress.weighted.core?.percent, null);
  assert.equal(progress.weighted.full.percent, null);
});

test('an unclassified stage makes Core null and still counts in Full', async () => {
  const fixture = await fresh();
  const seeded = await seed(fixture, 'v1', [
    mix[1]!,
    { key: 'loose', classification: null, items: [['x.l1', 'lesson']] },
  ]);
  await complete(fixture, fixture.userA, seeded, 'x.l1');
  const progress = await read(fixture, fixture.userA);
  assert.equal(progress.completion.core, null);
  assert.equal(progress.weighted.core, null);
  assert.equal(progress.unclassifiedStageCount, 1);
  assert.equal(progress.completion.full.required, 2);
  assert.equal(progress.completion.full.completed, 1);
});

test('repeated submissions complete an assignment once but count as records', async () => {
  const fixture = await fresh();
  const seeded = await seed(fixture, 'v1', [mix[0]!]);
  for (let attempt = 0; attempt < 3; attempt++)
    await submit(fixture, fixture.userA, seeded, 'm1.a1');
  const progress = await read(fixture, fixture.userA);
  assert.equal(progress.completion.full.assignments.completed, 1);
  assert.equal(progress.evidence.bySource.githubUrl, 3);
  assert.equal(progress.evidence.bySource.selfReport, 0);
});

test('completed_alternative stage progress adds no completed items', async () => {
  const fixture = await fresh();
  const seeded = await seed(fixture, 'v1', mix);
  await fixture.client.query(
    `insert into public.stage_progress (user_id, content_version_id, stage_version_id, source, outcome)
      values ($1, $2, $3, 'server', 'completed_alternative')`,
    [fixture.userA, seeded.version, seeded.stages.main1],
  );
  const progress = await read(fixture, fixture.userA);
  assert.equal(progress.completion.full.completed, 0);
  assert.equal(progress.completion.core?.completed, 0);
  assert.equal(progress.stageUnlock.states.completed, 1);
  assert.equal(progress.stageUnlock.unlocked, 1);
  assert.equal(progress.stageUnlock.percent, (1 * 100) / 3);
  const other = await read(fixture, fixture.userB);
  assert.equal(other.stageUnlock.states.completed, 0);
});

test('a reviewed stage without prerequisites is available and counts as unlocked', async () => {
  const fixture = await fresh();
  const { client } = fixture;
  const track = (
    await client.query<{ id: string }>(
      "insert into public.tracks (key) values ('front-end') returning id",
    )
  ).rows[0].id;
  const version = (
    await client.query<{ id: string }>(
      "insert into public.content_versions (track_id, label) values ($1, 'v1') returning id",
      [track],
    )
  ).rows[0].id;
  const stage = (
    await client.query<{ id: string }>(
      `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
        values ($1, 'base', 1, 'base') returning id`,
      [version],
    )
  ).rows[0].id;
  await client.query(
    "insert into public.stage_prerequisite_rules values ($1, $2, 'reviewed')",
    [version, stage],
  );
  await client.query(
    "update public.content_versions set status = 'published' where id = $1",
    [version],
  );
  const progress = await read(fixture, fixture.userA);
  assert.deepEqual(progress.stageUnlock.states, {
    completed: 0,
    available: 1,
    locked: 0,
    unknown: 0,
  });
  assert.equal(progress.stageUnlock.percent, 100);
});

test("one learner's records never change another learner's numbers", async () => {
  const fixture = await fresh();
  const seeded = await seed(fixture, 'v1', mix);
  const before = await read(fixture, fixture.userB);
  await complete(fixture, fixture.userA, seeded, 'm1.l1');
  await submit(fixture, fixture.userA, seeded, 'm1.a1');
  assert.deepEqual(await read(fixture, fixture.userB), before);
  const a = await read(fixture, fixture.userA);
  assert.equal(a.completion.full.completed, 2);
  assert.equal(a.evidence.bySource.selfReport, 1);
  assert.equal(a.evidence.bySource.githubUrl, 1);
});

test('nothing stored is verified, and only a stored verified status counts', async () => {
  const fixture = await fresh();
  const seeded = await seed(fixture, 'v1', mix);
  await complete(fixture, fixture.userA, seeded, 'm1.l1');
  await submit(fixture, fixture.userA, seeded, 'm1.a1');
  const progress = await read(fixture, fixture.userA);
  assert.deepEqual(progress.evidence.byVerification, {
    unverified: 2,
    verified: 0,
  });

  const input = {
    structure: {
      versionId: 'v',
      label: 'v',
      stages: [
        {
          stageId: 's',
          classification: 'main' as const,
          lessons: 2,
          assignments: 0,
          quiz: null,
        },
      ],
    },
    lessonRecords: [
      { stageId: 's', itemId: 'a', verificationStatus: 'verified' },
      { stageId: 's', itemId: 'b', verificationStatus: 'unverified' },
    ],
    submissionRecords: [],
    stageStates: new Map(),
  };
  assert.deepEqual(calculateProgress(input).evidence.byVerification, {
    unverified: 1,
    verified: 1,
  });
});

test('the lean completion read equals the full read, for every learner and with no version', async () => {
  const empty = await fresh();
  const completionOf = async (fixture: Fixture, user: string) => {
    await fixture.client.exec('set session authorization elzero_api');
    try {
      return await createProgressStore(fixture.db).completion(user);
    } finally {
      await fixture.client.exec('set session authorization postgres');
    }
  };
  assert.deepEqual(await completionOf(empty, empty.userA), {
    completion: (await read(empty, empty.userA)).completion,
  });
  const fixture = await fresh();
  const seeded = await seed(fixture, 'v1', mix);
  await complete(fixture, fixture.userA, seeded, 'm1.l1');
  await complete(fixture, fixture.userA, seeded, 'e1.l1');
  await submit(fixture, fixture.userA, seeded, 'm1.a1');
  for (const user of [fixture.userA, fixture.userB])
    assert.deepEqual(await completionOf(fixture, user), {
      completion: (await read(fixture, user)).completion,
    });
  await assert.rejects(
    createProgressStore(fixture.db).completion('not-a-uuid'),
  );
});

test('an invalid learner id is rejected', async () => {
  const fixture = await fresh();
  await assert.rejects(createProgressStore(fixture.db).get('not-a-uuid'));
});

const source = {
  url: 'https://elzero.org/roadmap',
  sourceName: 'Reference',
  retrievedOn: '2026-11-21',
  attributionNote: null,
};
function snapshot(sourceLabel: string, label: string) {
  const course = { courseKey: 'html', position: 1, sourceLabel };
  return {
    label,
    rights: { status: 'unknown', attribution: null, note: null },
    inventory: {
      schemaVersion: 1,
      trackKey: 'front-end',
      roadmap: source,
      snapshot: {
        snapshotOn: '2026-11-21',
        courseCount: 1,
        lessonCount: 1,
        assignmentCount: 0,
      },
      courses: [
        {
          ...course,
          titleEn: 'HTML',
          lessonCount: 1,
          assignmentCount: 0,
          sources: [source],
          assignmentGroups: [],
          items: [
            {
              itemKey: 'html.intro',
              kind: 'lesson',
              position: 1,
              titleAr: null,
              titleEn: 'Introduction',
              sources: [source],
            },
          ],
        },
      ],
    },
    prerequisites: {
      schemaVersion: 1,
      trackKey: 'front-end',
      courses: [course],
      edges: [],
    },
  };
}

// Imports, reviews and publishes a snapshot through the content-admin functions.
async function publishSnapshot(fixture: Fixture, payload: object) {
  const { client, db, userA } = fixture;
  await client.query(
    "select content_admin.set_grant($1, 'editor', true), content_admin.set_grant($1, 'publisher', true)",
    [userA],
  );
  const store = createContentAdminStore(db);
  await client.exec('set session authorization elzero_api');
  try {
    const created = (await store.importSnapshot(userA, payload)) as {
      outcome: string;
      data: { id: string };
    };
    assert.equal(created.outcome, 'ok');
    const detail = (await store.detail(userA, created.data.id)) as {
      data: {
        baseline: { id: string } | null;
        baselineRevision: string | null;
      };
    };
    const baseline = detail.data.baseline?.id ?? null;
    const revision = detail.data.baselineRevision;
    for (const action of ['review', 'publish'] as const) {
      const result = (await store.transition(
        userA,
        created.data.id,
        baseline,
        revision,
        action,
      )) as { outcome: string };
      assert.equal(result.outcome, 'ok');
    }
    return created.data.id;
  } finally {
    await client.exec('set session authorization postgres');
  }
}

const classifications = async (fixture: Fixture) =>
  (
    await fixture.client.query<{
      stage_key: string;
      content_version_id: string;
      classification: string;
    }>(
      `select s.stage_key, c.content_version_id, c.classification
        from public.stage_classifications c
        join public.stage_versions s on s.id = c.stage_version_id`,
    )
  ).rows;

test('project_release writes classifications for a newly published import', async () => {
  const fixture = await fresh();
  const id = await publishSnapshot(fixture, snapshot('extra', 'released'));
  assert.deepEqual(await classifications(fixture), [
    { stage_key: 'html', content_version_id: id, classification: 'extra' },
  ]);
  const progress = await read(fixture, fixture.userA);
  assert.equal(progress.unclassifiedStageCount, 0);
  assert.equal(progress.completion.core?.required, 0);
  assert.equal(progress.completion.full.required, 1);
});

test('a course with another source label is left unclassified', async () => {
  const fixture = await fresh();
  await publishSnapshot(fixture, snapshot('other', 'odd'));
  assert.deepEqual(await classifications(fixture), []);
  assert.equal((await read(fixture, fixture.userA)).completion.core, null);
});

test('the backfill classifies a version published before migration 0013', async () => {
  const previous = await mkdtemp(join(tmpdir(), 'elzero-progress-upgrade-'));
  let fixture: Fixture;
  try {
    await cp(migrationsFolder, previous, { recursive: true });
    const path = join(previous, 'meta', '_journal.json');
    const journal = JSON.parse(await readFile(path, 'utf8'));
    journal.entries = journal.entries.filter(
      (entry: { idx: number }) => entry.idx <= 12,
    );
    await writeFile(path, JSON.stringify(journal));
    fixture = await createTestDatabase(previous);
  } finally {
    await rm(previous, { force: true, recursive: true });
  }
  fixtures.push(fixture);
  const id = await publishSnapshot(fixture, snapshot('main', 'legacy'));
  await migrate(fixture.db, { migrationsFolder });
  assert.deepEqual(await classifications(fixture), [
    { stage_key: 'html', content_version_id: id, classification: 'main' },
  ]);
  const progress = await read(fixture, fixture.userA);
  assert.equal(progress.completion.core?.required, 1);
  assert.equal(progress.unclassifiedStageCount, 0);
});

test('only the API role can run the structure function and no client role reads the table', async () => {
  const fixture = await fresh();
  const { client } = fixture;
  for (const role of ['anon', 'authenticated', 'service_role', 'elzero_api']) {
    const { rows } = await client.query<{
      table: boolean;
      fn: boolean;
      schema: boolean;
    }>(
      `select has_table_privilege($1, 'public.stage_classifications', 'select') as "table",
        has_function_privilege($1, 'progress_read.version_structure()', 'execute') as fn,
        has_schema_privilege($1, 'progress_read', 'usage') as schema`,
      [role],
    );
    assert.equal(rows[0].table, false, `${role} table`);
    assert.equal(rows[0].fn, role === 'elzero_api', `${role} function`);
    assert.equal(rows[0].schema, role === 'elzero_api', `${role} schema`);
    await client.exec(`set session authorization ${role}`);
    try {
      await assert.rejects(
        client.query('select * from public.stage_classifications'),
        /permission denied/,
      );
      if (role !== 'elzero_api')
        await assert.rejects(
          client.query('select progress_read.version_structure()'),
          /permission denied/,
        );
    } finally {
      await client.exec('set session authorization postgres');
    }
  }
});

test('conflicting publications fail instead of choosing a version', async () => {
  const fixture = await fresh();
  await seed(fixture, 'v1', mix);
  const track = (
    await fixture.client.query<{ id: string }>(
      "select id from public.tracks where key = 'front-end'",
    )
  ).rows[0].id;
  const second = (
    await fixture.client.query<{ id: string }>(
      "insert into public.content_versions (track_id, label) values ($1, 'v2') returning id",
      [track],
    )
  ).rows[0].id;
  await fixture.client.query(
    "update public.content_versions set status = 'published' where id = $1",
    [second],
  );
  await assert.rejects(
    read(fixture, fixture.userA),
    (error: Error & { cause?: Error }) =>
      /conflicting publications/.test(error.cause?.message ?? error.message),
  );
});
