import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import * as databasePackage from '@elzero/database';
import { createAdminRoleStore } from '@elzero/database';
import { createTestDatabase } from '@elzero/database/testing';
import * as shared from '@elzero/shared';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
} from 'jose';
import { createApp, type AppOptions } from './app.js';

// #39 (39a) AC4, AC11, AC12, AC14, AC15 and the analytics part of AC16:
// GET /v1/admin/analytics inside the authenticated /v1 plugin.
// Contract (beyond the spec):
// - createApp takes `analytics`, the store from createAnalyticsStore(db)
//   (see packages/database/src/analytics.test.ts: read(actor, { asOf,
//   weeks })), and decides "admin" with adminRoles.myRoles(actor).admin,
//   as the admin action routes do, before it parses the query.
// - The route passes its own clock as asOf and the parsed weeks (default
//   12), and answers 200 with analyticsResponseSchema.
// - A store error with code 'unavailable' is 503 analytics_unavailable and
//   one with code 'forbidden' is 403 forbidden; anything else is 500.
// Most tests run the real stores and migrations (PGlite); the error tests
// use a stub analytics store.
const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
const email = 'admin.private@example.test';
const providerName = 'Salma Provider';
const timeZone = 'Africa/Cairo';
const githubUrl = 'https://github.com/learner-private/work-private';
const itemKeys = ['html.lesson-01', 'html.assignment-01', 'css.lesson-01'];
let privateKey: CryptoKey;
let auth: AppOptions['auth'];
let database: Awaited<ReturnType<typeof createTestDatabase>>;
const ids: Record<string, string> = {};
let versionId = '';

type App = ReturnType<typeof createApp>;
type Res = Awaited<ReturnType<App['inject']>>;
type Json = Record<string, unknown>;
type Options = { asOf: Date; weeks: number };
type Store = { read(actor: string, options: Options): Promise<unknown> };

const sign = (sub: string) =>
  new SignJWT({
    role: 'authenticated',
    email,
    user_metadata: { full_name: providerName, name: providerName },
    app_metadata: { provider: 'github' },
  })
    .setProtectedHeader({ alg: 'ES256', kid })
    .setSubject(sub)
    .setIssuer(issuer)
    .setAudience('authenticated')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(privateKey);
async function call(
  app: App,
  query: string,
  sub: string | null,
  headers: Record<string, string> = {},
): Promise<Res> {
  return app.inject({
    method: 'GET',
    url: `/v1/admin/analytics${query}`,
    headers: {
      ...headers,
      ...(sub && { authorization: `Bearer ${await sign(sub)}` }),
    },
  });
}
function problem(res: Res, status: number, code: string) {
  assert.equal(res.statusCode, status, res.body);
  const body = res.json() as Json;
  assert.equal(body.code, code, res.body);
  assert.ok(body.requestId, 'requestId');
  assert.equal(typeof body.message, 'string');
}
const withoutRequestId = (res: Res) => {
  const body = res.json() as Json;
  delete body.requestId;
  return { status: res.statusCode, body };
};
const loose = (options: Record<string, unknown>) =>
  options as unknown as AppOptions;
const responseSchema = () => {
  const value = (shared as unknown as Record<string, unknown>)
    .analyticsResponseSchema as
    { safeParse(v: unknown): { success: boolean } } | undefined;
  assert.ok(value && typeof value.safeParse === 'function', 'response schema');
  return value;
};
function realStore(db: unknown = database.db): Store {
  const create = (databasePackage as Record<string, unknown>)
    .createAnalyticsStore;
  assert.equal(typeof create, 'function', 'createAnalyticsStore export');
  return (create as (db: unknown) => Store)(db);
}
// The real stores; every analytics read is recorded.
function realApp(log: string[] = [], analytics: Store = realStore()) {
  const calls: { actor: string; options: Options }[] = [];
  const app = createApp(
    loose({
      auth,
      adminRoles: createAdminRoleStore(database.db),
      analytics: {
        read: (actor: string, options: Options) => {
          calls.push({ actor, options });
          return analytics.read(actor, options);
        },
      },
      logStream: { write: (line: string) => void log.push(line) },
    }),
  );
  return { app, calls };
}
const failingStore = (error: unknown): Store => ({
  read: async () => {
    throw error;
  },
});

