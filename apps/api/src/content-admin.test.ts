import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { createContentAdminStore } from '@elzero/database';
import { createTestDatabase } from '@elzero/database/testing';
import { contentImportMaxBytes, contentImportSchema } from '@elzero/shared';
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
          'select action from content_admin.audit order by occurred_at, id',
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
        'select action, operator_name, target_user_id from content_admin.audit where target_user_id = $1 order by occurred_at, id',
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
