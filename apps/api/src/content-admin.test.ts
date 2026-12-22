import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import {
  createContentAdminStore,
  createLessonProgressStore,
  createLessonStore,
  createProgressStore,
  createRoadmapStore,
} from '@elzero/database';
import { createTestDatabase } from '@elzero/database/testing';
import {
  contentAdminEventSchema,
  contentImportMaxBytes,
  contentImportSchema,
} from '@elzero/shared';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createApp } from './app.js';

const base = '/v1/admin/content-versions';
const issuer = 'https://project-ref.supabase.co/auth/v1';
const noBaseline = { baselineId: null, baselineRevision: null };
const read = (path: string): unknown =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const snapshot = contentImportSchema.parse({
  label: 'v1',
  inventory: read('../../../content/front-end-development.inventory.json'),
  prerequisites: read(
    '../../../content/front-end-development.prerequisites.json',
  ),
  rights: { status: 'unknown', attribution: null, note: null },
});

let db: Awaited<ReturnType<typeof createTestDatabase>>;
let app: ReturnType<typeof createApp>;
let editor: string;
let publisher: string;
let ungranted: string;
let version: string;
const logs: string[] = [];

const asApi = () => db.client.exec('set session authorization elzero_api');
const asOperator = () => db.client.exec('set session authorization postgres');

async function grant(
  userId: string,
  role: 'editor' | 'publisher',
  enabled = true,
) {
  await asOperator();
  try {
    const { rows } = await db.client.query<{ changed: boolean }>(
      'select content_admin.set_grant($1, $2, $3) as changed',
      [userId, role, enabled],
    );
    return rows[0]?.changed;
  } finally {
    await asApi();
  }
}

before(async () => {
  const pair = await generateKeyPair('ES256');
  const jwk = {
    ...(await exportJWK(pair.publicKey)),
    kid: 'local',
    alg: 'ES256',
  };
  const sign = (user: string) =>
    new SignJWT({
      role: 'authenticated',
      user_metadata: { role: 'publisher', editor: true },
    })
      .setProtectedHeader({ alg: 'ES256', kid: 'local' })
      .setSubject(user)
      .setIssuer(issuer)
      .setAudience('authenticated')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(pair.privateKey);
  db = await createTestDatabase();
  const unknown = randomUUID();
  await db.client.query('insert into auth.users (id) values ($1)', [unknown]);
  [editor, publisher, ungranted] = await Promise.all([
    sign(db.userA),
    sign(db.userB),
    sign(unknown),
  ]);
  await grant(db.userA, 'editor');
  await grant(db.userB, 'publisher');
  app = createApp({
    auth: { issuer, keys: createLocalJWKSet({ keys: [jwk] }) },
    contentAdmin: createContentAdminStore(db.db),
    logStream: { write: (line: string) => logs.push(line) },
  });
});
after(async () => {
  await app?.close();
  await db?.close();
});

function call(
  token: string | null,
  resource = '',
  payload?: object | string,
  headers: Record<string, string> = {},
) {
  return app.inject({
    method: payload === undefined ? 'GET' : 'POST',
    url: base + resource,
    headers: {
      ...(token && { authorization: `Bearer ${token}` }),
      ...(typeof payload === 'string' && {
        'content-type': 'application/json',
      }),
      ...headers,
    },
    payload,
  });
}

