import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeGithubRepositoryUrl } from '@elzero/shared';
import {
  acceptedGithubRepositoryUrls,
  rejectedGithubRepositoryUrls,
} from '@elzero/shared/testing';
import { createAssignmentStore } from './index.js';
import { createTestDatabase } from './testing.js';

type Fixture = Awaited<ReturnType<typeof createTestDatabase>>;
type Version = { version: string; stages: Record<string, string> };
let database: Fixture;
let current: Version;
let draft: Version;

const url = 'https://github.com/owner/repo';

// Seeds a version while it is a draft: "base" has no prerequisites, "second"
// requires "base", and "absent" has no reviewed rule. "base.task" belongs to
// a group; extra keys exist only in this version.
async function seedVersion(trackId: string, label: string, extra: string[]) {
  const { client } = database;
  const id = async (text: string, params: unknown[]) =>
    (await client.query<{ id: string }>(text, params)).rows[0].id;
  const version = await id(
    'insert into public.content_versions (track_id, label) values ($1, $2) returning id',
    [trackId, label],
  );
  const stages: Record<string, string> = {};
  for (const [index, key] of ['base', 'second', 'absent'].entries()) {
    stages[key] = await id(
      `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
        values ($1, $2, $3, $2) returning id`,
      [version, key, index + 1],
    );
  }
  for (const key of ['base', 'second']) {
    await client.query(
      "insert into public.stage_prerequisite_rules values ($1, $2, 'reviewed')",
      [version, stages[key]],
    );
  }
  await client.query(
    'insert into public.stage_prerequisites values ($1, $2, $3)',
    [version, stages.second, stages.base],
  );
  const items: Record<string, string> = {};
  for (const [index, [stage, key, kind]] of [
    ['base', 'base.lesson', 'lesson'],
    ['base', 'base.task', 'assignment'],
    ['base', 'base.other-task', 'assignment'],
    ['second', 'second.task', 'assignment'],
    ['absent', 'absent.task', 'assignment'],
    ...extra.map((key) => ['base', key, 'assignment']),
  ].entries()) {
    items[key] = await id(
      `insert into public.content_items
        (stage_version_id, content_version_id, item_key, kind, position, title_en)
        values ($1, $2, $3, $4, $5, $3) returning id`,
      [stages[stage], version, key, kind, index + 1],
    );
  }
  const group = await id(
    `insert into public.assignment_groups (content_version_id, stage_version_id, group_key,
      position, first_lesson, last_lesson, title_en) values ($1, $2, 'base.group', 1, 1, 1, 'Group')
      returning id`,
    [version, stages.base],
  );
  await client.query(
    'insert into public.assignment_group_items values ($1, $2, $3)',
    [items['base.task'], version, group],
  );
  return { version, stages };
}

function setStatus(id: string, status: 'published' | 'archived') {
  return database.client.query(
    'update public.content_versions set status = $2 where id = $1',
    [id, status],
  );
}

before(async () => {
  database = await createTestDatabase();
  const id = async (key: string) =>
    (
      await database.client.query<{ id: string }>(
        'insert into public.tracks (key) values ($1) returning id',
        [key],
      )
    ).rows[0].id;
  const frontEnd = await id('front-end');
  const otherTrack = await id('other');
  const archived = await seedVersion(frontEnd, 'old', ['old.task']);
  await setStatus(archived.version, 'published');
  await setStatus(archived.version, 'archived');
  current = await seedVersion(frontEnd, 'current', []);
  await setStatus(current.version, 'published');
  draft = await seedVersion(frontEnd, 'next', ['next.task']);
  const other = await seedVersion(otherTrack, 'other', ['other.task']);
  await setStatus(other.version, 'published');
});
after(async () => database.close());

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
const submit = (
  userId: string,
  assignmentKey: string,
  githubUrl = url,
  key: string = randomUUID(),
) => asApi(() => store().submit(userId, { assignmentKey, githubUrl }, key));

async function count(table: string, userId?: string) {
  const { rows } = await database.client.query<{ n: number }>(
    `select count(*)::int as n from ${table}${userId ? ' where user_id = $1' : ''}`,
    userId ? [userId] : [],
  );
  return rows[0].n;
}

async function newUser() {
  const user = randomUUID();
  await database.client.query('insert into auth.users (id) values ($1)', [
    user,
  ]);
  return user;
}

