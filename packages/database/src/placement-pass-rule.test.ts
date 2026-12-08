import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import type { Transaction } from '@electric-sql/pglite';
import { createPlacementAttemptStore } from './placement-attempts.js';
import { createTestDatabase } from './testing.js';

// Contract (B026): placement_results (one insert-only row per attempt),
// placement_unlocks (one per learner + stage), config columns attempt_cap and
// lock_hours, and placement_attempts_private.record_result(attempt, practical,
// source, verified) callable only by elzero_api.

let database: Awaited<ReturnType<typeof createTestDatabase>>;
before(async () => {
  database = await createTestDatabase();
  await database.client.query(
    `insert into placement_private.assessment_revisions (assessment_key, revision, skill_scope)
     values ('pr-demo', 1,
       '{"inventory":{"trackKey":"front-end","courseKey":"html"},"skills":[{"key":"s"}]}')`,
  );
});
after(() => database.close());

const asRole = async <T>(
  role: string,
  user: string | null,
  run: (tx: Transaction) => Promise<T>,
) =>
  database.client.transaction(async (tx) => {
    await tx.exec(`set local role ${role}`);
    if (user)
      await tx.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: user }),
      ]);
    return run(tx);
  });

async function newAttempt(
  theory: number | null,
  opts: { user?: string; config?: number } = {},
) {
  const { client } = database;
  const user = opts.user ?? randomUUID();
  if (!opts.user)
    await client.query('insert into auth.users (id) values ($1)', [user]);
  const { rows } = await client.query<{ id: string }>(
    `insert into public.placement_attempts
      (user_id, assessment_key, assessment_revision, config_version)
     values ($1, 'pr-demo', 1, coalesce($2, (select min(version) from public.placement_scoring_config)))
     returning id`,
    [user, opts.config ?? null],
  );
  const id = rows[0].id;
  if (theory !== null)
    await client.query(
      'update public.placement_attempts set theory_score = $2, submitted_at = now() where id = $1',
      [id, theory],
    );
  return { id, user };
}

const record = (
  attempt: string,
  practical: number | null,
  source = 'grading_job',
  verified = true,
) =>
  asRole('elzero_api', null, (tx) =>
    tx.query<{ r: { outcome: string } }>(
      'select placement_attempts_private.record_result($1::uuid, $2::numeric, $3, $4) as r',
      [attempt, practical, source, verified],
    ),
  );

const resultRows = async (attempt: string) =>
  (
    await database.client.query<Record<string, unknown>>(
      'select * from public.placement_results where attempt_id = $1',
      [attempt],
    )
  ).rows;

const boundaries: [string, number, number, 'pass' | 'fail'][] = [
  ['overall 79.99 fails', 70, 86.65, 'fail'],
  ['overall 80.00 passes', 65, 90, 'pass'],
  ['theory 59.99 fails', 59.99, 100, 'fail'],
  ['theory 60 passes', 60, 100, 'pass'],
  ['practical 69.99 fails', 100, 69.99, 'fail'],
  ['practical 70 passes', 100, 70, 'pass'],
];
for (const [name, theory, practical, verdict] of boundaries)
  test(`AC1: boundary ${name}`, async () => {
    const a = await newAttempt(theory);
    await record(a.id, practical);
    const [row] = await resultRows(a.id);
    assert.equal(row.verdict, verdict);
  });

test('AC1: overall = theory*weight + practical*weight from the pinned config', async () => {
  const a = await newAttempt(70);
  await record(a.id, 86.65);
  const [row] = await resultRows(a.id);
  assert.equal(Number(row.overall_score), 79.99);
});

test('AC1: thresholds and weights come from the pinned config row, not constants', async () => {
  const { client } = database;
  await client.exec(`
    create temp table cfg_copy as select * from public.placement_scoring_config where version = 1;
    update cfg_copy set version = 99, theory_weight = 50, practical_weight = 50,
      overall_pass_threshold = 50, theory_pass_threshold = 10, practical_pass_threshold = 10;
    insert into public.placement_scoring_config select * from cfg_copy;
  `);
  const a = await newAttempt(20, { config: 99 });
  await record(a.id, 80);
  const [row] = await resultRows(a.id);
  assert.equal(Number(row.overall_score), 50);
  assert.equal(row.verdict, 'pass');
  // Same scores under the default config (40/60, 80 overall) fail.
  const b = await newAttempt(20);
  await record(b.id, 80);
  assert.equal((await resultRows(b.id))[0].verdict, 'fail');
});

