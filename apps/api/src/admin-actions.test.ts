import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, test } from 'node:test';
import * as databasePackage from '@elzero/database';
import { createAdminRoleStore, createChallengeStore } from '@elzero/database';
import { createTestDatabase } from '@elzero/database/testing';
import * as shared from '@elzero/shared';
import { challengeSeeds, levelForXp, rewardsConfig } from '@elzero/shared';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
} from 'jose';
import { createApp, type AppOptions } from './app.js';
import * as limits from './write-limit.js';

// #37 (37c) AC17-AC19: the admin action routes in apps/api/src/admin-actions.ts,
// inside the authenticated /v1 plugin under /admin:
//   GET  /v1/admin/rewards-config
//   GET  /v1/admin/xp?userId=
//   POST /v1/admin/xp-reversals
//   GET  /v1/admin/certificates?userId= | ?code=
//   POST /v1/admin/certificate-revocations
//   GET  /v1/admin/rubrics
// Contract (beyond the spec): createApp takes `adminActions`, the store from
// createAdminActionStore (xpLedger(actor, learner) -> { balance, rows, more },
// reverseXp(actor, { userId, ledgerId, reason }) -> { outcome, occurredAt,
// xpDelta, challenges }, certificate(actor, { userId } | { code }) -> the
// certificate or null, revokeCertificate(actor, { userId, reason }) ->
// { outcome, occurredAt, revokedAt }, rubrics(actor) -> versions), and uses
// `adminRoles.myRoles` (37a) for the admin check that runs before any
// parsing. Either store null -> 503. Store failures are errors with `code`
// 'invalid' | 'forbidden' | 'self_change' | 'target_not_found' | 'not_found'
// | 'not_reversible' (AdminRoleError if exported). challengesTakenBack counts
// the reconciled challenges whose outcome is 'reversed'. Dates may come from
// the store as Date or ISO string; responses are ISO. Responses parse with
// the shared schemas. ADMIN_ACTION_WRITES_PER_WINDOW is exported from
// write-limit.ts or admin-actions.ts. Most tests use stub stores; the last
// runs the real stores and migrations (PGlite as elzero_api).
const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
const email = 'admin.actions@example.test';
const providerName = 'Mona Provider';
let privateKey: CryptoKey;
let auth: AppOptions['auth'];
const bodies: string[] = [];

type Method = 'GET' | 'POST';
type App = ReturnType<typeof createApp>;
type Res = Awaited<ReturnType<App['inject']>>;
type Roles = Record<
  'admin' | 'editor' | 'publisher' | 'reviewer' | 'moderator',
  boolean
>;
type Row = Record<string, unknown>;
const none: Roles = {
  admin: false,
  editor: false,
  publisher: false,
  reviewer: false,
  moderator: false,
};
const reason = 'Grading mistake on the HTML task';
const occurredAt = new Date('2026-12-12T10:15:30.000Z');
const issuedAt = new Date('2026-11-01T08:00:00.000Z');
const canonical = '0123456789abcdefghjkmnpqrstvwxyz';
const display = '0123-4567-89AB-CDEF-GHJK-MNPQ-RSTV-WXYZ';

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
type Schema = { safeParse(value: unknown): { success: boolean } };
const parses = (name: string, value: unknown) => {
  const schema = (shared as unknown as Record<string, Schema | undefined>)[
    name
  ];
  assert.ok(schema && typeof schema.safeParse === 'function', name);
  assert.equal(schema.safeParse(value).success, true, `${name}: ${value}`);
};

// --- Stub stores ---------------------------------------------------------------

const ledgerRow = (n: number, extra: Row = {}): Row => ({
  id: randomUUID(),
  entryKind: 'award',
  eventKind: 'assignment_pass',
  sourceId: `html.task-${n}`,
  awardVersion: 1,
  xp: 20,
  createdAt: new Date(Date.UTC(2026, 10, n, 9)),
  reversesId: null,
  reversedAt: null,
  reversible: true,
  ...extra,
});
const certificateRecord = (userId: string, extra: Row = {}): Row => ({
  userId,
  verificationCode: canonical,
  printedName: 'Eslam Bahaa',
  status: 'active',
  issuedAt,
  revokedAt: null,
  contentVersionId: '0b1c2d3e-4f50-4617-8899-aabbccddeeff',
  ...extra,
});
const rubricList = (): Row[] => [
  {
    version: 2,
    status: 'approved',
    createdAt: occurredAt,
    total: 100,
    criteria: [{ key: 'correctness', maxPoints: 100, position: 1 }],
    approval: { occurredAt, by: 'operator', reason: 'Spring term' },
  },
  {
    version: 1,
    status: 'approved',
    createdAt: issuedAt,
    total: 100,
    criteria: [
      { key: 'correctness', maxPoints: 40, position: 1 },
      { key: 'structure_semantics', maxPoints: 25, position: 2 },
      { key: 'styling_responsive', maxPoints: 20, position: 3 },
      { key: 'code_quality', maxPoints: 15, position: 4 },
    ],
    approval: null,
  },
];

