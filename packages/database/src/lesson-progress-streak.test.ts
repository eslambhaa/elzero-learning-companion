import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createLessonProgressStore } from './index.js';
import { createTestDatabase } from './testing.js';

// #119 Part 119a (spec .abdy/jobs/117/spec2.md Q3 = A, §4.6, AC18): there is
// no verified lesson source in v1. Every lesson completion is a self-report,
// so completing a lesson never records a streak day, and the lesson progress
// store never calls the verified-activity hook.
let database: Awaited<ReturnType<typeof createTestDatabase>>;
const q = <R extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => database.client.query<R>(text, params);

before(async () => {
  database = await createTestDatabase();
  await database.client.exec(`
    insert into public.tracks (key) values ('front-end');
    insert into public.content_versions (track_id, label)
      select id, 'ls-v1' from public.tracks where key = 'front-end';
    insert into public.stage_versions (content_version_id, stage_key, position, title_en)
      select id, 'base', 1, 'Base' from public.content_versions where label = 'ls-v1';
    insert into public.content_items
      (stage_version_id, content_version_id, item_key, kind, position, title_en)
      select s.id, s.content_version_id, 'lesson-one', 'lesson', 1, 'Lesson one'
        from public.stage_versions s where s.stage_key = 'base';
    update public.content_versions set status = 'published' where label = 'ls-v1';
  `);
});
after(() => database?.close());

test('AC18: a self-reported lesson completion creates no streak_days row', async () => {
  const learner = randomUUID();
  await q('insert into auth.users (id) values ($1)', [learner]);
  await q(
    "insert into public.user_preferences (user_id, time_zone) values ($1, 'Africa/Cairo')",
    [learner],
  );
  await database.client.exec('set session authorization elzero_api');
  let result: { outcome: string };
  try {
    result = await createLessonProgressStore(database.db).complete(
      learner,
      'lesson-one',
      randomUUID(),
    );
  } finally {
    await database.client.exec('set session authorization postgres');
  }
  assert.equal(result.outcome, 'ok', JSON.stringify(result));
  const { rows } = await q<{ source: string; status: string }>(
    `select evidence_source source, verification_status status
       from public.lesson_progress where user_id = $1`,
    [learner],
  );
  assert.deepEqual(rows, [{ source: 'self_report', status: 'unverified' }]);
  const streak = await q<{ n: number }>(
    'select count(*)::int n from public.streak_days where user_id = $1',
    [learner],
  );
  assert.equal(streak.rows[0].n, 0, 'no streak day from a lesson');
});

test('AC18: lesson-progress.ts never imports or calls recordVerifiedActivity or the streak store', () => {
  const source = readFileSync(
    new URL('./lesson-progress.ts', import.meta.url),
    'utf8',
  );
  assert.doesNotMatch(source, /recordVerifiedActivity/);
  assert.doesNotMatch(source, /record_activity|createStreakStore|streak/i);
});
