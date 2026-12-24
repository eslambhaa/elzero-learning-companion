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
  assert.equal(journal.entries.at(-1)?.tag, '0044_code_submissions');
});
