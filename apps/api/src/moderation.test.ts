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
import { createApp, type AppOptions } from './app.js';

// #124 Part A (spec .abdy/jobs/124/spec.md A15, A17, D5-D7 and A30): the
// moderation routes in apps/api/src/moderation.ts, registered with
// registerModeration(v1, showcase, writeLimit). A fake store follows the
// contract pinned by packages/database/src/showcase-store.test.ts
// (ModerationError with `code`). New modules and options are reached at run
// time so this file typechecks first.
const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
let privateKey: CryptoKey;
let auth: AppOptions['auth'];
type Row = Record<string, unknown>;
type Call = { method: string; args: unknown[] };
type Safe = {
  safeParse(value: unknown): { success: boolean; error?: unknown };
};
type ErrorClass = new (code: string) => Error & { code: string };
let ModerationError: ErrorClass;

const dbPath = '@elzero/database';
const sharedPath = '@elzero/shared';
async function parses(name: string, value: unknown) {
  const shared = (await import(sharedPath)) as Record<string, unknown>;
  assert.ok(shared[name], `@elzero/shared exports ${name}`);
  const result = (shared[name] as Safe).safeParse(value);
  assert.equal(
    result.success,
    true,
    `${name}: ${JSON.stringify(result.error)}`,
  );
}
const at = new Date('2026-12-20T10:00:00.000Z');
const queueRow = (extra: Row = {}): Row => ({
  reportId: randomUUID(),
  createdAt: at,
  targetKind: 'showcase_entry',
  reportReason: 'spam',
  reportDetails: 'Links to a scam',
  reportedAlias: 'learner_old',
  currentAlias: 'learner_new',
  entryId: randomUUID(),
  entryTitleAr: 'معرض أعمال',
  entryTitleEn: 'Portfolio',
  entryUrl: 'https://github.com/learner/site',
  entryState: 'visible',
  openReports: 2,
  memberSuspended: false,
  ...extra,
});
type Overrides = Partial<
  Record<string, (...args: unknown[]) => Promise<unknown>>
>;
function fakeStore(overrides: Overrides = {}) {
  const calls: Call[] = [];
  const base: Record<string, (...args: unknown[]) => Promise<unknown>> = {
    moderationQueue: async () => [
      queueRow(),
      queueRow({
        targetKind: 'member',
        reportDetails: null,
        currentAlias: null,
        entryId: null,
        entryTitleAr: null,
        entryTitleEn: null,
        entryUrl: null,
        entryState: null,
        openReports: 1,
        memberSuspended: true,
      }),
    ],
    moderate: async (...args: unknown[]) =>
      args[2] === 'dismiss' ? 'dismissed' : 'actioned',
    moderationHolds: async () => [
      {
        kind: 'entry',
        entryId: randomUUID(),
        alias: 'learner_a',
        titleAr: null,
        titleEn: 'Portfolio',
        since: at,
      },
      {
        kind: 'member',
        entryId: null,
        alias: 'learner_b',
        titleAr: null,
        titleEn: null,
        since: at,
      },
    ],
    restoreEntry: async () => undefined,
    liftSuspension: async () => undefined,
    suspended: async () => false,
  };
  const store = Object.fromEntries(
    Object.entries({ ...base, ...overrides }).map(([method, answer]) => [
      method,
      async (...args: unknown[]) => {
        calls.push({ method, args });
        return answer!(...args);
      },
    ]),
  );
  return { store, calls };
}

type Harness = { app: ReturnType<typeof createApp>; logs: string[] };
const harnesses: Harness[] = [];
function build(options: Record<string, unknown>): Harness {
  const logs: string[] = [];
  const app = createApp({
    auth,
    logStream: { write: (line: string) => void logs.push(line) },
    ...options,
  } as unknown as AppOptions);
  const harness = { app, logs };
  harnesses.push(harness);
  return harness;
}
before(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: 'ES256' };
  auth = { issuer, keys: createLocalJWKSet({ keys: [jwk] }) };
  ModerationError = ((await import(dbPath)) as Record<string, unknown>)
    .ModerationError as ErrorClass;
});
after(async () => {
  for (const { app } of harnesses) await app.close();
});
const sign = (sub: string) =>
  new SignJWT({ role: 'authenticated' })
    .setProtectedHeader({ alg: 'ES256', kid })
    .setSubject(sub)
    .setIssuer(issuer)
    .setAudience('authenticated')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(privateKey);
async function call(
  harness: Harness,
  sub: string | null,
  method: 'GET' | 'POST',
  url: string,
  payload?: unknown,
) {
  return harness.app.inject({
    method,
    url,
    headers: sub ? { authorization: `Bearer ${await sign(sub)}` } : {},
    ...(payload === undefined ? {} : { payload: payload as object }),
  });
}
const BASE = '/v1/admin/moderation';
const reportId = randomUUID();
const entryId = randomUUID();
const routes: ['GET' | 'POST', string, unknown?][] = [
  ['GET', `${BASE}/queue`],
  [
    'POST',
    `${BASE}/reports/${reportId}`,
    { action: 'hide', reason: 'Spam link' },
  ],
  ['GET', `${BASE}/holds`],
  [
    'POST',
    `${BASE}/entries/${entryId}/restore`,
    { reason: 'Hidden by mistake' },
  ],
  [
    'POST',
    `${BASE}/suspensions/lift`,
    { alias: 'learner_b', reason: 'Appeal accepted' },
  ],
];
const writes = routes.filter(([method]) => method === 'POST');
const code = (response: { json(): unknown }) =>
  (response.json() as { code?: string }).code;