let progressBefore: { stage: number; lesson: number };
test('records progress counts before any submission', async () => {
  progressBefore = {
    stage: await count('public.stage_progress'),
    lesson: await count('public.lesson_progress'),
  };
});

test('an available stage stores one submitted, unverified link', async () => {
  const user = await newUser();
  const key = randomUUID();
  const first = await submit(
    user,
    'base.task',
    'https://GitHub.com/owner/repo/',
    key,
  );
  assert.equal(first.outcome, 'ok');
  assert.ok(first.outcome === 'ok');
  assert.deepEqual(
    { ...first.submission, id: null, submittedAt: null },
    {
      id: null,
      assignmentKey: 'base.task',
      status: 'submitted',
      evidenceSource: 'github_url',
      verificationStatus: 'unverified',
      githubUrl: url,
      submittedAt: null,
    },
  );
  assert.ok(first.submission.submittedAt instanceof Date);
  assert.deepEqual(await submit(user, 'base.task', url, key), first);
  const { rows } = await database.client.query(
    `select status, evidence_source, verification_status, github_url, content_version_id
      from public.assignment_submissions where user_id = $1`,
    [user],
  );
  assert.deepEqual(rows, [
    {
      status: 'submitted',
      evidence_source: 'github_url',
      verification_status: 'unverified',
      github_url: url,
      content_version_id: current.version,
    },
  ]);
  assert.equal(await count('assignment_private.idempotency_keys', user), 1);
});

test('reusing a key for another URL or assignment conflicts; a new key is a new attempt', async () => {
  const user = await newUser();
  const key = randomUUID();
  const first = await submit(user, 'base.task', url, key);
  assert.equal(first.outcome, 'ok');
  assert.deepEqual(
    await submit(user, 'base.task', 'https://github.com/owner/other', key),
    { outcome: 'key_conflict' },
  );
  assert.deepEqual(await submit(user, 'base.other-task', url, key), {
    outcome: 'key_conflict',
  });
  assert.equal(await count('public.assignment_submissions', user), 1);
  const second = await submit(
    user,
    'base.task',
    'https://github.com/owner/repo/tree/main',
  );
  assert.ok(first.outcome === 'ok' && second.outcome === 'ok');
  assert.notEqual(second.submission.id, first.submission.id);
  assert.equal(await count('public.assignment_submissions', user), 2);
  assert.deepEqual(
    await asApi(() => store().getSubmission(user, first.submission.id)),
    first,
  );
  // The newest attempt is the latest submission.
  const read = await asApi(() => store().get(user, 'base.task'));
  assert.ok(read.outcome === 'ok');
  assert.deepEqual(read.assignment.latestSubmission, second.submission);
});

test('concurrent requests with the same key create exactly one submission', async () => {
  const user = await newUser();
  const key = randomUUID();
  const results = await Promise.all(
    Array.from({ length: 5 }, () => submit(user, 'base.task', url, key)),
  );
  assert.equal(results[0].outcome, 'ok');
  for (const result of results) assert.deepEqual(result, results[0]);
  assert.equal(await count('public.assignment_submissions', user), 1);
  assert.equal(await count('assignment_private.idempotency_keys', user), 1);
});

test('refused and unknown assignments store nothing', async () => {
  const user = await newUser();
  const key = 'refused-key';
  for (const [assignment, outcome] of [
    ['base.lesson', 'not_found'],
    ['base.missing', 'not_found'],
    ['next.task', 'not_found'],
    ['old.task', 'not_found'],
    ['other.task', 'not_found'],
    ['Not A Key', 'not_found'],
    ['second.task', 'locked'],
    ['absent.task', 'unknown'],
  ]) {
    assert.deepEqual(
      await submit(user, assignment, url, key),
      { outcome },
      assignment,
    );
  }
  assert.equal(await count('public.assignment_submissions', user), 0);
  assert.equal(await count('assignment_private.idempotency_keys', user), 0);
  // A refused key stays free for a later request.
  assert.equal((await submit(user, 'base.task', url, key)).outcome, 'ok');
});

test('the store rejects an invalid learner, key or URL', async () => {
  const user = await newUser();
  await assert.rejects(
    asApi(() =>
      store().submit(
        'not-a-uuid',
        { assignmentKey: 'base.task', githubUrl: url },
        randomUUID(),
      ),
    ),
    /Invalid learner id/,
  );
  await assert.rejects(
    asApi(() =>
      store().submit(
        user,
        { assignmentKey: 'base.task', githubUrl: url },
        'bad key',
      ),
    ),
    /Invalid idempotency key/,
  );
  for (const githubUrl of [
    'http://github.com/owner/repo',
    'https://www.github.com/owner/repo',
    'https://github.com/owner/..',
    'https://github.com/owner/repo?x=1',
  ]) {
    await assert.rejects(
      submit(user, 'base.task', githubUrl),
      /Invalid GitHub URL/,
    );
  }
  assert.equal(await count('public.assignment_submissions', user), 0);
});

