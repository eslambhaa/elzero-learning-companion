import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  createCommunityStore,
  createPreferenceStore,
  type CommunityStore,
  type PreferenceStore,
} from '@elzero/database';
import { createTestDatabase } from '@elzero/database/testing';
import { challengePeriod, challengeSeeds } from '@elzero/shared';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
} from 'jose';
import { createApp, type AppOptions } from './app.js';

// #123 Part A, AC A19-A22: friend challenges under /v1/community/challenges,
// against the real store and migrations (PGlite as elzero_api), plus stub
// stores for the error table, the shared write limit, the time zone handed to
// the store and the log check.
const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
const email = 'challenger.private@example.test';
const providerName = 'Nour Provider';
const WEEKLY = 'weekly_verified_passes';
const MONTHLY = 'monthly_verified_passes';
let privateKey: CryptoKey;
let auth: AppOptions['auth'];
let database: Awaited<ReturnType<typeof createTestDatabase>>;
let app: ReturnType<typeof createApp>;
let noPreferences: ReturnType<typeof createApp>;
let unconfigured: ReturnType<typeof createApp>;
const logs: string[] = [];
const bodies: string[] = [];
const users: Record<string, string> = {};

type Method = 'GET' | 'POST' | 'DELETE';
type Res = Awaited<ReturnType<typeof app.inject>>;

const sql = (text: string, params: unknown[] = []) =>
  database.client.query<Record<string, unknown>>(text, params);
async function asPostgres<T>(fn: () => Promise<T>) {
  await database.client.exec('set session authorization postgres');
  try {
    return await fn();
  } finally {
    await database.client.exec('set session authorization elzero_api');
  }
}

const sign = (sub: string) =>
  new SignJWT({
    role: 'authenticated',
    email,
    user_metadata: { full_name: providerName },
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
  method: Method,
  url: string,
  sub: string | null,
  payload?: object,
  target = app,
): Promise<Res> {
  const res = await target.inject({
    method,
    url: `/v1${url}`,
    payload,
    headers: sub ? { authorization: `Bearer ${await sign(sub)}` } : {},
  });
  bodies.push(res.body, JSON.stringify(res.headers));
  return res;
}
const as = (name: string) => users[name];
function problem(res: Res, status: number, code: string) {
  assert.equal(res.statusCode, status, res.body);
  assert.equal(res.json().code, code, res.body);
}
const withoutRequestId = (res: Res) => {
  const body = res.body ? (res.json() as Record<string, unknown>) : null;
  if (body) delete body.requestId;
  return { status: res.statusCode, body };
};
type Challenge = Record<string, unknown>;
const challenges = async (name: string, target = app) => {
  const res = await call(
    'GET',
    '/community/challenges',
    as(name),
    undefined,
    target,
  );
  assert.equal(res.statusCode, 200, res.body);
  assert.deepEqual(Object.keys(res.json()), ['challenges']);
  return res.json().challenges as Challenge[];
};
const invite = (from: string, alias: string, key = WEEKLY, target = app) =>
  call('POST', '/community/challenges', as(from), { alias, key }, target);
const created = async (from: string, alias: string, key = WEEKLY) => {
  const res = await invite(from, alias, key);
  assert.equal(res.statusCode, 201, res.body);
  return res.json().challenge_id as string;
};
const accept = (name: string, id: string) =>
  call('POST', `/community/challenges/${id}/accept`, as(name));
const decline = (name: string, id: string) =>
  call('POST', `/community/challenges/${id}/decline`, as(name));
const leave = (name: string, id: string) =>
  call('DELETE', `/community/challenges/${id}`, as(name));
const stored = (id: string) =>
  asPostgres(
    async () =>
      (
        await sql(
          `select starts_at, ends_at, period_start::text period_start, state
             from public.friend_challenges where id = $1`,
          [id],
        )
      ).rows[0],
  );
const befriend = async (a: string, b: string) => {
  const { rows } = await sql(
    'select community_private.request_friend($1, $2) id',
    [as(a), b],
  );
  await sql('select community_private.respond_friend($1, $2::uuid, true)', [
    as(b),
    rows[0].id,
  ]);
};

// Members: alias = name.
const names = [
  'ch_alpha',
  'ch_bravo',
  'ch_charlie',
  'ch_delta',
  'ch_echo',
  'ch_fox',
  'ch_golf',
  'ch_hotel',
  'ch_india',
  'ch_juliet',
  'ch_kilo',
  'ch_lima',
  'ch_mike',
  'ch_gone',
  'ch_november',
  'ch_oscar',
];

before(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: 'ES256' };
  auth = { issuer, keys: createLocalJWKSet({ keys: [jwk] }) };
  database = await createTestDatabase();
  let n = 0;
  for (const name of names) {
    const user = randomUUID();
    users[name] = user;
    await sql('insert into auth.users (id) values ($1)', [user]);
    await sql(
      `insert into public.community_consent (user_id, consented_at)
        values ($1, now() - make_interval(days => $2))`,
      [user, 100 - n++],
    );
    await sql(
      'insert into public.public_aliases (user_id, alias) values ($1, $2)',
      [user, name],
    );
  }
  users.outsider = randomUUID(); // signed in, never joined
  await sql('insert into auth.users (id) values ($1)', [users.outsider]);
  // Kiritimati is UTC+14: its week and month start 14 hours before UTC's.
  for (const name of ['ch_echo', 'ch_golf'])
    await sql(
      'insert into public.user_preferences (user_id, time_zone) values ($1, $2)',
      [users[name], 'Pacific/Kiritimati'],
    );
  await database.client.exec('set session authorization elzero_api');
  for (const [a, b] of [
    ['ch_alpha', 'ch_bravo'],
    ['ch_alpha', 'ch_charlie'],
    ['ch_charlie', 'ch_delta'],
    ['ch_echo', 'ch_fox'],
    ['ch_golf', 'ch_hotel'],
    ['ch_india', 'ch_juliet'],
    ['ch_kilo', 'ch_lima'],
    ['ch_mike', 'ch_gone'],
    ['ch_november', 'ch_oscar'],
  ])
    await befriend(a, b);
  await sql('select community_private.withdraw($1)', [as('ch_gone')]);
  const community = createCommunityStore(database.db);
  app = createApp({
    auth,
    community,
    preferences: createPreferenceStore(database.db),
    logStream: { write: (line: string) => void logs.push(line) },
  });
  noPreferences = createApp({
    auth,
    community,
    logStream: { write: (line: string) => void logs.push(line) },
  });
  unconfigured = createApp({
    auth,
    community: null,
    logStream: { write: () => undefined },
  });
});
after(async () => {
  await app.close();
  await noPreferences.close();
  await unconfigured.close();
  await database.close();
});

