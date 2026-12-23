import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { createDataExportStore, dataExportSections } from './index.js';
import { createTestDatabase } from './testing.js';

// #40 40f (AC-16): the learner's own data as one JSON object, read through
// the existing own-row reads: RLS-scoped selects as the learner on the
// tables the authenticated role may already read, plus the existing
// learner-view definer reads (the review result, the community relations,
// friend challenges and the showcase list). No migration, no new grant.

type Fixture = Awaited<ReturnType<typeof createTestDatabase>>;
let database: Fixture;
const mark = (who: 'a' | 'b', what: string) => `sentinel-${who}-${what}`;

async function seed(userId: string, who: 'a' | 'b') {
  const q = (text: string, params: unknown[]) =>
    database.client.query(text, params);
  await q('insert into public.profiles (user_id) values ($1)', [userId]);
  await q(
    `insert into public.user_preferences (user_id, locale, theme, time_zone)
     values ($1, $2, 'dark', $3)`,
    [userId, who === 'a' ? 'ar' : 'en', `Zone/${mark(who, 'zone')}`],
  );
  await q(
    `insert into public.lesson_notes (user_id, lesson_key, body, version)
     values ($1, 'html.lesson-01', $2, 1)`,
    [userId, mark(who, 'note')],
  );
  await q(
    `insert into public.code_drafts (user_id, assignment_key, html, css, version)
     values ($1, 'html.assignment-001', $2, $3, 2)`,
    [userId, mark(who, 'html'), mark(who, 'css')],
  );
  await q(
    `insert into public.notifications (user_id, kind, dedup_key, payload, status)
     values ($1, 'weekly_summary', $2, '{"completedItems": 3}', 'visible')`,
    [userId, mark(who, 'dedup')],
  );
  await q(
    `insert into public.xp_ledger (user_id, entry_kind, event_kind, source_id, award_version, xp)
     values ($1, 'award', 'assignment_pass', $2, 1, 10)`,
    [userId, mark(who, 'xp-source')],
  );
  await q(
    `insert into public.streak_days (user_id, attributed_date, source_kind,
       source_ref, event_at, event_timezone, rule_version, grace)
     values ($1, '2026-12-20', 'task', $2, now(), 'UTC', 1, false)`,
    [userId, mark(who, 'streak')],
  );
  await q(
    `insert into public.study_week_plans (user_id, minutes)
     values ($1, '{10,20,30,40,50,60,${who === 'a' ? 70 : 77}}')`,
    [userId],
  );
  await q(
    `insert into public.learner_milestones (user_id, threshold, version_label)
     values ($1, 10, $2)`,
    [userId, mark(who, 'milestone')],
  );
  await q(
    `insert into public.notification_preferences (user_id, reminders) values ($1, true)`,
    [userId],
  );
}

before(async () => {
  database = await createTestDatabase();
  await seed(database.userA, 'a');
  await seed(database.userB, 'b');
});
after(() => database.close());

test('40f: the export names every section once, in a fixed order', () => {
  assert.deepEqual(
    [...dataExportSections],
    [
      'profile',
      'preferences',
      'notificationPreferences',
      'notificationConsentEvents',
      'lessonProgress',
      'stageProgress',
      'lessonReviewSchedule',
      'lessonNotes',
      'lessonNoteRevisions',
      'codeDrafts',
      'submissions',
      'checkJobs',
      'manualReviews',
      'placementAttempts',
      'placementResults',
      'placementUnlocks',
      'placementPracticalReviews',
      'studySessions',
      'studyWeekPlan',
      'streakDays',
      'xpLedger',
      'milestones',
      'community',
      'certificates',
      'certificateLinks',
      'notifications',
    ],
  );
});

