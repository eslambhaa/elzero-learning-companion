import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
} from 'jose';
import { createPreferenceStore, type PreferenceStore } from '@elzero/database';
import { createTestDatabase } from '@elzero/database/testing';
import { createApp, type AppOptions } from './app.js';

const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
let privateKey: CryptoKey;
let auth: AppOptions['auth'];
let database: Awaited<ReturnType<typeof createTestDatabase>>;
let app: ReturnType<typeof createApp>;

before(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: 'ES256' };
  auth = { issuer, keys: createLocalJWKSet({ keys: [jwk] }) };
  database = await createTestDatabase();
  app = createApp({
    auth,
    preferences: createPreferenceStore(database.db),
    logStream: { write: () => undefined },
  });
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
  url?: string;
  headers?: Record<string, string>;
  body?: unknown;
  payload?: string;
};
async function call(
  method: 'GET' | 'PATCH',
  sub: string | null,
  { url = '/v1/me/preferences', headers = {}, body, payload }: Request = {},
  target = app,
) {
  return target.inject({
    method,
    url,
    headers: sub
      ? { ...headers, authorization: `Bearer ${await sign(sub)}` }
      : headers,
    ...(body !== undefined && { payload: body as object }),
    ...(payload !== undefined && { payload }),
  });
}
const get = (sub: string | null, request?: Request, target?: typeof app) =>
  call('GET', sub, request, target);
const patch = (sub: string | null, request?: Request, target?: typeof app) =>
  call('PATCH', sub, request, target);
async function rowCount(userId: string) {
  const { rows } = await database.client.query(
    'select 1 from public.user_preferences where user_id = $1',
    [userId],
  );
  return rows.length;
}
async function newUser() {
  const id = randomUUID();
  await database.client.query('insert into auth.users (id) values ($1)', [id]);
  return id;
}
const empty = {
  locale: null,
  theme: null,
  timeZone: null,
  dailyMinutesGoal: null,
  dailyTasksGoal: null,
  onboardingCompletedAt: null,
};
const full = {
  locale: 'ar',
  theme: 'dark',
  timeZone: 'Africa/Cairo',
  dailyMinutesGoal: 45,
  dailyTasksGoal: 3,
};

test("A's PATCH is invisible to B, whose GET returns all nulls", async () => {
  const before = await get(database.userA);
  assert.equal(before.statusCode, 200);
  assert.deepEqual(before.json(), empty);
  assert.equal(await rowCount(database.userA), 0);

  const saved = await patch(database.userA, {
    body: { ...full, completeOnboarding: true },
  });
  assert.equal(saved.statusCode, 200);
  const body = saved.json();
  assert.deepEqual(
    { ...body, onboardingCompletedAt: null },
    {
      ...full,
      onboardingCompletedAt: null,
    },
  );
  assert.ok(!Number.isNaN(Date.parse(body.onboardingCompletedAt)));
  assert.deepEqual((await get(database.userA)).json(), body);

  const responseB = await get(database.userB);
  assert.equal(responseB.statusCode, 200);
  assert.deepEqual(responseB.json(), empty);
  assert.equal(await rowCount(database.userB), 0);
});

test("B cannot change A's row through the query, headers or body", async () => {
  const savedA = (await get(database.userA)).json();
  const attempts: Request[] = [
    { url: `/v1/me/preferences?userId=${database.userA}` },
    { url: `/v1/me/preferences?user_id=${database.userA}` },
    { headers: { 'x-user-id': database.userA } },
  ];
  for (const attempt of attempts) {
    const read = await get(database.userB, attempt);
    assert.equal(read.statusCode, 200);
    assert.equal(read.body.includes('Africa/Cairo'), false);
    const write = await patch(database.userB, {
      ...attempt,
      body: { dailyMinutesGoal: 10 },
    });
    assert.equal(write.statusCode, 200);
    assert.equal(write.json().dailyMinutesGoal, 10);
  }
  for (const key of ['userId', 'user_id', 'id']) {
    const response = await patch(database.userB, {
      body: { dailyMinutesGoal: 20, [key]: database.userA },
    });
    assert.equal(response.statusCode, 400, key);
    assert.equal(response.json().code, 'invalid_request');
    assert.equal(response.body.includes(database.userA), false);
  }
  assert.deepEqual((await get(database.userA)).json(), savedA);
  assert.equal((await get(database.userB)).json().dailyMinutesGoal, 10);
});

test('a partial PATCH changes only the fields sent', async () => {
  const before = (await get(database.userA)).json();
  const response = await patch(database.userA, {
    body: { dailyTasksGoal: 7 },
  });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { ...before, dailyTasksGoal: 7 });
  const theme = await patch(database.userA, { body: { theme: 'light' } });
  assert.deepEqual(theme.json(), {
    ...before,
    dailyTasksGoal: 7,
    theme: 'light',
  });
});