type Overrides = Partial<{
  xpLedger: (actor: string, learner: string) => Promise<unknown>;
  reverseXp: (actor: string, input: Row) => Promise<unknown>;
  certificate: (actor: string, input: Row) => Promise<unknown>;
  revokeCertificate: (actor: string, input: Row) => Promise<unknown>;
  rubrics: (actor: string) => Promise<unknown>;
  myRoles: (actor: string) => Promise<Roles>;
}>;
function stubApp({
  admins = [] as string[],
  log = [] as string[],
  ...overrides
}: Overrides & { admins?: string[]; log?: string[] } = {}) {
  const calls: { name: string; args: unknown[] }[] = [];
  const record = (name: string, args: unknown[]) => calls.push({ name, args });
  const isAdmin = (actor: string) => admins.includes(actor);
  const guard = (actor: string) => {
    if (!isAdmin(actor)) throw fail('forbidden');
  };
  const adminRoles = {
    async myRoles(actor: string) {
      record('myRoles', [actor]);
      if (overrides.myRoles) return overrides.myRoles(actor);
      return { ...none, admin: isAdmin(actor) };
    },
    async holders(actor: string) {
      record('holders', [actor]);
      guard(actor);
      return [];
    },
    async setRole(actor: string) {
      record('setRole', [actor]);
      guard(actor);
      return { outcome: 'unchanged', occurredAt: null };
    },
    async auditFeed(actor: string) {
      record('auditFeed', [actor]);
      guard(actor);
      return { events: [], nextCursor: null };
    },
  };
  const adminActions = {
    async xpLedger(actor: string, learner: string) {
      record('xpLedger', [actor, learner]);
      guard(actor);
      if (overrides.xpLedger) return overrides.xpLedger(actor, learner);
      return { balance: 20, rows: [ledgerRow(1)], more: false };
    },
    async reverseXp(actor: string, input: Row) {
      record('reverseXp', [actor, input]);
      guard(actor);
      if (overrides.reverseXp) return overrides.reverseXp(actor, input);
      return { outcome: 'reversed', occurredAt, xpDelta: -20, challenges: [] };
    },
    async certificate(actor: string, input: Row) {
      record('certificate', [actor, input]);
      guard(actor);
      if (overrides.certificate) return overrides.certificate(actor, input);
      return certificateRecord(String(input.userId ?? randomUUID()));
    },
    async revokeCertificate(actor: string, input: Row) {
      record('revokeCertificate', [actor, input]);
      guard(actor);
      if (overrides.revokeCertificate)
        return overrides.revokeCertificate(actor, input);
      return { outcome: 'revoked', occurredAt, revokedAt: occurredAt };
    },
    async rubrics(actor: string) {
      record('rubrics', [actor]);
      guard(actor);
      if (overrides.rubrics) return overrides.rubrics(actor);
      return rubricList();
    },
  };
  const app = createApp(
    loose({
      auth,
      adminRoles,
      adminActions,
      logStream: { write: (line: string) => void log.push(line) },
    }),
  );
  const storeNames = [
    'xpLedger',
    'reverseXp',
    'certificate',
    'revokeCertificate',
    'rubrics',
  ];
  return {
    app,
    calls,
    count: (name: string) => calls.filter((c) => c.name === name).length,
    storeCalls: () => calls.filter((c) => storeNames.includes(c.name)).length,
  };
}

before(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: 'ES256' };
  auth = { issuer, keys: createLocalJWKSet({ keys: [jwk] }) };
});

const learner = randomUUID();
const reversalBody = () => ({
  userId: learner,
  ledgerId: randomUUID(),
  reason,
});
const routes = (): [Method, string, object?][] => [
  ['GET', '/admin/rewards-config'],
  ['GET', `/admin/xp?userId=${learner}`],
  ['POST', '/admin/xp-reversals', reversalBody()],
  ['GET', `/admin/certificates?userId=${learner}`],
  ['POST', '/admin/certificate-revocations', { userId: learner, reason }],
  ['GET', '/admin/rubrics'],
];

// --- 401 / 503 / cache -----------------------------------------------------------

