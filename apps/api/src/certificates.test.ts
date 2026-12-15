import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { before, test } from 'node:test';
import * as databasePackage from '@elzero/database';
import { createProgressStore } from '@elzero/database';
import { createTestDatabase } from '@elzero/database/testing';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
} from 'jose';
import { createApp, type AppOptions } from './app.js';
import {
  isCertificateVerifyPath,
  maskCertificatePath,
} from './certificates.js';
import * as limits from './write-limit.js';

// #36 (36a) AC4, AC7, AC8, AC10, AC11, AC13-AC15, AC17, AC18: the
// certificate routes in apps/api/src/certificates.ts.
// Contract (beyond the spec): createApp takes `certificates` (the store),
// `progress` (already present) and an optional `generateVerificationCode:
// () => string` used instead of the CSPRNG generator, so a collision can be
// injected. apps/api/src/certificates.ts exports generateVerificationCode().
// Store failures are errors with `code` 'invalid' | 'not_eligible' |
// 'code_conflict' (like CommunityError). Most tests use stub stores; one
// runs the real store and migrations (PGlite as elzero_api). The anonymous
// verify limit is in certificates-verify-limit.test.ts (its own process,
// since the bucket is per API process).
const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
const email = 'learner.private@example.test';
const providerName = 'Mona Provider';
let privateKey: CryptoKey;
let auth: AppOptions['auth'];
const logs: string[] = [];
const bodies: string[] = [];
const learnerIds: string[] = [];

type Method = 'GET' | 'POST';
type App = ReturnType<typeof createApp>;
type Res = Awaited<ReturnType<App['inject']>>;

// Sample codes (canonical: 32 chars of 0-9 a-h j k m n p-t v-z).
const sample = '0123456789abcdefghjkmnpqrstvwxyz';
const sampleDisplay = '0123-4567-89AB-CDEF-GHJK-MNPQ-RSTV-WXYZ';
const otherSample = 'zyxwvtsrqpnmkjhgfedcba9876543210';
const thirdSample = 'abcdefghjkmnpqrstvwxyz0123456789';
const canonical = /^[0-9a-hjkmnp-tv-z]{32}$/;
const issuedAt = new Date('2026-12-10T09:30:00.000Z');
const revokedAt = new Date('2026-12-11T10:00:00.000Z');

const sign = (sub: string) =>
  new SignJWT({
    role: 'authenticated',
    email,
    user_metadata: { full_name: providerName, name: providerName },
    app_metadata: { provider: 'github' },
  })
    .setProtectedHeader({ alg: 'ES256', kid })
    .setSubject(sub)
    .setIssuer(issuer)
    .setAudience('authenticated')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(privateKey);
const learner = () => {
  const id = randomUUID();
  learnerIds.push(id);
  return id;
};
async function call(
  target: App,
  method: Method,
  url: string,
  sub: string | null,
  payload?: object | string,
  headers: Record<string, string> = {},
): Promise<Res> {
  const res = await target.inject({
    method,
    url: `/v1${url}`,
    payload,
    headers: {
      ...(typeof payload === 'string' && {
        'content-type': 'application/json',
      }),
      ...(sub && { authorization: `Bearer ${await sign(sub)}` }),
      ...headers,
    },
  });
  bodies.push(res.body, JSON.stringify(res.headers));
  return res;
}
function problem(res: Res, status: number, code: string) {
  assert.equal(res.statusCode, status, res.body);
  assert.equal(res.json().code, code, res.body);
}
const withoutRequestId = (res: Res) => {
  const body = res.json() as Record<string, unknown>;
  delete body.requestId;
  return { status: res.statusCode, body };
};
const keysOf = (value: unknown): string[] =>
  value && typeof value === 'object'
    ? Object.entries(value).flatMap(([k, v]) => [k, ...keysOf(v)])
    : [];
const loose = (options: Record<string, unknown>) =>
  options as unknown as AppOptions;
const certificatesModule = () =>
  import('./certificates.js' as string) as Promise<Record<string, unknown>>;

// --- Stubs ------------------------------------------------------------------

type Row = {
  verificationCode: string;
  printedName: string;
  status: 'active' | 'revoked';
  issuedAt: Date;
  revokedAt: Date | null;
};
type Full = { completed: number; required: number; percent: number | null };
const fail = (code: string) => {
  const Failure = (databasePackage as Record<string, unknown>)
    .CertificateError as (new (code: string) => Error) | undefined;
  return Failure ? new Failure(code) : Object.assign(new Error(code), { code });
};