const categories = (logs: string[]) =>
  logs
    .map((line) => (JSON.parse(line) as { category?: string }).category)
    .filter((c): c is string => typeof c === 'string');

test('#124 A15 A30: every moderation route is 401 without a token and 503 without a store', async () => {
  const fake = fakeStore();
  const harness = build({ showcase: fake.store });
  for (const [method, url, body] of routes)
    assert.equal(
      (await call(harness, null, method, url, body)).statusCode,
      401,
      url,
    );
  assert.equal(fake.calls.length, 0);
  const none = build({});
  for (const [method, url, body] of routes) {
    const response = await call(none, randomUUID(), method, url, body);
    assert.equal(response.statusCode, 503, url);
    assert.equal(code(response), 'service_unavailable');
  }
});

test('#124 A15 A30 D7: GET queue reads limit + 1 and answers the strict queue with no reporter or user id', async () => {
  const fake = fakeStore();
  const harness = build({ showcase: fake.store });
  const user = randomUUID();
  const response = await call(
    harness,
    user,
    'GET',
    `${BASE}/queue?limit=1&offset=3`,
  );
  assert.equal(response.statusCode, 200);
  const body = response.json() as { items: Row[]; hasMore: boolean };
  await parses('moderationQueueResponseSchema', body);
  assert.deepEqual(fake.calls[0].args, [user, 2, 3]);
  assert.equal(body.items.length, 1);
  assert.equal(body.hasMore, true);
  const { reportId: id, entry, ...rest } = body.items[0];
  assert.match(String(id), /^[0-9a-f-]{36}$/);
  assert.deepEqual(rest, {
    createdAt: at.toISOString(),
    target: 'showcase_entry',
    reason: 'spam',
    details: 'Links to a scam',
    reportedAlias: 'learner_old',
    currentAlias: 'learner_new',
    openReports: 2,
    memberSuspended: false,
  });
  assert.deepEqual(
    { ...(entry as Row), id: undefined },
    {
      id: undefined,
      title: { ar: 'معرض أعمال', en: 'Portfolio' },
      url: 'https://github.com/learner/site',
      state: 'visible',
    },
  );
  const all = await call(harness, user, 'GET', `${BASE}/queue`);
  const items = (all.json() as { items: Row[] }).items;
  assert.equal(items[1].entry, null, 'a member report has no entry');
  assert.deepEqual(fake.calls[1].args, [user, 21, 0]);
  assert.doesNotMatch(all.body, /reporter|userId|user_id/i);
});

test('#124 A15 A30 D6: POST reports/:id takes the action and the trimmed reason and answers the new state', async () => {
  const fake = fakeStore();
  const harness = build({ showcase: fake.store });
  const user = randomUUID();
  for (const action of ['dismiss', 'hide', 'remove', 'suspend']) {
    const response = await call(
      harness,
      user,
      'POST',
      `${BASE}/reports/${reportId}`,
      {
        action,
        reason: '  Spam link  ',
      },
    );
    assert.equal(response.statusCode, 200, action);
    assert.deepEqual(response.json(), {
      state: action === 'dismiss' ? 'dismissed' : 'actioned',
    });
  }
  assert.deepEqual(
    fake.calls.map((c) => c.args),
    ['dismiss', 'hide', 'remove', 'suspend'].map((action) => [
      user,
      reportId,
      action,
      'Spam link',
    ]),
  );
});

test('#124 A15 A30: holds, restore and lift', async () => {
  const fake = fakeStore();
  const harness = build({ showcase: fake.store });
  const user = randomUUID();
  const held = await call(harness, user, 'GET', `${BASE}/holds`);
  assert.equal(held.statusCode, 200);
  const body = held.json() as { entries: Row[]; members: Row[] };
  await parses('moderationHoldsResponseSchema', body);
  assert.equal(body.entries.length, 1);
  assert.deepEqual(body.entries[0].title, { ar: null, en: 'Portfolio' });
  assert.deepEqual(body.members, [
    { alias: 'learner_b', since: at.toISOString() },
  ]);
  const restored = await call(
    harness,
    user,
    'POST',
    `${BASE}/entries/${entryId}/restore`,
    {
      reason: 'Hidden by mistake',
    },
  );
  assert.equal(restored.statusCode, 204);
  const lifted = await call(harness, user, 'POST', `${BASE}/suspensions/lift`, {
    alias: 'learner_b',
    reason: 'Appeal accepted',
  });
  assert.equal(lifted.statusCode, 204);
  assert.deepEqual(
    fake.calls.slice(1).map((c) => [c.method, ...c.args]),
    [
      ['restoreEntry', user, entryId, 'Hidden by mistake'],
      ['liftSuspension', user, 'learner_b', 'Appeal accepted'],
    ],
  );
});

