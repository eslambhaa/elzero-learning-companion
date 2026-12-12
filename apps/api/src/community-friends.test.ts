import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { createCommunityStore, type CommunityStore } from '@elzero/database';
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

// #34 (34a): friends, blocks and reports under /v1/community, against the
// real store and migrations (PGlite as elzero_api), plus a stub store for
// the rate limits and the log check.
const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
const email = 'learner.private@example.test';
const providerName = 'Mona Provider';
let privateKey: CryptoKey;
let auth: AppOptions['auth'];
let database: Awaited<ReturnType<typeof createTestDatabase>>;
let app: ReturnType<typeof createApp>;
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
const friends = async (name: string) => {
  const res = await call('GET', '/community/friends', as(name));
  assert.equal(res.statusCode, 200, res.body);
  return res.json() as {
    friends: Record<string, unknown>[];
    incoming: Record<string, unknown>[];
    outgoing: Record<string, unknown>[];
    blocked: Record<string, unknown>[];
  };
};
const ask = async (from: string, alias: string) =>
  call('POST', '/community/friend-requests', as(from), { alias });

// Members: alias = name. Completed lessons give Full Track %:
// 3 of 3 = 100 (leaderboard is open), 2 of 3 = 66.7.
const plan: [name: string, done: number, joined: boolean][] = [
  ['api_alpha', 3, true],
  ['api_bravo', 2, true],
  ['api_charlie', 3, true],
  ['api_delta', 3, true],
  ['api_echo', 3, true],
  ['api_fox', 3, true],
  ['api_golf', 3, true],
  ['api_hotel', 3, true],
  ['api_india', 3, true],
  ['api_juliet', 3, true],
  ['api_kilo', 3, true],
  ['api_gone', 3, false],
];

before(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: 'ES256' };
  auth = { issuer, keys: createLocalJWKSet({ keys: [jwk] }) };
  database = await createTestDatabase();
  const id = async (text: string, params: unknown[] = []) =>
    (await sql(text, params)).rows[0].id as string;
  const track = await id(
    "insert into public.tracks (key) values ('front-end') returning id",
  );
  const version = await id(
    "insert into public.content_versions (track_id, label) values ($1, 'v1') returning id",
    [track],
  );
  const stage = await id(
    `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
      values ($1, 'html', 1, 'HTML') returning id`,
    [version],
  );
  const lessons: string[] = [];
  for (let n = 1; n <= 3; n++)
    lessons.push(
      await id(
        `insert into public.content_items
          (stage_version_id, content_version_id, item_key, kind, position, title_en)
          values ($1, $2, $3, 'lesson', $4, $3) returning id`,
        [stage, version, `l${n}`, n],
      ),
    );
  await sql(
    "update public.content_versions set status = 'published' where id = $1",
    [version],
  );
  let n = 0;
  for (const [name, done, joined] of plan) {
    const user = randomUUID();
    users[name] = user;
    await sql('insert into auth.users (id) values ($1)', [user]);
    for (const lesson of lessons.slice(0, done))
      await sql(
        `insert into public.lesson_progress (user_id, content_version_id, content_item_id,
          stage_version_id, evidence_source, verification_status)
          values ($1, $2, $3, $4, 'self_report', 'unverified')`,
        [user, version, lesson, stage],
      );
    await sql(
      `insert into public.community_consent (user_id, consented_at, withdrawn_at)
        values ($1, now() - make_interval(days => $2), $3)`,
      [user, 100 - n++, joined ? null : new Date().toISOString()],
    );
    await sql(
      'insert into public.public_aliases (user_id, alias) values ($1, $2)',
      [user, name],
    );
  }
  users.outsider = randomUUID(); // signed in, never joined
  await sql('insert into auth.users (id) values ($1)', [users.outsider]);
  await database.client.exec('set session authorization elzero_api');
  app = createApp({
    auth,
    community: createCommunityStore(database.db),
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
  await unconfigured.close();
  await database.close();
});

const routes: [Method, string, object?][] = [
  ['GET', '/community/members?alias=api_bravo'],
  ['GET', '/community/friends'],
  ['POST', '/community/friend-requests', { alias: 'api_bravo' }],
  ['POST', `/community/friend-requests/${randomUUID()}/accept`],
  ['POST', `/community/friend-requests/${randomUUID()}/decline`],
  ['DELETE', `/community/friend-requests/${randomUUID()}`],
  ['DELETE', '/community/friends/api_bravo'],
  ['POST', '/community/blocks', { alias: 'api_bravo' }],
  ['DELETE', '/community/blocks/api_bravo'],
  ['POST', '/community/reports', { alias: 'api_bravo', reason: 'spam' }],
];

