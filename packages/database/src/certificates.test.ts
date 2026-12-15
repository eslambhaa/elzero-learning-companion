import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import * as databasePackage from './index.js';
import { createProgressStore } from './progress.js';
import { createTestDatabase } from './testing.js';

// #36 (36a) AC4-AC7, AC11, AC12, AC16: issuance and verification through
// certificates_private, called by elzero_api, and the store in
// packages/database/src/certificates.ts (exported from the package index).
// Contract: createCertificateStore(db) -> { get(userId), issue(userId, code,
// name), verify(code) }; known failures are thrown as an error whose `code`
// is 'invalid' | 'not_eligible' | 'code_conflict' (like CommunityError).
// The store is read through the namespace so its absence fails each test.
type Row = {
  verificationCode: string;
  printedName: string;
  status: 'active' | 'revoked';
  issuedAt: Date | string;
  revokedAt: Date | string | null;
};
type Store = {
  get(userId: string): Promise<Row | null>;
  issue(
    userId: string,
    code: string,
    name: string,
  ): Promise<Row & { created: boolean }>;
  verify(code: string): Promise<Record<string, unknown> | null>;
};

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let track = '';
const q = (text: string, params: unknown[] = []) =>
  database.client.query<Record<string, unknown>>(text, params);
// The API connects as elzero_api; fixtures are written as postgres.
async function api<T>(fn: () => Promise<T>) {
  await database.client.exec('set session authorization elzero_api');
  try {
    return await fn();
  } finally {
    await database.client.exec('set session authorization postgres');
  }
}
function store(): Store {
  const create = (databasePackage as Record<string, unknown>)
    .createCertificateStore;
  assert.equal(typeof create, 'function', 'createCertificateStore exported');
  return (create as (db: unknown) => Store)(database.db);
}
const sqlIssue = (actor: string, code: string, name: string) =>
  api(
    async () =>
      (
        await q('select * from certificates_private.issue($1, $2, $3)', [
          actor,
          code,
          name,
        ])
      ).rows,
  );
const count = async (user?: string) =>
  Number(
    (
      await q(
        user
          ? 'select count(*)::int n from public.certificates where user_id = $1'
          : 'select count(*)::int n from public.certificates',
        user ? [user] : [],
      )
    ).rows[0].n,
  );
const user = async () => {
  const id = randomUUID();
  await q('insert into auth.users (id) values ($1)', [id]);
  return id;
};
const time = (value: unknown) => new Date(value as string).getTime();

// Sample codes (canonical form).
const codeA = '0123456789abcdefghjkmnpqrstvwxyz';
const codeB = 'zyxwvtsrqpnmkjhgfedcba9876543210';
const codeC = 'abcdefghjkmnpqrstvwxyz0123456789';
const codeD = 'mnpqrstvwxyz0123456789abcdefghjk';
const codeE = '9876543210zyxwvtsrqpnmkjhgfedcba';

type Spec = {
  key: string;
  classification?: 'main' | 'extra';
  lessons: number;
  quiz?: 'available' | 'absent';
};
type Published = { version: string; lessons: { id: string; stage: string }[] };

// Publishes a new Front-End version (archiving the previous one).
async function publish(label: string, specs: Spec[]): Promise<Published> {
  const id = async (text: string, params: unknown[]) =>
    (await q(text, params)).rows[0].id as string;
  const version = await id(
    'insert into public.content_versions (track_id, label) values ($1, $2) returning id',
    [track, label],
  );
  const lessons: Published['lessons'] = [];
  let position = 0;
  for (const [index, spec] of specs.entries()) {
    const stage = await id(
      `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
        values ($1, $2, $3, $2) returning id`,
      [version, spec.key, index + 1],
    );
    if (spec.classification)
      await q('insert into public.stage_classifications values ($1, $2, $3)', [
        stage,
        version,
        spec.classification,
      ]);
    if (spec.quiz)
      await q(
        `insert into public.official_quiz_availability
          (stage_version_id, content_version_id, state, quiz_url, source_url, source_name, retrieved_on)
          values ($1, $2, $3, $4, 'https://elzero.org/quiz', 'Reference', '2026-11-21')`,
        [
          stage,
          version,
          spec.quiz,
          spec.quiz === 'available' ? 'https://elzero.org/quiz/1' : null,
        ],
      );
    const { rows } = await q(
      `insert into public.content_items
        (stage_version_id, content_version_id, item_key, kind, position, title_en)
        select $1, $2, $3 || '-' || n, 'lesson', $4 + n, $3 || '-' || n
        from generate_series(1, $5::int) n returning id`,
      [stage, version, spec.key, position, spec.lessons],
    );
    position += spec.lessons;
    for (const row of rows) lessons.push({ id: row.id as string, stage });
  }
  await q(
    `update public.content_versions set status = 'archived'
      where track_id = $1 and status = 'published'`,
    [track],
  );
  await q(
    "update public.content_versions set status = 'published' where id = $1",
    [version],
  );
  return { version, lessons };
}
async function complete(
  learner: string,
  { version, lessons }: Published,
  n = lessons.length,
) {
  for (const lesson of lessons.slice(0, n))
    await q(
      `insert into public.lesson_progress (user_id, content_version_id, content_item_id,
        stage_version_id, evidence_source, verification_status)
        values ($1, $2, $3, $4, 'self_report', 'unverified')`,
      [learner, version, lesson.id, lesson.stage],
    );
}
const fullPercent = async (learner: string) =>
  (await createProgressStore(database.db).get(learner)).completion.full.percent;