function stubApp({
  rows = new Map<string, Row>(),
  full = () => ({ completed: 10, required: 10, percent: 100 }) as Full,
  issue,
  verify = async () => null,
  codes,
  log = logs,
}: {
  rows?: Map<string, Row>;
  full?: (userId: string) => Full;
  issue?: (userId: string, code: string, name: string) => Promise<unknown>;
  verify?: (code: string) => Promise<unknown>;
  codes?: () => string;
  log?: string[];
} = {}) {
  const calls: { name: string; args: unknown[] }[] = [];
  const record = (name: string, args: unknown[]) => calls.push({ name, args });
  const certificates = {
    async get(userId: string) {
      record('get', [userId]);
      return rows.get(userId) ?? null;
    },
    // #128 round 5: POST reads the certificate alone (no share link).
    async find(userId: string) {
      record('find', [userId]);
      return rows.get(userId) ?? null;
    },
    async issue(userId: string, code: string, name: string) {
      record('issue', [userId, code, name]);
      if (issue) return issue(userId, code, name);
      const row: Row = {
        verificationCode: code,
        printedName: name,
        status: 'active',
        issuedAt,
        revokedAt: null,
      };
      rows.set(userId, row);
      return { ...row, created: true };
    },
    async verify(code: string) {
      record('verify', [code]);
      return verify(code);
    },
  };
  const progress = new Proxy(
    {},
    {
      get: (_target, name) =>
        name === 'then'
          ? undefined
          : async (userId: string) => {
              record(`progress.${String(name)}`, [userId]);
              const f = full(userId);
              const empty = { completed: 0, required: 0 };
              return {
                version: { label: 'v1' },
                completion: {
                  core: {
                    ...f,
                    lessons: f,
                    assignments: empty,
                    quizzes: empty,
                  },
                  full: {
                    ...f,
                    lessons: f,
                    assignments: empty,
                    quizzes: empty,
                  },
                },
              };
            },
    },
  );
  const app = createApp(
    loose({
      auth,
      certificates,
      progress,
      ...(codes && { generateVerificationCode: codes }),
      logStream: { write: (line: string) => void log.push(line) },
    }),
  );
  return {
    app,
    calls,
    rows,
    count: (name: string) => calls.filter((c) => c.name === name).length,
  };
}
const activeRow = (name = 'Eslam Bahaa', code = sample): Row => ({
  verificationCode: code,
  printedName: name,
  status: 'active',
  issuedAt,
  revokedAt: null,
});

before(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: 'ES256' };
  auth = { issuer, keys: createLocalJWKSet({ keys: [jwk] }) };
});

// --- AC10: the code generator -------------------------------------------------

test('AC10: generateVerificationCode gives 1000 distinct canonical codes and takes no input', async () => {
  const { generateVerificationCode } = await certificatesModule();
  assert.equal(typeof generateVerificationCode, 'function');
  const generate = generateVerificationCode as () => string;
  assert.equal(generate.length, 0, 'takes no user input');
  const seen = new Set<string>();
  for (let n = 0; n < 1000; n++) {
    const code = generate();
    assert.match(code, canonical);
    seen.add(code);
  }
  assert.equal(seen.size, 1000);
});

test('AC10: codes come from 20 bytes of node:crypto randomBytes', () => {
  const src = readFileSync(
    new URL('./certificates.ts', import.meta.url),
    'utf8',
  );
  assert.match(src, /from 'node:crypto'/);
  // #128 (36c) moves the encoder into crockfordRandom(byteCount); the
  // verification code still takes 20 bytes.
  assert.match(src, /randomBytes\(20\)|crockfordRandom\(20\)/);
  assert.doesNotMatch(src, /Math\.random/);
});

// --- GET /certificates/me -----------------------------------------------------

test('/me: 401 without a token, 503 without a store', async () => {
  const { app } = stubApp();
  const unconfigured = createApp(
    loose({ auth, certificates: null, logStream: { write: () => undefined } }),
  );
  try {
    problem(
      await call(app, 'GET', '/certificates/me', null),
      401,
      'unauthorized',
    );
    problem(
      await call(unconfigured, 'GET', '/certificates/me', learner()),
      503,
      'service_unavailable',
    );
    problem(
      await call(unconfigured, 'POST', '/certificates', learner(), {
        printedName: 'Eslam Bahaa',
      }),
      503,
      'service_unavailable',
    );
  } finally {
    await app.close();
    await unconfigured.close();
  }
});

test('/me: below 100% is locked with the unrounded Full Track percent', async () => {
  const percent = 200 / 3;
  const { app } = stubApp({
    full: () => ({ completed: 2, required: 3, percent }),
  });
  try {
    const res = await call(app, 'GET', '/certificates/me', learner());
    assert.equal(res.statusCode, 200, res.body);
    assert.deepEqual(res.json(), {
      state: 'locked',
      fullTrackPercent: percent,
    });
  } finally {
    await app.close();
  }
  const empty = stubApp({
    full: () => ({ completed: 0, required: 0, percent: null }),
  });
  try {
    const res = await call(empty.app, 'GET', '/certificates/me', learner());
    assert.deepEqual(res.json(), { state: 'locked', fullTrackPercent: null });
  } finally {
    await empty.app.close();
  }
});

