import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createLessonStore, type LessonStore } from '@elzero/database';
import { createTestDatabase } from '@elzero/database/testing';
import { lessonResponseSchema } from '@elzero/shared';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
} from 'jose';
import { createApp, type AppOptions } from './app.js';

const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
let privateKey: CryptoKey;
let auth: AppOptions['auth'];
let database: Awaited<ReturnType<typeof createTestDatabase>>;
let app: ReturnType<typeof createApp>;
const logs: string[] = [];

// "html" has assignments between lessons so positions differ from lesson
// numbers, "locked" requires "html", and the other courses have one lesson.
const layout: Record<string, string[]> = {
  html: [
    'assignment-01',
    'lesson-01',
    'lesson-02',
    'assignment-02',
    'lesson-03',
  ],
  locked: ['lesson-01'],
  'command-line': ['lesson-01'],
  reactjs: ['lesson-01'],
};

before(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: 'ES256' };
  auth = { issuer, keys: createLocalJWKSet({ keys: [jwk] }) };
  database = await createTestDatabase();
  const { client } = database;
  const id = async (text: string, params: unknown[]) =>
    (await client.query<{ id: string }>(text, params)).rows[0].id;
  const track = await id(
    "insert into public.tracks (key) values ('front-end') returning id",
    [],
  );
  const version = await id(
    "insert into public.content_versions (track_id, label) values ($1, 'v') returning id",
    [track],
  );
  const stages: Record<string, string> = {};
  for (const [index, stage] of Object.keys(layout).entries()) {
    stages[stage] = await id(
      `insert into public.stage_versions (content_version_id, stage_key, position, title_en, title_ar)
        values ($1, $2, $3, $2, $4) returning id`,
      [version, stage, index + 1, `${stage} secret-ar-title`],
    );
  }
  for (const stage of ['html', 'locked']) {
    await client.query(
      "insert into public.stage_prerequisite_rules values ($1, $2, 'reviewed')",
      [version, stages[stage]],
    );
  }
  await client.query(
    'insert into public.stage_prerequisites values ($1, $2, $3)',
    [version, stages.locked, stages.html],
  );
  let position = 0;
  for (const [stage, keys] of Object.entries(layout)) {
    for (const key of keys) {
      const item = await id(
        `insert into public.content_items
          (stage_version_id, content_version_id, item_key, kind, position, title_en)
          values ($1, $2, $3, $4, $5, $6) returning id`,
        [
          stages[stage],
          version,
          `${stage}.${key}`,
          key.startsWith('lesson') ? 'lesson' : 'assignment',
          ++position,
          `Title of ${stage}.${key}`,
        ],
      );
      await client.query(
        `insert into public.source_links
          (content_item_id, content_version_id, url, source_name, retrieved_on)
          values ($1, $2, $3, 'Elzero', '2026-01-01')`,
        [item, version, `https://elzero.org/${stage}-${key}`],
      );
    }
  }
  await client.query(
    "update public.content_versions set status = 'published' where id = $1",
    [version],
  );
  app = createApp({
    auth,
    lessons: createLessonStore(database.db),
    logStream: { write: (line: string) => logs.push(line) },
  });
  await client.exec('set session authorization elzero_api');
});
after(async () => {
  await app.close();
  await database.close();
});

async function get(key: string, token: string | null = 'user', target = app) {
  const jwt =
    token &&
    (await new SignJWT({ role: 'authenticated' })
      .setProtectedHeader({ alg: 'ES256', kid })
      .setSubject(database.userA)
      .setIssuer(issuer)
      .setAudience('authenticated')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(privateKey));
  return target.inject({
    method: 'GET',
    url: `/v1/lessons/${key}`,
    headers: jwt ? { authorization: `Bearer ${jwt}` } : {},
  });
}

test('401 without a token', async () => {
  const response = await get('html.lesson-01', null);
  assert.equal(response.statusCode, 401);
});

test('404 lesson_not_found for assignments, unknown and malformed keys', async () => {
  for (const key of [
    'html.assignment-01',
    'html.lesson-99',
    'Not%20A%20Key',
    '..%2Fx',
  ]) {
    const response = await get(key);
    assert.equal(response.statusCode, 404, key);
    assert.equal(response.json().code, 'lesson_not_found');
  }
});

test('403 stage_locked without any lesson data', async () => {
  const response = await get('locked.lesson-01');
  assert.equal(response.statusCode, 403);
  const body = response.json();
  assert.equal(body.code, 'stage_locked');
  for (const text of [
    'Title of',
    'elzero.org',
    'secret-ar-title',
    'locked.lesson',
  ]) {
    assert.ok(!response.body.includes(text), text);
  }
});

test('503 without a store', async () => {
  const bare = createApp({ auth, logStream: { write: () => undefined } });
  try {
    const response = await get('html.lesson-01', 'user', bare);
    assert.equal(response.statusCode, 503);
    assert.equal(response.json().code, 'service_unavailable');
  } finally {
    await bare.close();
  }
});

test('500 on store failure, without the key in the log', async () => {
  const failing: LessonStore = {
    get: async () => {
      throw new Error('boom html.lesson-01');
    },
  };
  const broken = createApp({
    auth,
    lessons: failing,
    logStream: { write: (line: string) => logs.push(line) },
  });
  try {
    logs.length = 0;
    const response = await get('html.lesson-01', 'user', broken);
    assert.equal(response.statusCode, 500);
    assert.equal(response.json().code, 'internal_error');
    // The framework's own request line carries the URL; the error entry
    // must carry only the category.
    const failure = logs.filter((line) => line.includes('"level":50'));
    assert.equal(failure.length, 1);
    assert.ok(failure[0].includes('lesson_failed'));
    assert.ok(!failure[0].includes('lesson-01'));
    assert.ok(!failure[0].includes('boom'));
  } finally {
    await broken.close();
  }
});

test('200 with the playlist video indexed by lesson number', async () => {
  const response = await get('html.lesson-03');
  assert.equal(response.statusCode, 200, response.body);
  const body = lessonResponseSchema.parse(response.json());
  // lesson-03 sits at position 5 but is the third lesson.
  assert.deepEqual(body.video, {
    playlistId: 'PLDoPjvoNmBAw_t_XWUFbBX-c9MafPk9ji',
    index: 3,
  });
  assert.equal(body.lesson.number, 3);
  assert.equal(body.lesson.sourceUrl, 'https://elzero.org/html-lesson-03');
  assert.deepEqual(
    body.outline.map((item) => [item.key, item.number]),
    [
      ['html.lesson-01', 1],
      ['html.lesson-02', 2],
      ['html.lesson-03', 3],
    ],
  );
  assert.equal(body.previousKey, 'html.lesson-02');
  assert.equal(body.nextKey, null);
  assert.ok(!response.body.includes(database.userA));
});

test('previousKey is null on the first lesson', async () => {
  const body = lessonResponseSchema.parse((await get('html.lesson-01')).json());
  assert.equal(body.previousKey, null);
  assert.equal(body.nextKey, 'html.lesson-02');
});

test('no video for command-line and reactjs lessons', async () => {
  for (const key of ['command-line.lesson-01', 'reactjs.lesson-01']) {
    const response = await get(key);
    assert.equal(response.statusCode, 200, key);
    assert.equal(lessonResponseSchema.parse(response.json()).video, null);
  }
});
