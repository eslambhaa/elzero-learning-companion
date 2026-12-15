import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { before, test } from 'node:test';
import * as databasePackage from '@elzero/database';
import { createProgressStore } from '@elzero/database';
import { createTestDatabase } from '@elzero/database/testing';
import * as shared from '@elzero/shared';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
} from 'jose';
import { createApp, type AppOptions } from './app.js';
import { maskCertificatePath } from './certificates.js';

// #128 (36c) AC12, AC14-AC18, AC20: the share link routes in
// apps/api/src/certificates.ts. Spec: .abdy/jobs/128/spec.md §6.
// Contract (beyond the spec): createApp takes an optional
// `generateShareCode: () => string` used instead of the CSPRNG generator, so
// a collision can be injected (as `generateVerificationCode` in 36a).
// apps/api/src/certificates.ts exports generateShareCode() and
// CERTIFICATE_SHARE_WRITES_PER_WINDOW / CERTIFICATE_SHARE_VIEWS_PER_WINDOW.
// The certificate store gains setShare(userId, enabled, code | null) ->
// { shareCode, sharedAt } | null and viewShared(code) (the verify shapes or
// null); get() returns `share: { shareCode, sharedAt } | null`. Store
// failures are errors with `code` 'not_found' | 'revoked' | 'invalid' |
// 'code_conflict'. The 120-per-minute shared-view limit is in
// certificate-share-view-limit.test.ts (its own process).
const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
const email = 'learner.private@example.test';
const providerName = 'Mona Provider';
let privateKey: CryptoKey;
let auth: AppOptions['auth'];
const logs: string[] = [];
const bodies: { url: string; body: string }[] = [];
const learnerIds: string[] = [];

type Method = 'GET' | 'PUT' | 'POST';
type App = ReturnType<typeof createApp>;
type Res = Awaited<ReturnType<App['inject']>>;

// Sample codes. Share codes: 24 canonical characters; verification codes: 32.
const sample = '0123456789abcdefghjkmnpq';
const otherSample = 'rstvwxyz0123456789abcdef';
const thirdSample = 'zyxwvtsrqpnmkjhgfedcba98';
const fourthSample = 'ghjkmnpqrstvwxyz01234567';
const verification = '0123456789abcdefghjkmnpqrstvwxyz';
const shareCanonical = /^[0-9a-hjkmnp-tv-z]{24}$/;
const verifyCanonical = /^[0-9a-hjkmnp-tv-z]{32}$/;
const issuedAt = new Date('2026-12-10T09:30:00.000Z');
const revokedAt = new Date('2026-12-11T10:00:00.000Z');
const sharedAt = new Date('2026-12-15T08:00:00.000Z');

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
  bodies.push({ url, body: `${res.body}\n${JSON.stringify(res.headers)}` });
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
const publicHeaders = (res: Res) => {
  assert.match(String(res.headers['cache-control']), /no-store/);
  assert.equal(res.headers['x-robots-tag'], 'noindex, nofollow');
  assert.equal(res.headers['referrer-policy'], 'no-referrer');
};

// --- Stubs ------------------------------------------------------------------

type Row = {
  verificationCode: string;
  printedName: string;
  status: 'active' | 'revoked';
  issuedAt: Date;
  revokedAt: Date | null;
};
type Link = { shareCode: string; sharedAt: Date };
const fail = (code: string) => {
  const Failure = (databasePackage as Record<string, unknown>)
    .CertificateError as (new (code: string) => Error) | undefined;
  return Failure ? new Failure(code) : Object.assign(new Error(code), { code });
};
const activeRow = (name = 'Eslam Bahaa'): Row => ({
  verificationCode: verification,
  printedName: name,
  status: 'active',
  issuedAt,
  revokedAt: null,
});

