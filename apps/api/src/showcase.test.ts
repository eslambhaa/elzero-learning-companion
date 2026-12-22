import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
} from 'jose';
import { createTestDatabase } from '@elzero/database/testing';
import { createApp, type AppOptions } from './app.js';

// #124 Part A (spec .abdy/jobs/124/spec.md A14, A16-A18, D3, D4, D9 and
// A30): the showcase routes in apps/api/src/showcase.ts, registered with
// registerShowcase(v1, showcase, writeLimit), and the optional `suspended`
// on GET /v1/community. A fake store follows the store contract that
// packages/database/src/showcase-store.test.ts pins (method names, camelCase
// rows, ShowcaseError with `code`); one isolation test runs the real store on
// the fixture database. New modules and options are reached at run time.
const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
let privateKey: CryptoKey;
let auth: AppOptions['auth'];
type Row = Record<string, unknown>;
type Call = { method: string; args: unknown[] };
type Safe = {
  safeParse(value: unknown): { success: boolean; error?: unknown };
};
type ErrorClass = new (code: string) => Error & { code: string };
let ShowcaseError: ErrorClass;

const dbPath = '@elzero/database';
const sharedPath = '@elzero/shared';
async function parses(name: string, value: unknown) {
  const shared = (await import(sharedPath)) as Record<string, unknown>;
  assert.ok(shared[name], `@elzero/shared exports ${name}`);
  const result = (shared[name] as Safe).safeParse(value);
  assert.equal(
    result.success,
    true,
    `${name}: ${JSON.stringify(result.error)}`,
  );
}

const published = new Date('2026-12-20T10:00:00.000Z');
const listRow = (n: number, extra: Row = {}): Row => ({
  entryId: randomUUID(),
  alias: `learner_${n}`,
  titleAr: 'معرض أعمال',
  titleEn: 'Portfolio',
  url: `https://github.com/learner/repo-${n}`,
  publishedAt: published,
  mine: false,
  ...extra,
});
type Overrides = Partial<
  Record<string, (...args: unknown[]) => Promise<unknown>>
>;
function fakeShowcase(overrides: Overrides = {}) {
  const calls: Call[] = [];
  const base: Record<string, (...args: unknown[]) => Promise<unknown>> = {
    showcaseList: async () => [
      listRow(1),
      listRow(2, { mine: true, titleAr: null }),
    ],
    showcaseMine: async () => [
      {
        submissionId: randomUUID(),
        titleAr: null,
        titleEn: 'Portfolio',
        reviewedAt: published,
        entryId: null,
        entryState: null,
        publishedAt: null,
        removed: false,
      },
      {
        submissionId: randomUUID(),
        titleAr: 'صفحة',
        titleEn: 'Landing',
        reviewedAt: published,
        entryId: randomUUID(),
        entryState: 'hidden',
        publishedAt: published,
        removed: false,
      },
    ],
    showcasePublish: async () => randomUUID(),
    showcaseUnpublish: async () => undefined,
    reportShowcaseEntry: async () => undefined,
    suspended: async () => false,
  };
  const store = Object.fromEntries(
    Object.entries({ ...base, ...overrides }).map(([method, answer]) => [
      method,
      async (...args: unknown[]) => {
        calls.push({ method, args });
        return answer!(...args);
      },
    ]),
  );
  return { store, calls };
}
const fakeCommunity = (
  status: Row = { fullTrackPct: 60, joined: true, alias: 'learner_a' },
) => ({
  status: async () => status,
});

type Harness = { app: ReturnType<typeof createApp>; logs: string[] };
const harnesses: Harness[] = [];
function build(options: Record<string, unknown>): Harness {
  const logs: string[] = [];
  const app = createApp({
    auth,
    logStream: { write: (line: string) => void logs.push(line) },
    ...options,
  } as unknown as AppOptions);
  const harness = { app, logs };
  harnesses.push(harness);
  return harness;
}

