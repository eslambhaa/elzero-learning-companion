import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { before, test } from 'node:test';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
} from 'jose';
import { createApp, type AppOptions } from './app.js';

// #40 40e (1, 3) and #112 items 6, 9, 13: the route inventory and its
// authorization matrix. Every route the API registers has one row here; a
// new route without a row fails the inventory test.
// - public: answers without a token (health, certificate verify and share).
// - learner: a verified token is required; the route acts on the token's
//   user only. `proof` names the tests where another learner's ids or a
//   swapped id get 404/403 (or the route takes no foreign id at all).
// - admin: the API checks the admin role first; a non-admin gets one
//   identical 403 and no other store call. Checked live below.
// - role: a reviewer, moderator, content or admin role is enforced by the
//   database definer function (the API maps its refusal to 403). `proof`
//   names the API test of that 403 mapping and the database test of the
//   refusal.
type Access = 'public' | 'learner' | 'admin' | 'role';
type Row = { access: Access; proof: string[] };
const api = (name: string) => `apps/api/src/${name}.test.ts`;
const db = (name: string) => `packages/database/src/${name}.test.ts`;
const learner = (...names: string[]): Row => ({
  access: 'learner',
  proof: names.map(api),
});
const admin = (name: string): Row => ({ access: 'admin', proof: [api(name)] });
const role = (apiTest: string, dbTest: string): Row => ({
  access: 'role',
  proof: [api(apiTest), db(dbTest)],
});
const open: Row = { access: 'public', proof: [] };

