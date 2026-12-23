import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
} from 'jose';
import type { PreferenceStore } from '@elzero/database';
import { createApp, type AppOptions } from './app.js';

// #84 part 84c, Part A (spec .abdy/jobs/84c/spec.md A14, A15, A16, D5-D7 and
// A34): GET /v1/rewards/milestones in apps/api/src/milestones.ts, registered
// with registerMilestones(v1, milestones, progress, streak, preferences), and
// the best-effort milestone record on GET /v1/progress. Fake stores answer;
// new options are passed at run time so this file typechecks first.
const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
let privateKey: CryptoKey;
let auth: AppOptions['auth'];
const MILESTONES = '/v1/rewards/milestones';
const PROGRESS = '/v1/progress';

type Call = { method: string; args: unknown[] };
type Safe = { safeParse(value: unknown): { success: boolean } };

const breakdown = (completed: number, required: number) => ({
  completed,
  required,
  percent: required === 0 ? null : (completed / required) * 100,
  lessons: { completed, required },
  assignments: { completed: 0, required: 0 },
  quizzes: { completed: 0, required: 0 },
});
const progressBody = (
  completed: number,
  required: number,
  label: string | null = 'v1',
) => ({
  version: label === null ? null : { label },
  completion: { core: null, full: breakdown(completed, required) },
  weighted: {
    weightSource: 'default',
    core: null,
    full: {
      completedWeight: completed,
      requiredWeight: required,
      percent: required === 0 ? null : (completed / required) * 100,
    },
  },
  stageUnlock: {
    total: 0,
    unlocked: 0,
    percent: null,
    states: { completed: 0, available: 0, locked: 0, unknown: 0 },
  },
  evidence: {
    bySource: { selfReport: completed, githubUrl: 0 },
    byVerification: { unverified: completed, verified: 0 },
  },
  unclassifiedStageCount: 0,
});

function fakes({
  fullTrack = async () => ({ version: 'v1', percent: 30 }) as unknown,
  get = async () => progressBody(3, 10) as unknown,
  record = async () => undefined as unknown,
  list = async () =>
    [
      { threshold: 10, recordedAt: new Date('2026-12-01T10:00:00.000Z') },
    ] as unknown,
  streakFor = async () =>
    ({
      current: 2,
      longest: 7,
      lastAttributedDate: null,
      ruleVersion: 1,
    }) as unknown,
}: {
  fullTrack?: () => Promise<unknown>;
  get?: () => Promise<unknown>;
  record?: () => Promise<unknown>;
  list?: () => Promise<unknown>;
  streakFor?: () => Promise<unknown>;
} = {}) {
  const calls: Call[] = [];
  const spy =
    (method: string, answer: () => Promise<unknown>) =>
    async (...args: unknown[]) => {
      calls.push({ method, args });
      return answer();
    };
  return {
    calls,
    progress: {
      get: spy('progress.get', get),
      fullTrack: spy('progress.fullTrack', fullTrack),
      completion: spy('progress.completion', get),
    },
    milestones: { record: spy('record', record), list: spy('list', list) },
    streak: {
      streakFor: spy('streakFor', streakFor),
      recordActivity: async () => 'ignored',
    },
  };
}
const preferences = {
  get: async () => ({ locale: 'en', timeZone: 'Africa/Cairo' }),
  update: async () => {
    throw new Error('not used');
  },
} as unknown as PreferenceStore;

type Harness = { app: ReturnType<typeof createApp>; logs: string[] };
const harnesses: Harness[] = [];
function build(options: Record<string, unknown>): Harness {
  const logs: string[] = [];
  const app = createApp({
    auth,
    preferences,
    logStream: { write: (line: string) => void logs.push(line) },
    ...options,
  } as unknown as AppOptions);
  const harness = { app, logs };
  harnesses.push(harness);
  return harness;
}
const wired = (f: ReturnType<typeof fakes>) =>
  build({ progress: f.progress, milestones: f.milestones, streak: f.streak });

