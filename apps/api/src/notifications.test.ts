import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import * as databasePackage from '@elzero/database';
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

// #38 (38a) AC4, AC5, AC10, AC13-AC15, AC17 (API part): the notification
// routes inside the authenticated /v1 plugin:
//   GET   /v1/notification-preferences
//   PATCH /v1/notification-preferences
//   GET   /v1/notifications
//   POST  /v1/notifications/:id/read
//   POST  /v1/notifications/read-all
// Contract (beyond the spec): createApp takes `notifications`, the store from
// createNotificationStore (see packages/database/src/notifications.test.ts:
// preferences, updatePreferences, evaluate, list, markRead, markAllRead).
// GET /notifications calls evaluate at most once per learner per 60 s (an
// in-memory throttle in the API, like the write limit) and then list. The
// read routes answer 200 or 204. Responses are parsed with the shared
// notificationPreferencesResponseSchema and notificationsResponseSchema.
// Most tests run the real store and migrations (PGlite) with an injected
// clock and signals; the 401/503/500 tests use a stub store.
const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
const email = 'learner.private@example.test';
const providerName = 'Salma Provider';
let privateKey: CryptoKey;
let auth: AppOptions['auth'];
let database: Awaited<ReturnType<typeof createTestDatabase>>;

type Method = 'GET' | 'PATCH' | 'POST';
type App = ReturnType<typeof createApp>;
type Res = Awaited<ReturnType<App['inject']>>;
type Json = Record<string, unknown>;
type State = {
  reminders: boolean;
  milestones: boolean;
  weeklySummary: boolean;
};
type Signals = {
  timeZone: string | null;
  goal: {
    minutesGoal: number | null;
    tasksGoal: number | null;
    minutes: number;
    tasks: number;
  };
  fullTrack: { version: string; percent: number | null } | null;
  badges: string[];
  week: {
    completedItems: number;
    timerMinutes: number;
    evidence: { selfReport: number; githubUrl: number };
  };
  streak: { current: number; longest: number };
};
type Store = {
  preferences(userId: string): Promise<State>;
  updatePreferences(userId: string, patch: Partial<State>): Promise<State>;
  evaluate(userId: string): Promise<unknown>;
  list(userId: string): Promise<unknown[]>;
  markRead(userId: string, id: string): Promise<boolean>;
  markAllRead(userId: string): Promise<unknown>;
};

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
const bodies: string[] = [];
async function call(
  app: App,
  method: Method,
  url: string,
  sub: string | null,
  payload?: object | string,
  contentType?: string,
): Promise<Res> {
  const res = await app.inject({
    method,
    url: `/v1${url}`,
    payload,
    headers: {
      ...((contentType || typeof payload === 'string') && {
        'content-type': contentType ?? 'application/json',
      }),
      ...(sub && { authorization: `Bearer ${await sign(sub)}` }),
    },
  });
  bodies.push(res.body, JSON.stringify(res.headers));
  return res;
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
const schema = (name: string) => {
  const value = (shared as unknown as Record<string, unknown>)[name] as
    { safeParse(v: unknown): { success: boolean } } | undefined;
  assert.ok(value && typeof value.safeParse === 'function', `${name} schema`);
  return value;
};
const parses = (name: string, value: unknown) =>
  assert.equal(
    schema(name).safeParse(value).success,
    true,
    `${name}: ${JSON.stringify(value)}`,
  );
const okStatus = (res: Res, label = '') =>
  assert.ok([200, 204].includes(res.statusCode), `${label} ${res.body}`);

const noticeId = '6f1c2a4e-8b0d-4c3e-9a1f-2b3c4d5e6f70';
const routes: [Method, string, object?][] = [
  ['GET', '/notification-preferences'],
  ['PATCH', '/notification-preferences', { reminders: true }],
  ['GET', '/notifications'],
  ['POST', `/notifications/${noticeId}/read`],
  ['POST', '/notifications/read-all'],
];
const offState: State = {
  reminders: false,
  milestones: false,
  weeklySummary: false,
};

before(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: 'ES256' };
  auth = { issuer, keys: createLocalJWKSet({ keys: [jwk] }) };
  database = await createTestDatabase();
});
after(() => database.close());