async function refused(learner: string, code: string) {
  await assert.rejects(sqlIssue(learner, code, 'Eslam Bahaa'), (error: Error) =>
    /certificates_not_eligible/.test(
      `${error.message} ${(error.cause as Error | undefined)?.message ?? ''}`,
    ),
  );
  await assert.rejects(
    api(() => store().issue(learner, code, 'Eslam Bahaa')),
    {
      code: 'not_eligible',
    },
  );
  assert.equal(await count(learner), 0, 'nothing written');
}

before(async () => {
  database = await createTestDatabase();
  track = (
    await q("insert into public.tracks (key) values ('front-end') returning id")
  ).rows[0].id as string;
});
after(() => database.close());

// --- AC4/AC5: eligibility, checked in the database on its own ----------------

test('AC4: with no published version issue raises certificates_not_eligible', async () => {
  await refused(await user(), codeA);
});

test('AC4: a published version with 0 required items never qualifies', async () => {
  await publish('empty', [{ key: 'html', classification: 'main', lessons: 0 }]);
  const learner = await user();
  assert.equal(await fullPercent(learner), null);
  await refused(learner, codeA);
});

test('AC4: an available quiz that cannot be completed keeps the learner below 100%', async () => {
  const v = await publish('quiz', [
    { key: 'html', classification: 'main', lessons: 2, quiz: 'available' },
  ]);
  const learner = await user();
  await complete(learner, v);
  assert.ok(((await fullPercent(learner)) ?? 0) < 100);
  await refused(learner, codeA);
});

test('AC4/AC5: 99.5% Full Track is refused by the database even when called directly', async () => {
  const v = await publish('big', [
    { key: 'html', classification: 'main', lessons: 200 },
  ]);
  const learner = await user();
  await complete(learner, v, 199);
  assert.equal(await fullPercent(learner), 99.5);
  await refused(learner, codeA);
});

// The version the remaining tests issue on: 2 main lessons + 1 extra lesson,
// absent quizzes only.
let main: Published;

test('AC4: Core-only completion with the Extra stage missing is refused', async () => {
  main = await publish('main', [
    { key: 'html', classification: 'main', lessons: 2, quiz: 'absent' },
    { key: 'extra', classification: 'extra', lessons: 1 },
  ]);
  const learner = await user();
  await complete(learner, main, 2);
  const progress = await createProgressStore(database.db).get(learner);
  assert.equal(progress.completion.core?.percent, 100, 'Core is complete');
  assert.ok((progress.completion.full.percent ?? 0) < 100);
  await refused(learner, codeA);
});

// --- AC6: issuance at 100% --------------------------------------------------

let alpha = '';

test('AC6: at 100% issue creates one active row with the given name and code', async () => {
  alpha = await user();
  await complete(alpha, main);
  assert.equal(await fullPercent(alpha), 100);
  const before = Date.now();
  const row = await api(() => store().issue(alpha, codeA, 'Eslam Bahaa'));
  assert.equal(row.created, true);
  assert.equal(row.verificationCode, codeA);
  assert.equal(row.printedName, 'Eslam Bahaa');
  assert.equal(row.status, 'active');
  assert.equal(row.revokedAt, null);
  assert.ok(Math.abs(time(row.issuedAt) - before) < 60_000);
  const { rows } = await q(
    `select user_id, content_version_id, verification_code, printed_name, status, revoked_at
      from public.certificates`,
  );
  assert.deepEqual(rows, [
    {
      user_id: alpha,
      content_version_id: main.version,
      verification_code: codeA,
      printed_name: 'Eslam Bahaa',
      status: 'active',
      revoked_at: null,
    },
  ]);
});

