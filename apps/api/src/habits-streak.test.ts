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
import {
  createHabitsStore,
  createPreferenceStore,
  createStreakStore,
  type PreferenceStore,
  type StreakStore,
} from '@elzero/database';
import { createTestDatabase } from '@elzero/database/testing';
import {
  streakResponseSchema,
  weeklySummaryResponseSchema,
} from '@elzero/shared';
import { createApp, type AppOptions } from './app.js';

// #187 item 3 (fix187 AC 13-15, 17): GET /v1/habits/weekly-summary fills
// `streak` from the same streak store and time-zone input as GET /v1/streak.
// registerHabits(v1, store, preferences, streak = null); app.ts passes its
// `streak` option. A failing streak read degrades to `streak: null`.

const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
const WEEK = '/v1/habits/weekly-summary';
let privateKey: CryptoKey;
let auth: AppOptions['auth'];
let database: Awaited<ReturnType<typeof createTestDatabase>>;
let streak: StreakStore;
let preferences: PreferenceStore;

/** One app per configuration, each with its own captured log lines. */
type Harness = { app: ReturnType<typeof createApp>; logs: string[] };
const harnesses: Harness[] = [];
const build = (options: Partial<AppOptions>): Harness => {
  const logs: string[] = [];
  const app = createApp({
    auth,
    habits: createHabitsStore(database.db),
    preferences,
    logStream: { write: (line: string) => void logs.push(line) },
    ...options,
  });
  const harness = { app, logs };
  harnesses.push(harness);
  return harness;
};
let real: Harness;

