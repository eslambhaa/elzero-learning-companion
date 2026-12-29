import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  placementPracticalResponseSchema,
  placementQuestionsResponseSchema,
  placementReviewDetailSchema,
} from '@elzero/shared';
import {
  createPlacementAttemptStore,
  createPlacementPracticalStore,
} from './index.js';
import { migrationsFolder } from './migrations.js';
import { createTestDatabase } from './testing.js';

// Migration 0046: a question may carry an English text beside the Arabic one.
// Synthetic bank: 4 theory questions in both languages, 1 in one language only,
// a practical task in both and one in Arabic only.
let database: Awaited<ReturnType<typeof createTestDatabase>>;
const q = <R extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => database.client.query<R>(text, params);
const ar = ['واحد', 'صح', 'ثلاثة', 'أربعة'];
const en = ['one', 'right', 'three', 'four'];
const letters = ['A', 'B', 'C', 'D'];
const lettered = (head: string, choices: string[]) =>
  [head, ...choices.map((text, i) => `${letters[i]}) ${text}`)].join('\n');

before(async () => {
  database = await createTestDatabase();
  const { rows } = await q<{ id: string }>(
    `with t as (insert into tracks (key) values ('front-end') returning id)
     insert into content_versions (track_id, label) select id, 'v' from t returning id`,
  );
  await q(
    `insert into stage_versions (content_version_id, stage_key, position, title_en)
     values ($1, 'html', 1, 'HTML')`,
    [rows[0]!.id],
  );
  await q(`update content_versions set status = 'published' where id = $1`, [
    rows[0]!.id,
  ]);
  await q(
    `insert into placement_private.assessment_revisions (assessment_key, revision, skill_scope)
     values ('html-two', 1, $1::jsonb)`,
    [
      JSON.stringify({
        inventory: { trackKey: 'front-end', courseKey: 'html' },
        skills: [{ key: 's' }],
        draw: { theory: 5, practical: 2 },
      }),
    ],
  );
  const theory = [1, 2, 3, 4].map((n) => ({
    key: `q-${n}`,
    prompt: lettered(`سؤال ${n}`, ar),
    english: lettered(`Question ${n}`, en) as string | null,
  }));
  theory.push({ key: 'q-5', prompt: lettered('سؤال 5', ar), english: null });
  for (const { key, prompt, english } of theory)
    await q(
      `insert into placement_private.question_revisions
         (question_key, revision, kind, skill_keys, prompt, prompt_en, expected_answer)
       values ($1, 1, 'theory', array[$1], $2, $3, 'B')`,
      [key, prompt, english],
    );
  await q(
    `insert into placement_private.question_revisions
       (question_key, revision, kind, skill_keys, prompt, prompt_en, rubric)
     values ('t-1', 1, 'practical', array['t-1'], 'اكتب صفحة', 'Write a page',
         '[{"key":"done","observation":"تمت","observationEn":"Done"}]'),
       ('t-2', 1, 'practical', array['t-2'], 'اكتب نموذج', null,
         '[{"key":"done","observation":"تمت"}]')`,
  );
  await q(
    `insert into placement_private.assessment_questions
       (assessment_key, assessment_revision, position, question_key, question_revision)
     select 'html-two', 1, row_number() over (order by question_key), question_key, 1
       from placement_private.question_revisions`,
  );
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
async function person() {
  const id = randomUUID();
  await q('insert into auth.users (id) values ($1)', [id]);
  return id;
}
async function drawn() {
  const user = await person();
  const started = await asApi(() => store().start(user, 'html'));
  assert.ok(started.outcome === 'ok');
  const attempt = started.attempt.id;
  const given = await asApi(() => store().questions(user, attempt));
  assert.ok(given.outcome === 'ok');
  // What the API sends passes its own schema.
  placementQuestionsResponseSchema.parse({ questions: given.questions });
  return { user, attempt, questions: given.questions };
}
const choicesOf = (prompt: string) =>
  prompt
    .split('\n')
    .slice(1)
    .map((line) => line.slice(3));

test('one shuffle orders both texts: every letter means the same choice in Arabic and English', async () => {
  const orders = new Set<string>();
  for (let i = 0; i < 8; i += 1)
    for (const question of (await drawn()).questions) {
      if (question.questionKey === 'q-5') {
        assert.ok(!('promptEn' in question), 'no key without an English text');
        continue;
      }
      const arabic = choicesOf(question.prompt).map((c) => ar.indexOf(c));
      const english = choicesOf(question.promptEn!).map((c) => en.indexOf(c));
      assert.deepEqual(arabic, english);
      assert.deepEqual([...arabic].sort(), [0, 1, 2, 3]);
      const n = question.questionKey.slice(2);
      assert.equal(question.prompt.split('\n')[0], `سؤال ${n}`);
      assert.equal(question.promptEn!.split('\n')[0], `Question ${n}`);
      orders.add(arabic.join());
    }
  assert.ok(orders.size > 5, `${orders.size} orders`);
});

test('the letter read in either language scores the same', async () => {
  for (const language of ['ar', 'en'] as const) {
    const { user, attempt, questions } = await drawn();
    const result = await asApi(() =>
      store().submit(
        user,
        attempt,
        questions.map(({ questionKey, prompt, promptEn }) => {
          const at =
            language === 'en' && promptEn
              ? choicesOf(promptEn).indexOf('right')
              : choicesOf(prompt).indexOf('صح');
          return { questionKey, answer: letters[at]! };
        }),
      ),
    );
    assert.ok(result.outcome === 'ok');
    assert.equal(result.attempt.theoryScore, 100, language);
  }
});

test('reading the questions again gives the same texts and is no new draw', async () => {
  const { user, attempt, questions } = await drawn();
  const again = await asApi(() => store().questions(user, attempt));
  assert.deepEqual(again, { outcome: 'ok', questions });
  const { rows } = await q(
    'select count(*)::int as n from placement_attempts where user_id = $1',
    [user],
  );
  assert.deepEqual(rows, [{ n: 1 }]);
});

test('the learner and the reviewer get both texts of a task; only the reviewer gets the criteria', async () => {
  const { user, attempt } = await drawn();
  await asApi(() => store().submit(user, attempt, []));
  const view = await asApi(() => practical().questions(user, attempt));
  assert.ok(view.outcome === 'ok');
  placementPracticalResponseSchema.parse(view.practical);
  const byKey = <T extends { questionKey: string }>(list: T[]) =>
    [...list].sort((a, b) => a.questionKey.localeCompare(b.questionKey));
  assert.deepEqual(byKey(view.practical.questions), [
    { questionKey: 't-1', prompt: 'اكتب صفحة', promptEn: 'Write a page' },
    { questionKey: 't-2', prompt: 'اكتب نموذج' },
  ]);
  const sent = await asApi(() =>
    practical().submit(user, attempt, [
      { questionKey: 't-1', text: '<p>1</p>' },
      { questionKey: 't-2', text: '<p>2</p>' },
    ]),
  );
  assert.equal(sent.outcome, 'ok');

  const reviewer = await person();
  await q('insert into manual_review_private.reviewers (user_id) values ($1)', [
    reviewer,
  ]);
  await asApi(() => practical().claim(reviewer, attempt));
  const detail = await asApi(() => practical().detail(reviewer, attempt));
  assert.ok(detail.outcome === 'ok');
  placementReviewDetailSchema.parse(detail.review);
  assert.deepEqual(byKey(detail.review.questions), [
    {
      questionKey: 't-1',
      prompt: 'اكتب صفحة',
      promptEn: 'Write a page',
      rubric: [{ key: 'done', observation: 'تمت', observationEn: 'Done' }],
      answer: '<p>1</p>',
    },
    {
      questionKey: 't-2',
      prompt: 'اكتب نموذج',
      rubric: [{ key: 'done', observation: 'تمت' }],
      answer: '<p>2</p>',
    },
  ]);
});

test('texts whose choices do not match, or without a lettered answer, are left as they are', async () => {
  const two = lettered('سؤال', ar.slice(0, 2));
  for (const [prompt, english, expected] of [
    [two, lettered('Question', en), 'A'],
    [two, 'Name it.', 'A'],
    ['سؤال', lettered('Question', en), 'A'],
    [two, lettered('Question', en.slice(0, 2)), 'main'],
    [two, lettered('Question', en.slice(0, 2)), 'C'],
    ['سؤال', null, 'main'],
    ['سؤال', 'Question', null],
  ])
    for (let i = 0; i < 6; i += 1)
      assert.deepEqual(
        (
          await q(
            'select * from placement_attempts_private.shuffle_choices($1, $2, $3)',
            [prompt, english, expected],
          )
        ).rows,
        [{ prompt, prompt_en: english, expected }],
      );
});

test('no client role runs the shuffle, and an empty English text is refused', async () => {
  for (const role of ['anon', 'authenticated', 'service_role', 'elzero_api'])
    for (const name of [
      'shuffle_choices(text, text, text)',
      'prompt_choices(text)',
      'draw_questions()',
    ]) {
      const { rows } = await q(
        `select has_function_privilege($1, $2, 'EXECUTE') as can_run`,
        [role, `placement_attempts_private.${name}`],
      );
      assert.deepEqual(rows, [{ can_run: false }], `${role} ${name}`);
    }
  await assert.rejects(
    q(
      `insert into placement_private.question_revisions
         (question_key, revision, kind, skill_keys, prompt, prompt_en, expected_answer)
       values ('q-9', 1, 'theory', array['s'], 'سؤال', ' ', 'A')`,
    ),
    /check constraint/,
  );
});

test('0046_placement_english is journal entry 46, followed only by 0047_placement_projects', () => {
  const { entries } = JSON.parse(
    readFileSync(`${migrationsFolder}/meta/_journal.json`, 'utf8'),
  ) as { entries: { idx: number; tag: string; when: number }[] };
  assert.deepEqual(
    entries.slice(46).map(({ idx, tag }) => [idx, tag]),
    [
      [46, '0046_placement_english'],
      [47, '0047_placement_projects'],
    ],
  );
  assert.ok(entries[45]!.when < entries[46]!.when);
  assert.ok(entries[46]!.when < entries[47]!.when);
});