before(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: 'ES256' };
  auth = { issuer, keys: createLocalJWKSet({ keys: [jwk] }) };
  database = await createTestDatabase();
  const q = (text: string, params: unknown[] = []) =>
    database.client.query<Record<string, unknown>>(text, params);
  const one = async (text: string, params: unknown[] = []) =>
    String((await q(text, params)).rows[0].id);
  const track = await one(
    "insert into public.tracks (key) values ('front-end') returning id",
  );
  versionId = await one(
    "insert into public.content_versions (track_id, label) values ($1, 'v1') returning id",
    [track],
  );
  const stages: Record<string, string> = {};
  for (const [index, key] of ['html', 'css'].entries())
    stages[key] = await one(
      `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
        values ($1, $2, $3, $2) returning id`,
      [versionId, key, index + 1],
    );
  const items: Record<string, string> = {};
  for (const [position, key] of itemKeys.entries())
    items[key] = await one(
      `insert into public.content_items
        (stage_version_id, content_version_id, item_key, kind, position, title_en)
        values ($1, $2, $3, $4, $5, $3) returning id`,
      [
        stages[key.split('.')[0]],
        versionId,
        key,
        key.includes('assignment') ? 'assignment' : 'lesson',
        position + 1,
      ],
    );
  await q(
    "update public.content_versions set status = 'published' where id = $1",
    [versionId],
  );
  const user = async (name: string, days: number) => {
    const id = randomUUID();
    ids[name] = id;
    await q('insert into auth.users (id) values ($1)', [id]);
    await q(
      `insert into public.profiles (user_id, created_at, updated_at)
       values ($1, now() - make_interval(days => $2), now())`,
      [id, days],
    );
    return id;
  };
  for (const name of ['admin', 'otherAdmin', 'moderator'])
    await q(
      'insert into admin_private.role_grants (user_id, role) values ($1, $2)',
      [await user(name, 400), name === 'moderator' ? 'moderator' : 'admin'],
    );
  for (const role of ['editor', 'publisher'])
    await q(
      'insert into content_admin.grants (user_id, role) values ($1, $2)',
      [await user(role, 400), role],
    );
  await q('insert into manual_review_private.reviewers (user_id) values ($1)', [
    await user('reviewer', 400),
  ]);
  await user('learner', 400);
  // Ten learners in one cohort, with a time zone and a GitHub link stored.
  for (let i = 0; i < 10; i++) {
    const id = await user(`cohort${i}`, 40);
    await q(
      `insert into public.user_preferences
         (user_id, onboarding_completed_at, time_zone)
       values ($1, now() - interval '39 days', $2)`,
      [id, timeZone],
    );
    await q(
      `insert into public.lesson_progress (user_id, content_version_id, content_item_id,
         stage_version_id, evidence_source, verification_status, completed_at)
       values ($1, $2, $3, $4, 'self_report', 'unverified', now() - interval '38 days')`,
      [id, versionId, items['html.lesson-01'], stages.html],
    );
    await q(
      `insert into public.assignment_submissions (user_id, content_version_id, content_item_id,
         stage_version_id, status, evidence_source, verification_status, github_url, created_at)
       values ($1, $2, $3, $4, 'submitted', 'github_url', 'unverified', $5,
         now() - interval '30 days')`,
      [id, versionId, items['html.assignment-01'], stages.html, githubUrl],
    );
  }
});
after(() => database.close());

// --- 401 / 503 / cache -------------------------------------------------------------

