import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import * as database_ from './index.js';
import { createTestDatabase } from './testing.js';

// #117 Part 117a (spec .abdy/jobs/117/spec2.md D5, §4.3, AC13, AC14): a
// placement pass after a human review records one streak day, kind
// 'assessment', ref = the attempt id, after the finalize transaction commits
// and best-effort. The day comes from when the learner submitted the
// practical answers, in the learner's saved time zone (as #118 Q1 = A).
type Db = Awaited<ReturnType<typeof createTestDatabase>>;
type Finalize = (
  reviewer: string,
  attempt: string,
  criteria: Record<string, Record<string, boolean>>,
  feedback: string | null,
) => Promise<Record<string, unknown>>;
let database: Db;
const q = <R extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => database.client.query<R>(text, params);
const recordFn =
  'streak_private.record_activity(uuid,text,text,timestamptz,text,integer,integer)';
const keys = ['one', 'two', 'three', 'four', 'five'];

before(async () => {
  database = await createTestDatabase();
  await database.client.exec(`
    insert into placement_private.assessment_revisions (assessment_key, revision, skill_scope) values
      ('ps-html', 1, '{"inventory":{"trackKey":"front-end","courseKey":"html"},"skills":[{"key":"s"}]}');
    insert into placement_private.question_revisions
      (question_key, revision, kind, skill_keys, prompt, expected_answer, rubric) values
      ('ps-theory', 1, 'theory', '{s}', 'Theory?', 'yes', null),
      ('ps-practical', 1, 'practical', '{s}', 'Build it.', null,
        '${JSON.stringify(keys.map((key) => ({ key, observation: key })))}');
    insert into placement_private.assessment_questions
      (assessment_key, assessment_revision, position, question_key, question_revision) values
      ('ps-html', 1, 1, 'ps-theory', 1), ('ps-html', 1, 2, 'ps-practical', 1);
    update placement_private.assessment_revisions set review_state = 'reviewed';
  `);
});
after(() => database?.close());

async function user(timeZone?: string | null) {
  const id = randomUUID();
  await q('insert into auth.users (id) values ($1)', [id]);
  if (timeZone !== undefined)
    await q(
      'insert into public.user_preferences (user_id, time_zone) values ($1, $2)',
      [id, timeZone],
    );
  return id;
}
async function reviewer() {
  const id = await user();
  await q('select manual_review_private.set_reviewer($1, true)', [id]);
  return id;
}
// A theory-submitted attempt whose practical answers were sent at a fixed
// time (never "now"), with its waiting review, claimed by a reviewer.
async function claimed(learner: string, submittedAt: string, theory = 100) {
  const { rows } = await q<{ id: string }>(
    `insert into public.placement_attempts
      (user_id, assessment_key, assessment_revision, config_version)
     values ($1, 'ps-html', 1, 1) returning id`,
    [learner],
  );
  const id = rows[0].id;
  await q(
    'update public.placement_attempts set theory_score = $2, submitted_at = $3 where id = $1',
    [id, theory, submittedAt],
  );
  await q(
    `insert into public.placement_practical_answers
      (attempt_id, user_id, question_key, question_revision, answer, submitted_at)
     values ($1, $2, 'ps-practical', 1, 'my work', $3)`,
    [id, learner, submittedAt],
  );
  await q(
    `insert into public.placement_practical_reviews (attempt_id, user_id, due_at, created_at)
     values ($1, $2, $3::timestamptz + interval '72 hours', $3)`,
    [id, learner, submittedAt],
  );
  const actor = await reviewer();
  await q('select placement_attempts_private.claim_practical($1, $2)', [
    actor,
    id,
  ]);
  return { id, actor };
}
async function finalizeAsApi(actor: string, id: string, met: number) {
  const create = (database_ as Record<string, unknown>)
    .createPlacementPracticalStore as
    ((db: Db['db']) => { finalize: Finalize }) | undefined;
  assert.ok(create, 'createPlacementPracticalStore is exported');
  await database.client.exec('set session authorization elzero_api');
  try {
    return await create(database.db).finalize(
      actor,
      id,
      {
        'ps-practical': Object.fromEntries(keys.map((k, i) => [k, i < met])),
      },
      null,
    );
  } finally {
    await database.client.exec('set session authorization postgres');
  }
}
const streakRows = async (learner: string) =>
  (
    await q<Record<string, unknown>>(
      `select source_kind, source_ref,
        to_char(attributed_date, 'YYYY-MM-DD') as attributed_date, grace,
        event_timezone
       from public.streak_days where user_id = $1 order by attributed_date`,
      [learner],
    )
  ).rows;
