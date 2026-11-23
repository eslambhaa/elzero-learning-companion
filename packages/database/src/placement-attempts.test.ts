import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import type { Transaction } from '@electric-sql/pglite';
import { createTestDatabase } from './testing.js';

let database: Awaited<ReturnType<typeof createTestDatabase>>;
before(async () => {
  database = await createTestDatabase();
});
after(() => database.close());

const asUser = async <T>(user: string, run: (tx: Transaction) => Promise<T>) =>
  database.client.transaction(async (tx) => {
    await tx.exec('set local role authenticated');
    await tx.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: user }),
    ]);
    return run(tx);
  });

test('AC6: scoring config is a versioned table seeded 40/60 as uncalibrated', async () => {
  const { rows } = await database.client.query<Record<string, unknown>>(
    'select * from public.placement_scoring_config order by version',
  );
  assert.ok(rows.length >= 1);
  const seeded = rows[0];
  assert.equal(Number(seeded.theory_weight), 40);
  assert.equal(Number(seeded.practical_weight), 60);
  assert.match(String(seeded.calibration_status), /uncalibrated/i);
});

test('AC5: RLS hides and protects attempts of other users', async () => {
  const { client, userA, userB } = database;
  await client.query(
    `insert into placement_private.assessment_revisions (assessment_key, revision, skill_scope)
     values ('rls-demo', 1, '{"inventory":{},"skills":[{"key":"s"}]}')`,
  );
  const config = (
    await client.query<{ version: number }>(
      'select version from public.placement_scoring_config order by version limit 1',
    )
  ).rows[0].version;
  await client.query(
    `insert into public.placement_attempts
      (user_id, assessment_key, assessment_revision, config_version)
     values ($1, 'rls-demo', 1, $2)`,
    [userA, config],
  );
  const asB = await asUser(userB, async (tx) => ({
    read: (await tx.query('select * from public.placement_attempts')).rows,
  }));
  assert.deepEqual(asB.read, []);
  await assert.rejects(
    asUser(userB, (tx) =>
      tx.query(
        `insert into public.placement_attempts
          (user_id, assessment_key, assessment_revision, config_version)
         values ($1, 'rls-demo', 1, $2)`,
        [userA, config],
      ),
    ),
  );
});

test('AC4: pinned version cannot change after creation', async () => {
  const { client, userA } = database;
  const { rows } = await client.query<{ id: string }>(
    'select id from public.placement_attempts where user_id = $1 limit 1',
    [userA],
  );
  await assert.rejects(
    client.query(
      'update public.placement_attempts set assessment_revision = 2 where id = $1',
      [rows[0].id],
    ),
  );
});

test('deleting a learner removes their submitted attempt and answers', async () => {
  const { client } = database;
  const user = randomUUID();
  await client.query('insert into auth.users (id) values ($1)', [user]);
  await client.query(
    `insert into placement_private.assessment_revisions (assessment_key, revision, skill_scope)
     values ('delete-demo', 1, '{"inventory":{},"skills":[{"key":"s"}]}')`,
  );
  await client.query(
    `insert into placement_private.question_revisions
      (question_key, revision, kind, skill_keys, prompt, expected_answer)
     values ('delete-demo-q', 1, 'theory', '{s}', 'Prompt?', 'Answer.')`,
  );
  const { rows } = await client.query<{ id: string }>(
    `insert into public.placement_attempts
      (user_id, assessment_key, assessment_revision, config_version)
     values ($1, 'delete-demo', 1,
       (select min(version) from public.placement_scoring_config))
     returning id`,
    [user],
  );
  const attempt = rows[0].id;
  await client.query(
    `insert into placement_attempts_private.attempt_answers
      (attempt_id, question_key, question_revision, answer, correct)
     values ($1, 'delete-demo-q', 1, 'Answer.', true)`,
    [attempt],
  );
  await client.query(
    'update public.placement_attempts set theory_score = 100, submitted_at = now() where id = $1',
    [attempt],
  );
  await assert.rejects(
    client.query(
      'update placement_attempts_private.attempt_answers set correct = false where attempt_id = $1',
      [attempt],
    ),
  );

  await client.query('delete from auth.users where id = $1', [user]);
  const left = await client.query<{ n: number }>(
    `select (select count(*) from public.placement_attempts where id = $1)
      + (select count(*) from placement_attempts_private.attempt_answers where attempt_id = $1) as n`,
    [attempt],
  );
  assert.equal(Number(left.rows[0].n), 0);
});
