import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
} from 'jose';
import { createApp, type AppOptions } from './app.js';

// B033 AC6. Contract: createApp({ community }) with a store of
// { status(userId): {fullTrackPct, joined, alias?}, join, setAlias, withdraw, leaderboard(userId, limit, offset) }.
// The route must decide eligibility from the store's server-side pct only.
const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
let privateKey: CryptoKey;
let auth: AppOptions['auth'];
let app: ReturnType<typeof createApp>;
let unconfigured: ReturnType<typeof createApp>;
const calls: string[] = [];
const pct: Record<string, number> = { [A]: 30, [B]: 60 };
const store = {
  status: async (u: string) => ({ fullTrackPct: pct[u], joined: false }),
  join: async (u: string, alias: string) => {
    if (pct[u] < 50)
      throw Object.assign(new Error('below_threshold'), {
        code: 'below_threshold',
      });
    calls.push(`join:${u}:${alias}`);
  },
  setAlias: async (u: string, alias: string) =>
    void calls.push(`alias:${u}:${alias}`),
  withdraw: async (u: string) => void calls.push(`withdraw:${u}`),
  leaderboard: async () => [{ rank: 1, alias: 'owl_one', full_track_pct: 90 }],
};

before(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: 'ES256' };
  auth = { issuer, keys: createLocalJWKSet({ keys: [jwk] }) };
  // A partial stub: these tests reach only the B033 routes (status, join,
  // setAlias, withdraw, leaderboard), not the #34 friends methods.
  app = createApp({ auth, community: store } as unknown as AppOptions);
  unconfigured = createApp({ auth, community: null } as AppOptions);
});
after(async () => {
  await app.close();
  await unconfigured.close();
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
const call = async (
  a: typeof app,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  sub: string | null,
  payload?: object,
) =>
  a.inject({
    method,
    url,
    payload,
    headers: sub ? { authorization: `Bearer ${await sign(sub)}` } : {},
  });

test('community routes require auth', async () => {
  assert.equal((await call(app, 'GET', '/v1/community', null)).statusCode, 401);
  assert.equal(
    (await call(app, 'GET', '/v1/community/leaderboard', null)).statusCode,
    401,
  );
});

test('503 problem details when not configured', async () => {
  const res = await call(unconfigured, 'GET', '/v1/community', A);
  assert.equal(res.statusCode, 503);
  assert.equal(res.json().code, 'service_unavailable');
});

test('invitation_eligible is absent below 50% and true at or above', async () => {
  const low = (await call(app, 'GET', '/v1/community', A)).json();
  assert.equal('invitation_eligible' in low, false);
  const high = (await call(app, 'GET', '/v1/community', B)).json();
  assert.equal(high.invitation_eligible, true);
});

test('join below 50% is a problem-details error and never lists the user', async () => {
  const res = await call(app, 'POST', '/v1/community/join', A, {
    consent: true,
    alias: 'low_user',
  });
  assert.ok(res.statusCode >= 400 && res.statusCode < 500);
  assert.equal(typeof res.json().code, 'string');
  assert.equal(
    calls.some((c) => c.startsWith(`join:${A}`)),
    false,
  );
});

test('join, alias change and withdraw act on the caller only; client pct is ignored', async () => {
  const j = await call(app, 'POST', '/v1/community/join', B, {
    consent: true,
    alias: 'owl_two',
    fullTrackPct: 100,
    userId: A,
  });
  assert.ok(j.statusCode < 300);
  assert.ok(calls.includes(`join:${B}:owl_two`));
  assert.ok(
    (await call(app, 'PUT', '/v1/community/alias', B, { alias: 'owl_three' }))
      .statusCode < 300,
  );
  assert.ok(calls.includes(`alias:${B}:owl_three`));
  assert.equal(
    (await call(app, 'PUT', '/v1/community/alias', B, { alias: 'admin' }))
      .statusCode,
    400,
  );
  assert.ok((await call(app, 'DELETE', '/v1/community', B)).statusCode < 300);
  assert.ok(calls.includes(`withdraw:${B}`));
});

test('leaderboard output has only rank, alias, full_track_pct', async () => {
  const res = await call(
    app,
    'GET',
    '/v1/community/leaderboard?limit=10&offset=0',
    B,
  );
  assert.equal(res.statusCode, 200);
  const text = res.body;
  assert.equal(
    text.includes(A) || text.includes(B) || /user_?id/i.test(text),
    false,
  );
  const rows = res.json().rows ?? res.json();
  assert.deepEqual(Object.keys(rows[0]).sort(), [
    'alias',
    'full_track_pct',
    'rank',
  ]);
});

test('alias equal to the token email or provider name is refused', async () => {
  const token = await new SignJWT({
    role: 'authenticated',
    email: 'Sara.Ahmed@example.test',
    user_metadata: { full_name: 'Blue Owl' },
  })
    .setProtectedHeader({ alg: 'ES256', kid })
    .setSubject(B)
    .setIssuer(issuer)
    .setAudience('authenticated')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(privateKey);
  for (const alias of ['sara_ahmed', 'blue_owl']) {
    const res = await app.inject({
      method: 'PUT',
      url: '/v1/community/alias',
      payload: { alias },
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(res.statusCode, 400, alias);
    assert.equal(res.json().code, 'invalid_alias');
  }
});
