import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import * as databasePackage from './index.js';
import { createTestDatabase } from './testing.js';

// #37 (37a) AC3-AC6, AC8-AC11: the admin_private functions of migration
// 0025, called as elzero_api like the API does (operator_set_role as the
// owner), and the store in packages/database/src/admin-roles.ts.
// Contract (beyond the spec): createAdminRoleStore(db) is exported from the
// package index with myRoles(actor), holders(actor), setRole(actor,
// { target, role, enabled, reason }) and auditFeed(actor, cursor, pageSize),
// where cursor is the opaque base64url string (or null) and the result is
// { events, nextCursor } with events in the shared auditEventSchema shape.
// Known failures are thrown as an error whose `code` is 'invalid' |
// 'forbidden' | 'self_change' | 'target_not_found' | 'not_grantable' (like
// CommunityError; AdminRoleError if exported). The store is read through the
// namespace so its absence fails each store test on its own.
type Db = Awaited<ReturnType<typeof createTestDatabase>>;
let database: Db;
let itemSeq = 0;
let stageId = '';
let versionId = '';

const S = 'admin_private';
const query = (d: Db, text: string, params: unknown[] = []) =>
  d.client.query<Record<string, unknown>>(text, params);
const q = (text: string, params: unknown[] = []) =>
  query(database, text, params);
async function api(text: string, params: unknown[] = [], d = database) {
  await d.client.exec('set session authorization elzero_api');
  try {
    return await query(d, text, params);
  } finally {
    await d.client.exec('set session authorization postgres');
  }
}
const fails = (promise: Promise<unknown>, code: string) =>
  assert.rejects(promise, new RegExp(`\\badmin_${code}\\b`));

const roles5 = ['admin', 'editor', 'publisher', 'reviewer', 'moderator'];
const grantable = ['editor', 'publisher', 'reviewer', 'moderator'];
const reason = 'Needs access for the spring term';

before(async () => {
  database = await createTestDatabase();
  const one = async (sql: string, p: unknown[]) =>
    (await q(sql, p)).rows[0].id as string;
  const track = await one(
    'insert into public.tracks (key) values ($1) returning id',
    ['front-end'],
  );
  versionId = await one(
    'insert into public.content_versions (track_id, label) values ($1, $2) returning id',
    [track, 'v'],
  );
  stageId = await one(
    `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
     values ($1, 'base', 1, 'base') returning id`,
    [versionId],
  );
});
after(() => database.close());

async function user(d = database) {
  const id = randomUUID();
  await query(d, 'insert into auth.users (id) values ($1)', [id]);
  return id;
}
const operator = async (
  target: string,
  role: string,
  enabled: boolean,
  why: string | null = null,
  d = database,
) =>
  (
    await query(d, `select ${S}.operator_set_role($1, $2, $3, $4) r`, [
      target,
      role,
      enabled,
      why,
    ])
  ).rows[0].r as boolean;
async function admin(d = database) {
  const id = await user(d);
  assert.equal(await operator(id, 'admin', true, 'Initial admin', d), true);
  return id;
}
const setRole = async (
  actor: string | null,
  target: string | null,
  role: string | null,
  enabled: boolean | null,
  why: string | null = reason,
  d = database,
) =>
  (
    await api(
      `select * from ${S}.set_role($1, $2, $3, $4, $5)`,
      [actor, target, role, enabled, why],
      d,
    )
  ).rows as { outcome: string; occurred_at: Date | string | null }[];
const myRoles = async (actor: string | null, d = database) =>
  (await api(`select ${S}.my_roles($1) r`, [actor], d)).rows[0].r as Record<
    string,
    boolean
  >;
const holders = async (actor: string, d = database) =>
  (await api(`select * from ${S}.role_holders($1)`, [actor], d)).rows as {
    user_id: string;
    role: string;
    granted_at: Date | string | null;
  }[];
type FeedRow = {
  src: number;
  id: string | number;
  occurred_at: Date | string;
  action: string;
  actor_id: string | null;
  by_operator: boolean;
  target_user_id: string | null;
  role: string | null;
  content_version_id: string | null;
  reason: string | null;
};
const feed = async (
  actor: string,
  cursor: [string | Date, number, string] | null,
  size: number,
  d = database,
) =>
  (
    await api(
      `select * from ${S}.audit_feed($1, $2, $3, $4, $5)`,
      [
        actor,
        cursor ? new Date(cursor[0]).toISOString() : null,
        cursor?.[1] ?? null,
        cursor?.[2] ?? null,
        size,
      ],
      d,
    )
  ).rows as unknown as FeedRow[];
const events = async (target: string, d = database) =>
  (
    await query(
      d,
      `select action, actor_id, operator_name, target_user_id, role, reason, occurred_at
         from ${S}.audit_events where target_user_id = $1 order by seq`,
      [target],
    )
  ).rows;
// Where each role lives: the legacy tables stay the source of truth.
async function holds(target: string, role: string, d = database) {
  if (role === 'reviewer')
    return (
      (
        await query(
          d,
          'select 1 from manual_review_private.reviewers where user_id = $1',
          [target],
        )
      ).rows.length === 1
    );
  const sql =
    role === 'editor' || role === 'publisher'
      ? 'select 1 from content_admin.grants where user_id = $1 and role = $2'
      : `select 1 from ${S}.role_grants where user_id = $1 and role = $2`;
  return (await query(d, sql, [target, role])).rows.length === 1;
}
const time = (value: unknown) => new Date(value as string).getTime();

// Manual review fixture (as in manual-review.test.ts).
async function newSubmission(userId: string) {
  const key = `task.${++itemSeq}`;
  const item = (
    await q(
      `insert into public.content_items
       (stage_version_id, content_version_id, item_key, kind, position, title_en)
       values ($1, $2, $3, 'assignment', $4, $3) returning id`,
      [stageId, versionId, key, itemSeq],
    )
  ).rows[0].id;
  return (
    await q(
      `insert into public.assignment_submissions
       (user_id, content_version_id, content_item_id, stage_version_id, status,
        evidence_source, verification_status, github_url)
       values ($1, $2, $3, $4, 'submitted', 'github_url', 'unverified',
        'https://github.com/owner/repo') returning id`,
      [userId, versionId, item, stageId],
    )
  ).rows[0].id as string;
}
async function openReview() {
  const learner = await user();
  const submission = await newSubmission(learner);
  return (
    await api(
      `select (manual_review_private.open_review($1, 'project_submission')) ->> 'id' id`,
      [submission],
    )
  ).rows[0].id as string;
}
const claim = (reviewer: string, review: string) =>
  api('select manual_review_private.claim_review($1, $2, 1)', [
    reviewer,
    review,
  ]);

