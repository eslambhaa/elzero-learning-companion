import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import * as database_ from './index.js';
import { createTestDatabase } from './testing.js';
import { createXpStore } from './xp.js';

// #117 Part 117a (spec .abdy/jobs/117/spec2.md §4.1, §4.3, AC1-AC11): the
// practical part of a placement attempt is reviewed by people. Migration
// 0040_placement_practical adds public.placement_practical_answers,
// public.placement_practical_reviews and placement_attempts_private.
// practical_audit, and seven functions executable by elzero_api only. The
// store createPlacementPracticalStore(db) runs them as the API role.
//
// Fixture: a reviewed html revision with one theory and one practical
// question (rubric of 3 criteria), a css revision with theory only, and a js
// revision whose practical question has 10 criteria (AC7).
type Db = Awaited<ReturnType<typeof createTestDatabase>>;
type Store = {
  questions(u: string, a: string): Promise<Record<string, unknown>>;
  submit(
    u: string,
    a: string,
    answers: { questionKey: string; text: string }[],
  ): Promise<Record<string, unknown>>;
  queue(r: string): Promise<Record<string, unknown>>;
  claim(r: string, a: string): Promise<Record<string, unknown>>;
  release(r: string, a: string): Promise<Record<string, unknown>>;
  detail(r: string, a: string): Promise<Record<string, unknown>>;
  finalize(
    r: string,
    a: string,
    criteria: Record<string, Record<string, boolean>>,
    feedback: string | null,
  ): Promise<Record<string, unknown>>;
};
let database: Db;
const q = <R extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => database.client.query<R>(text, params);

const three = ['main-contains-form', 'label-targets-email', 'button-submits'];
const ten = Array.from({ length: 10 }, (_, i) => `criterion-${i + 1}`);
const rubric = (keys: string[]) =>
  JSON.stringify(
    keys.map((key) => ({ key, observation: `Observation for ${key}.` })),
  );
const all = (keys: string[], met: number) =>
  Object.fromEntries(keys.map((key, i) => [key, i < met]));

async function seedPracticalBank(d: Db) {
  await d.client.exec(`
    insert into placement_private.assessment_revisions (assessment_key, revision, skill_scope) values
      ('pp-html', 1, '{"inventory":{"trackKey":"front-end","courseKey":"html"},"skills":[{"key":"s"}]}'),
      ('pp-css', 1, '{"inventory":{"trackKey":"front-end","courseKey":"css"},"skills":[{"key":"s"}]}'),
      ('pp-js', 1, '{"inventory":{"trackKey":"front-end","courseKey":"js"},"skills":[{"key":"s"}]}');
    insert into placement_private.question_revisions
      (question_key, revision, kind, skill_keys, prompt, expected_answer, rubric) values
      ('pp-theory', 1, 'theory', '{s}', 'Which element holds the main content?', 'main', null),
      ('pp-practical', 1, 'practical', '{s}', 'Write a form inside a main element.', null, '${rubric(three)}'),
      ('pp-css-theory', 1, 'theory', '{s}', 'Which property sets colour?', 'color', null),
      ('pp-js-theory', 1, 'theory', '{s}', 'Which keyword declares a constant?', 'const', null),
      ('pp-js-practical', 1, 'practical', '{s}', 'Write a function.', null, '${rubric(ten)}');
    insert into placement_private.assessment_questions
      (assessment_key, assessment_revision, position, question_key, question_revision) values
      ('pp-html', 1, 1, 'pp-theory', 1),
      ('pp-html', 1, 2, 'pp-practical', 1),
      ('pp-css', 1, 1, 'pp-css-theory', 1),
      ('pp-js', 1, 1, 'pp-js-theory', 1),
      ('pp-js', 1, 2, 'pp-js-practical', 1);
    update placement_private.assessment_revisions set review_state = 'reviewed';
  `);
}

before(async () => {
  database = await createTestDatabase();
  await seedPracticalBank(database);
});
after(() => database?.close());

