import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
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
const q = <R extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => database.client.query<R>(text, params);
const one = async (text: string, params: unknown[] = []) =>
  String((await q<{ id: unknown }>(text, params)).rows[0]?.id);
// The rubric criterion keys of the seeded rubric (0017), one with a '_'.
const scores = {
  correctness: 35,
  structure_semantics: 20,
  styling_responsive: 15,
  code_quality: 10,
};
let content: { version: string; stage: string; item: string };
// The ids of each learner's rows that the other learner must never see.
const ids: Record<
  'a' | 'b',
  {
    attempt: string;
    submission: string;
    checkJob: string;
    review: string;
    certificate: string;
    shareCode: string;
  }
> = {} as never;

async function seed(userId: string, who: 'a' | 'b') {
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
  // Placement: an attempt and its practical review, finalized for A with a
  // sentinel feedback, still waiting for B. placement_practical_reviews has
  // no user_id grant, so RLS alone scopes that section.
  const attempt = await one(
    `insert into public.placement_attempts
       (user_id, assessment_key, assessment_revision, config_version)
     values ($1, 'export-html', 1, 1) returning id`,
    [userId],
  );
  await q(
    who === 'a'
      ? `insert into public.placement_practical_reviews (attempt_id, user_id,
           state, due_at, finalized_at, criteria, practical_score, feedback)
         values ($1, $2, 'finalized', now(), now(), '{}', 80, $3)`
      : `insert into public.placement_practical_reviews (attempt_id, user_id,
           due_at) values ($1, $2, now())`,
    who === 'a'
      ? [attempt, userId, mark(who, 'practical-feedback')]
      : [attempt, userId],
  );
  // An assignment submission, its check job and a manual review opened
  // through 0017; A's is finalized with a sentinel feedback.
  const submission = await one(
    `insert into public.assignment_submissions
       (user_id, content_version_id, content_item_id, stage_version_id, status,
        evidence_source, verification_status, github_url)
     values ($1, $2, $3, $4, 'submitted', 'github_url', 'unverified',
       'https://github.com/owner/repo') returning id`,
    [userId, content.version, content.item, content.stage],
  );
  const checkJob = await one(
    `insert into public.assignment_check_jobs
       (user_id, submission_id, content_item_id, state)
     values ($1, $2, $3, 'needs_review') returning id`,
    [userId, submission, content.item],
  );
  const review = (
    await q<{ r: { id: string } }>(
      `select manual_review_private.open_review($1, 'project_submission') as r`,
      [submission],
    )
  ).rows[0]!.r.id;
  if (who === 'a') {
    const reviewer = randomUUID();
    await q('insert into auth.users (id) values ($1)', [reviewer]);
    await q('select manual_review_private.set_reviewer($1, true)', [reviewer]);
    await q('select manual_review_private.claim_review($1, $2, 1)', [
      reviewer,
      review,
    ]);
    await q('select manual_review_private.save_scores($1, $2, $3, $4)', [
      reviewer,
      review,
      JSON.stringify(scores),
      mark(who, 'review-feedback'),
    ]);
    await q('select manual_review_private.finalize_review($1, $2)', [
      reviewer,
      review,
    ]);
  }
  // A certificate and its share link.
  const certificate = await one(
    `insert into public.certificates
       (user_id, content_version_id, verification_code, printed_name)
     values ($1, $2, $3, $4) returning id`,
    [
      userId,
      content.version,
      (who === 'a' ? 'c' : 'd').repeat(32),
      who === 'a' ? 'Learner Aa' : 'Learner Bb',
    ],
  );
  const shareCode = (who === 'a' ? 'e' : 'f').repeat(24);
  await q(
    `insert into public.certificate_public_links (certificate_id, user_id, share_code)
     values ($1, $2, $3)`,
    [certificate, userId, shareCode],
  );
  ids[who] = { attempt, submission, checkJob, review, certificate, shareCode };
}