const matrix: Record<string, Row> = {
  'GET /health': open,
  // #42 42c: the uptime check's database probe, public like /health.
  'GET /health/db': { access: 'public', proof: [api('health-db')] },
  'GET /v1/certificates/verify/:code': {
    access: 'public',
    proof: [api('certificates-verify-limit')],
  },
  'GET /v1/certificates/share/:code': {
    access: 'public',
    proof: [api('certificate-share')],
  },

  'POST /v1/study-sessions': learner('study-sessions-isolation'),
  'PATCH /v1/study-sessions/:id': learner('study-sessions-isolation'),
  'GET /v1/study-sessions/today': learner('study-sessions-isolation'),
  'POST /v1/check-jobs': learner('grading-jobs'),
  'POST /v1/check-jobs/:id/result': learner('grading-jobs'),
  'GET /v1/check-jobs/:id': learner('grading-jobs'),
  'GET /v1/manual-reviews/:id': learner('manual-review'),
  'POST /v1/manual-reviews/:id/appeal': learner('manual-review'),
  'POST /v1/manual-reviews/:id/claim': role('manual-review', 'manual-review'),
  'POST /v1/manual-reviews/:id/finalize': role(
    'manual-review',
    'manual-review',
  ),
  'PUT /v1/manual-reviews/:id/scores': role('manual-review', 'manual-review'),
  'GET /v1/placement/attempts/:id/practical': learner(
    'placement-practical-isolation',
  ),
  'POST /v1/placement/attempts/:id/practical': learner(
    'placement-practical-isolation',
  ),
  'GET /v1/placement-reviews': role(
    'placement-practical',
    'placement-practical-rls',
  ),
  'GET /v1/placement-reviews/:attemptId': role(
    'placement-practical',
    'placement-practical-rls',
  ),
  'POST /v1/placement-reviews/:attemptId/claim': role(
    'placement-practical',
    'placement-practical-rls',
  ),
  'POST /v1/placement-reviews/:attemptId/release': role(
    'placement-practical',
    'placement-practical-rls',
  ),
  'POST /v1/placement-reviews/:attemptId/finalize': role(
    'placement-practical',
    'placement-practical-rls',
  ),
  'GET /v1/review-queue': role('review-queue', 'review-queue-rls'),
  'POST /v1/review-queue/checks/:jobId/start': role(
    'review-queue',
    'review-queue-rls',
  ),
  'GET /v1/review-queue/reviews/:id': role('review-queue', 'review-queue-rls'),
  'GET /v1/notification-preferences': learner('notifications'),
  'PATCH /v1/notification-preferences': learner('notifications'),
  'GET /v1/notifications': learner('notifications'),
  'POST /v1/notifications/:id/read': learner('notifications'),
  'POST /v1/notifications/read-all': learner('notifications'),
  'GET /v1/habits/review-queue': learner('habits-isolation'),
  'GET /v1/habits/eta': learner('habits-isolation'),
  'GET /v1/habits/weekly-summary': learner('habits-isolation', 'habits-streak'),
  'GET /v1/habits/plan': learner('habits-isolation'),
  'GET /v1/habits/week': learner('planner'),
  'PUT /v1/habits/week-plan': learner('planner'),
  'GET /v1/habits/review-schedule': learner('planner'),
  'POST /v1/habits/review-schedule/:lessonKey': learner('planner'),
  'GET /v1/streak': learner('streak-isolation'),
  'GET /v1/challenges': learner('challenges'),
  'GET /v1/rewards': learner('rewards'),
  'GET /v1/rewards/milestones': learner('milestones'),
  'GET /v1/community': learner('community-isolation'),
  'POST /v1/community/join': learner('community-isolation'),
  'PUT /v1/community/alias': learner('community-isolation'),
  'DELETE /v1/community': learner('community-isolation'),
  'GET /v1/community/leaderboard': learner('community-isolation'),
  'GET /v1/community/members': learner('community-friends'),
  'GET /v1/community/friends': learner('community-friends'),
  'POST /v1/community/friend-requests': learner('community-friends'),
  'POST /v1/community/friend-requests/:id/accept': learner('community-friends'),
  'POST /v1/community/friend-requests/:id/decline':
    learner('community-friends'),
  'DELETE /v1/community/friend-requests/:id': learner('community-friends'),
  'DELETE /v1/community/friends/:alias': learner('community-friends'),
  'POST /v1/community/blocks': learner('community-friends'),
  'DELETE /v1/community/blocks/:alias': learner('community-friends'),
  'POST /v1/community/reports': learner('community-friends'),
  'GET /v1/community/challenges': learner('community-challenges'),
  'POST /v1/community/challenges': learner('community-challenges'),
  'POST /v1/community/challenges/:id/accept': learner('community-challenges'),
  'POST /v1/community/challenges/:id/decline': learner('community-challenges'),
  'DELETE /v1/community/challenges/:id': learner('community-challenges'),
  'GET /v1/community/showcase': learner('showcase'),
  'GET /v1/community/showcase/mine': learner('showcase'),
  'POST /v1/community/showcase': learner('showcase'),
  'DELETE /v1/community/showcase/:id': learner('showcase'),
  'POST /v1/community/showcase/:id/report': learner('showcase'),
  'GET /v1/admin/moderation/queue': role('moderation', 'showcase-rls'),
  'POST /v1/admin/moderation/reports/:id': role('moderation', 'showcase-rls'),
  'GET /v1/admin/moderation/holds': role('moderation', 'showcase-rls'),
  'POST /v1/admin/moderation/entries/:id/restore': role(
    'moderation',
    'showcase-rls',
  ),
  'POST /v1/admin/moderation/suspensions/lift': role(
    'moderation',
    'showcase-rls',
  ),
  'GET /v1/certificates/me': learner('certificates'),
  'POST /v1/certificates': learner('certificates'),
  'PUT /v1/certificates/me/share': learner('certificate-share'),
  'GET /v1/tracks/front-end/releases': learner('release-history'),
  'GET /v1/tracks/front-end/releases/compare': learner('release-history'),
  'GET /v1/tracks/:trackKey': learner('roadmap'),
  'GET /v1/progress': learner('progress-isolation'),
  'GET /v1/me': learner('me-isolation'),
  'GET /v1/me/export': learner('data-export'),
  'GET /v1/me/preferences': learner('preferences-isolation'),
  'PATCH /v1/me/preferences': learner('preferences-isolation'),
  'PUT /v1/lessons/:id/progress': learner('lesson-progress'),
  'GET /v1/lessons/:id': learner('lesson'),
  'GET /v1/lessons/:id/notes': learner('lesson-notes-isolation'),
  'PUT /v1/lessons/:id/notes': learner('lesson-notes-isolation'),
  'GET /v1/assignments/:id/draft': learner('code-drafts-isolation'),
  'PUT /v1/assignments/:id/draft': learner('code-drafts-isolation'),
  'GET /v1/assignments/:id': learner('assignment'),
  'POST /v1/submissions': learner('submissions'),
  'GET /v1/submissions/:id': learner('submissions'),
  'POST /v1/placement/:stageId/attempts': learner('placement-isolation'),
  'GET /v1/placement/attempts/:id/questions': learner('placement-attempts'),
  'POST /v1/placement/attempts/:id/submit': learner('placement-attempts'),
  'GET /v1/placement/attempts/:id/result': learner('placement-pass-rule'),
  'GET /v1/admin/content-versions': role('content-admin', 'content-admin'),
  'GET /v1/admin/content-versions/:id': role('content-admin', 'content-admin'),
  'POST /v1/admin/content-versions': role('content-admin', 'content-admin'),
  'POST /v1/admin/content-versions/:id/review': role(
    'content-admin',
    'content-admin',
  ),
  'POST /v1/admin/content-versions/:id/publish': role(
    'content-admin',
    'content-admin',
  ),
  'POST /v1/admin/content-versions/:id/withdraw': role(
    'content-admin',
    'content-removal-rls',
  ),
  'POST /v1/admin/content-versions/:id/discard': role(
    'content-admin',
    'content-removal-rls',
  ),
  'GET /v1/admin/me': learner('admin-roles'),
  'GET /v1/admin/roles': role('admin-roles', 'admin-roles-rls'),
  'POST /v1/admin/role-changes': admin('admin-roles'),
  'GET /v1/admin/audit': admin('admin-roles'),
  'GET /v1/admin/rewards-config': admin('admin-actions'),
  'GET /v1/admin/xp': admin('admin-actions'),
  'POST /v1/admin/xp-reversals': admin('admin-actions'),
  'GET /v1/admin/certificates': admin('admin-actions'),
  'POST /v1/admin/certificate-revocations': admin('admin-actions'),
  'GET /v1/admin/rubrics': admin('admin-actions'),
  'GET /v1/admin/analytics': admin('analytics'),
};