async function user() {
  const id = randomUUID();
  await q('insert into auth.users (id) values ($1)', [id]);
  return id;
}
async function reviewer() {
  const id = await user();
  await q('select manual_review_private.set_reviewer($1, true)', [id]);
  return id;
}
// An attempt of the learner on a revision; theory submitted unless null.
async function attempt(
  learner: string,
  key = 'pp-html',
  theory: number | null = 90,
) {
  const { rows } = await q<{ id: string }>(
    `insert into public.placement_attempts
      (user_id, assessment_key, assessment_revision, config_version)
     values ($1, $2, 1, 1) returning id`,
    [learner, key],
  );
  if (theory !== null)
    await q(
      'update public.placement_attempts set theory_score = $2, submitted_at = now() where id = $1',
      [rows[0].id, theory],
    );
  return rows[0].id;
}
// Runs the store as elzero_api (the API role), as xp-hooks.test.ts does.
async function api<T>(run: (store: Store) => Promise<T>): Promise<T> {
  const create = (database_ as Record<string, unknown>)
    .createPlacementPracticalStore as ((db: Db['db']) => Store) | undefined;
  assert.ok(create, 'createPlacementPracticalStore is exported');
  await database.client.exec('set session authorization elzero_api');
  try {
    return await run(create(database.db));
  } finally {
    await database.client.exec('set session authorization postgres');
  }
}
// Makes a learner or reviewer as postgres, then runs the store as elzero_api.
async function withNew<T>(
  make: () => Promise<string>,
  run: (store: Store, who: string) => Promise<T>,
) {
  const who = await make();
  return api((s) => run(s, who));
}
const answer = (
  text = '<main><form><label for="e">Email</label></form></main>',
) => [{ questionKey: 'pp-practical', text }];
async function submitted(key = 'pp-html', theory = 90) {
  const learner = await user();
  const id = await attempt(learner, key, theory);
  const questionKey = key === 'pp-js' ? 'pp-js-practical' : 'pp-practical';
  assert.deepEqual(
    await api((s) => s.submit(learner, id, [{ questionKey, text: 'answer' }])),
    { outcome: 'ok' },
  );
  return { learner, id };
}
const counts = async (id: string) =>
  (
    await q<{
      answers: number;
      reviews: number;
      audit: number;
      results: number;
    }>(
      `select
        (select count(*)::int from public.placement_practical_answers where attempt_id = $1) answers,
        (select count(*)::int from public.placement_practical_reviews where attempt_id = $1) reviews,
        (select count(*)::int from placement_attempts_private.practical_audit where attempt_id = $1) audit,
        (select count(*)::int from public.placement_results where attempt_id = $1) results`,
      [id],
    )
  ).rows[0];
const reviewRow = async (id: string) =>
  (
    await q<Record<string, unknown>>(
      'select * from public.placement_practical_reviews where attempt_id = $1',
      [id],
    )
  ).rows[0];

test('AC1: a learner submits the practical answers of a theory-submitted attempt once; a second submit changes nothing', async () => {
  const learner = await user();
  const id = await attempt(learner);
  const before = Date.now();
  assert.deepEqual(await api((s) => s.submit(learner, id, answer())), {
    outcome: 'ok',
  });
  assert.deepEqual(await counts(id), {
    answers: 1,
    reviews: 1,
    audit: 1,
    results: 0,
  });
  const row = await reviewRow(id);
  assert.equal(row.state, 'review_needed');
  assert.equal(row.user_id, learner);
  assert.equal(row.reviewer_id, null);
  const due = new Date(String(row.due_at)).getTime();
  const created = new Date(String(row.created_at)).getTime();
  assert.equal(due - created, 72 * 3600 * 1000, 'due 72 h after submission');
  assert.ok(created >= before - 60_000);
  const stored = (
    await q<{ answer: string; question_revision: number }>(
      'select answer, question_revision from public.placement_practical_answers where attempt_id = $1',
      [id],
    )
  ).rows;
  assert.deepEqual(stored, [
    {
      answer: '<main><form><label for="e">Email</label></form></main>',
      question_revision: 1,
    },
  ]);
  assert.deepEqual(await api((s) => s.submit(learner, id, answer('again'))), {
    outcome: 'already_submitted',
  });
  assert.deepEqual(await counts(id), {
    answers: 1,
    reviews: 1,
    audit: 1,
    results: 0,
  });
});