// A stub store that records every call.
function stubApp(overrides: Partial<Store> = {}, log: string[] = []) {
  const calls: { name: string; args: unknown[] }[] = [];
  const base: Store = {
    preferences: async () => offState,
    updatePreferences: async (_u, patch) => ({ ...offState, ...patch }),
    evaluate: async () => undefined,
    list: async () => [],
    markRead: async () => true,
    markAllRead: async () => 0,
  };
  const store = Object.fromEntries(
    (Object.keys(base) as (keyof Store)[]).map((name) => [
      name,
      (...args: unknown[]) => {
        calls.push({ name, args });
        const fn = (overrides[name] ?? base[name]) as (
          ...a: unknown[]
        ) => Promise<unknown>;
        return fn(...args);
      },
    ]),
  );
  const app = createApp(
    loose({
      auth,
      notifications: store,
      logStream: { write: (line: string) => void log.push(line) },
    }),
  );
  return {
    app,
    calls,
    count: (name: string) => calls.filter((c) => c.name === name).length,
  };
}

const quiet = (): Signals => ({
  timeZone: 'UTC',
  goal: { minutesGoal: null, tasksGoal: null, minutes: 0, tasks: 0 },
  fullTrack: null,
  badges: [],
  week: {
    completedItems: 0,
    timerMinutes: 0,
    evidence: { selfReport: 0, githubUrl: 0 },
  },
  streak: { current: 0, longest: 0 },
});
const unmetGoal = { minutesGoal: 30, tasksGoal: null, minutes: 0, tasks: 0 };

// The real store and migrations with a fixed clock and per-learner signals.
function realApp(
  {
    at = '2026-06-10T19:00:00Z',
    signals = {},
  }: { at?: string; signals?: Partial<Signals> } = {},
  log: string[] = [],
) {
  const create = (databasePackage as Record<string, unknown>)
    .createNotificationStore;
  assert.equal(typeof create, 'function', 'createNotificationStore export');
  const signalCalls: string[] = [];
  const store = (
    create as (
      db: unknown,
      o: {
        now: () => Date;
        signals: (userId: string, now: Date) => Promise<Signals>;
      },
    ) => Store
  )(database.db, {
    now: () => new Date(at),
    signals: async (userId) => {
      signalCalls.push(userId);
      return { ...quiet(), ...signals };
    },
  });
  const app = createApp(
    loose({
      auth,
      notifications: store,
      logStream: { write: (line: string) => void log.push(line) },
    }),
  );
  return { app, store, signalCalls };
}
const user = async () => {
  const id = randomUUID();
  await database.client.query('insert into auth.users (id) values ($1)', [id]);
  return id;
};
const rows = async (userId: string) =>
  (
    await database.client.query<{
      id: string;
      kind: string;
      status: string;
    }>(
      `select id, kind, status from public.notifications where user_id = $1
        order by created_at, id`,
      [userId],
    )
  ).rows;
const consentCount = async (userId: string) =>
  (
    await database.client.query<{ n: number }>(
      `select count(*)::int n from public.notification_consent_events where user_id = $1`,
      [userId],
    )
  ).rows[0].n;
const insertNotice = async (userId: string, key: string, status = 'visible') =>
  (
    await database.client.query<{ id: string }>(
      `insert into public.notifications (user_id, kind, dedup_key, payload, status, created_at)
       values ($1, 'milestone.badge', $2, $3::jsonb, $4, now()) returning id`,
      [userId, key, JSON.stringify({ badge: key }), status],
    )
  ).rows[0].id;

// --- 401 / 503 / cache ---------------------------------------------------------------

test('every notification route is 401 without a valid token and reaches no store', async () => {
  const { app, calls } = stubApp();
  for (const [method, url, payload] of routes) {
    assert.equal(
      (await call(app, method, url, null, payload)).statusCode,
      401,
      url,
    );
    const forged = await app.inject({
      method,
      url: `/v1${url}`,
      payload,
      headers: { authorization: 'Bearer invalid' },
    });
    assert.equal(forged.statusCode, 401, `${url} forged`);
  }
  assert.equal(calls.length, 0);
});