test('AC13: /me at 100% is eligible with suggestedName null, never a token name or email', async () => {
  const { app } = stubApp();
  try {
    const res = await call(app, 'GET', '/certificates/me', learner());
    assert.equal(res.statusCode, 200, res.body);
    assert.deepEqual(res.json(), { state: 'eligible', suggestedName: null });
    assert.equal(res.body.includes(providerName), false);
    assert.equal(res.body.includes(email), false);
  } finally {
    await app.close();
  }
});

test('/me: eligibility compares counts, not a floating percent', async () => {
  const { app } = stubApp({
    full: (id) =>
      id === odd
        ? { completed: 9, required: 10, percent: 100 }
        : { completed: 7, required: 7, percent: 99.99999999999999 },
  });
  const odd = learner();
  try {
    assert.equal(
      (await call(app, 'GET', '/certificates/me', learner())).json().state,
      'eligible',
    );
    assert.equal(
      (await call(app, 'GET', '/certificates/me', odd)).json().state,
      'locked',
    );
  } finally {
    await app.close();
  }
});

test('/me: with a certificate the state is issued with ISO dates and the code', async () => {
  const me = learner();
  const { app, calls } = stubApp({
    rows: new Map([[me, activeRow()]]),
    full: () => ({ completed: 1, required: 3, percent: 33.3 }),
  });
  try {
    const res = await call(
      app,
      'GET',
      `/certificates/me?userId=${randomUUID()}&user_id=${randomUUID()}`,
      me,
    );
    assert.equal(res.statusCode, 200, res.body);
    assert.deepEqual(res.json(), {
      state: 'issued',
      certificate: {
        verificationCode: sample,
        printedName: 'Eslam Bahaa',
        status: 'active',
        issuedAt: issuedAt.toISOString(),
        revokedAt: null,
      },
      // #128 (36c): an issued body always carries the share link state.
      share: { enabled: false },
    });
    // The store is read for the token's learner only.
    for (const c of calls) assert.deepEqual(c.args, [me], c.name);
  } finally {
    await app.close();
  }
});

test('/me: a revoked certificate is issued with status revoked and its date', async () => {
  const me = learner();
  const { app } = stubApp({
    rows: new Map([[me, { ...activeRow(), status: 'revoked', revokedAt }]]),
  });
  try {
    const body = (await call(app, 'GET', '/certificates/me', me)).json();
    assert.equal(body.state, 'issued');
    assert.equal(body.certificate.status, 'revoked');
    assert.equal(body.certificate.revokedAt, revokedAt.toISOString());
  } finally {
    await app.close();
  }
});

test('/me: a store failure is 500 internal_error', async () => {
  const broken = createApp(
    loose({
      auth,
      certificates: {
        get: async () => {
          throw new Error('boom');
        },
      },
      progress: createProgressStoreStub(),
      logStream: { write: () => undefined },
    }),
  );
  try {
    problem(
      await call(broken, 'GET', '/certificates/me', learner()),
      500,
      'internal_error',
    );
  } finally {
    await broken.close();
  }
});
function createProgressStoreStub() {
  return {
    get: async () => ({
      completion: {
        core: null,
        full: { completed: 1, required: 1, percent: 100 },
      },
    }),
  };
}

// --- POST /certificates ---------------------------------------------------------

test('POST: 401 without a token', async () => {
  const { app, calls } = stubApp();
  try {
    problem(
      await call(app, 'POST', '/certificates', null, {
        printedName: 'Eslam Bahaa',
      }),
      401,
      'unauthorized',
    );
    assert.equal(calls.length, 0);
  } finally {
    await app.close();
  }
});

test('AC6/AC13: POST at 100% issues with the body name (normalised), never the token name', async () => {
  const me = learner();
  const { app, calls } = stubApp();
  try {
    const res = await call(app, 'POST', '/certificates', me, {
      printedName: '  Eslam   Bahaa ',
    });
    assert.equal(res.statusCode, 201, res.body);
    const issued = calls.filter((c) => c.name === 'issue');
    assert.equal(issued.length, 1);
    const [userId, code, name] = issued[0].args as string[];
    assert.equal(userId, me);
    assert.match(code, canonical);
    assert.equal(name, 'Eslam Bahaa');
    assert.deepEqual(res.json(), {
      certificate: {
        verificationCode: code,
        printedName: 'Eslam Bahaa',
        status: 'active',
        issuedAt: issuedAt.toISOString(),
        revokedAt: null,
      },
    });
    assert.equal(res.body.includes(providerName), false);
  } finally {
    await app.close();
  }
});

