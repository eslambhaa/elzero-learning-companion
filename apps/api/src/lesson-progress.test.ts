import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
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
let archived: Version;

const asApi = () =>
  database.client.exec('set session authorization elzero_api');
const asOwner = () =>
  database.client.exec('set session authorization postgres');

// Seeds a version while it is a draft: "base" has no prerequisites, "second"
// requires "base", and "absent" has no reviewed rule.
async function seedVersion(
  trackId: string,
  label: string,
  extra: string[] = [],
): Promise<Version> {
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
    ...extra.map((key) => ['base', key, 'lesson']),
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
  // Each non-published version also has a lesson key of its own (#81b).
  archived = await seedVersion(track.id, 'old', ['archived-only']);
  await setStatus(archived.version, 'published');
  await setStatus(archived.version, 'archived');
  current = await seedVersion(track.id, 'current');
  await setStatus(current.version, 'published');
  await seedVersion(track.id, 'next', ['draft-only']);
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
// #81b AC9: the route takes the lesson key.
async function put(
  sub: string | null,
  lessonKey: string,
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
    url: `/v1/lessons/${encodeURIComponent(lessonKey)}/progress${query}`,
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

// The ids a response must never carry.
const privateIds = () => [
  ...Object.values(current.items),
  ...Object.values(current.stages),
  current.version,
];
const tableCounts = async (userId: string) => ({
  progress: await count('public.lesson_progress', userId),
  stageProgress: await count('public.stage_progress', userId),
  xp: await count('public.xp_ledger', userId),
  streak: await count('public.streak_days', userId),
});

test('401 without a valid token', async () => {
  await expectProblem(await put(null, 'lesson-one'), 401, 'unauthorized');
  await expectProblem(
    await put(database.userA, 'lesson-one', { token: 'invalid' }),
    401,
    'unauthorized',
  );
});

test('#81b AC9: 400 for an invalid lesson key, idempotency key or body, without echoing input', async () => {
  const lesson = 'lesson-one';
  const secretKey = 'sensitive-key-value';
  const cases: [string, Request, string][] = [
    ['Not A Key', { key: secretKey }, 'params.'],
    ['UPPER-CASE', { key: secretKey }, 'params.'],
    ['-leading', { key: secretKey }, 'params.'],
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
  for (const [key, request, path] of cases) {
    const response = await put(database.userA, key, request);
    const body = await expectProblem(response, 400, 'invalid_request');
    assert.ok(
      body.details.some((detail: { path: string }) =>
        path.endsWith('.')
          ? detail.path.startsWith(path)
          : detail.path === path,
      ),
      `${path}: ${response.body}`,
    );
    for (const value of [
      secretKey,
      database.userB,
      'Not A Key',
      'UPPER-CASE',
      'short',
    ]) {
      assert.ok(!response.body.includes(value), response.body);
    }
  }
  assert.equal(await count('public.lesson_progress', database.userA), 0);
});

test('503 when lesson progress storage is not configured', async () => {
  const bare = createApp({ auth, logStream: { write: () => undefined } });
  try {
    await expectProblem(
      await put(database.userA, 'lesson-one', {}, bare),
      503,
      'service_unavailable',
    );
  } finally {
    await bare.close();
  }
});

test('#81b AC9: 404 for keys that are not lessons in the published version, and for UUIDs', async () => {
  const user = await newUser();
  const key = 'refused-key-1';
  for (const lesson of [
    'task',
    'draft-only',
    'archived-only',
    'nope',
    // A UUID is a well-formed key, but no lesson has it as its key.
    current.items['lesson-one'],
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

test('#81b AC9: 403 stage_locked for a locked stage, recording nothing', async () => {
  const user = await newUser();
  const key = 'refused-key-2';
  const body = await expectProblem(
    await put(user, 'lesson-three', { key }),
    403,
    'stage_locked',
  );
  assert.equal(body.code, 'stage_locked');
  assert.equal(await count('public.lesson_progress', user), 0);
  assert.equal(
    await count('lesson_progress_private.idempotency_keys', user),
    0,
  );
  // The refused key is still free.
  const retried = await put(user, 'lesson-one', { key });
  assert.equal(retried.statusCode, 200, retried.body);
});

test('#81b AC9 (Q2 default): an unknown stage records the completion and says so', async () => {
  const user = await newUser();
  const key = randomUUID();
  const response = await put(user, 'lesson-four', { key });
  assert.equal(response.statusCode, 200, response.body);
  assert.ok(!response.body.includes('stage_access_unknown'));
  const parsed = lessonProgressResponseSchema.parse(response.json());
  assert.equal((parsed as Record<string, unknown>).lessonKey, 'lesson-four');
  assert.deepEqual(parsed.stageAccess, { state: 'unknown' });
  assert.equal(parsed.progress.evidenceSource, 'self_report');
  assert.equal(parsed.progress.verificationStatus, 'unverified');
  assert.deepEqual(await tableCounts(user), {
    progress: 1,
    stageProgress: 0,
    xp: 0,
    streak: 0,
  });
  const replay = await put(user, 'lesson-four', { key });
  assert.equal(replay.body, response.body);
});

test('#81b AC9/AC10: 200 records one self-reported, unverified completion by key and awards nothing', async () => {
  const lesson = 'lesson-one';
  const progressBefore = await count('public.stage_progress');
  const key = randomUUID();
  logs.length = 0;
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
  const json = JSON.parse(body);
  assert.deepEqual(Object.keys(json).sort(), [
    'lessonKey',
    'progress',
    'stageAccess',
  ]);
  const parsed = lessonProgressResponseSchema.parse(json);
  assert.equal((parsed as Record<string, unknown>).lessonKey, lesson);
  assert.deepEqual(parsed.stageAccess, { state: 'available' });
  for (const id of privateIds()) assert.ok(!body.includes(id), id);
  assert.equal(await count('public.lesson_progress', database.userA), 1);

  const replay = await put(database.userA, lesson, { key });
  assert.equal(replay.body, body);
  const fresh = await put(database.userA, lesson);
  assert.equal(fresh.statusCode, 200);
  assert.equal(fresh.body, body);
  assert.deepEqual(await tableCounts(database.userA), {
    progress: 1,
    stageProgress: 0,
    xp: 0,
    streak: 0,
  });

  assert.equal(await count('public.stage_progress'), progressBefore);
  assert.equal(
    await createStageAccessStore(database.db).get(
      database.userA,
      current.version,
      current.stages.second,
    ),
    'locked',
  );
  // The idempotency key and the body stay out of the log.
  const output = logs.join('');
  assert.ok(!output.includes(key), 'idempotency key logged');
  assert.ok(!output.includes('"status":"completed"'), 'body logged');
});

test('#81b AC9: 409 when a key is reused for another lesson', async () => {
  const key = randomUUID();
  const first = await put(database.userA, 'lesson-one', { key });
  assert.equal(first.statusCode, 200);
  await expectProblem(
    await put(database.userA, 'lesson-two', { key }),
    409,
    'idempotency_key_reused',
  );
  assert.equal(await count('public.lesson_progress', database.userA), 1);
});

// #101 AC24: a stored key is honoured for 24 hours; an older one is a new
// request, which for a lesson returns the same body and stores the key again.
test('200 with the same body when a key aged 25 hours is replayed (#101)', async () => {
  const user = await newUser();
  const lesson = 'lesson-one';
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
  const key = randomUUID();
  const mine = await put(database.userA, 'lesson-one', { key });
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
  const theirs = await put(database.userB, 'lesson-two', {
    key,
    query: `?userId=${database.userA}`,
  });
  assert.equal(theirs.statusCode, 200, theirs.body);
  assert.equal(theirs.json().lessonKey, 'lesson-two');
  assert.deepEqual(await stored(), before);
  assert.equal(await count('public.lesson_progress', database.userB), 1);

  await expectProblem(
    await put(database.userB, 'lesson-one', {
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

test('#81b AC9: the store gets the lesson key, and the 31st write in a window is limited before the store', async () => {
  const calls: string[] = [];
  const counting = {
    complete: async (_user: string, lesson: string) => {
      calls.push(lesson);
      return { outcome: 'not_found' as const };
    },
  } as unknown as LessonProgressStore;
  const limited = createApp({
    auth,
    lessonProgress: counting,
    logStream: { write: () => undefined },
  });
  try {
    const user = await newUser();
    for (let n = 0; n < 30; n++) {
      const response = await put(
        user,
        'html.lesson-01',
        { key: `limit-key-${n}` },
        limited,
      );
      assert.equal(response.statusCode, 404, response.body);
    }
    await expectProblem(
      await put(user, 'html.lesson-01', { key: 'limit-key-30' }, limited),
      429,
      'rate_limited',
    );
    assert.equal(calls.length, 30);
    assert.ok(calls.every((lesson) => lesson === 'html.lesson-01'));
  } finally {
    await limited.close();
  }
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
      'lesson-one',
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

test('#81b AC10: the lesson routes in app.ts never reference XP, streak or stage progress', () => {
  const source = readFileSync(new URL('./app.ts', import.meta.url), 'utf8');
  const start = source.indexOf("v1.put('/lessons/");
  assert.ok(start > 0, 'the progress route');
  const end = source.indexOf("/notes'", start);
  assert.ok(end > start, 'the notes routes follow');
  const routes = source
    .slice(start, end)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
  assert.match(routes, /\/lessons\/:\w+\/progress/);
  assert.match(routes, /contentKeySchema/, 'the key is validated');
  assert.doesNotMatch(routes, /lessonIdSchema/);
  assert.doesNotMatch(routes, /stage_access_unknown/);
  for (const name of [
    /xp_private/,
    /streak_private/,
    /recordVerifiedActivity/,
    /stage_progress/,
    /stageProgress/,
    /\bxp\b/i,
    /\bstreak\b/i,
    /\brewards\b/i,
  ])
    assert.doesNotMatch(routes, name, String(name));
});

// --- #187 item 3 (job 187c): a lesson key reused by a new publication ----------
// Spec .abdy/jobs/81/spec-final.md L1. The body may carry the `instance` the
// lesson read gave; one that is not the published item's is refused as
// 409 lesson_changed and nothing is written. Without it, nothing changes.

const instanceOf = (itemId: string) =>
  createHash('sha256')
    .update(`elzero-lesson-instance:${itemId}`)
    .digest('hex')
    .slice(0, 32);
const keyRows = (userId: string) =>
  count('lesson_progress_private.idempotency_keys', userId);

test('187c AC2: a matching instance records as today (200, one self-report, 0 XP, no streak)', async () => {
  const user = await newUser();
  const key = randomUUID();
  const instance = instanceOf(current.items['lesson-one']);
  const response = await put(user, 'lesson-one', {
    key,
    body: { status: 'completed', instance },
  });
  assert.equal(response.statusCode, 200, response.body);
  const parsed = lessonProgressResponseSchema.parse(response.json());
  assert.equal(parsed.lessonKey, 'lesson-one');
  assert.equal(parsed.progress.evidenceSource, 'self_report');
  assert.equal(parsed.progress.verificationStatus, 'unverified');
  assert.deepEqual(parsed.stageAccess, { state: 'available' });
  assert.ok(!response.body.includes(instance), 'the instance is not echoed');
  assert.deepEqual(await tableCounts(user), {
    progress: 1,
    stageProgress: 0,
    xp: 0,
    streak: 0,
  });
  const replay = await put(user, 'lesson-one', {
    key,
    body: { status: 'completed', instance },
  });
  assert.equal(replay.body, response.body);
});

test('187c AC3: a stale instance answers 409 lesson_changed, writes nothing and leaves the key for a valid retry', async () => {
  const user = await newUser();
  const key = randomUUID();
  logs.length = 0;
  for (const stale of [
    // The page was rendered from the archived publication of the same key.
    instanceOf(archived.items['lesson-one']),
    // Or it is another lesson's instance.
    instanceOf(current.items['lesson-two']),
  ]) {
    const response = await put(user, 'lesson-one', {
      key,
      body: { status: 'completed', instance: stale },
    });
    const body = await expectProblem(response, 409, 'lesson_changed');
    assert.equal(typeof body.message, 'string');
    assert.ok(!response.body.includes(stale), 'the instance is not echoed');
    for (const id of privateIds()) assert.ok(!response.body.includes(id), id);
  }
  assert.deepEqual(await tableCounts(user), {
    progress: 0,
    stageProgress: 0,
    xp: 0,
    streak: 0,
  });
  assert.equal(await keyRows(user), 0, 'no idempotency record is consumed');
  const retried = await put(user, 'lesson-one', {
    key,
    body: {
      status: 'completed',
      instance: instanceOf(current.items['lesson-one']),
    },
  });
  assert.equal(retried.statusCode, 200, retried.body);
  assert.equal(await count('public.lesson_progress', user), 1);
  // AC6: the key, instance and body stay out of the log.
  const output = logs.join('');
  assert.ok(!output.includes(key), 'idempotency key logged');
  for (const stale of [
    instanceOf(archived.items['lesson-one']),
    instanceOf(current.items['lesson-two']),
    instanceOf(current.items['lesson-one']),
  ])
    assert.ok(!output.includes(stale), 'instance logged');
  assert.ok(!output.includes('"status":"completed"'), 'body logged');
});

test('187c AC4: without an instance the write behaves exactly as today', async () => {
  const user = await newUser();
  const key = randomUUID();
  const response = await put(user, 'lesson-two', { key });
  assert.equal(response.statusCode, 200, response.body);
  assert.deepEqual(Object.keys(response.json()).sort(), [
    'lessonKey',
    'progress',
    'stageAccess',
  ]);
  assert.equal(await count('public.lesson_progress', user), 1);
  assert.equal(await keyRows(user), 1);
  // A locked stage is still refused as before.
  await expectProblem(
    await put(user, 'lesson-three', { key: randomUUID() }),
    403,
    'stage_locked',
  );
});

test('187c: a malformed instance is a 400 at body.instance, echoing nothing and storing nothing', async () => {
  const user = await newUser();
  const good = instanceOf(current.items['lesson-one']);
  for (const instance of [
    good.toUpperCase(),
    good.slice(0, 31),
    `${good}0`,
    current.items['lesson-one'],
    '',
    42,
    null,
  ]) {
    const response = await put(user, 'lesson-one', {
      body: { status: 'completed', instance },
    });
    const body = await expectProblem(response, 400, 'invalid_request');
    assert.ok(
      body.details.some(
        (detail: { path: string }) => detail.path === 'body.instance',
      ),
      response.body,
    );
    if (typeof instance === 'string' && instance.length > 0)
      assert.ok(!response.body.includes(instance), response.body);
  }
  assert.equal(await count('public.lesson_progress', user), 0);
  assert.equal(await keyRows(user), 0);
});

test('187c: the store gets the instance as its fourth argument, and undefined without one', async () => {
  const calls: unknown[][] = [];
  const recording = {
    complete: async (...args: unknown[]) => {
      calls.push(args);
      return { outcome: 'lesson_changed' as const };
    },
  } as unknown as LessonProgressStore;
  const stubbed = createApp({
    auth,
    lessonProgress: recording,
    logStream: { write: () => undefined },
  });
  try {
    const user = await newUser();
    const instance = instanceOf(current.items['lesson-one']);
    await expectProblem(
      await put(
        user,
        'lesson-one',
        { key: 'instance-key-1', body: { status: 'completed', instance } },
        stubbed,
      ),
      409,
      'lesson_changed',
    );
    await put(user, 'lesson-one', { key: 'instance-key-2' }, stubbed);
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[0], [
      user,
      'lesson-one',
      'instance-key-1',
      instance,
    ]);
    assert.equal(calls[1]![3], undefined);
  } finally {
    await stubbed.close();
  }
});

test('187c AC6: a storage failure with an instance logs neither the instance, key, body nor token', async () => {
  const instance = instanceOf(current.items['lesson-one']);
  const key = 'logged-key-with-instance';
  const failing = {
    complete: async (...args: unknown[]) => {
      throw new Error(`failed with ${args.join(' ')}`);
    },
  } as unknown as LessonProgressStore;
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
      'lesson-one',
      { key, token, body: { status: 'completed', instance } },
      broken,
    );
    await expectProblem(response, 500, 'internal_error');
    const output = logs.join('');
    assert.ok(output.includes('lesson_progress_failed'));
    for (const value of [key, token, instance, '"status"'])
      assert.ok(!output.includes(value), value);
  } finally {
    await broken.close();
  }
});
