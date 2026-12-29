import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createAssignmentStore,
  createDataExportStore,
  createGradingJobStore,
  createManualReviewStore,
} from './index.js';
import { migrationsFolder } from './migrations.js';
import { createTestDatabase } from './testing.js';

// Migration 0044 (code submissions): a learner submits the code written in
// the in-app editor. assignment_private.submit_code records it like a link
// (same stage rule, review, idempotency and retention), the code lives in
// public.assignment_submission_code under forced RLS, check jobs and the
// review work for it, the reviewer reads the code and the data export
// carries it. Everything runs as elzero_api through the stores the API uses,
// or as the learner under RLS.
type Fixture = Awaited<ReturnType<typeof createTestDatabase>>;
type Row = Record<string, unknown>;
let database: Fixture;
const code = {
  html: '<h1>Hi</h1>\n<p>Me</p>',
  css: 'h1 { color: navy; }',
  script: '',
};
const url = 'https://github.com/owner/repo';

const q = (text: string, params: unknown[] = []) =>
  database.client.query<Row>(text, params);

before(async () => {
  database = await createTestDatabase();
  const id = async (text: string, params: unknown[]) =>
    String((await q(text, params)).rows[0].id);
  const track = await id(
    "insert into public.tracks (key) values ('front-end') returning id",
    [],
  );
  const version = await id(
    "insert into public.content_versions (track_id, label) values ($1, 'v') returning id",
    [track],
  );
  const stage = await id(
    `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
      values ($1, 'html', 1, 'HTML') returning id`,
    [version],
  );
  for (const [index, [key, kind]] of [
    ['html.assignment-01', 'assignment'],
    ['html.assignment-02', 'assignment'],
    ['html.lesson-01', 'lesson'],
  ].entries())
    await q(
      `insert into public.content_items
        (stage_version_id, content_version_id, item_key, kind, position, title_en)
        values ($1, $2, $3, $4, $5, $3)`,
      [stage, version, key, kind, index + 1],
    );
  await q(
    "update public.content_versions set status = 'published' where id = $1",
    [version],
  );
});
after(() => database.close());

async function asApi<T>(fn: () => Promise<T>) {
  await database.client.exec('set session authorization elzero_api');
  try {
    return await fn();
  } finally {
    // PGlite retains the session role, so reset to the fixture owner.
    await database.client.exec('set session authorization postgres');
  }
}
const store = () => createAssignmentStore(database.db);
const submitCode = (
  userId: string,
  assignmentKey: string,
  body = code,
  key: string = randomUUID(),
) =>
  asApi(() => store().submitCode(userId, { assignmentKey, code: body }, key));
const submitLink = (userId: string, assignmentKey: string, key: string) =>
  asApi(() => store().submit(userId, { assignmentKey, githubUrl: url }, key));
async function user() {
  const id = randomUUID();
  await q('insert into auth.users (id) values ($1)', [id]);
  return id;
}
function asLearner<T>(
  userId: string,
  fn: (
    tx: Parameters<Parameters<Fixture['client']['transaction']>[0]>[0],
  ) => Promise<T>,
) {
  return database.client.transaction(async (tx) => {
    await tx.exec('set local role authenticated');
    await tx.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: userId, role: 'authenticated' }),
    ]);
    return fn(tx);
  });
}