// The store uses normalizeGithubRepositoryUrl from @elzero/shared; these run
// the shared accept/reject cases through the store and the github_url check.
test('the store follows the shared GitHub URL rule', async () => {
  const user = await newUser();
  for (const [input, output] of acceptedGithubRepositoryUrls) {
    const result = await submit(user, 'base.task', input);
    assert.ok(result.outcome === 'ok', input);
    assert.equal(result.submission.githubUrl, output, input);
  }
  for (const input of rejectedGithubRepositoryUrls) {
    await assert.rejects(
      submit(user, 'base.task', input),
      /Invalid GitHub URL/,
      JSON.stringify(input),
    );
  }
});

// The check constraint is a looser backstop than the shared rule: it must
// accept every normalized link, and it lets through only the dot-segment
// links listed here, which the store never writes because it normalizes first.
test('the github_url check accepts every link the shared rule produces', async () => {
  const { client } = database;
  await client.exec(
    `create temp table github_url_probe
      (like public.assignment_submissions including defaults including constraints)`,
  );
  const allowed = async (value: string) => {
    try {
      await client.query(
        `insert into github_url_probe (user_id, content_version_id, content_item_id,
          stage_version_id, status, evidence_source, verification_status, github_url)
          values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(),
            gen_random_uuid(), 'submitted', 'github_url', 'unverified', $1)`,
        [value],
      );
      return true;
    } catch (error) {
      assert.equal((error as { code?: string }).code, '23514', value);
      return false;
    }
  };
  try {
    for (const [input, output] of acceptedGithubRepositoryUrls) {
      assert.equal(normalizeGithubRepositoryUrl(input), output, input);
      assert.equal(await allowed(output), true, output);
    }
    const looser: string[] = [];
    // PostgreSQL text cannot hold a NUL character at all.
    for (const input of rejectedGithubRepositoryUrls.filter(
      (value) => !value.includes('\u0000'),
    )) {
      assert.equal(normalizeGithubRepositoryUrl(input), null, input);
      if (await allowed(input)) looser.push(input);
    }
    assert.deepEqual(looser, [
      'https://github.com/owner/.',
      'https://github.com/owner/..',
      'https://github.com/owner/../other',
      'https://github.com/owner/repo/./x',
      'https://github.com/owner/repo/../x',
      'https://github.com/owner/repo/%2e%2e/x',
      'https://github.com/owner/repo/%2E',
    ]);
  } finally {
    await client.exec('drop table github_url_probe');
  }
});

test('reading an assignment refuses only a locked stage', async () => {
  const user = await newUser();
  const read = await asApi(() => store().get(user, 'base.task'));
  assert.deepEqual(read, {
    outcome: 'ok',
    assignment: {
      assignment: {
        key: 'base.task',
        titleAr: null,
        titleEn: 'base.task',
        source: null,
      },
      course: { key: 'base', titleAr: null, titleEn: 'base' },
      group: {
        key: 'base.group',
        position: 1,
        titleAr: null,
        titleEn: 'Group',
        firstLesson: 1,
        lastLesson: 1,
      },
      latestSubmission: null,
    },
  });
  const ungrouped = await asApi(() => store().get(user, 'absent.task'));
  assert.ok(ungrouped.outcome === 'ok');
  assert.equal(ungrouped.assignment.group, null);
  assert.deepEqual(await asApi(() => store().get(user, 'second.task')), {
    outcome: 'locked',
  });
  for (const key of ['base.lesson', 'next.task', 'old.task', 'NOT', '']) {
    assert.deepEqual(await asApi(() => store().get(user, key)), {
      outcome: 'not_found',
    });
  }
});

