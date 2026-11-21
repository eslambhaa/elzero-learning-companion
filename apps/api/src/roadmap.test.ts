import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createApp } from './app.js';

test('roadmap authenticates, validates and fails closed on malformed or failed storage', async () => {
  const issuer = 'https://example.supabase.co/auth/v1';
  const { privateKey, publicKey } = await generateKeyPair('ES256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'test', alg: 'ES256' };
  const token = await new SignJWT({ role: 'authenticated' })
    .setProtectedHeader({ alg: 'ES256', kid: 'test' })
    .setIssuer(issuer)
    .setAudience('authenticated')
    .setSubject('0f8fad5b-d9cb-469f-a165-70867728950e')
    .setExpirationTime('5m')
    .sign(privateKey);
  let mode = 'good';
  const app = createApp({
    auth: { issuer, keys: createLocalJWKSet({ keys: [jwk] }) },
    roadmap: {
      get: async () => {
        if (mode === 'fail') throw new Error('private database details');
        if (mode === 'invalid')
          return {
            version: null,
            stages: [
              {
                key: 'bad',
                position: 1,
                titleAr: null,
                titleEn: 'x',
                quiz: { state: 'unknown' },
                access: { state: 'unknown' },
              },
            ],
          };
        return { version: null, stages: [] };
      },
    },
  });
  const get = (url: string, signed = true) =>
    app.inject({
      method: 'GET',
      url,
      headers: signed ? { authorization: `Bearer ${token}` } : {},
    });
  try {
    assert.equal((await get('/v1/tracks/test', false)).statusCode, 401);
    assert.equal((await get('/v1/tracks/INVALID')).statusCode, 400);
    const response = await get('/v1/tracks/test');
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { version: null, stages: [] });
    mode = 'invalid';
    assert.equal((await get('/v1/tracks/test')).statusCode, 500);
    mode = 'fail';
    const failed = await get('/v1/tracks/test');
    assert.equal(failed.statusCode, 500);
    assert.doesNotMatch(failed.body, /private database/);
  } finally {
    await app.close();
  }
});
