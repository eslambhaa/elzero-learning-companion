import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, test } from 'node:test';
import * as databasePackage from '@elzero/database';
import { createContentAdminStore } from '@elzero/database';
import { createTestDatabase } from '@elzero/database/testing';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
} from 'jose';
import { createApp, type AppOptions } from './app.js';
import * as limits from './write-limit.js';

// #37 (37a) AC8 (API part), AC12-AC15: the admin role routes in
// apps/api/src/admin-roles.ts, inside the authenticated /v1 plugin.
// Contract (beyond the spec): createApp takes `adminRoles` (the store from
// createAdminRoleStore: myRoles, holders, setRole(actor, { target, role,
// enabled, reason }), auditFeed(actor, cursor, pageSize) -> { events,
// nextCursor }), where `cursor` is the query string value passed through
// unchanged. Store failures are errors with `code` 'invalid' | 'forbidden' |
// 'self_change' | 'target_not_found' | 'not_grantable' (AdminRoleError if
// exported). ADMIN_ROLE_WRITES_PER_WINDOW is exported from write-limit.ts or
// admin-roles.ts. Most tests use stub stores; one runs the real store and
// migrations (PGlite as elzero_api).
const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
const email = 'admin.private@example.test';
const providerName = 'Mona Provider';
const operatorName = 'eslam_owner';
let privateKey: CryptoKey;
let auth: AppOptions['auth'];
const logs: string[] = [];
const bodies: string[] = [];

type Method = 'GET' | 'POST';
type App = ReturnType<typeof createApp>;
type Res = Awaited<ReturnType<App['inject']>>;
type Roles = Record<
  'admin' | 'editor' | 'publisher' | 'reviewer' | 'moderator',
  boolean
>;
const none: Roles = {
  admin: false,
  editor: false,
  publisher: false,
  reviewer: false,
  moderator: false,
};
const reason = 'Reviews HTML projects this term';
const occurredAt = new Date('2026-12-12T10:15:30.000Z');

const sign = (sub: string) =>
  new SignJWT({
    role: 'authenticated',
    email,
    user_metadata: { full_name: providerName, name: providerName },
    app_metadata: { provider: 'github', roles: ['admin'] },
  })
    .setProtectedHeader({ alg: 'ES256', kid })
    .setSubject(sub)
    .setIssuer(issuer)
    .setAudience('authenticated')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(privateKey);
async function call(
  target: App,
  method: Method,
  url: string,
  sub: string | null,
  payload?: object | string,
  headers: Record<string, string> = {},
): Promise<Res> {
  const res = await target.inject({
    method,
    url: `/v1${url}`,
    payload,
    headers: {
      ...(typeof payload === 'string' && {
        'content-type': 'application/json',
      }),
      ...(sub && { authorization: `Bearer ${await sign(sub)}` }),
      ...headers,
    },
  });
  bodies.push(res.body, JSON.stringify(res.headers));
  return res;
}
function problem(res: Res, status: number, code: string) {
  assert.equal(res.statusCode, status, res.body);
  assert.equal(res.json().code, code, res.body);
  assert.ok(res.json().requestId, 'requestId');
}
const withoutRequestId = (res: Res) => {
  const body = res.json() as Record<string, unknown>;
  delete body.requestId;
  return { status: res.statusCode, body };
};
const loose = (options: Record<string, unknown>) =>
  options as unknown as AppOptions;
const fail = (code: string) => {
  const Failure = (databasePackage as Record<string, unknown>)
    .AdminRoleError as (new (code: string) => Error) | undefined;
  return Failure ? new Failure(code) : Object.assign(new Error(code), { code });
};

// --- Stub store ---------------------------------------------------------------

