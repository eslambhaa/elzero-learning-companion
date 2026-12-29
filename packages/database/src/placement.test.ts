import assert from 'node:assert/strict';
import {
  readFile,
  mkdtemp,
  mkdir,
  copyFile,
  writeFile,
  rm,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { and, asc, eq } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { migrationsFolder } from './migrations.js';
import {
  assessmentQuestions,
  assessmentRevisions,
  questionRevisions,
} from './placement-schema.js';
import {
  contentVersions,
  stageProgress,
  stageVersions,
  tracks,
} from './schema.js';
import { createTestDatabase } from './testing.js';

const readJson = async (path: string) =>
  JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));

type Assessment = typeof assessmentRevisions.$inferInsert;
type Question = typeof questionRevisions.$inferInsert;
type Pin = typeof assessmentQuestions.$inferInsert;

const blueprint: Omit<Assessment, 'reviewState'> & {
  reviewStatus: string;
} = await readJson('../../../content/html-placement.blueprint.json');
const questions: Question[] = await readJson(
  '../test/fixtures/html-placement.questions.json',
);
const inventory: {
  trackKey: string;
  snapshot: { snapshotOn: string };
  courses: { courseKey: string; items: { itemKey: string; kind: string }[] }[];
} = await readJson('../../../content/front-end-development.inventory.json');
const [theory, practical] = questions;
// The English text is empty unless a question gives one (migration 0046).
const stored = (question: Question) => ({ promptEn: null, ...question });
const { assessmentKey, revision, skillScope } = blueprint;

const firstAssessment = { assessmentKey, revision, skillScope };
const pins = (assessmentRevision: number, questionRows: Question[]): Pin[] =>
  questionRows.map((question, index) => ({
    assessmentKey,
    assessmentRevision,
    position: index + 1,
    questionKey: question.questionKey,
    questionRevision: question.revision,
  }));

const tables = [
  'assessment_revisions',
  'question_revisions',
  'assessment_questions',
] as const;

function state(code: string) {
  return (error: unknown) => {
    if (!(error instanceof Error)) return false;
    const pgError = error.cause ?? error;
    return (
      pgError instanceof Error && 'code' in pgError && pgError.code === code
    );
  };
}

test('the draft blueprint resolves to B009 and both synthetic questions map to observable skills', () => {
  assert.equal(blueprint.reviewStatus, 'pending-human-review');
  assert.equal(skillScope.inventory.trackKey, inventory.trackKey);
  assert.equal(skillScope.inventory.snapshotOn, inventory.snapshot.snapshotOn);
  assert.equal(skillScope.inventory.courseKey, 'html');
  const course = inventory.courses.find(
    (entry) => entry.courseKey === skillScope.inventory.courseKey,
  );
  assert.ok(course);
  assert.deepEqual(
    new Set(questions.map((question) => question.kind)),
    new Set(['theory', 'practical']),
  );
  const skillKeys = new Set(skillScope.skills.map((skill) => skill.key));
  assert.ok(skillKeys.size > 0);
  assert.equal(skillKeys.size, skillScope.skills.length);
  for (const skill of skillScope.skills) {
    assert.match(skill.key, /^[a-z][a-z0-9-]+$/);
    assert.ok(skill.outcome.trim());
    assert.ok(skill.lessonKeys.length);
    for (const lessonKey of skill.lessonKeys) {
      assert.ok(
        course.items.some(
          (item) => item.itemKey === lessonKey && item.kind === 'lesson',
        ),
        lessonKey,
      );
    }
  }
  for (const question of questions) {
    assert.ok(question.prompt.trim());
    assert.ok(question.skillKeys.length);
    assert.ok(question.skillKeys.every((key) => skillKeys.has(key)));
    if (question.kind === 'theory') {
      assert.ok(question.expectedAnswer?.trim());
      assert.equal(question.rubric, null);
    } else {
      assert.equal(question.expectedAnswer, null);
      assert.ok(question.rubric?.length);
      assert.equal(
        new Set(question.rubric.map((criterion) => criterion.key)).size,
        question.rubric.length,
      );
      assert.ok(
        question.rubric.every(
          (criterion) => criterion.key.trim() && criterion.observation.trim(),
        ),
      );
    }
  }
});