test('POST: Arabic and mixed names are issued as typed', async () => {
  const { app, calls } = stubApp();
  try {
    for (const name of ['إسلام بهاء', 'Eslam إسلام']) {
      const res = await call(app, 'POST', '/certificates', learner(), {
        printedName: name,
      });
      assert.equal(res.statusCode, 201, res.body);
      assert.equal(res.json().certificate.printedName, name);
    }
    assert.equal(calls.filter((c) => c.name === 'issue').length, 2);
  } finally {
    await app.close();
  }
});

test('AC12: POST rejects bad JSON, unknown keys and invalid names with 400 and no store call', async () => {
  const { app, calls } = stubApp();
  const me = learner();
  try {
    const cases: (object | string)[] = [
      '{"printedName": ',
      {},
      { printedName: 'A' },
      { printedName: 'Eslam 2' },
      { printedName: 'eslam@example.test' },
      { printedName: 'Eslam 😀' },
      { printedName: '\u202eEslam Bahaa' },
      { printedName: 'x'.repeat(81) },
      { printedName: 42 },
      { printedName: 'Eslam Bahaa', userId: randomUUID() },
      { printedName: 'Eslam Bahaa', verificationCode: sample },
    ];
    for (const body of cases) {
      const res = await call(app, 'POST', '/certificates', me, body);
      problem(res, 400, 'invalid_request');
      // details hold paths and issue codes only, never the value.
      if (typeof body === 'object' && 'printedName' in body)
        assert.equal(
          res.body.includes(
            String((body as { printedName: unknown }).printedName),
          ),
          false,
          JSON.stringify(body),
        );
    }
    assert.equal(calls.filter((c) => c.name === 'issue').length, 0);
  } finally {
    await app.close();
  }
});

test('AC4: below 100% POST is 403 not_eligible with no issue call', async () => {
  for (const full of [
    { completed: 9, required: 10, percent: 90 },
    { completed: 0, required: 0, percent: null },
    { completed: 9, required: 10, percent: 100 },
  ]) {
    const { app, calls } = stubApp({ full: () => full });
    try {
      problem(
        await call(app, 'POST', '/certificates', learner(), {
          printedName: 'Eslam Bahaa',
        }),
        403,
        'not_eligible',
      );
      assert.equal(
        calls.filter((c) => c.name === 'issue').length,
        0,
        JSON.stringify(full),
      );
    } finally {
      await app.close();
    }
  }
});

test('AC4: when the database re-check refuses, POST is 403 not_eligible', async () => {
  const { app } = stubApp({
    issue: async () => {
      throw fail('not_eligible');
    },
  });
  try {
    problem(
      await call(app, 'POST', '/certificates', learner(), {
        printedName: 'Eslam Bahaa',
      }),
      403,
      'not_eligible',
    );
  } finally {
    await app.close();
  }
});

test('AC7: POST with an existing certificate is 200 with the stored name and no issue call', async () => {
  const me = learner();
  const { app, count } = stubApp({ rows: new Map([[me, activeRow()]]) });
  try {
    const res = await call(app, 'POST', '/certificates', me, {
      printedName: 'Another Name',
    });
    assert.equal(res.statusCode, 200, res.body);
    assert.equal(res.json().certificate.printedName, 'Eslam Bahaa');
    assert.equal(res.json().certificate.verificationCode, sample);
    assert.equal(count('issue'), 0);
  } finally {
    await app.close();
  }
});

test('AC7: when the database returns created false (a concurrent issue won), POST is 200', async () => {
  const { app } = stubApp({
    issue: async () => ({ ...activeRow('First Caller'), created: false }),
  });
  try {
    const res = await call(app, 'POST', '/certificates', learner(), {
      printedName: 'Second Caller',
    });
    assert.equal(res.statusCode, 200, res.body);
    assert.equal(res.json().certificate.printedName, 'First Caller');
  } finally {
    await app.close();
  }
});

test('AC8: a certificate stays issued after progress drops below 100%', async () => {
  const me = learner();
  const { app, count } = stubApp({
    rows: new Map([[me, activeRow()]]),
    full: () => ({ completed: 1, required: 10, percent: 10 }),
  });
  try {
    assert.equal(
      (await call(app, 'GET', '/certificates/me', me)).json().state,
      'issued',
    );
    const res = await call(app, 'POST', '/certificates', me, {
      printedName: 'Eslam Bahaa',
    });
    assert.equal(res.statusCode, 200, res.body);
    assert.equal(count('issue'), 0);
  } finally {
    await app.close();
  }
});

test('POST ignores an Idempotency-Key header', async () => {
  const { app } = stubApp();
  try {
    const res = await call(
      app,
      'POST',
      '/certificates',
      learner(),
      { printedName: 'Eslam Bahaa' },
      { 'idempotency-key': randomUUID() },
    );
    assert.equal(res.statusCode, 201, res.body);
  } finally {
    await app.close();
  }
});

