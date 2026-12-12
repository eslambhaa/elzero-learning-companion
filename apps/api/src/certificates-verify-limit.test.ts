import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp, type AppOptions } from './app.js';

// #36 (36a) AC17: the anonymous verify route has one shared bucket of 120
// lookups per 60 s per API process, checked before normalisation and before
// any store call. Its own file, so the process-wide bucket starts empty.
const sample = '0123456789abcdefghjkmnpqrstvwxyz';

test('AC17: the 121st anonymous verification in a window is 429 before normalisation or any store call', async () => {
  const calls: string[] = [];
  const app = createApp({
    certificates: {
      get: async () => null,
      issue: async () => {
        throw new Error('not used');
      },
      verify: async (code: string) => {
        calls.push(code);
        return code === sample
          ? {
              status: 'active',
              printedName: 'Eslam Bahaa',
              issuedAt: new Date('2026-12-10T09:30:00.000Z'),
            }
          : null;
      },
    },
    logStream: { write: () => undefined },
  } as unknown as AppOptions);
  const verify = (code: string, ip: string) =>
    app.inject({
      method: 'GET',
      url: `/v1/certificates/verify/${code}`,
      remoteAddress: ip,
      headers: { 'x-forwarded-for': ip },
    });
  try {
    // Mixed valid, unknown and malformed codes from many addresses all count.
    for (let n = 0; n < 120; n++) {
      const res = await verify(
        n % 3 === 0 ? sample : n % 3 === 1 ? 'not-a-code' : 'z'.repeat(32),
        `10.0.0.${n % 250}`,
      );
      assert.ok([200, 404].includes(res.statusCode), `${n}: ${res.body}`);
    }
    assert.ok(calls.length > 0, 'lookups reached the store');
    const before = calls.length;
    for (const [code, ip] of [
      [sample, '10.9.9.9'],
      ['not-a-code', '10.9.9.8'],
      [sample, '192.168.1.1'],
    ]) {
      const res = await verify(code, ip);
      assert.equal(res.statusCode, 429, res.body);
      assert.equal(res.json().code, 'rate_limited');
      assert.ok(Number(res.headers['retry-after']) >= 1);
      assert.match(String(res.headers['cache-control']), /no-store/);
      assert.equal(res.headers['x-robots-tag'], 'noindex, nofollow');
      assert.equal(res.headers['referrer-policy'], 'no-referrer');
    }
    assert.equal(calls.length, before, 'no store call over the limit');
  } finally {
    await app.close();
  }
});