test('AC6: the SQL function returns the row with created and no ids', async () => {
  const learner = await user();
  await complete(learner, main);
  const rows = await sqlIssue(learner, codeB, 'إسلام بهاء');
  assert.equal(rows.length, 1);
  assert.deepEqual(Object.keys(rows[0]).sort(), [
    'created',
    'issued_at',
    'printed_name',
    'revoked_at',
    'status',
    'verification_code',
  ]);
  assert.equal(rows[0].created, true);
  assert.equal(rows[0].printed_name, 'إسلام بهاء');
  assert.equal(rows[0].verification_code, codeB);
});

test('AC6: get returns only the caller own certificate', async () => {
  const mine = await api(() => store().get(alpha));
  assert.ok(mine);
  assert.equal(mine.verificationCode, codeA);
  assert.equal(mine.printedName, 'Eslam Bahaa');
  assert.equal(mine.status, 'active');
  assert.equal(mine.revokedAt, null);
  // #128 (36c) adds `share` (null while the link is off).
  assert.deepEqual(Object.keys(mine).sort(), [
    'issuedAt',
    'printedName',
    'revokedAt',
    'share',
    'status',
    'verificationCode',
  ]);
  assert.equal(await api(() => store().get(randomUUID())), null);
});

// --- AC7/AC8: once only -----------------------------------------------------

test('AC7: a repeated issue returns the original row unchanged with created false', async () => {
  const first = await api(() => store().get(alpha));
  for (const [code, name] of [
    [codeA, 'Eslam Bahaa'],
    [codeC, 'Another Name'],
  ]) {
    const again = await api(() => store().issue(alpha, code, name));
    assert.equal(again.created, false);
    assert.equal(again.verificationCode, codeA);
    assert.equal(again.printedName, 'Eslam Bahaa');
    assert.equal(time(again.issuedAt), time(first?.issuedAt));
  }
  const rows = await sqlIssue(alpha, codeD, 'Third Name');
  assert.equal(rows[0].created, false);
  assert.equal(rows[0].verification_code, codeA);
  assert.equal(await count(alpha), 1);
  assert.equal(
    (
      await q(
        'select 1 from public.certificates where verification_code = $1',
        [codeC],
      )
    ).rows.length,
    0,
  );
});

test('AC7: two concurrent issues for one learner leave one row and give both callers the same code', async () => {
  const learner = await user();
  await complete(learner, main);
  const results = await api(() =>
    Promise.all([
      store().issue(learner, codeD, 'First Caller'),
      store().issue(learner, codeE, 'Second Caller'),
    ]),
  );
  assert.deepEqual(
    results.map((r) => r.created).sort(),
    [false, true],
    'one created',
  );
  assert.equal(results[0].verificationCode, results[1].verificationCode);
  assert.equal(results[0].printedName, results[1].printedName);
  assert.equal(await count(learner), 1);
});

test('AC8: after progress drops below 100% the existing certificate is still returned', async () => {
  await q(
    'delete from public.lesson_progress where user_id = $1 and content_item_id = $2',
    [alpha, main.lessons[0].id],
  );
  assert.ok(((await fullPercent(alpha)) ?? 0) < 100);
  const again = await api(() => store().issue(alpha, codeE, 'Eslam Bahaa'));
  assert.equal(again.created, false);
  assert.equal(again.verificationCode, codeA);
  assert.equal(await count(alpha), 1);
});

// --- AC11/AC12: conflicts and invalid input --------------------------------

test('AC11: a code that is already used raises certificates_code_conflict and writes nothing', async () => {
  const learner = await user();
  await complete(learner, main);
  await assert.rejects(sqlIssue(learner, codeA, 'Eslam Bahaa'), (e: Error) =>
    /certificates_code_conflict/.test(
      `${e.message} ${(e.cause as Error | undefined)?.message ?? ''}`,
    ),
  );
  await assert.rejects(
    api(() => store().issue(learner, codeA, 'Eslam Bahaa')),
    { code: 'code_conflict' },
  );
  assert.equal(await count(learner), 0);
});

