import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createPlacementAttemptStore,
  createPlacementPracticalStore,
} from './index.js';
import { migrationsFolder } from './migrations.js';
import { createTestDatabase } from './testing.js';

// Migration 0045: an assessment whose skill scope states a "draw" gives each
// attempt its own random questions, stored with the attempt. Synthetic bank:
// 4 skills x 3 theory questions with 4 lettered choices (the right one reads
// "right"), and 2 practical groups x 2 tasks.
type Db = Awaited<ReturnType<typeof createTestDatabase>>;
let database: Db;
const q = <R extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => database.client.query<R>(text, params);

const skills = ['s1', 's2', 's3', 's4'];
const theory = skills.flatMap((skill) =>
  [1, 2, 3].map((n) => ({ key: `${skill}-q${n}`, skill })),
);
const tasks = ['page', 'form'].flatMap((skill) =>
  [1, 2].map((n) => ({ key: `${skill}-t${n}`, skill })),
);

before(async () => {
  database = await createTestDatabase();
  const { rows } = await q<{ id: string }>(
    `with t as (insert into tracks (key) values ('front-end') returning id)
     insert into content_versions (track_id, label) select id, 'v' from t returning id`,
  );
  await q(
    `insert into stage_versions (content_version_id, stage_key, position, title_en)
     values ($1, 'html', 1, 'HTML'), ($1, 'css', 2, 'CSS')`,
    [rows[0].id],
  );
  await q(`update content_versions set status = 'published' where id = $1`, [
    rows[0].id,
  ]);
  const scope = (courseKey: string, extra: object) =>
    JSON.stringify({
      inventory: { trackKey: 'front-end', courseKey },
      skills: [{ key: 's' }],
      ...extra,
    });
  await q(
    `insert into placement_private.assessment_revisions (assessment_key, revision, skill_scope)
     values ('draw-html', 1, $1::jsonb), ('all-css', 1, $2::jsonb)`,
    [scope('html', { draw: { theory: 6, practical: 2 } }), scope('css', {})],
  );
  for (const { key, skill } of theory)
    await q(
      `insert into placement_private.question_revisions
         (question_key, revision, kind, skill_keys, prompt, expected_answer)
       values ($1, 1, 'theory', array[$2], $3, 'B')`,
      [key, skill, `Question ${key}?\nA) one\nB) right\nC) three\nD) four`],
    );
  for (const { key, skill } of tasks)
    await q(
      `insert into placement_private.question_revisions
         (question_key, revision, kind, skill_keys, prompt, rubric)
       values ($1, 1, 'practical', array[$2], $3, '[{"key":"done","observation":"Done."}]')`,
      [key, skill, `Task ${key}`],
    );
  const pin = (assessment: string, position: number, key: string) =>
    q(
      `insert into placement_private.assessment_questions
         (assessment_key, assessment_revision, position, question_key, question_revision)
       values ($1, 1, $2, $3, 1)`,
      [assessment, position, key],
    );
  let position = 0;
  for (const { key } of [...theory, ...tasks])
    await pin('draw-html', ++position, key);
  await pin('all-css', 1, 's1-q2');
  await pin('all-css', 2, 's1-q1');
  await pin('all-css', 3, 'page-t1');
  await q(
    `update placement_private.assessment_revisions set review_state = 'reviewed'`,
  );
});
after(async () => database.close());

async function asApi<T>(run: () => Promise<T>): Promise<T> {
  await database.client.exec('set session authorization elzero_api');
  try {
    return await run();
  } finally {
    await database.client.exec('set session authorization postgres');
  }
}
const store = () => createPlacementAttemptStore(database.db);
const practical = () => createPlacementPracticalStore(database.db);
async function learner() {
  const id = randomUUID();
  await q('insert into auth.users (id) values ($1)', [id]);
  return id;
}
async function start(user: string, stage = 'html') {
  const result = await asApi(() => store().start(user, stage));
  assert.equal(result.outcome, 'ok');
  assert.ok('attempt' in result);
  return result.attempt.id;
}
async function questions(user: string, attempt: string) {
  const result = await asApi(() => store().questions(user, attempt));
  assert.ok(result.outcome === 'ok');
  return result.questions;
}
async function practicalKeys(user: string, attempt: string) {
  const result = await asApi(() => practical().questions(user, attempt));
  assert.ok('practical' in result || 'questions' in result);
  return JSON.stringify(result)
    .match(/(?:page|form)-t\d/g)!
    .filter((key, i, all) => all.indexOf(key) === i);
}
const skillOf = (key: string) => key.split('-')[0]!;
const rightLetter = (prompt: string) => /^([A-D])\) right$/m.exec(prompt)![1]!;

test('an attempt gets the stated number of questions, every skill before any repeats, and one task per group', async () => {
  for (let i = 0; i < 10; i += 1) {
    const user = await learner();
    const attempt = await start(user);
    const drawn = await questions(user, attempt);
    assert.equal(drawn.length, 6);
    assert.equal(new Set(drawn.map((d) => d.questionKey)).size, 6);
    const perSkill = skills.map(
      (skill) => drawn.filter((d) => skillOf(d.questionKey) === skill).length,
    );
    assert.ok(
      perSkill.every((n) => n === 1 || n === 2),
      perSkill.join(),
    );
    const keys = await practicalKeys(user, attempt);
    assert.deepEqual(keys.map(skillOf).sort(), ['form', 'page']);
  }
});

