import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createCodeDraftStore, type CodeDraftSave } from './index.js';
import {
  contentItems,
  contentVersions,
  stagePrerequisiteRules,
  stageVersions,
  tracks,
} from './schema.js';
import { createTestDatabase } from './testing.js';
import { eq } from 'drizzle-orm';

// #125 part 125a (spec §2.4, AC12, AC13): the script field of a code draft,
// through code_drafts_private.save_draft(uuid, text, text, text, text,
// integer) and createCodeDraftStore. A save with a script stores and returns
// it; a save without one (an HTML/CSS editor) keeps the stored script; a
// draft with no script reads back without the key, as before #125. The
// version and conflict rules of #126 now count the script too.
type Fixture = Awaited<ReturnType<typeof createTestDatabase>>;
let database: Fixture;
const max = 50000;

before(async () => {
  database = await createTestDatabase();
  const { db } = database;
  const [track] = await db
    .insert(tracks)
    .values({ key: 'front-end' })
    .returning();
  const [version] = await db
    .insert(contentVersions)
    .values({ trackId: track.id, label: 'v' })
    .returning();
  const [stage] = await db
    .insert(stageVersions)
    .values({
      contentVersionId: version.id,
      stageKey: 'javascript',
      position: 1,
      titleEn: 'javascript',
    })
    .returning();
  await db.insert(stagePrerequisiteRules).values({
    contentVersionId: version.id,
    stageVersionId: stage.id,
    reviewState: 'reviewed',
  });
  await db.insert(contentItems).values(
    ['js-task', 'js-task-two', 'js-task-three'].map((itemKey, index) => ({
      contentVersionId: version.id,
      stageVersionId: stage.id,
      itemKey,
      kind: 'assignment' as const,
      position: index + 1,
      titleEn: itemKey,
    })),
  );
  await db
    .update(contentVersions)
    .set({ status: 'published' })
    .where(eq(contentVersions.id, version.id));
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
const store = () => createCodeDraftStore(database.db);
const read = (userId: string, key: string) =>
  asApi(() => store().get(userId, key));
const save = (userId: string, key: string, draft: CodeDraftSave) =>
  asApi(() => store().save(userId, key, draft));
type Result = {
  outcome: string;
  draft?: Record<string, unknown>;
};
const callSave = (
  actor: string,
  key: string,
  html: string,
  css: string,
  script: string | null,
  baseVersion: number,
) =>
  asApi(async () => {
    const { rows } = await database.client.query<{ r: unknown }>(
      'select code_drafts_private.save_draft($1::uuid, $2, $3, $4, $5, $6::integer) r',
      [actor, key, html, css, script, baseVersion],
    );
    return rows[0].r as Result;
  });
const callOldSave = (
  actor: string,
  key: string,
  html: string,
  css: string,
  baseVersion: number,
) =>
  asApi(async () => {
    const { rows } = await database.client.query<{ r: unknown }>(
      'select code_drafts_private.save_draft($1::uuid, $2, $3, $4, $5::integer) r',
      [actor, key, html, css, baseVersion],
    );
    return rows[0].r as Result;
  });
async function newUser() {
  const id = randomUUID();
  await database.client.query('insert into auth.users (id) values ($1)', [id]);
  return id;
}
const storedScript = async (userId: string, key: string) =>
  (
    await database.client.query<{ script: string | null }>(
      'select script from public.code_drafts where user_id = $1 and assignment_key = $2',
      [userId, key],
    )
  ).rows[0]?.script;

test('AC13: a save with a script stores it, and get returns it', async () => {
  const user = await newUser();
  const script = 'function sum(a, b) {\n  return a + b;\n}';
  const saved = await save(user, 'js-task', {
    html: '',
    css: '',
    script,
    baseVersion: 0,
  });
  assert.equal(saved.outcome, 'ok');
  assert.ok('draft' in saved);
  assert.equal(saved.draft.script, script);
  assert.equal(saved.draft.version, 1);
  assert.equal(await storedScript(user, 'js-task'), script);
  const got = await read(user, 'js-task');
  assert.equal(got.outcome, 'ok');
  assert.ok('draft' in got);
  assert.deepEqual(got.draft, saved.draft);
});

test('AC13: a script-only change adds a version; an identical save keeps it', async () => {
  const user = await newUser();
  await save(user, 'js-task', {
    html: '',
    css: '',
    script: 'let a = 1;',
    baseVersion: 0,
  });
  const changed = await save(user, 'js-task', {
    html: '',
    css: '',
    script: 'let a = 2;',
    baseVersion: 1,
  });
  assert.equal(changed.outcome, 'ok');
  assert.ok('draft' in changed);
  assert.equal(changed.draft.version, 2);
  const same = await save(user, 'js-task', {
    html: '',
    css: '',
    script: 'let a = 2;',
    baseVersion: 2,
  });
  assert.ok('draft' in same);
  assert.equal(same.draft.version, 2, 'identical: no new version');
  assert.deepEqual(same.draft.updatedAt, changed.draft.updatedAt);
});

test('AC13: a first save with only a script is stored (not an empty draft)', async () => {
  const user = await newUser();
  const result = await callSave(user, 'js-task', '', '', 'x', 0);
  assert.equal(result.outcome, 'ok');
  assert.equal(result.draft?.version, 1);
  const none = await callSave(user, 'js-task-two', '', '', '', 0);
  assert.equal(none.draft?.version, 0, 'all empty stores nothing');
  assert.equal(await storedScript(user, 'js-task-two'), undefined);
});

test('AC13: a save without a script keeps the stored one, and so does the #126 function', async () => {
  const user = await newUser();
  await save(user, 'js-task', {
    html: '<p>a</p>',
    css: '',
    script: 'let kept;',
    baseVersion: 0,
  });
  const htmlOnly = await save(user, 'js-task', {
    html: '<p>b</p>',
    css: '',
    baseVersion: 1,
  });
  assert.ok('draft' in htmlOnly);
  assert.equal(htmlOnly.draft.html, '<p>b</p>');
  assert.equal(htmlOnly.draft.script, 'let kept;');
  const old = await callOldSave(user, 'js-task', '<p>c</p>', '', 2);
  assert.equal(old.outcome, 'ok');
  assert.equal(await storedScript(user, 'js-task'), 'let kept;');
  const got = await read(user, 'js-task');
  assert.ok('draft' in got);
  assert.equal(got.draft.html, '<p>c</p>');
  assert.equal(got.draft.script, 'let kept;');
});

test('AC13: a stale base is a conflict carrying the stored script, and nothing is written', async () => {
  const user = await newUser();
  await save(user, 'js-task', {
    html: '',
    css: '',
    script: 'let server;',
    baseVersion: 0,
  });
  const stale = await save(user, 'js-task', {
    html: '',
    css: '',
    script: 'let mine;',
    baseVersion: 0,
  });
  assert.equal(stale.outcome, 'conflict');
  assert.ok('draft' in stale);
  assert.equal(stale.draft.script, 'let server;');
  assert.equal(await storedScript(user, 'js-task'), 'let server;');
});

test('AC12 AC13: a draft with no script reads back without the key, and the SQL draft has script null', async () => {
  const user = await newUser();
  const saved = await save(user, 'js-task-three', {
    html: '<p>x</p>',
    css: '',
    baseVersion: 0,
  });
  assert.ok('draft' in saved);
  assert.equal('script' in saved.draft, false);
  const got = await read(user, 'js-task-three');
  assert.ok('draft' in got);
  assert.deepEqual(Object.keys(got.draft).sort(), [
    'css',
    'html',
    'updatedAt',
    'version',
  ]);
  const raw = await callSave(user, 'js-task-three', '<p>x</p>', '', null, 1);
  assert.deepEqual(Object.keys(raw.draft ?? {}).sort(), [
    'css',
    'html',
    'script',
    'updatedAt',
    'version',
  ]);
  assert.equal(raw.draft?.script, null);
  const fresh = await read(await newUser(), 'js-task');
  assert.deepEqual(fresh, {
    outcome: 'ok',
    draft: { html: '', css: '', version: 0, updatedAt: null },
  });
});

test('AC13: the script limit is 50000 characters (store and function)', async () => {
  const user = await newUser();
  const fits = await save(user, 'js-task-two', {
    html: '',
    css: '',
    script: 'x'.repeat(max),
    baseVersion: 0,
  });
  assert.equal(fits.outcome, 'ok');
  await assert.rejects(
    save(user, 'js-task-two', {
      html: '',
      css: '',
      script: 'x'.repeat(max + 1),
      baseVersion: 1,
    }),
    /Invalid code draft/,
  );
  for (const script of ['a\u0000b', 'a\uD800b'])
    await assert.rejects(
      save(user, 'js-task-two', { html: '', css: '', script, baseVersion: 1 }),
      /Invalid code draft/,
    );
  await assert.rejects(
    callSave(user, 'js-task-two', '', '', 'x'.repeat(max + 1), 1),
    /invalid draft request/,
  );
  assert.equal((await storedScript(user, 'js-task-two'))?.length, max);
});