before(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: 'ES256' };
  auth = { issuer, keys: createLocalJWKSet({ keys: [jwk] }) };
  const index = (await import(dbPath)) as Record<string, unknown>;
  ShowcaseError = index.ShowcaseError as ErrorClass;
});
after(async () => {
  for (const { app } of harnesses) await app.close();
});
const sign = (sub: string) =>
  new SignJWT({ role: 'authenticated' })
    .setProtectedHeader({ alg: 'ES256', kid })
    .setSubject(sub)
    .setIssuer(issuer)
    .setAudience('authenticated')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(privateKey);
async function call(
  harness: Harness,
  sub: string | null,
  method: 'GET' | 'POST' | 'DELETE',
  url: string,
  payload?: unknown,
) {
  return harness.app.inject({
    method,
    url,
    headers: sub ? { authorization: `Bearer ${await sign(sub)}` } : {},
    ...(payload === undefined ? {} : { payload: payload as object }),
  });
}
const SHOWCASE = '/v1/community/showcase';
const entryId = randomUUID();
const reportBody = {
  alias: 'learner_b',
  reason: 'spam',
  details: 'Links to a scam',
};
const routes: ['GET' | 'POST' | 'DELETE', string, unknown?][] = [
  ['GET', SHOWCASE],
  ['GET', `${SHOWCASE}/mine`],
  ['POST', SHOWCASE, { submissionId: randomUUID() }],
  ['DELETE', `${SHOWCASE}/${entryId}`],
  ['POST', `${SHOWCASE}/${entryId}/report`, reportBody],
];
const code = (response: { json(): unknown }) =>
  (response.json() as { code?: string }).code;
const categories = (logs: string[]) =>
  logs
    .map((line) => (JSON.parse(line) as { category?: string }).category)
    .filter((c): c is string => typeof c === 'string');

test('#124 A14 A30: every showcase route is 401 without a token and 503 without a store', async () => {
  const fake = fakeShowcase();
  const harness = build({ showcase: fake.store });
  for (const [method, url, body] of routes)
    assert.equal(
      (await call(harness, null, method, url, body)).statusCode,
      401,
      `${method} ${url}`,
    );
  assert.equal(fake.calls.length, 0);
  const none = build({});
  for (const [method, url, body] of routes) {
    const response = await call(none, randomUUID(), method, url, body);
    assert.equal(response.statusCode, 503, `${method} ${url}`);
    assert.equal(code(response), 'service_unavailable');
  }
});

test('#124 A14 A30: GET /v1/community/showcase reads limit + 1 for the token user and answers the strict list', async () => {
  const fake = fakeShowcase();
  const harness = build({ showcase: fake.store });
  const user = randomUUID();
  const response = await call(
    harness,
    user,
    'GET',
    `${SHOWCASE}?userId=${randomUUID()}`,
  );
  assert.equal(response.statusCode, 200);
  const body = response.json() as { items: Row[]; hasMore: boolean };
  await parses('showcaseListResponseSchema', body);
  assert.equal(body.hasMore, false);
  const { id, ...rest } = body.items[1];
  assert.match(String(id), /^[0-9a-f-]{36}$/);
  assert.deepEqual(rest, {
    alias: 'learner_2',
    title: { ar: null, en: 'Portfolio' },
    url: 'https://github.com/learner/repo-2',
    publishedAt: published.toISOString(),
    mine: true,
  });
  assert.deepEqual(fake.calls[0].args, [user, 21, 0]);
  const paged = fakeShowcase({
    showcaseList: async () => Array.from({ length: 6 }, (_, i) => listRow(i)),
  });
  const second = build({ showcase: paged.store });
  const page = await call(second, user, 'GET', `${SHOWCASE}?limit=5&offset=10`);
  const pageBody = page.json() as { items: Row[]; hasMore: boolean };
  assert.equal(pageBody.items.length, 5);
  assert.equal(pageBody.hasMore, true);
  assert.deepEqual(paged.calls[0].args, [user, 6, 10]);
  for (const query of ['limit=0', 'limit=51', 'offset=-1'])
    assert.equal(
      (await call(second, user, 'GET', `${SHOWCASE}?${query}`)).statusCode,
      400,
      query,
    );
});