test('every route needs a verified caller (401) and a configured store (503)', async () => {
  for (const [method, url, body] of routes) {
    // The /v1 auth hook answers before the route, as for existing routes.
    assert.equal((await call(method, url, null, body)).statusCode, 401, url);
    problem(
      await call(method, url, as('api_alpha'), body, unconfigured),
      503,
      'service_unavailable',
    );
  }
});

test('AC4: a non-member or withdrawn caller gets 404 not_joined', async () => {
  for (const who of ['outsider', 'api_gone'])
    for (const [method, url, body] of routes)
      problem(await call(method, url, as(who), body), 404, 'not_joined');
});

test('AC5: search is exact and case-insensitive; body is alias, 1-decimal %, relation only', async () => {
  const res = await call(
    'GET',
    '/community/members?alias=API_Bravo',
    as('api_alpha'),
  );
  assert.equal(res.statusCode, 200, res.body);
  assert.deepEqual(res.json(), {
    alias: 'api_bravo',
    full_track_pct: 66.7,
    relation: 'none',
  });
  for (const alias of ['api_brav', 'bravo', 'api_nobody', 'api_gone'])
    problem(
      await call('GET', `/community/members?alias=${alias}`, as('api_alpha')),
      404,
      'member_not_found',
    );
  problem(
    await call('GET', '/community/members?alias=api_alpha', as('api_alpha')),
    400,
    'invalid_target',
  );
  problem(
    await call('GET', '/community/members', as('api_alpha')),
    400,
    'invalid_request',
  );
});

test('AC6: a request is outgoing for the sender and incoming for the addressee; repeat returns the same id', async () => {
  const first = await ask('api_charlie', 'API_DELTA');
  assert.equal(first.statusCode, 201, first.body);
  assert.deepEqual(Object.keys(first.json()), ['request_id']);
  const id = first.json().request_id as string;
  assert.match(id, /^[0-9a-f-]{36}$/);
  const again = await ask('api_charlie', 'api_delta');
  assert.equal(again.statusCode, 201);
  assert.equal(again.json().request_id, id);
  problem(
    await ask('api_delta', 'api_charlie'),
    409,
    'incoming_request_exists',
  );
  const search = await call(
    'GET',
    '/community/members?alias=api_delta',
    as('api_charlie'),
  );
  assert.deepEqual(search.json(), {
    alias: 'api_delta',
    full_track_pct: 100,
    relation: 'outgoing',
    request_id: id,
  });
  const sent = await friends('api_charlie');
  assert.equal(sent.outgoing.length, 1);
  assert.deepEqual(Object.keys(sent.outgoing[0]).sort(), [
    'alias',
    'full_track_pct',
    'request_id',
    'sent_at',
  ]);
  assert.equal(sent.outgoing[0].alias, 'api_delta');
  assert.equal(sent.outgoing[0].request_id, id);
  assert.ok(!Number.isNaN(Date.parse(String(sent.outgoing[0].sent_at))));
  const got = await friends('api_delta');
  assert.deepEqual(Object.keys(got).sort(), [
    'blocked',
    'friends',
    'incoming',
    'outgoing',
  ]);
  assert.equal(got.incoming[0].alias, 'api_charlie');
  assert.equal(got.incoming[0].request_id, id);
  problem(await ask('api_charlie', 'api_charlie'), 400, 'invalid_target');
  problem(await ask('api_charlie', 'api_nobody'), 404, 'member_not_found');
  problem(
    await call('POST', '/community/friend-requests', as('api_charlie'), {}),
    400,
    'invalid_request',
  );
});

