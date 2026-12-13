import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterEach, test } from 'node:test';
import * as databasePackage from './index.js';
import { createTestDatabase } from './testing.js';

// #39 (39a) AC6-AC10, AC13 and the store side of AC4, AC12 and AC15: the
// three metrics through the store, run as elzero_api on a synthetic fixture
// with a fixed as_of. Each test builds its own database because every
// metric counts all learners. Grants and function properties are in
// analytics-rls.test.ts.
// Contract (beyond the spec):
// - createAnalyticsStore(db), exported from the package index, returns
//   { read(actor, { asOf, weeks }) }. It calls the three analytics_private
//   functions in one repeatable read, read-only transaction with the
//   analyticsConfig values and returns at least
//   { activation, retention, version, stages, excludedOtherVersion } in the
//   shape of analyticsResponseSchema (packages/shared/src/analytics.test.ts).
// - Known failures throw an error whose code is 'forbidden' (not an admin),
//   'invalid' (an argument out of range) or 'unavailable' (conflicting
//   publications).
// - Cohort and activation-pending rules are only asserted where "every
//   member's own window" and "the cohort week's last day" agree.
type Cell = { value: number | null; suppressed: boolean };
type Funnel = {
  signedUp: Cell;
  onboardingCompleted: Cell;
  anyLearningAction: Cell;
  activated: Cell | null;
  activationRate: number | null;
};
type RetentionCohort = {
  weekStart: string;
  size: Cell;
  weeks: { offset: number; retained: Cell | null; rate: number | null }[];
};
type Stage = {
  key: string;
  reached: Cell;
  finished: Cell;
  inProgress: Cell;
  dropped: Cell;
  dropoutRate: number | null;
};
type Report = {
  activation: { total: Funnel; cohorts: (Funnel & { weekStart: string })[] };
  retention: { cohorts: RetentionCohort[] };
  version: { label: string } | null;
  stages: Stage[];
  excludedOtherVersion: Cell;
};
type Store = {
  read(actor: string, options: { asOf: Date; weeks: number }): Promise<Report>;
};
type Fixture = Awaited<ReturnType<typeof createTestDatabase>>;
type Kind = 'lesson' | 'assignment';
type Seeded = {
  version: string;
  stages: Record<string, string>;
  items: Record<string, { id: string; stage: string }>;
};

// Wednesday. The current UTC week starts Monday 2026-06-08, so the last
// complete week starts 2026-06-01 and the twelfth 2026-03-16.
const AS_OF = '2026-06-10T12:00:00.000Z';
const DAY = 86_400_000;
const at = (base: string, days: number, hours = 0) =>
  new Date(Date.parse(base) + days * DAY + hours * 3_600_000).toISOString();

// Each test closes its databases, so only one is open at a time.
const fixtures: Fixture[] = [];
afterEach(async () => {
  for (const fixture of fixtures.splice(0)) await fixture.close();
});

function createStore(db: unknown): Store {
  const create = (databasePackage as Record<string, unknown>)
    .createAnalyticsStore;
  assert.equal(typeof create, 'function', 'createAnalyticsStore export');
  return (create as (db: unknown) => Store)(db);
}