test('AC2: submit refuses another learner, an open attempt, a recorded result and a theory-only revision', async () => {
  const learner = await user();
  const other = await user();
  const id = await attempt(learner);
  assert.deepEqual(await api((s) => s.submit(other, id, answer())), {
    outcome: 'not_found',
  });
  assert.deepEqual(
    await api((s) => s.submit(learner, randomUUID(), answer())),
    { outcome: 'not_found' },
  );
  assert.deepEqual(
    await api((s) => s.submit(learner, 'not-a-uuid', answer())),
    {
      outcome: 'not_found',
    },
  );
  const open = await attempt(learner, 'pp-html', null);
  assert.deepEqual(await api((s) => s.submit(learner, open, answer())), {
    outcome: 'not_submitted',
  });
  const recorded = await attempt(learner);
  await q(
    "select placement_attempts_private.record_result($1, 100, 'grading_job', true)",
    [recorded],
  );
  assert.deepEqual(await api((s) => s.submit(learner, recorded, answer())), {
    outcome: 'already_recorded',
  });
  const theoryOnly = await attempt(learner, 'pp-css');
  assert.deepEqual(
    await api((s) =>
      s.submit(learner, theoryOnly, [
        { questionKey: 'pp-css-theory', text: 'a' },
      ]),
    ),
    { outcome: 'unavailable' },
  );
  for (const target of [id, open, recorded, theoryOnly])
    assert.deepEqual(
      { ...(await counts(target)), results: 0 },
      { answers: 0, reviews: 0, audit: 0, results: 0 },
    );
});

test('AC2: submit refuses missing, extra, duplicate, empty, whitespace-only and 20 001-character answers, and a non-array', async () => {
  const learner = await user();
  const id = await attempt(learner);
  const cases: [string, { questionKey: string; text: string }[]][] = [
    ['missing', []],
    ['wrong key', [{ questionKey: 'pp-theory', text: 'main' }]],
    [
      'extra',
      [
        { questionKey: 'pp-practical', text: 'a' },
        { questionKey: 'pp-unknown', text: 'b' },
      ],
    ],
    [
      'duplicate',
      [
        { questionKey: 'pp-practical', text: 'a' },
        { questionKey: 'pp-practical', text: 'b' },
      ],
    ],
    ['empty', [{ questionKey: 'pp-practical', text: '' }]],
    ['whitespace', [{ questionKey: 'pp-practical', text: '  \n\t ' }]],
    ['too long', [{ questionKey: 'pp-practical', text: 'a'.repeat(20001) }]],
  ];
  for (const [why, given] of cases)
    assert.deepEqual(
      await api((s) => s.submit(learner, id, given)),
      { outcome: 'invalid' },
      why,
    );
  const { rows } = await q<{ r: { outcome: string } }>(
    `select placement_attempts_private.submit_practical($1, $2, '{"pp-practical":"a"}'::jsonb) r`,
    [learner, id],
  );
  assert.equal(rows[0].r.outcome, 'invalid', 'not an array');
  assert.deepEqual(await counts(id), {
    answers: 0,
    reviews: 0,
    audit: 0,
    results: 0,
  });
  assert.deepEqual(
    await api((s) =>
      s.submit(learner, id, [
        { questionKey: 'pp-practical', text: 'a'.repeat(20000) },
      ]),
    ),
    { outcome: 'ok' },
    '20 000 characters are allowed',
  );
});