type Change = {
  target: string;
  role: string;
  enabled: boolean;
  reason: string;
};
type Event = Record<string, unknown>;
function stubApp({
  roles = new Map<string, Roles>(),
  holders = async () => [] as unknown[],
  setRole,
  auditFeed,
  myRoles,
  log = logs,
}: {
  roles?: Map<string, Roles>;
  holders?: (actor: string) => Promise<unknown[]>;
  setRole?: (actor: string, change: Change) => Promise<unknown>;
  auditFeed?: (
    actor: string,
    cursor: string | null,
    pageSize: number,
  ) => Promise<unknown>;
  myRoles?: (actor: string) => Promise<Roles>;
  log?: string[];
} = {}) {
  const calls: { name: string; args: unknown[] }[] = [];
  const record = (name: string, args: unknown[]) => calls.push({ name, args });
  const isAdmin = (actor: string) => roles.get(actor)?.admin === true;
  const adminRoles = {
    async myRoles(actor: string) {
      record('myRoles', [actor]);
      if (myRoles) return myRoles(actor);
      return roles.get(actor) ?? { ...none };
    },
    async holders(actor: string) {
      record('holders', [actor]);
      if (!isAdmin(actor)) throw fail('forbidden');
      return holders(actor);
    },
    async setRole(actor: string, change: Change) {
      record('setRole', [actor, change]);
      if (!isAdmin(actor)) throw fail('forbidden');
      if (setRole) return setRole(actor, change);
      return { outcome: 'changed', occurredAt };
    },
    async auditFeed(actor: string, cursor: string | null, pageSize: number) {
      record('auditFeed', [actor, cursor, pageSize]);
      if (!isAdmin(actor)) throw fail('forbidden');
      if (auditFeed) return auditFeed(actor, cursor, pageSize);
      return { events: [], nextCursor: null };
    },
  };
  const app = createApp(
    loose({
      auth,
      adminRoles,
      logStream: { write: (line: string) => void log.push(line) },
    }),
  );
  return {
    app,
    calls,
    count: (name: string) => calls.filter((c) => c.name === name).length,
  };
}
const adminMap = (...ids: string[]) =>
  new Map(ids.map((id) => [id, { ...none, admin: true }]));

before(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: 'ES256' };
  auth = { issuer, keys: createLocalJWKSet({ keys: [jwk] }) };
});

const routes: [Method, string, object?][] = [
  ['GET', '/admin/me'],
  ['GET', '/admin/roles'],
  [
    'POST',
    '/admin/role-changes',
    { userId: randomUUID(), role: 'editor', enabled: true, reason },
  ],
  ['GET', '/admin/audit'],
];

// --- 401 / 503 / cache ------------------------------------------------------------

