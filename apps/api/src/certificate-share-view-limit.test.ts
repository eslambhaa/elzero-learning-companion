import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp, type AppOptions } from './app.js';

// #128 (36c) AC19: the anonymous share view route has one shared bucket of
// 120 lookups per 60 s per API process, checked before normalisation and
// before any store call, and separate from the verify bucket (36a AC17).
// Its own file, so the process-wide buckets start empty.
const sample = '0123456789abcdefghjkmnpq';
const verification = '0123456789abcdefghjkmnpqrstvwxyz';
const issuedAt = new Date('2026-12-10T09:30:00.000Z');

test('AC19: share views and verifications use separate buckets of 120; over the limit is 429 before normalisation or any store call', async () => {
  const views: string[] = [];
  const verifications: string[] = [];
  const app = createApp({
    certificates: {
      get: async () => null,
      issue: async () => {
        throw new Error('not used');
      },
      setShare: async () => {
        throw new Error('not used');
      },
      verify: async (code: string) => {
        verifications.push(code);
        return code === verification
          ? { status: 'active', printedName: 'Eslam Bahaa', issuedAt }
          : null;
      },
      viewShared: async (code: string) => {
        views.push(code);
        return code === sample
          ? { status: 'active', printedName: 'Eslam Bahaa', issuedAt }
          : null;
      },
    },
    logStream: { write: () => undefined },
  } as unknown as AppOptions);
  const view = (code: string, ip: string) =>
    app.inject({
      method: 'GET',
      url: `/v1/certificates/share/${code}`,
      remoteAddress: ip,
      headers: { 'x-forwarded-for': ip },
    });
  const verify = (code: string, ip: string) =>
    app.inject({
      method: 'GET',
      url: `/v1/certificates/verify/${code}`,
      remoteAddress: ip,
      headers: { 'x-forwarded-for': ip },
    });
  const limited = (res: Awaited<ReturnType<typeof view>>) => {
    assert.equal(res.statusCode, 429, res.body);
    assert.equal(res.json().code, 'rate_limited');
    assert.ok(Number(res.headers['retry-after']) >= 1);
    assert.match(String(res.headers['cache-control']), /no-store/);
    assert.equal(res.headers['x-robots-tag'], 'noindex, nofollow');
    assert.equal(res.headers['referrer-policy'], 'no-referrer');
  };
  try {
    // 60 verifications first: they must not use the share bucket.
    for (let n = 0; n < 60; n++)
      assert.equal(
        (await verify(verification, `10.1.0.${n % 250}`)).statusCode,
        200,
        `verify ${n}`,
      );
    // 120 share views, mixed valid, unknown and malformed, from many
    // addresses, all pass.
    for (let n = 0; n < 120; n++) {
      const res = await view(
        n % 3 === 0 ? sample : n % 3 === 1 ? 'not-a-code' : 'z'.repeat(24),
        `10.0.0.${n % 250}`,
      );
      assert.ok([200, 404].includes(res.statusCode), `view ${n}: ${res.body}`);
    }
    assert.ok(views.length > 0, 'lookups reached the store');
    const before = views.length;
    for (const [code, ip] of [
      [sample, '10.9.9.9'],
      ['not-a-code', '10.9.9.8'],
      [sample.toUpperCase(), '192.168.1.1'],
    ])
      limited(await view(code, ip));
    // An unmatched share URL counts against the same exhausted bucket.
    limited(
      await app.inject({
        method: 'GET',
        url: `/v1/certificates/share/${sample}/`,
      }),
    );
    assert.equal(views.length, before, 'no store call over the limit');
    // 120 share views did not consume the verify bucket: 60 more pass.
    for (let n = 0; n < 60; n++)
      assert.equal(
        (await verify(verification, `10.2.0.${n % 250}`)).statusCode,
        200,
        `verify after views ${n}`,
      );
    const verified = verifications.length;
    limited(await verify(verification, '10.9.9.7'));
    assert.equal(verifications.length, verified, 'verify bucket is its own');
  } finally {
    await app.close();
  }
});