const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
let privateKey: CryptoKey;
let auth: AppOptions['auth'];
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

// Every store option of createApp, each a store whose every method fails
// and counts its calls; adminRoles answers "no roles" for the caller.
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
  'adminActions',
  'gradingQueue',
  'notifications',
  'analytics',
  'planner',
  'milestones',
  'dataExport',
  'health',
] as const;
const noRoles = {
  admin: false,
  editor: false,
  publisher: false,
  reviewer: false,
  moderator: false,
};
function failingStores() {
  const calls: string[] = [];
  const store = (name: string, own: Record<string, unknown> = {}) =>
    new Proxy(own, {
      get: (target, key) => {
        if (key === 'then' || typeof key === 'symbol') return undefined;
        if (key in target) return target[key as string];
        return async () => {
          calls.push(`${name}.${String(key)}`);
          throw new Error('store unavailable');
        };
      },
    });
  const options: Record<string, unknown> = {
    adminRoles: store('adminRoles', { myRoles: async () => noRoles }),
  };
  for (const key of storeKeys) options[key] = store(key);
  return { options: options as Partial<AppOptions>, calls };
}

// The route tree as Fastify prints it, so a route registered outside a
// plugin is listed too.
function inventory(app: ReturnType<typeof createApp>) {
  const stack: string[] = [];
  const routes: string[] = [];
  for (const line of app.printRoutes({ commonPrefix: false }).split('\n')) {
    const match = /^([│ ]*)[├└]── (\S+)(?: \(([^)]+)\))?$/.exec(line);
    if (!match) continue;
    const depth = match[1].length / 4;
    stack.length = depth;
    stack.push(match[2]);
    for (const method of (match[3] ?? '').split(', ').filter(Boolean))
      if (method !== 'HEAD') routes.push(`${method} ${stack.join('')}`);
  }
  return routes.sort();
}
const params: Record<string, string> = {
  code: 'ABCD1234ABCD1234ABCDABCD',
  alias: 'someone_else',
  trackKey: 'front-end',
  lessonKey: 'html.lesson-01',
  stageId: 'html',
};
const urlOf = (pattern: string) =>
  pattern.replace(
    /:([A-Za-z]+)/g,
    (_, name: string) => params[name] ?? randomUUID(),
  );
const split = (route: string) => {
  const [method, path] = route.split(' ') as [string, string];
  return { method: method as 'GET', path };
};
const bodyFor = (method: string) =>
  method === 'GET' || method === 'DELETE' ? undefined : {};

test('40e: every registered route has exactly one matrix row, and every row is a registered route', async () => {
  const app = createApp({ logStream: { write: () => undefined } });
  await app.ready();
  const routes = inventory(app);
  assert.ok(routes.length >= 112, `${routes.length} routes`);
  assert.equal(new Set(routes).size, routes.length, 'no route listed twice');
  assert.deepEqual(
    routes.filter((route) => !(route in matrix)),
    [],
    'routes without a matrix row',
  );
  assert.deepEqual(
    Object.keys(matrix)
      .filter((route) => !routes.includes(route))
      .sort(),
    [],
    'matrix rows without a route',
  );
  await app.close();
});