const attemptsOf = async (user: string) =>
  Number(
    (
      await q(
        'select count(*) as n from placement_attempts where user_id = $1',
        [user],
      )
    ).rows[0]!.n,
  );

test('leaving after the questions were given and starting again opens a new draw and closes the old attempt unscored', async () => {
  const user = await learner();
  const attempt = await start(user);
  // The answer to the start was lost: nothing was given, so it is resumed.
  assert.equal(await start(user), attempt);
  const first = await questions(user, attempt);
  assert.deepEqual(await questions(user, attempt), first);

  const next = await start(user);
  assert.notEqual(next, attempt);
  const second = await questions(user, next);
  assert.deepEqual(
    second.filter((d) => first.some((f) => f.questionKey === d.questionKey)),
    [],
  );
  // The old page can neither read nor score the closed attempt.
  assert.deepEqual(await asApi(() => store().questions(user, attempt)), {
    outcome: 'not_found',
  });
  assert.deepEqual(await asApi(() => store().submit(user, attempt, [])), {
    outcome: 'not_found',
  });
  assert.equal(
    (await asApi(() => store().submit(user, next, []))).outcome,
    'ok',
  );
  assert.deepEqual(await asApi(() => store().start(user, 'html')), {
    outcome: 'result_pending',
    attemptId: next,
  });
});

test('questions are given 3 times in 24 hours, then the start says when; the last attempt stays open', async () => {
  const user = await learner();
  let last = '';
  for (let i = 0; i < 3; i += 1) {
    last = await start(user);
    await questions(user, last);
  }
  const refused = await asApi(() => store().start(user, 'html'));
  assert.ok(refused.outcome === 'retry_cooldown');
  const { rows } = await q<{ at: Date }>(
    `select min(given_at) + interval '24 hours' as at
       from placement_attempts_private.attempt_draws w
       join placement_attempts a on a.id = w.attempt_id where a.user_id = $1`,
    [user],
  );
  assert.equal(refused.retryEligibleAt.getTime(), rows[0]!.at.getTime());
  assert.equal(await attemptsOf(user), 3);
  // Another learner is not affected, and a day later there is a draw again.
  await start(await learner());
  await q(
    `update placement_attempts_private.attempt_draws set given_at = given_at - interval '25 hours'
      where attempt_id = (select w.attempt_id from placement_attempts_private.attempt_draws w
        join placement_attempts a on a.id = w.attempt_id
       where a.user_id = $1 order by w.given_at limit 1)`,
    [user],
  );
  assert.notEqual(await start(user), last);
});

test('the last of the three attempts can still be submitted after a refused start', async () => {
  const user = await learner();
  let last = '';
  for (let i = 0; i < 3; i += 1) {
    last = await start(user);
    await questions(user, last);
  }
  await asApi(() => store().start(user, 'html'));
  assert.equal(
    (await asApi(() => store().submit(user, last, []))).outcome,
    'ok',
  );
});

test('attempts differ in questions, order and the place of the right choice', async () => {
  const sets = new Set<string>();
  const letters = new Set<string>();
  for (let i = 0; i < 12; i += 1) {
    const user = await learner();
    const drawn = await questions(user, await start(user));
    sets.add(drawn.map((d) => d.questionKey).join());
    for (const { prompt } of drawn) {
      const lines = prompt.split('\n');
      assert.deepEqual(
        lines.slice(1).map((line) => line.slice(0, 3)),
        ['A) ', 'B) ', 'C) ', 'D) '],
      );
      assert.deepEqual(
        lines
          .slice(1)
          .map((line) => line.slice(3))
          .sort(),
        ['four', 'one', 'right', 'three'],
      );
      letters.add(rightLetter(prompt));
    }
  }
  assert.ok(sets.size > 8, `${sets.size} different draws in 12`);
  assert.deepEqual([...letters].sort(), ['A', 'B', 'C', 'D']);
});

test('scoring follows the shuffled letters and refuses a question that was not drawn', async () => {
  const user = await learner();
  const attempt = await start(user);
  const drawn = await questions(user, attempt);
  const other = theory.find(
    ({ key }) => !drawn.some((d) => d.questionKey === key),
  )!;
  assert.deepEqual(
    await asApi(() =>
      store().submit(user, attempt, [{ questionKey: other.key, answer: 'B' }]),
    ),
    { outcome: 'invalid_answers' },
  );
  const result = await asApi(() =>
    store().submit(
      user,
      attempt,
      drawn.map(({ questionKey, prompt }, i) => {
        const right = rightLetter(prompt);
        return {
          questionKey,
          answer: i < 3 ? right : right === 'A' ? 'B' : 'A',
        };
      }),
    ),
  );
  assert.ok(result.outcome === 'ok');
  assert.equal(result.attempt.theoryScore, 50);

  // The practical part wants exactly the drawn tasks.
  const keys = await practicalKeys(user, attempt);
  const undrawn = tasks.find(({ key }) => !keys.includes(key))!.key;
  const send = (list: string[]) =>
    asApi(() =>
      practical().submit(
        user,
        attempt,
        list.map((questionKey) => ({ questionKey, text: '<p>x</p>' })),
      ),
    );
  assert.equal((await send([keys[0]!, undrawn])).outcome, 'invalid');
  assert.equal((await send(tasks.map(({ key }) => key))).outcome, 'invalid');
  assert.equal((await send(keys)).outcome, 'ok');
});