// A stub store that behaves like certificates_private.set_share/view_shared.
function stubApp({
  rows = new Map<string, Row>(),
  links = new Map<string, Link>(),
  setShare,
  codes,
  log = logs,
}: {
  rows?: Map<string, Row>;
  links?: Map<string, Link>;
  setShare?: (
    userId: string,
    enabled: boolean,
    code: string | null,
  ) => Promise<Link | null>;
  codes?: () => string;
  log?: string[];
} = {}) {
  const calls: { name: string; args: unknown[] }[] = [];
  const record = (name: string, args: unknown[]) => calls.push({ name, args });
  const certificates = {
    async get(userId: string) {
      record('get', [userId]);
      const row = rows.get(userId);
      return row ? { ...row, share: links.get(userId) ?? null } : null;
    },
    async issue() {
      record('issue', []);
      throw new Error('not used');
    },
    async verify(code: string) {
      record('verify', [code]);
      for (const row of rows.values())
        if (row.verificationCode === code)
          return row.status === 'active'
            ? {
                status: 'active',
                printedName: row.printedName,
                issuedAt: row.issuedAt,
              }
            : { status: 'revoked', revokedAt: row.revokedAt };
      return null;
    },
    async setShare(userId: string, enabled: boolean, code: string | null) {
      record('setShare', [userId, enabled, code]);
      if (setShare) return setShare(userId, enabled, code);
      const row = rows.get(userId);
      if (!row) throw fail('not_found');
      if (!enabled) {
        links.delete(userId);
        return null;
      }
      const existing = links.get(userId);
      if (existing) return existing;
      if (row.status === 'revoked') throw fail('revoked');
      if (typeof code !== 'string' || !shareCanonical.test(code))
        throw fail('invalid');
      for (const link of links.values())
        if (link.shareCode === code) throw fail('code_conflict');
      const link = { shareCode: code, sharedAt };
      links.set(userId, link);
      return link;
    },
    async viewShared(code: string) {
      record('viewShared', [code]);
      for (const [userId, link] of links)
        if (link.shareCode === code) {
          const row = rows.get(userId)!;
          return row.status === 'active'
            ? {
                status: 'active',
                printedName: row.printedName,
                issuedAt: row.issuedAt,
              }
            : { status: 'revoked', revokedAt: row.revokedAt };
        }
      return null;
    },
  };
  const progress = {
    completion: async (userId: string) => {
      record('progress.completion', [userId]);
      const f = { completed: 1, required: 1, percent: 100 };
      return { completion: { core: f, full: f } };
    },
    get: async (userId: string) => {
      record('progress.get', [userId]);
      const f = { completed: 1, required: 1, percent: 100 };
      return { completion: { core: f, full: f } };
    },
  };
  const app = createApp(
    loose({
      auth,
      certificates,
      progress,
      ...(codes && { generateShareCode: codes }),
      logStream: { write: (line: string) => void log.push(line) },
    }),
  );
  return {
    app,
    calls,
    rows,
    links,
    count: (name: string) => calls.filter((c) => c.name === name).length,
  };
}
const put = (app: App, sub: string | null, payload?: object | string) =>
  call(app, 'PUT', '/certificates/me/share', sub, payload);

before(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: 'ES256' };
  auth = { issuer, keys: createLocalJWKSet({ keys: [jwk] }) };
});

// --- AC12: the share code generator -----------------------------------------

test('AC12: generateShareCode gives 1000 distinct 24-character canonical codes and takes no input', async () => {
  const { generateShareCode, generateVerificationCode } =
    await certificatesModule();
  assert.equal(typeof generateShareCode, 'function', 'generateShareCode');
  const generate = generateShareCode as () => string;
  assert.equal(generate.length, 0, 'takes no user input');
  const normalize = (shared as Record<string, unknown>).normalizeShareCode as
    ((input: string) => string | null) | undefined;
  const pattern = (shared as Record<string, unknown>).shareCodePattern as
    RegExp | undefined;
  const seen = new Set<string>();
  for (let n = 0; n < 1000; n++) {
    const code = generate();
    assert.match(code, shareCanonical);
    if (pattern) assert.match(code, pattern);
    if (normalize) assert.equal(normalize(code), code);
    seen.add(code);
  }
  assert.equal(seen.size, 1000);
  // The verification code generator is unchanged: 32 characters.
  const verify = generateVerificationCode as () => string;
  for (let n = 0; n < 50; n++) assert.match(verify(), verifyCanonical);
});