test('AC3: practical_questions returns the prompts of the owner only, never rubric data; feedback only after finalize', async () => {
  const learner = await user();
  const id = await attempt(learner);
  const view = await api((s) => s.questions(learner, id));
  assert.deepEqual(view, {
    outcome: 'ok',
    practical: {
      questions: [
        {
          questionKey: 'pp-practical',
          prompt: 'Write a form inside a main element.',
        },
      ],
      submitted: false,
      review: null,
    },
  });
  const text = JSON.stringify(view);
  for (const banned of [
    'rubric',
    'observation',
    'main-contains-form',
    'Which element',
    'expected',
  ])
    assert.ok(!text.includes(banned), `no ${banned}`);
  assert.deepEqual(await withNew(user, (s, who) => s.questions(who, id)), {
    outcome: 'not_found',
  });
  await api((s) => s.submit(learner, id, answer()));
  const waiting = (await api((s) => s.questions(learner, id))) as {
    practical: { submitted: boolean; review: Record<string, unknown> };
  };
  assert.equal(waiting.practical.submitted, true);
  assert.equal(waiting.practical.review.state, 'review_needed');
  assert.equal(waiting.practical.review.feedback, null);
  assert.equal(waiting.practical.review.finalizedAt, null);
  const actor = await reviewer();
  await api((s) => s.claim(actor, id));
  const held = (await api((s) => s.questions(learner, id))) as {
    practical: { review: Record<string, unknown> };
  };
  assert.equal(
    held.practical.review.state,
    'review_needed',
    'the learner never learns that someone holds it',
  );
  assert.ok(!JSON.stringify(held).includes(actor), 'no reviewer id');
  await api((s) =>
    s.finalize(
      actor,
      id,
      { 'pp-practical': all(three, 3) },
      'Clear and correct.',
    ),
  );
  const done = (await api((s) => s.questions(learner, id))) as {
    practical: { review: Record<string, unknown> };
  };
  assert.equal(done.practical.review.state, 'finalized');
  assert.equal(done.practical.review.feedback, 'Clear and correct.');
  assert.ok(done.practical.review.finalizedAt);
  for (const banned of [actor, 'criteria', 'main-contains-form'])
    assert.ok(!JSON.stringify(done).includes(banned), `no ${banned}`);
  // The theory question list still has no practical question (0014).
  const theory = await api(async () =>
    (
      await q<{ r: { questions: { questionKey: string }[] } }>(
        'select placement_attempts_private.get_questions($1, $2) r',
        [learner, id],
      )
    ).rows[0].r.questions.map((x) => x.questionKey),
  );
  assert.deepEqual(theory, ['pp-theory']);
});

test("AC4: the queue lists waiting rows and the caller's own claims, never the caller's attempts, ids or answers; non-reviewers are forbidden", async () => {
  const me = await reviewer();
  const other = await reviewer();
  const waiting = await submitted();
  const mine = await submitted();
  const theirs = await submitted();
  await api((s) => s.claim(me, mine.id));
  await api((s) => s.claim(other, theirs.id));
  // An attempt of the reviewer as a learner.
  const own = await attempt(me);
  await api((s) => s.submit(me, own, answer('my own answer')));
  const result = (await api((s) => s.queue(me))) as {
    outcome: string;
    reviews: Record<string, unknown>[];
  };
  assert.equal(result.outcome, 'ok');
  const ids = result.reviews.map((r) => r.attemptId);
  assert.ok(ids.includes(waiting.id));
  assert.ok(ids.includes(mine.id));
  assert.ok(!ids.includes(theirs.id), "not another reviewer's claim");
  assert.ok(!ids.includes(own), "not the caller's own attempt");
  const row = result.reviews.find((r) => r.attemptId === mine.id);
  assert.deepEqual(Object.keys(row ?? {}).sort(), [
    'attemptId',
    'claimedByMe',
    'createdAt',
    'dueAt',
    'stageKey',
    'state',
  ]);
  assert.equal(row?.state, 'claimed');
  assert.equal(row?.claimedByMe, true);
  assert.equal(row?.stageKey, 'html');
  assert.equal(
    result.reviews.find((r) => r.attemptId === waiting.id)?.claimedByMe,
    false,
  );
  const text = JSON.stringify(result);
  for (const banned of [waiting.learner, mine.learner, me, 'answer'])
    assert.ok(!text.includes(banned), `queue leaks ${banned}`);
  const dues = result.reviews.map((r) => String(r.dueAt));
  assert.deepEqual([...dues].sort(), dues, 'ordered by due date');
  assert.deepEqual(await withNew(user, (s, who) => s.queue(who)), {
    outcome: 'forbidden',
  });
});