before(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: 'ES256' };
  auth = { issuer, keys: createLocalJWKSet({ keys: [jwk] }) };
  database = await createTestDatabase();
  streak = createStreakStore(database.db);
  preferences = createPreferenceStore(database.db);
  real = build({ streak });
  // One server-attributed activity today for learner A, none for B.
  await streak.recordActivity({
    userId: database.userA,
    kind: 'task',
    ref: 'fix187-a',
    occurredAt: new Date(),
    timeZone: 'UTC',
  });
});
after(async () => {
  for (const { app } of harnesses) await app.close();
  await database.close();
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
/** A streak store whose reads are recorded and answered by `answer`. */
const spyStreak = (
  answer: (
    ...args: Parameters<StreakStore['streakFor']>
  ) => ReturnType<StreakStore['streakFor']>,
) => {
  const reads: Parameters<StreakStore['streakFor']>[] = [];
  let writes = 0;
  const store: StreakStore = {
    recordActivity: async () => {
      writes += 1;
      return 'ignored';
    },
    streakFor: async (...args) => {
      reads.push(args);
      return answer(...args);
    },
  };
  return { store, reads, writes: () => writes };
};

test("AC15: A's weekly summary carries the same current and longest as A's GET /v1/streak (1 and 1)", async () => {
  const own = await get(real, database.userA, '/v1/streak');
  assert.equal(own.statusCode, 200);
  const { current, longest } = streakResponseSchema.parse(own.json());
  assert.deepEqual({ current, longest }, { current: 1, longest: 1 });
  const week = await get(real, database.userA, WEEK);
  assert.equal(week.statusCode, 200);
  const body = weeklySummaryResponseSchema.parse(week.json());
  assert.deepEqual(body.streak, { current, longest });
  // Only the two numbers, never the streak route's other fields.
  assert.deepEqual(Object.keys(week.json().streak).sort(), [
    'current',
    'longest',
  ]);
});

test("AC15: learner B gets zeros, never A's numbers, even with A's id in the query", async () => {
  for (const url of [WEEK, `${WEEK}?userId=${database.userA}`]) {
    const res = await get(real, database.userB, url);
    assert.equal(res.statusCode, 200, url);
    const body = weeklySummaryResponseSchema.parse(res.json());
    assert.deepEqual(body.streak, { current: 0, longest: 0 }, url);
  }
  // And A with B's id in the query still reads A.
  const mine = await get(
    real,
    database.userA,
    `${WEEK}?userId=${database.userB}`,
  );
  assert.deepEqual(weeklySummaryResponseSchema.parse(mine.json()).streak, {
    current: 1,
    longest: 1,
  });
});

test('AC13 and AC15: a streak read that throws gives 200, streak null, a Zod-valid body and a streak_failed log without learner data', async () => {
  const spy = spyStreak(async () => {
    throw new Error(`streak store down for ${database.userA}`);
  });
  const failing = build({ streak: spy.store });
  const res = await get(failing, database.userA, WEEK);
  assert.equal(res.statusCode, 200);
  const parsed = weeklySummaryResponseSchema.safeParse(res.json());
  assert.ok(parsed.success, 'the other fields are still valid');
  assert.equal(parsed.data.streak, null);
  assert.equal(typeof parsed.data.completedItems, 'number');
  assert.equal(typeof parsed.data.timerMinutes, 'number');
  assert.equal(spy.reads.length, 1, 'the streak was read');
  const failures = failing.logs
    .map((line) => JSON.parse(line) as Record<string, unknown>)
    .filter((entry) => entry.category === 'streak_failed');
  assert.equal(failures.length, 1, 'one streak_failed entry');
  const all = failing.logs.join('\n');
  assert.ok(!all.includes(database.userA), 'no learner id in the log');
  assert.ok(!all.includes('streak store down'), 'no error text in the log');
  assert.ok(
    !failing.logs.some((line) => line.includes('habits_read_failed')),
    'the summary itself did not fail',
  );
});

test('AC13: a streak whose current is null gives streak null', async () => {
  const spy = spyStreak(
    async () =>
      ({
        current: null,
        longest: 3,
        lastAttributedDate: null,
        ruleVersion: 1,
      }) as never,
  );
  const app = build({ streak: spy.store });
  const res = await get(app, database.userA, WEEK);
  assert.equal(res.statusCode, 200);
  assert.equal(weeklySummaryResponseSchema.parse(res.json()).streak, null);
  assert.equal(spy.reads.length, 1);
});

test('AC13: the streak read uses the verified id, the saved time zone and the current time; preferences are read once; nothing is written', async () => {
  let prefReads = 0;
  const counting: PreferenceStore = {
    get: async (userId) => {
      prefReads += 1;
      return preferences.get(userId);
    },
    update: (userId, changes) => preferences.update(userId, changes),
  };
  await preferences.update(database.userB, { timeZone: 'Africa/Cairo' });
  const spy = spyStreak(async () => ({
    current: 2,
    longest: 5,
    lastAttributedDate: '2026-12-21',
    ruleVersion: 1,
  }));
  const app = build({ streak: spy.store, preferences: counting });
  const started = Date.now();
  const res = await get(
    app,
    database.userB,
    `${WEEK}?userId=${database.userA}`,
  );
  const ended = Date.now();
  assert.equal(res.statusCode, 200);
  assert.deepEqual(weeklySummaryResponseSchema.parse(res.json()).streak, {
    current: 2,
    longest: 5,
  });
  assert.equal(spy.reads.length, 1);
  const [userId, timeZone, now] = spy.reads[0]!;
  assert.equal(userId, database.userB, 'the token user, not the query');
  assert.equal(timeZone, 'Africa/Cairo', 'the saved time zone');
  assert.ok(now instanceof Date, 'a Date');
  assert.ok(
    now.getTime() >= started - 1000 && now.getTime() <= ended + 1000,
    'the request time',
  );
  assert.equal(prefReads, 1, 'saved preferences read once');
  assert.equal(spy.writes(), 0, 'no streak write');
  // A learner with no saved preferences passes no time zone (as /v1/streak).
  const plain = build({ streak: spy.store });
  await get(plain, database.userA, WEEK);
  assert.equal(spy.reads.length, 2);
  assert.ok(
    spy.reads[1]![1] === undefined || spy.reads[1]![1] === null,
    'no saved zone',
  );
});

test('AC13: the other weekly-summary fields and error paths are unchanged with a streak store', async () => {
  const withStore = await get(real, database.userB, WEEK);
  const without = await get(build({}), database.userB, WEEK);
  const a = weeklySummaryResponseSchema.parse(withStore.json());
  const b = weeklySummaryResponseSchema.parse(without.json());
  assert.equal(b.streak, null, 'no streak store: null as before');
  const same = (body: typeof a) => [
    body.completedItems,
    body.timerMinutes,
    body.evidence,
    body.returning,
  ];
  assert.deepEqual(same(a), same(b));
  assert.equal((await get(real, null, WEEK)).statusCode, 401);
  const noHabits = build({ streak, habits: null });
  assert.equal((await get(noHabits, database.userA, WEEK)).statusCode, 503);
});

// --- AC14, AC17: wiring, docs and comments -------------------------------------

const source = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');

test('AC14: app.ts passes the streak store to registerHabits; GET /v1/streak keeps its own registration', () => {
  const app = source('./app.ts');
  assert.ok(
    /registerHabits\(\s*v1\s*,\s*habits\s*,\s*preferences\s*,\s*streak\s*\)/.test(
      app,
    ),
    'registerHabits(v1, habits, preferences, streak)',
  );
  assert.ok(
    /registerStreak\(\s*v1\s*,\s*streak\s*,\s*preferences\s*\)/.test(app),
    'registerStreak(v1, streak, preferences) unchanged',
  );
  const habits = source('./habits.ts');
  assert.ok(
    /export function registerHabits\([^)]*\bstreak\s*:\s*StreakStore\s*\|\s*null\s*=\s*null/.test(
      habits,
    ),
    'registerHabits takes streak: StreakStore | null = null',
  );
});

test('AC17: README, the shared schema comment and habits.ts no longer say the streak waits for #30', () => {
  const readme = source('../../../README.md');
  assert.ok(!readme.includes('`streak` is `null` until #30 ships'), 'old line');
  assert.ok(
    readme.includes(
      '`streak` is `{ "current", "longest" }` from the same rules as `GET /v1/streak`, or `null` when it cannot be read',
    ),
    'new README line',
  );
  const shared = source('../../../packages/shared/src/habits.ts');
  const comment = shared.slice(
    0,
    shared.indexOf('export const weeklySummaryResponseSchema'),
  );
  const last = comment.slice(comment.lastIndexOf('\n\n'));
  assert.doesNotMatch(last, /#30|arrives with/);
  assert.match(last, /GET \/v1\/streak/);
  assert.match(last, /null/);
  assert.ok(!source('./habits.ts').includes('#30'), 'habits.ts #30 comment');
});
