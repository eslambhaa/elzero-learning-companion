import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createApp } from './app.js';

test('release endpoints require a verified JWT, validate selectors and hide storage failures', async () => {
  const issuer = 'https://example.invalid/auth/v1';
  const { privateKey, publicKey } = await generateKeyPair('ES256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'test', alg: 'ES256' };
  const token = await new SignJWT({ role: 'authenticated' })
    .setProtectedHeader({ alg: 'ES256', kid: 'test' })
    .setIssuer(issuer)
    .setAudience('authenticated')
    .setSubject('0f8fad5b-d9cb-469f-a165-70867728950e')
    .setExpirationTime('5m')
    .sign(privateKey);
  let state = 'ok';
  const app = createApp({
    auth: { issuer, keys: createLocalJWKSet({ keys: [jwk] }) },
    releaseHistory: {
      list: async () => {
        if (state === 'failed') throw new Error('private-sentinel');
        return { current: null, prior: [], nextCursor: null };
      },
      compare: async () => {
        if (state === 'failed') throw new Error('private-sentinel');
        return { state };
      },
    },
  });
  const get = (path: string, credential: string | null = token) =>
    app.inject({
      method: 'GET',
      url: path,
      headers: credential ? { authorization: `Bearer ${credential}` } : {},
    });
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
  const path = `/v1/tracks/front-end/releases/compare?prior=${id}&current=${id}`;
  try {
    assert.equal(
      (await get('/v1/tracks/front-end/releases', null)).statusCode,
      401,
    );
    assert.equal(
      (await get('/v1/tracks/front-end/releases', 'invalid')).statusCode,
      401,
    );
    assert.equal(
      (await get('/v1/tracks/front-end/releases?before=invalid')).statusCode,
      400,
    );
    assert.equal(
      (await get('/v1/tracks/front-end/releases?private=sentinel')).statusCode,
      400,
    );
    assert.equal(
      (await get('/v1/tracks/front-end/releases/compare?prior=x')).statusCode,
      400,
    );
    assert.deepEqual((await get('/v1/tracks/front-end/releases')).json(), {
      current: null,
      prior: [],
      nextCursor: null,
    });
    state = 'missing';
    assert.equal((await get(path)).statusCode, 404);
    state = 'stale';
    assert.equal((await get(path)).statusCode, 409);
    state = 'failed';
    const response = await get(path);
    assert.equal(response.statusCode, 503);
    assert.doesNotMatch(response.body, /private-sentinel/);
  } finally {
    await app.close();
  }
});

test('comparison admission rejects excess work before calling the store', async () => {
  const issuer = 'https://example.invalid/auth/v1';
  const { privateKey, publicKey } = await generateKeyPair('ES256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'test', alg: 'ES256' };
  const tokens = await Promise.all(
    Array.from({ length: 5 }, (_, index) =>
      new SignJWT({})
        .setProtectedHeader({ alg: 'ES256', kid: 'test' })
        .setIssuer(issuer)
        .setAudience('authenticated')
        .setSubject(`0f8fad5b-d9cb-469f-a165-70867728950${index}`)
        .setExpirationTime('5m')
        .sign(privateKey),
    ),
  );
  let calls = 0;
  let unblock!: () => void;
  let started!: () => void;
  const blocked = new Promise<void>((resolve) => {
    unblock = resolve;
  });
  const fourStarted = new Promise<void>((resolve) => {
    started = resolve;
  });
  let pause = true;
  const app = createApp({
    auth: { issuer, keys: createLocalJWKSet({ keys: [jwk] }) },
    releaseHistory: {
      list: async () => ({}),
      compare: async () => {
        calls++;
        if (calls === 4) started();
        if (pause) await blocked;
        return { state: 'missing' };
      },
    },
  });
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
  const get = (token: string) =>
    app.inject({
      method: 'GET',
      url: `/v1/tracks/front-end/releases/compare?prior=${id}&current=${id}`,
      headers: { authorization: `Bearer ${token}` },
    });
  try {
    const pending = tokens.slice(0, 4).map((token) => get(token));
    await fourStarted;
    assert.equal((await get(tokens[4]!)).statusCode, 503);
    assert.equal(calls, 4);
    pause = false;
    unblock();
    await Promise.all(pending);
    for (let index = 0; index < 5; index++)
      assert.equal((await get(tokens[0]!)).statusCode, 404);
    assert.equal((await get(tokens[0]!)).statusCode, 429);
    assert.equal(calls, 9);
    assert.equal((await get(tokens[4]!)).statusCode, 404);
    assert.equal(calls, 10);
  } finally {
    unblock();
    await app.close();
  }
});