test('a code submission is stored submitted and unverified, with no link, and its code', async () => {
  const learner = await user();
  const key = randomUUID();
  const first = await submitCode(learner, 'html.assignment-01', code, key);
  assert.ok(first.outcome === 'ok', JSON.stringify(first));
  assert.deepEqual(
    { ...first.submission, id: null, submittedAt: null },
    {
      id: null,
      assignmentKey: 'html.assignment-01',
      status: 'submitted',
      evidenceSource: 'code',
      verificationStatus: 'unverified',
      githubUrl: null,
      submittedAt: null,
    },
  );
  const { rows } = await q(
    `select s.evidence_source, s.github_url, c.html, c.css, c.script
      from public.assignment_submissions s
      join public.assignment_submission_code c on c.submission_id = s.id
      where s.user_id = $1`,
    [learner],
  );
  assert.deepEqual(rows, [
    { evidence_source: 'code', github_url: null, ...code },
  ]);
  // The same key and code replays the same submission.
  assert.deepEqual(
    await submitCode(learner, 'html.assignment-01', code, key),
    first,
  );
  assert.equal(
    (
      await q(
        'select count(*)::int as n from public.assignment_submissions where user_id = $1',
        [learner],
      )
    ).rows[0].n,
    1,
  );
  // It opened one human review, like a link.
  assert.equal(
    (
      await q(
        "select count(*)::int as n from public.manual_reviews where submission_id = $1 and reason = 'assignment_submission'",
        [first.submission.id],
      )
    ).rows[0].n,
    1,
  );
  // The learner reads it back as the latest submission of the assignment.
  const read = await asApi(() => store().get(learner, 'html.assignment-01'));
  assert.ok(read.outcome === 'ok');
  assert.equal(read.assignment.latestSubmission?.id, first.submission.id);
  assert.equal(read.assignment.latestSubmission?.githubUrl, null);
});

test('a key reused for other code, another assignment or a link is a conflict', async () => {
  const learner = await user();
  const key = randomUUID();
  assert.equal(
    (await submitCode(learner, 'html.assignment-01', code, key)).outcome,
    'ok',
  );
  assert.deepEqual(
    await submitCode(learner, 'html.assignment-01', { ...code, css: '' }, key),
    { outcome: 'key_conflict' },
  );
  assert.deepEqual(await submitCode(learner, 'html.assignment-02', code, key), {
    outcome: 'key_conflict',
  });
  assert.deepEqual(await submitLink(learner, 'html.assignment-01', key), {
    outcome: 'key_conflict',
  });
  const linkKey = randomUUID();
  assert.equal(
    (await submitLink(learner, 'html.assignment-01', linkKey)).outcome,
    'ok',
  );
  assert.deepEqual(
    await submitCode(learner, 'html.assignment-01', code, linkKey),
    { outcome: 'key_conflict' },
  );
});

test("a learner's stored code is capped at 10 MB; replays, links and other learners are not refused", async () => {
  const learner = await user();
  const key = randomUUID();
  // 450 KB of 3-byte characters; 23 of them are just under the cap.
  const wide = '\u20ac'.repeat(50_000);
  const big = { html: wide, css: wide, script: wide };
  const first = await submitCode(learner, 'html.assignment-01', big, key);
  assert.ok(first.outcome === 'ok');
  await q(
    `with copies as (
       insert into public.assignment_submissions (user_id, content_version_id,
         content_item_id, stage_version_id, status, evidence_source,
         verification_status, github_url)
       select s.user_id, s.content_version_id, s.content_item_id,
         s.stage_version_id, s.status, s.evidence_source,
         s.verification_status, s.github_url
         from public.assignment_submissions s, generate_series(1, 22)
        where s.id = $1 returning id)
     insert into public.assignment_submission_code (submission_id, html, css, script)
       select copies.id, c.html, c.css, c.script
         from copies, public.assignment_submission_code c where c.submission_id = $1`,
    [first.submission.id],
  );
  const stored = async () =>
    (
      await q(
        `select (select count(*)::int from public.assignment_submissions where user_id = $1) as rows,
          (select count(*)::int from assignment_private.idempotency_keys where user_id = $1) as keys`,
        [learner],
      )
    ).rows[0];
  const before = await stored();
  const refused = randomUUID();
  assert.deepEqual(
    await submitCode(learner, 'html.assignment-01', big, refused),
    { outcome: 'storage_full' },
  );
  assert.deepEqual(await stored(), before, 'nothing is kept');
  const replay = await submitCode(learner, 'html.assignment-01', big, key);
  assert.ok(replay.outcome === 'ok');
  assert.equal(replay.submission.id, first.submission.id);
  // The refused key is free again, small code still fits, and so do a link
  // and another learner's code.
  for (const result of [
    await submitCode(learner, 'html.assignment-01', code, refused),
    await submitLink(learner, 'html.assignment-01', randomUUID()),
    await submitCode(await user(), 'html.assignment-01', big),
  ])
    assert.equal(result.outcome, 'ok');
});