test('submissions are readable only by their owner', async () => {
  const owner = await newUser();
  const other = await newUser();
  const created = await submit(owner, 'base.task');
  assert.ok(created.outcome === 'ok');
  const id = created.submission.id;
  assert.deepEqual(
    await asApi(() => store().getSubmission(owner, id)),
    created,
  );
  for (const [user, submission] of [
    [other, id],
    [owner, randomUUID()],
    [owner, 'not-a-uuid'],
  ]) {
    assert.deepEqual(
      await asApi(() => store().getSubmission(user, submission)),
      { outcome: 'not_found' },
    );
  }
  // Another learner's latest submission is not part of their read.
  const read = await asApi(() => store().get(other, 'base.task'));
  assert.ok(read.outcome === 'ok');
  assert.equal(read.assignment.latestSubmission, null);
});

test('RLS limits learners to their own rows and denies client writes', async () => {
  const userA = database.userA;
  const userB = database.userB;
  const created = await submit(userA, 'base.task');
  assert.equal(created.outcome, 'ok');
  const asLearner = <T>(
    user: string,
    fn: (
      tx: Parameters<Parameters<Fixture['client']['transaction']>[0]>[0],
    ) => Promise<T>,
  ) =>
    database.client.transaction(async (tx) => {
      await tx.exec('set local role authenticated');
      await tx.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: user, role: 'authenticated' }),
      ]);
      return fn(tx);
    });
  const seenByB = await asLearner(
    userB,
    async (tx) =>
      (
        await tx.query<{ user_id: string }>(
          'select * from public.assignment_submissions',
        )
      ).rows,
  );
  assert.ok(!seenByB.some((row) => row.user_id === userA));
  const seenByA = await asLearner(
    userA,
    async (tx) =>
      (
        await tx.query<{ user_id: string }>(
          'select * from public.assignment_submissions',
        )
      ).rows,
  );
  assert.ok(seenByA.length > 0);
  assert.ok(seenByA.every((row) => row.user_id === userA));
  for (const user of [userA, userB]) {
    await assert.rejects(
      asLearner(user, (tx) =>
        tx.query(
          `insert into public.assignment_submissions (user_id, content_version_id,
            content_item_id, stage_version_id, status, evidence_source, verification_status, github_url)
            select $1, content_version_id, content_item_id, stage_version_id, status,
              evidence_source, verification_status, github_url
            from public.assignment_submissions limit 1`,
          [user],
        ),
      ),
      /permission denied/,
    );
    await assert.rejects(
      asLearner(user, (tx) =>
        tx.query(
          "update public.assignment_submissions set github_url = 'https://github.com/a/b'",
        ),
      ),
      /permission denied/,
    );
    await assert.rejects(
      asLearner(user, (tx) =>
        tx.query('delete from public.assignment_submissions'),
      ),
      /permission denied/,
    );
  }
  for (const role of ['anon', 'service_role', 'elzero_api']) {
    const { rows } = await database.client.query<{ allowed: boolean }>(
      `select has_table_privilege($1, 'public.assignment_submissions',
        'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') as allowed`,
      [role],
    );
    assert.equal(rows[0].allowed, false, role);
  }
  for (const privilege of ['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) {
    const { rows } = await database.client.query<{ allowed: boolean }>(
      "select has_table_privilege('authenticated', 'public.assignment_submissions', $1) as allowed",
      [privilege],
    );
    assert.equal(rows[0].allowed, false, privilege);
  }
  // Even the owner role cannot store a reviewed state.
  for (const [column, value] of [
    ['status', 'passed'],
    ['status', 'failed'],
    ['verification_status', 'verified'],
    ['evidence_source', 'self_report'],
    ['github_url', 'https://gitlab.com/owner/repo'],
  ]) {
    await assert.rejects(
      database.client.query(
        `update public.assignment_submissions set ${column} = $1 where user_id = $2`,
        [value, userA],
      ),
      /check constraint/,
      column,
    );
  }
});

test('submissions write no stage or lesson progress', async () => {
  assert.equal(await count('public.stage_progress'), progressBefore.stage);
  assert.equal(await count('public.lesson_progress'), progressBefore.lesson);
  assert.equal(await count('public.stage_progress'), 0);
});

test('a submission of an archived version stays readable by its owner', async () => {
  const user = await newUser();
  const created = await submit(user, 'base.task');
  assert.ok(created.outcome === 'ok');
  await setStatus(current.version, 'archived');
  await setStatus(draft.version, 'published');
  assert.deepEqual(
    await asApi(() => store().getSubmission(user, created.submission.id)),
    created,
  );
  // The new version starts without that learner's attempt.
  const read = await asApi(() => store().get(user, 'base.task'));
  assert.ok(read.outcome === 'ok');
  assert.equal(read.assignment.latestSubmission, null);
});