before(async () => {
  database = await createTestDatabase();
  await database.client.exec(`
    insert into placement_private.assessment_revisions
      (assessment_key, revision, skill_scope)
    values ('export-html', 1,
      '{"inventory":{"trackKey":"front-end","courseKey":"html"},"skills":[{"key":"s"}]}');
  `);
  const track = await one(
    "insert into public.tracks (key) values ('front-end') returning id",
  );
  const version = await one(
    "insert into public.content_versions (track_id, label) values ($1, 'v') returning id",
    [track],
  );
  const stage = await one(
    `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
     values ($1, 'base', 1, 'base') returning id`,
    [version],
  );
  const item = await one(
    `insert into public.content_items
       (stage_version_id, content_version_id, item_key, kind, position, title_en)
     values ($1, $2, 'html.assignment-001', 'assignment', 1, 'task') returning id`,
    [stage, version],
  );
  content = { version, stage, item };
  await seed(database.userA, 'a');
  await seed(database.userB, 'b');
  // B has consented but has no alias, so is not a member (is_member); A has
  // neither until the community test below.
  await q('insert into public.community_consent (user_id) values ($1)', [
    database.userB,
  ]);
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
      'submissionCode',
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
  // The sections read from the placement, submission, review and
  // certificate tables. placementPracticalReviews has no user_id filter
  // (RLS alone), and the review result comes from learner_review.
  assert.deepEqual(
    a.placementPracticalReviews.map((row) => row.attemptId),
    [ids.a.attempt],
  );
  assert.equal(a.placementPracticalReviews[0]?.state, 'finalized');
  assert.equal(
    a.placementPracticalReviews[0]?.feedback,
    mark('a', 'practical-feedback'),
  );
  assert.deepEqual(
    a.placementAttempts.map((row) => row.id),
    [ids.a.attempt],
  );
  assert.deepEqual(
    a.submissions.map((row) => row.id),
    [ids.a.submission],
  );
  assert.deepEqual(
    a.checkJobs.map((row) => row.id),
    [ids.a.checkJob],
  );
  assert.deepEqual(
    a.manualReviews.map((row) => row.id),
    [ids.a.review],
  );
  const result = a.manualReviews[0]?.result as Record<string, unknown>;
  assert.equal(result.state, 'finalized');
  assert.equal(result.feedback, mark('a', 'review-feedback'));
  assert.deepEqual(
    a.certificates.map((row) => row.id),
    [ids.a.certificate],
  );
  assert.deepEqual(
    a.certificateLinks.map((row) => row.shareCode),
    [ids.a.shareCode],
  );
  for (const [what, id] of Object.entries(ids.b))
    assert.ok(!text.includes(id), `B's ${what} is not in A's export`);
  const b = await store.export(database.userB);
  const bText = JSON.stringify(b);
  assert.ok(bText.includes(mark('b', 'note')));
  assert.ok(!bText.includes('sentinel-a-'), "nothing of A's");
  assert.ok(!bText.includes(database.userA), "A's id never appears");
  assert.deepEqual(b.studyWeekPlan?.minutes, [10, 20, 30, 40, 50, 60, 77]);
  for (const [what, id] of Object.entries(ids.a))
    assert.ok(!bText.includes(id), `A's ${what} is not in B's export`);
  assert.deepEqual(
    b.placementPracticalReviews.map((row) => [row.attemptId, row.feedback]),
    [[ids.b.attempt, null]],
  );
  assert.deepEqual(
    b.manualReviews.map((row) => row.id),
    [ids.b.review],
  );
  const bResult = b.manualReviews[0]?.result as Record<string, unknown>;
  assert.equal(bResult.state, 'review_needed');
  for (const key of ['scores', 'feedback', 'total', 'verdict'])
    assert.equal(bResult[key], undefined, `an open review has no ${key}`);
  assert.equal(b.community.consent.length, 1);
  assert.deepEqual(b.community.relations, [], 'a consent without an alias');
  assert.equal(a.community.consent.length, 0);
});

