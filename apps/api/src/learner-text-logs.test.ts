import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, test } from 'node:test';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
} from 'jose';
import { createApp, type AppOptions } from './app.js';

// #39 (39a) AC16, "No notes or answers logged": the routes that take
// text a learner typed never write it to a log line, on success, on a
// refusal and when the store fails with an error that repeats the value
// (as a database error detail can). Each route gets a sentinel:
//   PUT  /v1/lessons/:id/notes              note body
//   POST /v1/placement/attempts/:id/submit  placement answer
//   POST /v1/submissions                    GitHub URL
//   PUT  /v1/assignments/:id/draft          code draft html and css (#126 AC15)
// The stores are stubs, so only the API's own logging is under test.
const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
const noteSentinel = 'NOTE-SENTINEL-7f3c my private reflection';
const answerSentinel = 'ANSWER-SENTINEL-91ab the box model has four layers';
const urlOwner = 'sentinel-owner-4d2e';
const githubSentinel = `https://github.com/${urlOwner}/sentinel-repo-4d2e`;
const draftHtmlSentinel = '<p>DRAFT-HTML-SENTINEL-2b9e my markup</p>';
const draftCssSentinel = '.DRAFT-CSS-SENTINEL-5c1a { color: red; }';
const sentinels = [
  noteSentinel,
  answerSentinel,
  urlOwner,
  'sentinel-repo-4d2e',
  'DRAFT-HTML-SENTINEL-2b9e',
  'DRAFT-CSS-SENTINEL-5c1a',
];
let privateKey: CryptoKey;
let auth: AppOptions['auth'];

type App = ReturnType<typeof createApp>;
const loose = (options: Record<string, unknown>) =>
  options as unknown as AppOptions;

before(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: 'ES256' };
  auth = { issuer, keys: createLocalJWKSet({ keys: [jwk] }) };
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

const attempt = (id: string) => ({
  id,
  stageKey: 'html',
  assessmentRevision: 1,
  configVersion: 1,
  theoryScore: 75,
  practicalScore: null,
  overallScore: null,
  verdict: null,
  thresholds: { overall: 70, theory: 60, practical: 60 },
  retryEligibleAt: null,
  startedAt: new Date('2026-06-01T10:00:00Z'),
  submittedAt: new Date('2026-06-01T10:20:00Z'),
});

// mode 'ok': the store succeeds; 'fail': it throws an error holding the text.
function appWith(mode: 'ok' | 'fail', log: string[]) {
  const fail = (text: string) => async () => {
    throw new Error(`insert failed: value ${text} violates a check`);
  };
  return createApp(
    loose({
      auth,
      logStream: { write: (line: string) => void log.push(line) },
      notes: {
        get: async () => ({ outcome: 'not_found' }),
        save:
          mode === 'ok'
            ? async (_user: string, _id: string, body: { text: string }) => ({
                outcome: 'ok',
                note: {
                  text: body.text,
                  version: 1,
                  reviewLater: false,
                  updatedAt: new Date('2026-06-01T10:00:00Z'),
                },
              })
            : fail(noteSentinel),
      },
      placement: {
        submit:
          mode === 'ok'
            ? async (_user: string, id: string) => ({
                outcome: 'ok',
                attempt: attempt(id),
              })
            : fail(answerSentinel),
      },
      drafts: {
        get: async () => ({ outcome: 'not_found' }),
        save:
          mode === 'ok'
            ? async (
                _user: string,
                _id: string,
                body: { html: string; css: string },
              ) => ({
                outcome: 'ok',
                draft: {
                  html: body.html,
                  css: body.css,
                  version: 1,
                  updatedAt: new Date('2026-06-01T10:00:00Z'),
                },
              })
            : fail(`${draftHtmlSentinel} ${draftCssSentinel}`),
      },
      assignments: {
        submit:
          mode === 'ok'
            ? async () => ({
                outcome: 'ok',
                submission: {
                  id: randomUUID(),
                  assignmentKey: 'html.assignment-01',
                  status: 'submitted',
                  evidenceSource: 'github_url',
                  verificationStatus: 'unverified',
                  githubUrl: githubSentinel,
                  submittedAt: new Date('2026-06-01T10:00:00Z'),
                },
              })
            : fail(githubSentinel),
      },
    }),
  );
}

