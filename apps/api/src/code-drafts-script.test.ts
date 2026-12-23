import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createCodeDraftStore } from '@elzero/database';
import { createTestDatabase } from '@elzero/database/testing';
import { codeDraftResponseSchema } from '@elzero/shared';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
} from 'jose';
import { createApp, type AppOptions } from './app.js';

// #125 part 125a (spec §2.4, AC13): GET and PUT /v1/assignments/:id/draft
// carry the JavaScript of a js exercise as `script`, with the real store on
// a test database built from the migrations. The API stores the text and
// never runs, parses or evaluates it; the logs never hold it.
const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
const marker = 'Private-Script-Marker-9125';
const max = 50000;
let privateKey: CryptoKey;
let auth: AppOptions['auth'];
let database: Awaited<ReturnType<typeof createTestDatabase>>;
let app: ReturnType<typeof createApp>;
const logs: string[] = [];

before(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: 'ES256' };
  auth = { issuer, keys: createLocalJWKSet({ keys: [jwk] }) };
  database = await createTestDatabase();
  const { client } = database;
  const id = async (text: string, params: unknown[]) =>
    (await client.query<{ id: string }>(text, params)).rows[0].id;
  const track = await id(
    "insert into public.tracks (key) values ('front-end') returning id",
    [],
  );
  const version = await id(
    "insert into public.content_versions (track_id, label) values ($1, 'v') returning id",
    [track],
  );
  const stage = await id(
    `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
      values ($1, 'javascript', 1, 'javascript') returning id`,
    [version],
  );
  await client.query(
    "insert into public.stage_prerequisite_rules values ($1, $2, 'reviewed')",
    [version, stage],
  );
  for (const [i, key] of [
    'javascript.assignment-001',
    'javascript.assignment-002',
    'javascript.assignment-003',
    'css.assignment-01',
  ].entries())
    await client.query(
      `insert into public.content_items
        (stage_version_id, content_version_id, item_key, kind, position, title_en)
        values ($1, $2, $3, 'assignment', $4, $3)`,
      [stage, version, key, i + 1],
    );
  await client.query(
    "update public.content_versions set status = 'published' where id = $1",
    [version],
  );
  app = createApp({
    auth,
    drafts: createCodeDraftStore(database.db),
    logStream: { write: (line: string) => logs.push(line) },
  } as unknown as AppOptions);
  await client.exec('set session authorization elzero_api');
});
after(async () => {
  await app?.close();
  await database?.close();
  assert.equal(logs.join('\n').includes(marker), false, 'no script in logs');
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
  method: 'GET' | 'PUT',
  key: string,
  body?: object,
  sub = database.userA,
) {
  return app.inject({
    method,
    url: `/v1/assignments/${key}/draft`,
    headers: { authorization: `Bearer ${await sign(sub)}` },
    ...(body !== undefined && { payload: body }),
  });
}

test('AC13: PUT with a script stores it, GET returns it, and another learner never sees it', async () => {
  const key = 'javascript.assignment-001';
  const script = `// ${marker}\nconsole.log(10);\nconsole.log(20);`;
  const saved = await call('PUT', key, {
    html: '',
    css: '',
    script,
    baseVersion: 0,
  });
  assert.equal(saved.statusCode, 200, saved.body);
  const { draft } = codeDraftResponseSchema.parse(saved.json());
  assert.equal(draft.script, script);
  assert.equal(draft.version, 1);
  const again = await call('GET', key);
  assert.deepEqual(codeDraftResponseSchema.parse(again.json()), { draft });
  const other = await call('GET', key, undefined, database.userB);
  assert.equal(other.statusCode, 200);
  assert.equal(other.body.includes(marker), false);
  assert.equal('script' in other.json().draft, false);
});

test('AC13: a PUT without script keeps the stored script; an HTML/CSS draft has no script key', async () => {
  const key = 'javascript.assignment-002';
  await call('PUT', key, {
    html: '',
    css: '',
    script: 'function sum(a, b) { return a + b; }',
    baseVersion: 0,
  });
  const htmlOnly = await call('PUT', key, {
    html: '<p>x</p>',
    css: '',
    baseVersion: 1,
  });
  assert.equal(htmlOnly.statusCode, 200, htmlOnly.body);
  assert.equal(
    htmlOnly.json().draft.script,
    'function sum(a, b) { return a + b; }',
  );
  const css = await call('PUT', 'css.assignment-01', {
    html: '<p>y</p>',
    css: 'p{}',
    baseVersion: 0,
  });
  assert.deepEqual(Object.keys(css.json().draft).sort(), [
    'css',
    'html',
    'updatedAt',
    'version',
  ]);
});

test('AC13: a stale base gets 409 draft_conflict with the stored script', async () => {
  const key = 'javascript.assignment-003';
  await call('PUT', key, {
    html: '',
    css: '',
    script: 'let server = 1;',
    baseVersion: 0,
  });
  const stale = await call('PUT', key, {
    html: '',
    css: '',
    script: `let mine = 2; // ${marker}`,
    baseVersion: 0,
  });
  assert.equal(stale.statusCode, 409);
  assert.equal(stale.json().code, 'draft_conflict');
  assert.equal(stale.json().details.draft.script, 'let server = 1;');
  assert.equal(stale.body.includes(marker), false);
});

test('AC13: 50000 characters of script are accepted; more, NUL or a lone surrogate get 400 without echo', async () => {
  const key = 'javascript.assignment-003';
  const current = (await call('GET', key)).json().draft.version as number;
  const fits = await call('PUT', key, {
    html: 'h'.repeat(max),
    css: 'c'.repeat(max),
    script: `${marker}${'s'.repeat(max - marker.length)}`,
    baseVersion: current,
  });
  assert.equal(fits.statusCode, 200, fits.body.slice(0, 200));
  assert.equal(fits.json().draft.script.length, max);
  for (const script of [
    `${marker}${'s'.repeat(max)}`,
    `${marker}\u0000`,
    `${marker}\uD800`,
    7,
    null,
  ]) {
    const response = await call('PUT', key, {
      html: '',
      css: '',
      script,
      baseVersion: current + 1,
    });
    assert.equal(response.statusCode, 400, String(script).slice(0, 40));
    assert.equal(response.json().code, 'invalid_request');
    assert.equal(response.body.includes(marker), false);
  }
});
