import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { createCodeDraftStore, type CodeDraftSave } from './index.js';
import {
  contentItems,
  contentVersions,
  stagePrerequisiteRules,
  stagePrerequisites,
  stageVersions,
  tracks,
} from './schema.js';
import { createTestDatabase } from './testing.js';

// #126 AC6-AC9: code_drafts_private.save_draft and createCodeDraftStore,
// on a test database built from the migrations. Shaped like
// lesson-notes.test.ts: the store runs as elzero_api, resolves the
// assignment through assignment_private.resolve_assignment and checks the
// stage as the learner; only `locked` is refused.
//
// Store contract used here (packages/database/src/code-drafts.ts):
//   createCodeDraftStore(db).get(userId, assignmentKey)
//     -> { outcome: 'ok', draft } | { outcome: 'not_found' | 'locked' }
//   createCodeDraftStore(db).save(userId, assignmentKey, { html, css, baseVersion })
//     -> { outcome: 'ok' | 'conflict', draft } | { outcome: 'not_found' | 'locked' }
//   draft = { html, css, version, updatedAt: Date | null }
type Fixture = Awaited<ReturnType<typeof createTestDatabase>>;
type Item = [stageKey: string, itemKey: string, kind: 'lesson' | 'assignment'];
let database: Fixture;
const max = 50000;
const empty = { html: '', css: '', version: 0, updatedAt: null };

