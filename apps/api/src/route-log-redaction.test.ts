import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { before, test } from 'node:test';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
} from 'jose';
import { createApp, type AppOptions } from './app.js';

// #40 40e (4): log redaction across every route. Each route is called with a
// valid token (whose email is a sentinel), learner text in the body and a
// cookie; every store fails the way the database does: a DrizzleQueryError
// whose SQL and parameters carry the user id, the note text and the answer
// (the #208 failure() helper keeps only the cause's message for that
// wrapper). No log line may hold the bearer token, the user id, the email,
// the cookie, the note text or the answer.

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

const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
const email = 'route-log-sentinel@example.com';
const noteText = 'NOTE-TEXT-SENTINEL-41c7';
const answerText = 'ANSWER-TEXT-SENTINEL-9b2e';
const cookie = 'COOKIE-SENTINEL-77d1';
let privateKey: CryptoKey;
let auth: AppOptions['auth'];
before(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: 'ES256' };
  auth = { issuer, keys: createLocalJWKSet({ keys: [jwk] }) };
});
const sign = (sub: string) =>
  new SignJWT({ role: 'authenticated', email })
    .setProtectedHeader({ alg: 'ES256', kid })
    .setSubject(sub)
    .setIssuer(issuer)
    .setAudience('authenticated')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(privateKey);

const storeKeys = [
  'contentAdmin',
  'profiles',
  'preferences',
  'roadmap',
  'releaseHistory',
  'lessonProgress',
  'lessons',
  'notes',
  'drafts',
  'assignments',
  'progress',
  'placement',
  'placementPractical',
  'studySessions',
  'gradingJobs',
  'manualReviews',
  'habits',
  'streak',
  'challenges',
  'rewards',
  'community',
  'showcase',
  'certificates',
  'adminRoles',
  'adminActions',
  'gradingQueue',
  'notifications',
  'analytics',
  'planner',
  'milestones',
  'dataExport',
] as const;
function failingStores(userId: string) {
  const reached = new Set<string>();
  const options: Record<string, unknown> = {};
  for (const name of storeKeys)
    options[name] = new Proxy(
      {},
      {
        get: (_, key) => {
          if (key === 'then' || typeof key === 'symbol') return undefined;
          return async () => {
            reached.add(name);
            throw new DrizzleQueryError(
              `select '${noteText}', '${answerText}' from learner where id = $1`,
              [userId, noteText, answerText, email],
              new Error('connection lost'),
            );
          };
        },
      },
    );
  return { options: options as Partial<AppOptions>, reached };
}

// Bodies that pass validation on the routes that carry learner text, so the
// text reaches the failing store; every other write gets a body holding the
// same text in common field names.
const textBodies: Record<string, unknown> = {
  'PUT /v1/lessons/:id/notes': {
    text: noteText,
    reviewLater: false,
    baseVersion: 0,
  },
  'PUT /v1/assignments/:id/draft': {
    html: noteText,
    css: answerText,
    script: noteText,
    baseVersion: 0,
  },
  'POST /v1/placement/attempts/:id/submit': {
    answers: [{ questionKey: 'q-one', answer: answerText }],
  },
  'POST /v1/placement/attempts/:id/practical': {
    answers: [{ questionKey: 'q-one', text: answerText }],
  },
  'PUT /v1/manual-reviews/:id/scores': {
    scores: { layout: 3 },
    feedback: noteText,
  },
  'POST /v1/community/reports': {
    alias: 'someone_else',
    reason: 'other',
    details: noteText,
  },
};
const anyBody = {
  text: noteText,
  body: noteText,
  answer: answerText,
  answers: [{ questionKey: 'q-one', answer: answerText, text: answerText }],
  details: noteText,
  reason: noteText,
  feedback: noteText,
};
const params: Record<string, string> = {
  code: 'ABCD1234ABCD1234ABCDABCD',
  alias: 'someone_else',
  trackKey: 'front-end',
  lessonKey: 'html.lesson-01',
  stageId: 'html',
  id: 'html.lesson-01',
};

function inventory(app: ReturnType<typeof createApp>) {
  const stack: string[] = [];
  const routes: string[] = [];
  for (const line of app.printRoutes({ commonPrefix: false }).split('\n')) {
    const match = /^([│ ]*)[├└]── (\S+)(?: \(([^)]+)\))?$/.exec(line);
    if (!match) continue;
    stack.length = match[1].length / 4;
    stack.push(match[2]);
    for (const method of (match[3] ?? '').split(', ').filter(Boolean))
      if (method !== 'HEAD') routes.push(`${method} ${stack.join('')}`);
  }
  return routes;
}

test('40e: no route logs the token, the user id, the email, the cookie, the note text or the answer', async () => {
  const userId = randomUUID();
  const token = await sign(userId);
  const log: string[] = [];
  const { options, reached } = failingStores(userId);
  const app = createApp({
    auth,
    logStream: { write: (line: string) => void log.push(line) },
    ...options,
  });
  await app.ready();
  const routes = inventory(app);
  assert.ok(routes.length >= 112);
  const statuses = new Map<string, number>();
  for (const route of routes) {
    const [method, pattern] = route.split(' ') as [string, string];
    // An :id is a uuid on most routes and a content key on lessons and
    // assignments; both shapes are tried.
    for (const idShape of ['uuid', 'key']) {
      const url = pattern.replace(/:([A-Za-z]+)/g, (_, name: string) =>
        name === 'id' || name === 'attemptId' || name === 'jobId'
          ? idShape === 'uuid'
            ? randomUUID()
            : params.id
          : (params[name] ?? randomUUID()),
      );
      const res = await app.inject({
        method: method as 'GET',
        url,
        headers: {
          authorization: `Bearer ${token}`,
          cookie: `sb-access-token=${cookie}`,
        },
        payload:
          method === 'GET' || method === 'DELETE'
            ? undefined
            : (textBodies[route] ?? anyBody),
      });
      statuses.set(`${route} ${idShape}`, res.statusCode);
      assert.ok(!res.body.includes(noteText), `${route}: body echoes text`);
      assert.ok(!res.body.includes(answerText), `${route}: body echoes answer`);
    }
  }
  const text = log.join('\n');
  assert.ok(log.length > routes.length, 'every route logged');
  for (const [label, secret] of [
    ['token', token],
    ['token payload', token.split('.')[1] ?? token],
    ['user id', userId],
    ['email', email],
    ['cookie', cookie],
    ['note text', noteText],
    ['answer', answerText],
  ] as const)
    assert.ok(!text.includes(secret), `a log line holds the ${label}`);
  // The failures did reach the stores, so the error paths were exercised.
  assert.ok(reached.size >= 20, `stores reached: ${[...reached].join(', ')}`);
  for (const name of ['notes', 'drafts', 'placement', 'placementPractical'])
    assert.ok(reached.has(name), `${name} was reached with learner text`);
  assert.ok(
    [...statuses.values()].some((status) => status === 500),
    'store failures answered 500',
  );
  await app.close();
});
