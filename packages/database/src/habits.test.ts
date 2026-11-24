import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createHabitsStore } from './habits.js';
import { createTestDatabase } from './testing.js';

type Fixture = Awaited<ReturnType<typeof createTestDatabase>>;
let fixture: Fixture;
const version: {
  id: string;
  items: Record<string, { id: string; stage: string }>;
} = { id: '', items: {} };
const now = new Date('2026-11-24T10:00:00.000Z');
const day = 86_400_000;
const ago = (days: number) =>
  new Date(now.getTime() - days * day).toISOString();

before(async () => {
  fixture = await createTestDatabase();
  const { client } = fixture;
  const id = async (text: string, params: unknown[]) =>
    (await client.query<{ id: string }>(text, params)).rows[0].id;
  const track = await id(
    "insert into public.tracks (key) values ('front-end') returning id",
    [],
  );
  version.id = await id(
    'insert into public.content_versions (track_id, label) values ($1, $2) returning id',
    [track, 'v1'],
  );
  const courses: [string, string[]][] = [
    ['html', ['html.lesson-01', 'html.lesson-02']],
    ['css', ['css.lesson-01', 'css.lesson-02', 'css.lesson-03']],
  ];
  let position = 0;
  for (const [index, [key, lessons]] of courses.entries()) {
    const stage = await id(
      `insert into public.stage_versions (content_version_id, stage_key, position, title_en, title_ar)
        values ($1, $2, $3, $2, $2 || '-ar') returning id`,
      [version.id, key, index + 1],
    );
    for (const lesson of lessons)
      version.items[lesson] = {
        stage,
        id: await id(
          `insert into public.content_items
            (stage_version_id, content_version_id, item_key, kind, position, title_en, title_ar)
            values ($1, $2, $3, 'lesson', $4, $3, 'عنوان ' || $3) returning id`,
          [stage, version.id, lesson, ++position],
        ),
      };
  }
  await client.query(
    "update public.content_versions set status = 'published' where id = $1",
    [version.id],
  );
});
after(() => fixture.close());

async function asApi<T>(fn: () => Promise<T>) {
  await fixture.client.exec('set session authorization elzero_api');
  try {
    return await fn();
  } finally {
    await fixture.client.exec('set session authorization postgres');
  }
}
const store = () => createHabitsStore(fixture.db, { now: () => now });

function complete(user: string, key: string, at: string) {
  const item = version.items[key];
  return fixture.client.query(
    `insert into public.lesson_progress (user_id, content_version_id, content_item_id,
      stage_version_id, evidence_source, verification_status, completed_at)
      values ($1, $2, $3, $4, 'self_report', 'unverified', $5)`,
    [user, version.id, item.id, item.stage, at],
  );
}
function note(user: string, key: string, reviewLater: boolean, at: string) {
  return fixture.client.query(
    `insert into public.lesson_notes (user_id, lesson_key, body, version, review_later, updated_at)
      values ($1, $2, 'note', 1, $3, $4)`,
    [user, key, reviewLater, at],
  );
}

test('AC1: review queue lists only the caller flagged lessons, newest first', async () => {
  const { userA, userB } = fixture;
  await note(userA, 'html.lesson-01', true, ago(3));
  await note(userA, 'css.lesson-02', true, ago(1));
  await note(userA, 'css.lesson-01', false, ago(0));
  await note(userA, 'gone.lesson-01', true, ago(0));
  await note(userB, 'html.lesson-02', true, ago(0));
  const queue = await asApi(() => store().reviewQueue(userA));
  assert.deepEqual(
    queue.map((entry) => entry.lessonKey),
    ['css.lesson-02', 'html.lesson-01'],
  );
  assert.equal(queue[0]?.titleEn, 'css.lesson-02');
  const other = await asApi(() => store().reviewQueue(userB));
  assert.deepEqual(
    other.map((entry) => entry.lessonKey),
    ['html.lesson-02'],
  );
});

test('AC4: weekly summary counts the last 7 days and keeps evidence kinds apart', async () => {
  const { userA, userB } = fixture;
  await complete(userA, 'html.lesson-01', ago(2));
  await complete(userA, 'html.lesson-02', ago(9));
  await complete(userB, 'css.lesson-01', ago(1));
  const week = await asApi(() =>
    store().weeklySummary(userA, { timeZone: 'Africa/Cairo' }),
  );
  assert.equal(week.completedItems, 1);
  assert.deepEqual(week.evidence, { selfReport: 1, githubUrl: 0 });
  assert.equal(week.timerMinutes, 0);
  assert.equal(week.to.getTime() - week.from.getTime(), 7 * day);
  assert.ok(week.lastActiveAt);
});

test('AC2/AC3: ETA needs 2 active weeks, then uses the 4-week pace', async () => {
  const { userA, userB } = fixture;
  // userA: completions 2 and 9 days ago, so 2 active weeks, pace 2/4.
  const eta = await asApi(() => store().eta(userA));
  assert.deepEqual(eta, { status: 'ok', pacePerWeek: 0.5, weeksRemaining: 6 });
  const none = await asApi(() => store().eta(userB));
  assert.deepEqual(none, { status: 'insufficient_data' });
});

test('AC5: open courses follow Roadmap order and drop finished courses', async () => {
  const { userA } = fixture;
  const courses = await asApi(() => store().openCourses(userA));
  assert.deepEqual(courses, [
    { key: 'css', titleAr: 'css-ar', titleEn: 'css', remaining: 3 },
  ]);
});
