import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  createLessonProgressStore,
  createStageAccessStore,
  type LessonProgressStore,
} from '@elzero/database';
import { createTestDatabase } from '@elzero/database/testing';
import { lessonProgressResponseSchema } from '@elzero/shared';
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
type Version = {
  version: string;
  stages: Record<string, string>;
  items: Record<string, string>;
};
let current: Version;
let draft: Version;
let archived: Version;

const asApi = () =>
  database.client.exec('set session authorization elzero_api');
const asOwner = () =>
  database.client.exec('set session authorization postgres');

// Seeds a version while it is a draft: "base" has no prerequisites, "second"
// requires "base", and "absent" has no reviewed rule.
async function seedVersion(trackId: string, label: string): Promise<Version> {
  const { client } = database;
  const query = async (text: string, params: unknown[]) =>
    (await client.query<{ id: string; key: string }>(text, params)).rows;
  const [{ id: version }] = await query(
    'insert into public.content_versions (track_id, label) values ($1, $2) returning id',
    [trackId, label],
  );
  const stages: Record<string, string> = {};
  for (const [index, key] of ['base', 'second', 'absent'].entries()) {
    const [row] = await query(
      `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
        values ($1, $2, $3, $2) returning id`,
      [version, key, index + 1],
    );
    stages[key] = row.id;
  }
  for (const key of ['base', 'second']) {
    await query(
      "insert into public.stage_prerequisite_rules values ($1, $2, 'reviewed')",
      [version, stages[key]],
    );
  }
  await query('insert into public.stage_prerequisites values ($1, $2, $3)', [
    version,
    stages.second,
    stages.base,
  ]);
  const items: Record<string, string> = {};
  for (const [index, [stage, key, kind]] of [
    ['base', 'lesson-one', 'lesson'],
    ['base', 'lesson-two', 'lesson'],
    ['base', 'task', 'assignment'],
    ['second', 'lesson-three', 'lesson'],
    ['absent', 'lesson-four', 'lesson'],
  ].entries()) {
    const [row] = await query(
      `insert into public.content_items
        (stage_version_id, content_version_id, item_key, kind, position, title_en)
        values ($1, $2, $3, $4, $5, $3) returning id`,
      [stages[stage], version, key, kind, index + 1],
    );
    items[key] = row.id;
  }
  return { version, stages, items };
}

const setStatus = (id: string, status: string) =>
  database.client.query(
    'update public.content_versions set status = $2 where id = $1',
    [id, status],
  );

before(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: 'ES256' };
  auth = { issuer, keys: createLocalJWKSet({ keys: [jwk] }) };
  database = await createTestDatabase();
  const {
    rows: [track],
  } = await database.client.query<{ id: string }>(
    "insert into public.tracks (key) values ('front-end') returning id",
  );
  archived = await seedVersion(track.id, 'old');
  await setStatus(archived.version, 'published');
  await setStatus(archived.version, 'archived');
  current = await seedVersion(track.id, 'current');
  await setStatus(current.version, 'published');
  draft = await seedVersion(track.id, 'next');
  app = createApp({
    auth,
    lessonProgress: createLessonProgressStore(database.db),
    logStream: { write: (line: string) => logs.push(line) },
  });
  await asApi();
});
after(async () => {
  await app.close();
  await database.close();
});

function sign(sub: string) {
  return new SignJWT({ role: 'authenticated' })
    .setProtectedHeader({ alg: 'ES256', kid })
    .setSubject(sub)
    .setIssuer(issuer)
    .setAudience('authenticated')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(privateKey);
}

type Request = {
  key?: string | null;
  body?: object;
  payload?: string;
  contentType?: string;
  query?: string;
  token?: string;
};
async function put(
  sub: string | null,
  lessonId: string,
  {
    key = randomUUID(),
    body = { status: 'completed' },
    payload,
    contentType,
    query = '',
    token,
  }: Request = {},
  target = app,
) {
  return target.inject({
    method: 'PUT',
    url: `/v1/lessons/${lessonId}/progress${query}`,
    headers: {
      ...(sub && { authorization: `Bearer ${token ?? (await sign(sub))}` }),
      ...(key !== null && { 'idempotency-key': key }),
      ...(contentType && { 'content-type': contentType }),
    },
    payload: payload ?? body,
  });
}

// Reads run as the fixture owner, then return to the API role.
async function owner<T>(fn: () => Promise<T>) {
  await asOwner();
  try {
    return await fn();
  } finally {
    await asApi();
  }
}
const count = (table: string, userId?: string) =>
  owner(async () => {
    const { rows } = await database.client.query<{ n: number }>(
      `select count(*)::int as n from ${table}${userId ? ' where user_id = $1' : ''}`,
      userId ? [userId] : [],
    );
    return rows[0].n;
  });