// --- AC3: operator_set_role -------------------------------------------------------

// #115 round 2: inside one (time, source) the feed orders by seq, the old
// numeric id (the written order), newest written first. seq never leaves the
// database, so the tests read it as the owner.
const feedSeqSql = `select '4-' || id k, seq from public.manual_review_audit
  union all select '3-' || id, seq from admin_private.audit_events
  union all select '2-' || id, seq from content_admin.audit
  union all select '1-' || id, seq from manual_review_private.reviewer_audit`;
const bySeq = (rows: Record<string, unknown>[]) => {
  const seq = new Map(rows.map((r) => [String(r.k), Number(r.seq)]));
  const of = (x: { src: number; id: string | number }) => {
    const value = seq.get(`${x.src}-${x.id}`);
    assert.ok(value !== undefined, `seq of ${x.src}-${x.id}`);
    return value;
  };
  return (
    x: { src: number; id: string | number },
    y: { src: number; id: string | number },
  ) => of(y) - of(x);
};

test('AC3: operator_set_role grants all five roles, each in its own table, with an operator audit row', async () => {
  const target = await user();
  for (const role of roles5) {
    assert.equal(await operator(target, role, true), true, role);
    assert.equal(await holds(target, role), true, `${role} stored`);
  }
  assert.deepEqual(await myRoles(target), {
    admin: true,
    editor: true,
    publisher: true,
    reviewer: true,
    moderator: true,
  });
  const rows = await events(target);
  assert.deepEqual(
    rows.map((r) => [r.action, r.role, r.actor_id, r.operator_name, r.reason]),
    roles5.map((role) => ['role.grant', role, null, 'postgres', null]),
  );
});

test('AC3: operator_set_role revokes all five roles; a repeat returns false and writes nothing', async () => {
  const target = await user();
  for (const role of roles5) await operator(target, role, true);
  for (const role of roles5)
    assert.equal(await operator(target, role, true), false, `repeat ${role}`);
  const granted = (await events(target)).length;
  assert.equal(granted, 5);
  for (const role of roles5) {
    assert.equal(
      await operator(target, role, false, 'End of term'),
      true,
      role,
    );
    assert.equal(await holds(target, role), false, `${role} removed`);
  }
  for (const role of roles5)
    assert.equal(await operator(target, role, false), false, `repeat ${role}`);
  const rows = await events(target);
  assert.equal(rows.length, 10);
  assert.deepEqual(
    rows.slice(5).map((r) => [r.action, r.role, r.reason, r.operator_name]),
    roles5.map((role) => ['role.revoke', role, 'End of term', 'postgres']),
  );
});

test('AC3: operator_set_role validates the role and a given reason', async () => {
  const target = await user();
  await fails(operator(target, 'owner', true), 'invalid');
  await fails(operator(target, 'admin', true, 'ab'), 'invalid');
  await fails(operator(target, 'admin', true, ' padded '), 'invalid');
  await fails(operator(target, 'admin', true, 'line\nfeed'), 'invalid');
  assert.equal(await holds(target, 'admin'), false);
  assert.equal((await events(target)).length, 0);
});

test('AC3: operator_set_role is refused as elzero_api and writes nothing', async () => {
  const target = await user();
  await assert.rejects(
    api(`select ${S}.operator_set_role($1, 'admin', true, 'Self promotion')`, [
      target,
    ]),
    /permission denied|admin_invalid/,
  );
  assert.equal(await holds(target, 'admin'), false);
  assert.equal((await events(target)).length, 0);
});

test('AC3: set_grant and set_reviewer keep writing only their legacy logs', async () => {
  const target = await user();
  await q(`select content_admin.set_grant($1, 'editor', true)`, [target]);
  await q(`select manual_review_private.set_reviewer($1, true)`, [target]);
  assert.equal(
    (
      await q(
        `select 1 from content_admin.audit where target_user_id = $1 and action = 'grant'`,
        [target],
      )
    ).rows.length,
    1,
  );
  assert.equal(
    (
      await q(
        `select 1 from manual_review_private.reviewer_audit where target_user_id = $1`,
        [target],
      )
    ).rows.length,
    1,
  );
  assert.equal((await events(target)).length, 0);
  assert.deepEqual(await myRoles(target), {
    admin: false,
    editor: true,
    publisher: false,
    reviewer: true,
    moderator: false,
  });
  await q(`select content_admin.set_grant($1, 'editor', false)`, [target]);
});

// --- my_roles ---------------------------------------------------------------------

test('my_roles returns the five booleans for any user, all false when none', async () => {
  const nobody = await user();
  assert.deepEqual(await myRoles(nobody), {
    admin: false,
    editor: false,
    publisher: false,
    reviewer: false,
    moderator: false,
  });
  assert.deepEqual(
    Object.keys(await myRoles(randomUUID())).sort(),
    [...roles5].sort(),
  );
  await fails(myRoles(null), 'invalid');
});

// --- AC4: set_role authorization and placement ------------------------------------

test('AC4: set_role by a learner, editor, publisher, reviewer or moderator is admin_forbidden and changes nothing', async () => {
  const target = await user();
  const actors: Record<string, string> = { learner: await user() };
  for (const role of grantable) {
    actors[role] = await user();
    await operator(actors[role], role, true);
  }
  for (const [name, actor] of Object.entries(actors))
    for (const role of grantable)
      for (const enabled of [true, false])
        await fails(setRole(actor, target, role, enabled), 'forbidden').catch(
          (error: unknown) => {
            throw new Error(`${name} ${role} ${enabled}: ${String(error)}`);
          },
        );
  for (const role of grantable)
    assert.equal(await holds(target, role), false, role);
  assert.equal((await events(target)).length, 0);
  // An unknown actor (no account at all) is refused the same way.
  await fails(setRole(randomUUID(), target, 'editor', true), 'forbidden');
});