test('AC4: cap (3) and lock hours (24) live in versioned config', async () => {
  const { rows } = await database.client.query<Record<string, unknown>>(
    'select attempt_cap, lock_hours from public.placement_scoring_config where version = 1 or version = (select max(version) from public.placement_scoring_config where version < 99) order by version desc limit 1',
  );
  assert.equal(Number(rows[0].attempt_cap), 3);
  assert.equal(Number(rows[0].lock_hours), 24);
});

test('AC2: a failed verdict stores failed_at and retry_eligible_at = failed_at + 24h; a pass stores neither', async () => {
  const f = await newAttempt(10);
  await record(f.id, 10);
  const [fail] = await resultRows(f.id);
  assert.equal(fail.verdict, 'fail');
  assert.ok(fail.failed_at);
  const { rows } = await database.client.query<{ ok: boolean }>(
    "select (retry_eligible_at = failed_at + interval '24 hours') as ok from public.placement_results where attempt_id = $1",
    [f.id],
  );
  assert.equal(rows[0].ok, true);

  const p = await newAttempt(100);
  await record(p.id, 100);
  const [pass] = await resultRows(p.id);
  assert.equal(pass.verdict, 'pass');
  assert.equal(pass.failed_at, null);
  assert.equal(pass.retry_eligible_at, null);
});

test('AC2: verdict fields are immutable for every role, and recording twice keeps the first values', async () => {
  const f = await newAttempt(10);
  await record(f.id, 10);
  const before = (await resultRows(f.id))[0];
  for (const change of [
    "verdict = 'pass'",
    "failed_at = failed_at + interval '1 day'",
    'retry_eligible_at = now()',
    'practical_score = 100',
  ])
    await assert.rejects(
      database.client.query(
        `update public.placement_results set ${change} where attempt_id = $1`,
        [f.id],
      ),
      change,
    );
  await record(f.id, 100);
  const rows = await resultRows(f.id);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].verdict, 'fail');
  assert.equal(String(rows[0].failed_at), String(before.failed_at));
});

test('AC5: a verified pass writes verdict and one unlock with evidence; duplicates are idempotent', async () => {
  const p = await newAttempt(100);
  const first = await record(p.id, 100);
  assert.equal(first.rows[0].r.outcome, 'ok');
  await record(p.id, 100);
  await record(p.id, 100, 'manual_review');
  const unlocks = (
    await database.client.query<Record<string, unknown>>(
      'select * from public.placement_unlocks where user_id = $1',
      [p.user],
    )
  ).rows;
  assert.equal(unlocks.length, 1);
  assert.equal(unlocks[0].stage_key, 'html');
  assert.equal(unlocks[0].attempt_id, p.id);
  assert.equal(Number(unlocks[0].assessment_revision), 1);
  assert.ok(unlocks[0].config_version !== null);
  assert.equal((await resultRows(p.id)).length, 1);

  // A later passing attempt in the same stage still leaves one unlock.
  const again = await newAttempt(100, { user: p.user });
  await record(again.id, 100);
  const count = await database.client.query<{ n: number }>(
    'select count(*) as n from public.placement_unlocks where user_id = $1',
    [p.user],
  );
  assert.equal(Number(count.rows[0].n), 1);
});

test('AC5: a failed verdict creates no unlock', async () => {
  const f = await newAttempt(10);
  await record(f.id, 10);
  const { rows } = await database.client.query<{ n: number }>(
    'select count(*) as n from public.placement_unlocks where user_id = $1',
    [f.user],
  );
  assert.equal(Number(rows[0].n), 0);
});