test('#124 A14 A30: GET /v1/community/showcase/mine maps each row with its entry or null', async () => {
  const fake = fakeShowcase();
  const harness = build({ showcase: fake.store });
  const response = await call(harness, randomUUID(), 'GET', `${SHOWCASE}/mine`);
  assert.equal(response.statusCode, 200);
  const body = response.json() as { items: Row[] };
  await parses('showcaseMineResponseSchema', body);
  assert.equal(body.items[0].entry, null);
  assert.deepEqual(body.items[0].title, { ar: null, en: 'Portfolio' });
  assert.equal((body.items[1].entry as Row).state, 'hidden');
  assert.equal(body.items[1].reviewedAt, published.toISOString());
});

test('#124 A14 A30: publish is 201 { id }, unpublish 204 even for an unknown id, report 204; the body user id never reaches the store', async () => {
  const id = randomUUID();
  const fake = fakeShowcase({ showcasePublish: async () => id });
  const harness = build({ showcase: fake.store });
  const user = randomUUID();
  const submissionId = randomUUID();
  const created = await call(harness, user, 'POST', SHOWCASE, { submissionId });
  assert.equal(created.statusCode, 201);
  assert.deepEqual(created.json(), { id });
  assert.equal(
    (await call(harness, user, 'DELETE', `${SHOWCASE}/${randomUUID()}`))
      .statusCode,
    204,
  );
  const reported = await call(
    harness,
    user,
    'POST',
    `${SHOWCASE}/${id}/report`,
    reportBody,
  );
  assert.equal(reported.statusCode, 204);
  const noDetails = await call(
    harness,
    user,
    'POST',
    `${SHOWCASE}/${id}/report`,
    {
      alias: 'learner_b',
      reason: 'other',
    },
  );
  assert.equal(noDetails.statusCode, 204);
  assert.deepEqual(
    fake.calls.map((c) => [c.method, ...c.args.slice(1)]),
    [
      ['showcasePublish', submissionId],
      ['showcaseUnpublish', fake.calls[1].args[1]],
      ['reportShowcaseEntry', id, 'spam', 'Links to a scam'],
      ['reportShowcaseEntry', id, 'other', null],
    ],
  );
  for (const c of fake.calls) assert.equal(c.args[0], user, c.method);
  const other = randomUUID();
  const extra = await call(harness, user, 'POST', SHOWCASE, {
    submissionId,
    userId: other,
  });
  assert.ok([201, 400].includes(extra.statusCode));
  assert.doesNotMatch(JSON.stringify(fake.calls), new RegExp(other));
});

test('#124 A14 A30: a bad body or query is 400 invalid_request and calls no store', async () => {
  const fake = fakeShowcase();
  const harness = build({ showcase: fake.store });
  for (const [method, url, body] of [
    ['POST', SHOWCASE, {}],
    ['POST', SHOWCASE, { submissionId: 'not-a-uuid' }],
    [
      'POST',
      `${SHOWCASE}/${entryId}/report`,
      { alias: 'learner_b', reason: 'rude' },
    ],
    [
      'POST',
      `${SHOWCASE}/${entryId}/report`,
      { alias: 'learner_b', reason: 'spam', details: 'x'.repeat(501) },
    ],
  ] as const) {
    const response = await call(harness, randomUUID(), method, url, body);
    assert.equal(
      response.statusCode,
      400,
      `${url} ${JSON.stringify(body).slice(0, 60)}`,
    );
    assert.equal(code(response), 'invalid_request');
  }
  assert.equal(fake.calls.length, 0);
});