test('#124 A15 A30: a bad body or id is 400 and calls no store', async () => {
  const fake = fakeStore();
  const harness = build({ showcase: fake.store });
  for (const [url, body] of [
    [`${BASE}/reports/${reportId}`, { action: 'ban', reason: 'Spam link' }],
    [`${BASE}/reports/${reportId}`, { action: 'hide', reason: 'ab' }],
    [`${BASE}/reports/not-a-uuid`, { action: 'hide', reason: 'Spam link' }],
    [`${BASE}/entries/${entryId}/restore`, {}],
    [`${BASE}/suspensions/lift`, { reason: 'Appeal accepted' }],
  ] as const) {
    const response = await call(harness, randomUUID(), 'POST', url, body);
    assert.equal(response.statusCode, 400, `${url} ${JSON.stringify(body)}`);
    assert.equal(code(response), 'invalid_request');
  }
  assert.equal(fake.calls.length, 0);
});

test('#124 A15 A30 D5: store errors map to their statuses', async () => {
  const cases: [string, number][] = [
    ['moderation_forbidden', 403],
    ['moderation_self', 403],
    ['moderation_not_found', 404],
    ['moderation_resolved', 409],
    ['moderation_not_applicable', 409],
    ['unavailable', 503],
  ];
  for (const [error, status] of cases) {
    const fake = fakeStore({
      moderate: async () => {
        throw new ModerationError(error);
      },
    });
    const response = await call(
      build({ showcase: fake.store }),
      randomUUID(),
      'POST',
      `${BASE}/reports/${reportId}`,
      {
        action: 'hide',
        reason: 'Spam link',
      },
    );
    assert.equal(response.statusCode, status, error);
    assert.equal(
      code(response),
      error === 'unavailable' ? 'service_unavailable' : error,
      error,
    );
  }
  const forbidden = fakeStore({
    moderationQueue: async () => {
      throw new ModerationError('moderation_forbidden');
    },
  });
  const read = await call(
    build({ showcase: forbidden.store }),
    randomUUID(),
    'GET',
    `${BASE}/queue`,
  );
  assert.equal(read.statusCode, 403);
  assert.equal(code(read), 'moderation_forbidden');
  const failing = fakeStore({
    moderationHolds: async () => {
      throw new Error('boom');
    },
  });
  const harness = build({ showcase: failing.store });
  const broken = await call(harness, randomUUID(), 'GET', `${BASE}/holds`);
  assert.equal(broken.statusCode, 500);
  assert.equal(code(broken), 'internal_error');
  assert.deepEqual(categories(harness.logs), ['moderation_failed']);
});

test('#124 A15 A30: the moderation writes share MODERATION_WRITES_PER_WINDOW (30) per moderator, before any store call', async () => {
  const limits = (await import('./write-limit.js')) as Record<string, unknown>;
  assert.equal(limits.MODERATION_WRITES_PER_WINDOW, 30);
  const fake = fakeStore();
  const harness = build({ showcase: fake.store });
  const user = randomUUID();
  for (let i = 0; i < 10; i++)
    for (const [method, url, body] of writes.slice(0, 3))
      await call(harness, user, method, url, body);
  assert.equal(fake.calls.length, 30);
  for (const [method, url, body] of writes) {
    const response = await call(harness, user, method, url, body);
    assert.equal(response.statusCode, 429, url);
    assert.ok(Number(response.headers['retry-after']) >= 1);
  }
  assert.equal(fake.calls.length, 30);
  assert.equal(
    (await call(harness, user, 'GET', `${BASE}/queue`)).statusCode,
    200,
    'reads are not limited',
  );
});

test('#124 A17 A30: no log line holds an alias, reason, details or id', async () => {
  const user = randomUUID();
  const fake = fakeStore({
    moderate: async () => {
      throw new Error('Spam link learner_b');
    },
    liftSuspension: async () => {
      throw new Error('Appeal accepted learner_b');
    },
  });
  const harness = build({ showcase: fake.store });
  await call(harness, user, 'POST', `${BASE}/reports/${reportId}`, {
    action: 'hide',
    reason: 'Spam link',
  });
  await call(harness, user, 'POST', `${BASE}/suspensions/lift`, {
    alias: 'learner_b',
    reason: 'Appeal accepted',
  });
  const text = harness.logs.join('\n');
  for (const secret of ['Spam link', 'learner_b', 'Appeal accepted', user])
    assert.equal(text.includes(secret), false, `log holds ${secret}`);
  for (const line of harness.logs.filter((l) => l.includes('"category"')))
    assert.equal(
      line.includes(reportId),
      false,
      'no report id in a category line',
    );
  assert.deepEqual(categories(harness.logs), [
    'moderation_failed',
    'moderation_failed',
  ]);
});
