import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { createLessonNoteStore, type LessonNoteSave } from './index.js';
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

const roles = ['authenticated', 'anon', 'service_role', 'elzero_api'] as const;
const saveFunction =
  'lesson_notes_private.save_note(uuid, text, text, boolean, integer)';
const tables = ['public.lesson_notes', 'public.lesson_note_revisions'];

// "base" has no prerequisites, "second" requires "base", and "absent" has no
// reviewed rule, so its access is unknown.
const items: Item[] = [
  ['base', 'lesson-one', 'lesson'],
  ['base', 'lesson-two', 'lesson'],
  ['base', 'task', 'assignment'],
  ['second', 'lesson-three', 'lesson'],
  ['absent', 'lesson-four', 'lesson'],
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
  await db.insert(contentItems).values(
    [...items, ...extra].map(([stageKey, itemKey, kind], index) => ({
      contentVersionId: version.id,
      stageVersionId: stage[stageKey],
      itemKey,
      kind,
      position: index + 1,
      titleEn: itemKey,
    })),
  );
  return version.id;
}

const setStatus = (id: string, status: 'published' | 'archived') =>
  database.db
    .update(contentVersions)
    .set({ status })
    .where(eq(contentVersions.id, id));

before(async () => {
  database = await createTestDatabase();
  const [frontEnd, otherTrack] = await database.db
    .insert(tracks)
    .values([{ key: 'front-end' }, { key: 'other' }])
    .returning();
  const archived = await seedVersion(frontEnd.id, 'old', [
    ['base', 'archived-only', 'lesson'],
  ]);
  await setStatus(archived, 'published');
  await setStatus(archived, 'archived');
  const current = await seedVersion(frontEnd.id, 'current');
  await setStatus(current, 'published');
  await seedVersion(frontEnd.id, 'next', [['base', 'draft-only', 'lesson']]);
  const other = await seedVersion(otherTrack.id, 'other', [
    ['base', 'other-only', 'lesson'],
  ]);
  await setStatus(other, 'published');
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
const store = () => createLessonNoteStore(database.db);
const read = (userId: string, key: string) =>
  asApi(() => store().get(userId, key));
const save = (userId: string, key: string, note: LessonNoteSave) =>
  asApi(() => store().save(userId, key, note));

async function newUser() {
  const id = randomUUID();
  await database.client.query('insert into auth.users (id) values ($1)', [id]);
  return id;
}
async function revisions(userId: string, key: string) {
  const { rows } = await database.client.query<{ version: number }>(
    `select version from public.lesson_note_revisions
      where user_id = $1 and lesson_key = $2 order by version`,
    [userId, key],
  );
  return rows.map((row) => row.version);
}
async function stored(userId: string, key: string) {
  const { rows } = await database.client.query<{
    body: string;
    version: number;
    review_later: boolean;
    updated_at: Date;
  }>(
    'select body, version, review_later, updated_at from public.lesson_notes where user_id = $1 and lesson_key = $2',
    [userId, key],
  );
  return rows[0];
}
async function attempt(role: string, statement: string, params: unknown[]) {
  return database.client.transaction(async (tx) => {
    await tx.exec(`set local role ${role}`);
    return tx.query(statement, params);
  });
}

test('a missing note reads as the empty note', async () => {
  const user = await newUser();
  assert.deepEqual(await read(user, 'lesson-one'), {
    outcome: 'ok',
    note: { text: '', version: 0, reviewLater: false, updatedAt: null },
  });
});

test('a first save creates version 1 and a stale base is a conflict that changes nothing', async () => {
  const user = await newUser();
  const first = await save(user, 'lesson-one', {
    text: 'First thoughts',
    reviewLater: false,
    baseVersion: 0,
  });
  assert.equal(first.outcome, 'ok');
  assert.ok(first.outcome === 'ok');
  assert.equal(first.note.text, 'First thoughts');
  assert.equal(first.note.version, 1);
  assert.equal(first.note.reviewLater, false);
  assert.ok(first.note.updatedAt instanceof Date);
  assert.deepEqual(await read(user, 'lesson-one'), first);

  const before = await stored(user, 'lesson-one');
  for (const baseVersion of [0, 2, 7]) {
    const result = await save(user, 'lesson-one', {
      text: 'Overwrite attempt',
      reviewLater: true,
      baseVersion,
    });
    assert.equal(result.outcome, 'conflict', String(baseVersion));
    assert.ok(result.outcome === 'conflict');
    assert.equal(result.note.text, 'First thoughts');
    assert.equal(result.note.version, 1);
    assert.equal(result.note.reviewLater, false);
  }
  assert.deepEqual(await stored(user, 'lesson-one'), before);
  assert.deepEqual(await revisions(user, 'lesson-one'), [1]);

  const next = await save(user, 'lesson-one', {
    text: 'Second thoughts',
    reviewLater: false,
    baseVersion: 1,
  });
  assert.ok(next.outcome === 'ok');
  assert.equal(next.note.version, 2);
});

test('a save with a base above 0 for a missing note is a conflict', async () => {
  const user = await newUser();
  assert.deepEqual(
    await save(user, 'lesson-one', {
      text: 'x',
      reviewLater: false,
      baseVersion: 3,
    }),
    {
      outcome: 'conflict',
      note: { text: '', version: 0, reviewLater: false, updatedAt: null },
    },
  );
  assert.equal(await stored(user, 'lesson-one'), undefined);
});

test('two concurrent saves on the same base give one ok and one conflict', async () => {
  for (const base of [0, 1]) {
    const user = await newUser();
    if (base === 1)
      await save(user, 'lesson-two', {
        text: 'start',
        reviewLater: false,
        baseVersion: 0,
      });
    const results = await Promise.all(
      ['device A', 'device B'].map((text) =>
        save(user, 'lesson-two', {
          text,
          reviewLater: false,
          baseVersion: base,
        }),
      ),
    );
    const outcomes = results.map((result) => result.outcome).sort();
    assert.deepEqual(outcomes, ['conflict', 'ok'], `base ${base}`);
    const winner = results.find((result) => result.outcome === 'ok');
    const loser = results.find((result) => result.outcome === 'conflict');
    assert.ok(winner && 'note' in winner && loser && 'note' in loser);
    assert.deepEqual(loser.note, winner.note);
    assert.equal((await stored(user, 'lesson-two')).body, winner.note.text);
    assert.equal((await stored(user, 'lesson-two')).version, base + 1);
  }
});

test('a flag-only save bumps the version without a revision', async () => {
  const user = await newUser();
  await save(user, 'lesson-one', {
    text: 'Remember this',
    reviewLater: false,
    baseVersion: 0,
  });
  const flagged = await save(user, 'lesson-one', {
    text: 'Remember this',
    reviewLater: true,
    baseVersion: 1,
  });
  assert.ok(flagged.outcome === 'ok');
  assert.equal(flagged.note.version, 2);
  assert.equal(flagged.note.reviewLater, true);
  assert.deepEqual(await revisions(user, 'lesson-one'), [1]);

  // A first save that only sets the flag keeps no revision either.
  const other = await newUser();
  const first = await save(other, 'lesson-one', {
    text: '',
    reviewLater: true,
    baseVersion: 0,
  });
  assert.ok(first.outcome === 'ok');
  assert.equal(first.note.version, 1);
  assert.deepEqual(await revisions(other, 'lesson-one'), []);
});

test('an identical save is a no-op', async () => {
  const user = await newUser();
  const note = { text: 'Same text', reviewLater: true, baseVersion: 0 };
  const first = await save(user, 'lesson-one', note);
  assert.ok(first.outcome === 'ok');
  const before = await stored(user, 'lesson-one');
  const again = await save(user, 'lesson-one', { ...note, baseVersion: 1 });
  assert.deepEqual(again, first);
  assert.deepEqual(await stored(user, 'lesson-one'), before);
  assert.deepEqual(await revisions(user, 'lesson-one'), [1]);

  // Saving the empty note over nothing stores nothing.
  const empty = await save(user, 'lesson-two', {
    text: '',
    reviewLater: false,
    baseVersion: 0,
  });
  assert.deepEqual(empty, {
    outcome: 'ok',
    note: { text: '', version: 0, reviewLater: false, updatedAt: null },
  });
  assert.equal(await stored(user, 'lesson-two'), undefined);
});

test('25 text saves keep exactly the newest 20 revisions', async () => {
  const user = await newUser();
  for (let version = 0; version < 25; version += 1) {
    const result = await save(user, 'lesson-one', {
      text: `Draft ${version + 1}`,
      reviewLater: false,
      baseVersion: version,
    });
    assert.equal(result.outcome, 'ok');
  }
  assert.deepEqual(
    await revisions(user, 'lesson-one'),
    Array.from({ length: 20 }, (_, index) => index + 6),
  );
  await save(user, 'lesson-one', {
    text: 'Draft 25',
    reviewLater: true,
    baseVersion: 25,
  });
  assert.equal((await revisions(user, 'lesson-one')).length, 20);
  // Another learner's revisions are untouched by the trim.
  const other = await newUser();
  await save(other, 'lesson-one', {
    text: 'Mine',
    reviewLater: false,
    baseVersion: 0,
  });
  assert.deepEqual(await revisions(other, 'lesson-one'), [1]);
});

test('a locked stage is refused, and an unknown one is allowed', async () => {
  const user = await newUser();
  const note = { text: 'Locked?', reviewLater: false, baseVersion: 0 };
  assert.deepEqual(await read(user, 'lesson-three'), { outcome: 'locked' });
  assert.deepEqual(await save(user, 'lesson-three', note), {
    outcome: 'locked',
  });
  assert.equal(await stored(user, 'lesson-three'), undefined);
  const unknown = await save(user, 'lesson-four', note);
  assert.equal(unknown.outcome, 'ok');
  assert.equal((await read(user, 'lesson-four')).outcome, 'ok');
});

test('unknown, draft-only, archived, other-track and assignment keys are not found', async () => {
  const user = await newUser();
  const note = { text: 'Nowhere', reviewLater: false, baseVersion: 0 };
  for (const key of [
    'missing-lesson',
    'draft-only',
    'archived-only',
    'other-only',
    'task',
    'Not A Key',
    'x'.repeat(101),
  ]) {
    assert.deepEqual(await read(user, key), { outcome: 'not_found' }, key);
    assert.deepEqual(
      await save(user, key, note),
      { outcome: 'not_found' },
      key,
    );
  }
  const { rows } = await database.client.query(
    'select 1 from public.lesson_notes where user_id = $1',
    [user],
  );
  assert.equal(rows.length, 0);
});

test('invalid learner ids and notes throw before touching the database', async () => {
  await assert.rejects(read('not-a-uuid', 'lesson-one'), /Invalid learner/);
  const user = await newUser();
  for (const note of [
    { text: 'x'.repeat(20001), reviewLater: false, baseVersion: 0 },
    { text: 'a\u0000b', reviewLater: false, baseVersion: 0 },
    { text: 'x', reviewLater: false, baseVersion: -1 },
    { text: 'x', reviewLater: false, baseVersion: 1.5 },
  ]) {
    await assert.rejects(save(user, 'lesson-one', note), /Invalid note/);
  }
  const long = await save(user, 'lesson-one', {
    text: 'x'.repeat(20000),
    reviewLater: false,
    baseVersion: 0,
  });
  assert.equal(long.outcome, 'ok');
});

test('learners select only their own notes and revisions under RLS', async () => {
  const { userA, userB } = database;
  await save(userA, 'lesson-two', {
    text: 'A private',
    reviewLater: true,
    baseVersion: 0,
  });
  const rows = await database.client.transaction(async (tx) => {
    await tx.exec('set local role authenticated');
    await tx.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: userB }),
    ]);
    return {
      notes: (
        await tx.query('select * from public.lesson_notes where user_id = $1', [
          userA,
        ])
      ).rows,
      revisions: (
        await tx.query(
          'select * from public.lesson_note_revisions where user_id = $1',
          [userA],
        )
      ).rows,
    };
  });
  assert.deepEqual(rows, { notes: [], revisions: [] });
  assert.deepEqual(await read(userB, 'lesson-two'), {
    outcome: 'ok',
    note: { text: '', version: 0, reviewLater: false, updatedAt: null },
  });
  const own = await database.client.transaction(async (tx) => {
    await tx.exec('set local role authenticated');
    await tx.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: userA }),
    ]);
    return (
      await tx.query<{ user_id: string }>(
        'select user_id from public.lesson_notes',
      )
    ).rows;
  });
  assert.ok(own.length > 0);
  assert.ok(own.every((row) => row.user_id === userA));
});