test('AC4: a non-admin is refused before role, reason, self and target checks', async () => {
  const learner = await user();
  await fails(setRole(learner, await user(), 'admin', true), 'forbidden');
  await fails(setRole(learner, await user(), 'owner', true), 'forbidden');
  await fails(
    setRole(learner, await user(), 'editor', true, 'ab'),
    'forbidden',
  );
  await fails(setRole(learner, learner, 'editor', true), 'forbidden');
  await fails(setRole(learner, randomUUID(), 'editor', true), 'forbidden');
});

test('AC4: an admin grants and revokes editor, publisher, reviewer and moderator in the right table', async () => {
  const a = await admin();
  const target = await user();
  for (const role of grantable) {
    const [granted] = await setRole(a, target, role, true);
    assert.equal(granted.outcome, 'changed', role);
    assert.ok(granted.occurred_at, `${role} occurred_at`);
    assert.equal(await holds(target, role), true, `${role} stored`);
  }
  assert.deepEqual(await myRoles(target), {
    admin: false,
    editor: true,
    publisher: true,
    reviewer: true,
    moderator: true,
  });
  for (const role of grantable) {
    const [revoked] = await setRole(a, target, role, false);
    assert.equal(revoked.outcome, 'changed', role);
    assert.equal(await holds(target, role), false, `${role} removed`);
  }
  assert.equal(
    (await q(`select 1 from ${S}.role_grants where user_id = $1`, [target]))
      .rows.length,
    0,
  );
});

// --- AC5: set_role refusals --------------------------------------------------------

test('AC5: an admin cannot grant or revoke admin (admin_role_not_grantable)', async () => {
  const a = await admin();
  const other = await admin();
  const target = await user();
  await fails(setRole(a, target, 'admin', true), 'role_not_grantable');
  await fails(setRole(a, other, 'admin', false), 'role_not_grantable');
  // Step 3 comes before the self check.
  await fails(setRole(a, a, 'admin', false), 'role_not_grantable');
  assert.equal(await holds(target, 'admin'), false);
  assert.equal(await holds(other, 'admin'), true);
  assert.equal(await holds(a, 'admin'), true);
  assert.equal((await events(target)).length, 0);
});

test('AC5: an admin cannot change their own roles (admin_self_change)', async () => {
  const a = await admin();
  for (const role of grantable) {
    await fails(setRole(a, a, role, true), 'self_change');
    await fails(setRole(a, a, role, false), 'self_change');
    assert.equal(await holds(a, role), false, role);
  }
  await operator(a, 'editor', true);
  await fails(setRole(a, a, 'editor', false), 'self_change');
  assert.equal(await holds(a, 'editor'), true);
  await operator(a, 'editor', false);
});

test('AC5: an unknown target is admin_target_not_found', async () => {
  const a = await admin();
  const ghost = randomUUID();
  await fails(setRole(a, ghost, 'moderator', true), 'target_not_found');
  await fails(setRole(a, ghost, 'reviewer', false), 'target_not_found');
  assert.equal((await events(ghost)).length, 0);
});

test('AC5: any null argument is admin_invalid', async () => {
  const a = await admin();
  const target = await user();
  await fails(setRole(null, target, 'editor', true), 'invalid');
  await fails(setRole(a, null, 'editor', true), 'invalid');
  await fails(setRole(a, target, null, true), 'invalid');
  await fails(setRole(a, target, 'editor', null), 'invalid');
  await fails(setRole(a, target, 'editor', true, null), 'invalid');
  assert.equal(await holds(target, 'editor'), false);
  assert.equal((await events(target)).length, 0);
});

test('AC5: an unknown role is admin_invalid', async () => {
  const a = await admin();
  const target = await user();
  for (const role of ['owner', 'Editor', 'superuser', ''])
    await fails(setRole(a, target, role, true), 'invalid');
  assert.equal((await events(target)).length, 0);
});

test('AC5: reasons under 3 or over 500 characters, blank, untrimmed or with control/format characters are admin_invalid', async () => {
  const a = await admin();
  const target = await user();
  for (const [name, why] of [
    ['empty', ''],
    ['2 characters', 'ab'],
    ['501 characters', 'x'.repeat(501)],
    ['blank', '      '],
    ['leading space', ' abc'],
    ['trailing space', 'abc '],
    ['line feed', 'two\nlines'],
    ['tab', 'tab\there'],
    ['bell', 'abc\u0007'],
    ['C1 control', 'abc\u0085def'],
    ['zero-width space', 'abc\u200bdef'],
    ['right-to-left override', 'abc\u202edef'],
    ['Arabic letter mark', 'abc\u061cdef'],
    ['byte order mark', '\ufeffabc'],
    ['no-break spaces only', '\u00a0\u00a0\u00a0'],
    ['leading no-break space', '\u00a0abc'],
    ['trailing em space', 'abc\u2003'],
    ['not NFC', 'Cafe\u0301 team'],
    ['line separator', 'abc\u2028def'],
    ['paragraph separator', 'abc\u2029def'],
  ])
    await fails(setRole(a, target, 'moderator', true, why), 'invalid').catch(
      (error: unknown) => {
        throw new Error(`${name}: ${String(error)}`);
      },
    );
  assert.equal(await holds(target, 'moderator'), false);
  assert.equal((await events(target)).length, 0);
  // The boundaries are accepted.
  assert.equal(
    (await setRole(a, target, 'moderator', true, 'abc'))[0].outcome,
    'changed',
  );
  assert.equal(
    (await setRole(a, target, 'moderator', false, 'x'.repeat(500)))[0].outcome,
    'changed',
  );
  assert.equal(
    (await setRole(a, target, 'moderator', true, 'ترقية إلى مشرف للمجتمع'))[0]
      .outcome,
    'changed',
  );
  assert.equal(await holds(target, 'moderator'), true);
  assert.equal((await events(target)).length, 3);
});

// --- AC6: one audit row in the same transaction ------------------------------------