async function world() {
  const fixture = await createTestDatabase();
  fixtures.push(fixture);
  const { client } = fixture;
  const q = (text: string, params: unknown[] = []) =>
    client.query<Record<string, unknown>>(text, params);
  const id = async (text: string, params: unknown[]) =>
    String((await q(text, params)).rows[0].id);
  let assessment = false;

  const learner = async (
    signup: string,
    { onboarding, timeZone }: { onboarding?: string; timeZone?: string } = {},
  ) => {
    const user = randomUUID();
    await q('insert into auth.users (id) values ($1)', [user]);
    await q(
      `insert into public.profiles (user_id, created_at, updated_at)
       values ($1, $2, $2)`,
      [user, signup],
    );
    if (onboarding || timeZone)
      await q(
        `insert into public.user_preferences
           (user_id, onboarding_completed_at, time_zone, created_at, updated_at)
         values ($1, $2, $3, $4, $4)`,
        [user, onboarding ?? null, timeZone ?? null, signup],
      );
    return user;
  };
  const group = async (
    n: number,
    signup: string,
    options: { onboarding?: string; timeZone?: string } = {},
  ) => {
    const users: string[] = [];
    for (let i = 0; i < n; i++) users.push(await learner(signup, options));
    return users;
  };

  // Seeds one version as a draft, then publishes it and archives older ones.
  const seed = async (
    label: string,
    stages: [key: string, items: [key: string, kind: Kind][]][],
    quiz: string[] = [],
  ): Promise<Seeded> => {
    const track =
      (await q("select id from public.tracks where key = 'front-end'")).rows[0]
        ?.id ??
      (await id(
        "insert into public.tracks (key) values ('front-end') returning id",
        [],
      ));
    const version = await id(
      'insert into public.content_versions (track_id, label) values ($1, $2) returning id',
      [track, label],
    );
    const result: Seeded = { version, stages: {}, items: {} };
    let position = 0;
    for (const [index, [key, items]] of stages.entries()) {
      const stage = await id(
        `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
          values ($1, $2, $3, $2) returning id`,
        [version, key, index + 1],
      );
      result.stages[key] = stage;
      await q('insert into public.stage_classifications values ($1, $2, $3)', [
        stage,
        version,
        'main',
      ]);
      if (quiz.includes(key))
        await q(
          `insert into public.official_quiz_availability
            (stage_version_id, content_version_id, state, quiz_url, source_url, source_name, retrieved_on)
            values ($1, $2, 'available', 'https://elzero.org/quiz/1',
              'https://elzero.org/quiz', 'Reference', '2026-11-21')`,
          [stage, version],
        );
      for (const [itemKey, kind] of items)
        result.items[itemKey] = {
          stage,
          id: await id(
            `insert into public.content_items
              (stage_version_id, content_version_id, item_key, kind, position, title_en)
              values ($1, $2, $3, $4, $5, $3) returning id`,
            [stage, version, itemKey, kind, ++position],
          ),
        };
    }
    await q(
      `update public.content_versions set status = 'archived'
        where track_id = $1 and status = 'published'`,
      [track],
    );
    await q(
      "update public.content_versions set status = 'published' where id = $1",
      [version],
    );
    return result;
  };

  const lesson = (user: string, seeded: Seeded, key: string, when: string) =>
    q(
      `insert into public.lesson_progress (user_id, content_version_id, content_item_id,
        stage_version_id, evidence_source, verification_status, completed_at)
        values ($1, $2, $3, $4, 'self_report', 'unverified', $5)`,
      [
        user,
        seeded.version,
        seeded.items[key].id,
        seeded.items[key].stage,
        when,
      ],
    );
  const submit = (user: string, seeded: Seeded, key: string, when: string) =>
    q(
      `insert into public.assignment_submissions (user_id, content_version_id, content_item_id,
        stage_version_id, status, evidence_source, verification_status, github_url, created_at)
        values ($1, $2, $3, $4, 'submitted', 'github_url', 'unverified',
          'https://github.com/learner/work', $5)`,
      [
        user,
        seeded.version,
        seeded.items[key].id,
        seeded.items[key].stage,
        when,
      ],
    );
  const placement = async (
    user: string,
    started: string,
    submitted?: string,
  ) => {
    if (!assessment) {
      await q(
        `insert into placement_private.assessment_revisions (assessment_key, revision, skill_scope)
         values ('analytics-demo', 1, '{"inventory":{},"skills":[{"key":"s"}]}')`,
      );
      assessment = true;
    }
    await q(
      `insert into public.placement_attempts
        (user_id, assessment_key, assessment_revision, config_version,
         created_at, submitted_at, theory_score)
       values ($1, 'analytics-demo', 1,
         (select min(version) from public.placement_scoring_config), $2, $3, $4)`,
      [user, started, submitted ?? null, submitted ? 80 : null],
    );
  };
  const study = (user: string, started: string) =>
    q(
      `insert into public.study_sessions
        (user_id, idempotency_key, state, started_at, ended_at, accumulated_seconds,
         created_at, updated_at)
       values ($1, $2, 'ended', $3, $3::timestamptz + interval '10 minutes', 600, $3, $3)`,
      [user, randomUUID(), started],
    );
  const outcome = (
    user: string,
    seeded: Seeded,
    stage: string,
    value: 'completed_learning' | 'completed_alternative',
  ) =>
    q(
      `insert into public.stage_progress
        (user_id, content_version_id, stage_version_id, source, outcome)
       values ($1, $2, $3, 'server', $4)`,
      [user, seeded.version, seeded.stages[stage], value],
    );
  const grant = async (user: string, role: string) => {
    if (role === 'admin' || role === 'moderator')
      await q(
        'insert into admin_private.role_grants (user_id, role) values ($1, $2)',
        [user, role],
      );
    else if (role === 'editor' || role === 'publisher')
      await q(
        'insert into content_admin.grants (user_id, role) values ($1, $2)',
        [user, role],
      );
    else if (role === 'reviewer')
      await q(
        'insert into manual_review_private.reviewers (user_id) values ($1)',
        [user],
      );
    else throw new Error(`unknown role ${role}`);
  };
  // The acting admin signed up long before every reported cohort.
  const admin = async (signup = '2025-01-06T10:00:00.000Z') => {
    const user = await learner(signup);
    await grant(user, 'admin');
    return user;
  };
  const store = createStore(fixture.db);
  const read = async (actor: string, weeks = 12, asOf = AS_OF) => {
    await client.exec('set session authorization elzero_api');
    try {
      return await store.read(actor, { asOf: new Date(asOf), weeks });
    } finally {
      await client.exec('set session authorization postgres');
    }
  };
  return {
    fixture,
    q,
    learner,
    group,
    seed,
    lesson,
    submit,
    placement,
    study,
    outcome,
    grant,
    admin,
    read,
  };
}

// A cell as one comparable value.
const v = (cell: Cell | null) => {
  if (cell === null) return 'pending';
  if (cell.suppressed) {
    assert.equal(cell.value, null, 'a suppressed cell has no value');
    return 'suppressed';
  }
  return cell.value;
};
const funnelOf = (f: Funnel) => [
  v(f.signedUp),
  v(f.onboardingCompleted),
  v(f.anyLearningAction),
  v(f.activated),
];
const activationCohort = (report: Report, week: string) => {
  const cohort = report.activation.cohorts.find((c) => c.weekStart === week);
  assert.ok(cohort, `activation cohort ${week}`);
  return cohort;
};
const retentionCohort = (report: Report, week: string) => {
  const cohort = report.retention.cohorts.find((c) => c.weekStart === week);
  assert.ok(cohort, `retention cohort ${week}`);
  return cohort;
};
const offsetOf = (cohort: RetentionCohort, offset: number) => {
  const week = cohort.weeks.find((w) => w.offset === offset);
  assert.ok(week, `offset ${offset} of ${cohort.weekStart}`);
  return week;
};
const stageOf = (report: Report, key: string) => {
  const stage = report.stages.find((s) => s.key === key);
  assert.ok(stage, `stage ${key}`);
  return stage;
};
const stageCells = (s: Stage) => ({
  reached: v(s.reached),
  finished: v(s.finished),
  inProgress: v(s.inProgress),
  dropped: v(s.dropped),
});
const near = (actual: number | null, expected: number, why: string) => {
  assert.equal(typeof actual, 'number', `${why}: a number`);
  assert.ok(
    Math.abs((actual as number) - expected) < 0.005,
    `${why}: ${actual} is about ${expected}`,
  );
};
const failsWith = async (promise: Promise<unknown>, code: string) =>
  assert.rejects(promise, (error: { code?: unknown }) => {
    assert.equal(error?.code, code);
    return true;
  });
