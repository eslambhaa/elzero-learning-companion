import { createHash, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createLessonProgressStore, createLessonStore } from './index.js';
import { createTestDatabase } from './testing.js';

// #187 item 3 (job 187c, spec .abdy/jobs/81/spec-final.md L1). A lesson key can
// be reused by a new publication, so the read hands out an opaque instance of
// the published item and the write refuses one that is no longer current.
// instance = first 32 hex of sha256("elzero-lesson-instance:" + item id).

type Fixture = Awaited<ReturnType<typeof createTestDatabase>>;
type Version = { version: string; items: Record<string, string> };
let database: Fixture;
let archived: Version;
let current: Version;

const instanceOf = (itemId: string) =>
  createHash('sha256')
    .update(`elzero-lesson-instance:${itemId}`)
    .digest('hex')
    .slice(0, 32);

// One stage with no reviewed rule, so every lesson is served and recorded.
async function seedVersion(trackId: string, label: string): Promise<Version> {
  const query = async (text: string, params: unknown[]) =>
    (await database.client.query<{ id: string; key: string }>(text, params))
      .rows;
  const [{ id: version }] = await query(
    'insert into public.content_versions (track_id, label) values ($1, $2) returning id',
    [trackId, label],
  );
  const [{ id: stage }] = await query(
    `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
      values ($1, 'base', 1, 'base') returning id`,
    [version],
  );
  const items: Record<string, string> = {};
  for (const [index, key] of ['lesson-one', 'lesson-two'].entries()) {
    const [row] = await query(
      `insert into public.content_items
        (stage_version_id, content_version_id, item_key, kind, position, title_en)
        values ($1, $2, $3, 'lesson', $4, $3) returning id`,
      [stage, version, key, index + 1],
    );
    items[key] = row.id;
  }
  return { version, items };
}
const setStatus = (id: string, status: string) =>
  database.client.query(
    'update public.content_versions set status = $2 where id = $1',
    [id, status],
  );

before(async () => {
  database = await createTestDatabase();
  const {
    rows: [track],
  } = await database.client.query<{ id: string }>(
    "insert into public.tracks (key) values ('front-end') returning id",
  );
  // The same keys, first in a publication that is now archived.
  archived = await seedVersion(track.id, 'old');
  await setStatus(archived.version, 'published');
  await setStatus(archived.version, 'archived');
  current = await seedVersion(track.id, 'current');
  await setStatus(current.version, 'published');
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
const complete = (
  userId: string,
  key: string,
  idempotencyKey: string,
  instance?: string,
) =>
  asApi(() =>
    createLessonProgressStore(database.db).complete(
      userId,
      key,
      idempotencyKey,
      instance,
    ),
  );
const newUser = async () => {
  const user = randomUUID();
  await database.client.query('insert into auth.users (id) values ($1)', [
    user,
  ]);
  return user;
};
const count = async (table: string, userId: string) =>
  (
    await database.client.query<{ n: number }>(
      `select count(*)::int as n from ${table} where user_id = $1`,
      [userId],
    )
  ).rows[0].n;
type WithInstance = { instance?: unknown; lesson: Record<string, unknown> };
const instanceRead = async (userId: string, key: string) => {
  const result = await read(userId, key);
  assert.equal(result.outcome, 'ok');
  return (result as unknown as { lesson: WithInstance }).lesson;
};

test('187c AC1: the read carries the published item instance, stable per item and distinct per lesson', async () => {
  const one = await instanceRead(database.userA, 'lesson-one');
  assert.equal(one.instance, instanceOf(current.items['lesson-one']));
  assert.match(String(one.instance), /^[0-9a-f]{32}$/);
  const again = await instanceRead(database.userB, 'lesson-one');
  assert.equal(again.instance, one.instance, 'the same item, the same value');
  const two = await instanceRead(database.userA, 'lesson-two');
  assert.equal(two.instance, instanceOf(current.items['lesson-two']));
  assert.notEqual(two.instance, one.instance);
  assert.notEqual(
    one.instance,
    instanceOf(archived.items['lesson-one']),
    'the archived publication of the key has another instance',
  );
});

test('187c AC1: the read still holds no id, and the lesson entry keeps its keys', async () => {
  const result = await instanceRead(database.userA, 'lesson-one');
  const text = JSON.stringify(result);
  for (const id of [
    ...Object.values(current.items),
    ...Object.values(archived.items),
    current.version,
  ])
    assert.ok(!text.includes(id), id);
  assert.deepEqual(Object.keys(result.lesson).sort(), [
    'completion',
    'key',
    'sourceUrl',
    'titleAr',
    'titleEn',
  ]);
});

test('187c AC2: a matching instance records the completion as before', async () => {
  const user = await newUser();
  const result = await complete(
    user,
    'lesson-one',
    randomUUID(),
    instanceOf(current.items['lesson-one']),
  );
  assert.equal(result.outcome, 'ok', JSON.stringify(result));
  assert.equal(await count('public.lesson_progress', user), 1);
  const { rows } = await database.client.query<{ item: string }>(
    'select content_item_id item from public.lesson_progress where user_id = $1',
    [user],
  );
  assert.equal(rows[0].item, current.items['lesson-one']);
});

test('187c AC3: a stale instance is refused as lesson_changed, writes nothing and leaves the key free', async () => {
  const user = await newUser();
  const key = randomUUID();
  for (const stale of [
    instanceOf(archived.items['lesson-one']),
    instanceOf(current.items['lesson-two']),
    '0'.repeat(32),
  ])
    assert.deepEqual(await complete(user, 'lesson-one', key, stale), {
      outcome: 'lesson_changed',
    });
  assert.equal(await count('public.lesson_progress', user), 0);
  assert.equal(
    await count('lesson_progress_private.idempotency_keys', user),
    0,
  );
  const retried = await complete(
    user,
    'lesson-one',
    key,
    instanceOf(current.items['lesson-one']),
  );
  assert.equal(retried.outcome, 'ok', JSON.stringify(retried));
  assert.equal(await count('public.lesson_progress', user), 1);
});

test('187c AC4: without an instance the write behaves as today', async () => {
  const user = await newUser();
  const result = await complete(user, 'lesson-two', randomUUID());
  assert.equal(result.outcome, 'ok', JSON.stringify(result));
  assert.equal(await count('public.lesson_progress', user), 1);
});

test('187c: a malformed instance throws before anything is read or written', async () => {
  const user = await newUser();
  for (const bad of [
    'ABCDEF0123456789ABCDEF0123456789',
    'abc',
    current.items['lesson-one'],
  ])
    await assert.rejects(
      complete(user, 'lesson-one', randomUUID(), bad),
      /Invalid lesson instance/,
      bad,
    );
  assert.equal(await count('public.lesson_progress', user), 0);
});