test('AC6: every changed writes exactly one audit row with actor, target, role, action and reason', async () => {
  const a = await admin();
  const target = await user();
  const [grant] = await setRole(
    a,
    target,
    'reviewer',
    true,
    'Reviews HTML projects',
  );
  const [revoke] = await setRole(a, target, 'reviewer', false, 'Term ended');
  const rows = await events(target);
  assert.equal(rows.length, 2);
  assert.deepEqual(
    rows.map((r) => ({
      action: r.action,
      actor_id: r.actor_id,
      operator_name: r.operator_name,
      target_user_id: r.target_user_id,
      role: r.role,
      reason: r.reason,
    })),
    [
      {
        action: 'role.grant',
        actor_id: a,
        operator_name: null,
        target_user_id: target,
        role: 'reviewer',
        reason: 'Reviews HTML projects',
      },
      {
        action: 'role.revoke',
        actor_id: a,
        operator_name: null,
        target_user_id: target,
        role: 'reviewer',
        reason: 'Term ended',
      },
    ],
  );
  assert.equal(time(rows[0].occurred_at), time(grant.occurred_at));
  assert.equal(time(rows[1].occurred_at), time(revoke.occurred_at));
});

test('AC6: unchanged returns (unchanged, null) and writes no row', async () => {
  const a = await admin();
  const target = await user();
  assert.deepEqual(
    (await setRole(a, target, 'publisher', false)).map((r) => [
      r.outcome,
      r.occurred_at,
    ]),
    [['unchanged', null]],
  );
  await setRole(a, target, 'publisher', true);
  assert.deepEqual(
    (await setRole(a, target, 'publisher', true)).map((r) => [
      r.outcome,
      r.occurred_at,
    ]),
    [['unchanged', null]],
  );
  assert.equal((await events(target)).length, 1);
  await setRole(a, target, 'publisher', false);
});

test('AC6: a failure after the apply step leaves neither the change nor an audit row', async () => {
  const a = await admin();
  const target = await user();
  await q(`create function public.test_fail_audit() returns trigger
    language plpgsql as $$ begin raise exception 'test_audit_failure'; end $$`);
  await q(`create trigger test_fail_audit before insert on ${S}.audit_events
    for each row execute function public.test_fail_audit()`);
  try {
    for (const role of grantable)
      await assert.rejects(
        setRole(a, target, role, true),
        /test_audit_failure|Failed query/,
        role,
      );
  } finally {
    await q(`drop trigger test_fail_audit on ${S}.audit_events`);
    await q('drop function public.test_fail_audit()');
  }
  for (const role of grantable)
    assert.equal(await holds(target, role), false, role);
  assert.equal((await events(target)).length, 0);
});

// --- AC8: grants work in the existing paths -----------------------------------------

test('AC8: an editor granted through set_role can import; after a revoke it cannot', async () => {
  const a = await admin();
  const target = await user();
  const canImport = async () =>
    (await q('select content_admin.can_import($1) c', [target])).rows[0].c;
  assert.equal(await canImport(), false);
  await setRole(a, target, 'editor', true);
  assert.equal(await canImport(), true);
  await setRole(a, target, 'editor', false);
  assert.equal(await canImport(), false);
});

test('AC8: a reviewer granted through set_role can claim; after a revoke a claim is refused', async () => {
  const a = await admin();
  const reviewer = await user();
  await assert.rejects(claim(reviewer, await openReview()), /review_forbidden/);
  await setRole(a, reviewer, 'reviewer', true);
  await claim(reviewer, await openReview());
  await setRole(a, reviewer, 'reviewer', false);
  await assert.rejects(claim(reviewer, await openReview()), /review_forbidden/);
});

test('AC8: revoking admin blocks the next set_role, role_holders and audit_feed of that user', async () => {
  const a = await admin();
  const target = await user();
  await setRole(a, target, 'moderator', true);
  assert.equal(await operator(a, 'admin', false, 'Left the team'), true);
  await fails(setRole(a, target, 'moderator', false), 'forbidden');
  await fails(holders(a), 'forbidden');
  await fails(feed(a, null, 10), 'forbidden');
  assert.equal(await holds(target, 'moderator'), true);
  // my_roles stays available to the former admin.
  assert.equal((await myRoles(a)).admin, false);
});

// --- AC9: concurrency -------------------------------------------------------------

test('AC9: two concurrent grants of one target/role give one changed, one unchanged and one row', async () => {
  const a = await admin();
  const b = await admin();
  const target = await user();
  await database.client.exec('set session authorization elzero_api');
  let outcomes: string[];
  try {
    const call = (actor: string) =>
      q(`select outcome from ${S}.set_role($1, $2, 'moderator', true, $3)`, [
        actor,
        target,
        reason,
      ]);
    const results = await Promise.all([call(a), call(b)]);
    outcomes = results.map((r) => String(r.rows[0].outcome));
  } finally {
    await database.client.exec('set session authorization postgres');
  }
  assert.deepEqual(outcomes.sort(), ['changed', 'unchanged']);
  assert.equal((await events(target)).length, 1);
  assert.equal(await holds(target, 'moderator'), true);
});

test('AC9: a concurrent grant and revoke serialise and leave state and audit consistent', async () => {
  const a = await admin();
  const b = await admin();
  const target = await user();
  await database.client.exec('set session authorization elzero_api');
  let outcomes: string[];
  try {
    const call = (actor: string, enabled: boolean) =>
      q(`select outcome from ${S}.set_role($1, $2, 'publisher', $3, $4)`, [
        actor,
        target,
        enabled,
        reason,
      ]);
    const results = await Promise.all([call(a, true), call(b, false)]);
    outcomes = results.map((r) => String(r.rows[0].outcome));
  } finally {
    await database.client.exec('set session authorization postgres');
  }
  const rows = await events(target);
  assert.equal(
    rows.length,
    outcomes.filter((o) => o === 'changed').length,
    'one row per changed',
  );
  const last = rows.at(-1);
  assert.equal(
    await holds(target, 'publisher'),
    last?.action === 'role.grant',
    'state matches the last audit row',
  );
  if (await holds(target, 'publisher'))
    await setRole(a, target, 'publisher', false);
});

// --- role_holders ------------------------------------------------------------------