before(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: 'ES256' };
  auth = { issuer, keys: createLocalJWKSet({ keys: [jwk] }) };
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
async function get(harness: Harness, sub: string | null, url: string) {
  return harness.app.inject({
    method: 'GET',
    url,
    headers: sub ? { authorization: `Bearer ${await sign(sub)}` } : {},
  });
}
const sharedPath = '@elzero/shared';
async function milestonesSchema() {
  const shared = (await import(sharedPath)) as Record<string, unknown>;
  assert.ok(shared.milestonesResponseSchema, 'milestonesResponseSchema');
  return shared.milestonesResponseSchema as Safe;
}
const categories = (logs: string[]) =>
  logs
    .map((line) => (JSON.parse(line) as { category?: string }).category)
    .filter((c): c is string => typeof c === 'string');

test('#84c A14 A34: GET /v1/rewards/milestones is 401 without a token and 503 without a store', async () => {
  const f = fakes();
  const response = await get(wired(f), null, MILESTONES);
  assert.equal(response.statusCode, 401);
  assert.equal(f.calls.length, 0);
  const none = await get(
    build({ progress: f.progress }),
    randomUUID(),
    MILESTONES,
  );
  assert.equal(none.statusCode, 503);
  assert.equal((none.json() as { code: string }).code, 'service_unavailable');
});

test('#84c A14: records the reached thresholds from the server percent, then lists all four with the 7-day streak', async () => {
  const f = fakes();
  const user = randomUUID();
  const response = await get(
    wired(f),
    user,
    `${MILESTONES}?userId=${randomUUID()}`,
  );
  assert.equal(response.statusCode, 200);
  assert.equal(
    (await milestonesSchema()).safeParse(response.json()).success,
    true,
  );
  assert.deepEqual(response.json(), {
    configVersion: 1,
    milestones: [
      { threshold: 10, recordedAt: '2026-12-01T10:00:00.000Z' },
      { threshold: 25, recordedAt: null },
      { threshold: 50, recordedAt: null },
      { threshold: 100, recordedAt: null },
    ],
    streak: { days: 7, earned: true },
  });
  const order = f.calls.map((c) => c.method);
  assert.ok(
    order.indexOf('record') < order.indexOf('list'),
    'record before list',
  );
  assert.deepEqual(f.calls.find((c) => c.method === 'record')?.args, [
    user,
    [10, 25],
    'v1',
  ]);
  for (const c of f.calls)
    assert.equal(c.args[0], user, `${c.method}: token user`);
  const streak = f.calls.find((c) => c.method === 'streakFor');
  assert.equal(streak?.args[1], 'Africa/Cairo', 'the saved time zone');
});

test('#84c A14 D6: the streak badge is earned at a longest run of 7, never by the current run alone', async () => {
  for (const [current, longest, earned] of [
    [7, 6, false],
    [0, 7, true],
    [0, 30, true],
    [6, 6, false],
  ] as const) {
    const f = fakes({
      streakFor: async () => ({
        current,
        longest,
        lastAttributedDate: null,
        ruleVersion: 1,
      }),
    });
    const body = (await get(wired(f), randomUUID(), MILESTONES)).json() as {
      streak: unknown;
    };
    assert.deepEqual(body.streak, { days: 7, earned }, `${current}/${longest}`);
  }
});

test('#84c A14 D5: no record without a version or a percent', async () => {
  for (const fullTrack of [
    async () => null,
    async () => ({ version: 'v1', percent: null }),
  ]) {
    const f = fakes({ fullTrack, list: async () => [] });
    const response = await get(wired(f), randomUUID(), MILESTONES);
    assert.equal(response.statusCode, 200);
    assert.equal(
      f.calls.some(
        (c) => c.method === 'record' && (c.args[1] as number[]).length > 0,
      ),
      false,
    );
    assert.deepEqual(
      (
        response.json() as { milestones: { recordedAt: unknown }[] }
      ).milestones.map((m) => m.recordedAt),
      [null, null, null, null],
    );
  }
});