test('AC5: the learner cannot claim their own attempt, a second reviewer gets conflict, and the claimer can release it', async () => {
  const { learner, id } = await submitted();
  await q('select manual_review_private.set_reviewer($1, true)', [learner]);
  assert.deepEqual(await api((s) => s.claim(learner, id)), {
    outcome: 'forbidden',
  });
  assert.deepEqual(await withNew(user, (s, who) => s.claim(who, id)), {
    outcome: 'forbidden',
  });
  assert.deepEqual(
    await withNew(reviewer, (s, who) => s.claim(who, randomUUID())),
    {
      outcome: 'not_found',
    },
  );
  const first = await reviewer();
  const second = await reviewer();
  assert.deepEqual(await api((s) => s.claim(first, id)), {
    outcome: 'ok',
    state: 'claimed',
  });
  assert.deepEqual(
    await api((s) => s.claim(first, id)),
    { outcome: 'ok', state: 'claimed' },
    'idempotent for the claimer',
  );
  assert.deepEqual(await api((s) => s.claim(second, id)), {
    outcome: 'conflict',
  });
  assert.deepEqual(await api((s) => s.release(second, id)), {
    outcome: 'forbidden',
  });
  const held = await reviewRow(id);
  assert.equal(held.state, 'claimed');
  assert.equal(held.reviewer_id, first);
  assert.ok(held.claimed_at);
  assert.deepEqual(await api((s) => s.release(first, id)), {
    outcome: 'ok',
    state: 'review_needed',
  });
  const released = await reviewRow(id);
  assert.equal(released.state, 'review_needed');
  assert.equal(released.reviewer_id, null);
  assert.equal(released.claimed_at, null);
  assert.deepEqual(await api((s) => s.claim(second, id)), {
    outcome: 'ok',
    state: 'claimed',
  });
});

test('AC5: the detail is for the current claimer only and holds prompts, rubric and answers', async () => {
  const { id } = await submitted();
  const actor = await reviewer();
  assert.deepEqual(await api((s) => s.detail(actor, id)), {
    outcome: 'forbidden',
  });
  await api((s) => s.claim(actor, id));
  const detail = (await api((s) => s.detail(actor, id))) as {
    outcome: string;
    review: Record<string, unknown>;
  };
  assert.equal(detail.outcome, 'ok');
  assert.deepEqual(Object.keys(detail.review).sort(), [
    'attemptId',
    'dueAt',
    'questions',
    'stageKey',
  ]);
  assert.equal(detail.review.attemptId, id);
  assert.equal(detail.review.stageKey, 'html');
  assert.deepEqual(detail.review.questions, [
    {
      questionKey: 'pp-practical',
      prompt: 'Write a form inside a main element.',
      rubric: three.map((key) => ({
        key,
        observation: `Observation for ${key}.`,
      })),
      answer: 'answer',
    },
  ]);
  assert.deepEqual(await withNew(reviewer, (s, who) => s.detail(who, id)), {
    outcome: 'forbidden',
  });
  assert.deepEqual(await withNew(user, (s, who) => s.detail(who, id)), {
    outcome: 'forbidden',
  });
  assert.deepEqual(await api((s) => s.detail(actor, randomUUID())), {
    outcome: 'not_found',
  });
});

test('AC6: finalize by a non-claimer is forbidden; criteria that do not match the rubric are invalid and change nothing', async () => {
  const { id } = await submitted();
  const actor = await reviewer();
  const full = { 'pp-practical': all(three, 3) };
  assert.deepEqual(await api((s) => s.finalize(actor, id, full, null)), {
    outcome: 'forbidden',
  });
  await api((s) => s.claim(actor, id));
  assert.deepEqual(
    await withNew(reviewer, (s, who) => s.finalize(who, id, full, null)),
    { outcome: 'forbidden' },
  );
  const invalid: [string, unknown][] = [
    ['missing question', {}],
    ['extra question', { ...full, 'pp-theory': { a: true } }],
    ['missing criterion', { 'pp-practical': all(three.slice(0, 2), 2) }],
    [
      'extra criterion',
      { 'pp-practical': { ...all(three, 3), 'not-in-rubric': true } },
    ],
    [
      'non-boolean',
      { 'pp-practical': { ...all(three, 3), 'button-submits': 1 } },
    ],
    ['not an object', { 'pp-practical': [true, true, true] }],
  ];
  for (const [why, criteria] of invalid)
    assert.deepEqual(
      await api((s) =>
        s.finalize(
          actor,
          id,
          criteria as Record<string, Record<string, boolean>>,
          null,
        ),
      ),
      { outcome: 'invalid' },
      why,
    );
  assert.deepEqual(
    await api((s) => s.finalize(actor, id, full, 'a'.repeat(10001))),
    { outcome: 'invalid' },
    'feedback over 10 000',
  );
  const row = await reviewRow(id);
  assert.equal(row.state, 'claimed');
  assert.equal(row.criteria, null);
  assert.equal(row.practical_score, null);
  assert.equal((await counts(id)).results, 0);
});