let database: Awaited<ReturnType<typeof createTestDatabase>>;

before(async () => {
  const folder = await mkdtemp(join(tmpdir(), 'elzero-placement-'));
  try {
    const meta = join(folder, 'meta');
    await mkdir(meta);
    const journal = JSON.parse(
      await readFile(join(migrationsFolder, 'meta/_journal.json'), 'utf8'),
    );
    const entries = journal.entries.filter(
      (entry: { idx: number }) => entry.idx <= 5,
    );
    await writeFile(
      join(meta, '_journal.json'),
      JSON.stringify({ ...journal, entries }),
    );
    for (const entry of entries) {
      const file = `${entry.tag}.sql`;
      await copyFile(join(migrationsFolder, file), join(folder, file));
    }
    database = await createTestDatabase(folder);
  } finally {
    await rm(folder, { force: true, recursive: true });
  }
});
after(async () => database?.close());

async function readAssessment(number: number) {
  const { db } = database;
  const [assessment] = await db
    .select()
    .from(assessmentRevisions)
    .where(
      and(
        eq(assessmentRevisions.assessmentKey, assessmentKey),
        eq(assessmentRevisions.revision, number),
      ),
    );
  const members = await db
    .select({ pin: assessmentQuestions, question: questionRevisions })
    .from(assessmentQuestions)
    .innerJoin(
      questionRevisions,
      and(
        eq(questionRevisions.questionKey, assessmentQuestions.questionKey),
        eq(questionRevisions.revision, assessmentQuestions.questionRevision),
      ),
    )
    .where(
      and(
        eq(assessmentQuestions.assessmentKey, assessmentKey),
        eq(assessmentQuestions.assessmentRevision, number),
      ),
    )
    .orderBy(asc(assessmentQuestions.position));
  return { assessment, members };
}

async function review(number: number) {
  return database.db
    .update(assessmentRevisions)
    .set({ reviewState: 'reviewed' })
    .where(
      and(
        eq(assessmentRevisions.assessmentKey, assessmentKey),
        eq(assessmentRevisions.revision, number),
      ),
    );
}

test('0006 extends populated 0005 without rewriting registry or progress or seeding the bank', async () => {
  const { db, client, userA } = database;
  const [track] = await db
    .insert(tracks)
    .values({ key: 'front-end' })
    .returning();
  const [version] = await db
    .insert(contentVersions)
    .values({
      trackId: track.id,
      label: 'existing',
    })
    .returning();
  const [stage] = await db
    .insert(stageVersions)
    .values({
      contentVersionId: version.id,
      stageKey: 'html',
      position: 1,
      titleEn: 'HTML',
    })
    .returning();
  await db
    .update(contentVersions)
    .set({ status: 'published' })
    .where(eq(contentVersions.id, version.id));
  await db.insert(stageProgress).values({
    userId: userA,
    contentVersionId: version.id,
    stageVersionId: stage.id,
    source: 'server',
    outcome: 'completed_learning',
  });

  const currentRows = () =>
    Promise.all([
      db.select().from(tracks),
      db.select().from(contentVersions),
      db.select().from(stageVersions),
      db.select().from(stageProgress),
    ]);
  const existing = await currentRows();

  // Model broad provider defaults before creating the new schema.
  await client.exec(`
    alter default privileges grant all on schemas to anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on tables to public, anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on functions to anon, authenticated, elzero_api, service_role;
  `);
  await migrate(db, { migrationsFolder });
  assert.deepEqual(await currentRows(), existing);
  for (const table of tables) {
    assert.deepEqual(
      (await client.query(`select * from placement_private.${table}`)).rows,
      [],
    );
  }
});