test('#84c A14 A16 D7: a failed record logs milestones_record_failed and still answers; a failed list is 500 milestones_failed; a failed streak is null', async () => {
  const user = randomUUID();
  const recordFails = fakes({
    record: async () => {
      throw new Error(`boom ${user}`);
    },
  });
  const one = wired(recordFails);
  const ok = await get(one, user, MILESTONES);
  assert.equal(ok.statusCode, 200);
  assert.deepEqual(categories(one.logs), ['milestones_record_failed']);
  const listFails = fakes({
    list: async () => {
      throw new Error('boom');
    },
  });
  const two = wired(listFails);
  const failed = await get(two, user, MILESTONES);
  assert.equal(failed.statusCode, 500);
  assert.equal((failed.json() as { code: string }).code, 'internal_error');
  assert.ok(
    categories(two.logs).includes('milestones_failed'),
    categories(two.logs).join(),
  );
  const streakFails = fakes({
    streakFor: async () => {
      throw new Error('boom');
    },
  });
  const three = wired(streakFails);
  const degraded = await get(three, user, MILESTONES);
  assert.equal(degraded.statusCode, 200);
  assert.equal((degraded.json() as { streak: unknown }).streak, null);
  assert.deepEqual(categories(three.logs), ['streak_failed']);
  const noStreak = await get(
    build({ progress: recordFails.progress, milestones: fakes().milestones }),
    user,
    MILESTONES,
  );
  assert.equal((noStreak.json() as { streak: unknown }).streak, null);
  for (const line of [...one.logs, ...two.logs, ...three.logs])
    assert.equal(line.includes(user), false, 'no user id in the log');
});

test('#84c A16: a missing table (42P01) on the milestone list is 503', async () => {
  const f = fakes({
    list: async () => {
      throw Object.assign(new Error('Failed query'), {
        cause: Object.assign(new Error('relation does not exist'), {
          code: '42P01',
        }),
      });
    },
  });
  const response = await get(wired(f), randomUUID(), MILESTONES);
  assert.equal(response.statusCode, 503);
  assert.equal(
    (response.json() as { code: string }).code,
    'service_unavailable',
  );
});

// --- A15: GET /v1/progress ------------------------------------------------------

test('#84c A15: GET /v1/progress records the reached milestones best-effort and keeps its body', async () => {
  const user = randomUUID();
  const plain = await get(
    build({ progress: fakes().progress }),
    user,
    PROGRESS,
  );
  assert.equal(plain.statusCode, 200);
  const f = fakes({ get: async () => progressBody(5, 10) });
  const response = await get(wired(f), user, PROGRESS);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), progressBody(5, 10));
  assert.deepEqual(f.calls.find((c) => c.method === 'record')?.args, [
    user,
    [10, 25, 50],
    'v1',
  ]);
  for (const body of [progressBody(0, 0), progressBody(3, 10, null)]) {
    const skip = fakes({ get: async () => body });
    const answer = await get(wired(skip), user, PROGRESS);
    assert.equal(answer.statusCode, 200);
    assert.equal(
      skip.calls.some(
        (c) => c.method === 'record' && (c.args[1] as number[]).length > 0,
      ),
      false,
      'no record without a percent or a version',
    );
  }
});

test('#84c A15 D7: a failed record never fails GET /v1/progress and logs only milestones_record_failed', async () => {
  const f = fakes({
    get: async () => progressBody(10, 10),
    record: async () => {
      throw new Error('boom');
    },
  });
  const harness = wired(f);
  const response = await get(harness, randomUUID(), PROGRESS);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), progressBody(10, 10));
  assert.deepEqual(categories(harness.logs), ['milestones_record_failed']);
});