test('role_holders lists every holder from the three tables, admins included, ordered by role then user', async () => {
  const a = await admin();
  const target = await user();
  for (const role of grantable) await setRole(a, target, role, true);
  const rows = await holders(a);
  const mine = rows.filter((r) => r.user_id === target);
  assert.deepEqual(mine.map((r) => r.role).sort(), [...grantable].sort());
  for (const r of mine)
    if (r.role === 'editor' || r.role === 'publisher')
      assert.equal(r.granted_at, null, `${r.role} stores no date`);
    else assert.ok(r.granted_at, `${r.role} has a date`);
  assert.ok(
    rows.some((r) => r.user_id === a && r.role === 'admin' && r.granted_at),
    'admins are listed',
  );
  const keys = rows.map((r) => `${r.role}|${r.user_id}`);
  assert.deepEqual(
    keys,
    [...keys].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0)),
    'ordered by role, then user_id',
  );
  assert.equal(new Set(keys).size, keys.length, 'no duplicates');
  for (const role of grantable) await setRole(a, target, role, false);
});

test('role_holders is admin_forbidden for non-admins and for a null actor', async () => {
  const learner = await user();
  const moderator = await user();
  await operator(moderator, 'moderator', true);
  await fails(holders(learner), 'forbidden');
  await fails(holders(moderator), 'forbidden');
  await assert.rejects(
    api(`select * from ${S}.role_holders(null)`),
    /admin_forbidden|admin_invalid/,
  );
});

// --- AC10: audit_feed --------------------------------------------------------------

test('AC10: audit_feed merges the three logs with mapped actions, newest first, stable across pages, without the operator name', async () => {
  const d = await createTestDatabase();
  try {
    const dq = (text: string, params: unknown[] = []) => query(d, text, params);
    const a = await admin(d);
    const editorActor = await user(d);
    const t1 = await user(d);
    const t2 = await user(d);
    const track = (
      await dq(
        "insert into public.tracks (key) values ('front-end') returning id",
      )
    ).rows[0].id;
    const imp = (
      await dq(
        `insert into content_admin.imports (track_id, label, snapshot)
          values ($1, 'v-audit', '{}'::jsonb) returning id`,
        [track],
      )
    ).rows[0].id as string;
    const at = (seconds: number) =>
      new Date(Date.UTC(2026, 0, 1, 0, 0, seconds)).toISOString();
    // content_admin.audit (src 2): an operator grant, then the workflow.
    const content = async (
      action: string,
      seconds: number,
      extra: { target?: string; role?: string } = {},
    ) =>
      (
        await dq(
          action === 'grant' || action === 'revoke'
            ? `insert into content_admin.audit (action, operator_name, target_user_id, target_role, occurred_at)
                values ($1, 'eslam_owner', $2, $3, $4) returning id`
            : `insert into content_admin.audit (action, actor_id, import_id, occurred_at)
                values ($1, $2, $3, $4) returning id`,
          action === 'grant' || action === 'revoke'
            ? [action, extra.target, extra.role, at(seconds)]
            : [action, editorActor, imp, at(seconds)],
        )
      ).rows[0].id as string;
    // manual_review_private.reviewer_audit (src 1).
    const reviewerLog = async (
      action: string,
      target: string,
      seconds: number,
    ) =>
      (
        await dq(
          `insert into manual_review_private.reviewer_audit (action, operator_name, target_user_id, at)
            values ($1, 'eslam_owner', $2, $3) returning id`,
          [action, target, at(seconds)],
        )
      ).rows[0].id as string;
    // admin_private.audit_events (src 3).
    const adminLog = async (
      action: string,
      target: string,
      role: string,
      seconds: number,
      by: 'actor' | 'operator',
    ) =>
      (
        await dq(
          `insert into admin_private.audit_events
             (action, actor_id, operator_name, target_user_id, role, reason, occurred_at)
            values ($1, $2, $3, $4, $5, $6, $7) returning id`,
          [
            action,
            by === 'actor' ? a : null,
            by === 'operator' ? 'eslam_owner' : null,
            target,
            role,
            by === 'actor' ? `Reason ${seconds}` : null,
            at(seconds),
          ],
        )
      ).rows[0].id as string;

    type Expected = Omit<FeedRow, 'id' | 'occurred_at'> & {
      id: string;
      at: string;
    };
    const expected: Expected[] = [];
    const push = (row: Omit<Expected, 'at'>, seconds: number) =>
      expected.push({ ...row, at: at(seconds) });
    const none = { content_version_id: null, reason: null };

    push(
      {
        src: 2,
        id: await content('grant', 1, { target: t1, role: 'editor' }),
        action: 'role.grant',
        actor_id: null,
        by_operator: true,
        target_user_id: t1,
        role: 'editor',
        ...none,
      },
      1,
    );
    push(
      {
        src: 1,
        id: await reviewerLog('grant', t2, 2),
        action: 'role.grant',
        actor_id: null,
        by_operator: true,
        target_user_id: t2,
        role: 'reviewer',
        ...none,
      },
      2,
    );
    // Three sources at the same instant: src 3, then 2, then 1 (newest first).
    push(
      {
        src: 2,
        id: await content('import', 2),
        action: 'content.import',
        actor_id: editorActor,
        by_operator: false,
        target_user_id: null,
        role: null,
        content_version_id: imp,
        reason: null,
      },
      2,
    );
    push(
      {
        src: 3,
        id: await adminLog('role.grant', t1, 'moderator', 2, 'actor'),
        action: 'role.grant',
        actor_id: a,
        by_operator: false,
        target_user_id: t1,
        role: 'moderator',
        content_version_id: null,
        reason: 'Reason 2',
      },
      2,
    );
    push(
      {
        src: 3,
        id: await adminLog('role.grant', t2, 'publisher', 3, 'operator'),
        action: 'role.grant',
        actor_id: null,
        by_operator: true,
        target_user_id: t2,
        role: 'publisher',
        ...none,
      },
      3,
    );
    push(
      {
        src: 2,
        id: await content('review', 4),
        action: 'content.review',
        actor_id: editorActor,
        by_operator: false,
        target_user_id: null,
        role: null,
        content_version_id: imp,
        reason: null,
      },
      4,
    );
    push(
      {
        src: 1,
        id: await reviewerLog('revoke', t2, 4),
        action: 'role.revoke',
        actor_id: null,
        by_operator: true,
        target_user_id: t2,
        role: 'reviewer',
        ...none,
      },
      4,
    );
    // Same instant, same source: seq (the written order) breaks the tie.
    push(
      {
        src: 3,
        id: await adminLog('role.revoke', t1, 'moderator', 5, 'actor'),
        action: 'role.revoke',
        actor_id: a,
        by_operator: false,
        target_user_id: t1,
        role: 'moderator',
        content_version_id: null,
        reason: 'Reason 5',
      },
      5,
    );
    push(
      {
        src: 3,
        id: await adminLog('role.grant', t1, 'editor', 5, 'actor'),
        action: 'role.grant',
        actor_id: a,
        by_operator: false,
        target_user_id: t1,
        role: 'editor',
        content_version_id: null,
        reason: 'Reason 5',
      },
      5,
    );
    push(
      {
        src: 2,
        id: await content('publish', 6),
        action: 'content.publish',
        actor_id: editorActor,
        by_operator: false,
        target_user_id: null,
        role: null,
        content_version_id: imp,
        reason: null,
      },
      6,
    );
    push(
      {
        src: 2,
        id: await content('revoke', 7, { target: t1, role: 'editor' }),
        action: 'role.revoke',
        actor_id: null,
        by_operator: true,
        target_user_id: t1,
        role: 'editor',
        ...none,
      },
      7,
    );

    const bySeqOf = bySeq((await query(d, feedSeqSql)).rows);
    const order = (x: Expected, y: Expected) =>
      time(y.at) - time(x.at) || y.src - x.src || bySeqOf(x, y);
    expected.sort(order);
    const norm = (r: FeedRow) => ({
      src: Number(r.src),
      id: String(r.id),
      at: new Date(r.occurred_at).toISOString(),
      action: r.action,
      actor_id: r.actor_id,
      by_operator: r.by_operator,
      target_user_id: r.target_user_id,
      role: r.role,
      content_version_id: r.content_version_id,
      reason: r.reason,
    });

    const all = (await feed(a, null, 100, d)).map(norm);
    // The newest row is the bootstrap grant of the admin (now).
    assert.deepEqual(
      [
        all[0].src,
        all[0].action,
        all[0].target_user_id,
        all[0].role,
        all[0].by_operator,
        all[0].actor_id,
      ],
      [3, 'role.grant', a, 'admin', true, null],
    );
    assert.deepEqual(
      all.slice(1),
      expected.map((e) => ({ ...e, id: String(e.id) })),
    );
    assert.equal(all.length, expected.length + 1);

    // Paging with the cursor: no duplicate and no gap, for several sizes.
    for (const size of [1, 2, 3, 5]) {
      const seen: ReturnType<typeof norm>[] = [];
      let cursor: [string, number, string] | null = null;
      for (let page = 0; page < 50; page++) {
        const rows: ReturnType<typeof norm>[] = (
          await feed(a, cursor, size, d)
        ).map(norm);
        assert.ok(rows.length <= size, `page size ${size}`);
        if (rows.length === 0) break;
        seen.push(...rows);
        const last = rows[rows.length - 1];
        cursor = [last.at, last.src, last.id];
      }
      assert.deepEqual(seen, all, `paging by ${size}`);
    }

    const text = JSON.stringify(all);
    assert.doesNotMatch(text, /eslam_owner/, 'operator login name');
    assert.doesNotMatch(text, /"postgres"/, 'operator login name');
    // 0027 (#37, 37c) adds xp_ledger_id, xp_delta and rubric_version; its
    // own tests in admin-actions.test.ts check them.
    const columns = Object.keys((await feed(a, null, 1, d))[0])
      .filter(
        (c) => !['xp_ledger_id', 'xp_delta', 'rubric_version'].includes(c),
      )
      .sort();
    assert.deepEqual(columns, [
      'action',
      'actor_id',
      'by_operator',
      'content_version_id',
      'id',
      'occurred_at',
      'reason',
      'review_id',
      'role',
      'src',
      'target_user_id',
    ]);
  } finally {
    await d.close();
  }
});