test('AC6: unsubmitted, theory-only, unverified or untrusted-source results store nothing', async () => {
  const cases: [
    string,
    Promise<{ id: string; user: string }>,
    number | null,
    string,
    boolean,
  ][] = [
    ['unsubmitted', newAttempt(null), 100, 'grading_job', true],
    [
      'theory-only (no practical score)',
      newAttempt(100),
      null,
      'grading_job',
      true,
    ],
    ['practical unverified', newAttempt(100), 100, 'grading_job', false],
    ['untrusted source', newAttempt(100), 100, 'learner', true],
  ];
  for (const [name, pending, practical, source, verified] of cases) {
    const a = await pending;
    let outcome: string | undefined;
    try {
      outcome = (await record(a.id, practical, source, verified)).rows[0].r
        .outcome;
    } catch {
      outcome = undefined;
    }
    assert.notEqual(outcome, 'ok', name);
    assert.equal((await resultRows(a.id)).length, 0, name);
    const unlocks = await database.client.query<{ n: number }>(
      'select count(*) as n from public.placement_unlocks where user_id = $1',
      [a.user],
    );
    assert.equal(Number(unlocks.rows[0].n), 0, name);
  }
});

test('AC6: learners cannot write verdicts, scores or unlocks; they read only their own', async () => {
  const { userA, userB } = database;
  const a = await newAttempt(100, { user: userA });
  await record(a.id, 100);
  const writes = [
    `insert into public.placement_results (attempt_id, user_id, verdict) values ('${a.id}', '${userA}', 'pass')`,
    `update public.placement_results set verdict = 'pass' where attempt_id = '${a.id}'`,
    `delete from public.placement_results where attempt_id = '${a.id}'`,
    `insert into public.placement_unlocks (user_id, stage_key, attempt_id) values ('${userA}', 'css', '${a.id}')`,
    `delete from public.placement_unlocks where user_id = '${userA}'`,
    `update public.placement_attempts set theory_score = 100 where id = '${a.id}'`,
    `select placement_attempts_private.record_result('${a.id}', 100, 'grading_job', true)`,
  ];
  for (const text of writes)
    await assert.rejects(
      asRole('authenticated', userA, (tx) => tx.query(text)),
      text,
    );
  // The API role has no direct table access either; it uses the function.
  for (const text of [
    `insert into public.placement_results (attempt_id, user_id, verdict) values ('${a.id}', '${userA}', 'pass')`,
    `insert into public.placement_unlocks (user_id, stage_key, attempt_id) values ('${userA}', 'css', '${a.id}')`,
    'select * from public.placement_results',
  ])
    await assert.rejects(
      asRole('elzero_api', null, (tx) => tx.query(text)),
      text,
    );
  const asB = await asRole('authenticated', userB, async (tx) => ({
    results: (await tx.query('select attempt_id from public.placement_results'))
      .rows,
    unlocks: (await tx.query('select user_id from public.placement_unlocks'))
      .rows,
  }));
  assert.deepEqual(asB, { results: [], unlocks: [] });
});

test('results and unlocks reject a direct delete but follow the learner deletion cascade', async () => {
  const p = await newAttempt(100);
  await record(p.id, 100);
  for (const table of ['placement_results', 'placement_unlocks'])
    await assert.rejects(
      database.client.query(`delete from public.${table} where user_id = $1`, [
        p.user,
      ]),
      table,
    );
  await database.client.query('delete from auth.users where id = $1', [p.user]);
  const { rows } = await database.client.query<{ n: number }>(
    `select (select count(*) from public.placement_results where user_id = $1)
       + (select count(*) from public.placement_unlocks where user_id = $1) as n`,
    [p.user],
  );
  assert.equal(Number(rows[0].n), 0);
});