test('#124 A14 A30 D9: store errors map to their statuses; not joined is community_suspended when the learner is suspended', async () => {
  const cases: [string, number, string][] = [
    ['showcase_not_eligible', 404, 'showcase_not_eligible'],
    ['showcase_entry_not_found', 404, 'showcase_entry_not_found'],
    ['showcase_removed', 409, 'showcase_removed'],
    ['showcase_hidden', 409, 'showcase_hidden'],
    ['showcase_on_hold', 409, 'showcase_on_hold'],
    ['community_invalid', 400, 'invalid_request'],
    ['unavailable', 503, 'service_unavailable'],
  ];
  for (const [error, status, answer] of cases) {
    const fake = fakeShowcase({
      showcasePublish: async () => {
        throw new ShowcaseError(error);
      },
    });
    const response = await call(
      build({ showcase: fake.store }),
      randomUUID(),
      'POST',
      SHOWCASE,
      {
        submissionId: randomUUID(),
      },
    );
    assert.equal(response.statusCode, status, error);
    assert.equal(code(response), answer, error);
  }
  for (const suspended of [false, true]) {
    const fake = fakeShowcase({
      showcaseList: async () => {
        throw new ShowcaseError('community_not_joined');
      },
      suspended: async () => suspended,
    });
    const response = await call(
      build({ showcase: fake.store }),
      randomUUID(),
      'GET',
      SHOWCASE,
    );
    assert.equal(response.statusCode, 403);
    assert.equal(
      code(response),
      suspended ? 'community_suspended' : 'community_not_joined',
    );
  }
  const failing = fakeShowcase({
    showcaseMine: async () => {
      throw new Error('boom');
    },
  });
  const harness = build({ showcase: failing.store });
  const broken = await call(harness, randomUUID(), 'GET', `${SHOWCASE}/mine`);
  assert.equal(broken.statusCode, 500);
  assert.equal(code(broken), 'internal_error');
  assert.deepEqual(categories(harness.logs), ['showcase_failed']);
});

test('#124 A14 A30: the three writes share one community-sized bucket of 30 per learner, before any store call', async () => {
  const fake = fakeShowcase();
  const harness = build({ showcase: fake.store });
  const user = randomUUID();
  for (let i = 0; i < 10; i++) {
    await call(harness, user, 'POST', SHOWCASE, { submissionId: randomUUID() });
    await call(harness, user, 'DELETE', `${SHOWCASE}/${randomUUID()}`);
    await call(
      harness,
      user,
      'POST',
      `${SHOWCASE}/${entryId}/report`,
      reportBody,
    );
  }
  assert.equal(fake.calls.length, 30);
  for (const [method, url, body] of routes.slice(2)) {
    const response = await call(harness, user, method, url, body);
    assert.equal(response.statusCode, 429, url);
    assert.equal(code(response), 'rate_limited');
    assert.ok(Number(response.headers['retry-after']) >= 1);
  }
  assert.equal(fake.calls.length, 30, 'no store call once limited');
  assert.equal(
    (await call(harness, user, 'GET', SHOWCASE)).statusCode,
    200,
    'reads are not limited',
  );
});

test('#124 A17 A30: no log line holds an alias, URL, reason, details or id', async () => {
  const user = randomUUID();
  const fake = fakeShowcase({
    reportShowcaseEntry: async () => {
      throw new Error(
        'learner_b https://github.com/learner/repo-9 Links to a scam',
      );
    },
    showcasePublish: async () => {
      throw new Error('boom');
    },
  });
  const harness = build({ showcase: fake.store });
  await call(
    harness,
    user,
    'POST',
    `${SHOWCASE}/${entryId}/report`,
    reportBody,
  );
  const submissionId = randomUUID();
  await call(harness, user, 'POST', SHOWCASE, { submissionId });
  const text = harness.logs.join('\n');
  for (const secret of [
    'learner_b',
    'github.com',
    'Links to a scam',
    'spam',
    user,
    submissionId,
  ])
    assert.equal(text.includes(secret), false, `log holds ${secret}`);
  for (const line of harness.logs.filter((l) => l.includes('"category"')))
    assert.equal(
      line.includes(entryId),
      false,
      'no entry id in a category line',
    );
  assert.deepEqual(categories(harness.logs), [
    'showcase_failed',
    'showcase_failed',
  ]);
});

// --- A16: GET /v1/community -------------------------------------------------------

