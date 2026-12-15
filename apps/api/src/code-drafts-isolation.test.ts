import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { createCodeDraftStore, type CodeDraftStore } from '@elzero/database';
import { createTestDatabase } from '@elzero/database/testing';
import {
  checkJobCreateSchema,
  codeDraftConflictDetailsSchema,
  codeDraftResponseSchema,
} from '@elzero/shared';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
} from 'jose';
import { createApp, type AppOptions } from './app.js';
import { DRAFT_WRITES_PER_WINDOW } from './write-limit.js';

// #126 AC10-AC14 and AC16: GET and PUT /v1/assignments/:id/draft, with the
// real store on a test database built from the migrations (as in
// lesson-notes-isolation.test.ts), and stub stores for the write limit and
// the failure paths. createApp takes the store as `drafts`.
const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
// Every draft in this file contains the marker, so no log may contain it.
const marker = 'Private-Draft-Marker-6630';
const assignment = 'css.assignment-01';
const empty = { html: '', css: '', version: 0, updatedAt: null };
const max = 50000;
let privateKey: CryptoKey;
let auth: AppOptions['auth'];
let database: Awaited<ReturnType<typeof createTestDatabase>>;
let app: ReturnType<typeof createApp>;
const logs: string[] = [];
const logStream = { write: (line: string) => logs.push(line) };
const withDrafts = (options: Record<string, unknown>) =>
  createApp(options as unknown as AppOptions);

