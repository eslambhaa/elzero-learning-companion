import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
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

test('no video for command-line lessons', async () => {
  const response = await get('command-line.lesson-01');
  assert.equal(response.statusCode, 200);
  assert.equal(lessonResponseSchema.parse(response.json()).video, null);
});

// #41: Reactjs plays Elzero Web School's "Learn Reactjs" playlist, by lesson
// number like the other courses.
test('reactjs lessons play the official Learn Reactjs playlist', async () => {
  const response = await get('reactjs.lesson-01');
  assert.equal(response.statusCode, 200, response.body);
  assert.deepEqual(lessonResponseSchema.parse(response.json()).video, {
    playlistId: 'PLOORLoXkJA58',
    index: 1,
  });
});

// --- #81b AC8: the learner's completion in the lesson read ---------------------

async function getAs(sub: string, key: string, target = app) {
  const jwt = await new SignJWT({ role: 'authenticated' })
    .setProtectedHeader({ alg: 'ES256', kid })
    .setSubject(sub)
    .setIssuer(issuer)
    .setAudience('authenticated')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(privateKey);
  return target.inject({
    method: 'GET',
    url: `/v1/lessons/${key}`,
    headers: { authorization: `Bearer ${jwt}` },
  });
}
// Runs as the fixture owner, then returns to the API role.
async function asOwner<T>(fn: () => Promise<T>) {
  await database.client.exec('set session authorization postgres');
  try {
    return await fn();
  } finally {
    await database.client.exec('set session authorization elzero_api');
  }
}
const privateIds = () =>
  asOwner(async () => {
    const { rows } = await database.client.query<{ id: string }>(
      `select id from public.content_items
       union all select id from public.stage_versions
       union all select id from public.content_versions`,
    );
    return rows.map((row) => row.id);
  });
const aDone = '2026-12-01T10:00:00.000Z';
let marked = false;
// Learner A marked html.lesson-02 complete, as record_completion stores it.
async function markLessonTwo() {
  if (marked) return;
  marked = true;
  await asOwner(() =>
    database.client.query(
      `insert into public.lesson_progress
         select $1, i.content_version_id, i.id, i.stage_version_id,
           'self_report', 'unverified', $2
         from public.content_items i where i.item_key = 'html.lesson-02'`,
      [database.userA, aDone],
    ),
  );
}
type Marked = {
  lesson: { completion: unknown };
  outline: { key: string; completed: unknown }[];
};
const markedBody = (response: Awaited<ReturnType<typeof get>>) => {
  assert.equal(response.statusCode, 200, response.body);
  // The shared schema reads a missing completion as not done, so prove on the
  // raw body that the API sends both fields.
  const raw = response.json() as Marked;
  assert.ok('completion' in raw.lesson, 'the API sends lesson.completion');
  for (const item of raw.outline)
    assert.ok('completed' in item, `the API sends completed for ${item.key}`);
  return lessonResponseSchema.parse(raw) as unknown as Marked;
};

test('#81b AC8: a completed lesson carries its self-reported completion and a mixed outline', async () => {
  await markLessonTwo();
  const body = markedBody(await get('html.lesson-02'));
  assert.deepEqual(body.lesson.completion, {
    status: 'completed',
    evidenceSource: 'self_report',
    verificationStatus: 'unverified',
    completedAt: aDone,
  });
  assert.deepEqual(
    body.outline.map((item) => [item.key, item.completed]),
    [
      ['html.lesson-01', false],
      ['html.lesson-02', true],
      ['html.lesson-03', false],
    ],
  );
});

test('#81b AC8: a lesson not done has a null completion, and its outline still shows the done lesson', async () => {
  await markLessonTwo();
  const body = markedBody(await get('html.lesson-01'));
  assert.equal(body.lesson.completion, null);
  assert.deepEqual(
    body.outline.map((item) => item.completed),
    [false, true, false],
  );
  const other = markedBody(await get('command-line.lesson-01'));
  assert.equal(other.lesson.completion, null);
  assert.deepEqual(
    other.outline.map((item) => item.completed),
    [false],
  );
});

test("#81b AC8: another learner sees none of A's completion", async () => {
  await markLessonTwo();
  const body = markedBody(await getAs(database.userB, 'html.lesson-02'));
  assert.equal(body.lesson.completion, null);
  assert.deepEqual(
    body.outline.map((item) => item.completed),
    [false, false, false],
  );
});

test('#81b AC8: the response carries no item, stage or version id', async () => {
  await markLessonTwo();
  const response = await get('html.lesson-02');
  assert.equal(response.statusCode, 200, response.body);
  for (const name of ['"id"', 'versionId', 'stageId', 'lessonId'])
    assert.ok(!response.body.includes(name), name);
  for (const id of await privateIds())
    assert.ok(!response.body.includes(id), id);
});

