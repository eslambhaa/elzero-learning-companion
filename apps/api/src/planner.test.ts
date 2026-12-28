import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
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
import { createTestDatabase } from '@elzero/database/testing';
import { localDay } from '@elzero/shared';
import { createApp, type AppOptions } from './app.js';

// #84 part 84c, Part A (spec .abdy/jobs/84c/spec.md A12, A13, A16, A17 and
// A34): the planner routes in apps/api/src/planner.ts, registered with
// registerPlanner(v1, planner, preferences, limit). Fake stores answer, as in
// habits-streak.test.ts; one isolation test runs the real stores on the
// fixture database. New modules and options are reached at run time so this
// file typechecks before they exist.
const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
let privateKey: CryptoKey;
let auth: AppOptions['auth'];

type Safe = {
  safeParse(value: unknown): { success: boolean; error?: unknown };
};
type Week = Record<string, unknown>;
type Call = { method: string; args: unknown[] };
type Item = {
  lessonKey: string;
  title: string;
  step: number;
  dueOn: string;
  lastReviewedOn: string | null;
};
type Fake = {
  calls: Call[];
  week?: (...args: unknown[]) => Promise<Week>;
  saveWeekPlan?: (...args: unknown[]) => Promise<unknown>;
  reviewSchedule?: (...args: unknown[]) => Promise<Item[]>;
  saveReview?: (...args: unknown[]) => Promise<unknown>;
};

const sharedPath = '@elzero/shared';
async function schema(name: string) {
  const shared = (await import(sharedPath)) as Record<string, unknown>;
  assert.ok(shared[name], `@elzero/shared exports ${name}`);
  return shared[name] as Safe;
}
const parses = async (name: string, value: unknown) => {
  const result = (await schema(name)).safeParse(value);
  assert.equal(
    result.success,
    true,
    `${name}: ${JSON.stringify(result.error)}`,
  );
};

const today = () => localDay('UTC', Date.now()).date;
const plus = (date: string, days: number) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};
function sampleWeek(plan = 'week_plan'): Week {
  const start = today();
  return {
    configVersion: 1,
    today: start,
    weekStart: start,
    plan,
    minutes: plan === 'week_plan' ? [10, 20, 30, 40, 50, 60, 70] : null,
    dailyTasksGoal: 2,
    days: Array.from({ length: 7 }, (_, i) => {
      const date = plus(start, i);
      const weekday = new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
      return {
        date,
        weekday,
        plannedMinutes: 30,
        suggestedMinutes: 30,
        focusMinutes: 0,
        completedItems: 0,
        streak: 'none',
      };
    }),
  };
}
const sampleItem = (key = 'html.lesson-01', step = 0): Item => ({
  lessonKey: key,
  title: `Title ${key}`,
  step,
  dueOn: today(),
  lastReviewedOn: null,
});

/** A planner store whose calls are recorded. */
function fakePlanner(overrides: Partial<Omit<Fake, 'calls'>> = {}) {
  const calls: Call[] = [];
  const record =
    <T>(method: string, answer: (...args: unknown[]) => Promise<T>) =>
    async (...args: unknown[]) => {
      calls.push({ method, args });
      return answer(...args);
    };
  return {
    calls,
    store: {
      week: record('week', overrides.week ?? (async () => sampleWeek())),
      saveWeekPlan: record(
        'saveWeekPlan',
        overrides.saveWeekPlan ?? (async () => undefined),
      ),
      reviewSchedule: record(
        'reviewSchedule',
        overrides.reviewSchedule ?? (async () => [sampleItem()]),
      ),
      saveReview: record(
        'saveReview',
        overrides.saveReview ??
          (async (...args: unknown[]) => {
            const input = args[2] as {
              newStep: number;
              dueOn: string;
              reviewedOn: string | null;
            };
            return {
              outcome: 'ok',
              item: {
                step: input.newStep,
                dueOn: input.dueOn,
                lastReviewedOn: input.reviewedOn,
              },
            };
          }),
      ),
    },
  };
}
const fakePreferences = (
  saved: { locale?: string; timeZone?: string } | null = {
    locale: 'en',
    timeZone: 'UTC',
  },
) =>
  ({
    get: async () =>
      saved && {
        locale: saved.locale ?? null,
        theme: null,
        timeZone: saved.timeZone ?? null,
        dailyMinutesGoal: 30,
        dailyTasksGoal: 2,
      },
    update: async () => {
      throw new Error('not used');
    },
  }) as unknown as PreferenceStore;