test("40f: learner A's export holds A's rows and none of B's", async () => {
  const store = createDataExportStore(database.db);
  const a = await store.export(database.userA);
  assert.deepEqual(Object.keys(a), [...dataExportSections]);
  const text = JSON.stringify(a);
  for (const what of [
    'zone',
    'note',
    'html',
    'css',
    'xp-source',
    'streak',
    'milestone',
  ])
    assert.ok(text.includes(mark('a', what)), `A's ${what} is exported`);
  assert.ok(!text.includes('sentinel-b-'), "nothing of B's");
  assert.ok(!text.includes(database.userB), "B's id never appears");
  assert.equal(a.preferences?.locale, 'ar');
  assert.equal(a.lessonNotes.length, 1);
  assert.equal(a.lessonNotes[0]?.body, mark('a', 'note'));
  assert.equal(a.codeDrafts[0]?.html, mark('a', 'html'));
  assert.equal(a.xpLedger[0]?.xp, 10);
  assert.equal(a.streakDays[0]?.attributedDate, '2026-12-20');
  assert.deepEqual(a.studyWeekPlan?.minutes, [10, 20, 30, 40, 50, 60, 70]);
  assert.equal(a.notificationPreferences?.reminders, true);
  assert.equal(a.notifications.length, 1);
  assert.deepEqual(a.community, {
    consent: [],
    alias: null,
    relations: [],
    challenges: [],
    showcase: [],
  });
  const b = await store.export(database.userB);
  const bText = JSON.stringify(b);
  assert.ok(bText.includes(mark('b', 'note')));
  assert.ok(!bText.includes('sentinel-a-'), "nothing of A's");
  assert.deepEqual(b.studyWeekPlan?.minutes, [10, 20, 30, 40, 50, 60, 77]);
});

test('40f: rows carry no user id column, keys are camelCase and times are ISO strings', async () => {
  const a = await createDataExportStore(database.db).export(database.userA);
  const walk = (value: unknown, path: string) => {
    if (value instanceof Date) assert.fail(`${path} is a Date`);
    if (Array.isArray(value))
      return value.forEach((item, i) => walk(item, `${path}[${i}]`));
    if (value && typeof value === 'object')
      for (const [key, inner] of Object.entries(value)) {
        assert.doesNotMatch(key, /_/, `${path}.${key} is camelCase`);
        assert.notEqual(key, 'userId', `${path} has no userId`);
        walk(inner, `${path}.${key}`);
      }
  };
  walk(a, 'export');
  assert.ok(!JSON.stringify(a).includes(database.userA), 'not even its own id');
  assert.match(String(a.profile?.createdAt), /^\d{4}-\d\d-\d\dT.*Z$/);
});

test('40f: a learner with no rows gets empty sections, not errors', async () => {
  const fresh = '0b6f6a52-9a43-4a0e-8d3c-6f7d2d9f2a11';
  await database.client.query('insert into auth.users (id) values ($1)', [
    fresh,
  ]);
  const empty = await createDataExportStore(database.db).export(fresh);
  assert.equal(empty.profile, null);
  assert.equal(empty.preferences, null);
  assert.deepEqual(empty.lessonNotes, []);
  assert.deepEqual(empty.xpLedger, []);
});

test('40f: an invalid learner id is refused before any query', async () => {
  await assert.rejects(
    createDataExportStore(database.db).export('not-a-uuid'),
    /Invalid learner id/,
  );
});

test('40f: the store reads as the learner, never names the reviewer, and adds no migration or grant', () => {
  const source = readFileSync(
    new URL('./data-export.ts', import.meta.url),
    'utf8',
  );
  assert.match(source, /withUserContext\(/);
  assert.doesNotMatch(source, /reviewer_id|reviewerId/);
  assert.doesNotMatch(
    source,
    /\b(insert|update|delete)\s+(into|from|public\.)/i,
  );
  assert.doesNotMatch(
    source,
    /\bgrant\s+(select|insert|update|delete|execute|usage|all)\b|sql\.raw\(/i,
  );
  const journal = JSON.parse(
    readFileSync(
      new URL('../migrations/meta/_journal.json', import.meta.url),
      'utf8',
    ),
  ) as { entries: { tag: string }[] };
  assert.ok(
    journal.entries.some((e) => e.tag === '0043_public_sequence_grants'),
  );
  assert.ok(
    !journal.entries.some((e) => /data.?export/.test(e.tag)),
    'no export migration',
  );
});

test("40f: a joined member's community section holds the consent, the alias and the learner-view lists", async () => {
  await database.client.query(
    'insert into public.community_consent (user_id) values ($1)',
    [database.userA],
  );
  await database.client.query(
    "insert into public.public_aliases (user_id, alias) values ($1, 'alias_sentinel_a')",
    [database.userA],
  );
  const a = await createDataExportStore(database.db).export(database.userA);
  assert.equal(a.community.consent.length, 1);
  assert.equal(a.community.consent[0]?.withdrawnAt, null);
  assert.equal(a.community.alias?.alias, 'alias_sentinel_a');
  assert.deepEqual(a.community.relations, []);
  assert.deepEqual(a.community.challenges, []);
  assert.deepEqual(a.community.showcase, []);
  const b = await createDataExportStore(database.db).export(database.userB);
  assert.equal(b.community.alias, null);
  assert.ok(!JSON.stringify(b).includes('alias_sentinel_a'));
});