test('AC10: audit_feed clamps the page size to 1-100', async () => {
  const d = await createTestDatabase();
  try {
    const a = await admin(d);
    for (let n = 0; n < 104; n++)
      await query(
        d,
        `insert into admin_private.audit_events (action, operator_name, target_user_id, role)
          values ('role.grant', 'eslam_owner', $1, 'moderator')`,
        [randomUUID()],
      );
    assert.equal((await feed(a, null, 0, d)).length, 1);
    assert.equal((await feed(a, null, -5, d)).length, 1);
    assert.equal((await feed(a, null, 1000, d)).length, 100);
    assert.equal((await feed(a, null, 100, d)).length, 100);
    assert.equal((await feed(a, null, 7, d)).length, 7);
  } finally {
    await d.close();
  }
});

test('AC10: audit_feed is admin_forbidden for every non-admin', async () => {
  const learner = await user();
  await fails(feed(learner, null, 10), 'forbidden');
  for (const role of grantable) {
    const holder = await user();
    await operator(holder, role, true);
    await fails(feed(holder, null, 10), 'forbidden');
  }
});

// --- AC11: account deletion -------------------------------------------------------------

test('AC11: deleting an account removes its role_grants and reviewer row; its audit rows remain', async () => {
  const a = await admin();
  const target = await user();
  await setRole(a, target, 'moderator', true);
  await setRole(a, target, 'reviewer', true);
  const before = await events(target);
  assert.equal(before.length, 2);
  await q('delete from auth.users where id = $1', [target]);
  assert.equal(
    (await q(`select 1 from ${S}.role_grants where user_id = $1`, [target]))
      .rows.length,
    0,
  );
  assert.equal(await holds(target, 'reviewer'), false);
  assert.deepEqual(await events(target), before);
});

test('AC11: a deleted admin keeps their actor rows; their admin grant is gone', async () => {
  const a = await admin();
  const target = await user();
  await setRole(a, target, 'moderator', true);
  await q('delete from auth.users where id = $1', [a]);
  assert.equal(await holds(a, 'admin'), false);
  const rows = await events(target);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].actor_id, a);
});

// --- Store (packages/database/src/admin-roles.ts) ---------------------------------------