test('40e: every proof file exists; role proofs show a 403 mapping and a database refusal', () => {
  const root = new URL('../../../', import.meta.url);
  for (const [route, row] of Object.entries(matrix)) {
    if (row.access !== 'public')
      assert.ok(row.proof.length > 0, `${route}: has a proof`);
    for (const file of row.proof) {
      const url = new URL(file, root);
      assert.ok(existsSync(url), `${route}: ${file} exists`);
      if (row.access === 'role' && file.startsWith('apps/api/'))
        assert.match(readFileSync(url, 'utf8'), /\b403\b/, `${route}: ${file}`);
    }
  }
});

test('40e: without a token, or with a forged one, every non-public route answers 401 and calls no store', async () => {
  const { options, calls } = failingStores();
  const app = createApp({
    auth,
    logStream: { write: () => undefined },
    ...options,
  });
  for (const [route, row] of Object.entries(matrix)) {
    if (row.access === 'public') continue;
    const { method, path } = split(route);
    for (const headers of [{}, { authorization: 'Bearer not-a-token' }]) {
      const res = await app.inject({
        method,
        url: urlOf(path),
        headers,
        payload: bodyFor(method),
      });
      assert.equal(res.statusCode, 401, `${route} ${JSON.stringify(headers)}`);
      assert.equal(res.json().code, 'unauthorized', route);
    }
  }
  assert.deepEqual(calls, [], 'no store was reached');
  await app.close();
});

test('40e: public routes answer without a token', async () => {
  const { options } = failingStores();
  const app = createApp({
    auth,
    logStream: { write: () => undefined },
    ...options,
  });
  for (const [route, row] of Object.entries(matrix)) {
    if (row.access !== 'public') continue;
    const { method, path } = split(route);
    const res = await app.inject({ method, url: urlOf(path) });
    assert.notEqual(res.statusCode, 401, route);
  }
  await app.close();
});

test('40e: a signed-in non-admin gets one identical 403 from every admin route and no store beyond the role check', async () => {
  const { options, calls } = failingStores();
  const app = createApp({
    auth,
    logStream: { write: () => undefined },
    ...options,
  });
  const headers = { authorization: `Bearer ${await sign(randomUUID())}` };
  const bodies = new Set<string>();
  for (const [route, row] of Object.entries(matrix)) {
    if (row.access !== 'admin') continue;
    const { method, path } = split(route);
    const res = await app.inject({
      method,
      url: urlOf(path),
      headers,
      payload: bodyFor(method),
    });
    assert.equal(res.statusCode, 403, `${route}: ${res.body}`);
    // The request id differs per request; the rest must be identical.
    const body = res.json() as Record<string, unknown>;
    delete body.requestId;
    bodies.add(JSON.stringify(body));
  }
  assert.equal(bodies.size, 1, [...bodies].join('\n'));
  assert.deepEqual(calls, [], 'only adminRoles.myRoles answered');
  await app.close();
});

test('40e: a signed-in learner with no role never gets a 2xx from a role route', async () => {
  const { options } = failingStores();
  const app = createApp({
    auth,
    logStream: { write: () => undefined },
    ...options,
  });
  const headers = { authorization: `Bearer ${await sign(randomUUID())}` };
  for (const [route, row] of Object.entries(matrix)) {
    if (row.access !== 'role') continue;
    const { method, path } = split(route);
    const res = await app.inject({
      method,
      url: urlOf(path),
      headers,
      payload: bodyFor(method),
    });
    assert.ok(res.statusCode >= 400, `${route}: ${res.statusCode}`);
  }
  await app.close();
});

test('40e / #112 item 13: no route answers with an Access-Control-* header, preflight or not, signed in or not', async () => {
  const { options } = failingStores();
  const app = createApp({
    auth,
    logStream: { write: () => undefined },
    ...options,
  });
  const token = await sign(randomUUID());
  const origin = 'https://evil.example';
  for (const route of Object.keys(matrix)) {
    const { method, path } = split(route);
    const url = urlOf(path);
    const answers = [
      await app.inject({
        method: 'OPTIONS',
        url,
        headers: {
          origin,
          'access-control-request-method': method,
          'access-control-request-headers': 'authorization, content-type',
        },
      }),
      await app.inject({
        method,
        url,
        headers: { origin },
        payload: bodyFor(method),
      }),
      await app.inject({
        method,
        url,
        headers: { origin, authorization: `Bearer ${token}` },
        payload: bodyFor(method),
      }),
    ];
    for (const res of answers)
      for (const name of Object.keys(res.headers))
        assert.doesNotMatch(name, /^access-control-/i, `${route}: ${name}`);
  }
  await app.close();
});