test('40f: no user or reviewer id at any depth, column names are camelCase and times are ISO strings', async () => {
  const a = await createDataExportStore(database.db).export(database.userA);
  const walk = (value: unknown, path: string) => {
    if (value instanceof Date) assert.fail(`${path} is a Date`);
    if (Array.isArray(value))
      return value.forEach((item, i) => walk(item, `${path}[${i}]`));
    if (value && typeof value === 'object')
      for (const [key, inner] of Object.entries(value)) {
        assert.ok(
          !['userId', 'user_id', 'reviewerId', 'reviewer_id'].includes(key),
          `${path}.${key} names no user or reviewer`,
        );
        walk(inner, `${path}.${key}`);
      }
  };
  walk(a, 'export');
  // Each row's own column names are camelCase; jsonb values keep their keys.
  const rows = (value: unknown): Record<string, unknown>[] =>
    value == null
      ? []
      : Array.isArray(value)
        ? (value as Record<string, unknown>[])
        : [value as Record<string, unknown>];
  for (const section of dataExportSections) {
    const value = a[section];
    const list =
      section === 'community'
        ? Object.values(value as object).flatMap(rows)
        : rows(value);
    for (const row of list)
      for (const key of Object.keys(row))
        assert.doesNotMatch(key, /_/, `${section}.${key} is camelCase`);
  }
  const result = a.manualReviews[0]?.result as Record<string, unknown>;
  for (const key of Object.keys(result))
    assert.doesNotMatch(key, /_/, `manualReviews result.${key} is camelCase`);
  assert.ok(!JSON.stringify(a).includes(database.userA), 'not even its own id');
  const iso = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;
  assert.match(String(a.profile?.createdAt), iso);
  assert.match(String(a.manualReviews[0]?.createdAt), iso);
  assert.match(String(result.finalizedAt), iso);
  assert.match(String(result.dueAt), iso);
  assert.match(String(a.placementPracticalReviews[0]?.finalizedAt), iso);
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

test('40f: stored values are exported as stored: a note that reads like a time, rubric keys with "_"', async () => {
  const stamp = '2026-12-20 10:00:00+02';
  await q(
    `insert into public.lesson_notes (user_id, lesson_key, body, version)
     values ($1, 'html.lesson-02', $2, 1)`,
    [database.userA, stamp],
  );
  const a = await createDataExportStore(database.db).export(database.userA);
  const note = a.lessonNotes.find((row) => row.lessonKey === 'html.lesson-02');
  assert.equal(note?.body, stamp, 'the note body is unchanged');
  const result = a.manualReviews[0]?.result as { scores?: object };
  assert.deepEqual(
    result.scores,
    scores,
    'the scores keep their criterion keys',
  );
  assert.ok(Object.keys(result.scores ?? {}).includes('structure_semantics'));
});

// Round 3 (B1): membership is each learner-view read's own decision
// (0039 is_member also leaves out a suspended member). Its not-joined answer
// is an empty list, never a failed export.
test('40f: a suspended member still gets an export: the consent and alias, empty community lists', async () => {
  await q(
    'insert into public.community_consent (user_id) select $1 where not exists (select 1 from public.community_consent where user_id = $1 and withdrawn_at is null)',
    [database.userA],
  );
  await q(
    "insert into public.public_aliases (user_id, alias) values ($1, 'alias_sentinel_a') on conflict (user_id) do nothing",
    [database.userA],
  );
  await q('insert into community_private.suspensions (user_id) values ($1)', [
    database.userA,
  ]);
  try {
    const a = await createDataExportStore(database.db).export(database.userA);
    assert.equal(a.community.consent.length, 1);
    assert.equal(a.community.consent[0]?.withdrawnAt, null);
    assert.equal(a.community.alias?.alias, 'alias_sentinel_a');
    assert.deepEqual(a.community.relations, []);
    assert.deepEqual(a.community.challenges, []);
    assert.deepEqual(a.community.showcase, []);
  } finally {
    await q('delete from community_private.suspensions where user_id = $1', [
      database.userA,
    ]);
  }
});

test('40f: a member who withdrew consent still gets an export with the withdrawn consent', async () => {
  await q(
    'update public.community_consent set withdrawn_at = now() where user_id = $1 and withdrawn_at is null',
    [database.userA],
  );
  try {
    const a = await createDataExportStore(database.db).export(database.userA);
    assert.ok(a.community.consent.length >= 1);
    assert.ok(a.community.consent.every((row) => row.withdrawnAt != null));
    assert.equal(a.community.alias?.alias, 'alias_sentinel_a');
    assert.deepEqual(a.community.relations, []);
    assert.deepEqual(a.community.challenges, []);
    assert.deepEqual(a.community.showcase, []);
  } finally {
    await q('insert into public.community_consent (user_id) values ($1)', [
      database.userA,
    ]);
  }
});