const routes: [Method, string, object?][] = [
  ['GET', '/community/challenges'],
  ['POST', '/community/challenges', { alias: 'ch_bravo', key: WEEKLY }],
  ['POST', `/community/challenges/${randomUUID()}/accept`],
  ['POST', `/community/challenges/${randomUUID()}/decline`],
  ['DELETE', `/community/challenges/${randomUUID()}`],
];

test('A19: every challenge route needs a verified caller (401) and a configured store (503)', async () => {
  for (const [method, url, body] of routes) {
    assert.equal((await call(method, url, null, body)).statusCode, 401, url);
    problem(
      await call(method, url, as('ch_alpha'), body, unconfigured),
      503,
      'service_unavailable',
    );
  }
});

test('A19: a member who is not joined or withdrew gets 404 not_joined', async () => {
  for (const who of ['outsider', 'ch_gone'])
    for (const [method, url, body] of routes)
      problem(await call(method, url, as(who), body), 404, 'not_joined');
});

test('A19: create is 201 { challenge_id }; a repeat returns the same id; both sides list it with only the contract fields', async () => {
  const res = await invite('ch_alpha', 'CH_BRAVO');
  assert.equal(res.statusCode, 201, res.body);
  assert.deepEqual(Object.keys(res.json()), ['challenge_id']);
  const id = res.json().challenge_id as string;
  assert.match(id, /^[0-9a-f-]{36}$/);
  assert.equal((await invite('ch_alpha', 'ch_bravo')).json().challenge_id, id);
  const seed = challengeSeeds.find((s) => s.key === WEEKLY)!;
  const period = challengePeriod('weekly', 'UTC', new Date());
  const mine = (await challenges('ch_alpha')).find(
    (c) => c.challenge_id === id,
  );
  const theirs = (await challenges('ch_bravo')).find(
    (c) => c.challenge_id === id,
  );
  assert.ok(mine && theirs);
  assert.deepEqual(mine, {
    challenge_id: id,
    role: 'sent',
    alias: 'ch_bravo',
    key: WEEKLY,
    kind: 'weekly',
    version: seed.version,
    target: seed.target,
    period_end: period.end,
    ends_at: new Date(period.endMs).toISOString(),
    state: 'pending',
    my_progress: 0,
    friend_progress: null,
  });
  assert.deepEqual(theirs, { ...mine, role: 'received', alias: 'ch_alpha' });

  const ok = await accept('ch_bravo', id);
  assert.equal(ok.statusCode, 204, ok.body);
  assert.equal(ok.body, '');
  assert.equal((await accept('ch_bravo', id)).statusCode, 204, 'repeat');
  for (const name of ['ch_alpha', 'ch_bravo']) {
    const row = (await challenges(name)).find((c) => c.challenge_id === id);
    assert.equal(row?.state, 'active');
    assert.equal(row?.friend_progress, 0);
  }
  const left = await leave('ch_bravo', id);
  assert.equal(left.statusCode, 204, left.body);
  for (const name of ['ch_alpha', 'ch_bravo'])
    assert.equal(
      (await challenges(name)).some((c) => c.challenge_id === id),
      false,
    );
});