test('AC7 AC8: 7 of 10 met with theory 90 fails at 78.00 with the 24 h cooldown; no unlock and no XP', async () => {
  const { learner, id } = await submitted('pp-js', 90);
  const actor = await reviewer();
  await api((s) => s.claim(actor, id));
  const result = await api((s) =>
    s.finalize(actor, id, { 'pp-js-practical': all(ten, 7) }, 'Almost.'),
  );
  assert.deepEqual(result, { outcome: 'ok', verdict: 'fail' });
  const row = await reviewRow(id);
  assert.equal(Number(row.practical_score), 70);
  assert.equal(row.state, 'finalized');
  const [stored] = (
    await q<Record<string, unknown>>(
      `select verdict, source, practical_score::float8 practical, overall_score::float8 overall,
        theory_score::float8 theory, (retry_eligible_at = failed_at + interval '24 hours') cooldown
       from public.placement_results where attempt_id = $1`,
      [id],
    )
  ).rows;
  assert.deepEqual(stored, {
    verdict: 'fail',
    source: 'manual_review',
    practical: 70,
    overall: 78,
    theory: 90,
    cooldown: true,
  });
  const extra = (
    await q<{ unlocks: number; xp: number }>(
      `select (select count(*)::int from public.placement_unlocks where user_id = $1) unlocks,
        (select count(*)::int from public.xp_ledger where user_id = $1) xp`,
      [learner],
    )
  ).rows[0];
  assert.deepEqual(extra, { unlocks: 0, xp: 0 });
});

test('AC7 AC8: 9 of 10 met with theory 75 passes at 84.00 with one result, one unlock and one placement_pass XP row', async () => {
  const { learner, id } = await submitted('pp-js', 75);
  const actor = await reviewer();
  await api((s) => s.claim(actor, id));
  const result = await api((s) =>
    s.finalize(actor, id, { 'pp-js-practical': all(ten, 9) }, null),
  );
  assert.equal(result.outcome, 'ok');
  assert.equal(result.verdict, 'pass');
  for (const banned of ['userId', 'stageKey', 'submittedAt'])
    assert.ok(!(banned in result), `no ${banned} in the store result`);
  assert.ok(!JSON.stringify(result).includes(learner), 'no learner id');
  const [stored] = (
    await q<Record<string, unknown>>(
      `select verdict, source, practical_score::float8 practical, overall_score::float8 overall,
        failed_at, retry_eligible_at from public.placement_results where attempt_id = $1`,
      [id],
    )
  ).rows;
  assert.deepEqual(stored, {
    verdict: 'pass',
    source: 'manual_review',
    practical: 90,
    overall: 84,
    failed_at: null,
    retry_eligible_at: null,
  });
  const unlocks = (
    await q<{ stage_key: string; attempt_id: string }>(
      'select stage_key, attempt_id from public.placement_unlocks where user_id = $1',
      [learner],
    )
  ).rows;
  assert.deepEqual(unlocks, [{ stage_key: 'js', attempt_id: id }]);
  const xp = (
    await q<{ event_kind: string; source_id: string }>(
      'select event_kind, source_id from public.xp_ledger where user_id = $1',
      [learner],
    )
  ).rows;
  assert.deepEqual(xp, [{ event_kind: 'placement_pass', source_id: 'js' }]);
});