test('unknown items and lessons store nothing; bad input throws', async () => {
  const learner = await user();
  assert.deepEqual(await submitCode(learner, 'html.assignment-99'), {
    outcome: 'not_found',
  });
  assert.deepEqual(await submitCode(learner, 'html.lesson-01'), {
    outcome: 'not_found',
  });
  await assert.rejects(
    submitCode(learner, 'html.assignment-01', {
      ...code,
      html: 'x'.repeat(50001),
    }),
  );
  await assert.rejects(submitCode('not-a-uuid', 'html.assignment-01'));
  await assert.rejects(
    submitCode(learner, 'html.assignment-01', code, 'bad key'),
  );
  assert.equal(
    (
      await q(
        'select count(*)::int as n from public.assignment_submissions where user_id = $1',
        [learner],
      )
    ).rows[0].n,
    0,
  );
});

test('the table checks tie the link to the evidence', async () => {
  const learner = await user();
  const made = await submitCode(learner, 'html.assignment-01');
  assert.ok(made.outcome === 'ok');
  await assert.rejects(
    q(
      "update public.assignment_submissions set github_url = 'https://github.com/a/b' where id = $1",
      [made.submission.id],
    ),
    /assignment_submissions_evidence_link_check/,
  );
  await assert.rejects(
    q(
      "update public.assignment_submissions set evidence_source = 'github_url' where id = $1",
      [made.submission.id],
    ),
    /assignment_submissions_evidence_link_check/,
  );
  await assert.rejects(
    q(
      "update public.assignment_submissions set evidence_source = 'upload' where id = $1",
      [made.submission.id],
    ),
    /assignment_submissions_evidence_source_check/,
  );
});

test('RLS: a learner reads only the code of their own submissions and writes none', async () => {
  const a = await user();
  const b = await user();
  const made = await submitCode(a, 'html.assignment-01');
  assert.ok(made.outcome === 'ok');
  const seen = (who: string) =>
    asLearner(
      who,
      async (tx) =>
        (
          await tx.query<Row>(
            'select submission_id, html from public.assignment_submission_code',
          )
        ).rows,
    );
  assert.deepEqual(await seen(a), [
    { submission_id: made.submission.id, html: code.html },
  ]);
  assert.deepEqual(await seen(b), []);
  for (const statement of [
    `insert into public.assignment_submission_code (submission_id, html, css, script)
      values ('${made.submission.id}', '', '', '')`,
    `update public.assignment_submission_code set html = ''`,
    `delete from public.assignment_submission_code`,
  ])
    await assert.rejects(
      asLearner(a, (tx) => tx.query(statement)),
      /permission denied/,
    );
  // Neither client role may call the write function.
  await assert.rejects(
    asLearner(a, (tx) =>
      tx.query(
        `select assignment_private.submit_code($1::uuid, 'html.assignment-01', '', '', '', 'key-12345678')`,
        [a],
      ),
    ),
    /permission denied/,
  );
});

test('the table has RLS forced and no client grant beyond column reads', async () => {
  const { rows } = await q(
    `select c.relrowsecurity as rls, c.relforcerowsecurity as forced
      from pg_class c where c.oid = 'public.assignment_submission_code'::regclass`,
  );
  assert.deepEqual(rows, [{ rls: true, forced: true }]);
  const { rows: grants } = await q(
    `select grantee, privilege_type from information_schema.role_table_grants
      where table_schema = 'public' and table_name = 'assignment_submission_code'
        and grantee in ('anon', 'authenticated', 'elzero_api', 'service_role')`,
  );
  assert.deepEqual(grants, []);
});