// "css" is available, "locked" requires "css" and "absent" has no reviewed
// rule, so its access is unknown.
const layout: Record<string, [key: string, kind: string][]> = {
  css: [
    ['css.lesson-01', 'lesson'],
    ['css.assignment-01', 'assignment'],
    ['css.assignment-02', 'assignment'],
    ['css.assignment-03', 'assignment'],
  ],
  locked: [['locked.assignment-01', 'assignment']],
  absent: [['absent.assignment-01', 'assignment']],
};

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
  const stages: Record<string, string> = {};
  for (const [index, stage] of Object.keys(layout).entries()) {
    stages[stage] = await id(
      `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
        values ($1, $2, $3, $2) returning id`,
      [version, stage, index + 1],
    );
  }
  for (const stage of ['css', 'locked']) {
    await client.query(
      "insert into public.stage_prerequisite_rules values ($1, $2, 'reviewed')",
      [version, stages[stage]],
    );
  }
  await client.query(
    'insert into public.stage_prerequisites values ($1, $2, $3)',
    [version, stages.locked, stages.css],
  );
  let position = 0;
  for (const [stage, entries] of Object.entries(layout)) {
    for (const [key, kind] of entries) {
      await client.query(
        `insert into public.content_items
          (stage_version_id, content_version_id, item_key, kind, position, title_en)
          values ($1, $2, $3, $4, $5, $3)`,
        [stages[stage], version, key, kind, ++position],
      );
    }
  }
  await client.query(
    "update public.content_versions set status = 'published' where id = $1",
    [version],
  );
  app = withDrafts({
    auth,
    drafts: createCodeDraftStore(database.db),
    logStream,
  });
  await client.exec('set session authorization elzero_api');
});
after(async () => {
  await app?.close();
  await database?.close();
  // Checked last, after every route in this file has logged.
  assert.equal(logs.join('\n').includes(marker), false);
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

type Request = {
  key?: string;
  sub?: string | null;
  body?: unknown;
  payload?: string;
  headers?: Record<string, string>;
};
async function call(
  method: 'GET' | 'PUT',
  {
    key = assignment,
    sub = database.userA,
    body,
    payload,
    headers = {},
  }: Request,
  target = app,
) {
  return target.inject({
    method,
    url: `/v1/assignments/${key}/draft`,
    headers: sub
      ? { ...headers, authorization: `Bearer ${await sign(sub)}` }
      : headers,
    ...(body !== undefined && { payload: body as object }),
    ...(payload !== undefined && { payload }),
  });
}
const read = (request: Request = {}, target?: typeof app) =>
  call('GET', request, target);
const save = (request: Request = {}, target?: typeof app) =>
  call('PUT', request, target);

// --- AC10: round trip and isolation ---------------------------------------------

test("AC10: GET then PUT round-trips, and B never sees A's draft", async () => {
  const first = await read();
  assert.equal(first.statusCode, 200, first.body);
  assert.deepEqual(first.json(), { draft: empty });

  const html = `<h1>${marker}</h1>`;
  const css = `/* ${marker} */ h1 { color: red; }`;
  const saved = await save({ body: { html, css, baseVersion: 0 } });
  assert.equal(saved.statusCode, 200, saved.body);
  const { draft } = codeDraftResponseSchema.parse(saved.json());
  assert.equal(draft.html, html);
  assert.equal(draft.css, css);
  assert.equal(draft.version, 1);
  assert.ok(draft.updatedAt);
  const again = await read();
  assert.equal(again.statusCode, 200);
  assert.deepEqual(codeDraftResponseSchema.parse(again.json()), { draft });

  const responses = [await read({ sub: database.userB })];
  assert.equal(responses[0].statusCode, 200);
  assert.deepEqual(responses[0].json(), { draft: empty });
  // B's save on the same key bases on B's own (empty) draft, never A's.
  responses.push(
    await save({
      sub: database.userB,
      body: { html: '<p>B</p>', css: '', baseVersion: 1 },
    }),
  );
  assert.equal(responses[1].statusCode, 409);
  assert.deepEqual(responses[1].json().details, { draft: empty });
  responses.push(
    await save({
      sub: database.userB,
      body: { html: '<p>B</p>', css: '', baseVersion: 0 },
    }),
  );
  assert.equal(responses[2].statusCode, 200);
  assert.equal(responses[2].json().draft.html, '<p>B</p>');
  responses.push(await read({ sub: database.userB }));
  assert.equal(responses[3].json().draft.html, '<p>B</p>');
  for (const response of responses)
    assert.equal(response.body.includes(marker), false);
  assert.equal((await read()).json().draft.html, html);
});

// #126 round 2: emptying keeps the draft with empty text and the next
// version, so versions never repeat.
test('AC10: emptying both fields keeps an empty draft at the next version, and GET returns it', async () => {
  const key = 'css.assignment-02';
  const made = await save({
    key,
    body: { html: `<p>${marker}</p>`, css: '', baseVersion: 0 },
  });
  assert.equal(made.statusCode, 200, made.body);
  const cleared = await save({
    key,
    body: { html: '', css: '', baseVersion: 1 },
  });
  assert.equal(cleared.statusCode, 200, cleared.body);
  const { draft } = codeDraftResponseSchema.parse(cleared.json());
  assert.equal(draft.html, '');
  assert.equal(draft.css, '');
  assert.equal(draft.version, 2);
  assert.ok(draft.updatedAt);
  assert.deepEqual((await read({ key })).json(), { draft });
  // A save still on version 1 is now a conflict, not a reuse of version 1.
  const stale = await save({
    key,
    body: { html: `Old ${marker}`, css: '', baseVersion: 1 },
  });
  assert.equal(stale.statusCode, 409);
});

// --- AC11: conflict ------------------------------------------------------------------

test('AC11: a stale baseVersion gets 409 draft_conflict with the server draft, and nothing is written', async () => {
  const response = await save({
    body: { html: `Stale ${marker}`, css: '', baseVersion: 0 },
  });
  assert.equal(response.statusCode, 409);
  const body = response.json();
  assert.deepEqual(Object.keys(body).sort(), [
    'code',
    'details',
    'message',
    'requestId',
  ]);
  assert.equal(body.code, 'draft_conflict');
  const { draft } = codeDraftConflictDetailsSchema.parse(body.details);
  assert.equal(draft.html, `<h1>${marker}</h1>`);
  assert.equal(draft.version, 1);
  const now = (await read()).json().draft;
  assert.equal(now.html, `<h1>${marker}</h1>`);
  assert.equal(now.version, 1);
});

// --- AC12: invalid bodies --------------------------------------------------------------

test('AC12: invalid bodies get 400 invalid_request without echoing values, and nothing is written', async () => {
  const echo = 'Echo-Marker-4471';
  const valid = { html: `x ${marker}`, css: 'p{}', baseVersion: 1 };
  const invalid: Request[] = [
    { body: { ...valid, userId: database.userB } },
    { body: { ...valid, [echo]: echo } },
    { body: { ...valid, version: 5 } },
    { body: { ...valid, html: 'x'.repeat(max + 1) } },
    { body: { ...valid, css: 'x'.repeat(max + 1) } },
    { body: { ...valid, html: `${echo}\u0000` } },
    { body: { ...valid, css: `${echo}\u0000` } },
    { body: { ...valid, baseVersion: -1 } },
    { body: { ...valid, baseVersion: 1.5 } },
    { body: { ...valid, baseVersion: 2147483648 } },
    { body: { ...valid, html: `${echo}\uD800` } },
    { body: { ...valid, css: `\uDFFF${echo}` } },
    { body: { ...valid, baseVersion: echo } },
    { body: { html: echo, css: '' } },
    { body: { css: echo, baseVersion: 1 } },
    { body: [echo] },
    {
      payload: `{"html":"${echo}"`,
      headers: { 'content-type': 'application/json' },
    },
    { payload: '', headers: { 'content-type': 'application/json' } },
    { payload: `html=${echo}`, headers: { 'content-type': 'text/plain' } },
    {},
    {
      payload: JSON.stringify({
        html: `${echo}${'x'.repeat(1_100_000)}`,
        css: '',
        baseVersion: 1,
      }),
      headers: { 'content-type': 'application/json' },
    },
  ];
  for (const request of invalid) {
    const response = await save(request);
    const label = JSON.stringify(request).slice(0, 80);
    assert.equal(response.statusCode, 400, label);
    const body = response.json();
    assert.equal(body.code, 'invalid_request', label);
    assert.ok(Array.isArray(body.details), label);
    for (const detail of body.details)
      assert.deepEqual(Object.keys(detail).sort(), ['code', 'path'], label);
    for (const value of [echo, marker, database.userB, 'xxxxxxxx'])
      assert.equal(response.body.includes(value), false, label);
  }
  const now = (await read()).json().draft;
  assert.equal(now.version, 1);
  assert.equal(now.html, `<h1>${marker}</h1>`);
});

test('AC12: 50000 characters in each field are accepted', async () => {
  const html = `${marker}${'y'.repeat(max - marker.length)}`;
  const css = 'z'.repeat(max);
  const response = await save({
    key: 'css.assignment-03',
    body: { html, css, baseVersion: 0 },
  });
  assert.equal(response.statusCode, 200, response.body.slice(0, 200));
  assert.equal(response.json().draft.html.length, max);
  assert.equal(response.json().draft.css.length, max);
});

// --- AC14: refusals and failures ---------------------------------------------------------

test('AC14: a locked stage gets 403 stage_locked, and an unknown one is served', async () => {
  for (const response of [
    await read({ key: 'locked.assignment-01' }),
    await save({
      key: 'locked.assignment-01',
      body: { html: marker, css: '', baseVersion: 0 },
    }),
  ]) {
    assert.equal(response.statusCode, 403);
    assert.equal(response.json().code, 'stage_locked');
    assert.equal('details' in response.json(), false);
  }
  // Held in a plain variable so the secret scan does not take it for a key.
  const absent = 'absent.assignment-01';
  const unknown = await save({
    key: absent,
    body: { html: `Unknown ${marker}`, css: '', baseVersion: 0 },
  });
  assert.equal(unknown.statusCode, 200, unknown.body);
  assert.equal((await read({ key: absent })).statusCode, 200);
});

test('AC14: lesson, unknown and malformed keys get 404 assignment_not_found', async () => {
  for (const key of [
    'css.lesson-01',
    'css.assignment-99',
    'Not%20A%20Key',
    'Upper.Assignment-01',
  ]) {
    for (const response of [
      await read({ key }),
      await save({ key, body: { html: marker, css: '', baseVersion: 0 } }),
    ]) {
      assert.equal(response.statusCode, 404, key);
      assert.equal(response.json().code, 'assignment_not_found', key);
    }
  }
});

test('AC14: requests without a valid token get 401', async () => {
  for (const response of [
    await read({ sub: null }),
    await save({
      sub: null,
      body: { html: marker, css: '', baseVersion: 0 },
    }),
    await read({ sub: null, headers: { authorization: 'Bearer not-a-token' } }),
    await save({
      sub: null,
      headers: { authorization: 'Bearer not-a-token' },
      body: { html: marker, css: '', baseVersion: 0 },
    }),
  ]) {
    assert.equal(response.statusCode, 401);
    assert.equal(response.json().code, 'unauthorized');
  }
});

test('AC14: without a draft store GET and PUT return 503', async () => {
  const unconfigured = createApp({ auth, logStream });
  try {
    for (const response of [
      await read({}, unconfigured),
      await save(
        { body: { html: marker, css: '', baseVersion: 0 } },
        unconfigured,
      ),
    ]) {
      assert.equal(response.statusCode, 503);
      assert.equal(response.json().code, 'service_unavailable');
    }
  } finally {
    await unconfigured.close();
  }
});

test('AC14: a failing store returns 500 and logs no draft, key, user or failure text', async () => {
  const failure = 'relation code_drafts is broken';
  const failing = {
    get: async () => {
      throw new Error(`${failure} ${marker}`);
    },
    save: async () => {
      throw new Error(`${failure} ${marker}`);
    },
  } as unknown as CodeDraftStore;
  const before = logs.length;
  const broken = withDrafts({ auth, drafts: failing, logStream });
  try {
    for (const response of [
      await read({}, broken),
      await save(
        { body: { html: `Lost ${marker}`, css: 'p{}', baseVersion: 1 } },
        broken,
      ),
    ]) {
      assert.equal(response.statusCode, 500);
      assert.equal(response.json().code, 'internal_error');
      assert.equal(response.body.includes(failure), false);
      assert.equal(response.body.includes(marker), false);
    }
    const written = logs.slice(before).join('\n');
    assert.ok(written.length > 0, 'something was logged');
    assert.equal(written.includes(marker), false);
    assert.equal(written.includes(failure), false);
    assert.equal(written.includes(database.userA), false);
  } finally {
    await broken.close();
  }
});

// --- AC13: write limit ------------------------------------------------------------------------

test('AC13: the 31st PUT within the window gets 429 with Retry-After and no store call; others and GET are not limited', async () => {
  assert.equal(DRAFT_WRITES_PER_WINDOW, 30);
  const calls = { get: 0, save: 0 };
  const stub = {
    get: async () => {
      calls.get++;
      return { outcome: 'ok', draft: { ...empty, updatedAt: null } };
    },
    save: async (
      _user: string,
      _key: string,
      body: { html: string; css: string },
    ) => {
      calls.save++;
      return {
        outcome: 'ok',
        draft: {
          html: body.html,
          css: body.css,
          version: 1,
          updatedAt: new Date('2026-12-14T10:00:00Z'),
        },
      };
    },
  };
  const limited = withDrafts({ auth, drafts: stub, logStream });
  const learnerA = '0f8fad5b-d9cb-469f-a165-708677289501';
  const learnerB = '0f8fad5b-d9cb-469f-a165-708677289502';
  const body = { html: `<p>${marker}</p>`, css: '', baseVersion: 0 };
  try {
    for (let n = 0; n < 30; n++) {
      const ok = await save({ sub: learnerA, body }, limited);
      assert.equal(ok.statusCode, 200, `write ${n + 1}`);
    }
    assert.equal(calls.save, 30);
    const refused = await save({ sub: learnerA, body }, limited);
    assert.equal(refused.statusCode, 429);
    assert.equal(refused.json().code, 'rate_limited');
    assert.match(String(refused.headers['retry-after']), /^\d+$/);
    const retry = Number(refused.headers['retry-after']);
    assert.ok(retry >= 1 && retry <= 60, `Retry-After ${retry}`);
    assert.equal(refused.body.includes(marker), false);
    assert.equal(calls.save, 30, 'the store is not called');
    // Schema validation comes first: an invalid body is still a 400.
    const invalid = await save(
      { sub: learnerA, body: { ...body, userId: learnerB } },
      limited,
    );
    assert.equal(invalid.statusCode, 400);
    // Another learner is not limited.
    assert.equal(
      (await save({ sub: learnerB, body }, limited)).statusCode,
      200,
    );
    assert.equal(calls.save, 31);
    // GET is never limited.
    for (let n = 0; n < 40; n++)
      assert.equal(
        (await read({ sub: learnerA }, limited)).statusCode,
        200,
        `read ${n + 1}`,
      );
    assert.equal(calls.get, 40);
  } finally {
    await limited.close();
  }
});

// --- AC16: check jobs unchanged -----------------------------------------------------------------

test('AC16: checkJobCreateSchema still refuses html and css', () => {
  const base = {
    submissionId: '11111111-1111-4111-8111-111111111111',
    contentBytes: 10,
  };
  assert.equal(checkJobCreateSchema.safeParse(base).success, true);
  for (const extra of [{ html: '<p>' }, { css: 'p{}' }, { html: '', css: '' }])
    assert.equal(
      checkJobCreateSchema.safeParse({ ...base, ...extra }).success,
      false,
      JSON.stringify(extra),
    );
});

// --- Wiring -----------------------------------------------------------------------------------------

test('the API entry wires the draft store and names the routes when DATABASE_URL is missing', () => {
  const index = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
  assert.match(index, /\bdrafts:\s*database\s*&&\s*createCodeDraftStore\(/);
  const notice = index.slice(index.indexOf('DATABASE_URL is missing'));
  assert.ok(
    notice.includes('/v1/assignments/:id/draft'),
    'the 503 notice names the draft routes',
  );
  const appSource = readFileSync(new URL('./app.ts', import.meta.url), 'utf8');
  assert.match(appSource, /bodyLimit:\s*1048576/, 'explicit bodyLimit');
  assert.match(appSource, /DRAFT_WRITES_PER_WINDOW/);
});
