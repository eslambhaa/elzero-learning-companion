import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { after, before, test } from 'node:test';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
} from 'jose';
import { createDataExportStore } from '@elzero/database';
import { createTestDatabase } from '@elzero/database/testing';
import { createApp, type AppOptions } from './app.js';
import { EXPORTS_PER_WINDOW } from './write-limit.js';

// #40 40f (AC-16): GET /v1/me/export returns only the caller's own data, as
// a JSON download, through the existing own-row reads.
const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
let privateKey: CryptoKey;
let auth: AppOptions['auth'];
let database: Awaited<ReturnType<typeof createTestDatabase>>;
const noteOf = (who: string) => `export-note-sentinel-${who}`;
// drizzle-orm is a dependency of @elzero/database, not of the API.
const { DrizzleQueryError } = createRequire(
  new URL('../../../packages/database/package.json', import.meta.url),
)('drizzle-orm') as {
  DrizzleQueryError: new (
    query: string,
    params: unknown[],
    cause?: Error,
  ) => Error;
};

before(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: 'ES256' };
  auth = { issuer, keys: createLocalJWKSet({ keys: [jwk] }) };
  database = await createTestDatabase();
  for (const [user, who] of [
    [database.userA, 'a'],
    [database.userB, 'b'],
  ] as const)
    await database.client.query(
      `insert into public.lesson_notes (user_id, lesson_key, body, version)
       values ($1, 'html.lesson-01', $2, 1)`,
      [user, noteOf(who)],
    );
});
after(() => database.close());

const sign = (sub: string) =>
  new SignJWT({ role: 'authenticated' })
    .setProtectedHeader({ alg: 'ES256', kid })
    .setSubject(sub)
    .setIssuer(issuer)
    .setAudience('authenticated')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(privateKey);
const appWith = (options: Partial<AppOptions> = {}, log?: string[]) =>
  createApp({
    auth,
    dataExport: createDataExportStore(database.db),
    logStream: { write: (line: string) => void log?.push(line) },
    ...options,
  });
const get = async (
  app: ReturnType<typeof createApp>,
  user: string | null,
  extra: Record<string, string> = {},
) =>
  app.inject({
    method: 'GET',
    url: '/v1/me/export',
    headers: {
      ...(user && { authorization: `Bearer ${await sign(user)}` }),
      ...extra,
    },
  });

test('40f: two learners each get only their own data, whatever id the request names', async () => {
  const app = appWith();
  for (const [me, other] of [
    [database.userA, database.userB],
    [database.userB, database.userA],
  ]) {
    const res = await app.inject({
      method: 'GET',
      url: `/v1/me/export?userId=${other}`,
      headers: {
        authorization: `Bearer ${await sign(me)}`,
        'x-user-id': other,
      },
    });
    assert.equal(res.statusCode, 200, res.body);
    const mine = me === database.userA ? 'a' : 'b';
    const theirs = mine === 'a' ? 'b' : 'a';
    assert.ok(res.body.includes(noteOf(mine)), 'own note');
    assert.ok(!res.body.includes(noteOf(theirs)), "never the other's note");
    assert.ok(!res.body.includes(other), "never the other's id");
  }
  await app.close();
});

test('40f: the body is a versioned JSON download that is never cached', async () => {
  const app = appWith();
  const res = await get(app, database.userA);
  assert.equal(res.statusCode, 200);
  assert.match(String(res.headers['content-type']), /^application\/json/);
  assert.equal(
    res.headers['content-disposition'],
    'attachment; filename="elzero-data-export.json"',
  );
  assert.match(String(res.headers['cache-control']), /\bno-store\b/);
  const body = res.json() as Record<string, unknown>;
  assert.deepEqual(Object.keys(body), [
    'format',
    'version',
    'exportedAt',
    'data',
  ]);
  assert.equal(body.format, 'elzero-learning-companion-export');
  assert.equal(body.version, 1);
  assert.ok(!Number.isNaN(Date.parse(String(body.exportedAt))));
  const data = body.data as Record<string, unknown[]>;
  assert.equal((data.lessonNotes[0] as { body: string }).body, noteOf('a'));
  await app.close();
});

test('40f: without a valid token the export is 401 and reads nothing', async () => {
  let calls = 0;
  const app = appWith({
    dataExport: {
      export: async () => {
        calls++;
        throw new Error('not reached');
      },
    },
  });
  assert.equal((await get(app, null)).statusCode, 401);
  const forged = await app.inject({
    method: 'GET',
    url: '/v1/me/export',
    headers: { authorization: 'Bearer not-a-token' },
  });
  assert.equal(forged.statusCode, 401);
  assert.equal(calls, 0);
  await app.close();
});

test('40f: without a store the export is 503; a failing store is 500 and logs the category and the #208 failure() shape only', async () => {
  const none = appWith({ dataExport: null });
  assert.equal((await get(none, database.userA)).statusCode, 503);
  await none.close();
  const log: string[] = [];
  const user = randomUUID();
  // A database failure arrives as drizzle's DrizzleQueryError, whose SQL and
  // parameters hold the user id and learner text.
  const failing = appWith(
    {
      dataExport: {
        export: async () => {
          throw new DrizzleQueryError(
            `select '${noteOf('secret')}' from lesson_notes where user_id = $1`,
            [user, noteOf('secret')],
            new Error('connection lost'),
          );
        },
      },
    },
    log,
  );
  const res = await get(failing, user);
  assert.equal(res.statusCode, 500);
  assert.ok(!res.body.includes(noteOf('secret')));
  const errors = log
    .map((line) => JSON.parse(line) as Record<string, unknown>)
    .filter((line) => line.level === 50);
  assert.equal(errors.length, 1);
  assert.equal(errors[0]?.category, 'data_export_failed');
  assert.deepEqual(errors[0]?.failure, {
    type: 'DrizzleQueryError',
    message: 'connection lost',
  });
  assert.ok(!log.join('\n').includes(noteOf('secret')), 'no store text');
  assert.ok(!log.join('\n').includes(user), 'no user id');
  await failing.close();
});

test('40f: exports are limited per learner; the next one in the window is 429 with Retry-After', async () => {
  let calls = 0;
  const app = appWith({
    dataExport: {
      export: async () => {
        calls++;
        return {} as never;
      },
    },
  });
  const user = randomUUID();
  for (let i = 0; i < EXPORTS_PER_WINDOW; i++)
    assert.equal((await get(app, user)).statusCode, 200);
  const limited = await get(app, user);
  assert.equal(limited.statusCode, 429);
  assert.ok(Number(limited.headers['retry-after']) >= 1);
  assert.equal(calls, EXPORTS_PER_WINDOW, 'no store call when limited');
  assert.equal((await get(app, randomUUID())).statusCode, 200, 'per learner');
  await app.close();
});

test('40f: the API entry wires the export store', () => {
  const index = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
  assert.match(
    index,
    /dataExport: database && createDataExportStore\(database\.db\)/,
  );
});