test('#124 A16 D9: GET /v1/community adds suspended: true only when the store says so, and never fails because of it', async () => {
  const user = randomUUID();
  const on = await call(
    build({
      community: fakeCommunity(),
      showcase: fakeShowcase({ suspended: async () => true }).store,
    }),
    user,
    'GET',
    '/v1/community',
  );
  assert.equal(on.statusCode, 200);
  assert.equal((on.json() as Row).suspended, true);
  await parses('communityStatusSchema', on.json());
  const off = await call(
    build({ community: fakeCommunity(), showcase: fakeShowcase().store }),
    user,
    'GET',
    '/v1/community',
  );
  assert.equal(off.statusCode, 200);
  assert.equal('suspended' in (off.json() as Row), false);
  for (const failure of [
    () => new ShowcaseError('unavailable'),
    () =>
      Object.assign(new Error('Failed query'), {
        cause: Object.assign(new Error('function does not exist'), {
          code: '42883',
        }),
      }),
  ]) {
    const harness = build({
      community: fakeCommunity(),
      showcase: fakeShowcase({
        suspended: async () => {
          throw failure();
        },
      }).store,
    });
    const response = await call(harness, user, 'GET', '/v1/community');
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), {
      joined: true,
      alias: 'learner_a',
      invitation_eligible: true,
    });
    assert.deepEqual(categories(harness.logs), [
      'community_suspension_check_failed',
    ]);
  }
  const plain = await call(
    build({ community: fakeCommunity() }),
    user,
    'GET',
    '/v1/community',
  );
  assert.equal(plain.statusCode, 200, 'no showcase store');
});

// --- A18: wiring -----------------------------------------------------------------

const read = (relative: string) =>
  readFileSync(new URL(`../../../${relative}`, import.meta.url), 'utf8');