const isMonday = (date: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(date) &&
  new Date(`${date}T00:00:00Z`).getUTCDay() === 1;

// --- AC6: activation ---------------------------------------------------------------

test('AC6: activation counts a first learning action within 7 days of signup, per weekly cohort', async () => {
  const w = await world();
  const v1 = await w.seed('v1', [
    [
      'html',
      [
        ['h.l1', 'lesson'],
        ['h.l2', 'lesson'],
        ['h.a1', 'assignment'],
      ],
    ],
  ]);
  const W1 = '2026-05-04T10:00:00.000Z';
  const onboarding = at(W1, 0, 1);
  for (const u of await w.group(5, W1, { onboarding }))
    await w.lesson(u, v1, 'h.l1', at(W1, 6));
  for (const u of await w.group(5, W1, { onboarding }))
    await w.submit(u, v1, 'h.a1', at(W1, 2));
  for (const u of await w.group(5, W1, { onboarding }))
    await w.lesson(u, v1, 'h.l1', at(W1, 8));
  await w.group(5, W1, { onboarding });
  // Activity that is not a learning action does not activate.
  for (const u of await w.group(5, W1)) {
    await w.study(u, at(W1, 1));
    await w.placement(u, at(W1, 1));
  }
  // Pending: some members of the 2026-06-01 cohort are inside their 7 days.
  const W3 = '2026-06-01T10:00:00.000Z';
  for (const u of await w.group(5, W3, { onboarding: at(W3, 0, 1) }))
    await w.lesson(u, v1, 'h.l1', at(W3, 1));
  await w.group(5, '2026-06-06T10:00:00.000Z', {
    onboarding: '2026-06-06T11:00:00.000Z',
  });
  // Outside the 12 reported weeks.
  for (const u of await w.group(5, '2026-01-05T10:00:00.000Z', {
    onboarding: '2026-01-05T11:00:00.000Z',
  }))
    await w.lesson(u, v1, 'h.l1', '2026-01-06T10:00:00.000Z');

  const report = await w.read(await w.admin());
  const first = activationCohort(report, '2026-05-04');
  assert.deepEqual(funnelOf(first), [25, 20, 15, 10]);
  near(first.activationRate, 0.4, 'activation rate');
  const pending = activationCohort(report, '2026-06-01');
  assert.deepEqual(funnelOf(pending), [10, 10, 5, 'pending']);
  assert.equal(pending.activationRate, null, 'pending rate');
  assert.equal(v(report.activation.total.signedUp), 35, 'total signed up');
  assert.equal(v(report.activation.total.onboardingCompleted), 30);
  assert.equal(v(report.activation.total.anyLearningAction), 20);
  assert.ok(
    !report.activation.cohorts.some((c) => c.weekStart === '2026-01-05'),
    'no cohort outside the window',
  );
});

// Round 2 (team lead, matching the owner's approved Q2 definition):
// onboarding is reported beside the funnel, not required for it, so the
// chain that never increases is signed up >= any learning action >=
// activated, and signed up >= onboarding completed.
test('AC6: funnel steps never increase down the funnel', async () => {
  const w = await world();
  const v1 = await w.seed('v1', [['html', [['h.l1', 'lesson']]]]);
  const W1 = '2026-05-04T10:00:00.000Z';
  for (const u of await w.group(5, W1, { onboarding: at(W1, 0, 1) }))
    await w.lesson(u, v1, 'h.l1', at(W1, 1));
  const W2 = '2026-05-11T10:00:00.000Z';
  await w.group(5, W2, { onboarding: at(W2, 0, 1) });
  // Learning actions without completing onboarding still activate.
  for (const u of await w.group(10, W2))
    await w.lesson(u, v1, 'h.l1', at(W2, 1));
  const report = await w.read(await w.admin());
  const funnels: Funnel[] = [
    report.activation.total,
    ...report.activation.cohorts,
  ];
  assert.ok(report.activation.cohorts.length >= 2, 'cohorts reported');
  for (const funnel of funnels) {
    const [signedUp, onboarded, acted, activated] = funnelOf(funnel);
    const chain = [signedUp, acted, activated].filter(
      (step): step is number => typeof step === 'number',
    );
    for (let i = 1; i < chain.length; i++)
      assert.ok(
        chain[i] <= chain[i - 1],
        `steps never increase: ${JSON.stringify(funnelOf(funnel))}`,
      );
    if (typeof signedUp === 'number' && typeof onboarded === 'number')
      assert.ok(onboarded <= signedUp, 'onboarding <= signed up');
  }
  assert.deepEqual(
    funnelOf(activationCohort(report, '2026-05-11')),
    [15, 5, 10, 10],
  );
});

// --- AC7: retention ------------------------------------------------------------------

test('AC7: retention windows are [7n, 7n+7) days after each signup and every activity source counts on its own', async () => {
  const w = await world();
  const v1 = await w.seed('v1', [
    [
      'html',
      [
        ['h.l1', 'lesson'],
        ['h.l2', 'lesson'],
        ['h.a1', 'assignment'],
      ],
    ],
  ]);
  const C = '2026-03-30T10:00:00.000Z';
  for (const u of await w.group(5, C)) {
    await w.lesson(u, v1, 'h.l1', at(C, 7));
    await w.study(u, at(C, 13));
  }
  for (const u of await w.group(5, C)) await w.lesson(u, v1, 'h.l1', at(C, 14));
  for (const u of await w.group(5, C))
    await w.lesson(u, v1, 'h.l1', at(C, 28, 12));
  for (const u of await w.group(5, C))
    await w.submit(u, v1, 'h.a1', at(C, 28, 12));
  for (const u of await w.group(5, C)) await w.placement(u, at(C, 28, 12));
  for (const u of await w.group(5, C))
    await w.placement(u, at(C, 24), at(C, 29));
  for (const u of await w.group(5, C)) await w.study(u, at(C, 29));
  // No activity; UTC weeks, whatever the learner's own time zone.
  await w.group(2, '2026-03-30T00:00:00.000Z');
  await w.group(2, '2026-04-05T23:30:00.000Z', { timeZone: 'Asia/Tokyo' });
  await w.group(1, C);
  // Pending: the 2026-06-01 cohort's first window has not ended.
  for (const u of await w.group(5, '2026-06-01T10:00:00.000Z'))
    await w.lesson(u, v1, 'h.l2', '2026-06-02T10:00:00.000Z');

  const report = await w.read(await w.admin());
  const cohort = retentionCohort(report, '2026-03-30');
  assert.equal(v(cohort.size), 40, 'cohort size');
  assert.deepEqual(
    [1, 2, 4, 8].map((n) => v(offsetOf(cohort, n).retained)),
    [5, 5, 25, 0],
    'retained at offsets 1, 2, 4, 8',
  );
  near(offsetOf(cohort, 1).rate, 0.125, 'offset 1 rate');
  near(offsetOf(cohort, 4).rate, 0.625, 'offset 4 rate');
  assert.equal(offsetOf(cohort, 8).rate, null, 'rate of 0 is null');
  assert.ok(
    !report.retention.cohorts.some((c) => c.weekStart === '2026-04-06'),
    'a Sunday 23:30 UTC signup belongs to the week before',
  );
  const pending = retentionCohort(report, '2026-06-01');
  assert.equal(v(pending.size), 5);
  for (const n of [1, 2, 4, 8]) {
    assert.equal(offsetOf(pending, n).retained, null, `offset ${n} pending`);
    assert.equal(offsetOf(pending, n).rate, null, `offset ${n} rate pending`);
  }
});

test('AC7: cohorts are the last `weeks` complete UTC ISO weeks', async () => {
  const w = await world();
  const v1 = await w.seed('v1', [['html', [['h.l1', 'lesson']]]]);
  for (const signup of [
    '2026-03-09T10:00:00.000Z',
    '2026-03-30T10:00:00.000Z',
    '2026-05-27T10:00:00.000Z',
    '2026-06-01T10:00:00.000Z',
    '2026-06-09T10:00:00.000Z',
  ])
    for (const u of await w.group(5, signup))
      await w.lesson(u, v1, 'h.l1', at(signup, 0, 2));
  const actor = await w.admin();
  const twelve = await w.read(actor, 12);
  const two = await w.read(actor, 2);
  for (const [report, weeks, earliest] of [
    [twelve, 12, '2026-03-16'],
    [two, 2, '2026-05-25'],
  ] as const)
    for (const kind of ['activation', 'retention'] as const) {
      const starts = report[kind].cohorts.map((c) => c.weekStart);
      assert.ok(starts.length <= weeks, `${kind}: at most ${weeks} cohorts`);
      assert.equal(new Set(starts).size, starts.length, `${kind}: unique`);
      for (const start of starts) {
        assert.ok(isMonday(start), `${kind}: ${start} is a Monday`);
        assert.ok(start >= earliest, `${kind}: ${start} >= ${earliest}`);
        assert.ok(start <= '2026-06-01', `${kind}: ${start} is complete`);
      }
      assert.ok(starts.includes('2026-06-01'), `${kind}: last week`);
      assert.ok(starts.includes('2026-05-25'), `${kind}: week before`);
    }
  assert.ok(
    twelve.retention.cohorts.some((c) => c.weekStart === '2026-03-30'),
    'week 10 back is inside 12 weeks',
  );
  assert.ok(
    !two.retention.cohorts.some((c) => c.weekStart === '2026-03-30'),
    'week 10 back is outside 2 weeks',
  );
  assert.equal(v(retentionCohort(twelve, '2026-05-25').size), 5);
});

// --- AC8: stage funnel -----------------------------------------------------------

test('AC8: reached, finished, dropped and in progress per stage of the published version, in order', async () => {
  const w = await world();
  const asOf = AS_OF;
  const old = await w.seed('v1', [['html', [['h.l1', 'lesson']]]]);
  const signup = '2026-03-02T10:00:00.000Z';
  const may = '2026-05-01T10:00:00.000Z';
  // Learning actions on the version that is no longer published.
  for (const u of await w.group(5, signup)) await w.lesson(u, old, 'h.l1', may);
  const v2 = await w.seed(
    'v2',
    [
      [
        'html',
        [
          ['h.l1', 'lesson'],
          ['h.l2', 'lesson'],
          ['h.a1', 'assignment'],
        ],
      ],
      [
        'css',
        [
          ['c.l1', 'lesson'],
          ['c.l2', 'lesson'],
          ['c.a1', 'assignment'],
        ],
      ],
      ['js', [['j.l1', 'lesson']]],
    ],
    ['html'],
  );
  // Finished every lesson and assignment; the available quiz is not needed.
  for (const u of await w.group(5, signup)) {
    await w.lesson(u, v2, 'h.l1', may);
    await w.lesson(u, v2, 'h.l2', at(may, 0, 1));
    await w.submit(u, v2, 'h.a1', at(may, 0, 2));
  }
  // Finished by stage_progress outcome.
  const byOutcome = await w.group(5, signup);
  for (const [i, u] of byOutcome.entries()) {
    await w.lesson(u, v2, 'h.l1', may);
    await w.outcome(
      u,
      v2,
      'html',
      i < 3 ? 'completed_learning' : 'completed_alternative',
    );
  }
  // Inactive for 15 days: dropped.
  for (const u of await w.group(5, signup))
    await w.lesson(u, v2, 'h.l1', at(asOf, -15));
  // Inactive for 13 days: in progress.
  for (const u of await w.group(5, signup))
    await w.lesson(u, v2, 'h.l1', at(asOf, -13));
  // Latest learning action in a later stage: dropped there, not in html.
  for (const u of await w.group(5, signup)) {
    await w.lesson(u, v2, 'h.l1', may);
    await w.lesson(u, v2, 'c.l1', at(may, 1));
  }
  // Any recent activity keeps a learner in progress.
  for (const u of await w.group(5, signup)) {
    await w.lesson(u, v2, 'h.l1', may);
    await w.study(u, at(asOf, -3));
  }
  // Activity without a learning action reaches no stage.
  for (const u of await w.group(5, signup)) {
    await w.placement(u, may, at(may, 0, 1));
    await w.study(u, may);
  }

  const report = await w.read(await w.admin());
  assert.deepEqual(report.version, { label: 'v2' });
  assert.deepEqual(
    report.stages.map((s) => s.key),
    ['html', 'css', 'js'],
  );
  assert.deepEqual(stageCells(stageOf(report, 'html')), {
    reached: 30,
    finished: 10,
    inProgress: 15,
    dropped: 5,
  });
  near(stageOf(report, 'html').dropoutRate, 5 / 30, 'html dropout rate');
  assert.deepEqual(stageCells(stageOf(report, 'css')), {
    reached: 5,
    finished: 0,
    inProgress: 0,
    dropped: 5,
  });
  near(stageOf(report, 'css').dropoutRate, 1, 'css dropout rate');
  assert.equal(v(report.excludedOtherVersion), 5, 'other version learners');
});

test('AC8: no published version gives no stages and a null version', async () => {
  const w = await world();
  const signup = '2026-05-04T10:00:00.000Z';
  for (const u of await w.group(5, signup)) await w.study(u, at(signup, 1));
  const report = await w.read(await w.admin());
  assert.deepEqual(report.stages, []);
  assert.equal(report.version, null);
  assert.equal(v(activationCohort(report, '2026-05-04').signedUp), 5);
});

test('AC15: conflicting publications fail with unavailable', async () => {
  const w = await world();
  await w.seed('v1', [['html', [['h.l1', 'lesson']]]]);
  const track = (
    await w.q("select id from public.tracks where key = 'front-end'")
  ).rows[0].id;
  const second = (
    await w.q(
      "insert into public.content_versions (track_id, label) values ($1, 'v2') returning id",
      [track],
    )
  ).rows[0].id;
  await w.q(
    "update public.content_versions set status = 'published' where id = $1",
    [second],
  );
  await failsWith(w.read(await w.admin()), 'unavailable');
});

// --- AC9: suppression ------------------------------------------------------------

test('AC9: counts of 1 to 4 and every cell of a cohort or stage under 5 are suppressed; zero shows as 0', async () => {
  const w = await world();
  // Two lessons a stage, so one lesson does not finish it.
  const v1 = await w.seed('v1', [
    [
      'four',
      [
        ['f.l1', 'lesson'],
        ['f.l2', 'lesson'],
      ],
    ],
    [
      'five',
      [
        ['v.l1', 'lesson'],
        ['v.l2', 'lesson'],
      ],
    ],
    [
      'other',
      [
        ['o.l1', 'lesson'],
        ['o.l2', 'lesson'],
      ],
    ],
  ]);
  const old = '2026-02-02T10:00:00.000Z';
  for (const u of await w.group(4, old))
    await w.lesson(u, v1, 'f.l1', '2026-04-01T10:00:00.000Z');
  for (const u of await w.group(5, old))
    await w.lesson(u, v1, 'v.l1', '2026-04-01T10:00:00.000Z');
  const K4 = '2026-04-06T10:00:00.000Z';
  for (const u of await w.group(4, K4, { onboarding: at(K4, 0, 1) }))
    await w.lesson(u, v1, 'o.l1', at(K4, 1));
  const K5 = '2026-04-13T10:00:00.000Z';
  for (const u of await w.group(5, K5, { onboarding: at(K5, 0, 1) }))
    await w.lesson(u, v1, 'o.l1', at(K5, 1));
  const K20 = '2026-04-20T10:00:00.000Z';
  const twenty = await w.group(20, K20, { onboarding: at(K20, 0, 1) });
  for (const u of twenty.slice(0, 3)) await w.lesson(u, v1, 'o.l1', at(K20, 1));
  await w.group(5, '2026-04-27T10:00:00.000Z');

  const report = await w.read(await w.admin());
  const four = activationCohort(report, '2026-04-06');
  assert.deepEqual(funnelOf(four), [
    'suppressed',
    'suppressed',
    'suppressed',
    'suppressed',
  ]);
  assert.equal(four.activationRate, null);
  const fourRetained = retentionCohort(report, '2026-04-06');
  assert.equal(v(fourRetained.size), 'suppressed');
  for (const n of [1, 2, 4]) {
    assert.equal(
      v(offsetOf(fourRetained, n).retained),
      'suppressed',
      `offset ${n} of a cohort of 4`,
    );
    assert.equal(offsetOf(fourRetained, n).rate, null);
  }
  const five = activationCohort(report, '2026-04-13');
  assert.deepEqual(funnelOf(five), [5, 5, 5, 5]);
  near(five.activationRate, 1, 'rate 5 of 5');
  const fiveRetained = retentionCohort(report, '2026-04-13');
  assert.equal(v(fiveRetained.size), 5);
  assert.equal(v(offsetOf(fiveRetained, 1).retained), 0, 'zero shows as 0');
  assert.equal(offsetOf(fiveRetained, 1).rate, null, 'rate of 0 is null');
  const k20 = activationCohort(report, '2026-04-20');
  assert.deepEqual(funnelOf(k20), [20, 20, 'suppressed', 'suppressed']);
  assert.equal(k20.activationRate, null, 'rate of 3 over 20 is null');
  const none = activationCohort(report, '2026-04-27');
  assert.deepEqual(funnelOf(none), [5, 0, 0, 0]);
  assert.equal(none.activationRate, null);
  assert.deepEqual(stageCells(stageOf(report, 'four')), {
    reached: 'suppressed',
    finished: 'suppressed',
    inProgress: 'suppressed',
    dropped: 'suppressed',
  });
  assert.equal(stageOf(report, 'four').dropoutRate, null);
  assert.deepEqual(stageCells(stageOf(report, 'five')), {
    reached: 5,
    finished: 0,
    inProgress: 0,
    dropped: 5,
  });
  assert.equal(v(report.excludedOtherVersion), 0);
  // No count from 1 to 4 appears anywhere.
  const counts = JSON.stringify(report).match(/"value":\d+/g) ?? [];
  for (const entry of counts)
    assert.ok(!/"value":[1-4]$/.test(entry), `${entry} is not shown`);
});

// --- Round 2: secondary suppression ---------------------------------------------
// A hidden cell must not be recoverable from shown ones: the activation
// total adds up only shown cohort cells, and the three parts of a stage
// (which add up to reached) are suppressed together.

const shownSum = (cells: (Cell | null)[]) =>
  cells
    .map(v)
    .filter((n): n is number => typeof n === 'number')
    .reduce((a, b) => a + b, 0);

test('AC9 (round 2): the activation total holds nothing beyond the shown cohort cells, whatever `weeks` is', async () => {
  const w = await world();
  const v1 = await w.seed('v1', [['html', [['h.l1', 'lesson']]]]);
  // The oldest of 9 weeks: a cohort of 4, every cell suppressed.
  const A = '2026-04-06T10:00:00.000Z';
  for (const u of await w.group(4, A, { onboarding: at(A, 0, 1) }))
    await w.lesson(u, v1, 'h.l1', at(A, 1));
  // 20 members, 3 of them act: acted and activated are suppressed.
  const B = '2026-04-13T10:00:00.000Z';
  const b = await w.group(20, B, { onboarding: at(B, 0, 1) });
  for (const u of b.slice(0, 3)) await w.lesson(u, v1, 'h.l1', at(B, 1));
  // 10 members, 6 onboarded and activated.
  const C = '2026-04-20T10:00:00.000Z';
  for (const u of await w.group(6, C, { onboarding: at(C, 0, 1) }))
    await w.lesson(u, v1, 'h.l1', at(C, 2));
  await w.group(4, C);
  // Pending: 7 members act at once, but not every 168 hours have passed.
  const D = '2026-06-01T10:00:00.000Z';
  for (const u of await w.group(5, D)) await w.lesson(u, v1, 'h.l1', at(D, 1));
  for (const u of await w.group(2, '2026-06-06T10:00:00.000Z'))
    await w.lesson(u, v1, 'h.l1', '2026-06-07T10:00:00.000Z');

  const actor = await w.admin();
  const nine = await w.read(actor, 9);
  assert.deepEqual(funnelOf(activationCohort(nine, '2026-04-06')), [
    'suppressed',
    'suppressed',
    'suppressed',
    'suppressed',
  ]);
  assert.deepEqual(funnelOf(activationCohort(nine, '2026-04-13')), [
    20,
    20,
    'suppressed',
    'suppressed',
  ]);
  assert.deepEqual(
    funnelOf(activationCohort(nine, '2026-04-20')),
    [10, 6, 6, 6],
  );
  assert.deepEqual(funnelOf(activationCohort(nine, '2026-06-01')), [
    7,
    0,
    7,
    'pending',
  ]);
  const { total, cohorts } = nine.activation;
  for (const step of [
    'signedUp',
    'onboardingCompleted',
    'anyLearningAction',
    'activated',
  ] as const)
    assert.equal(
      v(total[step]),
      shownSum(cohorts.map((c) => c[step])),
      `total ${step} is the sum of shown cohort cells`,
    );
  assert.deepEqual(funnelOf(total), [37, 26, 13, 6]);
  // Only cohorts whose 168 hours have passed and whose activated is shown.
  near(total.activationRate, 0.6, 'total rate over closed, shown cohorts');
  // A wider window that only adds a suppressed cohort changes no total.
  const eight = await w.read(actor, 8);
  assert.ok(
    !eight.activation.cohorts.some((c) => c.weekStart === '2026-04-06'),
    'the cohort of 4 is outside 8 weeks',
  );
  assert.deepEqual(eight.activation.total, nine.activation.total);
});

test('AC9 (round 2): a total with nothing shown behind it is suppressed or pending, not 0', async () => {
  const w = await world();
  const v1 = await w.seed('v1', [['html', [['h.l1', 'lesson']]]]);
  const A = '2026-04-06T10:00:00.000Z';
  for (const u of await w.group(3, A, { onboarding: at(A, 0, 1) }))
    await w.lesson(u, v1, 'h.l1', at(A, 1));
  const report = await w.read(await w.admin());
  assert.deepEqual(funnelOf(report.activation.total), [
    'suppressed',
    'suppressed',
    'suppressed',
    'suppressed',
  ]);
  assert.equal(report.activation.total.activationRate, null);

  const p = await world();
  const v2 = await p.seed('v1', [['html', [['h.l1', 'lesson']]]]);
  const D = '2026-06-06T10:00:00.000Z';
  for (const u of await p.group(5, D)) await p.lesson(u, v2, 'h.l1', at(D, 1));
  const pending = await p.read(await p.admin());
  assert.deepEqual(funnelOf(pending.activation.total), [5, 0, 5, 'pending']);
  assert.equal(pending.activation.total.activationRate, null);
});

test('AC9 (round 2): one suppressed part of a stage suppresses finished, inProgress and dropped together', async () => {
  const w = await world();
  const v1 = await w.seed('v1', [
    [
      'alpha',
      [
        ['a.l1', 'lesson'],
        ['a.l2', 'lesson'],
      ],
    ],
    [
      'beta',
      [
        ['b.l1', 'lesson'],
        ['b.l2', 'lesson'],
      ],
    ],
    [
      'gamma',
      [
        ['g.l1', 'lesson'],
        ['g.l2', 'lesson'],
      ],
    ],
  ]);
  const signup = '2026-03-02T10:00:00.000Z';
  // alpha: reached 20, finished 0, inProgress 17, dropped 3.
  for (const u of await w.group(3, signup))
    await w.lesson(u, v1, 'a.l1', at(AS_OF, -15));
  for (const u of await w.group(17, signup))
    await w.lesson(u, v1, 'a.l1', at(AS_OF, -3));
  // beta: reached 20, finished 2, inProgress 18, dropped 0.
  for (const u of await w.group(2, signup)) {
    await w.lesson(u, v1, 'b.l1', at(AS_OF, -4));
    await w.lesson(u, v1, 'b.l2', at(AS_OF, -3));
  }
  for (const u of await w.group(18, signup))
    await w.lesson(u, v1, 'b.l1', at(AS_OF, -3));
  // gamma: nothing from 1 to 4, so every cell shows.
  for (const u of await w.group(5, signup)) {
    await w.lesson(u, v1, 'g.l1', at(AS_OF, -4));
    await w.lesson(u, v1, 'g.l2', at(AS_OF, -3));
  }
  for (const u of await w.group(5, signup))
    await w.lesson(u, v1, 'g.l1', at(AS_OF, -3));

  const report = await w.read(await w.admin());
  for (const key of ['alpha', 'beta']) {
    assert.deepEqual(
      stageCells(stageOf(report, key)),
      {
        reached: 20,
        finished: 'suppressed',
        inProgress: 'suppressed',
        dropped: 'suppressed',
      },
      `${key}: no part can be worked out from reached and the others`,
    );
    assert.equal(stageOf(report, key).dropoutRate, null, `${key} rate`);
  }
  assert.deepEqual(stageCells(stageOf(report, 'gamma')), {
    reached: 10,
    finished: 5,
    inProgress: 5,
    dropped: 0,
  });
});

// --- AC10: staff exclusion -------------------------------------------------------

test('AC10: admins, moderators, editors, publishers and reviewers change no count', async () => {
  const w = await world();
  const v1 = await w.seed('v1', [
    [
      'html',
      [
        ['h.l1', 'lesson'],
        ['h.a1', 'assignment'],
      ],
    ],
  ]);
  const C = '2026-03-30T10:00:00.000Z';
  const active = async (u: string) => {
    await w.lesson(u, v1, 'h.l1', at(C, 1));
    await w.study(u, at(C, 8));
  };
  for (const u of await w.group(5, C, { onboarding: at(C, 0, 1) }))
    await active(u);
  // The acting admin is active in the same cohort.
  const actor = await w.learner(at(C, 0, 1), { onboarding: at(C, 0, 2) });
  await w.grant(actor, 'admin');
  await active(actor);
  const baseline = await w.read(actor);
  assert.deepEqual(
    funnelOf(activationCohort(baseline, '2026-03-30')),
    [5, 5, 5, 5],
  );
  assert.equal(v(stageOf(baseline, 'html').reached), 5);
  const comparable = (report: Report) => ({
    activation: report.activation,
    retention: report.retention,
    version: report.version,
    stages: report.stages,
    excludedOtherVersion: report.excludedOtherVersion,
  });
  for (const role of [
    'admin',
    'moderator',
    'editor',
    'publisher',
    'reviewer',
  ]) {
    const staff = await w.learner(at(C, 0, 2), { onboarding: at(C, 0, 3) });
    await active(staff);
    await w.submit(staff, v1, 'h.a1', at(C, 15));
    await w.placement(staff, at(C, 29), at(C, 29, 1));
    await w.grant(staff, role);
    assert.deepEqual(
      comparable(await w.read(actor)),
      comparable(baseline),
      `${role} changes no count`,
    );
  }
  // The same activity by a learner does change the counts.
  await active(await w.learner(at(C, 0, 2), { onboarding: at(C, 0, 3) }));
  const after6 = await w.read(actor);
  assert.equal(v(activationCohort(after6, '2026-03-30').signedUp), 6);
});

// --- AC4 / AC12: store refusals ------------------------------------------------

test('AC4/AC12: the store refuses a non-admin with forbidden and out-of-range input with invalid', async () => {
  const w = await world();
  const actor = await w.admin();
  for (const role of ['moderator', 'editor', 'publisher', 'reviewer']) {
    const staff = await w.learner('2025-02-03T10:00:00.000Z');
    await w.grant(staff, role);
    await failsWith(w.read(staff), 'forbidden');
  }
  await failsWith(w.read(await w.learner(AS_OF)), 'forbidden');
  await failsWith(w.read(actor, 0), 'invalid');
  await failsWith(w.read(actor, 27), 'invalid');
  await failsWith(
    w.read(actor, 12, new Date(Date.now() + 10 * 60_000).toISOString()),
    'invalid',
  );
});

// --- AC13: nothing written ---------------------------------------------------------

const watched = [
  'public.profiles',
  'public.user_preferences',
  'public.lesson_progress',
  'public.assignment_submissions',
  'public.placement_attempts',
  'public.study_sessions',
  'public.stage_progress',
  'public.content_versions',
  'public.stage_versions',
  'public.content_items',
  'admin_private.role_grants',
  'content_admin.grants',
  'manual_review_private.reviewers',
];

type Runner = (text: string, ...rest: unknown[]) => Promise<unknown>;
type Spied = {
  query: Runner;
  exec: Runner;
  transaction: (cb: (tx: Spied) => Promise<unknown>) => Promise<unknown>;
};
// Records every SQL text the store sends, inside transactions too.
async function recordSql<T>(fixture: Fixture, fn: () => Promise<T>) {
  const client = fixture.client as unknown as Spied;
  const seen: string[] = [];
  const wrap = (target: Spied) => {
    for (const name of ['query', 'exec'] as const) {
      const original = target[name].bind(target);
      target[name] = (text: string, ...rest: unknown[]) => {
        seen.push(String(text));
        return original(text, ...rest);
      };
    }
  };
  const transaction = client.transaction.bind(client);
  wrap(client);
  client.transaction = (cb) =>
    transaction((tx) => {
      wrap(tx);
      return cb(tx);
    });
  try {
    return { result: await fn(), seen };
  } finally {
    for (const name of ['query', 'exec', 'transaction'] as const)
      delete (client as Partial<Spied>)[name];
  }
}

test('AC13: a read writes nothing and runs in one read-only repeatable read transaction', async () => {
  const w = await world();
  const v1 = await w.seed('v1', [['html', [['h.l1', 'lesson']]]]);
  const C = '2026-03-30T10:00:00.000Z';
  for (const u of await w.group(5, C, { onboarding: at(C, 0, 1) })) {
    await w.lesson(u, v1, 'h.l1', at(C, 1));
    await w.study(u, at(C, 8));
    await w.placement(u, at(C, 9), at(C, 9, 1));
    await w.outcome(u, v1, 'html', 'completed_learning');
  }
  const actor = await w.admin();
  const snapshot = async () => {
    const result: Record<string, unknown> = {};
    for (const table of watched)
      result[table] = (
        await w.q(
          `select count(*)::int n,
              coalesce(string_agg(xmin::text || ':' || ctid::text, ',' order by ctid), '') x
             from ${table}`,
        )
      ).rows[0];
    result.relations = (
      await w.q('select count(*)::int n from pg_class')
    ).rows[0].n;
    return result;
  };
  const before = await snapshot();
  const { seen } = await recordSql(w.fixture, () => w.read(actor));
  assert.deepEqual(await snapshot(), before, 'no row or relation changed');
  assert.ok(
    seen.some((text) => /\bread only\b/i.test(text)),
    'the transaction is read only',
  );
  assert.ok(
    seen.some((text) => /\brepeatable read\b/i.test(text)),
    'the transaction is repeatable read',
  );
  for (const fn of ['activation', 'retention', 'stage_funnel'])
    assert.ok(
      seen.some((text) => text.includes(`analytics_private.${fn}`)),
      `${fn} called`,
    );
  assert.ok(
    !seen.some((text) =>
      /\b(insert|update|delete|truncate|create)\b/i.test(text),
    ),
    'no write statement sent',
  );
});

test('round 2: a read runs under a statement timeout set inside its transaction', async () => {
  const w = await world();
  const actor = await w.admin();
  const { seen } = await recordSql(w.fixture, () => w.read(actor));
  assert.ok(
    seen.some((text) => /\bset local statement_timeout\b/i.test(text)),
    'set local statement_timeout sent',
  );
});