test('drafts pin exact question revisions and reject duplicates, dangling references and invalid grading data', async () => {
  const { db } = database;
  await assert.rejects(
    db
      .insert(assessmentRevisions)
      .values({ ...firstAssessment, reviewState: 'reviewed' }),
    state('55000'),
  );
  await db.insert(assessmentRevisions).values(firstAssessment);
  await assert.rejects(review(1), state('55000'));
  await db.insert(questionRevisions).values(questions);
  await db.insert(assessmentQuestions).values(pins(1, questions));
  assert.deepEqual(await readAssessment(1), {
    assessment: { ...firstAssessment, reviewState: 'draft' },
    members: pins(1, questions).map((pin, index) => ({
      pin,
      question: stored(questions[index]!),
    })),
  });

  const [first] = pins(1, questions);
  const unpinnedKey = 'unpinned-question';
  await db
    .insert(questionRevisions)
    .values({ ...theory, questionKey: unpinnedKey });
  await assert.rejects(
    db.insert(assessmentRevisions).values(firstAssessment),
    state('23505'),
  );
  await assert.rejects(
    db.insert(questionRevisions).values(theory),
    state('23505'),
  );
  await assert.rejects(
    db
      .insert(assessmentQuestions)
      .values({ ...first, questionKey: unpinnedKey }),
    state('23505'),
  );
  await assert.rejects(
    db.insert(assessmentQuestions).values({ ...first, position: 3 }),
    state('23505'),
  );
  await assert.rejects(
    db.insert(assessmentQuestions).values({ ...first, assessmentRevision: 99 }),
    state('23503'),
  );
  await assert.rejects(
    db.insert(assessmentQuestions).values({
      ...first,
      position: 3,
      questionKey: unpinnedKey,
      questionRevision: 99,
    }),
    state('23503'),
  );
  await assert.rejects(
    db.insert(questionRevisions).values({
      ...theory,
      revision: 2,
      expectedAnswer: null,
    }),
    state('23514'),
  );
  await assert.rejects(
    db.insert(questionRevisions).values({
      ...practical,
      revision: 2,
      rubric: [],
    }),
    state('23514'),
  );
});

test('review freezes the scope, ordered membership and referenced questions and rubric', async () => {
  const { db, client } = database;
  await review(1);
  const first = await readAssessment(1);
  assert.equal(first.assessment.reviewState, 'reviewed');

  const revisedQuestions: Question[] = [
    {
      ...theory,
      revision: 2,
      prompt: 'Which heading represents the top-level title?',
      expectedAnswer: 'Use h1 for the page title.',
    },
    {
      ...practical,
      revision: 2,
      prompt:
        'Put a form in the main landmark with two visibly labelled email fields.',
      rubric: [
        practical.rubric![0],
        {
          key: 'label-two-fields',
          observation:
            'The form contains two email inputs, each associated with its own label.',
        },
      ],
    },
  ];
  const revisedScope = {
    ...skillScope,
    skills: skillScope.skills.map((skill) => ({
      ...skill,
      outcome: `Revised outcome. ${skill.outcome}`,
    })),
  };
  await db
    .insert(assessmentRevisions)
    .values({ assessmentKey, revision: 2, skillScope: revisedScope });
  await db.insert(questionRevisions).values(revisedQuestions);
  const revisedOrder = [...revisedQuestions].reverse();
  await db.insert(assessmentQuestions).values(pins(2, revisedOrder));
  await review(2);
  const next = await readAssessment(2);
  assert.deepEqual(next.assessment, {
    assessmentKey,
    revision: 2,
    skillScope: revisedScope,
    reviewState: 'reviewed',
  });
  assert.deepEqual(
    next.members,
    pins(2, revisedOrder).map((pin, index) => ({
      pin,
      question: stored(revisedOrder[index]!),
    })),
  );

  for (const sql of [
    "update assessment_revisions set review_state = 'draft' where revision = 1",
    "update assessment_revisions set skill_scope = '{}' where revision = 1",
    'delete from assessment_revisions where revision = 1',
    "update question_revisions set prompt = 'replacement' where revision = 1",
    "update question_revisions set expected_answer = 'replacement' where revision = 1 and kind = 'theory'",
    "update question_revisions set rubric = '[{}]' where revision = 1 and kind = 'practical'",
    'delete from question_revisions where revision = 1',
    'delete from assessment_questions where assessment_revision = 1',
    'update assessment_questions set question_revision = 2 where assessment_revision = 1',
  ]) {
    const statement = sql.replace(
      /\b(assessment_revisions|question_revisions|assessment_questions)\b/,
      'placement_private.$1',
    );
    await assert.rejects(client.query(statement), state('55000'), sql);
  }
  await db
    .insert(questionRevisions)
    .values({ ...theory, questionKey: 'extra-question' });
  await assert.rejects(
    db.insert(assessmentQuestions).values({
      ...pins(1, questions)[0],
      position: 3,
      questionKey: 'extra-question',
    }),
    state('55000'),
  );
  await assert.rejects(
    client.query('truncate placement_private.assessment_questions'),
    state('55000'),
  );
  assert.deepEqual(await readAssessment(1), first);
  assert.deepEqual(first.assessment.skillScope, skillScope);
  assert.deepEqual(
    first.members,
    pins(1, questions).map((pin, index) => ({
      pin,
      question: stored(questions[index]!),
    })),
  );
});