test('a code submission takes check jobs, and the reviewer reads its code', async () => {
  const learner = await user();
  const made = await submitCode(learner, 'html.assignment-01');
  assert.ok(made.outcome === 'ok');
  const created = await asApi(() =>
    createGradingJobStore(database.db).createJob(learner, {
      submissionId: made.submission.id,
      contentBytes: 40,
    }),
  );
  assert.equal(created.outcome, 'ok', JSON.stringify(created));
  const reviewer = await user();
  await q('select manual_review_private.set_reviewer($1, true)', [reviewer]);
  const review = String(
    (
      await q('select id from public.manual_reviews where submission_id = $1', [
        made.submission.id,
      ])
    ).rows[0].id,
  );
  const reviews = createManualReviewStore(database.db);
  await asApi(() => reviews.claim(reviewer, review));
  const work = (
    await q('select manual_review_private.reviewer_review($1, $2) as r', [
      reviewer,
      review,
    ])
  ).rows[0].r as { assignment: Row };
  assert.equal(work.assignment.githubUrl, null);
  assert.deepEqual(work.assignment.code, code);
  // A link submission's review carries no code.
  const linked = await submitLink(learner, 'html.assignment-02', randomUUID());
  assert.ok(linked.outcome === 'ok');
  const other = String(
    (
      await q('select id from public.manual_reviews where submission_id = $1', [
        linked.submission.id,
      ])
    ).rows[0].id,
  );
  await asApi(() => reviews.claim(reviewer, other));
  const linkWork = (
    await q('select manual_review_private.reviewer_review($1, $2) as r', [
      reviewer,
      other,
    ])
  ).rows[0].r as { assignment: Row };
  assert.equal(linkWork.assignment.githubUrl, url);
  assert.equal(linkWork.assignment.code, null);
});

// --- 0044 open_review: the waiting review follows the newest submission ---------

const task = 'html.assignment-01';
const v2 = { ...code, html: '<h1>Version two</h1>' };
const v3 = { ...code, html: '<h1>Version three</h1>' };
const link = (learner: string) => submitLink(learner, task, randomUUID());
// The id of a stored attempt, moved `age` hours back, so that the order of
// the attempts never depends on the clock resolution.
async function attempt(result: ReturnType<typeof submitCode>, age: number) {
  const done = await result;
  assert.ok(done.outcome === 'ok', JSON.stringify(done));
  await q(
    `update public.assignment_submissions
        set created_at = now() - make_interval(hours => $2) where id = $1`,
    [done.submission.id, age],
  );
  return done.submission.id;
}
const reviewsOf = async (userId: string) =>
  (
    await q(
      `select id, submission_id, reason, reviewer_id, due_at, created_at
         from public.manual_reviews where user_id = $1 order by created_at, id`,
      [userId],
    )
  ).rows;
async function newReviewer() {
  const id = await user();
  await q('select manual_review_private.set_reviewer($1, true)', [id]);
  return id;
}
async function claim(actor: string, review: unknown) {
  const claimed = await asApi(() =>
    createManualReviewStore(database.db).claim(actor, String(review)),
  );
  assert.equal(claimed.outcome, 'ok', JSON.stringify(claimed));
}
// What the reviewer who holds the review reads.
async function shown(actor: string, review: unknown) {
  const { rows } = await q(
    'select manual_review_private.reviewer_review($1, $2) as r',
    [actor, review],
  );
  const { githubUrl, code: read } = (rows[0].r as { assignment: Row })
    .assignment;
  return { githubUrl, code: read };
}