test('AC17: every notification route is 503 service_unavailable without a store', async () => {
  const app = createApp(
    loose({ auth, notifications: null, logStream: { write: () => undefined } }),
  );
  for (const [method, url, payload] of routes)
    problem(
      await call(app, method, url, randomUUID(), payload),
      503,
      'service_unavailable',
    );
});

test('notification responses are private, no-store, refusals included', async () => {
  const { app } = stubApp({ markRead: async () => false });
  const sub = randomUUID();
  for (const [method, url, payload] of routes) {
    const res = await call(app, method, url, sub, payload);
    const cache = String(res.headers['cache-control']);
    assert.match(cache, /private/, url);
    assert.match(cache, /no-store/, url);
  }
  const invalid = await call(
    app,
    'PATCH',
    '/notification-preferences',
    sub,
    {},
  );
  assert.equal(invalid.statusCode, 400);
  assert.match(String(invalid.headers['cache-control']), /no-store/);
});

// --- AC4: off by default -----------------------------------------------------------

test('AC4: a new learner gets every switch off with the config values, and an empty list that creates no rows', async () => {
  const sub = await user();
  const { app } = realApp({
    at: '2026-06-13T19:00:00Z',
    signals: {
      goal: unmetGoal,
      fullTrack: { version: 'v1', percent: 100 },
      badges: ['first_assignment'],
      week: {
        completedItems: 3,
        timerMinutes: 40,
        evidence: { selfReport: 2, githubUrl: 1 },
      },
    },
  });
  const prefs = await call(app, 'GET', '/notification-preferences', sub);
  assert.equal(prefs.statusCode, 200, prefs.body);
  assert.deepEqual(prefs.json(), {
    reminders: false,
    milestones: false,
    weeklySummary: false,
    reminderHour: 18,
    summaryDay: 'saturday',
  });
  parses('notificationPreferencesResponseSchema', prefs.json());
  const list = await call(app, 'GET', '/notifications', sub);
  assert.equal(list.statusCode, 200, list.body);
  assert.deepEqual(list.json(), { items: [] });
  assert.deepEqual(await rows(sub), []);
  assert.equal(await consentCount(sub), 0);
});

// --- AC5: PATCH ---------------------------------------------------------------------

test('AC5: PATCH rejects unknown keys, empty or malformed bodies, non-booleans and a userId with 400, echoing nothing', async () => {
  const marker = 'zz-private-marker';
  const { app, count } = stubApp();
  const sub = randomUUID();
  const cases: [string, object | string, string?][] = [
    ['empty object', {}],
    ['unknown key', { [marker]: true }],
    ['unknown beside a switch', { reminders: true, email: marker }],
    ['string value', { reminders: marker }],
    ['number value', { milestones: 1 }],
    ['null value', { weeklySummary: null }],
    ['userId', { reminders: true, userId: randomUUID() }],
    ['read-only hour', { reminderHour: 7 }],
    ['array body', [true]],
    ['malformed JSON', `{"reminders": ${marker}`],
    ['empty string body', ''],
    ['text body', `reminders=${marker}`, 'text/plain'],
  ];
  for (const [why, payload, contentType] of cases) {
    const res = await call(
      app,
      'PATCH',
      '/notification-preferences',
      sub,
      payload,
      contentType,
    );
    problem(res, 400, 'invalid_request');
    const body = res.json() as Json;
    for (const detail of (body.details as Json[] | undefined) ?? [])
      assert.deepEqual(Object.keys(detail).sort(), ['code', 'path'], why);
    assert.ok(!res.body.includes(marker), `${why}: no echo`);
  }
  assert.equal(count('updatePreferences'), 0, 'store never called');
});