test('A19: a stored challenge key no longer in challengeSeeds is skipped; the rest of the list still answers 200', async () => {
  const id = await created('ch_november', 'ch_oscar');
  const period = challengePeriod('weekly', 'UTC', new Date());
  const retired = 'retired_weekly_passes';
  assert.equal(
    challengeSeeds.some((s) => s.key === retired),
    false,
  );
  const { rows } = await asPostgres(() =>
    sql(
      `insert into public.friend_challenges (challenger_id, challenged_id,
          challenge_key, kind, challenge_version, target, period_start,
          starts_at, ends_at, state, responded_at)
        values ($1, $2, $3, 'weekly', 1, 3, $4::date, $5, $6, 'accepted', now())
        returning id`,
      [
        as('ch_oscar'),
        as('ch_november'),
        retired,
        period.start,
        new Date(period.startMs).toISOString(),
        new Date(period.endMs).toISOString(),
      ],
    ),
  );
  const retiredId = rows[0].id as string;
  for (const name of ['ch_november', 'ch_oscar']) {
    const list = await challenges(name);
    assert.deepEqual(
      list.map((c) => c.challenge_id),
      [id],
      name,
    );
    assert.equal(
      list.some((c) => c.challenge_id === retiredId || c.key === retired),
      false,
    );
  }
});

test('A19: decline is 204 and removes the invite; the inviter cancels with DELETE', async () => {
  const id = await created('ch_alpha', 'ch_charlie', MONTHLY);
  problem(await decline('ch_alpha', id), 404, 'challenge_not_found');
  problem(await leave('ch_charlie', id), 404, 'challenge_not_found');
  const res = await decline('ch_charlie', id);
  assert.equal(res.statusCode, 204, res.body);
  assert.equal((await decline('ch_charlie', id)).statusCode, 204, 'repeat');
  assert.deepEqual(
    (await challenges('ch_alpha')).filter((c) => c.challenge_id === id),
    [],
  );
  const again = await created('ch_alpha', 'ch_charlie', MONTHLY);
  assert.notEqual(again, id);
  assert.equal((await leave('ch_alpha', again)).statusCode, 204);
  assert.equal((await leave('ch_alpha', again)).statusCode, 204, 'repeat');
  assert.deepEqual(await challenges('ch_charlie'), []);
});