const outcomes = async (learner: string, id: string) =>
  (
    await q<Record<string, unknown>>(
      `select (select verdict from public.placement_results where attempt_id = $2) verdict,
        (select count(*)::int from public.placement_unlocks where user_id = $1) unlocks,
        (select count(*)::int from public.xp_ledger where user_id = $1) xp,
        (select state from public.placement_practical_reviews where attempt_id = $2) state`,
      [learner, id],
    )
  ).rows[0];

test('AC13: a pass records one assessment day, ref = attempt id, from the practical submission time in the saved zone, with grace', async () => {
  const learner = await user('Africa/Cairo');
  // 01:30 local on 06-11 in Cairo (UTC+3); 06-10 has no row, so grace gives 06-10.
  const { id, actor } = await claimed(learner, '2026-06-10T22:30:00Z');
  const result = await finalizeAsApi(actor, id, 5);
  assert.equal(result.outcome, 'ok');
  assert.equal(result.verdict, 'pass');
  assert.equal(result.streak, 'grace');
  assert.ok(!JSON.stringify(result).includes(learner), 'no learner id');
  assert.deepEqual(await streakRows(learner), [
    {
      source_kind: 'assessment',
      source_ref: id,
      attributed_date: '2026-06-10',
      grace: true,
      event_timezone: 'Africa/Cairo',
    },
  ]);
});

test('AC13: with no saved zone the day is in UTC', async () => {
  const learner = await user();
  const { id, actor } = await claimed(learner, '2026-06-12T15:00:00Z');
  const result = await finalizeAsApi(actor, id, 5);
  assert.equal(result.streak, 'attributed');
  assert.deepEqual(await streakRows(learner), [
    {
      source_kind: 'assessment',
      source_ref: id,
      attributed_date: '2026-06-12',
      grace: false,
      event_timezone: 'UTC',
    },
  ]);
});

test('AC14: a fail records no streak day and has no streak key', async () => {
  const learner = await user('Africa/Cairo');
  const { id, actor } = await claimed(learner, '2026-06-13T10:00:00Z');
  const result = await finalizeAsApi(actor, id, 1);
  assert.deepEqual(result, { outcome: 'ok', verdict: 'fail' });
  assert.deepEqual(await streakRows(learner), []);
});

test('AC14: a pass whose streak write fails still returns ok with the verdict; the result, unlock and XP stay', async () => {
  const learner = await user();
  const { id, actor } = await claimed(learner, '2026-06-14T10:00:00Z');
  await database.client.exec(
    `alter function ${recordFn} rename to record_activity_off`,
  );
  let result: Record<string, unknown>;
  try {
    result = await finalizeAsApi(actor, id, 5);
  } finally {
    await database.client.exec(
      'alter function streak_private.record_activity_off(uuid,text,text,timestamptz,text,integer,integer) rename to record_activity',
    );
  }
  assert.deepEqual(result, {
    outcome: 'ok',
    verdict: 'pass',
    streak: 'failed',
  });
  assert.deepEqual(await outcomes(learner, id), {
    verdict: 'pass',
    unlocks: 1,
    xp: 1,
    state: 'finalized',
  });
  assert.deepEqual(await streakRows(learner), []);
});