test('AC7: the score is round(100 x met / total, 2): 2 of 3 is 66.67', async () => {
  const { id } = await submitted('pp-html', 100);
  const actor = await reviewer();
  await api((s) => s.claim(actor, id));
  assert.deepEqual(
    await api((s) =>
      s.finalize(actor, id, { 'pp-practical': all(three, 2) }, null),
    ),
    { outcome: 'ok', verdict: 'fail' },
  );
  assert.equal(Number((await reviewRow(id)).practical_score), 66.67);
  const criteria = (await reviewRow(id)).criteria;
  assert.deepEqual(criteria, { 'pp-practical': all(three, 2) });
});

test('AC9: when record_result does not return ok, the finalize rolls back and the review stays claimed', async () => {
  const { id } = await submitted();
  const actor = await reviewer();
  await api((s) => s.claim(actor, id));
  // A result recorded meanwhile by another trusted path.
  await q(
    "select placement_attempts_private.record_result($1, 100, 'grading_job', true)",
    [id],
  );
  const before = await counts(id);
  assert.deepEqual(
    await api((s) =>
      s.finalize(actor, id, { 'pp-practical': all(three, 3) }, 'x'),
    ),
    { outcome: 'conflict' },
  );
  const row = await reviewRow(id);
  assert.equal(row.state, 'claimed');
  assert.equal(row.finalized_at, null);
  assert.equal(row.criteria, null);
  assert.equal(row.feedback, null);
  assert.deepEqual(await counts(id), before, 'no audit row, no second result');
  const sources = (
    await q<{ source: string }>(
      'select source from public.placement_results where attempt_id = $1',
      [id],
    )
  ).rows;
  assert.deepEqual(sources, [{ source: 'grading_job' }]);
});

test('AC10: a finalized review never changes and cannot be finalized twice', async () => {
  const { id } = await submitted();
  const actor = await reviewer();
  await api((s) => s.claim(actor, id));
  const full = { 'pp-practical': all(three, 3) };
  assert.equal(
    (await api((s) => s.finalize(actor, id, full, 'ok'))).outcome,
    'ok',
  );
  assert.deepEqual(await api((s) => s.finalize(actor, id, full, 'ok')), {
    outcome: 'conflict',
  });
  assert.deepEqual(await withNew(reviewer, (s, who) => s.claim(who, id)), {
    outcome: 'conflict',
  });
  assert.deepEqual(await api((s) => s.release(actor, id)), {
    outcome: 'conflict',
  });
  for (const change of [
    "feedback = 'changed'",
    "state = 'claimed', finalized_at = null",
    'practical_score = 1',
    "criteria = '{}'::jsonb",
  ])
    await assert.rejects(
      q(
        `update public.placement_practical_reviews set ${change} where attempt_id = $1`,
        [id],
      ),
      /immutable|finalized/,
      change,
    );
  await assert.rejects(
    q(
      "update public.placement_practical_answers set answer = 'changed' where attempt_id = $1",
      [id],
    ),
    /immutable/,
  );
  await assert.rejects(
    q('delete from public.placement_practical_answers where attempt_id = $1', [
      id,
    ]),
    /immutable/,
  );
});

test('AC11: one audit row per action: submitted by the learner, claimed, released, claimed and finalized by the reviewers', async () => {
  const { learner, id } = await submitted();
  const first = await reviewer();
  const second = await reviewer();
  await api((s) => s.claim(first, id));
  await api((s) => s.claim(first, id));
  await api((s) => s.release(first, id));
  await api((s) => s.claim(second, id));
  await api((s) =>
    s.finalize(second, id, { 'pp-practical': all(three, 1) }, null),
  );
  const rows = (
    await q<{ action: string; actor: string }>(
      'select action, actor from placement_attempts_private.practical_audit where attempt_id = $1 order by id',
      [id],
    )
  ).rows;
  assert.deepEqual(rows, [
    { action: 'submitted', actor: learner },
    { action: 'claimed', actor: first },
    { action: 'released', actor: first },
    { action: 'claimed', actor: second },
    { action: 'finalized', actor: second },
  ]);
});