test('AC5: a valid PATCH returns the new state and logs one consent event per changed switch', async () => {
  const sub = await user();
  const { app } = realApp();
  const res = await call(app, 'PATCH', '/notification-preferences', sub, {
    reminders: true,
    weeklySummary: true,
  });
  assert.equal(res.statusCode, 200, res.body);
  assert.deepEqual(res.json(), {
    reminders: true,
    milestones: false,
    weeklySummary: true,
    reminderHour: 18,
    summaryDay: 'saturday',
  });
  parses('notificationPreferencesResponseSchema', res.json());
  assert.equal(await consentCount(sub), 2);
  const again = await call(app, 'PATCH', '/notification-preferences', sub, {
    reminders: true,
    weeklySummary: true,
  });
  assert.deepEqual(again.json(), res.json());
  assert.equal(await consentCount(sub), 2, 'a repeat logs nothing');
  await call(app, 'PATCH', '/notification-preferences', sub, {
    milestones: true,
    reminders: true,
  });
  assert.equal(await consentCount(sub), 3);
  const read = await call(app, 'GET', '/notification-preferences', sub);
  assert.deepEqual(read.json(), {
    reminders: true,
    milestones: true,
    weeklySummary: true,
    reminderHour: 18,
    summaryDay: 'saturday',
  });
});

test('ids in the query are ignored: every read is for the token learner', async () => {
  const sub = await user();
  const other = await user();
  const { app } = realApp();
  await call(app, 'PATCH', '/notification-preferences', other, {
    milestones: true,
  });
  await insertNotice(other, 'first_assignment');
  const prefs = await call(
    app,
    'GET',
    `/notification-preferences?userId=${other}&user_id=${other}`,
    sub,
  );
  assert.equal(prefs.json().milestones, false);
  const list = await call(
    app,
    'GET',
    `/notifications?userId=${other}&user_id=${other}`,
    sub,
  );
  assert.deepEqual(list.json(), { items: [] });
});

// --- Generation through GET, AC10, AC14 throttle -------------------------------------

test('GET /notifications evaluates and returns the item shape, newest first', async () => {
  const sub = await user();
  const { app } = realApp({
    at: '2026-06-10T19:00:00Z',
    signals: { goal: unmetGoal },
  });
  await call(app, 'PATCH', '/notification-preferences', sub, {
    reminders: true,
    milestones: true,
  });
  const res = await call(app, 'GET', '/notifications', sub);
  assert.equal(res.statusCode, 200, res.body);
  parses('notificationsResponseSchema', res.json());
  const items = res.json().items as Json[];
  assert.equal(items.length, 1);
  const [item] = items;
  assert.deepEqual(Object.keys(item).sort(), [
    'createdAt',
    'id',
    'kind',
    'params',
    'read',
  ]);
  assert.equal(item.kind, 'reminder.daily_goal');
  assert.equal(item.read, false);
  assert.deepEqual(item.params, {});
  assert.equal(item.createdAt, '2026-06-10T19:00:00.000Z');
});

test('AC14: a second GET inside 60 s runs no generation; another learner still gets their own', async () => {
  const sub = await user();
  const other = await user();
  const { app, signalCalls } = realApp({ signals: { goal: unmetGoal } });
  await call(app, 'PATCH', '/notification-preferences', sub, {
    reminders: true,
  });
  await call(app, 'PATCH', '/notification-preferences', other, {
    reminders: true,
  });
  const first = signalCalls.length;
  assert.equal((await call(app, 'GET', '/notifications', sub)).statusCode, 200);
  const afterFirst = signalCalls.filter((u) => u === sub).length;
  assert.ok(afterFirst >= 1, 'the first GET evaluates');
  const second = await call(app, 'GET', '/notifications', sub);
  assert.equal(second.statusCode, 200);
  assert.equal(
    signalCalls.filter((u) => u === sub).length,
    afterFirst,
    'no generation inside the window',
  );
  assert.equal((second.json().items as Json[]).length, 1, 'stored list');
  await call(app, 'GET', '/notifications', other);
  assert.ok(
    signalCalls.filter((u) => u === other).length >= 1,
    'the window is per learner',
  );
  assert.ok(signalCalls.length > first);
});

