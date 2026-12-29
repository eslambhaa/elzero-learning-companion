import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PLACEMENT_PRACTICAL_ANSWER_MAX_LENGTH,
  placementPracticalResponseSchema,
  placementReviewDetailSchema,
} from '@elzero/shared';
import {
  createPlacementAttemptStore,
  createPlacementPracticalStore,
} from './index.js';
import { migrationsFolder } from './migrations.js';
import { createTestDatabase } from './testing.js';

// Migration 0047: one practical project per attempt, an answer of up to 60 000
// characters, and the checks of a criterion for the reviewer only. Synthetic
// bank: 1 theory question and 4 projects that share their first skill.
let database: Awaited<ReturnType<typeof createTestDatabase>>;
const q = <R extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => database.client.query<R>(text, params);
const checks = [
  { kind: 'count', at: 'main', min: 1 },
  { kind: 'any', of: [{ kind: 'fits', width: 375 }], page: '*' },
];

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
     values ('html-project', 1, $1::jsonb)`,
    [
      JSON.stringify({
        inventory: { trackKey: 'front-end', courseKey: 'html' },
        skills: [{ key: 's' }],
        draw: { theory: 1, practical: 1 },
      }),
    ],
  );
  await q(
    `insert into placement_private.question_revisions
       (question_key, revision, kind, skill_keys, prompt, prompt_en, expected_answer)
     values ('q-1', 1, 'theory', array['s'], 'سؤال', 'Question', 'yes')`,
  );
  await q(
    `insert into placement_private.question_revisions
       (question_key, revision, kind, skill_keys, prompt, prompt_en, rubric)
     select 'p-' || n, 1, 'practical', array['s'], E'(files:index.html)\\nموقع ' || n,
       E'(files:index.html)\\nSite ' || n, $1::jsonb from generate_series(1, 4) n`,
    [
      JSON.stringify([
        { key: 'main', observation: 'main', observationEn: 'main', checks },
        { key: 'alt', observation: 'alt', observationEn: 'alt', person: 'alt' },
        { key: 'plain', observation: 'نص', observationEn: 'Text' },
      ]),
    ],
  );
  await q(
    `insert into placement_private.assessment_questions
       (assessment_key, assessment_revision, position, question_key, question_revision)
     select 'html-project', 1, row_number() over (order by question_key), question_key, 1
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
const attempts = () => createPlacementAttemptStore(database.db);
const practical = () => createPlacementPracticalStore(database.db);
async function person() {
  const id = randomUUID();
  await q('insert into auth.users (id) values ($1)', [id]);
  return id;
}
async function project(user: string) {
  const started = await asApi(() => attempts().start(user, 'html'));
  assert.ok(started.outcome === 'ok', started.outcome);
  const attempt = started.attempt.id;
  await asApi(() => attempts().questions(user, attempt));
  await asApi(() =>
    attempts().submit(user, attempt, [{ questionKey: 'q-1', answer: 'yes' }]),
  );
  const view = await asApi(() => practical().questions(user, attempt));
  assert.ok(view.outcome === 'ok');
  placementPracticalResponseSchema.parse(view.practical);
  return { attempt, questions: view.practical.questions, view };
}

test('an attempt draws one project, and its learner never sees the checks', async () => {
  const seen = new Set<string>();
  for (let i = 0; i < 12; i += 1) {
    const { questions, view } = await project(await person());
    assert.equal(questions.length, 1);
    seen.add(questions[0]!.questionKey);
    assert.doesNotMatch(JSON.stringify(view), /checks|observation|rubric/);
  }
  assert.ok(seen.size > 1, `${seen.size} projects`);
});

test('an answer of 60 000 characters is kept and one more is refused', async () => {
  assert.equal(PLACEMENT_PRACTICAL_ANSWER_MAX_LENGTH, 60000);
  const user = await person();
  const { attempt, questions } = await project(user);
  const send = (text: string) =>
    asApi(() =>
      practical().submit(user, attempt, [
        { questionKey: questions[0]!.questionKey, text },
      ]),
    );
  assert.deepEqual(await send('ا'.repeat(60001)), { outcome: 'invalid' });
  assert.deepEqual(await send('ا'.repeat(60000)), { outcome: 'ok' });
  const { rows } = await q<{ n: number }>(
    'select char_length(answer) n from placement_practical_answers where attempt_id = $1',
    [attempt],
  );
  assert.deepEqual(rows, [{ n: 60000 }]);
});

test('the reviewer who holds the review reads the checks of a criterion, and nothing where there are none', async () => {
  const user = await person();
  const reviewer = await person();
  await q('insert into manual_review_private.reviewers (user_id) values ($1)', [
    reviewer,
  ]);
  const { attempt, questions } = await project(user);
  await asApi(() =>
    practical().submit(user, attempt, [
      { questionKey: questions[0]!.questionKey, text: '<main>' },
    ]),
  );
  assert.equal(
    (await asApi(() => practical().detail(reviewer, attempt))).outcome,
    'forbidden',
  );
  await asApi(() => practical().claim(reviewer, attempt));
  const detail = await asApi(() => practical().detail(reviewer, attempt));
  assert.ok(detail.outcome === 'ok', detail.outcome);
  placementReviewDetailSchema.parse(detail.review);
  assert.deepEqual(detail.review.questions[0]!.rubric, [
    { key: 'main', observation: 'main', observationEn: 'main', checks },
    { key: 'alt', observation: 'alt', observationEn: 'alt', person: 'alt' },
    { key: 'plain', observation: 'نص', observationEn: 'Text' },
  ]);
});

test('0047_placement_projects is journal entry 47, the last one', () => {
  const { entries } = JSON.parse(
    readFileSync(`${migrationsFolder}/meta/_journal.json`, 'utf8'),
  ) as { entries: { idx: number; tag: string; when: number }[] };
  const last = entries.at(-1)!;
  assert.deepEqual([last.idx, last.tag], [47, '0047_placement_projects']);
  assert.ok(entries.at(-2)!.when < last.when);
});