test('AC11: a code collision is retried once with a new code', async () => {
  const codes = [sample, otherSample, thirdSample];
  let conflicts = 1;
  const { app, calls } = stubApp({
    codes: () => codes.shift() ?? thirdSample,
    issue: async (_user, code, name) => {
      if (conflicts-- > 0) throw fail('code_conflict');
      return { ...activeRow(name, code), created: true };
    },
  });
  try {
    const res = await call(app, 'POST', '/certificates', learner(), {
      printedName: 'Eslam Bahaa',
    });
    assert.equal(res.statusCode, 201, res.body);
    const used = calls.filter((c) => c.name === 'issue').map((c) => c.args[1]);
    assert.deepEqual(used, [sample, otherSample]);
    assert.equal(res.json().certificate.verificationCode, otherSample);
  } finally {
    await app.close();
  }
});

test('AC11: a second collision is 500 internal_error and nothing is issued', async () => {
  const codes = [sample, otherSample, thirdSample];
  const { app, calls } = stubApp({
    codes: () => codes.shift() ?? thirdSample,
    issue: async () => {
      throw fail('code_conflict');
    },
  });
  try {
    problem(
      await call(app, 'POST', '/certificates', learner(), {
        printedName: 'Eslam Bahaa',
      }),
      500,
      'internal_error',
    );
    assert.equal(calls.filter((c) => c.name === 'issue').length, 2);
  } finally {
    await app.close();
  }
});

// --- AC17: issue rate limit ----------------------------------------------------

test('AC17: the limits are 10 issue requests per learner and 120 verifications per window', async () => {
  const module = await certificatesModule().catch(() => ({}));
  const value = (name: string) =>
    (limits as Record<string, unknown>)[name] ??
    (module as Record<string, unknown>)[name];
  assert.equal(value('CERTIFICATE_WRITES_PER_WINDOW'), 10);
  assert.equal(value('CERTIFICATE_VERIFICATIONS_PER_WINDOW'), 120);
});

test('AC17: the 11th POST in a window is 429 rate_limited with Retry-After and no store call', async () => {
  const me = learner();
  const { app, calls } = stubApp({
    full: () => ({ completed: 1, required: 2, percent: 50 }),
  });
  try {
    for (let n = 0; n < 10; n++) {
      const res = await call(app, 'POST', '/certificates', me, {
        printedName: n % 2 ? 'Eslam Bahaa' : 'A',
      });
      assert.ok([400, 403].includes(res.statusCode), `${n}: ${res.body}`);
    }
    const before = calls.length;
    for (const body of [{ printedName: 'Eslam Bahaa' }, { printedName: 'A' }]) {
      const res = await call(app, 'POST', '/certificates', me, body);
      problem(res, 429, 'rate_limited');
      assert.ok(Number(res.headers['retry-after']) >= 1);
    }
    assert.equal(
      calls.length,
      before,
      'no store or progress call over the limit',
    );
    // Reads are not limited, and another learner is not affected.
    for (let n = 0; n < 15; n++)
      assert.equal(
        (await call(app, 'GET', '/certificates/me', me)).statusCode,
        200,
      );
    problem(
      await call(app, 'POST', '/certificates', learner(), {
        printedName: 'Eslam Bahaa',
      }),
      403,
      'not_eligible',
    );
  } finally {
    await app.close();
  }
});

// --- GET /certificates/verify/:code --------------------------------------------

const publicHeaders = (res: Res) => {
  assert.match(String(res.headers['cache-control']), /no-store/);
  assert.equal(res.headers['x-robots-tag'], 'noindex, nofollow');
  assert.equal(res.headers['referrer-policy'], 'no-referrer');
};

function verifyApp(log = logs) {
  return stubApp({
    log,
    verify: async (code) =>
      code === sample
        ? { status: 'active', printedName: 'Eslam Bahaa', issuedAt }
        : code === otherSample
          ? { status: 'revoked', revokedAt }
          : null,
  });
}

test('AC14: an active code verifies with no Authorization header: exactly status, name and date', async () => {
  const { app, calls } = verifyApp();
  try {
    const res = await call(app, 'GET', `/certificates/verify/${sample}`, null);
    assert.equal(res.statusCode, 200, res.body);
    assert.deepEqual(res.json(), {
      status: 'active',
      printedName: 'Eslam Bahaa',
      issuedAt: issuedAt.toISOString(),
    });
    publicHeaders(res);
    assert.deepEqual(
      calls.map((c) => c.name),
      ['verify'],
      'no learner store or progress read',
    );
  } finally {
    await app.close();
  }
});