test('AC13: every admin route is 401 without a valid token', async () => {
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

test('every admin route is 503 without a store', async () => {
  const app = createApp(
    loose({ auth, adminRoles: null, logStream: { write: () => undefined } }),
  );
  for (const [method, url, payload] of routes)
    assert.equal(
      (await call(app, method, url, randomUUID(), payload)).statusCode,
      503,
      url,
    );
});

test('admin responses are private, no-store', async () => {
  const a = randomUUID();
  const { app } = stubApp({ roles: adminMap(a) });
  for (const [method, url, payload] of routes) {
    const res = await call(app, method, url, a, payload);
    const cache = String(res.headers['cache-control']);
    assert.match(cache, /private/, url);
    assert.match(cache, /no-store/, url);
  }
  // Also on a refusal.
  const res = await call(app, 'GET', '/admin/roles', randomUUID());
  assert.match(String(res.headers['cache-control']), /no-store/);
});

// --- AC12: /admin/me --------------------------------------------------------------

test("AC12: GET /admin/me returns the caller's five booleans", async () => {
  const learner = randomUUID();
  const reviewer = randomUUID();
  const roles = new Map<string, Roles>([
    [reviewer, { ...none, reviewer: true }],
  ]);
  const { app, calls } = stubApp({ roles });
  const res = await call(app, 'GET', '/admin/me', reviewer);
  assert.equal(res.statusCode, 200, res.body);
  assert.deepEqual(res.json(), { roles: { ...none, reviewer: true } });
  assert.deepEqual((await call(app, 'GET', '/admin/me', learner)).json(), {
    roles: none,
  });
  assert.deepEqual(
    calls.map((c) => c.args[0]),
    [reviewer, learner],
  );
});

test('AC12: GET /admin/me ignores any user id in the query, headers or body', async () => {
  const caller = randomUUID();
  const other = randomUUID();
  const roles = new Map<string, Roles>([[other, { ...none, admin: true }]]);
  const { app, calls } = stubApp({ roles });
  for (const res of [
    await call(app, 'GET', `/admin/me?userId=${other}`, caller),
    await call(app, 'GET', `/admin/me?user_id=${other}&sub=${other}`, caller),
    await call(app, 'GET', '/admin/me', caller, undefined, {
      'x-user-id': other,
    }),
  ])
    assert.deepEqual(res.json(), { roles: none });
  for (const c of calls) assert.deepEqual(c.args, [caller]);
});

test('AC12: GET /admin/me is 500 when the store fails, without details', async () => {
  const { app } = stubApp({
    myRoles: async () => {
      throw new Error(`connection to ${operatorName} failed for ${email}`);
    },
  });
  const res = await call(app, 'GET', '/admin/me', randomUUID());
  assert.equal(res.statusCode, 500);
  assert.doesNotMatch(res.body, new RegExp(`${operatorName}|${email}`));
});

// --- AC13: identical 403 for non-admins, before validation ------------------------------

test('AC13: non-admins get identical 403 bodies from roles, role-changes and audit', async () => {
  const roles = new Map<string, Roles>([
    [randomUUID(), { ...none }],
    [randomUUID(), { ...none, editor: true, publisher: true }],
    [randomUUID(), { ...none, reviewer: true }],
    [randomUUID(), { ...none, moderator: true }],
  ]);
  const { app, count } = stubApp({ roles });
  const seen: string[] = [];
  for (const user of roles.keys())
    for (const [method, url, payload] of routes.slice(1)) {
      const res = await call(app, method, url, user, payload);
      problem(res, 403, 'forbidden');
      seen.push(JSON.stringify(withoutRequestId(res)));
    }
  assert.equal(new Set(seen).size, 1, 'one 403 body for every case');
  assert.equal(count('setRole'), 0, 'no change reaches the store');
});

test('AC13: a non-admin POST is 403 before body validation, whatever the body', async () => {
  const learner = randomUUID();
  const { app, count } = stubApp();
  const reference = JSON.stringify(
    withoutRequestId(await call(app, 'GET', '/admin/roles', learner)),
  );
  for (const payload of [
    {},
    { userId: 'nope', role: 'admin', enabled: 'yes', reason: 'x', extra: 1 },
    { userId: randomUUID(), role: 'editor', enabled: true, reason: 'ab' },
    '{"broken json',
    '[]',
  ]) {
    const res = await call(
      app,
      'POST',
      '/admin/role-changes',
      learner,
      payload,
    );
    problem(res, 403, 'forbidden');
    assert.equal(JSON.stringify(withoutRequestId(res)), reference);
    assert.equal(res.json().details, undefined, 'no schema details');
  }
  assert.equal(count('setRole'), 0);
});

// --- GET /admin/roles ---------------------------------------------------------------

test('GET /admin/roles returns holders with ISO dates or null for the admin caller', async () => {
  const a = randomUUID();
  const u = randomUUID();
  const { app, calls } = stubApp({
    roles: adminMap(a),
    holders: async () => [
      { userId: a, role: 'admin', grantedAt: occurredAt },
      { userId: u, role: 'editor', grantedAt: null },
      { userId: u, role: 'moderator', grantedAt: occurredAt },
    ],
  });
  const res = await call(app, 'GET', `/admin/roles?userId=${u}`, a);
  assert.equal(res.statusCode, 200, res.body);
  assert.deepEqual(res.json(), {
    holders: [
      { userId: a, role: 'admin', grantedAt: occurredAt.toISOString() },
      { userId: u, role: 'editor', grantedAt: null },
      { userId: u, role: 'moderator', grantedAt: occurredAt.toISOString() },
    ],
  });
  assert.deepEqual(
    calls.filter((c) => c.name === 'holders').map((c) => c.args),
    [[a]],
  );
});

test('GET /admin/roles asks the store once: the database decides the admin', async () => {
  const a = randomUUID();
  const learner = randomUUID();
  const { app, calls } = stubApp({ roles: adminMap(a) });
  assert.equal((await call(app, 'GET', '/admin/roles', a)).statusCode, 200);
  problem(await call(app, 'GET', '/admin/roles', learner), 403, 'forbidden');
  assert.deepEqual(
    calls.map((c) => c.name),
    ['holders', 'holders'],
    'no separate myRoles round trip',
  );
});

test('GET /admin/roles is 500 on a store failure', async () => {
  const a = randomUUID();
  const { app } = stubApp({
    roles: adminMap(a),
    holders: async () => {
      throw new Error('boom');
    },
  });
  assert.equal((await call(app, 'GET', '/admin/roles', a)).statusCode, 500);
});

// --- AC14: POST /admin/role-changes ------------------------------------------------------

test('AC14: an admin change returns 200 with the outcome; the store gets the caller and the normalised body', async () => {
  const a = randomUUID();
  const target = randomUUID();
  const { app, calls } = stubApp({ roles: adminMap(a) });
  const res = await call(app, 'POST', '/admin/role-changes', a, {
    userId: target,
    role: 'reviewer',
    enabled: true,
    reason: `  ${reason}  `,
  });
  assert.equal(res.statusCode, 200, res.body);
  assert.deepEqual(res.json(), {
    outcome: 'changed',
    occurredAt: occurredAt.toISOString(),
  });
  const set = calls.filter((c) => c.name === 'setRole');
  assert.deepEqual(
    set.map((c) => c.args),
    [[a, { target, role: 'reviewer', enabled: true, reason }]],
  );
});

test('AC14: unchanged is 200 with occurredAt null; no Idempotency-Key is needed', async () => {
  const a = randomUUID();
  const { app } = stubApp({
    roles: adminMap(a),
    setRole: async () => ({ outcome: 'unchanged', occurredAt: null }),
  });
  const body = {
    userId: randomUUID(),
    role: 'moderator',
    enabled: false,
    reason,
  };
  for (let n = 0; n < 2; n++) {
    const res = await call(app, 'POST', '/admin/role-changes', a, body);
    assert.equal(res.statusCode, 200, res.body);
    assert.deepEqual(res.json(), { outcome: 'unchanged', occurredAt: null });
  }
});

test('AC14: invalid bodies are 400 invalid_request with paths and codes but never the value, and no store change', async () => {
  const a = randomUUID();
  const { app, count } = stubApp({ roles: adminMap(a) });
  const valid = { userId: randomUUID(), role: 'editor', enabled: true, reason };
  const hidden = 'Secret reason with personal data';
  for (const payload of [
    { ...valid, reason: 'ab' },
    { ...valid, reason: `${hidden}\nsecond line` },
    { ...valid, reason: 'x'.repeat(501) },
    { ...valid, reason: '     ' },
    { ...valid, userId: 'not-a-uuid' },
    { ...valid, role: 'owner' },
    { ...valid, enabled: 'true' },
    { ...valid, actorId: randomUUID() },
    { userId: valid.userId, role: 'editor', enabled: true },
    '{"broken json',
    '[]',
  ]) {
    const res = await call(app, 'POST', '/admin/role-changes', a, payload);
    problem(res, 400, 'invalid_request');
    assert.doesNotMatch(res.body, new RegExp(hidden), 'reason not echoed');
    assert.doesNotMatch(res.body, /not-a-uuid|xxxxxxxx/, 'value not echoed');
    const details = res.json().details as unknown;
    if (details !== undefined) {
      assert.ok(Array.isArray(details), 'details is a list');
      for (const d of details as Record<string, unknown>[])
        assert.deepEqual(
          Object.keys(d).sort(),
          ['code', 'path'],
          'details carry only path and code',
        );
    }
  }
  assert.equal(count('setRole'), 0);
});

test('AC14: role admin in the body never reaches the store (400 or 422)', async () => {
  const a = randomUUID();
  const { app, count } = stubApp({ roles: adminMap(a) });
  const res = await call(app, 'POST', '/admin/role-changes', a, {
    userId: randomUUID(),
    role: 'admin',
    enabled: true,
    reason,
  });
  assert.ok([400, 422].includes(res.statusCode), res.body);
  assert.ok(
    ['invalid_request', 'role_not_grantable'].includes(res.json().code),
    res.body,
  );
  assert.equal(count('setRole'), 0);
});

test('AC14: store failures map to 400, 403, 404, 409, 422 and 500', async () => {
  const a = randomUUID();
  const body = {
    userId: randomUUID(),
    role: 'publisher',
    enabled: true,
    reason,
  };
  for (const [code, status, problemCode] of [
    ['invalid', 400, 'invalid_request'],
    ['forbidden', 403, 'forbidden'],
    ['target_not_found', 404, 'user_not_found'],
    ['self_change', 409, 'self_change'],
    ['not_grantable', 422, 'role_not_grantable'],
  ] as const) {
    const { app } = stubApp({
      roles: adminMap(a),
      setRole: async () => {
        throw fail(code);
      },
    });
    problem(
      await call(app, 'POST', '/admin/role-changes', a, body),
      status,
      problemCode,
    );
  }
  const { app } = stubApp({
    roles: adminMap(a),
    setRole: async () => {
      throw new Error(`admin_private failure for ${body.userId}`);
    },
  });
  const res = await call(app, 'POST', '/admin/role-changes', a, body);
  assert.equal(res.statusCode, 500);
  assert.doesNotMatch(res.body, new RegExp(body.userId));
});

test('AC14: the forbidden 403 from the store matches the API pre-check body', async () => {
  const a = randomUUID();
  const learner = randomUUID();
  const { app } = stubApp({
    roles: adminMap(a),
    setRole: async () => {
      throw fail('forbidden');
    },
  });
  const body = { userId: randomUUID(), role: 'editor', enabled: true, reason };
  const fromStore = await call(app, 'POST', '/admin/role-changes', a, body);
  const fromCheck = await call(
    app,
    'POST',
    '/admin/role-changes',
    learner,
    body,
  );
  problem(fromStore, 403, 'forbidden');
  problem(fromCheck, 403, 'forbidden');
  assert.deepEqual(withoutRequestId(fromStore), withoutRequestId(fromCheck));
});

test('AC14: the 31st change in a minute is 429 with Retry-After and no store call; other admins are not affected', async () => {
  const constant =
    (limits as Record<string, unknown>).ADMIN_ROLE_WRITES_PER_WINDOW ??
    ((await import('./admin-roles.js' as string)) as Record<string, unknown>)
      .ADMIN_ROLE_WRITES_PER_WINDOW;
  assert.equal(constant, 30);
  const a = randomUUID();
  const b = randomUUID();
  const { app, count } = stubApp({ roles: adminMap(a, b) });
  const body = {
    userId: randomUUID(),
    role: 'moderator',
    enabled: true,
    reason,
  };
  for (let n = 0; n < 30; n++)
    assert.equal(
      (await call(app, 'POST', '/admin/role-changes', a, body)).statusCode,
      200,
      `change ${n + 1}`,
    );
  const before = { me: count('myRoles'), set: count('setRole') };
  const res = await call(app, 'POST', '/admin/role-changes', a, body);
  problem(res, 429, 'rate_limited');
  assert.ok(Number(res.headers['retry-after']) >= 1, 'Retry-After');
  assert.deepEqual({ me: count('myRoles'), set: count('setRole') }, before);
  assert.equal(
    (await call(app, 'POST', '/admin/role-changes', b, body)).statusCode,
    200,
  );
  // Reads are not limited.
  assert.equal((await call(app, 'GET', '/admin/roles', a)).statusCode, 200);
});

// --- GET /admin/audit -----------------------------------------------------------------

// #115: event ids are `${src}-${uuid}` (uuid ids from 0030).
const auditUuid = (n: number) =>
  `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const sampleEvent = (n: number, actor: string): Event => ({
  id: `3-${auditUuid(n)}`,
  occurredAt: new Date(Date.UTC(2026, 11, 12, 10, 0, 60 - n)).toISOString(),
  action: 'role.grant',
  actor: { kind: 'user', userId: actor },
  targetUserId: randomUUID(),
  role: 'moderator',
  contentVersionId: null,
  reason,
  // #37 (37b): every audit event carries reviewId (null outside reviews).
  reviewId: null,
  // #37 (37c): and the reversal and rubric fields.
  xpLedgerId: null,
  xpDelta: null,
  rubricVersion: null,
});

test('GET /admin/audit returns events and nextCursor; limit defaults to 50 and the cursor passes through', async () => {
  const a = randomUUID();
  const cursor = Buffer.from(
    JSON.stringify({ at: occurredAt.toISOString(), src: 3, id: auditUuid(7) }),
  ).toString('base64url');
  const events = [
    sampleEvent(1, a),
    { ...sampleEvent(2, a), actor: { kind: 'operator' }, reason: null },
  ];
  const { app, calls } = stubApp({
    roles: adminMap(a),
    auditFeed: async () => ({ events, nextCursor: cursor }),
  });
  const first = await call(app, 'GET', '/admin/audit', a);
  assert.equal(first.statusCode, 200, first.body);
  assert.deepEqual(first.json(), { events, nextCursor: cursor });
  await call(app, 'GET', `/admin/audit?cursor=${cursor}&limit=100`, a);
  await call(app, 'GET', '/admin/audit?limit=1', a);
  assert.deepEqual(
    calls.filter((c) => c.name === 'auditFeed').map((c) => c.args),
    [
      [a, null, 50],
      [a, cursor, 100],
      [a, null, 1],
    ],
  );
});

test('GET /admin/audit rejects a bad limit with 400 and no store call', async () => {
  const a = randomUUID();
  const { app, count } = stubApp({ roles: adminMap(a) });
  for (const limit of ['0', '101', '-1', '1.5', 'abc'])
    problem(
      await call(app, 'GET', `/admin/audit?limit=${limit}`, a),
      400,
      'invalid_request',
    );
  assert.equal(count('auditFeed'), 0);
});

test('GET /admin/audit maps a bad cursor to 400', async () => {
  const a = randomUUID();
  const { app } = stubApp({
    roles: adminMap(a),
    auditFeed: async () => {
      throw fail('invalid');
    },
  });
  problem(
    await call(app, 'GET', '/admin/audit?cursor=not-a-cursor', a),
    400,
    'invalid_request',
  );
});

test('GET /admin/audit is 500 on a store failure', async () => {
  const a = randomUUID();
  const { app } = stubApp({
    roles: adminMap(a),
    auditFeed: async () => {
      throw new Error('boom');
    },
  });
  assert.equal((await call(app, 'GET', '/admin/audit', a)).statusCode, 500);
});

// --- AC15: no email, provider name or operator name; quiet logs ---------------------------

test('AC15: responses and logs never carry an email, provider name, operator name, reason or target id', async () => {
  const log: string[] = [];
  const a = randomUUID();
  const target = randomUUID();
  const privateReason = 'Private note about a learner health issue';
  const { app } = stubApp({
    roles: adminMap(a),
    log,
    holders: async () => [{ userId: target, role: 'editor', grantedAt: null }],
    auditFeed: async () => ({
      events: [
        { ...sampleEvent(1, a), targetUserId: target, reason: privateReason },
        { ...sampleEvent(2, a), actor: { kind: 'operator' }, reason: null },
      ],
      nextCursor: null,
    }),
  });
  const start = bodies.length;
  for (const url of ['/admin/me', '/admin/roles', '/admin/audit'])
    assert.equal((await call(app, 'GET', url, a)).statusCode, 200, url);
  await call(app, 'POST', '/admin/role-changes', a, {
    userId: target,
    role: 'editor',
    enabled: true,
    reason: privateReason,
  });
  await call(app, 'POST', '/admin/role-changes', a, {
    userId: target,
    role: 'editor',
    enabled: true,
    reason: `${privateReason}\n`,
  });
  await call(app, 'POST', '/admin/role-changes', randomUUID(), {
    userId: target,
    role: 'editor',
    enabled: true,
    reason: privateReason,
  });
  const failing = stubApp({
    roles: adminMap(a),
    log,
    setRole: async () => {
      throw new Error(`failed for ${target}: ${privateReason}`);
    },
    auditFeed: async () => {
      throw new Error(`failed for ${target}`);
    },
  });
  await call(failing.app, 'POST', '/admin/role-changes', a, {
    userId: target,
    role: 'editor',
    enabled: true,
    reason: privateReason,
  });
  await call(failing.app, 'GET', '/admin/audit', a);
  const responses = bodies.slice(start).join('\n');
  for (const value of [email, providerName, operatorName, 'github'])
    assert.ok(!responses.includes(value), `response contains ${value}`);
  assert.ok(log.length > 0, 'logs were captured');
  const logged = log.join('\n');
  for (const value of [privateReason, target, email, providerName])
    assert.ok(!logged.includes(value), `log contains ${value}`);
});

// --- AC8 (API): grants made through the API work in the existing paths ----------------------

test('AC8: real store: the bootstrap admin grants editor through the API, the editor can use content admin, and a revoked admin is refused', async () => {
  const create = (databasePackage as Record<string, unknown>)
    .createAdminRoleStore as ((db: unknown) => unknown) | undefined;
  assert.equal(typeof create, 'function', 'createAdminRoleStore exported');
  const database = await createTestDatabase();
  const asOperator = () =>
    database.client.exec('set session authorization postgres');
  const asApi = () =>
    database.client.exec('set session authorization elzero_api');
  try {
    const { userA: admin, userB: editor } = database;
    await database.client.query(
      `select admin_private.operator_set_role($1, 'admin', true, 'Initial admin')`,
      [admin],
    );
    await asApi();
    const app = createApp(
      loose({
        auth,
        adminRoles: create!(database.db),
        contentAdmin: createContentAdminStore(database.db),
        logStream: { write: () => undefined },
      }),
    );
    assert.deepEqual((await call(app, 'GET', '/admin/me', admin)).json(), {
      roles: { ...none, admin: true },
    });
    assert.equal(
      (await call(app, 'GET', '/admin/content-versions', editor)).statusCode,
      403,
    );
    const granted = await call(app, 'POST', '/admin/role-changes', admin, {
      userId: editor,
      role: 'editor',
      enabled: true,
      reason: 'Imports the spring snapshot',
    });
    assert.equal(granted.statusCode, 200, granted.body);
    assert.equal(granted.json().outcome, 'changed');
    assert.ok(!Number.isNaN(Date.parse(granted.json().occurredAt)));
    assert.equal(
      (await call(app, 'GET', '/admin/content-versions', editor)).statusCode,
      200,
    );
    assert.deepEqual((await call(app, 'GET', '/admin/me', editor)).json(), {
      roles: { ...none, editor: true },
    });
    const again = await call(app, 'POST', '/admin/role-changes', admin, {
      userId: editor,
      role: 'editor',
      enabled: true,
      reason: 'Imports the spring snapshot',
    });
    assert.deepEqual(again.json(), { outcome: 'unchanged', occurredAt: null });
    problem(
      await call(app, 'POST', '/admin/role-changes', admin, {
        userId: admin,
        role: 'moderator',
        enabled: true,
        reason: 'Self promotion',
      }),
      409,
      'self_change',
    );
    problem(
      await call(app, 'POST', '/admin/role-changes', admin, {
        userId: randomUUID(),
        role: 'moderator',
        enabled: true,
        reason: 'Unknown account',
      }),
      404,
      'user_not_found',
    );
    const holders = await call(app, 'GET', '/admin/roles', admin);
    assert.equal(holders.statusCode, 200, holders.body);
    assert.deepEqual(
      (holders.json().holders as { userId: string; role: string }[])
        .map((h) => `${h.role}:${h.userId}`)
        .sort(),
      [`admin:${admin}`, `editor:${editor}`].sort(),
    );
    const audit = await call(app, 'GET', '/admin/audit?limit=10', admin);
    assert.equal(audit.statusCode, 200, audit.body);
    const events = audit.json().events as Record<string, unknown>[];
    assert.equal(events.length, 2);
    assert.deepEqual(events[0].actor, { kind: 'user', userId: admin });
    assert.equal(events[0].reason, 'Imports the spring snapshot');
    assert.deepEqual(events[1].actor, { kind: 'operator' });
    assert.doesNotMatch(audit.body, /postgres|operator_name|operatorName/);
    // A cursor that passes the shape but not Postgres' ranges is a 400,
    // never a 500 with an error log.
    const tampered = (value: object) =>
      Buffer.from(JSON.stringify(value)).toString('base64url');
    for (const cursor of [
      tampered({ at: '0000-01-01T00:00:00Z', src: 3, id: '1' }),
      tampered({ at: '2026-02-30T00:00:00Z', src: 3, id: '1' }),
      tampered({ at: '2026-02-29T00:00:00Z', src: 3, id: '1' }),
      tampered({ at: '2026-04-31T00:00:00Z', src: 3, id: '1' }),
      tampered({
        at: '2026-12-12T10:00:00Z',
        src: 3,
        id: '9999999999999999999',
      }),
    ])
      problem(
        await call(app, 'GET', `/admin/audit?cursor=${cursor}`, admin),
        400,
        'invalid_request',
      );
    problem(await call(app, 'GET', '/admin/audit', editor), 403, 'forbidden');

    await asOperator();
    await database.client.query(
      `select admin_private.operator_set_role($1, 'admin', false, 'Left the team')`,
      [admin],
    );
    await asApi();
    problem(
      await call(app, 'POST', '/admin/role-changes', admin, {
        userId: editor,
        role: 'editor',
        enabled: false,
        reason: 'Should be refused',
      }),
      403,
      'forbidden',
    );
    problem(await call(app, 'GET', '/admin/roles', admin), 403, 'forbidden');
    assert.equal(
      (await call(app, 'GET', '/admin/content-versions', editor)).statusCode,
      200,
      'the editor grant stays',
    );
    await app.close();
  } finally {
    await asOperator();
    await database.close();
  }
});

// admin-unpublish A14 (spec .abdy/jobs/admin-unpublish/spec.md): the audit
// feed carries content withdrawals and discards from the content log
// (source 2) as content.withdraw and content.discard.
test('admin-unpublish A14: GET /admin/audit passes content.withdraw and content.discard events through', async () => {
  const a = randomUUID();
  const versionId = randomUUID();
  const events = ['content.withdraw', 'content.discard'].map((action, n) => ({
    ...sampleEvent(n + 1, a),
    id: `2-${auditUuid(n + 1)}`,
    action,
    targetUserId: null,
    role: null,
    contentVersionId: versionId,
    reason: null,
  }));
  const { app } = stubApp({
    roles: adminMap(a),
    auditFeed: async () => ({ events, nextCursor: null }),
  });
  const response = await call(app, 'GET', '/admin/audit', a);
  assert.equal(response.statusCode, 200, response.body);
  assert.deepEqual(response.json(), { events, nextCursor: null });
});