test('deleting a reviewer who holds a claim puts the review back in the queue; deleting the learner removes the rows', async () => {
  const { learner, id } = await submitted();
  const actor = await reviewer();
  await api((s) => s.claim(actor, id));
  await q('delete from auth.users where id = $1', [actor]);
  const row = await reviewRow(id);
  assert.equal(row.state, 'review_needed');
  assert.equal(row.reviewer_id, null);
  const done = await submitted();
  const finisher = await reviewer();
  await api((s) => s.claim(finisher, done.id));
  await api((s) =>
    s.finalize(finisher, done.id, { 'pp-practical': all(three, 3) }, null),
  );
  await q('delete from auth.users where id = $1', [finisher]);
  assert.equal((await reviewRow(done.id)).reviewer_id, null);
  assert.equal((await reviewRow(done.id)).state, 'finalized');
  await q('delete from auth.users where id = $1', [learner]);
  assert.deepEqual(await counts(id), {
    answers: 0,
    reviews: 0,
    audit: 0,
    results: 0,
  });
});

test('AC-09: a placement pass records no lesson completion, stage badge or extra XP for the skipped stage', async () => {
  // The skipped html stage, published with a lesson and an assignment.
  const add = async (text: string, params: unknown[] = []) =>
    (await q<{ id: string }>(`${text} returning id`, params)).rows[0].id;
  const track = await add(
    "insert into public.tracks (key) values ('front-end')",
  );
  const version = await add(
    "insert into public.content_versions (track_id, label) values ($1, 'v')",
    [track],
  );
  const stage = await add(
    `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
     values ($1, 'html', 1, 'html')`,
    [version],
  );
  const item = (kind: string, position: number) =>
    add(
      `insert into public.content_items
        (stage_version_id, content_version_id, item_key, kind, position, title_en)
       values ($1, $2, $3, $4, $5, $3)`,
      [stage, version, `html.${kind}-01`, kind, position],
    );
  const lesson = await item('lesson', 1);
  await item('assignment', 2);
  await q(
    "update public.content_versions set status = 'published' where id = $1",
    [version],
  );
  const recorded = async (who: string) => {
    const { rows } = await q(
      `select
        (select count(*)::int from public.lesson_progress where user_id = $1) lessons,
        (select count(*)::int from public.stage_progress where user_id = $1) stages,
        (select count(*)::int from public.assignment_submissions where user_id = $1) submissions,
        (select count(*)::int from public.learner_milestones where user_id = $1) milestones`,
      [who],
    );
    await database.client.exec('set session authorization elzero_api');
    try {
      const badges = await createXpStore(database.db).badgesFor(who);
      return { ...rows[0], badges };
    } finally {
      await database.client.exec('set session authorization postgres');
    }
  };

  // Control: a learner who did complete the stage is seen by the same reads.
  const finisher = await user();
  await q(
    `insert into public.lesson_progress (user_id, content_version_id, content_item_id,
      stage_version_id, evidence_source, verification_status)
     values ($1, $2, $3, $4, 'self_report', 'unverified')`,
    [finisher, version, lesson, stage],
  );
  await q(
    `insert into public.stage_progress
      (user_id, content_version_id, stage_version_id, source, outcome)
     values ($1, $2, $3, 'server', 'completed_learning')`,
    [finisher, version, stage],
  );
  assert.deepEqual(await recorded(finisher), {
    lessons: 1,
    stages: 1,
    submissions: 0,
    milestones: 0,
    badges: ['stage_complete:html'],
  });

  const { learner, id } = await submitted();
  const actor = await reviewer();
  await api((s) => s.claim(actor, id));
  const result = await api((s) =>
    s.finalize(actor, id, { 'pp-practical': all(three, 3) }, null),
  );
  assert.equal(result.verdict, 'pass');
  const unlocks = await q(
    'select stage_key, attempt_id from public.placement_unlocks where user_id = $1',
    [learner],
  );
  assert.deepEqual(unlocks.rows, [{ stage_key: 'html', attempt_id: id }]);
  assert.deepEqual(await recorded(learner), {
    lessons: 0,
    stages: 0,
    submissions: 0,
    milestones: 0,
    badges: ['placement_passed'],
  });
  const xp = await q(
    'select event_kind, source_id from public.xp_ledger where user_id = $1',
    [learner],
  );
  assert.deepEqual(xp.rows, [
    { event_kind: 'placement_pass', source_id: 'html' },
  ]);
});