test('A19: the error table for create', async () => {
  for (const body of [
    {},
    { alias: 'ch_delta' },
    { key: WEEKLY },
    { alias: 'ch_delta', key: 'daily_passes' },
    { alias: 'ch_delta', key: WEEKLY.toUpperCase() },
    { alias: 'x', key: WEEKLY },
    { alias: 'ch_delta', key: 1 },
  ])
    problem(
      await call('POST', '/community/challenges', as('ch_charlie'), body),
      400,
      'invalid_request',
    );
  problem(await invite('ch_charlie', 'ch_charlie'), 400, 'invalid_target');
  problem(await invite('ch_charlie', 'ch_nobody'), 404, 'member_not_found');
  problem(await invite('ch_charlie', 'ch_gone'), 404, 'member_not_found');
  problem(await invite('ch_charlie', 'ch_echo'), 409, 'not_friends');
  const id = await created('ch_charlie', 'ch_delta');
  problem(
    await invite('ch_delta', 'ch_charlie'),
    409,
    'incoming_challenge_exists',
  );
  assert.equal((await accept('ch_delta', id)).statusCode, 204);
  problem(await invite('ch_delta', 'ch_charlie'), 409, 'challenge_exists');
  problem(await invite('ch_charlie', 'ch_delta'), 409, 'challenge_exists');
});

test('A19: a non-uuid or unknown id is 404 challenge_not_found on accept, decline and delete', async () => {
  for (const id of ['not-a-uuid', '123', randomUUID()]) {
    problem(await accept('ch_alpha', id), 404, 'challenge_not_found');
    problem(await decline('ch_alpha', id), 404, 'challenge_not_found');
    problem(await leave('ch_alpha', id), 404, 'challenge_not_found');
  }
});

test("A19: the period is the inviter's saved time zone, UTC when none is saved or there is no preference store", async () => {
  const startOf = async (id: string) =>
    new Date((await stored(id)).starts_at as string).getTime();
  for (const key of [WEEKLY, MONTHLY]) {
    const kind = challengeSeeds.find((s) => s.key === key)!.kind;
    // ch_echo saved Pacific/Kiritimati.
    const zoned = await created('ch_echo', 'ch_fox', key);
    assert.equal(
      await startOf(zoned),
      challengePeriod(kind, 'Pacific/Kiritimati', new Date()).startMs,
      `${key} in the saved zone`,
    );
    // ch_india saved nothing.
    const plain = await created('ch_india', 'ch_juliet', key);
    assert.equal(
      await startOf(plain),
      challengePeriod(kind, 'UTC', new Date()).startMs,
      `${key} in UTC`,
    );
    // ch_golf saved a zone, but this app has no preference store.
    const res = await invite('ch_golf', 'ch_hotel', key, noPreferences);
    assert.equal(res.statusCode, 201, res.body);
    assert.equal(
      await startOf(res.json().challenge_id as string),
      challengePeriod(kind, 'UTC', new Date()).startMs,
      `${key} without preferences`,
    );
  }
  // The listing shows the stored period, whatever the invitee's zone.
  const fox = await challenges('ch_fox');
  const weekly = fox.find((c) => c.key === WEEKLY);
  assert.equal(
    weekly?.ends_at,
    new Date(
      challengePeriod('weekly', 'Pacific/Kiritimati', new Date()).endMs,
    ).toISOString(),
  );
});

test('A21: for a member blocked by A, every challenge route about A answers like an unknown alias or id', async () => {
  const pending = await created('ch_kilo', 'ch_lima');
  const block = await call('POST', '/community/blocks', as('ch_kilo'), {
    alias: 'ch_lima',
  });
  assert.equal(block.statusCode, 204, block.body);
  // Create about the blocker, vs. an alias nobody has.
  for (const key of [WEEKLY, MONTHLY]) {
    const real = await invite('ch_lima', 'ch_kilo', key);
    const missing = await invite('ch_lima', 'ch_ghost', key);
    assert.deepEqual(withoutRequestId(real), withoutRequestId(missing), key);
    problem(real, 404, 'member_not_found');
  }
  // The ended invite, vs. an id nobody has. (Leaving a challenge that is
  // already cancelled is a no-op by design, so DELETE is not compared.)
  const ghost = randomUUID();
  for (const [real, missing] of [
    [await accept('ch_lima', pending), await accept('ch_lima', ghost)],
    [await decline('ch_lima', pending), await decline('ch_lima', ghost)],
  ]) {
    assert.deepEqual(withoutRequestId(real), withoutRequestId(missing));
    problem(real, 404, 'challenge_not_found');
  }
  // The listing shows nothing about the blocker, for either side.
  const lima = await challenges('ch_lima');
  assert.deepEqual(lima, []);
  assert.equal(JSON.stringify(lima).includes('ch_kilo'), false);
  assert.deepEqual(await challenges('ch_kilo'), []);
  problem(await invite('ch_kilo', 'ch_lima'), 404, 'member_not_found');
});