const newUser = () =>
  owner(async () => {
    const id = randomUUID();
    await database.client.query('insert into auth.users (id) values ($1)', [
      id,
    ]);
    return id;
  });
async function expectProblem(
  response: Awaited<ReturnType<typeof put>>,
  status: number,
  code: string,
) {
  assert.equal(response.statusCode, status, response.body);
  const body = response.json();
  assert.equal(body.code, code);
  assert.equal(typeof body.requestId, 'string');
  return body;
}

test('401 without a valid token', async () => {
  await expectProblem(
    await put(null, current.items['lesson-one']),
    401,
    'unauthorized',
  );
  await expectProblem(
    await put(database.userA, current.items['lesson-one'], {
      token: 'invalid',
    }),
    401,
    'unauthorized',
  );
});

test('400 for an invalid id, key or body, without echoing input', async () => {
  const lesson = current.items['lesson-one'];
  const secretKey = 'sensitive-key-value';
  const cases: [string, Request, string][] = [
    ['not-a-uuid', { key: secretKey }, 'params.id'],
    [lesson, { key: null }, 'headers.idempotency-key'],
    [lesson, { key: 'short' }, 'headers.idempotency-key'],
    [lesson, { key: 'has space and more' }, 'headers.idempotency-key'],
    [
      lesson,
      {
        key: secretKey,
        payload: '{"status":',
        contentType: 'application/json',
      },
      'body',
    ],
    [
      lesson,
      { key: secretKey, payload: 'completed', contentType: 'text/plain' },
      'body',
    ],
    [
      lesson,
      { key: secretKey, payload: 'x', contentType: 'application/xml' },
      'body',
    ],
    [
      lesson,
      { key: secretKey, payload: '', contentType: 'application/json' },
      'body',
    ],
    [
      lesson,
      { key: secretKey, body: { status: 'completed', userId: database.userB } },
      'body',
    ],
    [lesson, { key: secretKey, body: { status: 'incomplete' } }, 'body.status'],
  ];
  for (const [id, request, path] of cases) {
    const response = await put(database.userA, id, request);
    const body = await expectProblem(response, 400, 'invalid_request');
    assert.ok(
      body.details.some((detail: { path: string }) => detail.path === path),
      `${path}: ${response.body}`,
    );
    for (const value of [secretKey, database.userB, 'not-a-uuid', 'short']) {
      assert.ok(!response.body.includes(value), response.body);
    }
  }
  assert.equal(await count('public.lesson_progress', database.userA), 0);
});

test('503 when lesson progress storage is not configured', async () => {
  const bare = createApp({ auth, logStream: { write: () => undefined } });
  try {
    await expectProblem(
      await put(database.userA, current.items['lesson-one'], {}, bare),
      503,
      'service_unavailable',
    );
  } finally {
    await bare.close();
  }
});

test('404 for items that are not lessons in the published version', async () => {
  const user = await newUser();
  const key = 'refused-key-1';
  for (const lesson of [
    current.items.task,
    draft.items['lesson-one'],
    archived.items['lesson-one'],
    randomUUID(),
  ]) {
    await expectProblem(
      await put(user, lesson, { key }),
      404,
      'lesson_not_found',
    );
  }
  assert.equal(await count('public.lesson_progress', user), 0);
  assert.equal(
    await count('lesson_progress_private.idempotency_keys', user),
    0,
  );
});

test('403 for locked and unknown stages, recording nothing', async () => {
  const user = await newUser();
  const key = 'refused-key-2';
  await expectProblem(
    await put(user, current.items['lesson-three'], { key }),
    403,
    'stage_locked',
  );
  await expectProblem(
    await put(user, current.items['lesson-four'], { key }),
    403,
    'stage_access_unknown',
  );
  assert.equal(await count('public.lesson_progress', user), 0);
  assert.equal(
    await count('lesson_progress_private.idempotency_keys', user),
    0,
  );
  // The refused key is still free.
  const retried = await put(user, current.items['lesson-one'], { key });
  assert.equal(retried.statusCode, 200);
});

test('200 records one self-reported, unverified completion and awards nothing', async () => {
  const lesson = current.items['lesson-one'];
  const progressBefore = await count('public.stage_progress');
  const key = randomUUID();
  const responses = await Promise.all(
    Array.from({ length: 5 }, () => put(database.userA, lesson, { key })),
  );
  for (const response of responses) {
    assert.equal(response.statusCode, 200, response.body);
    assert.equal(response.body, responses[0].body);
  }
  const { body } = responses[0];
  assert.ok(body.includes('"evidenceSource":"self_report"'));
  assert.ok(body.includes('"verificationStatus":"unverified"'));
  const parsed = lessonProgressResponseSchema.parse(JSON.parse(body));
  assert.equal(parsed.lessonId, lesson);
  assert.deepEqual(parsed.stageAccess, { state: 'available' });
  assert.equal(await count('public.lesson_progress', database.userA), 1);

  const replay = await put(database.userA, lesson, { key });
  assert.equal(replay.body, body);
  const fresh = await put(database.userA, lesson);
  assert.equal(fresh.statusCode, 200);
  assert.equal(fresh.body, body);
  assert.equal(await count('public.lesson_progress', database.userA), 1);

  assert.equal(await count('public.stage_progress'), progressBefore);
  assert.equal(
    await createStageAccessStore(database.db).get(
      database.userA,
      current.version,
      current.stages.second,
    ),
    'locked',
  );
});