test('AC12: invalid actor, code or name raises certificates_invalid', async () => {
  const learner = await user();
  await complete(learner, main);
  const invalid = (e: Error) =>
    /certificates_invalid/.test(
      `${e.message} ${(e.cause as Error | undefined)?.message ?? ''}`,
    );
  for (const [code, name] of [
    [codeA.toUpperCase(), 'Eslam Bahaa'],
    [codeA.slice(1), 'Eslam Bahaa'],
    [null, 'Eslam Bahaa'],
    [codeC, null],
    [codeC, 'A'],
    [codeC, ' Eslam'],
    [codeC, 'Eslam  Bahaa'],
    [codeC, 'Eslam\nBahaa'],
    [codeC, '\u202eEslam'],
    [codeC, 'Es\u200blam'],
    [codeC, 'x'.repeat(81)],
  ] as const)
    await assert.rejects(
      sqlIssue(learner, code as string, name as string),
      invalid,
      `${code} ${JSON.stringify(name)}`,
    );
  await assert.rejects(sqlIssue(null as never, codeC, 'Eslam Bahaa'), invalid);
  await assert.rejects(
    api(() => store().issue(learner, codeC, 'A')),
    {
      code: 'invalid',
    },
  );
  await assert.rejects(
    api(() => store().issue(learner, 'not-a-code', 'Eslam Bahaa')),
    { code: 'invalid' },
  );
  await assert.rejects(
    api(() => store().issue('not-a-uuid', codeC, 'Eslam Bahaa')),
  );
  await assert.rejects(api(() => store().get('not-a-uuid')));
  assert.equal(await count(learner), 0);
});

test('store errors carry no user id or database detail', async () => {
  const learner = await user();
  const error = await api(() =>
    store().issue(learner, codeC, 'Eslam Bahaa'),
  ).catch((e: unknown) => e as Error);
  assert.ok(error instanceof Error);
  assert.equal((error as Error & { code?: string }).code, 'not_eligible');
  assert.equal(error.message.includes(learner), false);
  assert.equal(String(error.stack).includes(learner), false);
});

// --- Verification -------------------------------------------------------------

test('AC14/AC15: verify returns only status, name and date; unknown and malformed codes give null', async () => {
  const active = await api(() => store().verify(codeB));
  assert.ok(active);
  assert.deepEqual(Object.keys(active).sort(), [
    'issuedAt',
    'printedName',
    'status',
  ]);
  assert.equal(active.status, 'active');
  assert.equal(active.printedName, 'إسلام بهاء');
  assert.ok(!Number.isNaN(time(active.issuedAt)));
  for (const code of [
    'ybcdefghjkmnpqrstvwxyz0123456789',
    codeB.toUpperCase(),
    codeB.slice(1),
    '',
    'u'.repeat(32),
    `${codeB}'; drop table public.certificates; --`,
  ])
    assert.equal(await api(() => store().verify(code)), null, code);
});

test('AC14: a revoked certificate verifies as revoked with its date only; it is never re-issued', async () => {
  await q(
    `update public.certificates set status = 'revoked', revoked_at = now()
      where user_id = $1`,
    [alpha],
  );
  const revoked = await api(() => store().verify(codeA));
  assert.ok(revoked);
  assert.deepEqual(Object.keys(revoked).sort(), ['revokedAt', 'status']);
  assert.equal(revoked.status, 'revoked');
  assert.ok(!Number.isNaN(time(revoked.revokedAt)));
  const mine = await api(() => store().get(alpha));
  assert.equal(mine?.status, 'revoked');
  assert.ok(mine?.revokedAt);
  await complete(alpha, main, 1); // back at 100%
  const again = await api(() => store().issue(alpha, codeE, 'Eslam Bahaa'));
  assert.equal(again.created, false);
  assert.equal(again.status, 'revoked');
  assert.equal(again.verificationCode, codeA);
  assert.equal(await count(alpha), 1);
});

test('AC16: after account deletion the code verifies as unknown', async () => {
  await q('delete from auth.users where id = $1', [alpha]);
  assert.equal(await count(alpha), 0);
  assert.equal(await api(() => store().verify(codeA)), null);
});