test('AC10: switching reminders off hides them at once, even inside the evaluation window', async () => {
  const sub = await user();
  const { app } = realApp({ signals: { goal: unmetGoal } });
  await call(app, 'PATCH', '/notification-preferences', sub, {
    reminders: true,
  });
  const shown = await call(app, 'GET', '/notifications', sub);
  assert.equal((shown.json().items as Json[]).length, 1);
  await call(app, 'PATCH', '/notification-preferences', sub, {
    reminders: false,
  });
  const hidden = await call(app, 'GET', '/notifications', sub);
  assert.deepEqual(hidden.json(), { items: [] });
  assert.deepEqual(
    (await rows(sub)).map((r) => r.status),
    ['withdrawn'],
  );
  await call(app, 'PATCH', '/notification-preferences', sub, {
    reminders: true,
  });
  assert.deepEqual(
    (await call(app, 'GET', '/notifications', sub)).json(),
    { items: [] },
    'opting in again restores nothing',
  );
});

// --- AC13: read state -----------------------------------------------------------------

test('AC13: marking read is idempotent for the owner; foreign, random and malformed ids get one identical 404', async () => {
  const sub = await user();
  const other = await user();
  const { app } = realApp();
  for (const learner of [sub, other])
    await call(app, 'PATCH', '/notification-preferences', learner, {
      milestones: true,
    });
  const mine = await insertNotice(sub, 'first_assignment');
  const theirs = await insertNotice(other, 'first_assignment');
  okStatus(await call(app, 'POST', `/notifications/${mine}/read`, sub), 'read');
  okStatus(
    await call(app, 'POST', `/notifications/${mine}/read`, sub),
    'read again',
  );
  const list = await call(app, 'GET', '/notifications', sub);
  assert.equal((list.json().items as Json[])[0].read, true);
  const seen = new Set<string>();
  for (const id of [theirs, randomUUID(), 'not-a-uuid']) {
    const res = await call(app, 'POST', `/notifications/${id}/read`, sub);
    problem(res, 404, 'not_found');
    assert.ok(!res.body.includes(id), 'id not echoed');
    seen.add(JSON.stringify(withoutRequestId(res)));
  }
  assert.equal(seen.size, 1, 'one 404 body');
  assert.deepEqual(
    (await rows(other)).map((r) => r.status),
    ['visible'],
  );
});

test('AC13: read-all marks only the notices of the caller', async () => {
  const sub = await user();
  const other = await user();
  const { app } = realApp();
  for (const learner of [sub, other])
    await call(app, 'PATCH', '/notification-preferences', learner, {
      milestones: true,
    });
  await insertNotice(sub, 'first_assignment');
  await insertNotice(sub, 'first_project');
  await insertNotice(other, 'first_assignment');
  okStatus(await call(app, 'POST', '/notifications/read-all', sub, undefined));
  assert.deepEqual(
    (await rows(sub)).map((r) => r.status),
    ['read', 'read'],
  );
  assert.deepEqual(
    (await rows(other)).map((r) => r.status),
    ['visible'],
  );
});

// --- AC14: write limits ---------------------------------------------------------------

test('AC14: the 31st preference write in a minute is 429 with Retry-After and no store call', async () => {
  const { app, count } = stubApp();
  const sub = randomUUID();
  for (let n = 0; n < 30; n++)
    assert.equal(
      (
        await call(app, 'PATCH', '/notification-preferences', sub, {
          reminders: n % 2 === 0,
        })
      ).statusCode,
      200,
      `write ${n + 1}`,
    );
  const limited = await call(app, 'PATCH', '/notification-preferences', sub, {
    reminders: true,
  });
  problem(limited, 429, 'rate_limited');
  const retry = Number(limited.headers['retry-after']);
  assert.ok(retry >= 1 && retry <= 60, `Retry-After ${retry}`);
  assert.equal(count('updatePreferences'), 30);
  assert.equal(
    (
      await call(app, 'PATCH', '/notification-preferences', randomUUID(), {
        reminders: true,
      })
    ).statusCode,
    200,
    'another learner',
  );
  for (let n = 0; n < 5; n++)
    assert.equal(
      (await call(app, 'GET', '/notification-preferences', sub)).statusCode,
      200,
      'reads are not limited',
    );
});