test('AC14: the response is identical for invalid, valid and missing Authorization headers', async () => {
  const { app } = verifyApp();
  try {
    const anonymous = await call(
      app,
      'GET',
      `/certificates/verify/${sample}`,
      null,
    );
    const garbage = await call(
      app,
      'GET',
      `/certificates/verify/${sample}`,
      null,
      undefined,
      { authorization: 'Bearer not.a.token' },
    );
    const signedIn = await call(
      app,
      'GET',
      `/certificates/verify/${sample}`,
      learner(),
    );
    for (const res of [garbage, signedIn]) {
      assert.equal(res.statusCode, 200, res.body);
      assert.equal(res.body, anonymous.body);
      publicHeaders(res);
    }
  } finally {
    await app.close();
  }
});

test('AC14: a revoked code verifies with exactly status and revokedAt', async () => {
  const { app } = verifyApp();
  try {
    const res = await call(
      app,
      'GET',
      `/certificates/verify/${otherSample}`,
      null,
    );
    assert.equal(res.statusCode, 200, res.body);
    assert.deepEqual(res.json(), {
      status: 'revoked',
      revokedAt: revokedAt.toISOString(),
    });
    publicHeaders(res);
  } finally {
    await app.close();
  }
});

test('AC10/AC14: the display form and upper case are normalised before the lookup', async () => {
  const { app, calls } = verifyApp();
  try {
    for (const form of [sampleDisplay, sample.toUpperCase()]) {
      const res = await call(
        app,
        'GET',
        `/certificates/verify/${encodeURIComponent(form)}`,
        null,
      );
      assert.equal(res.statusCode, 200, res.body);
      assert.equal(res.json().printedName, 'Eslam Bahaa');
    }
    for (const c of calls.filter((x) => x.name === 'verify'))
      assert.deepEqual(c.args, [sample]);
  } finally {
    await app.close();
  }
});

test('AC15: unknown, malformed and wrong-length codes are one identical 404', async () => {
  const { app } = verifyApp();
  try {
    const responses = [];
    for (const code of [
      thirdSample,
      'not-a-code',
      sample.slice(1),
      `${sample}0`,
      `u${sample.slice(1)}`,
      'x'.repeat(65),
      '%E2%80%AE',
    ]) {
      const res = await call(app, 'GET', `/certificates/verify/${code}`, null);
      problem(res, 404, 'certificate_not_found');
      publicHeaders(res);
      responses.push(withoutRequestId(res));
    }
    for (const res of responses) assert.deepEqual(res, responses[0]);
  } finally {
    await app.close();
  }
});

test('verify: 503 without a store and 500 when the store fails', async () => {
  const unconfigured = createApp(
    loose({ auth, certificates: null, logStream: { write: () => undefined } }),
  );
  const { app } = stubApp({
    verify: async () => {
      throw new Error('boom');
    },
  });
  try {
    const off = await call(
      unconfigured,
      'GET',
      `/certificates/verify/${sample}`,
      null,
    );
    problem(off, 503, 'service_unavailable');
    publicHeaders(off);
    const broken = await call(
      app,
      'GET',
      `/certificates/verify/${sample}`,
      null,
    );
    problem(broken, 500, 'internal_error');
    publicHeaders(broken);
  } finally {
    await unconfigured.close();
    await app.close();
  }
});

test('verify: other /v1 routes still require a token', async () => {
  const { app } = verifyApp();
  try {
    problem(
      await call(app, 'GET', '/certificates/me', null),
      401,
      'unauthorized',
    );
    problem(await call(app, 'GET', '/progress', null), 401, 'unauthorized');
  } finally {
    await app.close();
  }
});

// --- AC18: nothing leaks into responses or logs ---------------------------------

test('AC18: logs carry the verify path masked to 4 characters and never the full code', async () => {
  const lines: string[] = [];
  const { app } = verifyApp(lines);
  try {
    await call(app, 'GET', `/certificates/verify/${sample}`, null);
    await call(app, 'GET', `/certificates/verify/${sampleDisplay}`, null);
    await call(app, 'GET', `/certificates/verify/${thirdSample}?x=1`, null);
  } finally {
    await app.close();
  }
  const text = lines.join('\n');
  assert.ok(lines.length > 0);
  assert.ok(text.includes('/v1/certificates/verify/0123'), 'masked path');
  for (const secret of [sample, sampleDisplay, thirdSample, 'Eslam Bahaa'])
    assert.equal(text.includes(secret), false, secret);
});