type Event = {
  id: string;
  occurredAt: string | Date;
  action: string;
  actor: { kind: 'user'; userId: string } | { kind: 'operator' };
  targetUserId: string | null;
  role: string | null;
  contentVersionId: string | null;
  reason: string | null;
};
type Store = {
  myRoles(actor: string): Promise<Record<string, boolean>>;
  holders(
    actor: string,
  ): Promise<
    { userId: string; role: string; grantedAt: Date | string | null }[]
  >;
  setRole(
    actor: string,
    change: { target: string; role: string; enabled: boolean; reason: string },
  ): Promise<{ outcome: string; occurredAt: Date | string | null }>;
  auditFeed(
    actor: string,
    cursor: string | null,
    pageSize: number,
  ): Promise<{ events: Event[]; nextCursor: string | null }>;
};
function store(d = database): Store {
  const create = (databasePackage as Record<string, unknown>)
    .createAdminRoleStore;
  assert.equal(typeof create, 'function', 'createAdminRoleStore exported');
  return (create as (db: unknown) => Store)(d.db);
}
// The API connects as elzero_api.
async function asApi<T>(fn: () => Promise<T>, d = database) {
  await d.client.exec('set session authorization elzero_api');
  try {
    return await fn();
  } finally {
    await d.client.exec('set session authorization postgres');
  }
}
const storeFails = async (promise: Promise<unknown>, code: string) => {
  const error = await promise.then(
    () => assert.fail(`expected ${code}`),
    (e: unknown) => e as Error & { code?: string },
  );
  assert.equal(error.code, code, String(error));
  // No database detail or id leaks through the message.
  assert.doesNotMatch(
    error.message,
    /[a-f0-9]{8}-[a-f0-9]{4}-|admin_private|select|exception/i,
  );
  const Failure = (databasePackage as Record<string, unknown>).AdminRoleError;
  if (typeof Failure === 'function')
    assert.ok(error instanceof (Failure as new () => Error), 'AdminRoleError');
};

test('store: myRoles returns the five booleans', async () => {
  const s = store();
  const target = await user();
  await operator(target, 'reviewer', true);
  assert.deepEqual(await asApi(() => s.myRoles(target)), {
    admin: false,
    editor: false,
    publisher: false,
    reviewer: true,
    moderator: false,
  });
});

test('store: setRole maps outcomes and occurredAt', async () => {
  const s = store();
  const a = await admin();
  const target = await user();
  const change = { target, role: 'moderator', enabled: true, reason };
  const first = await asApi(() => s.setRole(a, change));
  assert.equal(first.outcome, 'changed');
  assert.ok(first.occurredAt && !Number.isNaN(time(first.occurredAt)));
  assert.deepEqual(await asApi(() => s.setRole(a, change)), {
    outcome: 'unchanged',
    occurredAt: null,
  });
  assert.equal(await holds(target, 'moderator'), true);
});

test('store: setRole maps each admin_* failure to its code without details', async () => {
  const s = store();
  const a = await admin();
  const learner = await user();
  const target = await user();
  const change = (role: string, t = target, why = reason) => ({
    target: t,
    role,
    enabled: true,
    reason: why,
  });
  await storeFails(
    asApi(() => s.setRole(learner, change('editor'))),
    'forbidden',
  );
  await storeFails(
    asApi(() => s.setRole(a, change('admin'))),
    'not_grantable',
  );
  await storeFails(
    asApi(() => s.setRole(a, change('editor', a))),
    'self_change',
  );
  await storeFails(
    asApi(() => s.setRole(a, change('editor', randomUUID()))),
    'target_not_found',
  );
  await storeFails(
    asApi(() => s.setRole(a, change('editor', target, 'ab'))),
    'invalid',
  );
  await storeFails(
    asApi(() => s.setRole(a, change('owner'))),
    'invalid',
  );
  assert.equal((await events(target)).length, 0);
});

test('store: ids that are not uuids are refused before SQL', async () => {
  const s = store();
  const a = await admin();
  const change = {
    target: 'not-a-uuid',
    role: 'editor',
    enabled: true,
    reason,
  };
  await assert.rejects(asApi(() => s.setRole(a, change)));
  await assert.rejects(
    asApi(() => s.setRole("x' or 1=1 --", { ...change, target: randomUUID() })),
  );
  await assert.rejects(asApi(() => s.myRoles('nope')));
  await assert.rejects(asApi(() => s.holders('nope')));
  await assert.rejects(asApi(() => s.auditFeed('nope', null, 10)));
});

test('store: holders returns userId, role and grantedAt; non-admins are forbidden', async () => {
  const s = store();
  const a = await admin();
  const target = await user();
  await setRole(a, target, 'editor', true);
  await setRole(a, target, 'moderator', true);
  const rows = (await asApi(() => s.holders(a))).filter(
    (r) => r.userId === target,
  );
  assert.deepEqual(
    rows.map((r) => [r.role, r.grantedAt === null]),
    [
      ['editor', true],
      ['moderator', false],
    ],
  );
  assert.ok(!Number.isNaN(time(rows[1].grantedAt)));
  await storeFails(
    asApi(() => s.holders(target)),
    'forbidden',
  );
  await setRole(a, target, 'editor', false);
});