test('verified subject, owner-managed grants and database role govern every API operation', async () => {
  assert.equal((await call(null)).statusCode, 401);
  assert.equal((await call('invalid')).statusCode, 401);
  assert.equal((await call(ungranted)).statusCode, 403);
  assert.equal(
    (await call(ungranted, '', snapshot, { 'x-user-id': db.userA })).statusCode,
    403,
  );
  assert.equal((await call(ungranted, `?userId=${db.userA}`)).statusCode, 403);
  assert.equal(
    (await call(ungranted, '', { ...snapshot, userId: db.userA })).statusCode,
    403,
  );
  assert.equal(
    (await call(editor, '', { ...snapshot, userId: db.userB })).statusCode,
    400,
  );
  assert.deepEqual((await call(editor)).json(), {
    roles: { editor: true, publisher: false },
    versions: [],
  });
  assert.deepEqual((await call(publisher)).json().roles, {
    editor: false,
    publisher: true,
  });
  assert.equal((await call(publisher, '', snapshot)).statusCode, 403);
  assert.equal((await call(editor, `/${randomUUID()}`)).statusCode, 404);
  assert.equal((await call(editor, '/invalid-id')).statusCode, 400);
});

test('ungranted and publisher-only requests are rejected before import parsing', async () => {
  const tooLarge = JSON.stringify({ bad: 'x'.repeat(contentImportMaxBytes) });
  for (const input of ['{"bad"', tooLarge]) {
    assert.equal((await call(null, '', input)).statusCode, 401);
    for (const user of [ungranted, publisher]) {
      const response = await call(user, '', input);
      assert.equal(response.statusCode, 403);
      assert.equal(response.json().code, 'forbidden');
    }
  }
});

test('invalid, malformed and oversized requests leave no draft or audit event', async () => {
  const bad = structuredClone(snapshot);
  const privateMarker = 'other-private-track';
  bad.prerequisites.trackKey = privateMarker;
  bad.rights.status = 'documented';
  const invalid = await call(editor, '', bad);
  assert.equal(invalid.statusCode, 400);
  assert.deepEqual(invalid.json().details, {
    fields: { prerequisites: 'invalidPrerequisites', note: 'evidenceRequired' },
  });
  assert.equal(invalid.body.includes(privateMarker), false);
  assert.equal(logs.join('').includes(privateMarker), false);
  const inventory = await call(editor, '', { ...snapshot, inventory: {} });
  assert.equal(inventory.statusCode, 400);
  assert.deepEqual(inventory.json().details, {
    fields: { inventory: 'invalidInventory' },
  });
  assert.equal((await call(editor, '', '{"bad"')).statusCode, 400);
  const tooLarge = JSON.stringify({ bad: 'x'.repeat(contentImportMaxBytes) });
  assert.equal((await call(editor, '', tooLarge)).statusCode, 413);
  assert.deepEqual((await call(editor)).json().versions, []);
  await asOperator();
  try {
    assert.deepEqual(
      (
        await db.client.query(
          'select action from content_admin.audit order by seq',
        )
      ).rows,
      [{ action: 'grant' }, { action: 'grant' }],
    );
    assert.equal(
      (await db.client.query('select id from public.tracks')).rows.length,
      0,
    );
  } finally {
    await asApi();
  }
});