test('AC12: both generators share one CSPRNG helper: 15 bytes for share codes, 20 for verification codes', () => {
  const src = readFileSync(
    new URL('./certificates.ts', import.meta.url),
    'utf8',
  );
  assert.match(src, /from 'node:crypto'/);
  assert.match(src, /function crockfordRandom\(\s*byteCount\b/);
  assert.match(src, /randomBytes\(byteCount\)/);
  assert.match(
    src,
    /export function generateShareCode\(\)[^{]*\{\s*return crockfordRandom\(15\);/,
  );
  assert.match(
    src,
    /export function generateVerificationCode\(\)[^{]*\{\s*return crockfordRandom\(20\);/,
  );
  assert.doesNotMatch(src, /Math\.random/);
});

test('AC17/AC19: the share limits are 10 writes per learner and 120 shared views per window', async () => {
  const module = await certificatesModule();
  assert.equal(module.CERTIFICATE_SHARE_WRITES_PER_WINDOW, 10);
  assert.equal(module.CERTIFICATE_SHARE_VIEWS_PER_WINDOW, 120);
  // The 36a limits stay.
  assert.equal(module.CERTIFICATE_WRITES_PER_WINDOW, 10);
  assert.equal(module.CERTIFICATE_VERIFICATIONS_PER_WINDOW, 120);
});

// --- AC14: GET /certificates/me -----------------------------------------------

test('AC14: /me for an issued learner always includes share, { enabled: false } by default', async () => {
  const me = learner();
  const { app } = stubApp({ rows: new Map([[me, activeRow()]]) });
  try {
    const res = await call(app, 'GET', '/certificates/me', me);
    assert.equal(res.statusCode, 200, res.body);
    assert.deepEqual(res.json(), {
      state: 'issued',
      certificate: {
        verificationCode: verification,
        printedName: 'Eslam Bahaa',
        status: 'active',
        issuedAt: issuedAt.toISOString(),
        revokedAt: null,
      },
      share: { enabled: false },
    });
  } finally {
    await app.close();
  }
});

test('AC14: /me with the link on gives { enabled: true, shareCode, sharedAt }; a revoked certificate keeps its link', async () => {
  const me = learner();
  const gone = learner();
  const { app } = stubApp({
    rows: new Map([
      [me, activeRow()],
      [gone, { ...activeRow(), status: 'revoked', revokedAt }],
    ]),
    links: new Map([
      [me, { shareCode: sample, sharedAt }],
      [gone, { shareCode: otherSample, sharedAt }],
    ]),
  });
  try {
    const body = (await call(app, 'GET', '/certificates/me', me)).json();
    assert.deepEqual(body.share, {
      enabled: true,
      shareCode: sample,
      sharedAt: sharedAt.toISOString(),
    });
    const strict = (shared as Record<string, unknown>)
      .certificateMeResponseSchema as {
      safeParse(v: unknown): { success: boolean };
    };
    assert.equal(strict.safeParse(body).success, true, 'strict parse');
    const revoked = (await call(app, 'GET', '/certificates/me', gone)).json();
    assert.equal(revoked.certificate.status, 'revoked');
    assert.deepEqual(revoked.share, {
      enabled: true,
      shareCode: otherSample,
      sharedAt: sharedAt.toISOString(),
    });
  } finally {
    await app.close();
  }
});

test('AC14: locked and eligible /me bodies are unchanged and carry no share', async () => {
  const me = learner();
  const eligible = stubApp();
  const locked = createApp(
    loose({
      auth,
      certificates: {
        get: async () => null,
        setShare: async () => null,
        viewShared: async () => null,
      },
      progress: {
        completion: async () => ({
          completion: { full: { completed: 1, required: 2, percent: 50 } },
        }),
      },
      logStream: { write: () => undefined },
    }),
  );
  try {
    assert.deepEqual(
      (await call(eligible.app, 'GET', '/certificates/me', me)).json(),
      { state: 'eligible', suggestedName: null },
    );
    assert.deepEqual(
      (await call(locked, 'GET', '/certificates/me', me)).json(),
      {
        state: 'locked',
        fullTrackPercent: 50,
      },
    );
  } finally {
    await eligible.app.close();
    await locked.close();
  }
});

// --- AC15: PUT /certificates/me/share --------------------------------------------

test('AC15: on gives a 24-character code, on again the same code, off { enabled: false }, on again a new code', async () => {
  const me = learner();
  const { app, calls } = stubApp({ rows: new Map([[me, activeRow()]]) });
  try {
    const on = await put(app, me, { enabled: true });
    assert.equal(on.statusCode, 200, on.body);
    const first = on.json();
    assert.deepEqual(Object.keys(first), ['share']);
    assert.equal(first.share.enabled, true);
    assert.match(first.share.shareCode, shareCanonical);
    assert.equal(first.share.sharedAt, sharedAt.toISOString());
    assert.deepEqual(Object.keys(first.share).sort(), [
      'enabled',
      'shareCode',
      'sharedAt',
    ]);
    const again = await put(app, me, { enabled: true });
    assert.equal(again.statusCode, 200, again.body);
    assert.equal(again.json().share.shareCode, first.share.shareCode);
    const off = await put(app, me, { enabled: false });
    assert.equal(off.statusCode, 200, off.body);
    assert.deepEqual(off.json(), { share: { enabled: false } });
    const offAgain = await put(app, me, { enabled: false });
    assert.deepEqual(offAgain.json(), { share: { enabled: false } });
    const renewed = await put(app, me, { enabled: true });
    assert.equal(renewed.statusCode, 200, renewed.body);
    assert.match(renewed.json().share.shareCode, shareCanonical);
    assert.notEqual(renewed.json().share.shareCode, first.share.shareCode);
    // Turning off sends no code; turning on sends a fresh generated one.
    const sets = calls.filter((c) => c.name === 'setShare');
    for (const c of sets) {
      assert.equal(c.args[0], me);
      if (c.args[1] === false) assert.equal(c.args[2], null);
      else assert.match(String(c.args[2]), shareCanonical);
    }
    // Progress is not read.
    assert.equal(
      calls.filter((c) => c.name.startsWith('progress')).length,
      0,
      'no progress read',
    );
  } finally {
    await app.close();
  }
});

test('AC15: the learner is always the token user; a body or query naming another user is refused or ignored', async () => {
  const me = learner();
  const other = learner();
  const { app, calls, links } = stubApp({
    rows: new Map([
      [me, activeRow()],
      [other, activeRow('Learner Bravo')],
    ]),
  });
  try {
    problem(
      await put(app, me, { enabled: true, userId: other }),
      400,
      'invalid_request',
    );
    const res = await call(
      app,
      'PUT',
      `/certificates/me/share?userId=${other}&user_id=${other}`,
      me,
      { enabled: true },
    );
    assert.equal(res.statusCode, 200, res.body);
    for (const c of calls) assert.equal(c.args[0], me, c.name);
    assert.equal(links.has(other), false);
  } finally {
    await app.close();
  }
});

test('AC15: 401 without a token or with a bad one', async () => {
  const { app, calls } = stubApp();
  try {
    problem(await put(app, null, { enabled: true }), 401, 'unauthorized');
    const garbage = await app.inject({
      method: 'PUT',
      url: '/v1/certificates/me/share',
      payload: { enabled: true },
      headers: { authorization: 'Bearer not.a.token' },
    });
    problem(garbage, 401, 'unauthorized');
    assert.equal(calls.length, 0);
  } finally {
    await app.close();
  }
});

test('AC15: 409 certificate_not_issued with no certificate, for on and off', async () => {
  const me = learner();
  const { app } = stubApp();
  try {
    for (const enabled of [true, false]) {
      const res = await put(app, me, { enabled });
      problem(res, 409, 'certificate_not_issued');
      assert.equal(res.json().message, 'No certificate has been issued.');
    }
  } finally {
    await app.close();
  }
});

test('AC15: 409 certificate_revoked when turning on a revoked certificate; an existing link can still be turned off', async () => {
  const me = learner();
  const kept = learner();
  const revoked = { ...activeRow(), status: 'revoked' as const, revokedAt };
  const { app, links } = stubApp({
    rows: new Map([
      [me, revoked],
      [kept, revoked],
    ]),
    links: new Map([[kept, { shareCode: sample, sharedAt }]]),
  });
  try {
    const res = await put(app, me, { enabled: true });
    problem(res, 409, 'certificate_revoked');
    assert.equal(res.json().message, 'A revoked certificate cannot be shared.');
    assert.equal(links.has(me), false);
    // On for a revoked certificate that already has a link returns it.
    const existing = await put(app, kept, { enabled: true });
    assert.equal(existing.statusCode, 200, existing.body);
    assert.equal(existing.json().share.shareCode, sample);
    const off = await put(app, kept, { enabled: false });
    assert.deepEqual(off.json(), { share: { enabled: false } });
    assert.equal(links.has(kept), false);
  } finally {
    await app.close();
  }
});

test('AC15: 400 for an extra key, a non-boolean, an empty body and a non-JSON body, with no store call', async () => {
  const me = learner();
  const { app, count } = stubApp({ rows: new Map([[me, activeRow()]]) });
  try {
    const cases: (object | string)[] = [
      '{"enabled": ',
      'true',
      {},
      { enabled: 'true' },
      { enabled: 1 },
      { enabled: null },
      { enabled: true, shareCode: sample },
      { enabled: true, userId: randomUUID() },
    ];
    for (const body of cases)
      problem(await put(app, me, body), 400, 'invalid_request');
    // No body at all, and a body that is not JSON.
    problem(
      await app.inject({
        method: 'PUT',
        url: '/v1/certificates/me/share',
        headers: {
          authorization: `Bearer ${await sign(me)}`,
          'content-type': 'application/json',
        },
      }),
      400,
      'invalid_request',
    );
    problem(
      await app.inject({
        method: 'PUT',
        url: '/v1/certificates/me/share',
        payload: 'enabled=true',
        headers: {
          authorization: `Bearer ${await sign(me)}`,
          'content-type': 'text/plain',
        },
      }),
      400,
      'invalid_request',
    );
    assert.equal(count('setShare'), 0);
  } finally {
    await app.close();
  }
});

test('AC15: 503 without a store and 500 when the store fails', async () => {
  const me = learner();
  const unconfigured = createApp(
    loose({ auth, certificates: null, logStream: { write: () => undefined } }),
  );
  const { app } = stubApp({
    rows: new Map([[me, activeRow()]]),
    setShare: async () => {
      throw new Error('boom');
    },
  });
  try {
    problem(
      await put(unconfigured, me, { enabled: true }),
      503,
      'service_unavailable',
    );
    for (const enabled of [true, false])
      problem(await put(app, me, { enabled }), 500, 'internal_error');
  } finally {
    await unconfigured.close();
    await app.close();
  }
});

test('AC15 (round 2): a refused privilege on set_share (sharing stopped by the owner) is 503 service_unavailable', async () => {
  const me = learner();
  const { app } = stubApp({
    rows: new Map([[me, activeRow()]]),
    setShare: async () => {
      throw fail('unavailable');
    },
  });
  try {
    for (const enabled of [true, false])
      problem(await put(app, me, { enabled }), 503, 'service_unavailable');
  } finally {
    await app.close();
  }
});

// --- AC16: share code conflicts ---------------------------------------------------

test('AC16: a share-code conflict is retried once with a new code', async () => {
  const me = learner();
  const holder = learner();
  const queue = [sample, otherSample];
  const { app, calls, links } = stubApp({
    rows: new Map([
      [me, activeRow()],
      [holder, activeRow('Learner Bravo')],
    ]),
    links: new Map([[holder, { shareCode: sample, sharedAt }]]),
    codes: () => queue.shift() ?? thirdSample,
  });
  try {
    const res = await put(app, me, { enabled: true });
    assert.equal(res.statusCode, 200, res.body);
    assert.equal(res.json().share.shareCode, otherSample);
    assert.deepEqual(
      calls.filter((c) => c.name === 'setShare').map((c) => c.args[2]),
      [sample, otherSample],
    );
    assert.equal(links.get(me)?.shareCode, otherSample);
  } finally {
    await app.close();
  }
});

test('AC16: a second conflict is 500 internal_error and no link', async () => {
  const me = learner();
  const holder = learner();
  const { app, calls, links } = stubApp({
    rows: new Map([
      [me, activeRow()],
      [holder, activeRow('Learner Bravo')],
    ]),
    links: new Map([[holder, { shareCode: sample, sharedAt }]]),
    codes: () => sample,
  });
  try {
    problem(await put(app, me, { enabled: true }), 500, 'internal_error');
    assert.equal(calls.filter((c) => c.name === 'setShare').length, 2);
    assert.equal(links.has(me), false);
  } finally {
    await app.close();
  }
});

// --- AC17: share write limit --------------------------------------------------------

test('AC17: the 11th share write by one learner in 60 s is 429 with Retry-After and no store call', async () => {
  const me = learner();
  const { app, calls } = stubApp({ rows: new Map([[me, activeRow()]]) });
  try {
    // Valid and invalid bodies all count.
    for (let n = 0; n < 10; n++) {
      const res = await put(
        app,
        me,
        n % 3 === 2 ? { enabled: 'yes' } : { enabled: n % 2 === 0 },
      );
      assert.ok([200, 400].includes(res.statusCode), `${n}: ${res.body}`);
    }
    const before = calls.length;
    for (const body of [{ enabled: true }, { enabled: false }, {}]) {
      const res = await put(app, me, body);
      problem(res, 429, 'rate_limited');
      assert.ok(Number(res.headers['retry-after']) >= 1);
    }
    assert.equal(calls.length, before, 'no store call over the limit');
    // Reads are not limited.
    assert.equal(
      (await call(app, 'GET', '/certificates/me', me)).statusCode,
      200,
    );
    // Another learner is not limited.
    problem(
      await put(app, learner(), { enabled: true }),
      409,
      'certificate_not_issued',
    );
  } finally {
    await app.close();
  }
});

test("AC17: issuance's limit is a separate bucket from share writes", async () => {
  const me = learner();
  const { app } = stubApp({ rows: new Map([[me, activeRow()]]) });
  try {
    for (let n = 0; n < 10; n++)
      assert.equal(
        (await put(app, me, { enabled: n % 2 === 0 })).statusCode,
        200,
      );
    problem(await put(app, me, { enabled: true }), 429, 'rate_limited');
    // POST /certificates is not limited by the share writes: an existing
    // certificate answers 200.
    const issued = await call(app, 'POST', '/certificates', me, {
      printedName: 'Eslam Bahaa',
    });
    assert.equal(issued.statusCode, 200, issued.body);
  } finally {
    await app.close();
  }
  const other = learner();
  const second = stubApp({ rows: new Map([[other, activeRow()]]) });
  try {
    for (let n = 0; n < 10; n++)
      await call(second.app, 'POST', '/certificates', other, {
        printedName: 'Eslam Bahaa',
      });
    problem(
      await call(second.app, 'POST', '/certificates', other, {
        printedName: 'Eslam Bahaa',
      }),
      429,
      'rate_limited',
    );
    assert.equal(
      (await put(second.app, other, { enabled: true })).statusCode,
      200,
      'issuance writes do not use the share bucket',
    );
  } finally {
    await second.app.close();
  }
});

// --- AC18: GET /certificates/share/:code ---------------------------------------------

function viewApp(log = logs) {
  const owner = learner();
  const gone = learner();
  const off = learner();
  return stubApp({
    log,
    rows: new Map([
      [owner, activeRow()],
      [gone, { ...activeRow('Learner Bravo'), status: 'revoked', revokedAt }],
      [off, activeRow('Learner Charlie')],
    ]),
    links: new Map([
      [owner, { shareCode: sample, sharedAt }],
      [gone, { shareCode: otherSample, sharedAt }],
    ]),
  });
}

test('AC18: an active shared link works with no Authorization header: exactly status, name and date', async () => {
  const { app, calls } = viewApp();
  try {
    const res = await call(app, 'GET', `/certificates/share/${sample}`, null);
    assert.equal(res.statusCode, 200, res.body);
    assert.deepEqual(res.json(), {
      status: 'active',
      printedName: 'Eslam Bahaa',
      issuedAt: issuedAt.toISOString(),
    });
    publicHeaders(res);
    assert.deepEqual(
      calls.map((c) => c.name),
      ['viewShared'],
      'no learner store or progress read',
    );
    assert.deepEqual(calls[0].args, [sample]);
    assert.equal(
      res.body.includes(verification),
      false,
      'no verification code',
    );
    assert.equal(res.body.includes(sample), false, 'no share code echo');
  } finally {
    await app.close();
  }
});

test('AC18: the response is identical for invalid, valid and missing Authorization headers', async () => {
  const { app } = viewApp();
  try {
    const anonymous = await call(
      app,
      'GET',
      `/certificates/share/${sample}`,
      null,
    );
    const garbage = await call(
      app,
      'GET',
      `/certificates/share/${sample}`,
      null,
      undefined,
      { authorization: 'Bearer not.a.token' },
    );
    const signedIn = await call(
      app,
      'GET',
      `/certificates/share/${sample}`,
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

test('AC18: a revoked certificate shows exactly status and revokedAt', async () => {
  const { app } = viewApp();
  try {
    const res = await call(
      app,
      'GET',
      `/certificates/share/${otherSample}`,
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

test('AC18: upper case is normalised before the lookup', async () => {
  const { app, calls } = viewApp();
  try {
    const res = await call(
      app,
      'GET',
      `/certificates/share/${sample.toUpperCase()}`,
      null,
    );
    assert.equal(res.statusCode, 200, res.body);
    assert.deepEqual(
      calls.filter((c) => c.name === 'viewShared').map((c) => c.args),
      [[sample]],
    );
  } finally {
    await app.close();
  }
});

test('AC18: unknown, malformed, wrong-length, turned-off and verification codes are one identical 404', async () => {
  const { app, calls } = viewApp();
  try {
    const responses = [];
    for (const code of [
      thirdSample,
      fourthSample,
      'not-a-code',
      sample.slice(1),
      `${sample}0`,
      `u${sample.slice(1)}`,
      `${sample.slice(0, 12)}-${sample.slice(12)}`,
      verification,
      'x'.repeat(65),
      '%E2%80%AE',
    ]) {
      const res = await call(app, 'GET', `/certificates/share/${code}`, null);
      problem(res, 404, 'certificate_not_found');
      publicHeaders(res);
      responses.push(withoutRequestId(res));
    }
    for (const res of responses) assert.deepEqual(res, responses[0]);
    // Non-canonical codes reach no store call; a verification code is not a
    // share code.
    assert.deepEqual(
      calls.filter((c) => c.name === 'viewShared').map((c) => c.args),
      [[thirdSample], [fourthSample]],
    );
    assert.equal(calls.filter((c) => c.name === 'verify').length, 0);
  } finally {
    await app.close();
  }
});

test('AC18: a link turned off gives the same 404 as one that never existed', async () => {
  const me = learner();
  const { app } = stubApp({ rows: new Map([[me, activeRow()]]) });
  try {
    const on = (await put(app, me, { enabled: true })).json();
    const code = on.share.shareCode as string;
    assert.equal(
      (await call(app, 'GET', `/certificates/share/${code}`, null)).statusCode,
      200,
    );
    await put(app, me, { enabled: false });
    const gone = await call(app, 'GET', `/certificates/share/${code}`, null);
    const never = await call(
      app,
      'GET',
      `/certificates/share/${fourthSample}`,
      null,
    );
    problem(gone, 404, 'certificate_not_found');
    assert.deepEqual(withoutRequestId(gone), withoutRequestId(never));
  } finally {
    await app.close();
  }
});

test('AC18: share URLs the route does not match give the same 404 and headers, and reach no store', async () => {
  const lines: string[] = [];
  const { app, calls } = viewApp(lines);
  const long = `${sample}${'a'.repeat(118)}`;
  try {
    const unknown = withoutRequestId(
      await call(app, 'GET', `/certificates/share/${thirdSample}`, null),
    );
    for (const url of [
      `/v1/certificates/share/${sample}/`,
      `//v1/certificates/share/${sample}`,
      `/v1//certificates//share/${sample}`,
      `/v1/CERTIFICATES/Share/${sample}`,
      `/v1/certificates/share/${sample}/extra`,
      `/v1/certificates/share/${long}`,
      `/v1/certificates/share/${sample}%E0%A4%A`,
      `/v1/certificates/share;${sample}`,
      `/v1/certificates/share%3B${sample}`,
      `/v1/certificates/shareX${sample}`,
    ]) {
      const res = await app.inject({ method: 'GET', url });
      bodies.push({ url, body: res.body });
      problem(res, 404, 'certificate_not_found');
      publicHeaders(res);
      assert.deepEqual(withoutRequestId(res), unknown, url);
      assert.equal(res.body.includes(sample), false, url);
    }
    assert.deepEqual(
      calls.filter((c) => c.name === 'viewShared').map((c) => c.args),
      [[thirdSample]],
      'only the matched route reaches the store',
    );
  } finally {
    await app.close();
  }
  const text = lines.join('\n');
  assert.ok(lines.length > 0);
  assert.equal(text.includes(sample), false, 'no full code in any log line');
  assert.equal(/not found/i.test(text), false, 'no route-not-found line');
});

test('AC18: 503 without a store and 500 when the store fails, both with the public headers', async () => {
  const unconfigured = createApp(
    loose({ auth, certificates: null, logStream: { write: () => undefined } }),
  );
  const broken = createApp(
    loose({
      auth,
      certificates: {
        get: async () => null,
        viewShared: async () => {
          throw new Error('boom');
        },
      },
      logStream: { write: () => undefined },
    }),
  );
  try {
    const off = await call(
      unconfigured,
      'GET',
      `/certificates/share/${sample}`,
      null,
    );
    problem(off, 503, 'service_unavailable');
    publicHeaders(off);
    const failed = await call(
      broken,
      'GET',
      `/certificates/share/${sample}`,
      null,
    );
    problem(failed, 500, 'internal_error');
    publicHeaders(failed);
  } finally {
    await unconfigured.close();
    await broken.close();
  }
});

test('AC18 (round 2): a refused privilege on view_shared (sharing stopped by the owner) is 503 service_unavailable with the public headers', async () => {
  const stopped = createApp(
    loose({
      auth,
      certificates: {
        get: async () => null,
        viewShared: async () => {
          throw fail('unavailable');
        },
      },
      logStream: { write: () => undefined },
    }),
  );
  try {
    const res = await call(
      stopped,
      'GET',
      `/certificates/share/${sample}`,
      null,
    );
    problem(res, 503, 'service_unavailable');
    publicHeaders(res);
  } finally {
    await stopped.close();
  }
});

test('AC18: the share view does not need a token while PUT /me/share does', async () => {
  const { app } = viewApp();
  try {
    assert.equal(
      (await call(app, 'GET', `/certificates/share/${sample}`, null))
        .statusCode,
      200,
    );
    problem(await put(app, null, { enabled: false }), 401, 'unauthorized');
    problem(
      await call(app, 'GET', '/certificates/me', null),
      401,
      'unauthorized',
    );
  } finally {
    await app.close();
  }
});

// --- AC20: masking and leaks --------------------------------------------------------

test('AC20: maskCertificatePath cuts a share path to 4 characters and keeps verify masking', () => {
  for (const url of [
    `/v1/certificates/share/${sample}`,
    `/v1/certificates/share/${sample}/`,
    `/v1/certificates//share/${sample}`,
    `/v1/CERTIFICATES/SHARE/${sample}`,
    `/v1/certificates/share;${sample}`,
    `/v1/certificates/share%2F${sample}`,
  ]) {
    const masked = maskCertificatePath(url);
    assert.equal(masked.includes(sample), false, url);
    assert.ok(masked.includes(sample.slice(0, 4)), url);
    assert.match(masked, /\/certificates\/+share\/0123…$/i, url);
  }
  assert.equal(
    maskCertificatePath(`/v1/certificates/share/${sample}`),
    `/v1/certificates/share/${sample.slice(0, 4)}…`,
  );
  assert.equal(
    maskCertificatePath('/v1/certificates/share'),
    '/v1/certificates/share',
  );
  // Verify masking is unchanged.
  assert.equal(
    maskCertificatePath(`/v1/certificates/verify/${verification}`),
    `/v1/certificates/verify/${verification.slice(0, 4)}…`,
  );
  assert.equal(
    maskCertificatePath(`/v1/certificates/verify;${verification}`),
    `/v1/certificates/verify/${verification.slice(0, 4)}…`,
  );
  // Linear on hostile input.
  const started = performance.now();
  const hostile = `/v1/certificates/share${'/'.repeat(200000)}\n`;
  assert.ok(maskCertificatePath(hostile).length < 600);
  assert.ok(
    maskCertificatePath('/v1/certificates//share'.repeat(20000)).length < 600,
  );
  assert.ok(performance.now() - started < 100);
});

test('AC20: a long hostile share path answers fast with the same 404 and is not logged in full', async () => {
  const lines: string[] = [];
  const { app } = viewApp(lines);
  try {
    const started = performance.now();
    const res = await app.inject({
      method: 'GET',
      url: `/v1/certificates/share${'/'.repeat(15000)}%0a`,
    });
    const elapsed = performance.now() - started;
    problem(res, 404, 'certificate_not_found');
    publicHeaders(res);
    assert.ok(elapsed < 250, `answered in ${Math.round(elapsed)} ms`);
  } finally {
    await app.close();
  }
  for (const line of lines)
    assert.ok(line.length < 2000, 'no log line carries the whole path');
});

test('AC20: logs carry share paths cut to 4 characters and never a share code, verification code, name, user id or email', async () => {
  const lines: string[] = [];
  const me = learner();
  const app = stubApp({
    log: lines,
    rows: new Map([[me, activeRow()]]),
    codes: () => thirdSample,
  });
  const leakyLines: string[] = [];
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
                    `database said ${args.join(' ')} ${verification} ${thirdSample} Eslam Bahaa ${email}`,
                  );
                },
        },
      ),
      progress: { completion: async () => ({ completion: { full: {} } }) },
      generateShareCode: () => thirdSample,
      logStream: { write: (line: string) => void leakyLines.push(line) },
    }),
  );
  try {
    for (const target of [app.app, leaky]) {
      await put(target, me, { enabled: true });
      await call(target, 'GET', '/certificates/me', me);
      await call(target, 'GET', `/certificates/share/${thirdSample}`, null);
      await call(
        target,
        'GET',
        `/certificates/share/${thirdSample.toUpperCase()}`,
        null,
      );
      await put(target, me, { enabled: 'nope' });
      await put(target, me, { enabled: false });
    }
  } finally {
    await app.app.close();
    await leaky.close();
  }
  const text = [...lines, ...leakyLines].join('\n');
  assert.ok(lines.length > 0 && leakyLines.length > 0);
  assert.ok(
    text.includes(`/v1/certificates/share/${thirdSample.slice(0, 4)}`),
    'masked share path',
  );
  for (const secret of [
    thirdSample,
    thirdSample.toUpperCase(),
    verification,
    'Eslam Bahaa',
    email,
    providerName,
    me,
  ])
    assert.equal(text.includes(secret), false, secret);
  assert.match(text, /certificate_share_failed|certificate_share_view_failed/);
});

test('AC20: no response other than /me and PUT /me/share contains a share code; none carries a user id or certificate id', async () => {
  const me = learner();
  const { app } = stubApp({
    rows: new Map([[me, activeRow()]]),
    codes: () => fourthSample,
  });
  const seen: { url: string; res: Res }[] = [];
  try {
    for (const [method, url, sub, payload] of [
      ['PUT', '/certificates/me/share', me, { enabled: true }],
      ['GET', '/certificates/me', me, undefined],
      ['GET', `/certificates/share/${fourthSample}`, null, undefined],
      ['GET', `/certificates/share/${fourthSample}`, me, undefined],
      ['GET', `/certificates/verify/${verification}`, null, undefined],
      ['POST', '/certificates', me, { printedName: 'Eslam Bahaa' }],
      ['PUT', '/certificates/me/share', me, { enabled: false }],
    ] as const)
      seen.push({
        url: `${method} ${url}`,
        res: await call(app, method, url, sub, payload),
      });
  } finally {
    await app.close();
  }
  for (const { url, res } of seen) {
    const holder =
      url === 'PUT /certificates/me/share' || url === 'GET /certificates/me';
    if (!holder)
      assert.equal(
        res.body.includes(fourthSample),
        false,
        `${url} echoes the share code`,
      );
    const keys = keysOf(res.json()).filter((k) => k !== 'requestId');
    for (const key of keys)
      assert.doesNotMatch(
        key,
        /^id$|user|email|provider|xp|grade|certificateId/i,
        `${url}: ${key}`,
      );
    for (const id of learnerIds)
      assert.equal(res.body.includes(id), false, `${url}: user id`);
  }
  assert.ok(
    seen[0].res.body.includes(fourthSample) &&
      seen[1].res.body.includes(fourthSample),
    'the owner sees the share code',
  );
});

// --- End to end with the real store ---------------------------------------------------

test('real store: turn the link on, view it publicly, turn it off, view gives 404, verify by code still works', async () => {
  const create = (databasePackage as Record<string, unknown>)
    .createCertificateStore as ((db: unknown) => unknown) | undefined;
  assert.equal(typeof create, 'function', 'createCertificateStore exported');
  const database = await createTestDatabase();
  const sql = (text: string, params: unknown[] = []) =>
    database.client.query<Record<string, unknown>>(text, params);
  const track = (
    await sql(
      "insert into public.tracks (key) values ('front-end') returning id",
    )
  ).rows[0].id;
  const version = (
    await sql(
      "insert into public.content_versions (track_id, label) values ($1, 'v1') returning id",
      [track],
    )
  ).rows[0].id;
  const { userA, userB } = database;
  learnerIds.push(userA, userB);
  await sql(
    `insert into public.certificates (user_id, content_version_id, verification_code, printed_name)
      values ($1, $2, $3, 'إسلام بهاء')`,
    [userA, version, verification],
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
    const me = (await call(app, 'GET', '/certificates/me', userA)).json();
    assert.deepEqual(me.share, { enabled: false });
    const on = await put(app, userA, { enabled: true });
    assert.equal(on.statusCode, 200, on.body);
    const code = on.json().share.shareCode as string;
    assert.match(code, shareCanonical);
    assert.equal(
      (await call(app, 'GET', '/certificates/me', userA)).json().share
        .shareCode,
      code,
    );
    const viewed = await call(app, 'GET', `/certificates/share/${code}`, null);
    assert.equal(viewed.statusCode, 200, viewed.body);
    assert.deepEqual(Object.keys(viewed.json()).sort(), [
      'issuedAt',
      'printedName',
      'status',
    ]);
    assert.equal(viewed.json().printedName, 'إسلام بهاء');
    // userB has no certificate.
    problem(
      await put(app, userB, { enabled: true }),
      409,
      'certificate_not_issued',
    );
    assert.deepEqual((await put(app, userA, { enabled: false })).json(), {
      share: { enabled: false },
    });
    problem(
      await call(app, 'GET', `/certificates/share/${code}`, null),
      404,
      'certificate_not_found',
    );
    assert.equal(
      (await call(app, 'GET', `/certificates/verify/${verification}`, null))
        .statusCode,
      200,
      'verify by code works with the link off',
    );
    const renewed = (await put(app, userA, { enabled: true })).json();
    assert.notEqual(renewed.share.shareCode, code, 'a new code');
    await database.client.exec('set session authorization postgres');
    await sql('delete from auth.users where id = $1', [userA]);
    await database.client.exec('set session authorization elzero_api');
    problem(
      await call(
        app,
        'GET',
        `/certificates/share/${renewed.share.shareCode}`,
        null,
      ),
      404,
      'certificate_not_found',
    );
  } finally {
    await app.close();
    await database.close();
  }
});