test('the next attempt prefers questions the learner has not had', async () => {
  const user = await learner();
  const attempt = await start(user);
  const first = (await questions(user, attempt)).map((d) => d.questionKey);
  const firstTasks = await practicalKeys(user, attempt);
  await asApi(() => store().submit(user, attempt, []));
  await q(
    `insert into public.placement_results (attempt_id, user_id, verdict, theory_score,
       practical_score, overall_score, config_version, source, failed_at, retry_eligible_at)
     values ($1, $2, 'fail', 0, 0, 0, 1, 'manual_review',
       now() - interval '25 hours', now() - interval '1 hour')`,
    [attempt, user],
  );
  const next = await start(user);
  assert.notEqual(next, attempt);
  const second = (await questions(user, next)).map((d) => d.questionKey);
  assert.deepEqual(
    second.filter((key) => first.includes(key)),
    [],
  );
  const secondTasks = await practicalKeys(user, next);
  assert.deepEqual(
    secondTasks.filter((key) => firstTasks.includes(key)),
    [],
  );
});

test('an assessment without a draw gives every question in its pinned order, unshuffled, and resumes its open attempt', async () => {
  const user = await learner();
  const attempt = await start(user, 'css');
  const drawn = await questions(user, attempt);
  assert.equal(await start(user, 'css'), attempt);
  assert.deepEqual(
    drawn.map((d) => d.questionKey),
    ['s1-q2', 's1-q1'],
  );
  for (const { prompt } of drawn) assert.equal(rightLetter(prompt), 'B');
});

test('only prompts that end in lettered choices with a letter as the answer are shuffled', async () => {
  for (const [prompt, expected] of [
    ['Name it.', 'main'],
    ['Pick.\nA) a\nB) b', 'main'],
    ['Pick.\nA) a\nB) b', 'C'],
    ['Pick.\nA) a\nC) c', 'A'],
    ['A) a\nB) b', 'A'],
    ['Pick.\nA) only', 'A'],
    ['Task\nA) a\nB) b', null],
  ])
    for (let i = 0; i < 6; i += 1)
      assert.deepEqual(
        (
          await q(
            'select prompt, expected from placement_attempts_private.shuffle_choices($1, null, $2)',
            [prompt, expected],
          )
        ).rows,
        [{ prompt, expected }],
        prompt!,
      );
});

test('no client role reads the drawn questions or runs the draw, and a draw never changes', async () => {
  const user = await learner();
  const attempt = await start(user);
  for (const role of ['anon', 'authenticated', 'service_role', 'elzero_api']) {
    await database.client.exec(`set role ${role}`);
    try {
      await assert.rejects(
        q('select prompt from placement_attempts_private.attempt_questions'),
        /permission denied/,
        role,
      );
      await assert.rejects(
        q('select given_at from placement_attempts_private.attempt_draws'),
        /permission denied/,
        role,
      );
      await assert.rejects(
        q(`select placement_attempts_private.shuffle_choices('a', null, 'b')`),
        /permission denied/,
        role,
      );
    } finally {
      await database.client.exec('reset role');
    }
  }
  const { rows } = await q(
    `select relrowsecurity, relforcerowsecurity from pg_class
     where oid in ('placement_attempts_private.attempt_questions'::regclass,
       'placement_attempts_private.attempt_draws'::regclass)`,
  );
  const forced = { relrowsecurity: true, relforcerowsecurity: true };
  assert.deepEqual(rows, [forced, forced]);
  await assert.rejects(
    q(
      `update placement_attempts_private.attempt_questions set expected_answer = 'A'
       where attempt_id = $1`,
      [attempt],
    ),
    /immutable/,
  );
  // Deleting the learner removes the draw with the attempt.
  await q('delete from auth.users where id = $1', [user]);
  assert.deepEqual(
    (
      await q(
        'select 1 from placement_attempts_private.attempt_questions where attempt_id = $1',
        [attempt],
      )
    ).rows,
    [],
  );
});

test('0045_placement_draw is journal entry 45, followed only by 0046_placement_english and 0047_placement_projects', () => {
  const { entries } = JSON.parse(
    readFileSync(`${migrationsFolder}/meta/_journal.json`, 'utf8'),
  ) as { entries: { idx: number; tag: string; when: number }[] };
  assert.deepEqual(
    entries.slice(45).map(({ idx, tag }) => [idx, tag]),
    [
      [45, '0045_placement_draw'],
      [46, '0046_placement_english'],
      [47, '0047_placement_projects'],
    ],
  );
  assert.ok(entries[44]!.when < entries[45]!.when);
});