test('409 when a key is reused for another lesson', async () => {
  const key = randomUUID();
  const first = await put(database.userA, current.items['lesson-one'], {
    key,
  });
  assert.equal(first.statusCode, 200);
  await expectProblem(
    await put(database.userA, current.items['lesson-two'], { key }),
    409,
    'idempotency_key_reused',
  );
  assert.equal(await count('public.lesson_progress', database.userA), 1);
});

// #101 AC24: a stored key is honoured for 24 hours; an older one is a new
// request, which for a lesson returns the same body and stores the key again.
test('200 with the same body when a key aged 25 hours is replayed (#101)', async () => {
  const user = await newUser();
  const lesson = current.items['lesson-one'];
  const key = randomUUID();
  const first = await put(user, lesson, { key });
  assert.equal(first.statusCode, 200, first.body);
  const keyRow = () =>
    owner(
      async () =>
        (
          await database.client.query<{ fresh: boolean }>(
            `select created_at > now() - interval '1 minute' as fresh
               from lesson_progress_private.idempotency_keys
              where user_id = $1 and idempotency_key = $2`,
            [user, key],
          )
        ).rows,
    );
  await owner(() =>
    database.client.query(
      `update lesson_progress_private.idempotency_keys
          set created_at = now() - interval '25 hours'
        where user_id = $1 and idempotency_key = $2`,
      [user, key],
    ),
  );
  assert.deepEqual(await keyRow(), [{ fresh: false }]);
  const replay = await put(user, lesson, { key });
  assert.equal(replay.statusCode, 200, replay.body);
  assert.equal(replay.body, first.body);
  assert.equal(await count('public.lesson_progress', user), 1);
  assert.deepEqual(
    await keyRow(),
    [{ fresh: true }],
    'the expired key is stored again as a new request',
  );
});

test("another learner cannot affect or see A's completion", async () => {
  const lesson = current.items['lesson-one'];
  const key = randomUUID();
  const mine = await put(database.userA, lesson, { key });
  assert.equal(mine.statusCode, 200);
  const stored = () =>
    owner(
      async () =>
        (
          await database.client.query(
            'select * from public.lesson_progress where user_id = $1',
            [database.userA],
          )
        ).rows,
    );
  const before = await stored();

  // B may use A's key for another lesson, since keys are scoped per learner.
  const theirs = await put(database.userB, current.items['lesson-two'], {
    key,
    query: `?userId=${database.userA}`,
  });
  assert.equal(theirs.statusCode, 200, theirs.body);
  assert.equal(theirs.json().lessonId, current.items['lesson-two']);
  assert.deepEqual(await stored(), before);
  assert.equal(await count('public.lesson_progress', database.userB), 1);

  await expectProblem(
    await put(database.userB, lesson, {
      body: { status: 'completed', userId: database.userA },
    }),
    400,
    'invalid_request',
  );

  const visible = await database.client.transaction(async (tx) => {
    await tx.exec('set local role authenticated');
    await tx.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: database.userB, role: 'authenticated' }),
    ]);
    return (
      await tx.query<{ user_id: string }>(
        'select user_id from public.lesson_progress',
      )
    ).rows;
  });
  assert.ok(visible.length > 0);
  assert.ok(visible.every((row) => row.user_id === database.userB));
});

test('500 on storage failure, logged without the key, body or token', async () => {
  const key = 'logged-key-must-not-appear';
  const failing: LessonProgressStore = {
    complete: async (_user, _lesson, idempotencyKey) => {
      throw new Error(`failed with ${idempotencyKey}`);
    },
  };
  const broken = createApp({
    auth,
    lessonProgress: failing,
    logStream: { write: (line: string) => logs.push(line) },
  });
  try {
    logs.length = 0;
    const token = await sign(database.userA);
    const response = await put(
      database.userA,
      current.items['lesson-one'],
      { key, token },
      broken,
    );
    await expectProblem(response, 500, 'internal_error');
    const output = logs.join('');
    assert.ok(output.includes('lesson_progress_failed'));
    for (const value of [key, token, '"status"']) {
      assert.ok(!output.includes(value), value);
    }
  } finally {
    await broken.close();
  }
});