test('AC15/AC18: verify URLs the route does not match give the same 404 and headers, and no log line has the code', async () => {
  const lines: string[] = [];
  const { app, calls } = verifyApp(lines);
  const long = `${sample}${'a'.repeat(118)}`;
  try {
    const unknown = withoutRequestId(
      await call(app, 'GET', `/certificates/verify/${thirdSample}`, null),
    );
    const urls = [
      `/v1/certificates/verify/${sample}/`,
      `//v1/certificates/verify/${sample}`,
      `/v1//certificates//verify/${sample}`,
      `/v1/CERTIFICATES/Verify/${sample}`,
      `/v1/certificates/verify/${sample}/extra`,
      `/v1/certificates/verify/${long}`,
      `/v1/certificates/verify/${sample}%E0%A4%A`,
      `/v1/certificates/verify;${sample}`,
      `/v1/certificates/verify%3B${sample}`,
      `/v1/certificates/verifyX${sample}`,
    ];
    for (const url of urls) {
      const res = await app.inject({ method: 'GET', url });
      bodies.push(res.body);
      problem(res, 404, 'certificate_not_found');
      publicHeaders(res);
      assert.deepEqual(withoutRequestId(res), unknown, url);
      assert.equal(res.body.includes(sample), false, url);
    }
    // The router decodes an escaped path, so this one matches; its log
    // line is still masked.
    const escaped = await app.inject({
      method: 'GET',
      url: `/v1/certificates/verif%79/${sample}`,
    });
    assert.equal(escaped.statusCode, 200, escaped.body);
    assert.deepEqual(
      calls.filter((c) => c.name === 'verify').map((c) => c.args),
      [[thirdSample], [sample]],
      'only the matched route reaches the store',
    );
  } finally {
    await app.close();
  }
  const text = lines.join('\n');
  assert.ok(lines.length > 0);
  assert.equal(text.includes(sample), false, 'no full code in any log line');
  assert.equal(text.includes(long.slice(0, 8)), false, 'no long code');
  assert.equal(/not found/i.test(text), false, 'no route-not-found line');
});

test('AC18: a long hostile verify path answers fast with the same 404 and is not logged in full', async () => {
  const lines: string[] = [];
  const { app } = verifyApp(lines);
  try {
    const started = performance.now();
    const res = await app.inject({
      method: 'GET',
      url: `/v1/certificates/verify${'/'.repeat(15000)}%0a`,
    });
    const elapsed = performance.now() - started;
    problem(res, 404, 'certificate_not_found');
    assert.ok(elapsed < 250, `answered in ${Math.round(elapsed)} ms`);
  } finally {
    await app.close();
  }
  for (const line of lines)
    assert.ok(line.length < 2000, 'no log line carries the whole path');
  // The helpers alone stay linear on far longer inputs of the same shape.
  for (const tail of ['\n', '\u2028', '\r']) {
    const hostile = `/v1/certificates/verify${'/'.repeat(200000)}${tail}`;
    const started = performance.now();
    assert.equal(isCertificateVerifyPath(hostile), true);
    assert.equal(maskCertificatePath(hostile), '/v1/certificates/verify');
    const repeated = '/v1/certificates//verify'.repeat(20000);
    assert.equal(isCertificateVerifyPath(repeated), true);
    assert.ok(maskCertificatePath(repeated).length < 600);
    assert.ok(maskCertificatePath(`/x${'/'.repeat(200000)}`).length < 600);
    assert.ok(performance.now() - started < 100, JSON.stringify(tail));
  }
  assert.equal(
    maskCertificatePath(`/v1/certificates/verify;${sample}`),
    `/v1/certificates/verify/${sample.slice(0, 4)}…`,
  );
});

test('AC18: other unmatched and over-long paths answer in the problem shape without echoing the URL', async () => {
  const lines: string[] = [];
  const { app } = verifyApp(lines);
  try {
    const missing = await app.inject({
      method: 'GET',
      url: `/v1/nowhere/${sample}`,
    });
    problem(missing, 404, 'not_found');
    assert.equal(missing.body.includes(sample), false);
    const tooLong = await app.inject({
      method: 'GET',
      url: `/v1/lessons/${sample.repeat(5)}`,
    });
    problem(tooLong, 414, 'uri_too_long');
    assert.equal(tooLong.body.includes(sample), false);
  } finally {
    await app.close();
  }
  assert.equal(/not found/i.test(lines.join('\n')), false);
});