test('A22: no response or log line carries a user id, email or provider name', async () => {
  const leakyLogs: string[] = [];
  const leaky = createApp({
    auth,
    community: new Proxy({} as CommunityStore, {
      get: (_target, name) =>
        name === 'then'
          ? undefined
          : async (userId: string) => {
              throw new Error(`database said ${userId} ${email}`);
            },
    }),
    preferences: {
      get: async () => null,
      update: async () => {
        throw new Error('not used');
      },
    } as PreferenceStore,
    logStream: { write: (line: string) => void leakyLogs.push(line) },
  });
  try {
    for (const [method, url, body] of routes) {
      const res = await call(method, url, as('ch_alpha'), body, leaky);
      problem(res, 500, 'internal_error');
    }
  } finally {
    await leaky.close();
  }
  const text = [...bodies, ...logs, ...leakyLogs].join('\n');
  assert.ok(bodies.length > 50 && leakyLogs.length > 0);
  for (const id of Object.values(users))
    assert.equal(text.includes(id), false, 'user id leaked');
  assert.equal(text.includes(email), false, 'email leaked');
  assert.equal(text.includes(providerName), false, 'provider name leaked');
  assert.equal(/user_?id|challeng(er|ed)_id/i.test(bodies.join('\n')), false);
});

// --- Stub stores: error table, write limit, zone ---------------------------

type Call = { name: string; args: unknown[] };
function stubApp(
  failWith: string | null = null,
  preferences: PreferenceStore | null = null,
) {
  const calls: Call[] = [];
  const store = new Proxy({} as CommunityStore, {
    get: (_target, name) => {
      if (name === 'then') return undefined;
      return async (...args: unknown[]) => {
        calls.push({ name: String(name), args });
        if (failWith)
          throw Object.assign(new Error(failWith), { code: failWith });
        if (name === 'findMember') return null;
        if (name === 'requestFriend' || name === 'createChallenge')
          return randomUUID();
        if (name === 'relations' || name === 'challenges') return [];
        return undefined;
      };
    },
  });
  const stub = createApp({
    auth,
    community: store,
    preferences,
    logStream: { write: () => undefined },
  });
  return { stub, calls };
}

test('A19: store failures map to status, code and message', async () => {
  const table: [
    store: string,
    status: number,
    code: string,
    message: string,
  ][] = [
    ['not_friends', 409, 'not_friends', 'You can challenge friends only.'],
    [
      'challenge_exists',
      409,
      'challenge_exists',
      'You already have this challenge with this friend.',
    ],
    [
      'incoming_challenge_exists',
      409,
      'incoming_challenge_exists',
      'This friend already challenged you.',
    ],
    [
      'challenge_limit',
      409,
      'challenge_limit',
      'You have too many open challenges.',
    ],
    [
      'challenge_not_found',
      404,
      'challenge_not_found',
      'This challenge was not found.',
    ],
    ['invalid', 400, 'invalid_request', 'The request is invalid.'],
    ['self', 400, 'invalid_target', 'You cannot do this to yourself.'],
    [
      'member_not_found',
      404,
      'member_not_found',
      'No member with this exact pseudonym.',
    ],
    ['not_joined', 404, 'not_joined', 'Join the community first.'],
  ];
  for (const [store, status, code, message] of table) {
    const { stub } = stubApp(store);
    try {
      for (const [method, url, body] of routes) {
        const res = await call(method, url, randomUUID(), body, stub);
        assert.equal(res.statusCode, status, `${store} ${method} ${url}`);
        assert.equal(res.json().code, code);
        assert.equal(res.json().message, message);
      }
    } finally {
      await stub.close();
    }
  }
});

test('A19: a non-uuid id is 404 challenge_not_found with no store call', async () => {
  const { stub, calls } = stubApp();
  try {
    for (const [method, url] of [
      ['POST', '/community/challenges/nope/accept'],
      ['POST', '/community/challenges/nope/decline'],
      ['DELETE', '/community/challenges/nope'],
    ] as const)
      problem(
        await call(method, url, randomUUID(), undefined, stub),
        404,
        'challenge_not_found',
      );
    assert.deepEqual(calls, []);
  } finally {
    await stub.close();
  }
});

