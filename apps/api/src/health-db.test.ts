import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dbHealthResponseSchema } from '@elzero/shared';
import { createApp, type AppOptions } from './app.js';
import { DB_HEALTH_CHECKS_PER_WINDOW, DB_HEALTH_TIMEOUT_MS } from './health.js';

// #42 42c: GET /health/db, the uptime check's database probe. No auth
// (any Authorization header is ignored), one shared rate limit that runs
// before the database is asked, and a body of exactly { status }: "ok" after
// a `select 1` through the API's own connection (elzero_api), "unavailable"
// (503) when there is no database, it fails or it is slower than the
// timeout, "rate_limited" (429) over the limit. Nothing about the failure
// reaches the body or the log line.
const quiet = { write: () => undefined };
type Health = NonNullable<AppOptions['health']>;
const ok: Health = { ping: async () => undefined };

function counting(ping: Health['ping']) {
  const calls = { count: 0 };
  return {
    calls,
    store: {
      ping: () => {
        calls.count++;
        return ping();
      },
    } satisfies Health,
  };
}

type Headers = Record<string, string | string[] | number | undefined>;
// The #112 112a headers every API response carries.
const assertSecurityHeaders = (headers: Headers, label: string) => {
  assert.equal(
    headers['strict-transport-security'],
    'max-age=31536000; includeSubDomains',
    label,
  );
  assert.equal(headers['x-content-type-options'], 'nosniff', label);
  assert.equal(headers['x-frame-options'], 'DENY', label);
  assert.equal(
    headers['content-security-policy'],
    "default-src 'none'; frame-ancestors 'none'",
    label,
  );
  assert.equal(
    headers['referrer-policy'],
    'strict-origin-when-cross-origin',
    label,
  );
  assert.match(String(headers['permissions-policy']), /camera=\(\)/, label);
  assert.equal(headers['cross-origin-opener-policy'], 'same-origin', label);
  assert.match(String(headers['cache-control']), /no-store/, label);
};

test('42c: the limit and timeout are small, fixed numbers', () => {
  assert.equal(DB_HEALTH_CHECKS_PER_WINDOW, 30);
  assert.equal(DB_HEALTH_TIMEOUT_MS, 2000);
});

test('42c: GET /health/db answers 200 { status: "ok" } with no auth when the database answers', async () => {
  const { calls, store } = counting(ok.ping);
  const app = createApp({ health: store, logStream: quiet });
  try {
    const res = await app.inject({ method: 'GET', url: '/health/db' });
    assert.equal(res.statusCode, 200, res.body);
    assert.deepEqual(res.json(), { status: 'ok' });
    assert.deepEqual(
      dbHealthResponseSchema.parse(res.json()),
      { status: 'ok' },
      'the shared contract',
    );
    assert.equal(calls.count, 1);
    assertSecurityHeaders(res.headers, '200');
    assert.match(String(res.headers['content-type']), /application\/json/);
  } finally {
    await app.close();
  }
});

test('42c: an Authorization header, valid-looking or not, changes nothing', async () => {
  const app = createApp({ health: ok, logStream: quiet });
  try {
    for (const authorization of ['Bearer not-a-token', 'Basic abc', '']) {
      const res = await app.inject({
        method: 'GET',
        url: '/health/db',
        headers: { authorization },
      });
      assert.equal(res.statusCode, 200, authorization);
      assert.deepEqual(res.json(), { status: 'ok' });
    }
  } finally {
    await app.close();
  }
});

test('42c: no database configured answers 503 { status: "unavailable" }', async () => {
  const app = createApp({ logStream: quiet });
  try {
    const res = await app.inject({ method: 'GET', url: '/health/db' });
    assert.equal(res.statusCode, 503);
    assert.deepEqual(res.json(), { status: 'unavailable' });
    assertSecurityHeaders(res.headers, '503 no store');
  } finally {
    await app.close();
  }
});