test('AC14: the 31st read-state write in a minute is 429 with Retry-After and no store call', async () => {
  const { app, count } = stubApp();
  const sub = randomUUID();
  for (let n = 0; n < 30; n++)
    okStatus(
      await call(app, 'POST', '/notifications/read-all', sub),
      `write ${n + 1}`,
    );
  const limited = await call(app, 'POST', '/notifications/read-all', sub);
  problem(limited, 429, 'rate_limited');
  assert.ok(Number(limited.headers['retry-after']) >= 1, 'Retry-After');
  problem(
    await call(app, 'POST', `/notifications/${noticeId}/read`, sub),
    429,
    'rate_limited',
  );
  assert.equal(count('markAllRead'), 30);
  assert.equal(count('markRead'), 0);
  for (let n = 0; n < 5; n++)
    assert.equal(
      (await call(app, 'GET', '/notifications', sub)).statusCode,
      200,
      'the list is not write-limited',
    );
});

// --- AC15/AC17: failures and quiet logs -------------------------------------------------

test('AC17: store failures are 500 internal_error and log only the notifications_failed category', async () => {
  const sub = randomUUID();
  const secret = 'boom-private-note https://github.com/learner/x';
  const log: string[] = [];
  const boom = async (): Promise<never> => {
    throw new Error(`${secret} ${sub}`);
  };
  const { app } = stubApp(
    {
      preferences: boom,
      updatePreferences: boom,
      evaluate: boom,
      list: boom,
      markRead: boom,
      markAllRead: boom,
    },
    log,
  );
  for (const [method, url, payload] of routes) {
    const res = await call(app, method, url, sub, payload);
    problem(res, 500, 'internal_error');
    assert.ok(!res.body.includes('boom'), url);
  }
  assert.ok(
    log.filter((line) => line.includes('notifications_failed')).length >=
      routes.length,
    'notifications_failed logged for each failure',
  );
  const logged = log.join('\n');
  for (const value of [secret, 'boom', sub, 'github.com'])
    assert.ok(!logged.includes(value), `log contains ${value}`);
});

test('AC15: responses carry no email or provider name; logs carry no learner id, notification id, payload or token', async () => {
  const sub = await user();
  const log: string[] = [];
  const { app } = realApp(
    {
      at: '2026-06-13T19:00:00Z',
      signals: {
        goal: unmetGoal,
        badges: [],
        week: {
          completedItems: 3,
          timerMinutes: 41,
          evidence: { selfReport: 2, githubUrl: 1 },
        },
        streak: { current: 4, longest: 9 },
      },
    },
    log,
  );
  const start = bodies.length;
  await call(app, 'PATCH', '/notification-preferences', sub, {
    reminders: true,
    milestones: true,
    weeklySummary: true,
  });
  await call(app, 'GET', '/notification-preferences', sub);
  const list = await call(
    app,
    'GET',
    `/notifications?userId=${sub}&email=${email}`,
    sub,
  );
  const items = list.json().items as Json[];
  assert.ok(items.length >= 2, 'reminder and weekly summary');
  for (const item of items)
    okStatus(
      await call(app, 'POST', `/notifications/${String(item.id)}/read`, sub),
    );
  await call(app, 'POST', `/notifications/${randomUUID()}/read`, sub);
  await call(app, 'POST', '/notifications/read-all', sub);
  const responses = bodies.slice(start).join('\n');
  for (const value of [email, providerName, '"github"', sub])
    assert.ok(!responses.includes(value), `response contains ${value}`);
  assert.ok(log.length > 0, 'logs were captured');
  const logged = log.join('\n');
  for (const value of [
    sub,
    ...items.map((i) => String(i.id)),
    email,
    providerName,
    'Bearer',
    'timerMinutes',
    'streakLongest',
  ])
    assert.ok(!logged.includes(value), `log contains ${value}`);
});