test('store recordResult returns the database outcome and awards placement XP once', async () => {
  const store = createPlacementAttemptStore(database.db);
  const a = await newAttempt(100);
  const xp = async (user: string) =>
    (
      await database.client.query<{ event_kind: string; xp: number }>(
        'select event_kind, xp from public.xp_ledger where user_id = $1',
        [user],
      )
    ).rows;
  assert.deepEqual(
    await store.recordResult(randomUUID(), a.id, 100, 'grading_job', true),
    { outcome: 'not_found' },
  );
  assert.deepEqual(
    await store.recordResult(a.user, a.id, 100, 'grading_job', true),
    { outcome: 'ok', verdict: 'pass' },
  );
  assert.deepEqual(
    await store.recordResult(a.user, a.id, 100, 'manual_review', true),
    { outcome: 'already_recorded' },
  );
  // Another pass of the same stage earns nothing more.
  const again = await newAttempt(100, { user: a.user });
  assert.deepEqual(
    await store.recordResult(a.user, again.id, 100, 'grading_job', true),
    { outcome: 'ok', verdict: 'pass' },
  );
  assert.deepEqual(await xp(a.user), [
    { event_kind: 'placement_pass', xp: 30 },
  ]);
  assert.deepEqual(
    await store.recordResult(a.user, randomUUID(), 100, 'grading_job', true),
    { outcome: 'not_found' },
  );
  assert.deepEqual(
    await store.recordResult(a.user, a.id, Number.NaN, 'grading_job', true),
    { outcome: 'invalid_score' },
  );
  const failed = await newAttempt(0);
  assert.deepEqual(
    await store.recordResult(failed.user, failed.id, 0, 'grading_job', true),
    { outcome: 'ok', verdict: 'fail' },
  );
  assert.deepEqual(await xp(failed.user), []);
});

test('one unrecorded attempt per learner and stage: parallel starts cannot bypass the cooldown', async () => {
  const { client } = database;
  await client.exec(`
    insert into placement_private.assessment_revisions (assessment_key, revision, skill_scope)
      values ('pr-css', 1,
        '{"inventory":{"trackKey":"front-end","courseKey":"css"},"skills":[{"key":"s"}]}');
    insert into placement_private.question_revisions
      (question_key, revision, kind, skill_keys, prompt, expected_answer)
      values ('pr-css-q1', 1, 'theory', '{s}', 'Which property sets text colour?', 'color');
    insert into placement_private.assessment_questions
      (assessment_key, assessment_revision, position, question_key, question_revision)
      values ('pr-css', 1, 1, 'pr-css-q1', 1);
    update placement_private.assessment_revisions set review_state = 'reviewed'
      where assessment_key = 'pr-css';
    insert into public.tracks (key) values ('front-end');
    insert into public.content_versions (track_id, label)
      select id, 'pr-roadmap' from public.tracks where key = 'front-end';
    insert into public.stage_versions (content_version_id, stage_key, position, title_en)
      select id, 'css', 1, 'CSS' from public.content_versions where label = 'pr-roadmap';
    update public.content_versions set status = 'published' where label = 'pr-roadmap';
  `);
  const user = randomUUID();
  await client.query('insert into auth.users (id) values ($1)', [user]);
  const call = <T>(text: string, params: unknown[]) =>
    asRole(
      'elzero_api',
      null,
      async (tx) => (await tx.query<{ r: T }>(text, params)).rows[0].r,
    );
  type Start = { outcome: string; attempt?: { id: string } };
  const start = () =>
    call<Start>(
      "select placement_attempts_private.start_attempt($1::uuid, 'css') as r",
      [user],
    );

  // Two starts in a row resume the same open attempt.
  const first = await start();
  const second = await start();
  assert.equal(first.outcome, 'ok');
  assert.equal(second.outcome, 'ok');
  assert.equal(second.attempt?.id, first.attempt?.id);

  // Submitted but not graded: no new attempt until the result is recorded.
  const id = first.attempt!.id;
  await call(
    'select placement_attempts_private.submit_attempt($1::uuid, $2::uuid, $3::jsonb) as r',
    [user, id, JSON.stringify([{ questionKey: 'pr-css-q1', answer: 'font' }])],
  );
  assert.equal((await start()).outcome, 'result_pending');

  // Once the fail is recorded, the cooldown applies.
  await record(id, 10);
  assert.equal((await start()).outcome, 'retry_cooldown');
  const { rows } = await client.query<{ n: number }>(
    'select count(*) as n from public.placement_attempts where user_id = $1',
    [user],
  );
  assert.equal(Number(rows[0].n), 1);
});