test('AC7: only the addressee accepts; repeat accept is a no-op; friends listed for both', async () => {
  const id = (await ask('api_echo', 'api_fox')).json().request_id as string;
  const accept = (who: string, rid: string) =>
    call('POST', `/community/friend-requests/${rid}/accept`, as(who));
  problem(await accept('api_echo', id), 404, 'request_not_found');
  problem(await accept('api_alpha', id), 404, 'request_not_found');
  problem(await accept('api_fox', randomUUID()), 404, 'request_not_found');
  problem(await accept('api_fox', 'not-a-uuid'), 404, 'request_not_found');
  const ok = await accept('api_fox', id);
  assert.equal(ok.statusCode, 204, ok.body);
  assert.equal(ok.body, '');
  assert.equal((await accept('api_fox', id)).statusCode, 204);
  for (const [me, them] of [
    ['api_echo', 'api_fox'],
    ['api_fox', 'api_echo'],
  ]) {
    const list = await friends(me);
    assert.equal(list.friends.length, 1);
    assert.deepEqual(Object.keys(list.friends[0]).sort(), [
      'alias',
      'full_track_pct',
      'since',
    ]);
    assert.equal(list.friends[0].alias, them);
    assert.deepEqual(list.incoming, []);
    assert.deepEqual(list.outgoing, []);
  }
  problem(await ask('api_echo', 'api_fox'), 409, 'already_friends');
  assert.equal(
    (
      await call('GET', '/community/members?alias=api_fox', as('api_echo'))
    ).json().relation,
    'friend',
  );
});

test('AC7: decline, cancel and bad ids', async () => {
  const id = (await ask('api_golf', 'api_hotel')).json().request_id as string;
  const decline = (who: string, rid: string) =>
    call('POST', `/community/friend-requests/${rid}/decline`, as(who));
  const cancel = (who: string, rid: string) =>
    call('DELETE', `/community/friend-requests/${rid}`, as(who));
  problem(await decline('api_golf', id), 404, 'request_not_found');
  problem(await decline('api_hotel', 'xyz'), 404, 'request_not_found');
  assert.equal((await decline('api_hotel', id)).statusCode, 204);
  assert.equal((await decline('api_hotel', id)).statusCode, 204);
  assert.deepEqual((await friends('api_golf')).friends, []);
  const again = (await ask('api_golf', 'api_hotel')).json().request_id;
  assert.notEqual(again, id);
  problem(await cancel('api_hotel', again), 404, 'request_not_found');
  problem(await cancel('api_golf', 'not-a-uuid'), 404, 'request_not_found');
  problem(await cancel('api_golf', randomUUID()), 404, 'request_not_found');
  assert.equal((await cancel('api_golf', again)).statusCode, 204);
  assert.equal((await cancel('api_golf', again)).statusCode, 204);
  assert.deepEqual((await friends('api_golf')).outgoing, []);
  assert.deepEqual((await friends('api_hotel')).incoming, []);
});

test('AC8: either side removes the friendship; repeat and unknown alias are 204', async () => {
  const id = (await ask('api_india', 'api_juliet')).json().request_id;
  await call(
    'POST',
    `/community/friend-requests/${id}/accept`,
    as('api_juliet'),
  );
  assert.equal((await friends('api_india')).friends.length, 1);
  for (const alias of ['api_india', 'api_india', 'api_nobody']) {
    const res = await call(
      'DELETE',
      `/community/friends/${alias}`,
      as('api_juliet'),
    );
    assert.equal(res.statusCode, 204, res.body);
  }
  assert.deepEqual((await friends('api_india')).friends, []);
  assert.deepEqual((await friends('api_juliet')).friends, []);
});

test('AC9/AC10: after a block, the blocked member sees exactly what a missing alias gets', async () => {
  const block = await call('POST', '/community/blocks', as('api_kilo'), {
    alias: 'api_bravo',
  });
  assert.equal(block.statusCode, 204, block.body);
  // The blocked member about the blocker, vs. an alias nobody has.
  const probes = (alias: string): [Method, string, object?][] => [
    ['GET', `/community/members?alias=${alias}`],
    ['POST', '/community/friend-requests', { alias }],
    ['POST', '/community/blocks', { alias }],
    ['POST', '/community/reports', { alias, reason: 'spam' }],
  ];
  const ghost = probes('api_ghost');
  for (const [i, [method, url, body]] of probes('api_kilo').entries()) {
    const real = await call(method, url, as('api_bravo'), body);
    const missing = await call(
      ghost[i][0],
      ghost[i][1],
      as('api_bravo'),
      ghost[i][2],
    );
    assert.deepEqual(withoutRequestId(real), withoutRequestId(missing), url);
    problem(real, 404, 'member_not_found');
  }
  // The blocker cannot find or request the blocked member either.
  problem(
    await call('GET', '/community/members?alias=api_bravo', as('api_kilo')),
    404,
    'member_not_found',
  );
  problem(await ask('api_kilo', 'api_bravo'), 404, 'member_not_found');
  const mine = await friends('api_kilo');
  assert.equal(mine.blocked.length, 1);
  assert.deepEqual(Object.keys(mine.blocked[0]).sort(), [
    'alias',
    'blocked_at',
  ]);
  assert.equal(mine.blocked[0].alias, 'api_bravo');
  const theirs = await friends('api_bravo');
  assert.deepEqual(theirs.blocked, []);
  assert.equal(JSON.stringify(theirs).includes('api_kilo'), false);
  problem(
    await call('POST', '/community/blocks', as('api_kilo'), {
      alias: 'api_kilo',
    }),
    400,
    'invalid_target',
  );
});