test('open_review: v1 then v2 leaves one review in its place in the queue, and the reviewer reads v2', async () => {
  const learner = await user();
  await attempt(submitCode(learner, task), 2);
  const [waiting] = await reviewsOf(learner);
  const second = await attempt(submitCode(learner, task, v2), 1);
  assert.deepEqual(await reviewsOf(learner), [
    { ...waiting, submission_id: second },
  ]);
  const { rows } = await q(
    'select action from public.manual_review_audit where review_id = $1',
    [waiting.id],
  );
  assert.deepEqual(rows, [{ action: 'created' }], 'the move is not audited');
  const reviewer = await newReviewer();
  await claim(reviewer, waiting.id);
  assert.deepEqual(await shown(reviewer, waiting.id), {
    githubUrl: null,
    code: v2,
  });
});

for (const [name, first, second, expected] of [
  ['link then code', link, submitCode, { githubUrl: null, code }],
  ['code then link', submitCode, link, { githubUrl: url, code: null }],
  ['link then link', link, link, { githubUrl: url, code: null }],
] as const)
  test(`open_review: ${name} shows the reviewer the newest one`, async () => {
    const learner = await user();
    await attempt(first(learner, task), 2);
    const newest = await attempt(second(learner, task), 1);
    const reviews = await reviewsOf(learner);
    assert.deepEqual(
      reviews.map((r) => r.submission_id),
      [newest],
    );
    const reviewer = await newReviewer();
    await claim(reviewer, reviews[0].id);
    assert.deepEqual(await shown(reviewer, reviews[0].id), expected);
  });

test('open_review: a replay of the first key writes nothing, before and after the claim', async () => {
  const learner = await user();
  const firstKey = randomUUID();
  await attempt(submitCode(learner, task, code, firstKey), 2);
  const second = await attempt(submitCode(learner, task, v2), 1);
  const replay = async () => {
    const before = await reviewsOf(learner);
    assert.deepEqual(
      before.map((r) => r.submission_id),
      [second],
    );
    const again = await submitCode(learner, task, code, firstKey);
    assert.equal(again.outcome, 'ok');
    assert.deepEqual(await reviewsOf(learner), before);
  };
  await replay();
  await claim(await newReviewer(), (await reviewsOf(learner))[0].id);
  await replay();
});

test('open_review: v3 after the claim opens a new review; the claimed one and its appeal keep v2', async () => {
  const learner = await user();
  await attempt(submitCode(learner, task), 4);
  const second = await attempt(submitCode(learner, task, v2), 3);
  const reviewer = await newReviewer();
  const graded = String((await reviewsOf(learner))[0].id);
  await claim(reviewer, graded);
  const third = await attempt(submitCode(learner, task, v3), 2);
  let reviews = await reviewsOf(learner);
  assert.equal(reviews.length, 2);
  assert.equal(
    reviews.find((r) => r.id !== graded)?.submission_id,
    third,
    'a new review on v3',
  );
  assert.deepEqual((await shown(reviewer, graded)).code, v2);
  await asApi(async () => {
    const store = createManualReviewStore(database.db);
    const scores = {
      correctness: 10,
      structure_semantics: 10,
      styling_responsive: 10,
      code_quality: 10,
    };
    for (const done of [
      await store.saveScores(reviewer, graded, scores, 'ok'),
      await store.finalize(reviewer, graded),
      await store.appeal(learner, graded),
    ])
      assert.equal(done.outcome, 'ok', JSON.stringify(done));
  });
  // A newer attempt moves the waiting review, never the unclaimed appeal.
  const fourth = await attempt(submitCode(learner, task), 1);
  reviews = await reviewsOf(learner);
  assert.equal(reviews.length, 3);
  const appeal = reviews.find((r) => r.reason === 'appeal');
  assert.equal(appeal?.submission_id, second);
  assert.equal(reviews.find((r) => r.id === graded)?.submission_id, second);
  assert.equal(
    reviews.find((r) => r.id !== graded && r.reason !== 'appeal')
      ?.submission_id,
    fourth,
  );
  const other = await newReviewer();
  await claim(other, appeal?.id);
  assert.deepEqual((await shown(other, appeal?.id)).code, v2);
});