test('client roles cannot write the notes tables, and only the API role can run the save function', async () => {
  for (const role of roles) {
    for (const table of tables) {
      for (const privilege of ['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) {
        const { rows } = await database.client.query<{ allowed: boolean }>(
          'select has_table_privilege($1, $2, $3) as allowed',
          [role, table, privilege],
        );
        assert.equal(rows[0].allowed, false, `${role} ${table} ${privilege}`);
      }
    }
    const { rows } = await database.client.query<{
      fn: boolean;
      schema: boolean;
    }>(
      `select has_function_privilege($1, $2, 'EXECUTE') as fn,
        has_schema_privilege($1, 'lesson_notes_private', 'USAGE') as schema`,
      [role, saveFunction],
    );
    assert.equal(rows[0].fn, role === 'elzero_api', role);
    assert.equal(rows[0].schema, role === 'elzero_api', role);
    const user = database.userA;
    const statements: [string, unknown[]][] = [
      [
        "insert into public.lesson_notes (user_id, lesson_key, body, version) values ($1, 'lesson-one', 'x', 1)",
        [user],
      ],
      [
        'update public.lesson_notes set body = $2 where user_id = $1',
        [user, 'x'],
      ],
      ['delete from public.lesson_notes where user_id = $1', [user]],
      [
        "insert into public.lesson_note_revisions (user_id, lesson_key, version, body) values ($1, 'lesson-two', 99, 'x')",
        [user],
      ],
      [
        'update public.lesson_note_revisions set body = $2 where user_id = $1',
        [user, 'x'],
      ],
      ['delete from public.lesson_note_revisions where user_id = $1', [user]],
      ...(role === 'elzero_api'
        ? []
        : [
            [
              "select lesson_notes_private.save_note($1, 'lesson-one', 'x', false, 0)",
              [user],
            ] as [string, unknown[]],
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
});

test('deleting the auth user deletes their notes and revisions', async () => {
  const user = await newUser();
  await save(user, 'lesson-one', {
    text: 'Gone soon',
    reviewLater: false,
    baseVersion: 0,
  });
  await database.client.query('delete from auth.users where id = $1', [user]);
  for (const table of tables) {
    const { rows } = await database.client.query(
      `select 1 from ${table} where user_id = $1`,
      [user],
    );
    assert.equal(rows.length, 0, table);
  }
});