test('#124 A18: index.ts creates the store and app.ts registers both modules after the unchanged community registration', () => {
  const index = read('apps/api/src/index.ts');
  assert.match(index, /showcase:\s*database\s*&&\s*createShowcaseStore\(/);
  const app = read('apps/api/src/app.ts');
  // #123 (friend challenges) passes the preferences store to the community
  // routes; the call is otherwise unchanged.
  const community = app.indexOf(
    'registerCommunity(v1, community, preferences);',
  );
  assert.ok(
    community >= 0,
    'registerCommunity(v1, community, preferences) unchanged',
  );
  assert.ok(
    app.indexOf('registerShowcase(v1') > community,
    'registerShowcase after',
  );
  assert.ok(
    app.indexOf('registerModeration(v1') > community,
    'registerModeration after',
  );
  const limits = read('apps/api/src/write-limit.ts');
  assert.match(limits, /export const MODERATION_WRITES_PER_WINDOW = 30;/);
});

// --- A30: isolation against the fixture database -----------------------------------

test('#124 A30: with the real store, a member sees another member entry, cannot delete it, a non-member is community_not_joined, and a suspended owner can still unpublish', async () => {
  const database = await createTestDatabase();
  try {
    const index = (await import(dbPath)) as Record<
      string,
      (db: unknown) => unknown
    >;
    const q = (text: string, params: unknown[] = []) =>
      database.client.query<Row>(text, params);
    const id = async (text: string, params: unknown[]) =>
      String((await q(text, params)).rows[0].id);
    const track = await id(
      "insert into public.tracks (key) values ('front-end') returning id",
      [],
    );
    const version = await id(
      "insert into public.content_versions (track_id, label) values ($1, 'v1') returning id",
      [track],
    );
    const stage = await id(
      `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
        values ($1, 'projects', 1, 'Projects') returning id`,
      [version],
    );
    const item = await id(
      `insert into public.content_items (stage_version_id, content_version_id, item_key, kind, position, title_en)
        values ($1, $2, 'project.portfolio', 'project', 1, 'Portfolio') returning id`,
      [stage, version],
    );
    await q(
      "update public.content_versions set status = 'published' where id = $1",
      [version],
    );
    const { userA, userB } = database;
    for (const [user, alias] of [
      [userA, 'iso_alpha'],
      [userB, 'iso_bravo'],
    ]) {
      await q('insert into public.community_consent (user_id) values ($1)', [
        user,
      ]);
      await q(
        'insert into public.public_aliases (user_id, alias) values ($1, $2)',
        [user, alias],
      );
    }
    const submission = await id(
      `insert into public.assignment_submissions
        (user_id, content_version_id, content_item_id, stage_version_id, status,
         evidence_source, verification_status, github_url)
        values ($1, $2, $3, $4, 'submitted', 'github_url', 'unverified', 'https://github.com/alpha/site') returning id`,
      [userA, version, item, stage],
    );
    await q(
      `insert into public.manual_reviews
        (user_id, submission_id, reason, state, due_at, finalized_at, rubric_version_id,
         config_version, scores, total, verdict, claimed_at)
        values ($1, $2, 'project_submission', 'finalized', now(), now(),
          (select id from public.review_rubric_versions where version = 1), 1, '{}', 80, 'pass', now())`,
      [userA, submission],
    );
    const harness = build({ showcase: index.createShowcaseStore(database.db) });
    const created = await call(harness, userA, 'POST', SHOWCASE, {
      submissionId: submission,
    });
    assert.equal(created.statusCode, 201);
    const entry = (created.json() as { id: string }).id;
    const seen = (await call(harness, userB, 'GET', SHOWCASE)).json() as {
      items: Row[];
    };
    assert.deepEqual(
      seen.items.map((i) => [i.alias, i.url, i.mine]),
      [['iso_alpha', 'https://github.com/alpha/site', false]],
    );
    assert.equal(
      (await call(harness, userB, 'DELETE', `${SHOWCASE}/${entry}`)).statusCode,
      204,
    );
    const still = (await call(harness, userA, 'GET', SHOWCASE)).json() as {
      items: Row[];
    };
    assert.deepEqual(
      still.items.map((i) => [i.id, i.mine]),
      [[entry, true]],
    );
    const theft = await call(harness, userB, 'POST', SHOWCASE, {
      submissionId: submission,
    });
    assert.equal(theft.statusCode, 404);
    const outsider = randomUUID();
    await q('insert into auth.users (id) values ($1)', [outsider]);
    const response = await call(harness, outsider, 'GET', SHOWCASE);
    assert.equal(response.statusCode, 403);
    assert.equal(code(response), 'community_not_joined');
    // A suspended learner can still unpublish their own entry (owner Q3).
    await q('insert into community_private.suspensions (user_id) values ($1)', [
      userA,
    ]);
    const listed = await call(harness, userA, 'GET', SHOWCASE);
    assert.equal(code(listed), 'community_suspended', 'reads stay closed');
    const removed = await call(
      harness,
      userA,
      'DELETE',
      `${SHOWCASE}/${entry}`,
    );
    assert.equal(removed.statusCode, 204, 'a suspended learner unpublishes');
    const left = await q(
      'select count(*)::int n from community_private.showcase_entries where id = $1',
      [entry],
    );
    assert.equal(left.rows[0].n, 0, 'the entry is gone');
  } finally {
    await database.close();
  }
});

test('#124 A30 D4: with the real store, a suspended or withdrawn learner gets 200 from GET /mine with only their own entries; a never-joined learner is 403 and anonymous 401', async () => {
  const database = await createTestDatabase();
  try {
    const index = (await import(dbPath)) as Record<
      string,
      (db: unknown) => unknown
    >;
    const q = (text: string, params: unknown[] = []) =>
      database.client.query<Row>(text, params);
    const id = async (text: string, params: unknown[]) =>
      String((await q(text, params)).rows[0].id);
    const track = await id(
      "insert into public.tracks (key) values ('front-end') returning id",
      [],
    );
    const version = await id(
      "insert into public.content_versions (track_id, label) values ($1, 'v1') returning id",
      [track],
    );
    const stage = await id(
      `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
        values ($1, 'projects', 1, 'Projects') returning id`,
      [version],
    );
    const item = await id(
      `insert into public.content_items (stage_version_id, content_version_id, item_key, kind, position, title_en)
        values ($1, $2, 'project.portfolio', 'project', 1, 'Portfolio') returning id`,
      [stage, version],
    );
    await q(
      "update public.content_versions set status = 'published' where id = $1",
      [version],
    );
    const passedSubmission = async (user: string, repo: string) => {
      const submission = await id(
        `insert into public.assignment_submissions
          (user_id, content_version_id, content_item_id, stage_version_id, status,
           evidence_source, verification_status, github_url)
          values ($1, $2, $3, $4, 'submitted', 'github_url', 'unverified', $5) returning id`,
        [user, version, item, stage, `https://github.com/${repo}/site`],
      );
      await q(
        `insert into public.manual_reviews
          (user_id, submission_id, reason, state, due_at, finalized_at, rubric_version_id,
           config_version, scores, total, verdict, claimed_at)
          values ($1, $2, 'project_submission', 'finalized', now(), now(),
            (select id from public.review_rubric_versions where version = 1), 1, '{}', 80, 'pass', now())`,
        [user, submission],
      );
      return submission;
    };
    const { userA, userB } = database;
    const userC = randomUUID();
    await q('insert into auth.users (id) values ($1)', [userC]);
    for (const [user, alias] of [
      [userA, 'mine_alpha'],
      [userB, 'mine_bravo'],
      [userC, 'mine_charlie'],
    ]) {
      await q('insert into public.community_consent (user_id) values ($1)', [
        user,
      ]);
      await q(
        'insert into public.public_aliases (user_id, alias) values ($1, $2)',
        [user, alias],
      );
    }
    const harness = build({ showcase: index.createShowcaseStore(database.db) });
    const share = async (user: string, repo: string) => {
      const created = await call(harness, user, 'POST', SHOWCASE, {
        submissionId: await passedSubmission(user, repo),
      });
      assert.equal(created.statusCode, 201);
      return (created.json() as { id: string }).id;
    };
    const entryA = await share(userA, 'alpha');
    const entryB = await share(userB, 'bravo');
    const entryC = await share(userC, 'charlie');
    const mineOf = async (user: string | null) =>
      call(harness, user, 'GET', `${SHOWCASE}/mine`);
    const entryIds = (response: { json(): unknown }) =>
      (response.json() as { items: Row[] }).items.map(
        (i) => (i.entry as Row | null)?.id ?? null,
      );

    // Suspended: 200, their own entry only, nothing about anyone else.
    await q('insert into community_private.suspensions (user_id) values ($1)', [
      userA,
    ]);
    const suspended = await mineOf(userA);
    assert.equal(suspended.statusCode, 200, 'a suspended learner lists');
    await parses('showcaseMineResponseSchema', suspended.json());
    assert.deepEqual(entryIds(suspended), [entryA]);
    const text = suspended.body;
    for (const other of [entryB, entryC, 'mine_bravo', 'mine_charlie', userB])
      assert.equal(text.includes(other), false, 'nothing about others');
    assert.equal(text.includes(userA), false, 'no user id');
    assert.equal(
      code(await call(harness, userA, 'GET', SHOWCASE)),
      'community_suspended',
      'the showcase list stays closed',
    );
    assert.equal(
      (await call(harness, userA, 'DELETE', `${SHOWCASE}/${entryA}`))
        .statusCode,
      204,
    );
    assert.deepEqual(entryIds(await mineOf(userA)), [null], 'unpublished');

    // Withdrawn: 200, their own entry only.
    await q(
      'update public.community_consent set withdrawn_at = now() where user_id = $1',
      [userC],
    );
    const withdrawn = await mineOf(userC);
    assert.equal(withdrawn.statusCode, 200, 'a withdrawn learner lists');
    assert.deepEqual(entryIds(withdrawn), [entryC]);
    assert.equal(withdrawn.body.includes(entryB), false);

    // A member still sees only their own.
    assert.deepEqual(entryIds(await mineOf(userB)), [entryB]);

    // Never joined: 403; anonymous: 401.
    const outsider = randomUUID();
    await q('insert into auth.users (id) values ($1)', [outsider]);
    const refused = await mineOf(outsider);
    assert.equal(refused.statusCode, 403);
    assert.equal(code(refused), 'community_not_joined');
    const anonymous = await mineOf(null);
    assert.equal(anonymous.statusCode, 401);
    assert.equal(anonymous.body.includes(entryB), false);
  } finally {
    await database.close();
  }
});