test('identical PATCHes return identical bodies', async () => {
  const user = await newUser();
  const request = { body: { ...full, completeOnboarding: true } };
  const first = await patch(user, request);
  await new Promise((resolve) => setTimeout(resolve, 5));
  const second = await patch(user, request);
  assert.equal(first.statusCode, 200);
  assert.equal(second.statusCode, 200);
  assert.deepEqual(second.json(), first.json());
  assert.equal(await rowCount(user), 1);
});

test('concurrent first PATCHes leave one row', async () => {
  const user = await newUser();
  const responses = await Promise.all([
    patch(user, { body: { ...full, completeOnboarding: true } }),
    patch(user, { body: { ...full, completeOnboarding: true } }),
  ]);
  for (const response of responses) assert.equal(response.statusCode, 200);
  assert.deepEqual(responses[0].json(), responses[1].json());
  assert.equal(await rowCount(user), 1);
});

test('invalid bodies get 400 invalid_request without echoing values', async () => {
  const user = await newUser();
  const marker = 'Echo-Marker-7731';
  const invalid: Request[] = [
    { body: {} },
    { body: { dailyMinutesGoal: 4 } },
    { body: { dailyMinutesGoal: 481 } },
    { body: { dailyMinutesGoal: 30.5 } },
    { body: { dailyTasksGoal: 0 } },
    { body: { dailyTasksGoal: 21 } },
    { body: { timeZone: `Mars/${marker}` } },
    { body: { timeZone: '+02:00' } },
    { body: { locale: marker } },
    { body: { completeOnboarding: false } },
    { body: { [marker]: marker } },
    { body: [marker] },
    {
      payload: `{"locale":"${marker}"`,
      headers: { 'content-type': 'application/json' },
    },
    { payload: '', headers: { 'content-type': 'application/json' } },
    { payload: `locale=${marker}`, headers: { 'content-type': 'text/plain' } },
    {
      payload: `locale=${marker}`,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    },
    {},
  ];
  for (const request of invalid) {
    const response = await patch(user, request);
    const label = JSON.stringify(request);
    assert.equal(response.statusCode, 400, label);
    const body = response.json();
    assert.deepEqual(
      Object.keys(body).sort(),
      ['code', 'details', 'message', 'requestId'],
      label,
    );
    assert.equal(body.code, 'invalid_request', label);
    assert.equal(body.message, 'The request is invalid.', label);
    assert.ok(Array.isArray(body.details), label);
    for (const detail of body.details) {
      assert.deepEqual(Object.keys(detail).sort(), ['code', 'path'], label);
    }
    assert.equal(response.body.includes(marker), false, label);
    assert.equal(response.body.includes('Mars'), false, label);
  }
  assert.equal(await rowCount(user), 0);
});

test('requests without a valid token get 401', async () => {
  for (const response of [
    await get(null),
    await patch(null, { body: { locale: 'en' } }),
    await get(null, { headers: { authorization: 'Bearer not-a-token' } }),
    await patch(null, {
      headers: { authorization: 'Bearer not-a-token' },
      body: { locale: 'en' },
    }),
  ]) {
    assert.equal(response.statusCode, 401);
    assert.equal(response.json().code, 'unauthorized');
  }
});

test('without a preference store GET and PATCH return 503', async () => {
  const unconfigured = createApp({
    auth,
    preferences: null,
    logStream: { write: () => undefined },
  });
  try {
    assert.equal((await get(null, {}, unconfigured)).statusCode, 401);
    for (const response of [
      await get(database.userA, {}, unconfigured),
      await patch(database.userA, { body: { locale: 'en' } }, unconfigured),
    ]) {
      assert.equal(response.statusCode, 503);
      const body = response.json();
      assert.deepEqual(Object.keys(body).sort(), [
        'code',
        'message',
        'requestId',
      ]);
      assert.equal(body.code, 'service_unavailable');
      assert.equal(body.message, 'Profile storage is not configured.');
    }
  } finally {
    await unconfigured.close();
  }
});

test('a failing store returns 500 and logs the error only', async () => {
  const secret = 'relation user_preferences violates select-from-secret';
  const failing: PreferenceStore = {
    get: async () => {
      throw new Error(secret);
    },
    update: async () => {
      throw new Error(secret);
    },
  };
  const logs: string[] = [];
  const broken = createApp({
    auth,
    preferences: failing,
    logStream: { write: (line: string) => logs.push(line) },
  });
  try {
    for (const response of [
      await get(database.userA, {}, broken),
      await patch(database.userA, { body: { locale: 'en' } }, broken),
    ]) {
      assert.equal(response.statusCode, 500);
      const body = response.json();
      assert.deepEqual(Object.keys(body).sort(), [
        'code',
        'message',
        'requestId',
      ]);
      assert.equal(body.code, 'internal_error');
      assert.equal(body.message, 'Something went wrong.');
      assert.equal(response.body.includes('user_preferences'), false);
      assert.equal(response.body.includes('secret'), false);
    }
    assert.ok(logs.join('').includes(secret));
  } finally {
    await broken.close();
  }
});