test('AC9: the leaderboard is filtered for the caller', async () => {
  const board = async (name: string) => {
    const res = await call(
      'GET',
      '/community/leaderboard?limit=50&offset=0',
      as(name),
    );
    assert.equal(res.statusCode, 200, res.body);
    return (res.json().rows as { alias: string; rank: number }[]).map(
      (r) => r.alias,
    );
  };
  assert.equal((await board('api_kilo')).includes('api_bravo'), false);
  assert.equal((await board('api_alpha')).includes('api_bravo'), true);
  assert.equal((await board('api_alpha')).includes('api_kilo'), true);
});

test('AC11: unblock is 204 (also for an unknown alias); afterwards they can find and request each other', async () => {
  for (const alias of ['api_bravo', 'api_bravo', 'api_nobody'])
    assert.equal(
      (await call('DELETE', `/community/blocks/${alias}`, as('api_kilo')))
        .statusCode,
      204,
    );
  assert.deepEqual((await friends('api_kilo')).blocked, []);
  const search = await call(
    'GET',
    '/community/members?alias=api_kilo',
    as('api_bravo'),
  );
  assert.equal(search.statusCode, 200);
  assert.equal(search.json().relation, 'none');
  assert.equal((await ask('api_bravo', 'api_kilo')).statusCode, 201);
});

test('AC12: a report is 202 with no body and is stored trimmed; bad input is 400', async () => {
  const report = (body: object, who = 'api_alpha') =>
    call('POST', '/community/reports', as(who), body);
  const ok = await report({
    alias: 'API_CHARLIE',
    reason: 'harassment',
    details: '  Line one\nline two  ',
  });
  assert.equal(ok.statusCode, 202, ok.body);
  assert.equal(ok.body, '');
  assert.equal(
    (await report({ alias: 'api_charlie', reason: 'spam' })).statusCode,
    202,
  );
  const rows = await asPostgres(
    async () =>
      (
        await sql(
          `select reporter_id, reported_alias, reason, details, state from public.reports
            where reported_user_id = $1`,
          [as('api_charlie')],
        )
      ).rows,
  );
  assert.deepEqual(rows, [
    {
      reporter_id: as('api_alpha'),
      reported_alias: 'api_charlie',
      reason: 'harassment',
      details: 'Line one\nline two',
      state: 'open',
    },
  ]);
  for (const bad of [
    { alias: 'api_delta', reason: 'bogus' },
    { alias: 'api_delta' },
    { alias: 'api_delta', reason: 'spam', details: 'x'.repeat(501) },
    { alias: 'api_delta', reason: 'spam', details: '   ' },
    { alias: 'api_delta', reason: 'spam', details: 'bell\u0007here' },
    { alias: 'api_delta', reason: 'spam', details: 'tab\there' },
    { alias: 'api_delta', reason: 'spam', details: 'c1\u0085here' },
    { alias: 'api_delta', reason: 'spam', details: 'bidi\u202ehere' },
    { alias: 'api_delta', reason: 'spam', details: 'isolate\u2066here' },
    { alias: 'api_delta', reason: 'spam', details: 'zero\u200bwidth' },
    { reason: 'spam' },
  ])
    problem(await report(bad), 400, 'invalid_request');
  problem(
    await report({ alias: 'api_alpha', reason: 'spam' }),
    400,
    'invalid_target',
  );
  problem(
    await report({ alias: 'api_nobody', reason: 'spam' }),
    404,
    'member_not_found',
  );
  // A member the reporter blocked can still be reported.
  await call('POST', '/community/blocks', as('api_alpha'), {
    alias: 'api_delta',
  });
  assert.equal(
    (
      await report({
        alias: 'api_delta',
        reason: 'other',
        details: 'x'.repeat(500),
      })
    ).statusCode,
    202,
  );
});