test('the analytics route is 401 without a valid token and reaches no store', async () => {
  const { app, calls } = realApp();
  assert.equal((await call(app, '', null)).statusCode, 401);
  const forged = await app.inject({
    method: 'GET',
    url: '/v1/admin/analytics',
    headers: { authorization: 'Bearer invalid' },
  });
  assert.equal(forged.statusCode, 401);
  assert.equal(calls.length, 0);
});

test('AC15: without a database the route is 503 service_unavailable', async () => {
  for (const options of [
    { auth, logStream: { write: () => undefined } },
    {
      auth,
      adminRoles: createAdminRoleStore(database.db),
      analytics: null,
      logStream: { write: () => undefined },
    },
  ])
    problem(
      await call(createApp(loose(options)), '', ids.admin),
      503,
      'service_unavailable',
    );
});

test('analytics responses are private, no-store, refusals included', async () => {
  const { app } = realApp();
  for (const [query, sub] of [
    ['', ids.admin],
    ['?weeks=0', ids.admin],
    ['', ids.learner],
  ]) {
    const res = await call(app, query, sub);
    const cache = String(res.headers['cache-control']);
    assert.match(cache, /private/, `${query} ${res.statusCode}`);
    assert.match(cache, /no-store/, `${query} ${res.statusCode}`);
  }
});

// --- AC4: admin only ------------------------------------------------------------------

test('AC4: learners and every non-admin role get one identical 403 before the query is parsed', async () => {
  const { app, calls } = realApp();
  const seen = new Set<string>();
  for (const name of [
    'learner',
    'editor',
    'publisher',
    'reviewer',
    'moderator',
  ])
    for (const query of ['', '?weeks=5', '?weeks=abc&asOf=x', '?weeks=99']) {
      const res = await call(app, query, ids[name]);
      problem(res, 403, 'forbidden');
      seen.add(JSON.stringify(withoutRequestId(res)));
      assert.ok(!res.body.includes('weeks'), `${name}: no query detail`);
    }
  const stranger = await call(app, '?weeks=abc', randomUUID());
  problem(stranger, 403, 'forbidden');
  seen.add(JSON.stringify(withoutRequestId(stranger)));
  assert.equal(seen.size, 1, 'one identical body');
  assert.equal(calls.length, 0, 'the analytics store is never called');
});

// --- AC12: query checks -------------------------------------------------------------

test('AC12: weeks outside 1 to 26, a non-integer, a repeated key or any other key is 400, echoing nothing', async () => {
  const marker = 'zz-private-marker';
  const { app, calls } = realApp();
  for (const query of [
    '?weeks=0',
    '?weeks=27',
    '?weeks=1.5',
    `?weeks=${marker}`,
    '?weeks=',
    '?weeks=-2',
    '?weeks=3&weeks=4',
    `?${marker}=1`,
    '?weeks=5&asOf=2020-01-01T00:00:00Z',
    '?asOf=2020-01-01T00:00:00Z',
    '?minCell=1',
    '?inactiveDays=7',
  ]) {
    const res = await call(app, query, ids.admin);
    problem(res, 400, 'invalid_request');
    const body = res.json() as Json;
    for (const detail of (body.details as Json[] | undefined) ?? [])
      assert.deepEqual(Object.keys(detail).sort(), ['code', 'path'], query);
    assert.ok(!res.body.includes(marker), `${query}: no echo`);
    assert.ok(!res.body.includes('2020-01-01'), `${query}: no echo`);
  }
  assert.equal(calls.length, 0, 'the store is never called');
});