test('#81b AC8: an id leaked by the store makes the route answer 500, not pass it through', async () => {
  const leaked = 'b2c1a0f9-0e8d-4c7b-9a6f-5e4d3c2b1a09';
  const read = (lessonExtra: object, itemExtra: object) =>
    ({
      get: async () => ({
        outcome: 'ok',
        lesson: {
          lesson: {
            key: 'html.lesson-02',
            titleAr: null,
            titleEn: 'Two',
            sourceUrl: null,
            completion: { completedAt: new Date(aDone) },
            ...lessonExtra,
          },
          course: { key: 'html', titleAr: 'HTML', titleEn: 'HTML' },
          outline: [
            {
              key: 'html.lesson-01',
              titleAr: null,
              titleEn: 'One',
              completed: false,
            },
            {
              key: 'html.lesson-02',
              titleAr: null,
              titleEn: 'Two',
              completed: true,
              ...itemExtra,
            },
          ],
        },
      }),
    }) as unknown as LessonStore;
  const attempt = async (store: LessonStore) => {
    const stubbed = createApp({
      auth,
      lessons: store,
      logStream: { write: () => undefined },
    });
    try {
      return await get('html.lesson-02', 'user', stubbed);
    } finally {
      await stubbed.close();
    }
  };
  // Without a leak the stubbed read is served, with the completion mapped.
  const clean = markedBody(await attempt(read({}, {})));
  assert.deepEqual(clean.lesson.completion, {
    status: 'completed',
    evidenceSource: 'self_report',
    verificationStatus: 'unverified',
    completedAt: aDone,
  });
  assert.deepEqual(
    clean.outline.map((item) => item.completed),
    [false, true],
  );
  for (const [lessonExtra, itemExtra] of [
    [{ id: leaked }, {}],
    [{}, { id: leaked }],
    [{ versionId: leaked }, {}],
    [{}, { stageId: leaked }],
  ]) {
    const response = await attempt(read(lessonExtra, itemExtra));
    assert.equal(response.statusCode, 500, response.body);
    assert.equal(response.json().code, 'internal_error');
    assert.ok(!response.body.includes(leaked));
  }
});

// --- #187 item 3 (job 187c): the lesson instance --------------------------------
// Spec .abdy/jobs/81/spec-final.md L1: lesson.instance is the first 32 hex of
// sha256("elzero-lesson-instance:" + item id), so no id reaches the browser.

const instanceOf = (itemId: string) =>
  createHash('sha256')
    .update(`elzero-lesson-instance:${itemId}`)
    .digest('hex')
    .slice(0, 32);
const itemIdOf = (key: string) =>
  asOwner(async () => {
    const { rows } = await database.client.query<{ id: string }>(
      'select id from public.content_items where item_key = $1',
      [key],
    );
    assert.equal(rows.length, 1, key);
    return rows[0].id;
  });

test('187c AC1: the lesson response carries the item instance, the same each read and different per lesson', async () => {
  const first = await get('html.lesson-02');
  assert.equal(first.statusCode, 200, first.body);
  const raw = first.json() as { lesson: { instance?: unknown } };
  assert.ok('instance' in raw.lesson, 'the API sends lesson.instance');
  const body = lessonResponseSchema.parse(raw) as unknown as {
    lesson: { instance: string };
  };
  assert.match(body.lesson.instance, /^[0-9a-f]{32}$/);
  assert.equal(
    body.lesson.instance,
    instanceOf(await itemIdOf('html.lesson-02')),
  );
  const again = (await getAs(database.userB, 'html.lesson-02')).json() as {
    lesson: { instance: string };
  };
  assert.equal(again.lesson.instance, body.lesson.instance);
  const other = (await get('html.lesson-03')).json() as {
    lesson: { instance: string };
  };
  assert.equal(
    other.lesson.instance,
    instanceOf(await itemIdOf('html.lesson-03')),
  );
  assert.notEqual(other.lesson.instance, body.lesson.instance);
  // The outline entries carry no instance.
  for (const item of (raw as unknown as { outline: object[] }).outline)
    assert.ok(!('instance' in item));
});

test('187c AC1: the response with its instance still carries no UUID', async () => {
  const response = await get('html.lesson-01');
  assert.equal(response.statusCode, 200, response.body);
  assert.doesNotMatch(
    response.body,
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
  );
  for (const id of await privateIds())
    assert.ok(!response.body.includes(id), id);
});

test('187c compatibility: a store read without an instance is served without one', async () => {
  const stubbed = createApp({
    auth,
    lessons: {
      get: async () => ({
        outcome: 'ok',
        lesson: {
          lesson: {
            key: 'html.lesson-01',
            titleAr: null,
            titleEn: 'One',
            sourceUrl: null,
            completion: null,
          },
          course: { key: 'html', titleAr: 'HTML', titleEn: 'HTML' },
          outline: [
            {
              key: 'html.lesson-01',
              titleAr: null,
              titleEn: 'One',
              completed: false,
            },
          ],
        },
      }),
    } as unknown as LessonStore,
    logStream: { write: () => undefined },
  });
  try {
    const response = await get('html.lesson-01', 'user', stubbed);
    assert.equal(response.statusCode, 200, response.body);
    assert.ok(!('instance' in response.json().lesson));
  } finally {
    await stubbed.close();
  }
});
