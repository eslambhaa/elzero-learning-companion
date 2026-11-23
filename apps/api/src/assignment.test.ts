import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { createAssignmentStore, type AssignmentStore } from '@elzero/database';
import { createTestDatabase } from '@elzero/database/testing';
import { assignmentResponseSchema } from '@elzero/shared';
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
const cssGroup = 'css.assignments-01-04';
const uuidPattern =
  /[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/gi;
let privateKey: CryptoKey;
let auth: AppOptions['auth'];
let database: Awaited<ReturnType<typeof createTestDatabase>>;
let app: ReturnType<typeof createApp>;
const logs: string[] = [];

// "css" is available, "locked" requires "css" and "absent" has no reviewed
// rule, so its access is unknown.
const layout: Record<string, [key: string, kind: string][]> = {
  css: [
    ['css.lesson-01', 'lesson'],
    ['css.assignment-01', 'assignment'],
    ['css.assignment-02', 'assignment'],
  ],
  locked: [['locked.assignment-01', 'assignment']],
  absent: [['absent.assignment-01', 'assignment']],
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
  const group = await id(
    `insert into public.assignment_groups (content_version_id, stage_version_id, group_key,
      position, first_lesson, last_lesson, title_en)
      values ($1, $2, 'css.assignments-01-04', 1, 1, 4, 'Elements And Naming') returning id`,
    [version, stages.css],
  );
  let position = 0;
  for (const [stage, entries] of Object.entries(layout)) {
    for (const [key, kind] of entries) {
      const item = await id(
        `insert into public.content_items
          (stage_version_id, content_version_id, item_key, kind, position, title_en)
          values ($1, $2, $3, $4, $5, $6) returning id`,
        [stages[stage], version, key, kind, ++position, `Title of ${key}`],
      );
      for (const url of [
        `https://elzero.org/${key}`,
        'https://www.youtube.com/watch?v=x',
      ]) {
        await client.query(
          `insert into public.source_links
            (content_item_id, content_version_id, url, source_name, retrieved_on)
            values ($1, $2, $3, 'Elzero Web School', '2026-11-21')`,
          [item, version, url],
        );
      }
      if (key === 'css.assignment-01')
        await client.query(
          'insert into public.assignment_group_items values ($1, $2, $3)',
          [item, version, group],
        );
    }
  }
  await client.query(
    "update public.content_versions set status = 'published' where id = $1",
    [version],
  );
  app = createApp({
    auth,
    assignments: createAssignmentStore(database.db),
    logStream: { write: (line: string) => logs.push(line) },
  });
  await client.exec('set session authorization elzero_api');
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

async function get(
  key: string,
  sub: string | null = database.userA,
  target = app,
) {
  return target.inject({
    method: 'GET',
    url: `/v1/assignments/${key}`,
    headers: sub ? { authorization: `Bearer ${await sign(sub)}` } : {},
  });
}

test('401 without a token', async () => {
  const response = await get('css.assignment-01', null);
  assert.equal(response.statusCode, 401);
  assert.equal(response.json().code, 'unauthorized');
});

test('200 with the group and the elzero.org source, without ids', async () => {
  const response = await get('css.assignment-01');
  assert.equal(response.statusCode, 200, response.body);
  const body = assignmentResponseSchema.parse(response.json());
  assert.deepEqual(body, {
    assignment: {
      key: 'css.assignment-01',
      titleAr: null,
      titleEn: 'Title of css.assignment-01',
      source: {
        url: 'https://elzero.org/css.assignment-01',
        sourceName: 'Elzero Web School',
        retrievedOn: '2026-11-21',
        attributionNote: null,
      },
    },
    course: { key: 'css', titleAr: 'css secret-ar-title', titleEn: 'css' },
    group: {
      key: cssGroup,
      position: 1,
      titleAr: null,
      titleEn: 'Elements And Naming',
      firstLesson: 1,
      lastLesson: 4,
    },
    latestSubmission: null,
  });
  assert.equal(response.body.match(uuidPattern), null);
});

test('200 with the latest submission as the only id', async () => {
  const store = createAssignmentStore(database.db);
  const user = database.userB;
  for (const githubUrl of [
    'https://github.com/owner/first',
    'https://github.com/owner/second',
  ]) {
    await store.submit(
      user,
      { assignmentKey: 'css.assignment-01', githubUrl },
      randomUUID(),
    );
  }
  const response = await get('css.assignment-01', user);
  assert.equal(response.statusCode, 200, response.body);
  const body = assignmentResponseSchema.parse(response.json());
  assert.ok(body.latestSubmission);
  assert.equal(
    body.latestSubmission.githubUrl,
    'https://github.com/owner/second',
  );
  assert.deepEqual(response.body.match(uuidPattern), [
    body.latestSubmission.id,
  ]);
  // Another learner sees none of it.
  const other = assignmentResponseSchema.parse(
    (await get('css.assignment-01')).json(),
  );
  assert.equal(other.latestSubmission, null);
});

test('200 with a null group for an ungrouped assignment and an unknown stage', async () => {
  for (const key of ['css.assignment-02', 'absent.assignment-01']) {
    const response = await get(key);
    assert.equal(response.statusCode, 200, key);
    assert.equal(assignmentResponseSchema.parse(response.json()).group, null);
  }
});

test('404 assignment_not_found for lessons, unknown and malformed keys', async () => {
  for (const key of [
    'css.lesson-01',
    'css.assignment-99',
    'Not%20A%20Key',
    '..%2Fx',
    'CSS.assignment-01',
  ]) {
    const response = await get(key);
    assert.equal(response.statusCode, 404, key);
    assert.equal(response.json().code, 'assignment_not_found');
  }
});

test('403 stage_locked without any assignment data', async () => {
  const response = await get('locked.assignment-01');
  assert.equal(response.statusCode, 403);
  assert.equal(response.json().code, 'stage_locked');
  for (const text of ['Title of', 'elzero.org', 'secret-ar-title', 'locked.']) {
    assert.ok(!response.body.includes(text), text);
  }
});

test('503 without a store', async () => {
  const bare = createApp({ auth, logStream: { write: () => undefined } });
  try {
    const response = await get('css.assignment-01', database.userA, bare);
    assert.equal(response.statusCode, 503);
    assert.equal(response.json().code, 'service_unavailable');
  } finally {
    await bare.close();
  }
});

test('500 on store failure, with only a category in the error log', async () => {
  const failing: AssignmentStore = {
    get: async () => {
      throw new Error('boom css.assignment-01');
    },
    submit: async () => {
      throw new Error('unused');
    },
    getSubmission: async () => {
      throw new Error('unused');
    },
  };
  const broken = createApp({
    auth,
    assignments: failing,
    logStream: { write: (line: string) => logs.push(line) },
  });
  try {
    logs.length = 0;
    const response = await get('css.assignment-01', database.userA, broken);
    assert.equal(response.statusCode, 500);
    assert.equal(response.json().code, 'internal_error');
    const failure = logs.filter((line) => line.includes('"level":50'));
    assert.equal(failure.length, 1);
    assert.ok(failure[0].includes('assignment_failed'));
    for (const text of ['assignment-01', 'boom', database.userA])
      assert.ok(!failure[0].includes(text), text);
    assert.ok(!logs.some((line) => line.includes('Bearer')));
  } finally {
    await broken.close();
  }
});