test('separate editor review and publisher publication project one immutable release', async () => {
  const first = await Promise.all([
    call(editor, '', snapshot),
    call(editor, '', snapshot),
  ]);
  assert.deepEqual(
    first.map((response) => response.statusCode).sort(),
    [201, 409],
  );
  version = first.find((response) => response.statusCode === 201)?.json().id;
  const detail = (await call(editor, `/${version}`)).json();
  assert.equal(detail.baseline, null);
  assert.equal(detail.reviewed, false);
  assert.ok(detail.incompleteCourses.length > 0);
  assert.ok(
    detail.changes.some(
      (change: { entity: string }) => change.entity === 'prerequisite',
    ),
  );
  assert.equal((await call(ungranted, `/${version}`)).statusCode, 403);
  assert.equal(
    (await call(publisher, `/${version}/review`, noBaseline)).statusCode,
    403,
  );
  assert.equal(
    (await call(editor, `/${version}/publish`, noBaseline)).statusCode,
    403,
  );
  assert.equal(
    (await call(publisher, `/${version}/publish`, noBaseline)).statusCode,
    409,
  );
  const reviews = await Promise.all([
    call(editor, `/${version}/review`, noBaseline),
    call(editor, `/${version}/review`, noBaseline),
  ]);
  assert.deepEqual(
    reviews.map((response) => response.statusCode).sort(),
    [200, 409],
  );
  const publishes = await Promise.all([
    call(publisher, `/${version}/publish`, noBaseline),
    call(publisher, `/${version}/publish`, noBaseline),
  ]);
  assert.deepEqual(
    publishes.map((response) => response.statusCode).sort(),
    [200, 409],
  );
  const released = (await call(publisher, `/${version}`)).json();
  assert.equal(released.draft.status, 'published');
  assert.deepEqual(
    released.events.map(
      ({ action, actor }: { action: string; actor: string }) => [action, actor],
    ),
    [
      ['import', db.userA],
      ['review', db.userA],
      ['publish', db.userB],
    ],
  );
  assert.ok(
    released.events.every(({ at }: { at: string }) =>
      Number.isFinite(Date.parse(at)),
    ),
  );
  await asOperator();
  try {
    assert.deepEqual(
      (await db.client.query('select id, status from public.content_versions'))
        .rows,
      [{ id: version, status: 'published' }],
    );
    const stageCount = (
      await db.client.query('select id from public.stage_versions')
    ).rows.length;
    assert.equal(stageCount, snapshot.inventory.courses.length);
    assert.equal(
      (await db.client.query('select id from public.source_links')).rows.length,
      snapshot.inventory.courses
        .flatMap((course) => course.items ?? [])
        .flatMap((item) => item.sources).length,
    );
    assert.equal(
      (await db.client.query('select * from public.stage_prerequisites')).rows
        .length,
      0,
    );
  } finally {
    await asApi();
  }
});

test('two competing releases invalidate one review, and dual-role publication records both events', async () => {
  assert.equal(await grant(db.userA, 'publisher'), true);
  assert.equal(await grant(db.userA, 'publisher'), false);
  await asOperator();
  await db.client.query(
    'insert into public.user_preferences (user_id, daily_minutes_goal) values ($1, 45)',
    [db.userA],
  );
  await asApi();
  const [second, third] = await Promise.all(
    ['v2', 'v3'].map((label) => call(editor, '', { ...snapshot, label })),
  );
  assert.equal(second.statusCode, 201);
  assert.equal(third.statusCode, 201);
  const ids = [second.json().id as string, third.json().id as string];
  const current = (await call(editor, `/${ids[0]}`)).json();
  const baseline = {
    baselineId: current.baseline.id,
    baselineRevision: current.baselineRevision,
  };
  assert.equal(baseline.baselineId, version);
  for (const id of ids) {
    assert.equal(
      (await call(editor, `/${id}/review`, baseline)).statusCode,
      200,
    );
  }
  const replies = await Promise.all(
    ids.map((id) => call(editor, `/${id}/publish`, baseline)),
  );
  assert.deepEqual(
    replies.map((response) => response.statusCode).sort(),
    [200, 409],
  );
  const staleId =
    ids[replies.findIndex((response) => response.statusCode === 409)];
  const updated = (await call(editor, `/${staleId}`)).json();
  assert.equal(updated.reviewed, false);
  assert.equal(
    (await call(editor, `/${staleId}/review`, baseline)).statusCode,
    409,
  );
  const reloaded = {
    baselineId: updated.baseline.id,
    baselineRevision: updated.baselineRevision,
  };
  assert.equal(
    (await call(editor, `/${staleId}/publish`, reloaded)).statusCode,
    409,
  );
  assert.equal(
    (await call(editor, `/${staleId}/review`, reloaded)).statusCode,
    200,
  );
  assert.equal(
    (await call(editor, `/${staleId}/publish`, reloaded)).statusCode,
    200,
  );
  const events = (await call(editor, `/${staleId}`)).json().events;
  assert.deepEqual(
    events.map(({ action }: { action: string }) => action),
    ['import', 'review', 'review', 'publish'],
  );
  assert.ok(events.every(({ actor }: { actor: string }) => actor === db.userA));
  await asOperator();
  try {
    const versions = (
      await db.client.query(
        'select status from public.content_versions order by status',
      )
    ).rows;
    assert.deepEqual(versions, [
      { status: 'archived' },
      { status: 'archived' },
      { status: 'published' },
    ]);
    assert.deepEqual(
      (
        await db.client.query(
          'select daily_minutes_goal from public.user_preferences',
        )
      ).rows,
      [{ daily_minutes_goal: 45 }],
    );
  } finally {
    await asApi();
  }
});