type Harness = { app: ReturnType<typeof createApp>; logs: string[] };
const harnesses: Harness[] = [];
function build(options: Record<string, unknown>): Harness {
  const logs: string[] = [];
  const app = createApp({
    auth,
    preferences: fakePreferences(),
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
  method: 'GET' | 'PUT' | 'POST',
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
const WEEK = '/v1/habits/week';
const PLAN = '/v1/habits/week-plan';
const SCHEDULE = '/v1/habits/review-schedule';
const review = (key: string) => `${SCHEDULE}/${key}`;
const routes: ['GET' | 'PUT' | 'POST', string, unknown?][] = [
  ['GET', WEEK],
  ['PUT', PLAN, { minutes: null }],
  ['GET', SCHEDULE],
  ['POST', review('html.lesson-01'), { action: 'reviewed', step: 0 }],
];
const code = (response: { json(): unknown }) =>
  (response.json() as { code?: string }).code;

test('#84c A12 A34: every planner route answers 401 without a token and calls no store', async () => {
  const fake = fakePlanner();
  const harness = build({ planner: fake.store });
  for (const [method, url, body] of routes) {
    const response = await call(harness, null, method, url, body);
    assert.equal(response.statusCode, 401, `${method} ${url}`);
  }
  assert.equal(fake.calls.length, 0);
});

test('#84c A13: every planner route answers 503 service_unavailable without a store', async () => {
  const harness = build({});
  for (const [method, url, body] of routes) {
    const response = await call(harness, randomUUID(), method, url, body);
    assert.equal(response.statusCode, 503, `${method} ${url}`);
    assert.equal(code(response), 'service_unavailable');
  }
});

test('#84c A12 A34: GET /v1/habits/week reads the token user in the saved time zone and ignores ids in the query', async () => {
  const fake = fakePlanner();
  const harness = build({
    planner: fake.store,
    preferences: fakePreferences({ locale: 'ar', timeZone: 'Africa/Cairo' }),
  });
  const user = randomUUID();
  const response = await call(
    harness,
    user,
    'GET',
    `${WEEK}?userId=${randomUUID()}`,
  );
  assert.equal(response.statusCode, 200);
  await parses('weekResponseSchema', response.json());
  assert.deepEqual(
    fake.calls.map((c) => [c.method, c.args[0]]),
    [['week', user]],
  );
  assert.deepEqual(fake.calls[0].args[1], { timeZone: 'Africa/Cairo' });
});

test('#84c A12 A34: PUT /v1/habits/week-plan saves for the token user and answers the fresh week; null falls back to the daily goal', async () => {
  let plan = 'week_plan';
  const fake = fakePlanner({
    saveWeekPlan: async () => {
      plan = 'week_plan';
    },
    week: async () => sampleWeek(plan),
  });
  const harness = build({ planner: fake.store });
  const user = randomUUID();
  const minutes = [30, 30, 30, 30, 30, 0, 0];
  const saved = await call(harness, user, 'PUT', PLAN, { minutes });
  assert.equal(saved.statusCode, 200);
  await parses('weekResponseSchema', saved.json());
  assert.deepEqual(
    fake.calls.map((c) => c.method),
    ['saveWeekPlan', 'week'],
    'the week is read after the save',
  );
  assert.deepEqual(fake.calls[0].args, [user, minutes]);
  fake.calls.length = 0;
  const cleared = fakePlanner({ week: async () => sampleWeek('daily_goal') });
  const second = build({ planner: cleared.store });
  const reset = await call(second, user, 'PUT', PLAN, { minutes: null });
  assert.equal(reset.statusCode, 200);
  assert.equal((reset.json() as { plan: string }).plan, 'daily_goal');
  assert.deepEqual(cleared.calls[0].args, [user, null]);
});

test('#84c A12 A13 A34: a bad week plan is 400 invalid_request with paths and codes only, and writes nothing', async () => {
  const fake = fakePlanner();
  const harness = build({ planner: fake.store });
  for (const body of [
    { minutes: [3, 0, 0, 0, 0, 0, 0] },
    { minutes: [485, 0, 0, 0, 0, 0, 0] },
    { minutes: [0, 0, 0, 0, 0, 0] },
    {},
  ]) {
    const response = await call(harness, randomUUID(), 'PUT', PLAN, body);
    assert.equal(response.statusCode, 400, JSON.stringify(body));
    assert.equal(code(response), 'invalid_request');
    assert.doesNotMatch(response.body, /485/, 'no value echoed');
  }
  assert.equal(fake.calls.length, 0);
});

test('#84c A12 A34: a user id in the body never reaches the store', async () => {
  const fake = fakePlanner();
  const harness = build({ planner: fake.store });
  const user = randomUUID();
  const other = randomUUID();
  const put = await call(harness, user, 'PUT', PLAN, {
    minutes: null,
    userId: other,
  });
  const post = await call(harness, user, 'POST', review('html.lesson-01'), {
    action: 'reviewed',
    step: 0,
    userId: other,
  });
  for (const response of [put, post])
    assert.ok([200, 400].includes(response.statusCode), response.body);
  for (const c of fake.calls) assert.equal(c.args[0], user, c.method);
  assert.doesNotMatch(JSON.stringify(fake.calls), new RegExp(other));
});

test('#84c A12 A34: GET /v1/habits/review-schedule passes today and the saved locale and answers the strict schema', async () => {
  for (const locale of ['ar', 'en'] as const) {
    const fake = fakePlanner();
    const harness = build({
      planner: fake.store,
      preferences: fakePreferences({ locale, timeZone: 'UTC' }),
    });
    const user = randomUUID();
    const response = await call(harness, user, 'GET', SCHEDULE);
    assert.equal(response.statusCode, 200);
    const body = response.json() as { today: string; items: Item[] };
    await parses('reviewScheduleResponseSchema', body);
    assert.equal(body.today, today());
    assert.deepEqual(body.items, [sampleItem()]);
    assert.deepEqual(fake.calls[0].args, [user, today(), locale]);
  }
});

test('#84c A12 A34: "reviewed" moves one step from the given step with reviewedOn today', async () => {
  const fake = fakePlanner();
  const harness = build({ planner: fake.store });
  const user = randomUUID();
  const now = today();
  const first = await call(harness, user, 'POST', review('html.lesson-01'), {
    action: 'reviewed',
    step: 0,
  });
  assert.equal(first.statusCode, 200);
  await parses('reviewItemResponseSchema', first.json());
  assert.deepEqual(first.json(), {
    today: now,
    item: {
      lessonKey: 'html.lesson-01',
      step: 1,
      dueOn: plus(now, 1),
      lastReviewedOn: now,
    },
  });
  await call(harness, user, 'POST', review('html.lesson-02'), {
    action: 'reviewed',
    step: 4,
  });
  await call(harness, user, 'POST', review('html.lesson-03'), {
    action: 'reviewed',
    step: 7,
  });
  assert.deepEqual(
    fake.calls.map((c) => c.args),
    [
      [
        user,
        'html.lesson-01',
        { expectedStep: 0, newStep: 1, dueOn: plus(now, 1), reviewedOn: now },
      ],
      [
        user,
        'html.lesson-02',
        { expectedStep: 4, newStep: 5, dueOn: plus(now, 30), reviewedOn: now },
      ],
      [
        user,
        'html.lesson-03',
        { expectedStep: 7, newStep: 5, dueOn: plus(now, 30), reviewedOn: now },
      ],
    ],
  );
});

test('#84c A12 A34: "reschedule" keeps the step, needs today to today + 90, and answers 400 body.dueOn out_of_range otherwise', async () => {
  const fake = fakePlanner();
  const harness = build({ planner: fake.store });
  const user = randomUUID();
  const now = today();
  for (const dueOn of [now, plus(now, 90)]) {
    const ok = await call(harness, user, 'POST', review('html.lesson-01'), {
      action: 'reschedule',
      step: 2,
      dueOn,
    });
    assert.equal(ok.statusCode, 200, dueOn);
  }
  assert.deepEqual(fake.calls[1].args, [
    user,
    'html.lesson-01',
    { expectedStep: 2, newStep: 2, dueOn: plus(now, 90), reviewedOn: null },
  ]);
  fake.calls.length = 0;
  for (const dueOn of [plus(now, 91), plus(now, -1)]) {
    const response = await call(
      harness,
      user,
      'POST',
      review('html.lesson-01'),
      {
        action: 'reschedule',
        step: 2,
        dueOn,
      },
    );
    assert.equal(response.statusCode, 400, dueOn);
    const body = response.json() as { code: string; details: unknown };
    assert.equal(body.code, 'invalid_request');
    assert.deepEqual(body.details, [
      { path: 'body.dueOn', code: 'out_of_range' },
    ]);
    assert.doesNotMatch(response.body, new RegExp(dueOn), 'no value echoed');
  }
  assert.equal(fake.calls.length, 0, 'nothing written');
});

test('#84c A12 A34: an impossible calendar date in "reschedule" is 400 body.dueOn and calls no store', async () => {
  const fake = fakePlanner();
  const harness = build({ planner: fake.store });
  const user = randomUUID();
  for (const dueOn of [
    '2027-02-30',
    '2027-02-29',
    '2026-12-32',
    '2027-13-01',
  ]) {
    const response = await call(
      harness,
      user,
      'POST',
      review('html.lesson-01'),
      { action: 'reschedule', step: 2, dueOn },
    );
    assert.equal(response.statusCode, 400, dueOn);
    const body = response.json() as {
      code: string;
      details: { path: string; code: string }[];
    };
    assert.equal(body.code, 'invalid_request');
    assert.deepEqual(
      body.details.map((d) => d.path),
      ['body.dueOn'],
      dueOn,
    );
    assert.doesNotMatch(response.body, new RegExp(dueOn), 'no value echoed');
  }
  assert.equal(fake.calls.length, 0, 'nothing written');
});

test('#84c A12: a bad lesson key or action is 400 and calls no store', async () => {
  const fake = fakePlanner();
  const harness = build({ planner: fake.store });
  for (const [key, body] of [
    ['Bad.Key', { action: 'reviewed', step: 0 }],
    ['html..lesson', { action: 'reviewed', step: 0 }],
    ['html.lesson-01', { action: 'skip', step: 0 }],
    ['html.lesson-01', { action: 'reviewed', step: 11 }],
    ['html.lesson-01', { action: 'reschedule', step: 0 }],
  ] as const) {
    const response = await call(
      harness,
      randomUUID(),
      'POST',
      review(key),
      body,
    );
    assert.equal(
      response.statusCode,
      400,
      `${key.slice(0, 20)} ${JSON.stringify(body)}`,
    );
    assert.equal(code(response), 'invalid_request');
  }
  assert.equal(fake.calls.length, 0);
});

test('#84c A12 A34: changed is 409 review_changed with the current item; not_flagged is 404 review_not_flagged', async () => {
  const current = {
    step: 3,
    dueOn: '2027-01-05',
    lastReviewedOn: '2026-12-20',
  };
  const changed = build({
    planner: fakePlanner({
      saveReview: async () => ({ outcome: 'changed', item: current }),
    }).store,
  });
  const conflict = await call(
    changed,
    randomUUID(),
    'POST',
    review('html.lesson-01'),
    {
      action: 'reviewed',
      step: 2,
    },
  );
  assert.equal(conflict.statusCode, 409);
  const body = conflict.json() as {
    code: string;
    item?: unknown;
    details?: unknown;
  };
  assert.equal(body.code, 'review_changed');
  assert.deepEqual(
    body.item ?? body.details,
    current,
    'carries the current item',
  );
  const missing = build({
    planner: fakePlanner({
      saveReview: async () => ({ outcome: 'not_flagged' }),
    }).store,
  });
  const gone = await call(
    missing,
    randomUUID(),
    'POST',
    review('html.lesson-01'),
    {
      action: 'reviewed',
      step: 0,
    },
  );
  assert.equal(gone.statusCode, 404);
  assert.equal(code(gone), 'review_not_flagged');
});

test('#84c A13 A34: both planner writes share one limit of 30 per learner, admitted before any store call', async () => {
  const fake = fakePlanner();
  const harness = build({ planner: fake.store });
  const user = randomUUID();
  for (let i = 0; i < 15; i++) {
    assert.equal(
      (await call(harness, user, 'PUT', PLAN, { minutes: null })).statusCode,
      200,
    );
    assert.equal(
      (
        await call(harness, user, 'POST', review('html.lesson-01'), {
          action: 'reviewed',
          step: 0,
        })
      ).statusCode,
      200,
    );
  }
  const writes = () =>
    fake.calls.filter(
      (c) => c.method === 'saveWeekPlan' || c.method === 'saveReview',
    ).length;
  assert.equal(writes(), 30);
  for (const [method, url, body] of [
    ['PUT', PLAN, { minutes: null }],
    ['POST', review('html.lesson-01'), { action: 'reviewed', step: 0 }],
  ] as const) {
    const limited = await call(harness, user, method, url, body);
    assert.equal(limited.statusCode, 429, url);
    assert.equal(code(limited), 'rate_limited');
    assert.ok(Number(limited.headers['retry-after']) >= 1, 'Retry-After');
  }
  assert.equal(writes(), 30, 'no store call once limited');
  assert.equal(
    (await call(harness, user, 'GET', WEEK)).statusCode,
    200,
    'reads are not limited',
  );
  const fresh = await call(harness, randomUUID(), 'PUT', PLAN, {
    minutes: null,
  });
  assert.equal(fresh.statusCode, 200, 'per learner');
  const limits = (await import('./write-limit.js')) as Record<string, unknown>;
  assert.equal(limits.PLANNER_WRITES_PER_WINDOW, 30);
});

// A drizzle query error wraps the database error, as in production.
const dbError = (sqlstate: string) =>
  Object.assign(new Error('Failed query'), {
    cause: Object.assign(new Error('database error'), { code: sqlstate }),
  });

test('#84c A16: a missing table (42P01) is 503 on every route, an RLS refusal (42501) on a week-plan write is 503, and anything else is 500', async () => {
  const missing = async () => {
    throw dbError('42P01');
  };
  const harness = build({
    planner: fakePlanner({
      week: missing,
      saveWeekPlan: missing,
      reviewSchedule: missing,
      saveReview: missing,
    }).store,
  });
  for (const [method, url, body] of routes) {
    const response = await call(harness, randomUUID(), method, url, body);
    assert.equal(response.statusCode, 503, `${method} ${url}`);
    assert.equal(code(response), 'service_unavailable');
  }
  const paused = build({
    planner: fakePlanner({
      saveWeekPlan: async () => {
        throw dbError('42501');
      },
    }).store,
  });
  const write = await call(paused, randomUUID(), 'PUT', PLAN, {
    minutes: null,
  });
  assert.equal(write.statusCode, 503);
  assert.equal(code(write), 'service_unavailable');
  // The documented pause revokes execute on save_review (42501): writes
  // answer 503 (spec, reversal after A6).
  const revoked = build({
    planner: fakePlanner({
      saveReview: async () => {
        throw dbError('42501');
      },
    }).store,
  });
  const post = await call(
    revoked,
    randomUUID(),
    'POST',
    review('html.lesson-01'),
    {
      action: 'reviewed',
      step: 0,
    },
  );
  assert.equal(post.statusCode, 503);
  const broken = async () => {
    throw new Error('boom');
  };
  const failing = build({
    planner: fakePlanner({
      week: broken,
      saveWeekPlan: broken,
      reviewSchedule: broken,
      saveReview: broken,
    }).store,
  });
  for (const [method, url, body] of routes) {
    const response = await call(failing, randomUUID(), method, url, body);
    assert.equal(response.statusCode, 500, `${method} ${url}`);
    assert.equal(code(response), 'internal_error');
  }
  const categories = failing.logs
    .map((line) => (JSON.parse(line) as { category?: string }).category)
    .filter(Boolean);
  assert.ok(categories.includes('planner_read_failed'), categories.join());
  assert.ok(categories.includes('planner_write_failed'), categories.join());
});

test('#84c A16 A34: no log line holds a lesson key, minutes, a date or the user id', async () => {
  const started = Date.now();
  const user = randomUUID();
  const broken = async () => {
    throw new Error('html.lesson-77 435 2027-01-09');
  };
  const harness = build({
    planner: fakePlanner({
      week: broken,
      saveWeekPlan: broken,
      reviewSchedule: broken,
      saveReview: broken,
    }).store,
  });
  await call(harness, user, 'GET', WEEK);
  await call(harness, user, 'PUT', PLAN, { minutes: [435, 0, 0, 0, 0, 0, 0] });
  await call(harness, user, 'GET', SCHEDULE);
  await call(harness, user, 'POST', review('html.lesson-77'), {
    action: 'reschedule',
    step: 1,
    dueOn: plus(today(), 5),
  });
  const ok = build({ planner: fakePlanner().store });
  await call(ok, user, 'POST', review('html.lesson-77'), {
    action: 'reschedule',
    step: 1,
    dueOn: plus(today(), 5),
  });
  // The request log keeps the route path, as for /v1/lessons/:id/notes; the
  // handlers' own lines never carry learner data.
  const lines = [...harness.logs, ...ok.logs];
  assert.ok(lines.length > 0);
  // pino's own fields (the clock, the pid, the host, the request counter and
  // the response time) are numbers the logger makes, not learner data, and a
  // bare "435" can turn up in their digits by chance. Each is checked for its
  // own shape, then everything else on the line is searched.
  const learnerSide = lines.map((line) => {
    const {
      level,
      time,
      pid,
      hostname: host,
      reqId,
      responseTime,
      ...rest
    } = JSON.parse(line) as Record<string, unknown>;
    assert.ok(level === 30 || level === 50, line);
    assert.ok(
      typeof time === 'number' && time >= started && time <= Date.now(),
      line,
    );
    assert.equal(pid, process.pid, line);
    assert.equal(host, hostname(), line);
    assert.match(String(reqId), /^req-\d+$/, line);
    if (rest.msg === 'request completed')
      assert.equal(typeof responseTime, 'number', line);
    else assert.equal(responseTime, undefined, line);
    return JSON.stringify(rest);
  });
  for (const secret of ['435', '2027-01-09', plus(today(), 5), user])
    assert.equal(
      learnerSide.join('\n').includes(secret),
      false,
      `log holds ${secret}`,
    );
  for (const line of lines.filter((l) => l.includes('"category"')))
    assert.equal(
      line.includes('html.lesson-77'),
      false,
      `category line holds the key: ${line}`,
    );
  const categories = harness.logs
    .map((line) => (JSON.parse(line) as { category?: string }).category)
    .filter((c): c is string => typeof c === 'string');
  assert.equal(categories.length, 4, 'each failed route logs one category');
  for (const category of categories)
    assert.ok(
      ['planner_read_failed', 'planner_write_failed'].includes(category),
      category,
    );
});

// --- A17: wiring and files that stay byte-identical --------------------------

const read = (relative: string) =>
  readFileSync(new URL(`../../../${relative}`, import.meta.url), 'utf8');
const sha = (relative: string) =>
  createHash('sha256').update(read(relative)).digest('hex');

test('#84c A17: index.ts creates both stores, app.ts registers the modules after habits and rewards, and the habits call is unchanged', () => {
  const index = read('apps/api/src/index.ts');
  assert.match(index, /planner:\s*database\s*&&\s*createPlannerStore\(/);
  assert.match(index, /milestones:\s*database\s*&&\s*createMilestoneStore\(/);
  assert.ok(index.includes('/v1/rewards/milestones'), 'the 503 message');
  const app = read('apps/api/src/app.ts');
  assert.ok(app.includes('registerHabits(v1, habits, preferences, streak);'));
  const habits = app.indexOf(
    'registerHabits(v1, habits, preferences, streak);',
  );
  const rewards = app.indexOf('registerRewards(v1, rewards);');
  const planner = app.indexOf('registerPlanner(v1');
  const milestones = app.indexOf('registerMilestones(v1');
  assert.ok(planner > habits, 'registerPlanner after registerHabits');
  assert.ok(milestones > rewards, 'registerMilestones after registerRewards');
});

test('#84c A17: the habits, rewards and XP modules and the pinned shared and database files are byte-identical', () => {
  // sha256 on abdy/release 2b2ff69; shared notifications.ts re-taken for
  // 0044 (the submission count label).
  const pins: Record<string, string> = {
    'apps/api/src/habits.ts':
      'c47694f0bea0f3af29c7ddd1dde44b06e8d9c0c82019c8c073b100208f93b68a',
    'apps/api/src/rewards.ts':
      '3dff9a060cc44dd900bad3b1d0ca79462f6e5997fe8fcea9cdc0764b11094279',
    'packages/database/src/xp.ts':
      '8c34cea2d81d0a3e05ddc66f4c55c8efb51eaed730170325976006d51d5d2ec6',
    'packages/database/src/habits.ts':
      'a7cdbcf6d54f904e191f1f02e17857835d623c44c6c5833eab734802b041b98b',
    'packages/database/src/notifications.ts':
      'cc64fe9ab29e129d9a1e56dcc40bff48a2b46ebeca219506d2cedffe95546225',
    'packages/database/src/streak.ts':
      '3be19e5ffc65c98c93e72b1b4f6d93799562328b5e5d027f70941cc28d8476e4',
    'packages/shared/src/habits.ts':
      '84fbf1c1fc989573f14691fbb3fccd1a744d10349d559d3a222dc4582a07b7ff',
    'packages/shared/src/rewards.ts':
      '40a85569cf62a3beb6850e5635c70552909ae2a426b3f27a0674b2caed0c1916',
    'packages/shared/src/notifications.ts':
      '933b114159675c457266aaedccf9fbe1812d2ae8ef61038cf9395255aea49a6f',
    'packages/shared/src/analytics.ts':
      '8570dd8f79213551d67fd4aa122a165512f687859152d9ba9dd8431a2516b237',
  };
  for (const [file, digest] of Object.entries(pins))
    assert.equal(sha(file), digest, file);
});

// --- A34: isolation against the fixture database ------------------------------

const migrationsFolder = new URL(
  '../../../packages/database/migrations',
  import.meta.url,
).pathname;
async function databaseBefore0038() {
  const dir = await mkdtemp(join(tmpdir(), 'elzero-api-planner-'));
  await cp(migrationsFolder, dir, { recursive: true });
  const path = join(dir, 'meta', '_journal.json');
  const parsed = JSON.parse(await readFile(path, 'utf8')) as {
    entries: { tag: string }[];
  };
  parsed.entries = parsed.entries.filter((e) => Number(e.tag.slice(0, 4)) < 38);
  await writeFile(path, JSON.stringify(parsed));
  try {
    return await createTestDatabase(dir);
  } finally {
    await rm(dir, { force: true, recursive: true });
  }
}

test('#84c A34: with the real stores, each learner sees only their own week plan, and a database without 0038 answers 503', async () => {
  const database = await createTestDatabase();
  const old = await databaseBefore0038();
  try {
    const index = (await import('@elzero/database')) as unknown as Record<
      string,
      (db: unknown) => unknown
    >;
    assert.equal(typeof index.createPlannerStore, 'function');
    const real = build({
      planner: index.createPlannerStore(database.db),
      preferences: index.createPreferenceStore(database.db),
    });
    const { userA, userB } = database;
    const minutes = [5, 10, 15, 20, 25, 30, 35];
    assert.equal(
      (await call(real, userA, 'PUT', PLAN, { minutes })).statusCode,
      200,
    );
    const a = (await call(real, userA, 'GET', WEEK)).json() as {
      plan: string;
      minutes: number[] | null;
    };
    const b = (await call(real, userB, 'GET', WEEK)).json() as {
      plan: string;
      minutes: number[] | null;
    };
    assert.deepEqual([a.plan, a.minutes], ['week_plan', minutes]);
    assert.deepEqual([b.plan, b.minutes], ['none', null]);
    assert.equal(
      (await call(real, userB, 'PUT', PLAN, { minutes: null })).statusCode,
      200,
    );
    const again = (await call(real, userA, 'GET', WEEK)).json() as {
      minutes: number[] | null;
    };
    assert.deepEqual(again.minutes, minutes, "B's reset never touches A");
    const before = build({
      planner: index.createPlannerStore(old.db),
      preferences: index.createPreferenceStore(old.db),
    });
    for (const [method, url, body] of routes) {
      const response = await call(before, old.userA, method, url, body);
      assert.equal(response.statusCode, 503, `${method} ${url} before 0038`);
    }
  } finally {
    await database.close();
    await old.close();
  }
});