test('AC12: the route passes its own clock and the parsed weeks, never a client time', async () => {
  const { app, calls } = realApp();
  const startedAt = Date.now();
  const res = await call(app, '', ids.admin, {
    date: 'Thu, 01 Jan 2015 00:00:00 GMT',
    'x-as-of': '2015-01-01T00:00:00Z',
  });
  const endedAt = Date.now();
  assert.equal(res.statusCode, 200, res.body);
  const five = await call(app, '?weeks=5', ids.admin);
  assert.equal(five.statusCode, 200, five.body);
  assert.equal((await call(app, '?weeks=26', ids.admin)).statusCode, 200);
  assert.equal((await call(app, '?weeks=1', ids.admin)).statusCode, 200);
  assert.deepEqual(
    calls.map((c) => c.options.weeks),
    [12, 5, 26, 1],
  );
  assert.deepEqual(
    calls.map((c) => c.actor),
    [ids.admin, ids.admin, ids.admin, ids.admin],
  );
  const asOf = calls[0].options.asOf;
  assert.ok(asOf instanceof Date, 'asOf is a Date');
  assert.ok(
    asOf.getTime() >= startedAt - 1000 && asOf.getTime() <= endedAt + 1000,
    'asOf is the server clock',
  );
  const generatedAt = Date.parse(String((res.json() as Json).generatedAt));
  assert.ok(
    generatedAt >= startedAt - 1000 && generatedAt <= endedAt + 1000,
    'generatedAt is the server clock',
  );
  for (const body of [res.json(), five.json()] as Json[]) {
    const activation = body.activation as { cohorts: unknown[] };
    const retention = body.retention as { cohorts: unknown[] };
    assert.ok(retention.cohorts.length <= 12);
    assert.ok(activation.cohorts.length <= 12);
  }
  assert.ok(
    (five.json().retention as { cohorts: unknown[] }).cohorts.length <= 5,
  );
  assert.ok(
    (five.json().activation as { cohorts: unknown[] }).cohorts.length <= 5,
  );
});

// --- AC11: response ------------------------------------------------------------------

// Every string in a JSON value with the key that holds it.
function strings(value: unknown, key = ''): [string, string][] {
  if (typeof value === 'string') return [[key, value]];
  if (Array.isArray(value)) return value.flatMap((item) => strings(item, key));
  if (value && typeof value === 'object')
    return Object.entries(value).flatMap(([k, item]) => strings(item, k));
  return [];
}

test('AC11: the response is the strict shared shape with no identifier, time zone or fine timestamp', async () => {
  const { app } = realApp();
  const res = await call(app, '', ids.admin);
  assert.equal(res.statusCode, 200, res.body);
  const body = res.json() as Json;
  assert.equal(responseSchema().safeParse(body).success, true, res.body);
  assert.equal(body.eventSchemaVersion, 1);
  assert.equal(body.minCell, 5);
  assert.equal(body.inactiveDays, 14);
  for (const key of [
    'eventSchemaVersion',
    'generatedAt',
    'minCell',
    'inactiveDays',
    'activation',
    'retention',
    'stages',
    'excludedOtherVersion',
  ])
    assert.ok(key in body, `${key} present`);
  for (const key of Object.keys(body))
    assert.ok(
      [
        'eventSchemaVersion',
        'generatedAt',
        'minCell',
        'inactiveDays',
        'activation',
        'retention',
        'version',
        'stages',
        'excludedOtherVersion',
      ].includes(key),
      `unexpected key ${key}`,
    );
  assert.deepEqual(
    (body.stages as { key: string }[]).map((s) => s.key),
    ['html', 'css'],
  );
  const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
  for (const [key, text] of strings(body)) {
    assert.ok(!uuid.test(text), `${key}: no uuid`);
    if (/\d{4}-\d{2}-\d{2}T/.test(text))
      assert.equal(key, 'generatedAt', `${key}: only generatedAt is a time`);
    if (/^\d{4}-\d{2}-\d{2}$/.test(text))
      assert.equal(key, 'weekStart', `${key}: only week starts are dates`);
  }
  for (const value of [
    ...Object.values(ids),
    versionId,
    timeZone,
    githubUrl,
    'github.com',
    email,
    providerName,
    ...itemKeys,
  ])
    assert.ok(!res.body.includes(value), `response contains ${value}`);
});

// --- AC14: rate limit ----------------------------------------------------------------