test('privilege revocation applies to later requests, and storage failures hide private input', async () => {
  assert.equal(await grant(db.userB, 'publisher', false), true);
  assert.equal(await grant(db.userB, 'publisher', false), false);
  assert.equal((await call(publisher)).statusCode, 403);
  assert.equal(
    (await call(publisher, `/${version}/publish`, noBaseline)).statusCode,
    403,
  );
  await asOperator();
  try {
    const audit = (
      await db.client.query(
        'select action, operator_name, target_user_id from content_admin.audit where target_user_id = $1 order by seq',
        [db.userB],
      )
    ).rows;
    assert.deepEqual(audit, [
      { action: 'grant', operator_name: 'postgres', target_user_id: db.userB },
      { action: 'revoke', operator_name: 'postgres', target_user_id: db.userB },
    ]);
  } finally {
    await asApi();
  }
  // Force a database permission error without sending anything to a provider.
  await db.client.exec('set role authenticated');
  try {
    const privateMarker = 'private-audit-evidence-marker';
    const response = await call(editor, '', {
      ...snapshot,
      label: privateMarker,
    });
    assert.equal(response.statusCode, 500);
    assert.equal(response.body.includes(privateMarker), false);
    assert.equal(logs.join('').includes(privateMarker), false);
  } finally {
    await asApi();
  }
});