async function send(
  app: App,
  method: 'PUT' | 'POST',
  url: string,
  payload: unknown,
  headers: Record<string, string> = {},
) {
  return app.inject({
    method,
    url,
    payload: payload as object,
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${await sign(randomUUID())}`,
      ...headers,
    },
  });
}
const note = (app: App, body: unknown) =>
  send(app, 'PUT', '/v1/lessons/html.lesson-01/notes', body);
const answers = (app: App, body: unknown) =>
  send(app, 'POST', `/v1/placement/attempts/${randomUUID()}/submit`, body);
const submission = (app: App, body: unknown) =>
  send(app, 'POST', '/v1/submissions', body, {
    'idempotency-key': `key-${randomUUID()}`,
  });
const draft = (app: App, body: unknown) =>
  send(app, 'PUT', '/v1/assignments/html.assignment-01/draft', body);
const assertClean = (log: string[], label: string) => {
  assert.ok(log.length > 0, `${label}: logs were captured`);
  const logged = log.join('\n');
  for (const sentinel of sentinels)
    assert.ok(!logged.includes(sentinel), `${label}: log holds ${sentinel}`);
};

test('AC16: a sentinel note body never reaches a log line', async () => {
  const body = { text: noteSentinel, reviewLater: true, baseVersion: 0 };
  const ok: string[] = [];
  const saved = await note(appWith('ok', ok), body);
  assert.equal(saved.statusCode, 200, saved.body);
  assertClean(ok, 'note saved');
  const failed: string[] = [];
  const res = await note(appWith('fail', failed), body);
  assert.equal(res.statusCode, 500, res.body);
  assert.ok(!res.body.includes(noteSentinel), 'no echo on failure');
  assertClean(failed, 'note store failure');
  const refused: string[] = [];
  const invalid = await note(appWith('ok', refused), {
    ...body,
    baseVersion: noteSentinel,
  });
  assert.equal(invalid.statusCode, 400);
  assert.ok(!invalid.body.includes(noteSentinel), 'no echo on 400');
  assertClean(refused, 'note refused');
});

test('AC16: a sentinel placement answer never reaches a log line', async () => {
  const body = {
    answers: [{ questionKey: 'box-model', answer: answerSentinel }],
  };
  const ok: string[] = [];
  const submitted = await answers(appWith('ok', ok), body);
  assert.equal(submitted.statusCode, 200, submitted.body);
  assert.ok(!submitted.body.includes(answerSentinel), 'answer not returned');
  assertClean(ok, 'answers submitted');
  const failed: string[] = [];
  const res = await answers(appWith('fail', failed), body);
  assert.equal(res.statusCode, 500, res.body);
  assert.ok(!res.body.includes(answerSentinel), 'no echo on failure');
  assertClean(failed, 'placement store failure');
  const refused: string[] = [];
  const invalid = await answers(appWith('ok', refused), {
    answers: [{ questionKey: 'Box Model', answer: answerSentinel }],
  });
  assert.equal(invalid.statusCode, 400);
  assert.ok(!invalid.body.includes(answerSentinel), 'no echo on 400');
  assertClean(refused, 'answers refused');
});

test('AC16: a sentinel GitHub URL never reaches a log line', async () => {
  const body = {
    assignmentKey: 'html.assignment-01',
    githubUrl: githubSentinel,
  };
  const ok: string[] = [];
  const created = await submission(appWith('ok', ok), body);
  assert.equal(created.statusCode, 201, created.body);
  assertClean(ok, 'submission created');
  const failed: string[] = [];
  const res = await submission(appWith('fail', failed), body);
  assert.equal(res.statusCode, 500, res.body);
  assert.ok(!res.body.includes(urlOwner), 'no echo on failure');
  assertClean(failed, 'submission store failure');
  const refused: string[] = [];
  const invalid = await submission(appWith('ok', refused), {
    ...body,
    githubUrl: `${githubSentinel} not a url`,
  });
  assert.equal(invalid.statusCode, 400);
  assert.ok(!invalid.body.includes(urlOwner), 'no echo on 400');
  assertClean(refused, 'submission refused');
});

test('#126 AC15: a sentinel code draft (html and css) never reaches a log line', async () => {
  const body = {
    html: draftHtmlSentinel,
    css: draftCssSentinel,
    baseVersion: 0,
  };
  const ok: string[] = [];
  const saved = await draft(appWith('ok', ok), body);
  assert.equal(saved.statusCode, 200, saved.body);
  assertClean(ok, 'draft saved');
  const failed: string[] = [];
  const res = await draft(appWith('fail', failed), body);
  assert.equal(res.statusCode, 500, res.body);
  assert.ok(!res.body.includes('DRAFT-HTML-SENTINEL'), 'no html echo');
  assert.ok(!res.body.includes('DRAFT-CSS-SENTINEL'), 'no css echo');
  assertClean(failed, 'draft store failure');
  const refused: string[] = [];
  const invalid = await draft(appWith('ok', refused), {
    ...body,
    baseVersion: draftHtmlSentinel,
  });
  assert.equal(invalid.statusCode, 400);
  assert.ok(!invalid.body.includes('DRAFT-HTML-SENTINEL'), 'no echo on 400');
  assertClean(refused, 'draft refused');
  const extra: string[] = [];
  const unknown = await draft(appWith('ok', extra), {
    ...body,
    userId: draftCssSentinel,
  });
  assert.equal(unknown.statusCode, 400);
  assert.ok(!unknown.body.includes('DRAFT-CSS-SENTINEL'), 'no echo on 400');
  assertClean(extra, 'draft with an extra field');
});

// #128 (36c) AC20: the certificate share routes. The printed name and the
// share code are the learner's; neither reaches a log line on success, on
// a refusal or when the store fails with an error that repeats them.
//   PUT /v1/certificates/me/share     share code (generated, returned)
//   GET /v1/certificates/me           printed name, share code
//   GET /v1/certificates/share/:code  printed name (public), share code (URL)
const nameSentinel = 'NAMESENTINEL Bahaa';
const shareSample = 'sentnpqrstvwxyz012345678';
const verifySample = '0123456789abcdefghjkmnpqrstvwxyz';
function certificateApp(mode: 'ok' | 'fail', log: string[], learner: string) {
  const row = {
    verificationCode: verifySample,
    printedName: nameSentinel,
    status: 'active' as const,
    issuedAt: new Date('2026-12-10T09:30:00Z'),
    revokedAt: null,
  };
  const link = {
    shareCode: shareSample,
    sharedAt: new Date('2026-12-15T08:00:00Z'),
  };
  const broken = async () => {
    throw new Error(
      `query failed: ${learner} ${nameSentinel} ${shareSample} ${verifySample}`,
    );
  };
  return createApp(
    loose({
      auth,
      logStream: { write: (line: string) => void log.push(line) },
      generateShareCode: () => shareSample,
      progress: {
        completion: async () => ({
          completion: { full: { completed: 1, required: 1, percent: 100 } },
        }),
      },
      certificates:
        mode === 'ok'
          ? {
              get: async () => ({ ...row, share: link }),
              find: async () => row,
              setShare: async (_u: string, enabled: boolean) =>
                enabled ? link : null,
              viewShared: async (code: string) =>
                code === shareSample
                  ? {
                      status: 'active',
                      printedName: nameSentinel,
                      issuedAt: row.issuedAt,
                    }
                  : null,
              verify: async () => null,
            }
          : {
              get: broken,
              find: broken,
              setShare: broken,
              viewShared: broken,
              verify: broken,
            },
    }),
  );
}

test('#128 AC20: a printed name and a share code never reach a log line', async () => {
  for (const mode of ['ok', 'fail'] as const) {
    const log: string[] = [];
    const learner = randomUUID();
    const app = certificateApp(mode, log, learner);
    const token = await sign(learner);
    try {
      const responses = [
        await app.inject({
          method: 'PUT',
          url: '/v1/certificates/me/share',
          // #128 round 5: the switch names the certificate the page showed.
          payload: { enabled: true, verificationCode: verifySample },
          headers: { authorization: `Bearer ${token}` },
        }),
        await app.inject({
          method: 'GET',
          url: '/v1/certificates/me',
          headers: { authorization: `Bearer ${token}` },
        }),
        await app.inject({
          method: 'GET',
          url: `/v1/certificates/share/${shareSample}`,
        }),
        await app.inject({
          method: 'GET',
          url: `/v1/certificates/share/${shareSample.toUpperCase()}/`,
        }),
        await app.inject({
          method: 'PUT',
          url: '/v1/certificates/me/share',
          payload: { enabled: shareSample },
          headers: { authorization: `Bearer ${token}` },
        }),
      ];
      if (mode === 'ok') {
        assert.equal(responses[0].statusCode, 200, responses[0].body);
        assert.equal(responses[2].statusCode, 200, responses[2].body);
      } else {
        assert.equal(responses[0].statusCode, 500, responses[0].body);
        assert.equal(responses[2].statusCode, 500, responses[2].body);
        for (const res of responses) {
          assert.ok(!res.body.includes(nameSentinel), 'no name echo');
          assert.ok(!res.body.includes(learner), 'no user id echo');
        }
      }
      assert.equal(responses[4].statusCode, 400, 'non-boolean refused');
      assert.ok(!responses[4].body.includes(shareSample), 'no echo on 400');
      assert.ok(!responses[2].body.includes(shareSample), 'no share code echo');
    } finally {
      await app.close();
    }
    assert.ok(log.length > 0, `${mode}: logs were captured`);
    const logged = log.join('\n');
    for (const secret of [
      'NAMESENTINEL',
      shareSample,
      shareSample.toUpperCase(),
      verifySample,
      learner,
    ])
      assert.ok(!logged.includes(secret), `${mode}: log holds ${secret}`);
    assert.ok(
      logged.includes('/v1/certificates/share/sent'),
      `${mode}: the share path is logged cut to 4 characters`,
    );
  }
});
