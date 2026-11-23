import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createLessonNoteStore, type LessonNoteStore } from '@elzero/database';
import { createTestDatabase } from '@elzero/database/testing';
import {
  lessonNoteConflictDetailsSchema,
  lessonNoteResponseSchema,
} from '@elzero/shared';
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
// Every note text in this file contains the marker, so no log may contain it.
const marker = 'Private-Note-Marker-5521';
const lesson = 'css.lesson-01';
const empty = { text: '', version: 0, reviewLater: false, updatedAt: null };
let privateKey: CryptoKey;
let auth: AppOptions['auth'];
let database: Awaited<ReturnType<typeof createTestDatabase>>;
let app: ReturnType<typeof createApp>;
const logs: string[] = [];
const logStream = { write: (line: string) => logs.push(line) };

// "css" is available, "locked" requires "css" and "absent" has no reviewed
// rule, so its access is unknown.
const layout: Record<string, [key: string, kind: string][]> = {
  css: [
    ['css.lesson-01', 'lesson'],
    ['css.lesson-02', 'lesson'],
    ['css.assignment-01', 'assignment'],
  ],
  locked: [['locked.lesson-01', 'lesson']],
  absent: [['absent.lesson-01', 'lesson']],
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
      `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
        values ($1, $2, $3, $2) returning id`,
      [version, stage, index + 1],
    );
  }
  for (const stage of ['css', 'locked']) {
    await client.query(
      "insert into public.stage_prerequisite_rules values ($1, $2, 'reviewed')",
      [version, stages[stage]],
    );
  }
  await client.query(
    'insert into public.stage_prerequisites values ($1, $2, $3)',
    [version, stages.locked, stages.css],
  );
  let position = 0;
  for (const [stage, entries] of Object.entries(layout)) {
    for (const [key, kind] of entries) {
      await client.query(
        `insert into public.content_items
          (stage_version_id, content_version_id, item_key, kind, position, title_en)
          values ($1, $2, $3, $4, $5, $3)`,
        [stages[stage], version, key, kind, ++position],
      );
    }
  }
  await client.query(
    "update public.content_versions set status = 'published' where id = $1",
    [version],
  );
  app = createApp({
    auth,
    notes: createLessonNoteStore(database.db),
    logStream,
  });
  await client.exec('set session authorization elzero_api');
});
after(async () => {
  await app.close();
  await database.close();
  // Checked last, after every route in this file has logged.
  assert.equal(logs.join('\n').includes(marker), false);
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
  key?: string;
  sub?: string | null;
  body?: unknown;
  payload?: string;
  headers?: Record<string, string>;
};
async function call(
  method: 'GET' | 'PUT',
  { key = lesson, sub = database.userA, body, payload, headers = {} }: Request,
  target = app,
) {
  return target.inject({
    method,
    url: `/v1/lessons/${key}/notes`,
    headers: sub
      ? { ...headers, authorization: `Bearer ${await sign(sub)}` }
      : headers,
    ...(body !== undefined && { payload: body as object }),
    ...(payload !== undefined && { payload }),
  });
}
const read = (request: Request = {}, target?: typeof app) =>
  call('GET', request, target);
const save = (request: Request = {}, target?: typeof app) =>
  call('PUT', request, target);

test("A's note is never visible to B", async () => {
  const text = `A thinks ${marker}`;
  const saved = await save({
    body: { text, reviewLater: true, baseVersion: 0 },
  });
  assert.equal(saved.statusCode, 200, saved.body);
  const note = lessonNoteResponseSchema.parse(saved.json()).note;
  assert.equal(note.text, text);
  assert.equal(note.version, 1);
  assert.equal(note.reviewLater, true);
  assert.ok(note.updatedAt);
  assert.deepEqual((await read()).json(), { note });

  const responses = [await read({ sub: database.userB })];
  assert.equal(responses[0].statusCode, 200);
  assert.deepEqual(responses[0].json(), { note: empty });
  // B's save on the same key bases on B's own (empty) note, never A's.
  responses.push(
    await save({
      sub: database.userB,
      body: { text: 'B writes', reviewLater: false, baseVersion: 1 },
    }),
  );
  assert.equal(responses[1].statusCode, 409);
  assert.deepEqual(responses[1].json().details, { note: empty });
  responses.push(
    await save({
      sub: database.userB,
      body: { text: 'B writes', reviewLater: false, baseVersion: 0 },
    }),
  );
  assert.equal(responses[2].statusCode, 200);
  assert.equal(responses[2].json().note.text, 'B writes');
  responses.push(await read({ sub: database.userB }));
  assert.equal(responses[3].json().note.text, 'B writes');
  for (const response of responses) {
    assert.equal(response.body.includes(marker), false);
  }
  assert.equal((await read()).json().note.text, text);
});

test('a stale base gets 409 note_conflict with the server note', async () => {
  const response = await save({
    body: { text: `Stale ${marker}`, reviewLater: false, baseVersion: 0 },
  });
  assert.equal(response.statusCode, 409);
  const body = response.json();
  assert.deepEqual(Object.keys(body).sort(), [
    'code',
    'details',
    'message',
    'requestId',
  ]);
  assert.equal(body.code, 'note_conflict');
  const { note } = lessonNoteConflictDetailsSchema.parse(body.details);
  assert.equal(note.text, `A thinks ${marker}`);
  assert.equal(note.version, 1);
  assert.equal(note.reviewLater, true);
  assert.equal((await read()).json().note.text, `A thinks ${marker}`);
});

test('invalid bodies get 400 invalid_request without echoing values', async () => {
  const echo = 'Echo-Marker-8812';
  const valid = { text: `x ${marker}`, reviewLater: false, baseVersion: 1 };
  const invalid: Request[] = [
    { body: { ...valid, userId: database.userB } },
    { body: { ...valid, [echo]: echo } },
    { body: { ...valid, version: 5 } },
    { body: { ...valid, text: 'x'.repeat(20001) } },
    { body: { ...valid, text: `${echo}\u0000` } },
    { body: { ...valid, baseVersion: -1 } },
    { body: { ...valid, reviewLater: echo } },
    { body: { text: echo } },
    { body: [echo] },
    {
      payload: `{"text":"${echo}"`,
      headers: { 'content-type': 'application/json' },
    },
    { payload: '', headers: { 'content-type': 'application/json' } },
    { payload: `text=${echo}`, headers: { 'content-type': 'text/plain' } },
    {},
  ];
  for (const request of invalid) {
    const response = await save(request);
    const label = JSON.stringify(request).slice(0, 80);
    assert.equal(response.statusCode, 400, label);
    const body = response.json();
    assert.equal(body.code, 'invalid_request', label);
    assert.ok(Array.isArray(body.details), label);
    for (const detail of body.details) {
      assert.deepEqual(Object.keys(detail).sort(), ['code', 'path'], label);
    }
    for (const value of [echo, marker, database.userB, 'xxxxxxxx']) {
      assert.equal(response.body.includes(value), false, label);
    }
  }
  assert.equal((await read()).json().note.version, 1);
});

test('20000 characters are accepted', async () => {
  const text = `${marker}${'y'.repeat(20000 - marker.length)}`;
  const response = await save({
    key: 'css.lesson-02',
    body: { text, reviewLater: false, baseVersion: 0 },
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().note.text.length, 20000);
});

test('a locked stage gets 403, and an unknown one is served', async () => {
  for (const response of [
    await read({ key: 'locked.lesson-01' }),
    await save({
      key: 'locked.lesson-01',
      body: { text: marker, reviewLater: false, baseVersion: 0 },
    }),
  ]) {
    assert.equal(response.statusCode, 403);
    assert.equal(response.json().code, 'stage_locked');
    assert.equal('details' in response.json(), false);
  }
  const unknown = await save({
    key: 'absent.lesson-01',
    body: { text: `Unknown ${marker}`, reviewLater: false, baseVersion: 0 },
  });
  assert.equal(unknown.statusCode, 200);
  assert.equal((await read({ key: 'absent.lesson-01' })).statusCode, 200);
});

test('assignment, unknown and malformed keys get 404', async () => {
  for (const key of [
    'css.assignment-01',
    'css.lesson-99',
    'Not%20A%20Key',
    'Upper.Lesson-01',
  ]) {
    for (const response of [
      await read({ key }),
      await save({
        key,
        body: { text: marker, reviewLater: false, baseVersion: 0 },
      }),
    ]) {
      assert.equal(response.statusCode, 404, key);
      assert.equal(response.json().code, 'lesson_not_found', key);
    }
  }
});

test('requests without a valid token get 401', async () => {
  for (const response of [
    await read({ sub: null }),
    await save({
      sub: null,
      body: { text: marker, reviewLater: false, baseVersion: 0 },
    }),
    await read({
      sub: null,
      headers: { authorization: 'Bearer not-a-token' },
    }),
  ]) {
    assert.equal(response.statusCode, 401);
    assert.equal(response.json().code, 'unauthorized');
  }
});

test('without a note store GET and PUT return 503', async () => {
  const unconfigured = createApp({ auth, logStream });
  try {
    for (const response of [
      await read({}, unconfigured),
      await save(
        { body: { text: marker, reviewLater: false, baseVersion: 0 } },
        unconfigured,
      ),
    ]) {
      assert.equal(response.statusCode, 503);
      assert.equal(response.json().code, 'service_unavailable');
    }
  } finally {
    await unconfigured.close();
  }
});

test('a failing store returns 500 and logs only a fixed category', async () => {
  const failure = 'relation lesson_notes is broken';
  const failing: LessonNoteStore = {
    get: async () => {
      throw new Error(failure);
    },
    save: async () => {
      throw new Error(failure);
    },
  };
  const before = logs.length;
  const broken = createApp({ auth, notes: failing, logStream });
  try {
    for (const response of [
      await read({}, broken),
      await save(
        { body: { text: `Lost ${marker}`, reviewLater: true, baseVersion: 1 } },
        broken,
      ),
    ]) {
      assert.equal(response.statusCode, 500);
      assert.equal(response.json().code, 'internal_error');
      assert.equal(response.body.includes(failure), false);
      assert.equal(response.body.includes(marker), false);
    }
    const written = logs.slice(before).join('\n');
    assert.match(written, /"category":"lesson_note_failed"/);
    assert.equal(written.includes(marker), false);
    assert.equal(written.includes(failure), false);
    assert.equal(written.includes(database.userA), false);
  } finally {
    await broken.close();
  }
});