test('AC17: every admin action route is 401 without a valid token', async () => {
  const { app, calls } = stubApp();
  for (const [method, url, payload] of routes()) {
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

test('AC17: every admin action route is 503 without the stores', async () => {
  const app = createApp(
    loose({
      auth,
      adminRoles: null,
      adminActions: null,
      logStream: { write: () => undefined },
    }),
  );
  for (const [method, url, payload] of routes()) {
    const res = await call(app, method, url, randomUUID(), payload);
    assert.equal(res.statusCode, 503, url);
  }
});

test('AC17: admin action responses are private, no-store, also on a refusal', async () => {
  const a = randomUUID();
  const { app } = stubApp({ admins: [a] });
  for (const [method, url, payload] of routes()) {
    const res = await call(app, method, url, a, payload);
    assert.equal(res.statusCode, 200, `${url}: ${res.body}`);
    const cache = String(res.headers['cache-control']);
    assert.match(cache, /private/, url);
    assert.match(cache, /no-store/, url);
  }
  const res = await call(app, 'GET', '/admin/rubrics', randomUUID());
  assert.match(String(res.headers['cache-control']), /no-store/);
});

// --- identical 403 before validation ---------------------------------------------

test('AC17: non-admins get identical 403 bodies from every route and nothing reaches the action store', async () => {
  const roles = new Map<string, Roles>([
    [randomUUID(), { ...none }],
    [randomUUID(), { ...none, editor: true, publisher: true }],
    [randomUUID(), { ...none, reviewer: true }],
    [randomUUID(), { ...none, moderator: true }],
  ]);
  const { app, storeCalls } = stubApp({
    myRoles: async (actor) => roles.get(actor) ?? { ...none },
  });
  const seen = new Set<string>();
  for (const user of roles.keys())
    for (const [method, url, payload] of routes()) {
      const res = await call(app, method, url, user, payload);
      problem(res, 403, 'forbidden');
      seen.add(JSON.stringify(withoutRequestId(res)));
    }
  assert.equal(seen.size, 1, 'one 403 body for every case');
  assert.equal(storeCalls(), 0);
});

test('AC17: a non-admin request is 403 before query or body validation, whatever it holds', async () => {
  const user = randomUUID();
  const { app, storeCalls } = stubApp();
  const reference = JSON.stringify(
    withoutRequestId(await call(app, 'GET', '/admin/rubrics', user)),
  );
  const cases: [Method, string, (object | string)?][] = [
    ['GET', '/admin/xp'],
    ['GET', '/admin/xp?userId=nope'],
    ['GET', '/admin/certificates'],
    ['GET', `/admin/certificates?userId=${learner}&code=${canonical}`],
    ['GET', '/admin/certificates?code=short'],
    ['POST', '/admin/xp-reversals', {}],
    ['POST', '/admin/xp-reversals', '{"broken json'],
    ['POST', '/admin/xp-reversals', { ...reversalBody(), reason: 'ab' }],
    ['POST', '/admin/certificate-revocations', '[]'],
    ['POST', '/admin/certificate-revocations', { userId: 'x', reason: 'x' }],
  ];
  for (const [method, url, payload] of cases) {
    const res = await call(app, method, url, user, payload);
    problem(res, 403, 'forbidden');
    assert.equal(JSON.stringify(withoutRequestId(res)), reference, url);
    assert.equal(res.json().details, undefined, 'no schema details');
  }
  assert.equal(storeCalls(), 0);
});

test('AC17: the forbidden 403 from the store matches the API pre-check body', async () => {
  const a = randomUUID();
  const { app } = stubApp({
    admins: [a],
    reverseXp: async () => {
      throw fail('forbidden');
    },
  });
  const fromStore = await call(app, 'POST', '/admin/xp-reversals', a, {
    ...reversalBody(),
  });
  const fromCheck = await call(
    app,
    'POST',
    '/admin/xp-reversals',
    randomUUID(),
    reversalBody(),
  );
  problem(fromStore, 403, 'forbidden');
  problem(fromCheck, 403, 'forbidden');
  assert.deepEqual(withoutRequestId(fromStore), withoutRequestId(fromCheck));
});

// --- GET /admin/rewards-config ------------------------------------------------------

test('AC17: rewards-config equals rewardsConfig and challengeSeeds of the running API and needs only the admin check', async () => {
  const a = randomUUID();
  const { app, calls } = stubApp({ admins: [a] });
  const res = await call(app, 'GET', '/admin/rewards-config', a);
  assert.equal(res.statusCode, 200, res.body);
  assert.deepEqual(res.json(), {
    version: rewardsConfig.version,
    xp: {
      assignment_pass: rewardsConfig.xp.assignment_pass,
      project_accepted: rewardsConfig.xp.project_accepted,
      placement_pass: rewardsConfig.xp.placement_pass,
    },
    levels: [...rewardsConfig.levels],
    challenges: challengeSeeds.map((seed) => ({
      key: seed.key,
      kind: seed.kind,
      version: seed.version,
      xp: seed.xp,
      target: seed.target,
      effectiveFrom: seed.effectiveFrom,
    })),
  });
  parses('rewardsConfigViewSchema', res.json());
  assert.deepEqual(
    calls.map((c) => c.name),
    ['myRoles'],
  );
});

// --- GET /admin/xp -------------------------------------------------------------------

test('AC17: GET /admin/xp returns balance, level, nextLevelAt and ISO rows for the admin caller', async () => {
  const a = randomUUID();
  const reversed = ledgerRow(2, {
    reversedAt: occurredAt,
    reversible: false,
  });
  const reversal = ledgerRow(3, {
    entryKind: 'reversal',
    xp: -20,
    reversesId: reversed.id,
    reversible: false,
    createdAt: occurredAt.toISOString(),
  });
  const rows = [reversal, reversed, ledgerRow(1, { xp: 60 })];
  const { app, calls } = stubApp({
    admins: [a],
    xpLedger: async () => ({ balance: 60, rows, more: true }),
  });
  const res = await call(app, 'GET', `/admin/xp?userId=${learner}`, a);
  assert.equal(res.statusCode, 200, res.body);
  const { level, nextLevelAt } = levelForXp(60);
  const iso = (value: unknown) =>
    value === null ? null : new Date(value as string).toISOString();
  assert.deepEqual(res.json(), {
    userId: learner,
    balance: 60,
    level,
    nextLevelAt,
    rows: rows.map((row) => ({
      ...row,
      createdAt: iso(row.createdAt),
      reversedAt: iso(row.reversedAt),
    })),
    more: true,
  });
  parses('adminXpResponseSchema', res.json());
  assert.deepEqual(
    calls.filter((c) => c.name === 'xpLedger').map((c) => c.args),
    [[a, learner]],
  );
});

test('AC17: GET /admin/xp: a bad or missing userId is 400; an unknown learner is 404 user_not_found', async () => {
  const a = randomUUID();
  const { app, count } = stubApp({ admins: [a] });
  for (const url of [
    '/admin/xp',
    '/admin/xp?userId=nope',
    `/admin/xp?userId=${learner}x`,
  ])
    problem(await call(app, 'GET', url, a), 400, 'invalid_request');
  assert.equal(count('xpLedger'), 0);
  const missing = stubApp({
    admins: [a],
    xpLedger: async () => {
      throw fail('target_not_found');
    },
  });
  problem(
    await call(missing.app, 'GET', `/admin/xp?userId=${learner}`, a),
    404,
    'user_not_found',
  );
});

// --- POST /admin/xp-reversals --------------------------------------------------------

test('AC17: POST /admin/xp-reversals returns the outcome and counts the challenge awards taken back', async () => {
  const a = randomUUID();
  const { app, calls } = stubApp({
    admins: [a],
    reverseXp: async () => ({
      outcome: 'reversed',
      occurredAt,
      xpDelta: -20,
      challenges: [
        { key: 'wk', sourceId: 'wk:1', outcome: 'reversed' },
        { key: 'mo', sourceId: 'mo:1', outcome: 'kept' },
        { key: 'mo2', sourceId: 'mo:2', outcome: 'skipped' },
        { key: 'wk2', sourceId: 'wk:2', outcome: 'reversed' },
      ],
    }),
  });
  const body = reversalBody();
  const res = await call(app, 'POST', '/admin/xp-reversals', a, {
    ...body,
    reason: `  ${reason}  `,
  });
  assert.equal(res.statusCode, 200, res.body);
  assert.deepEqual(res.json(), {
    outcome: 'reversed',
    occurredAt: occurredAt.toISOString(),
    xpDelta: -20,
    challengesTakenBack: 2,
  });
  parses('xpReversalResponseSchema', res.json());
  assert.deepEqual(
    calls.filter((c) => c.name === 'reverseXp').map((c) => c.args),
    [[a, body]],
    'normalised reason, caller as actor',
  );
});

test('AC17: an unchanged reversal is 200 with nulls; no Idempotency-Key is needed', async () => {
  const a = randomUUID();
  const { app } = stubApp({
    admins: [a],
    reverseXp: async () => ({
      outcome: 'unchanged',
      occurredAt: null,
      xpDelta: null,
      challenges: [],
    }),
  });
  const body = reversalBody();
  for (let n = 0; n < 2; n++) {
    const res = await call(app, 'POST', '/admin/xp-reversals', a, body);
    assert.equal(res.statusCode, 200, res.body);
    assert.deepEqual(res.json(), {
      outcome: 'unchanged',
      occurredAt: null,
      xpDelta: null,
      challengesTakenBack: 0,
    });
  }
});

test('AC17: invalid reversal bodies are 400 with paths and codes only and no store call', async () => {
  const a = randomUUID();
  const { app, count } = stubApp({ admins: [a] });
  const valid = reversalBody();
  const hidden = 'Secret reason with personal data';
  for (const payload of [
    { ...valid, reason: 'ab' },
    { ...valid, reason: `${hidden}\nsecond line` },
    { ...valid, reason: `${hidden}\u200b` },
    { ...valid, reason: `${hidden}\u202e` },
    { ...valid, reason: 'x'.repeat(501) },
    { ...valid, ledgerId: 'not-a-uuid' },
    { ...valid, userId: 'not-a-uuid' },
    { ...valid, xp: 20 },
    { userId: valid.userId, ledgerId: valid.ledgerId },
    '{"broken json',
    '[]',
  ]) {
    const res = await call(app, 'POST', '/admin/xp-reversals', a, payload);
    problem(res, 400, 'invalid_request');
    assert.doesNotMatch(res.body, new RegExp(hidden), 'reason not echoed');
    assert.doesNotMatch(res.body, /not-a-uuid/, 'value not echoed');
    const details = res.json().details as unknown;
    if (details !== undefined) {
      assert.ok(Array.isArray(details), 'details is a list');
      for (const d of details as Row[])
        assert.deepEqual(Object.keys(d).sort(), ['code', 'path']);
    }
  }
  assert.equal(count('reverseXp'), 0);
});

test('AC17: reversal store failures map to 400, 403, 404, 409, 422 and 500', async () => {
  const a = randomUUID();
  for (const [code, status, problemCode] of [
    ['invalid', 400, 'invalid_request'],
    ['forbidden', 403, 'forbidden'],
    ['not_found', 404, 'ledger_entry_not_found'],
    ['self_change', 409, 'self_change'],
    ['not_reversible', 422, 'not_reversible'],
  ] as const) {
    const { app } = stubApp({
      admins: [a],
      reverseXp: async () => {
        throw fail(code);
      },
    });
    problem(
      await call(app, 'POST', '/admin/xp-reversals', a, reversalBody()),
      status,
      problemCode,
    );
  }
  const body = reversalBody();
  const { app } = stubApp({
    admins: [a],
    reverseXp: async () => {
      throw new Error(`admin_private failure for ${body.ledgerId}`);
    },
  });
  const res = await call(app, 'POST', '/admin/xp-reversals', a, body);
  assert.equal(res.statusCode, 500);
  assert.doesNotMatch(res.body, new RegExp(body.ledgerId));
});

// --- GET /admin/certificates ----------------------------------------------------------

test('AC17: GET /admin/certificates finds by userId or by code in any form, passing the canonical code', async () => {
  const a = randomUUID();
  const { app, calls } = stubApp({ admins: [a] });
  const byUser = await call(
    app,
    'GET',
    `/admin/certificates?userId=${learner}`,
    a,
  );
  assert.equal(byUser.statusCode, 200, byUser.body);
  const record = certificateRecord(learner);
  assert.deepEqual(byUser.json(), {
    certificate: { ...record, issuedAt: issuedAt.toISOString() },
  });
  parses('adminCertificateResponseSchema', byUser.json());
  for (const code of [
    canonical,
    display,
    display.toLowerCase(),
    encodeURIComponent(` ${display} `),
  ])
    assert.equal(
      (await call(app, 'GET', `/admin/certificates?code=${code}`, a))
        .statusCode,
      200,
      code,
    );
  assert.deepEqual(
    calls.filter((c) => c.name === 'certificate').map((c) => c.args),
    [
      [a, { userId: learner }],
      [a, { code: canonical }],
      [a, { code: canonical }],
      [a, { code: canonical }],
      [a, { code: canonical }],
    ],
  );
});

test('AC17: GET /admin/certificates: both, neither or a bad value is 400; none found is 404 certificate_not_found', async () => {
  const a = randomUUID();
  const { app, count } = stubApp({ admins: [a] });
  for (const url of [
    '/admin/certificates',
    `/admin/certificates?userId=${learner}&code=${canonical}`,
    '/admin/certificates?userId=nope',
    '/admin/certificates?code=short',
    `/admin/certificates?code=${'u'.repeat(32)}`,
  ])
    problem(await call(app, 'GET', url, a), 400, 'invalid_request');
  assert.equal(count('certificate'), 0);
  const empty = stubApp({ admins: [a], certificate: async () => null });
  problem(
    await call(empty.app, 'GET', `/admin/certificates?userId=${learner}`, a),
    404,
    'certificate_not_found',
  );
  problem(
    await call(empty.app, 'GET', `/admin/certificates?code=${canonical}`, a),
    404,
    'certificate_not_found',
  );
});

test('AC17: a revoked certificate shows its status and revocation time', async () => {
  const a = randomUUID();
  const { app } = stubApp({
    admins: [a],
    certificate: async (_actor, input) =>
      certificateRecord(String(input.userId), {
        status: 'revoked',
        revokedAt: occurredAt,
      }),
  });
  const res = await call(
    app,
    'GET',
    `/admin/certificates?userId=${learner}`,
    a,
  );
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(res.json().certificate.status, 'revoked');
  assert.equal(res.json().certificate.revokedAt, occurredAt.toISOString());
  parses('adminCertificateResponseSchema', res.json());
});

// --- POST /admin/certificate-revocations ------------------------------------------------

test('AC17: POST /admin/certificate-revocations returns revoked, then unchanged with the first revocation time', async () => {
  const a = randomUUID();
  let first = true;
  const { app, calls } = stubApp({
    admins: [a],
    revokeCertificate: async () => {
      const outcome = first
        ? { outcome: 'revoked', occurredAt, revokedAt: occurredAt }
        : { outcome: 'unchanged', occurredAt: null, revokedAt: occurredAt };
      first = false;
      return outcome;
    },
  });
  const res = await call(app, 'POST', '/admin/certificate-revocations', a, {
    userId: learner,
    reason: ` ${reason} `,
  });
  assert.equal(res.statusCode, 200, res.body);
  assert.deepEqual(res.json(), {
    outcome: 'revoked',
    occurredAt: occurredAt.toISOString(),
    revokedAt: occurredAt.toISOString(),
  });
  parses('certificateRevocationResponseSchema', res.json());
  const again = await call(app, 'POST', '/admin/certificate-revocations', a, {
    userId: learner,
    reason,
  });
  assert.deepEqual(again.json(), {
    outcome: 'unchanged',
    occurredAt: null,
    revokedAt: occurredAt.toISOString(),
  });
  assert.deepEqual(
    calls.filter((c) => c.name === 'revokeCertificate').map((c) => c.args),
    [
      [a, { userId: learner, reason }],
      [a, { userId: learner, reason }],
    ],
  );
});

test('AC17: revocation bodies are validated and store failures map to 400, 403, 404, 409 and 500', async () => {
  const a = randomUUID();
  const { app, count } = stubApp({ admins: [a] });
  for (const payload of [
    { userId: learner, reason: 'ab' },
    { userId: learner },
    { userId: 'nope', reason },
    { code: canonical, reason },
    { userId: learner, reason, code: canonical },
    '{"broken json',
  ])
    problem(
      await call(app, 'POST', '/admin/certificate-revocations', a, payload),
      400,
      'invalid_request',
    );
  assert.equal(count('revokeCertificate'), 0);
  for (const [code, status, problemCode] of [
    ['invalid', 400, 'invalid_request'],
    ['forbidden', 403, 'forbidden'],
    ['not_found', 404, 'certificate_not_found'],
    ['self_change', 409, 'self_change'],
  ] as const) {
    const failing = stubApp({
      admins: [a],
      revokeCertificate: async () => {
        throw fail(code);
      },
    });
    problem(
      await call(failing.app, 'POST', '/admin/certificate-revocations', a, {
        userId: learner,
        reason,
      }),
      status,
      problemCode,
    );
  }
  const broken = stubApp({
    admins: [a],
    revokeCertificate: async () => {
      throw new Error('boom');
    },
  });
  assert.equal(
    (
      await call(broken.app, 'POST', '/admin/certificate-revocations', a, {
        userId: learner,
        reason,
      })
    ).statusCode,
    500,
  );
});

// --- GET /admin/rubrics -----------------------------------------------------------------

test('AC17: GET /admin/rubrics returns every version with ISO dates', async () => {
  const a = randomUUID();
  const { app } = stubApp({ admins: [a] });
  const res = await call(app, 'GET', '/admin/rubrics', a);
  assert.equal(res.statusCode, 200, res.body);
  const [v2, v1] = rubricList();
  assert.deepEqual(res.json(), {
    versions: [
      {
        ...v2,
        createdAt: occurredAt.toISOString(),
        approval: {
          occurredAt: occurredAt.toISOString(),
          by: 'operator',
          reason: 'Spring term',
        },
      },
      { ...v1, createdAt: issuedAt.toISOString() },
    ],
  });
  parses('rubricVersionsResponseSchema', res.json());
  const broken = stubApp({
    admins: [a],
    rubrics: async () => {
      throw new Error('boom');
    },
  });
  assert.equal(
    (await call(broken.app, 'GET', '/admin/rubrics', a)).statusCode,
    500,
  );
});

// --- the shared write limit ----------------------------------------------------------------

test('AC17: the two POSTs share a limit of 30 per admin per minute: the 31st is 429 with Retry-After and no store call; others are not affected', async () => {
  const constant =
    (limits as Record<string, unknown>).ADMIN_ACTION_WRITES_PER_WINDOW ??
    ((await import('./admin-actions.js' as string).catch(() => ({}))) as Row)
      .ADMIN_ACTION_WRITES_PER_WINDOW;
  assert.equal(constant, 30, 'ADMIN_ACTION_WRITES_PER_WINDOW');
  const a = randomUUID();
  const b = randomUUID();
  const { app, count, storeCalls } = stubApp({ admins: [a, b] });
  for (let n = 0; n < 15; n++) {
    assert.equal(
      (await call(app, 'POST', '/admin/xp-reversals', a, reversalBody()))
        .statusCode,
      200,
      `reversal ${n + 1}`,
    );
    assert.equal(
      (
        await call(app, 'POST', '/admin/certificate-revocations', a, {
          userId: learner,
          reason,
        })
      ).statusCode,
      200,
      `revocation ${n + 1}`,
    );
  }
  const before = { me: count('myRoles'), store: storeCalls() };
  for (const [url, body] of [
    ['/admin/xp-reversals', reversalBody()],
    ['/admin/certificate-revocations', { userId: learner, reason }],
  ] as const) {
    const res = await call(app, 'POST', url, a, body);
    problem(res, 429, 'rate_limited');
    assert.ok(Number(res.headers['retry-after']) >= 1, 'Retry-After');
  }
  assert.deepEqual({ me: count('myRoles'), store: storeCalls() }, before);
  assert.equal(
    (await call(app, 'POST', '/admin/xp-reversals', b, reversalBody()))
      .statusCode,
    200,
  );
  // Reads are not limited.
  assert.equal(
    (await call(app, 'GET', `/admin/xp?userId=${learner}`, a)).statusCode,
    200,
  );
});

test('AC17: the action limit is separate from the role-change limit', async () => {
  const a = randomUUID();
  const { app } = stubApp({ admins: [a] });
  for (let n = 0; n < 30; n++)
    await call(app, 'POST', '/admin/xp-reversals', a, reversalBody());
  problem(
    await call(app, 'POST', '/admin/xp-reversals', a, reversalBody()),
    429,
    'rate_limited',
  );
  const role = await call(app, 'POST', '/admin/role-changes', a, {
    userId: learner,
    role: 'editor',
    enabled: true,
    reason,
  });
  assert.notEqual(role.statusCode, 429, role.body);
});

// --- AC18: privacy of responses and logs ----------------------------------------------------

test('AC18: logs never carry the reason, user id, ledger id, verification code or printed name; failures log admin_actions_failed', async () => {
  const log: string[] = [];
  const a = randomUUID();
  const target = randomUUID();
  const ledgerId = randomUUID();
  const privateReason = 'Private note about a learner health issue';
  const printedName = 'Zainab Private Name';
  const store = stubApp({
    admins: [a],
    log,
    xpLedger: async () => ({
      balance: 20,
      rows: [ledgerRow(1, { id: ledgerId })],
      more: false,
    }),
    certificate: async () => certificateRecord(target, { printedName }),
  });
  const start = bodies.length;
  await call(store.app, 'GET', `/admin/xp?userId=${target}`, a);
  await call(store.app, 'GET', `/admin/certificates?userId=${target}`, a);
  await call(store.app, 'GET', `/admin/certificates?code=${canonical}`, a);
  await call(store.app, 'GET', `/admin/certificates?code=${display}`, a);
  await call(store.app, 'POST', '/admin/xp-reversals', a, {
    userId: target,
    ledgerId,
    reason: privateReason,
  });
  await call(store.app, 'POST', '/admin/xp-reversals', a, {
    userId: target,
    ledgerId,
    reason: `${privateReason}\n`,
  });
  await call(store.app, 'POST', '/admin/certificate-revocations', a, {
    userId: target,
    reason: privateReason,
  });
  const failing = stubApp({
    admins: [a],
    log,
    reverseXp: async () => {
      throw new Error(`failed for ${target} ${ledgerId}: ${privateReason}`);
    },
    certificate: async () => {
      throw new Error(`failed for ${canonical} ${printedName}`);
    },
    revokeCertificate: async () => {
      throw new Error(`failed for ${target}: ${privateReason}`);
    },
  });
  await call(failing.app, 'POST', '/admin/xp-reversals', a, {
    userId: target,
    ledgerId,
    reason: privateReason,
  });
  await call(failing.app, 'GET', `/admin/certificates?code=${canonical}`, a);
  await call(failing.app, 'POST', '/admin/certificate-revocations', a, {
    userId: target,
    reason: privateReason,
  });
  assert.ok(log.length > 0, 'logs were captured');
  const logged = log.join('\n');
  for (const value of [
    privateReason,
    target,
    ledgerId,
    canonical,
    display,
    display.toLowerCase(),
    printedName,
    email,
    providerName,
  ])
    assert.ok(!logged.includes(value), `log contains ${value}`);
  assert.match(logged, /admin_actions_failed/, 'failure category');
  const responses = bodies.slice(start).join('\n');
  for (const value of [privateReason, email, providerName, 'github'])
    assert.ok(!responses.includes(value), `response contains ${value}`);
});

// --- AC19: /admin/audit maps the new actions and fields ----------------------------------

test('AC19: GET /admin/audit returns the new actions with xpLedgerId, xpDelta and rubricVersion', async () => {
  const a = randomUUID();
  const ledgerId = randomUUID();
  const base = {
    actor: { kind: 'user', userId: a },
    role: null,
    contentVersionId: null,
    reviewId: null,
    xpLedgerId: null,
    xpDelta: null,
    rubricVersion: null,
  };
  const events = [
    {
      ...base,
      id: '3-00000000-0000-4000-8000-000000000003',
      occurredAt: occurredAt.toISOString(),
      action: 'xp.reverse',
      targetUserId: learner,
      reason,
      xpLedgerId: ledgerId,
      xpDelta: -20,
    },
    {
      ...base,
      id: '3-00000000-0000-4000-8000-000000000002',
      occurredAt: occurredAt.toISOString(),
      action: 'certificate.revoke',
      targetUserId: learner,
      reason,
    },
    {
      ...base,
      id: '3-00000000-0000-4000-8000-000000000001',
      occurredAt: occurredAt.toISOString(),
      action: 'rubric.approve',
      actor: { kind: 'operator' },
      targetUserId: null,
      reason: null,
      rubricVersion: 2,
    },
  ];
  const adminRoles = {
    myRoles: async () => ({ ...none, admin: true }),
    holders: async () => [],
    setRole: async () => ({ outcome: 'unchanged', occurredAt: null }),
    auditFeed: async () => ({ events, nextCursor: null }),
  };
  const app = createApp(
    loose({ auth, adminRoles, logStream: { write: () => undefined } }),
  );
  const res = await call(app, 'GET', '/admin/audit', a);
  assert.equal(res.statusCode, 200, res.body);
  assert.deepEqual(res.json(), { events, nextCursor: null });
  parses('auditFeedResponseSchema', res.json());
});

// --- real stores -------------------------------------------------------------------------------

test('AC17-AC19: real stores: an admin reverses an award, revokes a certificate and reads rubrics and the audit through the API', async () => {
  const create = (databasePackage as Record<string, unknown>)
    .createAdminActionStore as
    ((db: unknown, challenges: unknown) => unknown) | undefined;
  assert.equal(typeof create, 'function', 'createAdminActionStore exported');
  const database = await createTestDatabase();
  const q = (text: string, params: unknown[] = []) =>
    database.client.query<Row>(text, params);
  try {
    const { userA: admin, userB: target } = database;
    await q(
      `select admin_private.operator_set_role($1, 'admin', true, 'Initial admin')`,
      [admin],
    );
    const award = (
      await q(
        `insert into public.xp_ledger (user_id, entry_kind, event_kind, source_id, award_version, xp)
         values ($1, 'award', 'project_accepted', 'project-1', 1, 60) returning id`,
        [target],
      )
    ).rows[0].id as string;
    const track = (
      await q(
        `insert into public.tracks (key) values ('front-end') returning id`,
      )
    ).rows[0].id;
    const version = (
      await q(
        `insert into public.content_versions (track_id, label) values ($1, 'v') returning id`,
        [track],
      )
    ).rows[0].id;
    await q(
      `insert into public.certificates (user_id, content_version_id, verification_code, printed_name)
       values ($1, $2, $3, 'Eslam Bahaa')`,
      [target, version, canonical],
    );
    await database.client.exec('set session authorization elzero_api');
    const app = createApp(
      loose({
        auth,
        adminRoles: createAdminRoleStore(database.db),
        adminActions: create!(database.db, createChallengeStore(database.db)),
        logStream: { write: () => undefined },
      }),
    );
    const ledger = await call(app, 'GET', `/admin/xp?userId=${target}`, admin);
    assert.equal(ledger.statusCode, 200, ledger.body);
    assert.equal(ledger.json().balance, 60);
    assert.equal(ledger.json().rows[0].reversible, true);
    parses('adminXpResponseSchema', ledger.json());
    const reversed = await call(app, 'POST', '/admin/xp-reversals', admin, {
      userId: target,
      ledgerId: award,
      reason: 'Project was copied',
    });
    assert.equal(reversed.statusCode, 200, reversed.body);
    assert.equal(reversed.json().outcome, 'reversed');
    assert.equal(reversed.json().xpDelta, -60);
    assert.equal(reversed.json().challengesTakenBack, 0);
    const again = await call(app, 'POST', '/admin/xp-reversals', admin, {
      userId: target,
      ledgerId: award,
      reason: 'Project was copied',
    });
    assert.equal(again.json().outcome, 'unchanged');
    problem(
      await call(app, 'POST', '/admin/xp-reversals', admin, {
        userId: target,
        ledgerId: randomUUID(),
        reason: 'Unknown entry',
      }),
      404,
      'ledger_entry_not_found',
    );
    problem(
      await call(app, 'GET', `/admin/xp?userId=${randomUUID()}`, admin),
      404,
      'user_not_found',
    );
    const found = await call(
      app,
      'GET',
      `/admin/certificates?code=${display}`,
      admin,
    );
    assert.equal(found.statusCode, 200, found.body);
    assert.equal(found.json().certificate.userId, target);
    const revoked = await call(
      app,
      'POST',
      '/admin/certificate-revocations',
      admin,
      { userId: target, reason: 'Plagiarised final project' },
    );
    assert.equal(revoked.statusCode, 200, revoked.body);
    assert.equal(revoked.json().outcome, 'revoked');
    problem(
      await call(app, 'POST', '/admin/certificate-revocations', admin, {
        userId: randomUUID(),
        reason: 'Unknown account',
      }),
      404,
      'certificate_not_found',
    );
    const rubrics = await call(app, 'GET', '/admin/rubrics', admin);
    assert.equal(rubrics.statusCode, 200, rubrics.body);
    parses('rubricVersionsResponseSchema', rubrics.json());
    assert.ok(
      (rubrics.json().versions as Row[]).some((v) => v.version === 1),
      'v1 listed',
    );
    problem(await call(app, 'GET', '/admin/rubrics', target), 403, 'forbidden');
    const audit = await call(app, 'GET', '/admin/audit?limit=10', admin);
    assert.equal(audit.statusCode, 200, audit.body);
    parses('auditFeedResponseSchema', audit.json());
    const events = audit.json().events as Row[];
    const xp = events.find((e) => e.action === 'xp.reverse');
    assert.equal(xp?.xpLedgerId, award);
    assert.equal(xp?.xpDelta, -60);
    assert.equal(xp?.reason, 'Project was copied');
    const cert = events.find((e) => e.action === 'certificate.revoke');
    assert.equal(cert?.targetUserId, target);
    assert.ok(!audit.body.includes(canonical), 'no code in the audit');
  } finally {
    await database.client.exec('set session authorization postgres');
    await database.close();
  }
});