test('AC14: the 11th read by one admin in 60 s is 429 with Retry-After; another admin is unaffected', async () => {
  const { app, calls } = realApp();
  for (let i = 1; i <= 10; i++)
    assert.equal((await call(app, '', ids.admin)).statusCode, 200, `read ${i}`);
  const limited = await call(app, '', ids.admin);
  problem(limited, 429, 'rate_limited');
  const retryAfter = Number(limited.headers['retry-after']);
  assert.ok(
    Number.isInteger(retryAfter) && retryAfter >= 1 && retryAfter <= 60,
    `Retry-After ${limited.headers['retry-after']}`,
  );
  assert.equal(calls.length, 10, 'the limited read reaches no store');
  assert.equal((await call(app, '', ids.otherAdmin)).statusCode, 200);
});

// --- AC15 / AC16: failures and logs --------------------------------------------------

test('AC15/AC16: a store error is 500 internal_error and logs only admin_analytics_failed', async () => {
  const marker = 'zz-private-db-detail';
  const log: string[] = [];
  const { app } = realApp(
    log,
    failingStore(new Error(`failed for ${ids.admin}: ${marker}`)),
  );
  const res = await call(app, '?weeks=7', ids.admin);
  problem(res, 500, 'internal_error');
  assert.ok(!res.body.includes(marker));
  const logged = log.join('\n');
  assert.match(logged, /admin_analytics_failed/);
  for (const value of [marker, ids.admin, email, providerName, 'weeks=7'])
    assert.ok(!logged.includes(value), `log contains ${value}`);
});

test('AC15: a store unavailable error and real conflicting publications are 503 analytics_unavailable', async () => {
  const { app } = realApp(
    [],
    failingStore(Object.assign(new Error('x'), { code: 'unavailable' })),
  );
  problem(await call(app, '', ids.admin), 503, 'analytics_unavailable');
  const forbidden = realApp(
    [],
    failingStore(Object.assign(new Error('x'), { code: 'forbidden' })),
  );
  problem(await call(forbidden.app, '', ids.admin), 403, 'forbidden');

  const conflicting = await createTestDatabase();
  try {
    const q = (text: string, params: unknown[] = []) =>
      conflicting.client.query<{ id: string }>(text, params);
    const track = (
      await q(
        "insert into public.tracks (key) values ('front-end') returning id",
      )
    ).rows[0].id;
    for (const label of ['v1', 'v2']) {
      const version = (
        await q(
          'insert into public.content_versions (track_id, label) values ($1, $2) returning id',
          [track, label],
        )
      ).rows[0].id;
      await q(
        "update public.content_versions set status = 'published' where id = $1",
        [version],
      );
    }
    await q(
      `insert into admin_private.role_grants (user_id, role) values ($1, 'admin')`,
      [conflicting.userA],
    );
    const log: string[] = [];
    const app2 = createApp(
      loose({
        auth,
        adminRoles: createAdminRoleStore(conflicting.db),
        analytics: realStore(conflicting.db),
        logStream: { write: (line: string) => void log.push(line) },
      }),
    );
    problem(
      await call(app2, '', conflicting.userA),
      503,
      'analytics_unavailable',
    );
    assert.ok(!log.join('\n').includes(conflicting.userA));
  } finally {
    await conflicting.close();
  }
});

test('AC16: successful reads log no user id, query value or response body', async () => {
  const log: string[] = [];
  const { app } = realApp(log);
  const res = await call(app, '?weeks=7', ids.admin);
  assert.equal(res.statusCode, 200, res.body);
  await call(app, '', ids.learner);
  assert.ok(log.length > 0, 'logs were captured');
  const logged = log.join('\n');
  for (const value of [
    ids.admin,
    ids.learner,
    'weeks=7',
    'signedUp',
    'excludedOtherVersion',
    'dropoutRate',
    email,
    providerName,
    'Bearer',
  ])
    assert.ok(!logged.includes(value), `log contains ${value}`);
});
