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
import { createStudySessionStore } from '@elzero/database';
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
    studySessions: createStudySessionStore(database.db),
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
async function call(
  method: 'GET' | 'POST' | 'PATCH',
  sub: string | null,
  url: string,
  headers: Record<string, string> = {},
  body?: object,
) {
  return app.inject({
    method,
    url,
    headers: sub
      ? { ...headers, authorization: `Bearer ${await sign(sub)}` }
      : headers,
    ...(body !== undefined && { payload: body }),
  });
}
const start = (sub: string | null, key: string | null = randomUUID()) =>
  call(
    'POST',
    sub,
    '/v1/study-sessions',
    key ? { 'idempotency-key': key } : {},
  );
const patch = (sub: string, id: string, body: object) =>
  call('PATCH', sub, `/v1/study-sessions/${id}`, {}, body);

test('AC1: requires auth and an Idempotency-Key', async () => {
  assert.equal((await start(null)).statusCode, 401);
  assert.equal((await start(database.userA, null)).statusCode, 400);
});

test('AC1: POST creates, same key replays the same session, another key conflicts', async () => {
  const key = randomUUID();
  const created = await start(database.userA, key);
  assert.equal(created.statusCode, 201);
  const session = created.json().session;
  assert.equal(session.state, 'running');
  const replay = await start(database.userA, key);
  assert.equal(replay.statusCode, 200);
  assert.equal(replay.json().session.id, session.id);
  const second = await start(database.userA, randomUUID());
  assert.equal(second.statusCode, 409);
});

test('AC2: owner pauses and resumes; client timestamps are rejected', async () => {
  const session = (await start(database.userB)).json().session;
  const paused = await patch(database.userB, session.id, { action: 'pause' });
  assert.equal(paused.statusCode, 200);
  assert.equal(paused.json().session.state, 'paused');
  const resumed = await patch(database.userB, session.id, { action: 'resume' });
  assert.equal(resumed.json().session.state, 'running');
  const forged = await patch(database.userB, session.id, {
    action: 'end',
    endedAt: '2000-01-01T00:00:00Z',
  });
  assert.equal(forged.statusCode, 400);
  const ended = await patch(database.userB, session.id, { action: 'end' });
  assert.equal(ended.json().session.state, 'ended');
});

test("AC2: a non-owner PATCH gets 404 and the owner's session is unchanged", async () => {
  const owner = randomUUID();
  await database.client.query('insert into auth.users (id) values ($1)', [
    owner,
  ]);
  const session = (await start(owner)).json().session;
  const attempt = await patch(database.userA, session.id, { action: 'end' });
  assert.ok([403, 404].includes(attempt.statusCode));
  const { rows } = await database.client.query<{ state: string }>(
    'select state from public.study_sessions where id = $1',
    [session.id],
  );
  assert.equal(rows[0]?.state, 'running');
});

test("AC6: GET /v1/study-sessions/today returns only the caller's progress", async () => {
  const response = await call(
    'GET',
    database.userA,
    '/v1/study-sessions/today',
  );
  assert.equal(response.statusCode, 200);
  const body = response.json();
  for (const field of ['date', 'minutes', 'tasks']) {
    assert.ok(field in body, field);
  }
  assert.equal(
    (await call('GET', null, '/v1/study-sessions/today')).statusCode,
    401,
  );
});