test('store: auditFeed returns shaped events and pages with an opaque base64url cursor', async () => {
  const d = await createTestDatabase();
  try {
    const s = store(d);
    const a = await admin(d);
    const t = await user(d);
    for (const role of grantable)
      await setRole(a, t, role, true, `Grant ${role}`, d);
    const all: Event[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 20; page++) {
      const result: { events: Event[]; nextCursor: string | null } =
        await asApi(() => s.auditFeed(a, cursor, 2), d);
      assert.ok(result.events.length <= 2);
      all.push(...result.events);
      if (result.nextCursor === null) break;
      assert.match(result.nextCursor, /^[A-Za-z0-9_-]+$/, 'base64url');
      const decoded = JSON.parse(
        Buffer.from(result.nextCursor, 'base64url').toString('utf8'),
      ) as Record<string, unknown>;
      assert.deepEqual(Object.keys(decoded).sort(), ['at', 'id', 'src']);
      cursor = result.nextCursor;
    }
    // 4 grants by the admin plus the bootstrap grant by the owner.
    assert.equal(all.length, 5);
    assert.equal(new Set(all.map((e) => e.id)).size, 5, 'no duplicates');
    for (const e of all)
      assert.match(
        e.id,
        /^3-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
      );
    const byUser = all.filter((e) => e.actor.kind === 'user');
    assert.equal(byUser.length, 4);
    for (const e of byUser) {
      assert.deepEqual(e.actor, { kind: 'user', userId: a });
      assert.equal(e.action, 'role.grant');
      assert.equal(e.targetUserId, t);
      assert.equal(e.reason, `Grant ${e.role}`);
      assert.equal(e.contentVersionId, null);
    }
    const owner = all.find((e) => e.actor.kind === 'operator');
    assert.deepEqual(owner?.actor, { kind: 'operator' });
    assert.equal(owner?.role, 'admin');
    assert.equal(owner?.targetUserId, a);
    // Newest first.
    const times = all.map((e) => time(e.occurredAt));
    assert.deepEqual(
      times,
      [...times].sort((x, y) => y - x),
    );
    assert.doesNotMatch(
      JSON.stringify(all),
      /postgres|operator_name|operatorName/,
    );
    const one = await asApi(() => s.auditFeed(a, null, 100), d);
    assert.equal(one.events.length, 5);
    assert.equal(one.nextCursor, null, 'no cursor after the last page');
  } finally {
    await d.close();
  }
});

test('role_holders and audit_feed check the admin without locking the admin row; set_role holds it', async () => {
  const a = await admin();
  const target = await user();
  const locker = async () =>
    String(
      (
        await q(
          `select xmax::text x from ${S}.role_grants where user_id = $1 and role = 'admin'`,
          [a],
        )
      ).rows[0].x,
    );
  assert.equal(await locker(), '0');
  await holders(a);
  await feed(a, null, 10);
  assert.equal(await locker(), '0', 'reads take no row lock');
  await fails(holders(target), 'forbidden');
  await fails(feed(target, null, 10), 'forbidden');
  await setRole(a, target, 'moderator', true);
  assert.notEqual(await locker(), '0', 'set_role takes FOR SHARE');
});

test('store: the last page links to no older page, also when it is exactly full', async () => {
  const d = await createTestDatabase();
  try {
    const s = store(d);
    const a = await admin(d);
    // The bootstrap grant plus 3 = 4 events.
    for (let n = 0; n < 3; n++)
      await setRole(a, await user(d), 'moderator', true, reason, d);
    const exact = await asApi(() => s.auditFeed(a, null, 4), d);
    assert.equal(exact.events.length, 4);
    assert.equal(exact.nextCursor, null, 'exactly full last page');
    const first = await asApi(() => s.auditFeed(a, null, 2), d);
    assert.ok(first.nextCursor);
    const second = await asApi(() => s.auditFeed(a, first.nextCursor, 2), d);
    assert.equal(second.events.length, 2);
    assert.equal(second.nextCursor, null, 'no empty third page');
    // Pages of 100, the most audit_feed returns at once.
    for (let n = 0; n < 96; n++)
      await query(
        d,
        `insert into admin_private.audit_events (action, operator_name, target_user_id, role)
          values ('role.grant', 'eslam_owner', $1, 'moderator')`,
        [randomUUID()],
      );
    const hundred = await asApi(() => s.auditFeed(a, null, 100), d);
    assert.equal(hundred.events.length, 100);
    assert.equal(hundred.nextCursor, null, '100 events, one page');
    await query(
      d,
      `insert into admin_private.audit_events (action, operator_name, target_user_id, role)
        values ('role.grant', 'eslam_owner', $1, 'moderator')`,
      [randomUUID()],
    );
    const full = await asApi(() => s.auditFeed(a, null, 100), d);
    assert.equal(full.events.length, 100);
    assert.ok(full.nextCursor, '101 events, a second page');
    const rest = await asApi(() => s.auditFeed(a, full.nextCursor, 100), d);
    assert.equal(rest.events.length, 1);
    assert.equal(rest.nextCursor, null);
    assert.equal(
      new Set([...full.events, ...rest.events].map((e) => e.id)).size,
      101,
    );
  } finally {
    await d.close();
  }
});

test('store: a malformed or tampered cursor is invalid', async () => {
  const s = store();
  const a = await admin();
  const encode = (value: unknown) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  // #115: the cursor id is a lowercase uuid (0030).
  const id = randomUUID();
  for (const cursor of [
    'not base64 !!',
    encode('text'),
    encode({ at: 'yesterday', src: 3, id }),
    encode({ at: new Date().toISOString(), src: 9, id }),
    encode({ at: new Date().toISOString(), src: 3 }),
    encode({ at: new Date().toISOString(), src: 3, id, extra: true }),
    // Valid shapes outside Postgres' ranges: no year 0000, no impossible
    // date.
    encode({ at: '0000-01-01T00:00:00Z', src: 3, id }),
    encode({ at: '2026-02-30T00:00:00Z', src: 3, id }),
    encode({ at: '2026-02-29T00:00:00Z', src: 3, id }),
    encode({ at: '2026-04-31T00:00:00Z', src: 3, id }),
    // #115 AC14: the old numeric ids and anything but a lowercase uuid.
    encode({ at: new Date().toISOString(), src: 3, id: 1 }),
    encode({ at: new Date().toISOString(), src: 3, id: -1 }),
    encode({ at: new Date().toISOString(), src: 3, id: '42' }),
    encode({ at: new Date().toISOString(), src: 3, id: '9999999999999999999' }),
    encode({ at: new Date().toISOString(), src: 3, id: id.toUpperCase() }),
    encode({ at: new Date().toISOString(), src: 3, id: `{${id}}` }),
    encode({
      at: new Date().toISOString(),
      src: 3,
      id: id.replaceAll('-', ''),
    }),
    encode({ at: new Date().toISOString(), src: 3, id: 'not-a-uuid' }),
    encode({ at: new Date().toISOString(), src: 3, id: null }),
  ])
    await storeFails(
      asApi(() => s.auditFeed(a, cursor, 10)),
      'invalid',
    );
  const learner = await user();
  await storeFails(
    asApi(() => s.auditFeed(learner, null, 10)),
    'forbidden',
  );
});