test('AC18: no response or log line carries a user id, certificate id, email, provider name, XP or grade', async () => {
  const leakyLogs: string[] = [];
  const me = learner();
  const ok = stubApp();
  const leaky = createApp(
    loose({
      auth,
      certificates: new Proxy(
        {},
        {
          get: (_target, name) =>
            name === 'then'
              ? undefined
              : async (...args: unknown[]) => {
                  throw new Error(
                    `database said ${args.join(' ')} ${email} ${providerName}`,
                  );
                },
        },
      ),
      progress: createProgressStoreStub(),
      logStream: { write: (line: string) => void leakyLogs.push(line) },
    }),
  );
  const responses: Res[] = [];
  try {
    for (const target of [ok.app, leaky]) {
      responses.push(await call(target, 'GET', '/certificates/me', me));
      responses.push(
        await call(target, 'POST', '/certificates', me, {
          printedName: 'Eslam Bahaa',
        }),
      );
      responses.push(await call(target, 'GET', '/certificates/me', me));
      responses.push(
        await call(target, 'GET', `/certificates/verify/${sample}`, me),
      );
    }
  } finally {
    await ok.app.close();
    await leaky.close();
  }
  for (const res of responses) {
    const keys = keysOf(res.json()).filter((k) => k !== 'requestId');
    for (const key of keys)
      assert.doesNotMatch(
        key,
        /^id$|user|email|provider|xp|grade|certificateId/i,
        key,
      );
  }
  const text = [...bodies, ...logs, ...leakyLogs].join('\n');
  assert.ok(leakyLogs.length > 0);
  for (const id of learnerIds)
    assert.equal(text.includes(id), false, 'user id leaked');
  assert.equal(text.includes(email), false, 'email leaked');
  assert.equal(text.includes(providerName), false, 'provider name leaked');
  // The issued code reaches only its owner's /me and issue responses.
  const issuedCode = ok.rows.get(me)?.verificationCode;
  assert.ok(issuedCode);
  assert.equal([...logs, ...leakyLogs].join('\n').includes(issuedCode), false);
  assert.equal(
    [...logs, ...leakyLogs].join('\n').includes('Eslam Bahaa'),
    false,
    'printed name in a log line',
  );
});

// --- End to end with the real store ---------------------------------------------

test('real store: issue at 100%, read it back, verify it publicly, issue again', async () => {
  const create = (databasePackage as Record<string, unknown>)
    .createCertificateStore as ((db: unknown) => unknown) | undefined;
  assert.equal(typeof create, 'function', 'createCertificateStore exported');
  const database = await createTestDatabase();
  const sql = (text: string, params: unknown[] = []) =>
    database.client.query<Record<string, unknown>>(text, params);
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
  const lesson = await id(
    `insert into public.content_items
      (stage_version_id, content_version_id, item_key, kind, position, title_en)
      values ($1, $2, 'l1', 'lesson', 1, 'l1') returning id`,
    [stage, version],
  );
  await sql(
    "update public.content_versions set status = 'published' where id = $1",
    [version],
  );
  const { userA, userB } = database;
  learnerIds.push(userA, userB);
  await sql(
    `insert into public.lesson_progress (user_id, content_version_id, content_item_id,
      stage_version_id, evidence_source, verification_status)
      values ($1, $2, $3, $4, 'self_report', 'unverified')`,
    [userA, version, lesson, stage],
  );
  await database.client.exec('set session authorization elzero_api');
  const app = createApp(
    loose({
      auth,
      certificates: create!(database.db),
      progress: createProgressStore(database.db),
      logStream: { write: (line: string) => void logs.push(line) },
    }),
  );
  try {
    assert.equal(
      (await call(app, 'GET', '/certificates/me', userA)).json().state,
      'eligible',
    );
    assert.equal(
      (await call(app, 'GET', '/certificates/me', userB)).json().state,
      'locked',
    );
    problem(
      await call(app, 'POST', '/certificates', userB, {
        printedName: 'Learner Bravo',
      }),
      403,
      'not_eligible',
    );
    const created = await call(app, 'POST', '/certificates', userA, {
      printedName: 'إسلام بهاء',
    });
    assert.equal(created.statusCode, 201, created.body);
    const code = created.json().certificate.verificationCode as string;
    assert.match(code, canonical);
    const me = (await call(app, 'GET', '/certificates/me', userA)).json();
    assert.equal(me.state, 'issued');
    assert.equal(me.certificate.verificationCode, code);
    const again = await call(app, 'POST', '/certificates', userA, {
      printedName: 'Another Name',
    });
    assert.equal(again.statusCode, 200, again.body);
    assert.equal(again.json().certificate.printedName, 'إسلام بهاء');
    const verified = await call(
      app,
      'GET',
      `/certificates/verify/${code}`,
      null,
    );
    assert.equal(verified.statusCode, 200, verified.body);
    assert.deepEqual(Object.keys(verified.json()).sort(), [
      'issuedAt',
      'printedName',
      'status',
    ]);
    assert.equal(verified.json().printedName, 'إسلام بهاء');
    assert.equal(verified.body.includes(code), false);
    // userB never sees userA's certificate.
    assert.equal(
      (await call(app, 'GET', '/certificates/me', userB)).json().state,
      'locked',
    );
    await database.client.exec('set session authorization postgres');
    assert.equal(
      Number(
        (await sql('select count(*)::int n from public.certificates')).rows[0]
          .n,
      ),
      1,
    );
    await sql('delete from auth.users where id = $1', [userA]);
    await database.client.exec('set session authorization elzero_api');
    problem(
      await call(app, 'GET', `/certificates/verify/${code}`, null),
      404,
      'certificate_not_found',
    );
  } finally {
    await app.close();
    await database.close();
  }
});