test('A19: create passes the caller, the lower-cased alias, the key, the saved zone (UTC when none) and now to the store', async () => {
  const learner = randomUUID();
  const zone: PreferenceStore = {
    get: async (userId) =>
      ({ userId, timeZone: 'Asia/Tokyo' }) as Awaited<
        ReturnType<PreferenceStore['get']>
      >,
    update: async () => {
      throw new Error('not used');
    },
  };
  const none: PreferenceStore = { ...zone, get: async () => null };
  for (const [preferences, expected] of [
    [zone, ['Asia/Tokyo']],
    [none, ['UTC', null, undefined]],
    [null, ['UTC', null, undefined]],
  ] as const) {
    const { stub, calls } = stubApp(null, preferences);
    try {
      const before = Date.now();
      const res = await call(
        'POST',
        '/community/challenges',
        learner,
        { alias: 'CH_Bravo', key: MONTHLY },
        stub,
      );
      assert.equal(res.statusCode, 201, res.body);
      assert.deepEqual(Object.keys(res.json()), ['challenge_id']);
      const create = calls.find((c) => c.name === 'createChallenge');
      assert.ok(create, 'createChallenge called');
      const [userId, alias, key, timeZone, now] = create.args;
      assert.equal(userId, learner);
      assert.equal(alias, 'ch_bravo');
      assert.equal(key, MONTHLY);
      assert.ok(
        (expected as readonly unknown[]).includes(timeZone),
        String(timeZone),
      );
      assert.ok(now instanceof Date);
      assert.ok(now.getTime() >= before - 1000 && now.getTime() <= Date.now());
    } finally {
      await stub.close();
    }
  }
});

test('A20: friend and challenge writes share one budget of 30 per learner per window; then 429 with Retry-After and no store call; GET is not limited', async () => {
  const { stub, calls } = stubApp();
  const learner = randomUUID();
  try {
    const writes: [Method, string, object?][] = [
      ['POST', '/community/challenges', { alias: 'ch_bravo', key: WEEKLY }],
      ['POST', '/community/friend-requests', { alias: 'ch_bravo' }],
      ['POST', `/community/challenges/${randomUUID()}/accept`],
      ['DELETE', '/community/blocks/ch_bravo'],
      ['POST', `/community/challenges/${randomUUID()}/decline`],
      ['DELETE', `/community/challenges/${randomUUID()}`],
    ];
    for (let n = 0; n < 30; n++) {
      const [method, url, body] = writes[n % writes.length];
      const res = await call(method, url, learner, body, stub);
      assert.notEqual(res.statusCode, 429, `${n} ${method} ${url}`);
      assert.ok(res.statusCode < 300, `${n} ${method} ${url} ${res.body}`);
    }
    const before = calls.length;
    for (const [method, url, body] of writes) {
      const res = await call(method, url, learner, body, stub);
      problem(res, 429, 'rate_limited');
      assert.ok(Number(res.headers['retry-after']) >= 1);
    }
    assert.equal(calls.length, before, 'no store call over the limit');
    // Reads still work for the same learner.
    for (let n = 0; n < 35; n++) {
      const res = await call(
        'GET',
        '/community/challenges',
        learner,
        undefined,
        stub,
      );
      assert.equal(res.statusCode, 200, `${n} ${res.body}`);
      assert.deepEqual(res.json(), { challenges: [] });
    }
    // Another learner is not affected.
    const other = await call(
      'POST',
      '/community/challenges',
      randomUUID(),
      { alias: 'ch_bravo', key: WEEKLY },
      stub,
    );
    assert.equal(other.statusCode, 201);
  } finally {
    await stub.close();
  }
});

test('A20: challenge writes alone are limited at the 31st', async () => {
  const { stub } = stubApp();
  const learner = randomUUID();
  try {
    for (let n = 0; n < 30; n++) {
      const res = await call(
        'DELETE',
        `/community/challenges/${randomUUID()}`,
        learner,
        undefined,
        stub,
      );
      assert.equal(res.statusCode, 204, String(n));
    }
    problem(
      await call(
        'POST',
        '/community/blocks',
        learner,
        { alias: 'ch_bravo' },
        stub,
      ),
      429,
      'rate_limited',
    );
  } finally {
    await stub.close();
  }
});