test('open_review: of two unclaimed reviews the newest one moves', async () => {
  const learner = await user();
  const first = await attempt(submitCode(learner, task), 3);
  const old = (await reviewsOf(learner))[0].id;
  await claim(await newReviewer(), old);
  await attempt(submitCode(learner, task, v2), 2);
  // As when the reviewer's account is removed (on delete set null).
  await q(
    `update public.manual_reviews set reviewer_id = null,
        created_at = created_at - interval '1 hour' where id = $1`,
    [old],
  );
  const third = await attempt(submitCode(learner, task, v3), 1);
  assert.deepEqual(
    (await reviewsOf(learner)).map((r) => [r.id === old, r.submission_id]),
    [
      [true, first],
      [false, third],
    ],
  );
});

test('the documented reversal puts back the 0036 open_review and the 0042 reviewer_review', async () => {
  const docs = readFileSync(
    new URL('../../../docs/environments.md', import.meta.url),
    'utf8',
  );
  const section = docs.slice(docs.indexOf('### Code submissions migration'));
  let script = /```sql\n(begin;\n[\s\S]*?\ncommit;)\n```/.exec(section)![1];
  const bodies = [
    ['open_review', '0036_assignment_review.sql'],
    ['reviewer_review', '0042_assignment_results.sql'],
  ].map(([name, file]) => {
    const source = readFileSync(`${migrationsFolder}/${file}`, 'utf8');
    const from = source.indexOf(
      `create or replace function manual_review_private.${name}(`,
    );
    const body = source.slice(from, source.indexOf('\n$$;', from) + 4);
    const line = `paste here: the manual_review_private.${name} function of ${file}`;
    assert.ok(script.includes(line), line);
    script = script.replace(line, () => body);
    return { name, body };
  });
  const fresh = await createTestDatabase();
  try {
    await fresh.client.exec(script);
    for (const { name, body } of bodies) {
      const { rows } = await fresh.client.query<{ prosrc: string }>(
        `select prosrc from pg_proc where proname = $1
          and pronamespace = 'manual_review_private'::regnamespace`,
        [name],
      );
      assert.equal(rows.length, 1);
      assert.ok(body.includes(`$$${rows[0].prosrc}$$`), name);
    }
  } finally {
    await fresh.close();
  }
});

test('the data export carries the code of the learner own code submissions only', async () => {
  const a = await user();
  const b = await user();
  const made = await submitCode(a, 'html.assignment-01');
  assert.ok(made.outcome === 'ok');
  await submitCode(b, 'html.assignment-01', { ...code, html: '<p>B</p>' });
  const exported = await asApi(() =>
    createDataExportStore(database.db).export(a),
  );
  const rows = exported.submissionCode as Row[];
  assert.deepEqual(
    rows.map((row) => ({ id: row.submissionId, html: row.html })),
    [{ id: made.submission.id, html: code.html }],
  );
});

test('0044_code_submissions is journal entry 44, after 0043', () => {
  const journal = JSON.parse(
    readFileSync(`${migrationsFolder}/meta/_journal.json`, 'utf8'),
  ) as { entries: { idx: number; tag: string; when: number }[] };
  const entry = journal.entries.find((e) => e.tag === '0044_code_submissions');
  const previous = journal.entries.find((e) => e.idx === 43);
  assert.equal(entry?.idx, 44);
  assert.equal(previous?.tag, '0043_public_sequence_grants');
  assert.ok((previous?.when ?? Infinity) < (entry?.when ?? 0));
  assert.deepEqual(
    journal.entries.filter((e) => e.idx > 44).map((e) => e.tag),
    [
      '0045_placement_draw',
      '0046_placement_english',
      '0047_placement_projects',
    ],
  );
});