// --- admin-unpublish (spec .abdy/jobs/admin-unpublish/spec.md) ----------------
// A7 and A15: POST /v1/admin/content-versions/:id/withdraw (publisher) and
// /:id/discard (editor) take a strict empty body, answer 200 with the
// content event and map the database outcomes like review and publish. After
// a withdraw, learner reads behave as with no publication. These tests run on
// a database of their own, so the shared state above is untouched.
type Removal = {
  db: Awaited<ReturnType<typeof createTestDatabase>>;
  app: ReturnType<typeof createApp>;
  logs: string[];
  token: (user: string) => Promise<string>;
  users: { editor: string; publisher: string; both: string; none: string };
};
async function removalFixture(): Promise<Removal> {
  const pair = await generateKeyPair('ES256');
  const jwk = {
    ...(await exportJWK(pair.publicKey)),
    kid: 'local',
    alg: 'ES256',
  };
  const token = (user: string) =>
    new SignJWT({ role: 'authenticated' })
      .setProtectedHeader({ alg: 'ES256', kid: 'local' })
      .setSubject(user)
      .setIssuer(issuer)
      .setAudience('authenticated')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(pair.privateKey);
  const fresh = await createTestDatabase();
  const users = {
    editor: fresh.userA,
    publisher: fresh.userB,
    both: randomUUID(),
    none: randomUUID(),
  };
  await fresh.client.query('insert into auth.users (id) values ($1), ($2)', [
    users.both,
    users.none,
  ]);
  for (const [user, role] of [
    [users.editor, 'editor'],
    [users.publisher, 'publisher'],
    [users.both, 'editor'],
    [users.both, 'publisher'],
  ])
    await fresh.client.query('select content_admin.set_grant($1, $2, true)', [
      user,
      role,
    ]);
  const logs: string[] = [];
  const created = createApp({
    auth: { issuer, keys: createLocalJWKSet({ keys: [jwk] }) },
    contentAdmin: createContentAdminStore(fresh.db),
    roadmap: createRoadmapStore(fresh.db),
    lessons: createLessonStore(fresh.db),
    progress: createProgressStore(fresh.db),
    lessonProgress: createLessonProgressStore(fresh.db),
    logStream: { write: (line: string) => logs.push(line) },
  });
  await fresh.client.exec('set session authorization elzero_api');
  return { db: fresh, app: created, logs, token, users };
}
async function closeFixture(fixture: Removal) {
  await fixture.app.close();
  await fixture.db.close();
}
async function inject(
  fixture: Removal,
  user: string | null,
  method: 'GET' | 'POST' | 'PUT',
  url: string,
  payload?: object | string,
  headers: Record<string, string> = {},
) {
  return fixture.app.inject({
    method,
    url,
    headers: {
      ...(user && { authorization: `Bearer ${await fixture.token(user)}` }),
      ...(typeof payload === 'string' && {
        'content-type': 'application/json',
      }),
      ...headers,
    },
    ...(payload !== undefined && { payload }),
  });
}
const remove = (
  fixture: Removal,
  user: string | null,
  id: string,
  action: 'withdraw' | 'discard',
  payload: object | string = {},
) => inject(fixture, user, 'POST', `${base}/${id}/${action}`, payload);
async function importAs(fixture: Removal, user: string, label: string) {
  const response = await inject(fixture, user, 'POST', base, {
    ...snapshot,
    label,
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json().id as string;
}
async function publishAs(fixture: Removal, user: string, label: string) {
  const id = await importAs(fixture, user, label);
  const detail = (await inject(fixture, user, 'GET', `${base}/${id}`)).json();
  const pinned = {
    baselineId: detail.baseline?.id ?? null,
    baselineRevision: detail.baselineRevision,
  };
  for (const step of ['review', 'publish'])
    assert.equal(
      (await inject(fixture, user, 'POST', `${base}/${id}/${step}`, pinned))
        .statusCode,
      200,
      `${step} ${label}`,
    );
  return id;
}
const asOwner = async <T>(fixture: Removal, run: () => Promise<T>) => {
  await fixture.db.client.exec('set session authorization postgres');
  try {
    return await run();
  } finally {
    await fixture.db.client.exec('set session authorization elzero_api');
  }
};
const auditRows = (fixture: Removal) =>
  asOwner(fixture, async () =>
    Number(
      (
        await fixture.db.client.query<{ n: number }>(
          'select count(*)::int n from content_admin.audit',
        )
      ).rows[0]!.n,
    ),
  );
const firstLesson = () => {
  const lesson = snapshot.inventory.courses
    .flatMap((course) => course.items ?? [])
    .filter((item) => item.kind === 'lesson');
  assert.ok(lesson.length >= 2, 'two lessons in the inventory');
  return [lesson[0]!.itemKey, lesson[1]!.itemKey];
};
const errorLines = (logs: string[]) =>
  logs.filter((line) => {
    try {
      return Number(JSON.parse(line).level) >= 40;
    } catch {
      return true;
    }
  });

test('admin-unpublish A15: withdraw answers 200 with the event, then 409; 400, 401, 403 and 404 are refused first; every answer is private and no-store', async () => {
  const fixture = await removalFixture();
  try {
    const { users } = fixture;
    const live = await publishAs(fixture, users.both, 'html test');
    const draft = await importAs(fixture, users.editor, 'a draft');
    const count = await auditRows(fixture);
    const expect = async (
      response: Awaited<ReturnType<typeof inject>>,
      status: number,
      code?: string,
    ) => {
      assert.equal(response.statusCode, status, response.body);
      // A 401 comes from the app-wide auth hook, before the admin routes.
      if (status !== 401)
        assert.equal(response.headers['cache-control'], 'private, no-store');
      if (code) assert.equal(response.json().code, code);
    };
    await expect(await remove(fixture, null, live, 'withdraw'), 401);
    await expect(
      await inject(
        fixture,
        null,
        'POST',
        `${base}/${live}/withdraw`,
        {},
        {
          authorization: 'Bearer invalid',
        },
      ),
      401,
    );
    for (const user of [users.none, users.editor])
      await expect(
        await remove(fixture, user, live, 'withdraw'),
        403,
        'forbidden',
      );
    await expect(
      await remove(fixture, users.publisher, 'not-a-uuid', 'withdraw'),
      400,
      'invalid_request',
    );
    for (const body of [
      { baselineId: null, baselineRevision: null },
      { reason: 'test content' },
      [],
      '"withdraw"',
      '{"bad"',
      'null',
    ])
      await expect(
        await remove(fixture, users.publisher, live, 'withdraw', body),
        400,
        'invalid_request',
      );
    await expect(
      await fixture.app.inject({
        method: 'POST',
        url: `${base}/${live}/withdraw`,
        headers: {
          authorization: `Bearer ${await fixture.token(users.publisher)}`,
        },
      }),
      400,
      'invalid_request',
    );
    await expect(
      await remove(
        fixture,
        users.publisher,
        live,
        'withdraw',
        JSON.stringify({ padding: 'x'.repeat(2000) }),
      ),
      413,
      'payload_too_large',
    );
    await expect(
      await remove(fixture, users.publisher, randomUUID(), 'withdraw'),
      404,
      'not_found',
    );
    await expect(
      await remove(fixture, users.publisher, draft, 'withdraw'),
      409,
      'conflict',
    );
    assert.equal(await auditRows(fixture), count, 'no refusal is recorded');

    const response = await remove(fixture, users.publisher, live, 'withdraw');
    await expect(response, 200);
    const event = contentAdminEventSchema.parse(response.json());
    assert.equal(event.action, 'withdraw');
    assert.equal(event.actor, users.publisher);
    assert.equal(event.baselineId, live);
    assert.equal(await auditRows(fixture), count + 1);
    await expect(
      await remove(fixture, users.publisher, live, 'withdraw'),
      409,
      'conflict',
    );
    const detail = (
      await inject(fixture, users.both, 'GET', `${base}/${live}`)
    ).json();
    assert.equal(detail.draft.status, 'archived');
    assert.deepEqual(
      detail.events.map(({ action }: { action: string }) => action),
      ['import', 'review', 'publish', 'withdraw'],
    );
    const listed = (await inject(fixture, users.both, 'GET', base)).json();
    assert.equal(
      listed.versions.find((v: { id: string }) => v.id === live)?.status,
      'archived',
    );
  } finally {
    await closeFixture(fixture);
  }
});

test('admin-unpublish A15: discard answers 200 with the event, hides the draft and refuses review and publish; 403, 404 and 409 as the spec lists', async () => {
  const fixture = await removalFixture();
  try {
    const { users } = fixture;
    const live = await publishAs(fixture, users.both, 'live');
    const draft = await importAs(fixture, users.editor, 'test upload');
    for (const user of [users.none, users.publisher]) {
      const refused = await remove(fixture, user, draft, 'discard');
      assert.equal(refused.statusCode, 403, refused.body);
      assert.equal(refused.json().code, 'forbidden');
    }
    for (const [id, status] of [
      [randomUUID(), 404],
      [live, 409],
      ['42', 400],
    ] as [string, number][]) {
      const refused = await remove(fixture, users.editor, id, 'discard');
      assert.equal(refused.statusCode, status, `${id}: ${refused.body}`);
    }
    const nonEmpty = await remove(fixture, users.editor, draft, 'discard', {
      confirmed: 'yes',
    });
    assert.equal(nonEmpty.statusCode, 400);

    const response = await remove(fixture, users.editor, draft, 'discard');
    assert.equal(response.statusCode, 200, response.body);
    assert.equal(response.headers['cache-control'], 'private, no-store');
    const event = contentAdminEventSchema.parse(response.json());
    assert.equal(event.action, 'discard');
    assert.equal(event.actor, users.editor);
    assert.equal(event.baselineId, live, 'the baseline when discarded');
    assert.equal(
      (await remove(fixture, users.editor, draft, 'discard')).statusCode,
      409,
    );
    const listed = (await inject(fixture, users.both, 'GET', base)).json();
    assert.ok(!listed.versions.some((v: { id: string }) => v.id === draft));
    assert.equal(
      (await inject(fixture, users.both, 'GET', `${base}/${draft}`)).statusCode,
      404,
    );
    const pinned = (
      await inject(fixture, users.both, 'GET', `${base}/${live}`)
    ).json();
    for (const step of ['review', 'publish'])
      assert.equal(
        (
          await inject(
            fixture,
            users.both,
            'POST',
            `${base}/${draft}/${step}`,
            {
              baselineId: live,
              baselineRevision: pinned.events.at(-1).baselineRevision,
            },
          )
        ).statusCode,
        409,
        step,
      );
  } finally {
    await closeFixture(fixture);
  }
});

test('admin-unpublish A15: the routes answer 503 with no store, and a storage failure logs neither the body nor the id', async () => {
  const fixture = await removalFixture();
  const pair = await generateKeyPair('ES256');
  const jwk = {
    ...(await exportJWK(pair.publicKey)),
    kid: 'local',
    alg: 'ES256',
  };
  const noStore = createApp({
    auth: { issuer, keys: createLocalJWKSet({ keys: [jwk] }) },
    contentAdmin: null,
  });
  try {
    const token = await new SignJWT({ role: 'authenticated' })
      .setProtectedHeader({ alg: 'ES256', kid: 'local' })
      .setSubject(fixture.users.both)
      .setIssuer(issuer)
      .setAudience('authenticated')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(pair.privateKey);
    for (const action of ['withdraw', 'discard']) {
      const response = await noStore.inject({
        method: 'POST',
        url: `${base}/${randomUUID()}/${action}`,
        headers: { authorization: `Bearer ${token}` },
        payload: {},
      });
      assert.equal(response.statusCode, 503, response.body);
      assert.equal(response.json().code, 'service_unavailable');
      assert.equal(response.headers['cache-control'], 'private, no-store');
    }

    const live = await publishAs(fixture, fixture.users.both, 'live');
    const draft = await importAs(fixture, fixture.users.editor, 'draft');
    const marker = 'private-removal-body-marker';
    await remove(fixture, fixture.users.both, live, 'withdraw', {
      note: marker,
    });
    // Force a database permission error, as the test above does.
    await fixture.db.client.exec('set role authenticated');
    try {
      for (const [id, action] of [
        [live, 'withdraw'],
        [draft, 'discard'],
      ] as [string, 'withdraw' | 'discard'][]) {
        const failed = await remove(fixture, fixture.users.both, id, action);
        assert.equal(failed.statusCode, 500, failed.body);
        assert.equal(failed.json().code, 'internal_error');
        assert.equal(failed.body.includes(id), false);
      }
    } finally {
      await fixture.db.client.exec('set session authorization elzero_api');
    }
    const errors = errorLines(fixture.logs);
    assert.ok(errors.length >= 2, 'the failures are logged');
    for (const line of errors) {
      assert.equal(line.includes(marker), false, line);
      assert.equal(line.includes(live), false, line);
      assert.equal(line.includes(draft), false, line);
    }
    assert.equal(fixture.logs.join('').includes(marker), false);
  } finally {
    await noStore.close();
    await closeFixture(fixture);
  }
});

test('admin-unpublish A10: a publish and a withdraw sent together give one 200 and one 409, and at most one publication', async () => {
  const fixture = await removalFixture();
  try {
    const { users } = fixture;
    const live = await publishAs(fixture, users.both, 'live');
    const next = await importAs(fixture, users.both, 'next');
    const detail = (
      await inject(fixture, users.both, 'GET', `${base}/${next}`)
    ).json();
    const pinned = {
      baselineId: detail.baseline.id,
      baselineRevision: detail.baselineRevision,
    };
    assert.equal(
      (
        await inject(
          fixture,
          users.both,
          'POST',
          `${base}/${next}/review`,
          pinned,
        )
      ).statusCode,
      200,
    );
    const replies = await Promise.all([
      remove(fixture, users.both, live, 'withdraw'),
      inject(fixture, users.both, 'POST', `${base}/${next}/publish`, pinned),
    ]);
    assert.deepEqual(
      replies.map((reply) => reply.statusCode).sort(),
      [200, 409],
    );
    const published = await asOwner(fixture, async () =>
      Number(
        (
          await fixture.db.client.query<{ n: number }>(
            "select count(*)::int n from public.content_versions where status = 'published'",
          )
        ).rows[0]!.n,
      ),
    );
    assert.ok(published <= 1);
  } finally {
    await closeFixture(fixture);
  }
});

test('admin-unpublish A7: after a withdraw, learners see no publication: no roadmap, lessons 404, progress without a version, and no progress write', async () => {
  const fixture = await removalFixture();
  try {
    const { users } = fixture;
    const learner = users.none;
    const [lessonKey, otherKey] = firstLesson();
    const live = await publishAs(fixture, users.both, 'html test');
    // Before: the publication is visible (so the checks below are not vacuous).
    const roadmapBefore = await inject(
      fixture,
      learner,
      'GET',
      '/v1/tracks/front-end',
    );
    assert.equal(roadmapBefore.statusCode, 200, roadmapBefore.body);
    assert.notEqual(roadmapBefore.json().version, null);
    assert.equal(
      (await inject(fixture, learner, 'GET', `/v1/lessons/${lessonKey}`))
        .statusCode,
      200,
    );
    const progressBefore = await inject(
      fixture,
      learner,
      'GET',
      '/v1/progress',
    );
    assert.equal(progressBefore.statusCode, 200, progressBefore.body);
    assert.notEqual(progressBefore.json().version, null);
    const rows = () =>
      asOwner(fixture, async () =>
        Number(
          (
            await fixture.db.client.query<{ n: number }>(
              'select count(*)::int n from public.lesson_progress',
            )
          ).rows[0]!.n,
        ),
      );
    const before = await rows();

    assert.equal(
      (await remove(fixture, users.publisher, live, 'withdraw')).statusCode,
      200,
    );

    const roadmap = await inject(
      fixture,
      learner,
      'GET',
      '/v1/tracks/front-end',
    );
    assert.equal(roadmap.statusCode, 200, roadmap.body);
    assert.deepEqual(roadmap.json(), { version: null, stages: [] });
    for (const key of [lessonKey, otherKey]) {
      const lesson = await inject(
        fixture,
        learner,
        'GET',
        `/v1/lessons/${key}`,
      );
      assert.equal(lesson.statusCode, 404, `${key}: ${lesson.body}`);
      assert.equal(lesson.json().code, 'lesson_not_found');
    }
    const progress = await inject(fixture, learner, 'GET', '/v1/progress');
    assert.equal(progress.statusCode, 200, progress.body);
    assert.equal(progress.json().version, null);
    const write = await inject(
      fixture,
      learner,
      'PUT',
      `/v1/lessons/${encodeURIComponent(otherKey)}/progress`,
      { status: 'completed' },
      { 'idempotency-key': randomUUID() },
    );
    assert.equal(write.statusCode, 404, write.body);
    assert.equal(await rows(), before, 'no progress row written');
  } finally {
    await closeFixture(fixture);
  }
});