// "base" has no prerequisites, "second" requires "base", and "absent" has no
// reviewed rule, so its access is unknown.
const items: Item[] = [
  ['base', 'lesson-one', 'lesson'],
  ['base', 'task', 'assignment'],
  ['base', 'task-two', 'assignment'],
  ['second', 'locked-task', 'assignment'],
  ['absent', 'open-task', 'assignment'],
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
    ['base', 'archived-only', 'assignment'],
  ]);
  await setStatus(archived, 'published');
  await setStatus(archived, 'archived');
  const current = await seedVersion(frontEnd.id, 'current');
  await setStatus(current, 'published');
  await seedVersion(frontEnd.id, 'next', [
    ['base', 'draft-only', 'assignment'],
  ]);
  const other = await seedVersion(otherTrack.id, 'other', [
    ['base', 'other-only', 'assignment'],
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
const store = () => createCodeDraftStore(database.db);
const read = (userId: string, key: string) =>
  asApi(() => store().get(userId, key));
const save = (userId: string, key: string, draft: CodeDraftSave) =>
  asApi(() => store().save(userId, key, draft));

// save_draft called directly as the API role, returning its jsonb.
const callSave = (
  actor: string | null,
  key: string | null,
  html: string | null,
  css: string | null,
  baseVersion: number | null,
) =>
  asApi(async () => {
    const { rows } = await database.client.query<{ r: unknown }>(
      'select code_drafts_private.save_draft($1::uuid, $2, $3, $4, $5::integer) r',
      [actor, key, html, css, baseVersion],
    );
    return rows[0].r as {
      outcome: string;
      draft?: {
        html: string;
        css: string;
        version: number;
        updatedAt: string | null;
      };
    };
  });

async function newUser() {
  const id = randomUUID();
  await database.client.query('insert into auth.users (id) values ($1)', [id]);
  return id;
}
async function stored(userId: string, key: string) {
  const { rows } = await database.client.query<{
    html: string;
    css: string;
    version: number;
    created_at: Date;
    updated_at: Date;
  }>(
    `select html, css, version, created_at, updated_at from public.code_drafts
      where user_id = $1 and assignment_key = $2`,
    [userId, key],
  );
  return rows[0];
}
const countRows = async (userId: string) =>
  (
    await database.client.query<{ n: number }>(
      'select count(*)::int n from public.code_drafts where user_id = $1',
      [userId],
    )
  ).rows[0].n;

// --- AC6: versions and conflicts -------------------------------------------------

test('AC6: a first save with base 0 gives version 1, and a matching base adds 1', async () => {
  const user = await newUser();
  const first = await save(user, 'task', {
    html: '<h1>Hi</h1>',
    css: 'h1{color:red}',
    baseVersion: 0,
  });
  assert.equal(first.outcome, 'ok');
  assert.ok(first.outcome === 'ok');
  assert.equal(first.draft.html, '<h1>Hi</h1>');
  assert.equal(first.draft.css, 'h1{color:red}');
  assert.equal(first.draft.version, 1);
  assert.ok(first.draft.updatedAt instanceof Date);
  assert.deepEqual(await read(user, 'task'), first);

  const second = await save(user, 'task', {
    html: '<h1>Hello</h1>',
    css: 'h1{color:red}',
    baseVersion: 1,
  });
  assert.ok(second.outcome === 'ok');
  assert.equal(second.draft.version, 2);
  assert.equal(second.draft.html, '<h1>Hello</h1>');
  const row = await stored(user, 'task');
  assert.equal(row.version, 2);
  assert.equal(row.html, '<h1>Hello</h1>');
  assert.equal(await countRows(user), 1, 'one row, replaced in place');
});

test('AC6: an identical save keeps the version and updated_at', async () => {
  const user = await newUser();
  const draft = { html: '<p>Same</p>', css: 'p{}', baseVersion: 0 };
  const first = await save(user, 'task', draft);
  assert.ok(first.outcome === 'ok');
  const before = await stored(user, 'task');
  const again = await save(user, 'task', { ...draft, baseVersion: 1 });
  assert.deepEqual(again, first);
  assert.deepEqual(await stored(user, 'task'), before);
});

test('AC6: a stale base is a conflict with the stored draft and changes nothing', async () => {
  const user = await newUser();
  await save(user, 'task', { html: '<p>One</p>', css: '', baseVersion: 0 });
  const current = await save(user, 'task', {
    html: '<p>Two</p>',
    css: '',
    baseVersion: 1,
  });
  assert.ok(current.outcome === 'ok');
  const before = await stored(user, 'task');
  for (const baseVersion of [0, 1, 3, 9]) {
    const result = await save(user, 'task', {
      html: '<p>Overwrite</p>',
      css: 'p{}',
      baseVersion,
    });
    assert.equal(result.outcome, 'conflict', String(baseVersion));
    assert.ok(result.outcome === 'conflict');
    assert.deepEqual(result.draft, current.draft, String(baseVersion));
  }
  assert.deepEqual(await stored(user, 'task'), before);
});

test('AC6: a base above 0 with no row is a conflict with the empty draft', async () => {
  const user = await newUser();
  assert.deepEqual(
    await save(user, 'task', { html: '<p>x</p>', css: '', baseVersion: 2 }),
    { outcome: 'conflict', draft: empty },
  );
  assert.equal(await stored(user, 'task'), undefined);
  // The function's own JSON for the empty draft.
  assert.deepEqual(await callSave(user, 'task', '<p>x</p>', '', 4), {
    outcome: 'conflict',
    draft: { html: '', css: '', version: 0, updatedAt: null },
  });
});

test('AC6: two concurrent saves on the same base give one ok and one conflict', async () => {
  for (const base of [0, 1]) {
    const user = await newUser();
    if (base === 1)
      await save(user, 'task-two', { html: 'start', css: '', baseVersion: 0 });
    const results = await Promise.all(
      ['device A', 'device B'].map((html) =>
        save(user, 'task-two', { html, css: '', baseVersion: base }),
      ),
    );
    assert.deepEqual(
      results.map((r) => r.outcome).sort(),
      ['conflict', 'ok'],
      `base ${base}`,
    );
    const winner = results.find((r) => r.outcome === 'ok');
    const loser = results.find((r) => r.outcome === 'conflict');
    assert.ok(winner && 'draft' in winner && loser && 'draft' in loser);
    assert.deepEqual(loser.draft, winner.draft);
    const row = await stored(user, 'task-two');
    assert.equal(row.html, winner.draft.html);
    assert.equal(row.version, base + 1);
  }
});

test('AC6: the function returns {outcome, draft:{html, css, version, updatedAt}}', async () => {
  const user = await newUser();
  const result = await callSave(user, 'task', '<b>x</b>', 'b{}', 0);
  assert.equal(result.outcome, 'ok');
  assert.ok(result.draft);
  assert.deepEqual(Object.keys(result.draft).sort(), [
    'css',
    'html',
    'updatedAt',
    'version',
  ]);
  assert.equal(result.draft.version, 1);
  assert.equal(typeof result.draft.updatedAt, 'string');
  assert.ok(!Number.isNaN(Date.parse(String(result.draft.updatedAt))));
});

// --- AC7: emptying -------------------------------------------------------------------

// #126 round 2: emptying keeps the row with empty text and the next version
// (a tombstone), so a version number is never reused for a learner and key.
test('AC7: saving both fields empty with the matching base keeps the row empty at the next version', async () => {
  const user = await newUser();
  await save(user, 'task', { html: '<p>Bye</p>', css: 'p{}', baseVersion: 0 });
  await save(user, 'task', { html: '<p>Bye!</p>', css: 'p{}', baseVersion: 1 });
  const cleared = await save(user, 'task', {
    html: '',
    css: '',
    baseVersion: 2,
  });
  assert.ok(cleared.outcome === 'ok');
  assert.equal(cleared.draft.html, '');
  assert.equal(cleared.draft.css, '');
  assert.equal(cleared.draft.version, 3);
  assert.ok(cleared.draft.updatedAt instanceof Date);
  const row = await stored(user, 'task');
  assert.equal(row.html, '');
  assert.equal(row.css, '');
  assert.equal(row.version, 3);
  assert.deepEqual(await read(user, 'task'), cleared);
  // Clearing again is an identical save: same version, nothing written.
  assert.deepEqual(
    await save(user, 'task', { html: '', css: '', baseVersion: 3 }),
    cleared,
  );
  // A new draft after that goes on from the emptied version, never back to 1.
  const again = await save(user, 'task', {
    html: '',
    css: 'a{}',
    baseVersion: 3,
  });
  assert.ok(again.outcome === 'ok');
  assert.equal(again.draft.version, 4);
  assert.equal(again.draft.css, 'a{}');
  assert.equal(await countRows(user), 1);
});

test('AC7: a device still on an old version cannot overwrite after a clear and a new draft (no version reuse)', async () => {
  const user = await newUser();
  // Device B last saw version 1.
  await save(user, 'task', { html: 'B saw this', css: '', baseVersion: 0 });
  // Device A clears it, then starts again.
  await save(user, 'task', { html: '', css: '', baseVersion: 1 });
  const fresh = await save(user, 'task', {
    html: 'A starts again',
    css: '',
    baseVersion: 0,
  });
  assert.equal(fresh.outcome, 'conflict', 'the emptied row is still there');
  const a = await save(user, 'task', {
    html: 'A starts again',
    css: '',
    baseVersion: 2,
  });
  assert.ok(a.outcome === 'ok');
  assert.equal(a.draft.version, 3);
  // B's save on version 1 is refused, and A's text stays.
  const b = await save(user, 'task', {
    html: 'B overwrites',
    css: '',
    baseVersion: 1,
  });
  assert.equal(b.outcome, 'conflict');
  assert.ok(b.outcome === 'conflict');
  assert.equal(b.draft.html, 'A starts again');
  assert.equal((await stored(user, 'task')).html, 'A starts again');
});

test('AC7: an empty draft over no row stores nothing, and a stale empty save changes nothing', async () => {
  const user = await newUser();
  assert.deepEqual(
    await save(user, 'task', { html: '', css: '', baseVersion: 0 }),
    { outcome: 'ok', draft: empty },
  );
  assert.equal(await countRows(user), 0);
  await save(user, 'task', { html: '<p>Keep</p>', css: '', baseVersion: 0 });
  const stale = await save(user, 'task', { html: '', css: '', baseVersion: 0 });
  assert.equal(stale.outcome, 'conflict');
  assert.equal((await stored(user, 'task')).html, '<p>Keep</p>');
});

// --- AC8: not found and invalid input ------------------------------------------------

test('AC8: unknown, lesson, draft-only, archived and other-track keys are not found', async () => {
  const user = await newUser();
  for (const key of [
    'missing-task',
    'lesson-one',
    'draft-only',
    'archived-only',
    'other-only',
  ]) {
    assert.deepEqual(
      await callSave(user, key, '<p>x</p>', '', 0),
      { outcome: 'not_found' },
      `function: ${key}`,
    );
    assert.deepEqual(
      await save(user, key, { html: '<p>x</p>', css: '', baseVersion: 0 }),
      { outcome: 'not_found' },
      `store save: ${key}`,
    );
    assert.deepEqual(
      await read(user, key),
      { outcome: 'not_found' },
      `store get: ${key}`,
    );
  }
  assert.equal(await countRows(user), 0);
});

test('AC8: save_draft raises on invalid input', async () => {
  const user = await newUser();
  const bad: [
    string | null,
    string | null,
    string | null,
    string | null,
    number | null,
  ][] = [
    [null, 'task', '<p>', '', 0],
    [user, null, '<p>', '', 0],
    [user, 'task', null, '', 0],
    [user, 'task', '<p>', null, 0],
    [user, 'task', '<p>', '', null],
    [user, 'task', '<p>', '', -1],
    [user, 'CSS.a', '<p>', '', 0],
    [user, '', '<p>', '', 0],
    [user, '../x', '<p>', '', 0],
    [user, 'a'.repeat(101), '<p>', '', 0],
    [user, 'task', 'x'.repeat(max + 1), '', 0],
    [user, 'task', '', 'x'.repeat(max + 1), 0],
  ];
  for (const args of bad)
    await assert.rejects(
      callSave(...args),
      /invalid draft request/,
      JSON.stringify(args).slice(0, 80),
    );
  assert.equal(await countRows(user), 0);
  const full = await callSave(
    user,
    'task',
    'x'.repeat(max),
    'y'.repeat(max),
    0,
  );
  assert.equal(full.outcome, 'ok', '50000 characters each are accepted');
});

// --- AC9: the store ------------------------------------------------------------------

test('AC9: get with no row returns the empty draft', async () => {
  const user = await newUser();
  assert.deepEqual(await read(user, 'task'), { outcome: 'ok', draft: empty });
});

test('AC9: a locked stage is refused by get and save, and an unknown one is allowed', async () => {
  const user = await newUser();
  const draft = { html: '<p>Locked?</p>', css: '', baseVersion: 0 };
  assert.deepEqual(await read(user, 'locked-task'), { outcome: 'locked' });
  assert.deepEqual(await save(user, 'locked-task', draft), {
    outcome: 'locked',
  });
  assert.equal(await stored(user, 'locked-task'), undefined);
  const open = await save(user, 'open-task', draft);
  assert.equal(open.outcome, 'ok');
  assert.equal((await read(user, 'open-task')).outcome, 'ok');
});

test('AC9: an invalid key is not found for get and save', async () => {
  const user = await newUser();
  for (const key of ['Not A Key', 'CSS.a', '', '../x', 'x'.repeat(101)]) {
    assert.deepEqual(await read(user, key), { outcome: 'not_found' }, key);
    assert.deepEqual(
      await save(user, key, { html: '<p>', css: '', baseVersion: 0 }),
      { outcome: 'not_found' },
      key,
    );
  }
});

test('AC9: a bad user id or a bad draft throws', async () => {
  await assert.rejects(read('not-a-uuid', 'task'), /Invalid learner/);
  await assert.rejects(
    save('not-a-uuid', 'task', { html: '<p>', css: '', baseVersion: 0 }),
    /Invalid learner/,
  );
  const user = await newUser();
  const bad = [
    { html: 'x'.repeat(max + 1), css: '', baseVersion: 0 },
    { html: '', css: 'x'.repeat(max + 1), baseVersion: 0 },
    { html: 'a\u0000b', css: '', baseVersion: 0 },
    { html: '', css: 'a\u0000b', baseVersion: 0 },
    { html: '<p>', css: '', baseVersion: -1 },
    { html: '<p>', css: '', baseVersion: 1.5 },
    // #126 round 2: above the integer range, and unpaired UTF-16 halves.
    { html: '<p>', css: '', baseVersion: 2147483648 },
    { html: 'a\uD800b', css: '', baseVersion: 0 },
    { html: '', css: 'a\uDC00', baseVersion: 0 },
    { html: 3, css: '', baseVersion: 0 },
    { html: '<p>', css: null, baseVersion: 0 },
  ] as unknown as CodeDraftSave[];
  for (const draft of bad)
    await assert.rejects(
      save(user, 'task', draft),
      /invalid/i,
      JSON.stringify(draft).slice(0, 60),
    );
  assert.equal(await countRows(user), 0);
  // The integer limit itself and a well-formed pair are taken.
  assert.equal(
    (
      await save(user, 'task', {
        html: '<p>\uD83D\uDE00</p>',
        css: '',
        baseVersion: 2147483647,
      })
    ).outcome,
    'conflict',
  );
  const pair = await save(user, 'task', {
    html: '<p>\uD83D\uDE00</p>',
    css: '',
    baseVersion: 0,
  });
  assert.ok(pair.outcome === 'ok');
  assert.equal(pair.draft.html, '<p>\uD83D\uDE00</p>');
});

test('AC9: get reads only the learner’s own draft', async () => {
  const { userA, userB } = database;
  await save(userA, 'task-two', {
    html: '<p>A private</p>',
    css: '',
    baseVersion: 0,
  });
  assert.deepEqual(await read(userB, 'task-two'), {
    outcome: 'ok',
    draft: empty,
  });
  const own = await read(userA, 'task-two');
  assert.ok(own.outcome === 'ok');
  assert.equal(own.draft.html, '<p>A private</p>');
});