test('42c: a failing database answers 503 { status: "unavailable" } and the log says only the category', async () => {
  const lines: string[] = [];
  const secret = 'postgres://elzero_api:hunter2-very-secret@db.example:5432/x';
  const app = createApp({
    health: {
      ping: async () => {
        throw new Error(`connection failed for ${secret}`);
      },
    },
    logStream: { write: (line: string) => void lines.push(line) },
  });
  try {
    const res = await app.inject({ method: 'GET', url: '/health/db' });
    assert.equal(res.statusCode, 503);
    assert.deepEqual(res.json(), { status: 'unavailable' });
    assertSecurityHeaders(res.headers, '503 failed');
    const log = lines.join('');
    assert.match(log, /health_db_failed/);
    assert.equal(log.includes('hunter2'), false, 'no secret in the log');
    assert.equal(log.includes('db.example'), false, 'no host in the log');
    assert.equal(res.body.includes('hunter2'), false);
  } finally {
    await app.close();
  }
});

test('42c: a database slower than the timeout answers 503 { status: "unavailable" }', async () => {
  const app = createApp({
    health: { ping: () => new Promise<void>(() => undefined) },
    healthTimeoutMs: 20,
    logStream: quiet,
  });
  try {
    const started = Date.now();
    const res = await app.inject({ method: 'GET', url: '/health/db' });
    assert.equal(res.statusCode, 503);
    assert.deepEqual(res.json(), { status: 'unavailable' });
    assert.ok(Date.now() - started < 1000, 'answers soon after the timeout');
  } finally {
    await app.close();
  }
});

test('42c: over the shared limit answers 429 { status: "rate_limited" } with Retry-After and never asks the database', async () => {
  const { calls, store } = counting(ok.ping);
  const app = createApp({ health: store, logStream: quiet });
  try {
    for (let i = 0; i < DB_HEALTH_CHECKS_PER_WINDOW; i++) {
      const res = await app.inject({
        method: 'GET',
        url: '/health/db',
        // Different callers share one bucket.
        remoteAddress: `10.0.0.${i % 250}`,
      });
      assert.equal(res.statusCode, 200, `call ${i + 1}`);
    }
    const limited = await app.inject({
      method: 'GET',
      url: '/health/db',
      remoteAddress: '10.0.1.1',
    });
    assert.equal(limited.statusCode, 429);
    assert.deepEqual(limited.json(), { status: 'rate_limited' });
    assert.ok(Number(limited.headers['retry-after']) >= 1);
    assertSecurityHeaders(limited.headers, '429');
    assert.equal(calls.count, DB_HEALTH_CHECKS_PER_WINDOW);
    // /health is not limited by it.
    const plain = await app.inject({ method: 'GET', url: '/health' });
    assert.equal(plain.statusCode, 200);
  } finally {
    await app.close();
  }
});

test('42c: every answer has exactly one key, status', async () => {
  for (const health of [ok, null]) {
    const app = createApp({ health, logStream: quiet });
    try {
      const res = await app.inject({ method: 'GET', url: '/health/db' });
      assert.deepEqual(Object.keys(res.json() as object), ['status']);
    } finally {
      await app.close();
    }
  }
  assert.equal(
    dbHealthResponseSchema.safeParse({ status: 'ok', detail: 'x' }).success,
    false,
    'the schema is strict',
  );
  assert.equal(
    dbHealthResponseSchema.safeParse({ status: 'down' }).success,
    false,
  );
});

test('42c: /health/db is only GET (and HEAD); other methods get the 404 problem', async () => {
  const app = createApp({ health: ok, logStream: quiet });
  try {
    const head = await app.inject({ method: 'HEAD', url: '/health/db' });
    assert.equal(head.statusCode, 200);
    for (const method of ['POST', 'PUT', 'DELETE'] as const) {
      const res = await app.inject({ method, url: '/health/db' });
      assert.equal(res.statusCode, 404, method);
      assert.equal(res.json().code, 'not_found');
    }
  } finally {
    await app.close();
  }
});

test('42c: index.ts wires the health store from the same database as every other store', () => {
  const index = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
  assert.match(index, /createHealthStore/);
  assert.match(
    index,
    /health:\s*database && createHealthStore\(database\.db\)/,
  );
});