test('forced RLS and effective bank ACLs exclude all client and provider roles', async () => {
  const { client, userA } = database;
  const { rows: relations } = await client.query(
    `select c.relname, c.relrowsecurity, c.relforcerowsecurity
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'placement_private' and c.relkind = 'r' order by c.relname`,
  );
  assert.deepEqual(
    relations,
    [...tables].sort().map((table) => ({
      relname: table,
      relrowsecurity: true,
      relforcerowsecurity: true,
    })),
  );
  const { rows: policies } = await client.query(
    `select tablename, roles = array[current_user] as owner_only
     from pg_policies where schemaname = 'placement_private' order by tablename`,
  );
  assert.deepEqual(
    policies,
    [...tables].sort().map((table) => ({
      tablename: table,
      owner_only: true,
    })),
  );
  const { rows: providerRole } = await client.query(
    "select rolbypassrls from pg_roles where rolname = 'service_role'",
  );
  assert.deepEqual(providerRole, [{ rolbypassrls: true }]);

  for (const role of ['anon', 'authenticated', 'elzero_api', 'service_role']) {
    const { rows } = await client.query(
      `select
        has_schema_privilege($1, 'placement_private', 'USAGE,CREATE') as schema_access,
        exists (
          select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'placement_private' and c.relkind = 'r'
          and (has_table_privilege($1, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
            or has_any_column_privilege($1, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES'))
        ) as table_access,
        exists (
          select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'placement_private' and has_function_privilege($1, p.oid, 'EXECUTE')
        ) as function_access`,
      [role],
    );
    assert.deepEqual(
      rows,
      [{ schema_access: false, table_access: false, function_access: false }],
      role,
    );
  }

  const { rows: publicGrants } = await client.query(
    `with private_acls as (
      select nspacl as acl from pg_namespace where nspname = 'placement_private'
      union all
      select relacl from pg_class where relnamespace = 'placement_private'::regnamespace and relkind = 'r'
      union all
      select proacl from pg_proc where pronamespace = 'placement_private'::regnamespace
    )
    select 1 from private_acls cross join lateral aclexplode(acl) where grantee = 0`,
  );
  assert.deepEqual(publicGrants, []);

  const modes = [
    { role: 'anon' },
    { role: 'authenticated' },
    { role: 'authenticated', sub: userA },
    { role: 'elzero_api' },
    { role: 'elzero_api', sub: userA, switchRole: true },
    { role: 'service_role' },
  ];
  for (const { role, sub, switchRole } of modes) {
    await client.exec(`set session authorization ${role}`);
    try {
      for (const table of tables) {
        for (const statement of [
          `select * from placement_private.${table}`,
          `insert into placement_private.${table} default values`,
          `delete from placement_private.${table}`,
        ]) {
          await assert.rejects(
            client.transaction(async (tx) => {
              if (switchRole) await tx.exec('set local role authenticated');
              if (sub) {
                await tx.query(
                  "select set_config('request.jwt.claims', $1, true)",
                  [JSON.stringify({ sub, role: 'authenticated' })],
                );
                assert.deepEqual(
                  (await tx.query('select auth.uid() as id')).rows,
                  [{ id: sub }],
                );
              }
              await tx.query(statement);
            }),
            state('42501'),
            `${role}: ${statement}`,
          );
        }
      }
    } finally {
      await client.exec('set session authorization postgres');
    }
  }
});
