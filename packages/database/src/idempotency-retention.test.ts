import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createAssignmentStore,
  createLessonProgressStore,
  type LessonProgressResult,
  type SubmissionResult,
} from './index.js';
import { createTestDatabase } from './testing.js';

// #101 AC6-AC22: a stored idempotency key is honoured for 24 hours from its
// created_at and each learner keeps at most 100 per key table. Both rules
// are enforced inside lesson_progress_private.record_completion and
// assignment_private.record_submission, right before the key insert, on the
// actor's own keys only. An expired or evicted key is a new request. Keys are
// aged as the owner with 23 hours (honoured) or 25 hours (expired), never the
// exact boundary.
type Fixture = Awaited<ReturnType<typeof createTestDatabase>>;
type Row = Record<string, unknown>;
let database: Fixture;
const url = 'https://github.com/owner/repo';
const otherUrl = 'https://github.com/owner/other';
const lessonKeys = 'lesson_progress_private.idempotency_keys';
const assignmentKeys = 'assignment_private.idempotency_keys';
type Table = typeof lessonKeys | typeof assignmentKeys;
const q = (text: string, params: unknown[] = []) =>
  database.client.query<Row>(text, params);

let version: string;
const items: Record<string, string> = {};

// A published Front-End version: "base" has no prerequisites, "second"
// requires "base" (locked), and "absent" has no reviewed rule (unknown).
before(async () => {
  database = await createTestDatabase();
  const id = async (text: string, params: unknown[] = []) =>
    (await q(text, params)).rows[0].id as string;
  const track = await id(
    "insert into public.tracks (key) values ('front-end') returning id",
  );
  version = await id(
    "insert into public.content_versions (track_id, label) values ($1, 'current') returning id",
    [track],
  );
  const stages: Record<string, string> = {};
  for (const [index, key] of ['base', 'second', 'absent'].entries())
    stages[key] = await id(
      `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
        values ($1, $2, $3, $2) returning id`,
      [version, key, index + 1],
    );
  for (const key of ['base', 'second'])
    await q(
      "insert into public.stage_prerequisite_rules values ($1, $2, 'reviewed')",
      [version, stages[key]],
    );
  await q('insert into public.stage_prerequisites values ($1, $2, $3)', [
    version,
    stages.second,
    stages.base,
  ]);
  for (const [index, [stage, key, kind]] of [
    ['base', 'base.lesson-one', 'lesson'],
    ['base', 'base.lesson-two', 'lesson'],
    ['second', 'second.lesson', 'lesson'],
    ['absent', 'absent.lesson', 'lesson'],
    ['base', 'base.task', 'assignment'],
    ['base', 'base.other-task', 'assignment'],
    ['second', 'second.task', 'assignment'],
    ['absent', 'absent.task', 'assignment'],
  ].entries())
    items[key] = await id(
      `insert into public.content_items
        (stage_version_id, content_version_id, item_key, kind, position, title_en)
        values ($1, $2, $3, $4, $5, $3) returning id`,
      [stages[stage], version, key, kind, index + 1],
    );
  await q(
    "update public.content_versions set status = 'published' where id = $1",
    [version],
  );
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
const complete = (
  userId: string,
  lesson: string,
  key: string = randomUUID(),
): Promise<LessonProgressResult> =>
  asApi(() =>
    createLessonProgressStore(database.db).complete(userId, lesson, key),
  );
const submit = (
  userId: string,
  assignmentKey: string,
  githubUrl = url,
  key: string = randomUUID(),
): Promise<SubmissionResult> =>
  asApi(() =>
    createAssignmentStore(database.db).submit(
      userId,
      { assignmentKey, githubUrl },
      key,
    ),
  );
const submissionId = (result: SubmissionResult) => {
  assert.equal(result.outcome, 'ok');
  assert.ok(result.outcome === 'ok');
  return result.submission.id;
};

async function newUser() {
  const user = randomUUID();
  await q('insert into auth.users (id) values ($1)', [user]);
  return user;
}
async function count(table: string, userId: string) {
  const { rows } = await q(
    `select count(*)::int as n from ${table} where user_id = $1`,
    [userId],
  );
  return rows[0].n as number;
}
const keysOf = async (table: Table, user: string) =>
  (
    await q(
      `select idempotency_key from ${table} where user_id = $1 order by 1`,
      [user],
    )
  ).rows.map((r) => String(r.idempotency_key));
// Every key row of a learner, as sorted JSON text.
const keyRows = async (table: Table, user: string) =>
  (
    await q(
      `select to_jsonb(k)::text j from ${table} k where user_id = $1 order by 1`,
      [user],
    )
  ).rows.map((r) => String(r.j));
async function keyRow(table: Table, user: string, key: string) {
  const { rows } = await q(
    `select k.*, k.created_at > now() - interval '1 minute' as fresh,
            extract(epoch from now() - k.created_at)::int as age
       from ${table} k where user_id = $1 and idempotency_key = $2`,
    [user, key],
  );
  return rows[0] as
    (Row & { fresh: boolean; age: number; created_at: unknown }) | undefined;
}
// Sets the age of one stored key, as the owner.
const age = (table: Table, user: string, key: string, interval: string) =>
  q(
    `update ${table} set created_at = now() - $3::interval
      where user_id = $1 and idempotency_key = $2`,
    [user, key, interval],
  );
// Stores n keys `${prefix}-0001` (newest, aged `step` minutes) to
// `${prefix}-000n` (oldest) for a learner, as the owner. Lesson keys name
// base.lesson-one; assignment keys name base.task and url, with no
// submission yet.
async function seedKeys(
  table: Table,
  user: string,
  prefix: string,
  n: number,
  ageOf: string = 'make_interval(mins => g)',
) {
  if (table === lessonKeys)
    await q(
      `insert into ${lessonKeys}
         (user_id, idempotency_key, content_item_id, content_version_id, created_at)
       select $1, $2 || '-' || lpad(g::text, 4, '0'), $3, $4, now() - ${ageOf}
         from generate_series(1, $5::int) g`,
      [user, prefix, items['base.lesson-one'], version, n],
    );
  else
    await q(
      `insert into ${assignmentKeys}
         (user_id, idempotency_key, content_item_id, content_version_id, github_url, created_at)
       select $1, $2 || '-' || lpad(g::text, 4, '0'), $3, $4, $5, now() - ${ageOf}
         from generate_series(1, $6::int) g`,
      [user, prefix, items['base.task'], version, url, n],
    );
}
const seeded = (prefix: string, from: number, to: number) =>
  Array.from(
    { length: to - from + 1 },
    (_, i) => `${prefix}-${String(from + i).padStart(4, '0')}`,
  );
// Every table but the excluded ones, as row count and a hash of its rows
// (the owner bypasses RLS).
async function snapshot(exclude: string[]) {
  const tables = (
    await q(
      `select c.oid::regclass::text t from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where c.relkind in ('r', 'p')
          and n.nspname not in ('pg_catalog', 'information_schema')
          and n.nspname not like 'pg\\_%'
        order by 1`,
    )
  ).rows
    .map((r) => String(r.t))
    .filter((t) => !exclude.includes(t));
  const result: Record<string, string> = {};
  for (const table of tables) {
    const { rows } = await q(
      `select count(*) || ' ' || md5(coalesce(string_agg(t::text, '|' order by t::text), '')) h
         from ${table} t`,
    );
    result[table] = String(rows[0].h);
  }
  return result;
}

// --- AC6-AC8: a stored, unexpired key -------------------------------------------------

test('AC6: a lesson replay with a key aged 23 hours returns the same body and keeps the key as it is', async () => {
  const user = await newUser();
  const key = randomUUID();
  const first = await complete(user, items['base.lesson-one'], key);
  assert.equal(first.outcome, 'ok');
  await age(lessonKeys, user, key, '23 hours');
  const before = await keyRows(lessonKeys, user);
  assert.deepEqual(await complete(user, items['base.lesson-one'], key), first);
  assert.deepEqual(
    await keyRows(lessonKeys, user),
    before,
    'key row unchanged',
  );
  assert.equal(await count('public.lesson_progress', user), 1);
});

test('AC7: an assignment replay with a key aged 23 hours returns the same submission and adds none', async () => {
  const user = await newUser();
  const key = randomUUID();
  const first = await submit(user, 'base.task', url, key);
  const id = submissionId(first);
  await age(assignmentKeys, user, key, '23 hours');
  const before = await keyRows(assignmentKeys, user);
  const replay = await submit(user, 'base.task', url, key);
  assert.deepEqual(replay, first);
  assert.equal(submissionId(replay), id);
  assert.deepEqual(await keyRows(assignmentKeys, user), before);
  assert.equal(await count('public.assignment_submissions', user), 1);
});

test('AC8: an unexpired key reused for another lesson, assignment or URL is still a conflict that writes nothing', async () => {
  const user = await newUser();
  const key = randomUUID();
  assert.equal(
    (await complete(user, items['base.lesson-one'], key)).outcome,
    'ok',
  );
  await age(lessonKeys, user, key, '23 hours');
  assert.deepEqual(await complete(user, items['base.lesson-two'], key), {
    outcome: 'key_conflict',
  });
  assert.equal(await count('public.lesson_progress', user), 1);

  submissionId(await submit(user, 'base.task', url, key));
  await age(assignmentKeys, user, key, '23 hours');
  assert.deepEqual(await submit(user, 'base.task', otherUrl, key), {
    outcome: 'key_conflict',
  });
  assert.deepEqual(await submit(user, 'base.other-task', url, key), {
    outcome: 'key_conflict',
  });
  assert.equal(await count('public.assignment_submissions', user), 1);
});

// --- AC9-AC12: an expired key, still stored -------------------------------------------

test('AC9/AC12: a lesson replay with a stored key aged 25 hours is a new request: same body, one row, a fresh key', async () => {
  const user = await newUser();
  const key = randomUUID();
  const first = await complete(user, items['base.lesson-one'], key);
  assert.equal(first.outcome, 'ok');
  await age(lessonKeys, user, key, '25 hours');
  assert.ok(
    ((await keyRow(lessonKeys, user, key))?.age ?? 0) > 24 * 3600,
    'expired row stored',
  );
  const replay = await complete(user, items['base.lesson-one'], key);
  assert.deepEqual(replay, first, 'same body, same completedAt');
  assert.equal(await count('public.lesson_progress', user), 1);
  const row = await keyRow(lessonKeys, user, key);
  assert.equal(row?.fresh, true, 'the key is stored again with a fresh time');
  assert.equal(await count(lessonKeys, user), 1);
});

test('AC10/AC12: an assignment replay with a stored key aged 25 hours records a new submission and keeps the earlier one', async () => {
  const user = await newUser();
  const key = randomUUID();
  const first = submissionId(await submit(user, 'base.task', url, key));
  await age(assignmentKeys, user, key, '25 hours');
  assert.ok(
    ((await keyRow(assignmentKeys, user, key))?.age ?? 0) > 24 * 3600,
    'expired row stored',
  );
  const second = submissionId(await submit(user, 'base.task', url, key));
  assert.notEqual(second, first, 'a new submission id');
  assert.equal(await count('public.assignment_submissions', user), 2);
  const { rows } = await q(
    'select 1 from public.assignment_submissions where id = $1',
    [first],
  );
  assert.equal(rows.length, 1, 'the earlier submission is kept');
  const row = await keyRow(assignmentKeys, user, key);
  assert.equal(row?.submission_id, second, 'the key names the new submission');
  assert.equal(row?.fresh, true, 'with a fresh time');
  assert.equal(await count(assignmentKeys, user), 1);
});

test('AC11/AC12: an expired key may be used for another lesson, assignment or URL', async () => {
  const user = await newUser();
  const key = randomUUID();
  assert.equal(
    (await complete(user, items['base.lesson-one'], key)).outcome,
    'ok',
  );
  await age(lessonKeys, user, key, '25 hours');
  const other = await complete(user, items['base.lesson-two'], key);
  assert.equal(other.outcome, 'ok', 'no key_conflict');
  assert.ok(other.outcome === 'ok');
  assert.equal(other.record.lessonId, items['base.lesson-two']);
  assert.equal(await count('public.lesson_progress', user), 2);
  assert.equal(
    (await keyRow(lessonKeys, user, key))?.content_item_id,
    items['base.lesson-two'],
  );

  const first = submissionId(await submit(user, 'base.task', url, key));
  await age(assignmentKeys, user, key, '25 hours');
  const byUrl = await submit(user, 'base.task', otherUrl, key);
  const urlId = submissionId(byUrl);
  assert.ok(byUrl.outcome === 'ok');
  assert.equal(byUrl.submission.githubUrl, otherUrl);
  assert.notEqual(urlId, first);
  await age(assignmentKeys, user, key, '25 hours');
  const byItem = await submit(user, 'base.other-task', url, key);
  assert.ok(byItem.outcome === 'ok', 'no key_conflict');
  assert.equal(byItem.submission.assignmentKey, 'base.other-task');
  assert.equal(await count('public.assignment_submissions', user), 3);
});

// --- AC13-AC17: the cap of 100 keys -----------------------------------------------

// A learner whose oldest key (oldest-key-0000, the first write) is followed
// by 99 newer seeded keys seed-key-0001..0099: 100 unexpired keys.
async function atCap(table: Table) {
  const user = await newUser();
  const oldest = 'oldest-key-0000';
  const first =
    table === lessonKeys
      ? await complete(user, items['base.lesson-one'], oldest)
      : await submit(user, 'base.task', url, oldest);
  assert.equal(first.outcome, 'ok');
  await seedKeys(table, user, 'seed-key', 99);
  await age(table, user, oldest, '200 minutes');
  assert.equal(await count(table, user), 100);
  return { user, oldest, first };
}

test('AC13/AC15: lessons: a new key at the cap evicts the oldest; a replay of the evicted key is a new request with the same body', async () => {
  const { user, oldest, first } = await atCap(lessonKeys);
  assert.equal(
    (await complete(user, items['base.lesson-one'], 'newest-key-0000')).outcome,
    'ok',
  );
  assert.equal(await count(lessonKeys, user), 100, 'still 100 keys');
  assert.deepEqual(
    await keysOf(lessonKeys, user),
    ['newest-key-0000', ...seeded('seed-key', 1, 99)],
    'the new key and the newest 99 seeded; the oldest is gone',
  );
  assert.deepEqual(
    await complete(user, items['base.lesson-one'], oldest),
    first,
    'the evicted key returns the same body',
  );
  assert.equal(await count('public.lesson_progress', user), 1);
  assert.equal(await count(lessonKeys, user), 100);
});

test('AC13/AC15: assignments: a new key at the cap evicts the oldest; a replay of the evicted key records a new attempt', async () => {
  const { user, oldest, first } = await atCap(assignmentKeys);
  const firstId = submissionId(first as SubmissionResult);
  submissionId(await submit(user, 'base.task', url, 'newest-key-0000'));
  assert.equal(await count(assignmentKeys, user), 100, 'still 100 keys');
  assert.deepEqual(
    await keysOf(assignmentKeys, user),
    ['newest-key-0000', ...seeded('seed-key', 1, 99)],
    'the new key and the newest 99 seeded; the oldest is gone',
  );
  const again = submissionId(await submit(user, 'base.task', url, oldest));
  assert.notEqual(again, firstId, 'the evicted key records a new attempt');
  const { rows } = await q(
    'select 1 from public.assignment_submissions where id = $1',
    [firstId],
  );
  assert.equal(rows.length, 1, 'the earlier submission is kept');
  assert.equal(await count(assignmentKeys, user), 100);
});

test('AC14: a replay of the oldest of 100 keys returns the stored result and keeps all 100', async () => {
  for (const table of [lessonKeys, assignmentKeys] as const) {
    const { user, oldest, first } = await atCap(table);
    const before = await keysOf(table, user);
    const replay =
      table === lessonKeys
        ? await complete(user, items['base.lesson-one'], oldest)
        : await submit(user, 'base.task', url, oldest);
    assert.deepEqual(replay, first, `${table}: the stored result`);
    assert.equal(await count(table, user), 100, `${table}: 100 keys`);
    assert.deepEqual(await keysOf(table, user), before, `${table}: same keys`);
  }
});

test('AC16: after 105 sequential writes with distinct keys a learner holds 100 keys per table, the newest', async () => {
  const user = await newUser();
  const keys = seeded('run-key', 1, 105);
  for (const key of keys) {
    assert.equal(
      (await complete(user, items['base.lesson-one'], key)).outcome,
      'ok',
    );
    submissionId(await submit(user, 'base.task', url, key));
  }
  for (const table of [lessonKeys, assignmentKeys] as const) {
    const count100 = await count(table, user);
    assert.ok(count100 <= 100, `${table}: at most 100 keys (${count100})`);
    assert.deepEqual(
      await keysOf(table, user),
      keys.slice(5),
      `${table}: the newest 100`,
    );
  }
  assert.equal(await count('public.lesson_progress', user), 1);
  assert.equal(await count('public.assignment_submissions', user), 105);
});

test("AC17: the learner's next write that reaches the insert removes their expired keys", async () => {
  for (const table of [lessonKeys, assignmentKeys] as const) {
    const user = await newUser();
    await seedKeys(table, user, 'old-key', 3, "interval '25 hours'");
    await seedKeys(table, user, 'recent-key', 2, "interval '1 hour'");
    const result =
      table === lessonKeys
        ? await complete(user, items['base.lesson-one'], 'new-key-0001')
        : await submit(user, 'base.task', url, 'new-key-0001');
    assert.equal(result.outcome, 'ok');
    assert.deepEqual(
      await keysOf(table, user),
      ['new-key-0001', 'recent-key-0001', 'recent-key-0002'],
      `${table}: 2 recent keys and the new one`,
    );
  }
});

// --- AC18-AC19: what does not prune ------------------------------------------------

test('AC18: invalid, not_found and stage-refused requests delete no key and store nothing', async () => {
  const user = await newUser();
  for (const table of [lessonKeys, assignmentKeys] as const) {
    await seedKeys(table, user, 'old-key', 3, "interval '25 hours'");
    await seedKeys(table, user, 'recent-key', 1);
  }
  const lessonBefore = await keyRows(lessonKeys, user);
  const assignmentBefore = await keyRows(assignmentKeys, user);

  await assert.rejects(
    asApi(() =>
      q('select lesson_progress_private.record_completion($1, $2, $3)', [
        user,
        items['base.lesson-one'],
        'bad',
      ]),
    ),
    /invalid completion request/,
  );
  for (const [lesson, outcome] of [
    [randomUUID(), 'not_found'],
    [items['base.task'], 'not_found'],
    [items['second.lesson'], 'locked'],
    [items['absent.lesson'], 'unknown'],
  ])
    assert.deepEqual(
      await complete(user, lesson, 'refused-key-0001'),
      { outcome },
      lesson,
    );
  await assert.rejects(
    asApi(() =>
      q('select assignment_private.record_submission($1, $2, $3, $4)', [
        user,
        'base.task',
        'http://github.com/owner/repo',
        'refused-key-0001',
      ]),
    ),
    /invalid submission request/,
  );
  for (const [assignmentKey, outcome] of [
    ['missing.task', 'not_found'],
    ['base.lesson-one', 'not_found'],
    ['second.task', 'locked'],
    ['absent.task', 'unknown'],
  ])
    assert.deepEqual(
      await submit(user, assignmentKey, url, 'refused-key-0001'),
      { outcome },
      assignmentKey,
    );
  // The recorder itself returns not_found for an unknown item.
  const direct = await asApi(() =>
    q(
      `select lesson_progress_private.record_completion($1, $2, 'refused-key-0002') l,
              assignment_private.record_submission($1, 'missing.task', $3, 'refused-key-0002') a`,
      [user, randomUUID(), url],
    ),
  );
  assert.deepEqual(direct.rows[0], {
    l: { outcome: 'not_found' },
    a: { outcome: 'not_found' },
  });

  assert.deepEqual(await keyRows(lessonKeys, user), lessonBefore);
  assert.deepEqual(await keyRows(assignmentKeys, user), assignmentBefore);
  assert.equal(await count('public.lesson_progress', user), 0);
  assert.equal(await count('public.assignment_submissions', user), 0);
});

test('AC19: pruning changes no table but the key table of the request', async () => {
  // Lessons: a completion that exists already writes no progress row.
  const user = await newUser();
  assert.equal(
    (await complete(user, items['base.lesson-one'], 'first-key-0000')).outcome,
    'ok',
  );
  await seedKeys(lessonKeys, user, 'old-key', 3, "interval '25 hours'");
  await seedKeys(lessonKeys, user, 'cap-key', 100);
  let before = await snapshot([lessonKeys]);
  assert.equal(
    (await complete(user, items['base.lesson-one'], 'prune-key-0001')).outcome,
    'ok',
  );
  assert.deepEqual(await snapshot([lessonKeys]), before, 'lessons');
  assert.equal(await count(lessonKeys, user), 100, 'lessons: pruned to 100');
  assert.ok(
    !(await keysOf(lessonKeys, user)).some((k) => k.startsWith('old-key')),
    'lessons: expired keys gone',
  );

  // Assignments: a replay of a stored key writes no submission.
  const other = await newUser();
  const id = submissionId(
    await submit(other, 'base.task', url, 'first-key-0000'),
  );
  await seedKeys(assignmentKeys, other, 'old-key', 3, "interval '25 hours'");
  await seedKeys(assignmentKeys, other, 'cap-key', 100);
  before = await snapshot([assignmentKeys]);
  assert.equal(
    submissionId(await submit(other, 'base.task', url, 'first-key-0000')),
    id,
  );
  assert.deepEqual(await snapshot([assignmentKeys]), before, 'assignments');
  assert.equal(
    await count(assignmentKeys, other),
    100,
    'assignments: pruned to 100',
  );
  assert.ok(
    (await keysOf(assignmentKeys, other)).includes('first-key-0000'),
    'assignments: the replayed key is kept',
  );
  assert.ok(
    !(await keysOf(assignmentKeys, other)).some((k) => k.startsWith('old-key')),
    'assignments: expired keys gone',
  );
});

// --- AC20-AC22: isolation ------------------------------------------------------------

test("AC20: one learner's writes never delete or change another learner's keys", async () => {
  const a = await newUser();
  const b = await newUser();
  for (const table of [lessonKeys, assignmentKeys] as const) {
    // The same key strings for both learners.
    for (const user of [a, b]) {
      await seedKeys(table, user, 'old-key', 3, "interval '25 hours'");
      await seedKeys(table, user, 'cap-key', 100);
    }
  }
  const bLessons = await keyRows(lessonKeys, b);
  const bAssignments = await keyRows(assignmentKeys, b);
  for (const key of seeded('a-write', 1, 3)) {
    assert.equal(
      (await complete(a, items['base.lesson-one'], key)).outcome,
      'ok',
    );
    submissionId(await submit(a, 'base.task', url, key));
  }
  for (const table of [lessonKeys, assignmentKeys] as const) {
    assert.equal(await count(table, a), 100, `${table}: A capped`);
    assert.ok(
      !(await keysOf(table, a)).some((k) => k.startsWith('old-key')),
      `${table}: A's expired keys gone`,
    );
  }
  assert.deepEqual(await keyRows(lessonKeys, b), bLessons, "B's lesson keys");
  assert.deepEqual(
    await keyRows(assignmentKeys, b),
    bAssignments,
    "B's assignment keys",
  );
  assert.equal(await count(lessonKeys, b), 103);
  assert.equal(await count(assignmentKeys, b), 103);
});

test("AC21: a key string expiring for one learner does not change another learner's replay", async () => {
  const a = await newUser();
  const b = await newUser();
  const key = randomUUID();
  // Lessons.
  const theirs = await complete(b, items['base.lesson-two'], key);
  assert.equal(theirs.outcome, 'ok');
  assert.equal(
    (await complete(a, items['base.lesson-one'], key)).outcome,
    'ok',
  );
  const bLessonRow = await keyRows(lessonKeys, b);
  await age(lessonKeys, a, key, '25 hours');
  assert.equal(
    (await complete(a, items['base.lesson-one'], randomUUID())).outcome,
    'ok',
  );
  assert.equal(
    await keyRow(lessonKeys, a, key),
    undefined,
    "A's expired key is removed",
  );
  assert.deepEqual(await complete(b, items['base.lesson-two'], key), theirs);
  assert.deepEqual(await keyRows(lessonKeys, b), bLessonRow);

  // Assignments.
  const bId = submissionId(await submit(b, 'base.task', url, key));
  const aId = submissionId(await submit(a, 'base.other-task', url, key));
  const bAssignmentRow = await keyRows(assignmentKeys, b);
  await age(assignmentKeys, a, key, '25 hours');
  const aAgain = submissionId(await submit(a, 'base.other-task', url, key));
  assert.notEqual(aAgain, aId, "A's expired key is a new attempt");
  assert.equal(submissionId(await submit(b, 'base.task', url, key)), bId);
  assert.deepEqual(await keyRows(assignmentKeys, b), bAssignmentRow);
  assert.equal(await count('public.assignment_submissions', b), 1);
});

test('AC22: no client role reads or writes either key table or executes either recorder', async () => {
  for (const role of ['anon', 'authenticated', 'service_role']) {
    for (const signature of [
      'lesson_progress_private.record_completion(uuid, uuid, text)',
      'assignment_private.record_submission(uuid, text, text, text)',
    ]) {
      const { rows } = await q(
        'select has_function_privilege($1, $2, $3) allowed',
        [role, signature, 'EXECUTE'],
      );
      assert.equal(rows[0].allowed, false, `${role} ${signature}`);
    }
    for (const table of [lessonKeys, assignmentKeys])
      for (const privilege of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
        const { rows } = await q(
          'select has_table_privilege($1, $2, $3) allowed',
          [role, table, privilege],
        );
        assert.equal(rows[0].allowed, false, `${role} ${privilege} ${table}`);
      }
  }
});

// #101 round 2: each recorder takes a transaction advisory lock per learner
// and key table (two-int form: class 1010001 for lessons, 1010002 for
// assignments, then hashtext(actor)) before it prunes, and holds it to commit,
// so one learner's concurrent writes prune, insert and read back their keys
// one after another. PGlite is a single connection, so a second session
// cannot be made to wait here; this checks the lock each call holds inside
// its transaction and that it is gone after commit. The source order (lock
// before delete) is checked by AC5 in idempotency-retention-rls.test.ts.
async function advisoryLocks() {
  const { rows } = await q(
    `select classid::bigint as class, objid::bigint as key from pg_locks
      where locktype = 'advisory' and objsubid = 2 and granted
        and pid = pg_backend_pid()
      order by 1, 2`,
  );
  return rows.map((r) => [Number(r.class), Number(r.key)]);
}
// pg_locks shows the int4 key as an unsigned oid.
async function lockKey(user: string) {
  const { rows } = await q(
    'select (pg_catalog.hashtext($1)::bigint + 4294967296) % 4294967296 as key',
    [user],
  );
  return Number(rows[0].key);
}
async function locksDuring(call: string, params: unknown[]) {
  await q('begin');
  try {
    await database.client.exec('set session authorization elzero_api');
    await q(call, params);
    await database.client.exec('set session authorization postgres');
    return await advisoryLocks();
  } finally {
    await database.client.exec('set session authorization postgres');
    await q('commit');
  }
}

test('round 2: each recorder holds a per-learner advisory lock of its own key table until commit, and not_found takes none', async () => {
  const user = await newUser();
  const key = await lockKey(user);
  assert.deepEqual(
    await locksDuring(
      'select lesson_progress_private.record_completion($1, $2, $3)',
      [user, items['base.lesson-one'], randomUUID()],
    ),
    [[1010001, key]],
    'lessons: one lock, class 1010001, the learner',
  );
  assert.deepEqual(await advisoryLocks(), [], 'released at commit');
  assert.deepEqual(
    await locksDuring(
      'select assignment_private.record_submission($1, $2, $3, $4)',
      [user, 'base.task', url, randomUUID()],
    ),
    [[1010002, key]],
    'assignments: one lock, class 1010002, the learner',
  );
  assert.deepEqual(await advisoryLocks(), [], 'released at commit');
  assert.deepEqual(
    await locksDuring(
      'select lesson_progress_private.record_completion($1, $2, $3)',
      [user, randomUUID(), randomUUID()],
    ),
    [],
    'lessons: not_found takes no lock',
  );
  assert.deepEqual(
    await locksDuring(
      'select assignment_private.record_submission($1, $2, $3, $4)',
      [user, 'base.missing', url, randomUUID()],
    ),
    [],
    'assignments: not_found takes no lock',
  );
  const other = await newUser();
  assert.deepEqual(
    await locksDuring(
      'select lesson_progress_private.record_completion($1, $2, $3)',
      [other, items['base.lesson-one'], randomUUID()],
    ),
    [[1010001, await lockKey(other)]],
    'another learner: their own lock',
  );
});