test('AC17: no response or log line carries a user id, email or provider name', async () => {
  // Force an unexpected store failure whose message carries a user id.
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
    logStream: { write: (line: string) => void leakyLogs.push(line) },
  });
  try {
    for (const [method, url, body] of routes) {
      const res = await call(method, url, as('api_alpha'), body, leaky);
      assert.ok(res.statusCode >= 400, `${method} ${url}`);
    }
  } finally {
    await leaky.close();
  }
  const text = [...bodies, ...logs, ...leakyLogs].join('\n');
  assert.ok(bodies.length > 50 && logs.length > 0);
  for (const id of Object.values(users))
    assert.equal(text.includes(id), false, 'user id leaked');
  assert.equal(text.includes(email), false, 'email leaked');
  assert.equal(text.includes(providerName), false, 'provider name leaked');
  assert.equal(/user_?id/i.test(bodies.join('\n')), false);
});

// --- AC16: rate limits with a stub store ---------------------------------

function stubApp() {
  const calls: string[] = [];
  const store = new Proxy({} as CommunityStore, {
    get: (_target, name) => {
      if (name === 'then') return undefined;
      return async () => {
        calls.push(String(name));
        if (name === 'findMember') return null;
        if (name === 'requestFriend') return randomUUID();
        if (name === 'relations') return [];
        return undefined;
      };
    },
  });
  const stub = createApp({
    auth,
    community: store,
    logStream: { write: () => undefined },
  });
  return { stub, calls };
}

test('AC16: limits are 30 writes and 20 searches per learner per window', () => {
  assert.equal(
    (limits as Record<string, unknown>).COMMUNITY_WRITES_PER_WINDOW,
    30,
  );
  assert.equal(
    (limits as Record<string, unknown>).COMMUNITY_SEARCHES_PER_WINDOW,
    20,
  );
});

test('AC16: the 31st write in a window is 429 rate_limited with Retry-After and no store call', async () => {
  const { stub, calls } = stubApp();
  const learner = randomUUID();
  try {
    const writes: [Method, string, object?][] = [
      ['POST', '/community/blocks', { alias: 'api_bravo' }],
      ['DELETE', '/community/blocks/api_bravo'],
      ['DELETE', '/community/friends/api_bravo'],
      ['POST', '/community/friend-requests', { alias: 'api_bravo' }],
      ['POST', `/community/friend-requests/${randomUUID()}/accept`],
      ['POST', `/community/friend-requests/${randomUUID()}/decline`],
      ['DELETE', `/community/friend-requests/${randomUUID()}`],
      ['POST', '/community/reports', { alias: 'api_bravo', reason: 'spam' }],
    ];
    for (let n = 0; n < 30; n++) {
      const [method, url, body] = writes[n % writes.length];
      const res = await call(method, url, learner, body, stub);
      assert.notEqual(res.statusCode, 429, `${n} ${method} ${url}`);
    }
    const before = calls.length;
    for (const [method, url, body] of writes) {
      const res = await call(method, url, learner, body, stub);
      problem(res, 429, 'rate_limited');
      assert.ok(Number(res.headers['retry-after']) >= 1);
    }
    assert.equal(calls.length, before, 'no store call over the limit');
    // Another learner is not affected.
    const other = await call(
      'DELETE',
      '/community/blocks/api_bravo',
      randomUUID(),
      undefined,
      stub,
    );
    assert.equal(other.statusCode, 204);
  } finally {
    await stub.close();
  }
});

test('AC16: the 21st search in a window is 429 rate_limited with Retry-After and no store call', async () => {
  const { stub, calls } = stubApp();
  const learner = randomUUID();
  try {
    for (let n = 0; n < 20; n++) {
      const res = await call(
        'GET',
        `/community/members?alias=api_x${n}`,
        learner,
        undefined,
        stub,
      );
      assert.notEqual(res.statusCode, 429, String(n));
    }
    const before = calls.length;
    const res = await call(
      'GET',
      '/community/members?alias=api_last',
      learner,
      undefined,
      stub,
    );
    problem(res, 429, 'rate_limited');
    assert.ok(Number(res.headers['retry-after']) >= 1);
    assert.equal(calls.length, before);
  } finally {
    await stub.close();
  }
});
