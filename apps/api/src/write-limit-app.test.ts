import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createApp } from './app.js';

const issuer = 'https://example.invalid/auth/v1';
const lessonId = '0f8fad5b-d9cb-469f-a165-70867728950e';
const githubUrl = 'https://github.com/owner/limited-repo';

async function setup() {
  const { privateKey, publicKey } = await generateKeyPair('ES256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'test', alg: 'ES256' };
  const sign = (sub: string) =>
    new SignJWT({})
      .setProtectedHeader({ alg: 'ES256', kid: 'test' })
      .setIssuer(issuer)
      .setAudience('authenticated')
      .setSubject(sub)
      .setExpirationTime('5m')
      .sign(privateKey);
  const calls = { complete: 0, submit: 0 };
  const app = createApp({
    auth: { issuer, keys: createLocalJWKSet({ keys: [jwk] }) },
    lessonProgress: {
      complete: async () => {
        calls.complete++;
        return { outcome: 'not_found' };
      },
    } as never,
    assignments: {
      submit: async () => {
        calls.submit++;
        return { outcome: 'not_found' };
      },
    } as never,
  });
  const userA = await sign('0f8fad5b-d9cb-469f-a165-708677289501');
  const userB = await sign('0f8fad5b-d9cb-469f-a165-708677289502');
  const progress = (token: string, n: number) =>
    app.inject({
      method: 'PUT',
      url: `/v1/lessons/${lessonId}/progress`,
      headers: {
        authorization: `Bearer ${token}`,
        'idempotency-key': `progress-key-${n}`,
      },
      payload: { status: 'completed' },
    });
  const submit = (token: string, idempotency: string) =>
    app.inject({
      method: 'POST',
      url: '/v1/submissions',
      headers: {
        authorization: `Bearer ${token}`,
        'idempotency-key': idempotency,
      },
      payload: { assignmentKey: 'css.assignment-01', githubUrl },
    });
  return { app, calls, userA, userB, progress, submit };
}

function assertLimited(
  response: {
    statusCode: number;
    json: () => { code: string; requestId: unknown };
    headers: Record<string, unknown>;
    body: string;
  },
  forbidden: string[],
) {
  assert.equal(response.statusCode, 429);
  const body = response.json();
  assert.equal(body.code, 'rate_limited');
  assert.equal(typeof body.requestId, 'string');
  assert.match(String(response.headers['retry-after']), /^\d+$/);
  const retry = Number(response.headers['retry-after']);
  assert.ok(retry >= 1 && retry <= 60);
  for (const text of forbidden) assert.ok(!response.body.includes(text));
}

test('lesson progress allows 30 writes per learner per minute', async () => {
  const { app, calls, userA, userB, progress } = await setup();
  try {
    for (let n = 0; n < 30; n++)
      assert.equal((await progress(userA, n)).statusCode, 404);
    assertLimited(await progress(userA, 30), ['progress-key-30']);
    assert.equal(calls.complete, 30);
    assert.equal((await progress(userB, 0)).statusCode, 404);
    assert.equal(calls.complete, 31);
  } finally {
    await app.close();
  }
});

test('submissions allow 10 per learner per minute, replays count, counters are separate', async () => {
  const { app, calls, userA, userB, progress, submit } = await setup();
  try {
    for (let n = 0; n < 10; n++)
      assert.equal(
        (await submit(userA, 'same-submission-key')).statusCode,
        404,
      );
    assertLimited(await submit(userA, 'same-submission-key'), [
      'same-submission-key',
      githubUrl,
    ]);
    assert.equal(calls.submit, 10);
    assert.equal((await submit(userB, 'other-submission-key')).statusCode, 404);
    assert.equal((await progress(userA, 1)).statusCode, 404);
    for (let n = 0; n < 29; n++) await progress(userA, n + 2);
    assert.equal((await progress(userA, 99)).statusCode, 429);
    assert.equal((await submit(userB, 'third-submission-key')).statusCode, 404);
  } finally {
    await app.close();
  }
});
